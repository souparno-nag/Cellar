/**
 * Error-injection evaluation. Deterministic for a given seed, Base bytes and code:
 * no ambient randomness, no clock in results, Sites sorted by id.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { importBytesToMemory } from '../cli/memory-import.js';
import { loadSmellQueries } from '../cli/query-files.js';
import { runSmells, type Finding } from '../core/smells.js';
import { isDetected, newFindings, onSite } from './metrics.js';
import { OPERATORS, type BaseView } from './operators.js';
import { mulberry32, sample, seedFor } from './prng.js';
import { renderInjectionJson, renderInjectionMarkdown, round4 } from './report.js';
import type { InjectionResult, OperatorResult } from './report.js';
import { readWorkbook, writeWorkbook } from './workbook.js';

export type { InjectionResult, OperatorResult } from './report.js';

export interface EvalOptions {
  seed: number;
  /** Paths of Base workbooks that are used as given. */
  bases: string[];
  /** Directory of extra Bases (Enron), or null. */
  enronDir: string | null;
}

const MAX_SITES = 20;
const MAX_ENRON_BASES = 15;
const META = { sha256: 'eval', importedAt: 'eval', cellarVersion: 'eval' };
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).slice(0, 200);

interface Base {
  name: string;
  /** xlsx bytes written by SheetJS, so Base and Mutants go through the same writer. */
  bytes: Uint8Array;
  view: BaseView;
  findings: Finding[];
}

async function loadBase(path: string, queries: ReturnType<typeof loadSmellQueries>): Promise<Base & { formulas: number; untraceable: number }> {
  const name = basename(path);
  const bytes = writeWorkbook(readWorkbook(new Uint8Array(readFileSync(path))));
  const imp = await importBytesToMemory(bytes, name, META);
  const findings = await runSmells(imp.runner, queries);
  return {
    name,
    bytes,
    view: { name, batch: imp.batch, model: imp.model },
    findings,
    formulas: imp.batch.workbook.formulas,
    untraceable: imp.batch.workbook.untraceable,
  };
}

async function collectBases(opts: EvalOptions, queries: ReturnType<typeof loadSmellQueries>): Promise<Base[]> {
  const bases: Base[] = [];
  for (const p of opts.bases) bases.push(await loadBase(p, queries));
  if (opts.enronDir && existsSync(opts.enronDir)) {
    const files = readdirSync(opts.enronDir)
      .filter((f) => ['.xls', '.xlsx'].includes(extname(f).toLowerCase()))
      .sort();
    let kept = 0;
    for (const f of files) {
      if (kept >= MAX_ENRON_BASES) break;
      try {
        const b = await loadBase(join(opts.enronDir, f), queries);
        if (b.formulas < 20 || b.formulas > 1500 || b.untraceable !== 0) continue;
        bases.push(b);
        kept++;
      } catch {
        // not a usable Base
      }
    }
    if (kept < 10) console.log(`Enron Bases: ${kept} (fewer than 10 passed the filter)`);
  }
  return bases.sort((a, b) => cmp(a.name, b.name));
}

/**
 * The Node client has no close method, and the store's native memory does not push V8 to collect.
 * Measured: 100 loads grow resident memory from 65 MB to 830 MB, but 200 MB after a forced collection.
 * Forcing a collection every few Mutants keeps the run bounded without a child process per Base.
 */
let forceGc: (() => void) | null = null;
function collect(): void {
  if (!forceGc) {
    setFlagsFromString('--expose-gc');
    forceGc = runInNewContext('gc') as () => void;
  }
  forceGc();
}

export async function runEval(opts: EvalOptions): Promise<InjectionResult> {
  const queries = loadSmellQueries();
  const bases = await collectBases(opts, queries);
  const totals = OPERATORS.map(() => ({ mutants: 0, detected: 0, newFindings: 0, onSite: 0 }));
  const failures: InjectionResult['failures'] = [];

  for (const base of bases) {
    for (let oi = 0; oi < OPERATORS.length; oi++) {
      const op = OPERATORS[oi]!;
      const t = totals[oi]!;
      const rng = mulberry32(seedFor(opts.seed, base.name, op.name));
      const all = op.sites(base.view);
      const chosen = (all.length <= MAX_SITES ? all : sample(all, MAX_SITES, rng)).sort((a, b) => cmp(a.id, b.id));
      for (const site of chosen) {
        t.mutants++;
        if (t.mutants % 10 === 0) {
          collect();
          await new Promise((r) => setTimeout(r, 0));
          collect();
        }
        try {
          const wb = readWorkbook(base.bytes);
          const inj = op.apply(wb, base.view, site, rng);
          const imp = await importBytesToMemory(writeWorkbook(wb), base.name, META);
          const mutant = await runSmells(imp.runner, queries);
          const news = newFindings(base.findings, mutant);
          if (isDetected(op, inj, news)) t.detected++;
          t.newFindings += news.length;
          t.onSite += news.filter((f) => onSite(op, inj, f)).length;
        } catch (e) {
          failures.push({ operator: op.name, base: base.name, site: site.id, error: message(e) });
        }
      }
    }
  }

  failures.sort((a, b) => cmp(a.operator, b.operator) || cmp(a.base, b.base) || cmp(a.site, b.site));
  const operators: OperatorResult[] = OPERATORS.map((op, i) => {
    const t = totals[i]!;
    return {
      operator: op.name,
      expected_smell: op.expectedSmell,
      mutants: t.mutants,
      detected: t.detected,
      recall: t.mutants > 0 ? round4(t.detected / t.mutants) : null,
      new_findings: t.newFindings,
      on_site: t.onSite,
      precision: t.newFindings > 0 ? round4(t.onSite / t.newFindings) : null,
    };
  });
  return { seed: opts.seed, bases: bases.map((b) => b.name), operators, failures };
}

function parseSeed(argv: string[]): number | null {
  const i = argv.indexOf('--seed');
  const v = i >= 0 ? argv[i + 1] : undefined;
  return v !== undefined && /^-?\d+$/.test(v) ? Number(v) : null;
}

async function main(): Promise<void> {
  const seed = parseSeed(process.argv.slice(2));
  if (seed === null) {
    console.error('usage: node dist/eval/run.js --seed <integer>');
    process.exit(2);
  }
  const result = await runEval({ seed, bases: ['samples/lemonade-clean.xlsx'], enronDir: 'data/enron' });
  mkdirSync('eval/results', { recursive: true });
  writeFileSync('eval/results/injection.json', renderInjectionJson(result));
  writeFileSync('eval/results/injection.md', renderInjectionMarkdown(result));
  console.log(`Bases: ${result.bases.length}, failures: ${result.failures.length}`);
  console.log(renderInjectionMarkdown(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
