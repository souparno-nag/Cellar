import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGraphBatch, deriveAll } from '../core/graph.js';
import { parseWorkbook } from '../core/parse.js';
import type { GraphBatch, ImportMetadata, WorkbookModel } from '../core/types.js';
import { loadToFile } from './loader.js';

export type ImportStage = 'parse' | 'build' | 'load';

/** Failure of one import stage; carries the stage name for the CLI message. */
export class ImportError extends Error {
  readonly stage: ImportStage | 'input';
  constructor(stage: ImportStage | 'input', message: string) {
    super(message);
    this.name = 'ImportError';
    this.stage = stage;
  }
}

export interface ImportSummary {
  output: string;
  sheets: number;
  cells: number;
  formulas: number;
  ranges: number;
  names: number;
  /** Formulas with no untraceable reason divided by formulas; null when there are no formulas. */
  parseCoverage: number | null;
  untraceableByReason: Record<string, number>;
}

function causeText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function cellarVersion(): string {
  const path = fileURLToPath(new URL('../../package.json', import.meta.url));
  return (JSON.parse(readFileSync(path, 'utf8')) as { version: string }).version;
}

export function defaultOutputPath(input: string): string {
  return `stores/${basename(input, extname(input))}.rl`;
}

export function summarise(batch: GraphBatch, output: string): ImportSummary {
  const byReason: Record<string, number> = {};
  for (const c of batch.cells) for (const r of c.reasons) byReason[r] = (byReason[r] ?? 0) + 1;
  const wb = batch.workbook;
  return {
    output,
    sheets: batch.sheets.length,
    cells: wb.cells,
    formulas: wb.formulas,
    ranges: batch.ranges.length,
    names: batch.names.length,
    parseCoverage: wb.formulas > 0 ? (wb.formulas - wb.untraceable) / wb.formulas : null,
    untraceableByReason: byReason,
  };
}

export function formatSummary(s: ImportSummary): string {
  const coverage = s.parseCoverage === null ? 'n/a (no formulas)' : `${(s.parseCoverage * 100).toFixed(1)}%`;
  const reasons = Object.entries(s.untraceableByReason).sort(([a], [b]) => (a < b ? -1 : 1));
  const lines = [
    `Imported to ${s.output}`,
    `  sheets:         ${s.sheets}`,
    `  cells:          ${s.cells}`,
    `  formulas:       ${s.formulas}`,
    `  ranges:         ${s.ranges}`,
    `  names:          ${s.names}`,
    `  parse coverage: ${coverage}`,
    '  untraceable formulas by reason:',
  ];
  if (reasons.length === 0) lines.push('    none');
  for (const [r, n] of reasons) lines.push(`    ${r}: ${n}`);
  return lines.join('\n');
}

/** Runs parse, build and load in this process. Throws ImportError; leaves no `.rl` on failure. */
export async function runImport(input: string, output?: string): Promise<ImportSummary> {
  if (!existsSync(input) || !statSync(input).isFile()) {
    throw new ImportError('input', `input file not found or unreadable: ${input}`);
  }
  const ext = extname(input).toLowerCase();
  if (ext !== '.xlsx' && ext !== '.xls') {
    throw new ImportError('input', `unsupported file type "${ext}" for ${input}; expected .xlsx or .xls`);
  }
  const out = output ?? defaultOutputPath(input);

  let bytes: Buffer;
  try {
    bytes = readFileSync(input);
  } catch (e) {
    throw new ImportError('input', `cannot read ${input}: ${causeText(e)}`);
  }

  let model: WorkbookModel;
  try {
    model = parseWorkbook(new Uint8Array(bytes), basename(input));
  } catch (e) {
    throw new ImportError('parse', causeText(e));
  }

  let batch: GraphBatch;
  try {
    const meta: ImportMetadata = {
      sha256: createHash('sha256').update(bytes).digest('hex'),
      importedAt: new Date().toISOString(),
      cellarVersion: cellarVersion(),
    };
    batch = buildGraphBatch(model, deriveAll(model), meta);
  } catch (e) {
    throw new ImportError('build', causeText(e));
  }

  try {
    mkdirSync(dirname(out), { recursive: true });
    await loadToFile(out, batch);
  } catch (e) {
    rmSync(out, { recursive: true, force: true });
    throw new ImportError('load', causeText(e));
  }
  return summarise(batch, out);
}
