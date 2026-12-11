import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { runSmells, type Finding } from '../core/smells.js';
import { mulberry32, sample } from '../eval/prng.js';
import { importBytesToMemory } from './memory-import.js';
import { loadSmellQueries } from './query-files.js';

export interface WorkbookStats {
  file: string;
  sha256: string;
  sheets: number;
  cells: number;
  formulas: number;
  parse_coverage: number | null;
  untraceable: Record<string, number>;
  longest_chain: number;
  findings: Record<string, number>;
  import_ms: number;
}

export interface CorpusStats {
  workbooks: number;
  failed: number;
  parse_coverage: number | null;
  share_with_finding: Record<string, number | null>;
  median_import_ms: number | null;
  slowest_import_ms: number | null;
  slowest_file: string | null;
  files: WorkbookStats[];
  failures: Array<{ file: string; error: string }>;
}

export const CORPUS_PATH = 'eval/results/corpus.json';

function round(x: number, places = 4): number {
  const f = 10 ** places;
  return Math.round(x * f) / f;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

async function statsForFile(
  dir: string,
  file: string,
  smellNames: string[],
): Promise<{ stats: WorkbookStats; untraceableFormulas: number }> {
  const bytes = new Uint8Array(readFileSync(join(dir, file)));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const imp = await importBytesToMemory(bytes, file, {
    sha256,
    importedAt: new Date().toISOString(),
    cellarVersion: 'stats',
  });
  const findings = await runSmells(imp.runner, loadSmellQueries());
  const perSmell: Record<string, number> = {};
  for (const n of smellNames) perSmell[n] = 0;
  for (const f of findings) perSmell[f.smell] = (perSmell[f.smell] ?? 0) + 1;

  const untraceable: Record<string, number> = {};
  let longest = 0;
  for (const c of imp.batch.cells) {
    for (const r of c.reasons) untraceable[r] = (untraceable[r] ?? 0) + 1;
    if (c.level !== null && c.level > longest) longest = c.level;
  }
  const wb = imp.batch.workbook;
  const stats: WorkbookStats = {
    file,
    sha256,
    sheets: imp.batch.sheets.length,
    cells: wb.cells,
    formulas: wb.formulas,
    parse_coverage: wb.formulas > 0 ? round((wb.formulas - wb.untraceable) / wb.formulas) : null,
    untraceable: Object.fromEntries(Object.entries(untraceable).sort(([a], [b]) => (a < b ? -1 : 1))),
    longest_chain: longest,
    findings: perSmell,
    import_ms: Math.round(imp.importMs),
  };
  return { stats, untraceableFormulas: wb.untraceable };
}

/** Imports every spreadsheet in `dir` into `:memory:` stores and writes eval/results/corpus.json. */
export async function runStatsCommand(dir: string): Promise<CorpusStats> {
  const names = readdirSync(dir)
    .filter((f) => ['.xlsx', '.xls'].includes(extname(f).toLowerCase()))
    .sort();
  const smellNames = loadSmellQueries().map((q) => q.name);

  const files: WorkbookStats[] = [];
  let untraced = 0;
  const failures: Array<{ file: string; error: string }> = [];
  for (const file of names) {
    try {
      const r = await statsForFile(dir, file, smellNames);
      files.push(r.stats);
      untraced += r.untraceableFormulas;
    } catch (e) {
      failures.push({ file, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
    }
  }

  const n = files.length;
  const formulas = files.reduce((s, f) => s + f.formulas, 0);
  const share: Record<string, number | null> = {};
  for (const s of smellNames) {
    share[s] = n > 0 ? round(files.filter((f) => (f.findings[s] ?? 0) > 0).length / n) : null;
  }
  const slowest = n > 0 ? files.reduce((a, b) => (b.import_ms > a.import_ms ? b : a)) : null;

  const stats: CorpusStats = {
    workbooks: n,
    failed: failures.length,
    parse_coverage: formulas > 0 ? round((formulas - untraced) / formulas) : null,
    share_with_finding: share,
    median_import_ms: n > 0 ? median(files.map((f) => f.import_ms)) : null,
    slowest_import_ms: slowest ? slowest.import_ms : null,
    slowest_file: slowest ? slowest.file : null,
    files,
    failures,
  };
  mkdirSync('eval/results', { recursive: true });
  writeFileSync(CORPUS_PATH, JSON.stringify(stats, null, 2) + '\n');
  return stats;
}

export const HANDCHECK_PATH = 'eval/handcheck.csv';

export interface HandcheckResult {
  total: number;
  written: number;
  failed: number;
  path: string;
}

function csvField(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

/** Draws `count` random Findings from every spreadsheet in `dir` and writes eval/handcheck.csv. */
export async function runHandcheckCommand(dir: string, seed = 42, count = 40): Promise<HandcheckResult> {
  const names = readdirSync(dir)
    .filter((f) => ['.xlsx', '.xls'].includes(extname(f).toLowerCase()))
    .sort();
  const queries = loadSmellQueries();
  const all: Array<{ workbook: string; finding: Finding }> = [];
  let failed = 0;
  for (const file of names) {
    try {
      const bytes = new Uint8Array(readFileSync(join(dir, file)));
      const imp = await importBytesToMemory(bytes, file, {
        sha256: createHash('sha256').update(bytes).digest('hex'),
        importedAt: new Date().toISOString(),
        cellarVersion: 'handcheck',
      });
      for (const finding of await runSmells(imp.runner, queries)) all.push({ workbook: file, finding });
    } catch {
      failed++;
    }
  }
  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  all.sort(
    (a, b) =>
      cmp(a.workbook, b.workbook) || cmp(a.finding.smell, b.finding.smell) || cmp(a.finding.cell, b.finding.cell),
  );
  const chosen = sample(all, count, mulberry32(seed));
  const lines = ['workbook,smell,cell,severity,evidence,label,notes'];
  for (const { workbook, finding } of chosen) {
    const evidence: Record<string, unknown> = { ...finding.evidence };
    if (finding.smell === 'hardcoded-in-formula-run') delete evidence['value'];
    lines.push(
      [workbook, finding.smell, finding.cell, finding.severity, JSON.stringify(evidence)]
        .map(csvField)
        .concat(['', ''])
        .join(','),
    );
  }
  mkdirSync('eval', { recursive: true });
  writeFileSync(HANDCHECK_PATH, lines.join('\n') + '\n');
  return { total: all.length, written: chosen.length, failed, path: HANDCHECK_PATH };
}

export function formatHandcheck(r: HandcheckResult, count: number): string {
  const note = r.total < count ? ` (only ${r.total} findings in the corpus, fewer than ${count})` : '';
  return `Wrote ${r.path}: ${r.written} of ${r.total} findings${note}; ${r.failed} files failed`;
}

export function formatStats(s: CorpusStats): string {
  const cov = s.parse_coverage === null ? 'n/a' : `${(s.parse_coverage * 100).toFixed(1)}%`;
  return [
    `Wrote ${CORPUS_PATH}`,
    `  workbooks:       ${s.workbooks}`,
    `  failed:          ${s.failed}`,
    `  parse coverage:  ${cov}`,
    `  median import:   ${s.median_import_ms ?? 'n/a'} ms`,
    `  slowest import:  ${s.slowest_import_ms ?? 'n/a'} ms${s.slowest_file ? ` (${s.slowest_file})` : ''}`,
  ].join('\n');
}
