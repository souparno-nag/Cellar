// Preflight fixtures: small SheetJS workbooks built in memory and loaded into `:memory:` stores.
// No files are created.
import * as XLSX from 'xlsx';
import { loadBatch } from '../../src/cli/loader.js';
import { loadPreflightQueries } from '../../src/cli/query-files.js';
import { NodeRunner } from '../../src/cli/node-runner.js';
import { buildGraphBatch, deriveAll } from '../../src/core/graph.js';
import { parseWorkbook } from '../../src/core/parse.js';
import type { PreflightQueries } from '../../src/core/preflight/types.js';
import type { ImportMetadata } from '../../src/core/types.js';

const META: ImportMetadata = { sha256: 'test', importedAt: '2000-01-01T00:00:00.000Z', cellarVersion: '0.0.0' };

type Spec = { v?: number | string; f?: string };

/** Builds one sheet from `{ A1: { v: 1 }, B1: { f: 'A1+1', v: 2 } }`. */
function sheetOf(cells: Record<string, Spec>, ref: string): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = { '!ref': ref };
  for (const [addr, c] of Object.entries(cells)) {
    const cell: XLSX.CellObject = { t: typeof c.v === 'string' ? 's' : 'n', v: c.v ?? 0 };
    if (c.f !== undefined) cell.f = c.f;
    ws[addr] = cell;
  }
  return ws;
}

export interface PreflightFixture {
  runner: NodeRunner;
  queries: PreflightQueries;
}

async function loadSheet(name: string, cells: Record<string, Spec>, ref: string): Promise<PreflightFixture> {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetOf(cells, ref), name);
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const model = parseWorkbook(bytes, `${name}.xlsx`);
  const batch = buildGraphBatch(model, deriveAll(model), META);
  const runner = new NodeRunner(':memory:', { readOnly: false });
  await loadBatch(runner, batch);
  return { runner, queries: loadPreflightQueries() };
}

/**
 * A sheet `Data` with inputs A1:A6 and a run B1:B6 of `=A<n>`. When `plugRow` is given, that B cell
 * is a typed number instead of a formula.
 */
export async function runFixture(plugRow?: number, oddRow?: number): Promise<PreflightFixture> {
  const cells: Record<string, Spec> = {};
  for (let r = 1; r <= 6; r++) {
    cells[`A${r}`] = { v: r };
    cells[`B${r}`] =
      r === plugRow ? { v: 99 } : r === oddRow ? { f: `A${r + 1}`, v: r + 1 } : { f: `A${r}`, v: r };
  }
  return loadSheet('Data', cells, 'A1:B6');
}

/** A sheet `Data` with inputs A1:A3, a formula column B1:B3, and B4 blank inside the used range. */
export async function basicFixture(): Promise<PreflightFixture> {
  const wb = XLSX.utils.book_new();
  const data = sheetOf(
    {
      A1: { v: 1 },
      A2: { v: 2 },
      A3: { v: 3 },
      B1: { f: 'A1+1', v: 2 },
      B2: { f: 'A2+1', v: 3 },
      B3: { f: 'A3+1', v: 4 },
    },
    'A1:B4',
  );
  XLSX.utils.book_append_sheet(wb, data, 'Data');
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const model = parseWorkbook(bytes, 'basic.xlsx');
  const batch = buildGraphBatch(model, deriveAll(model), META);
  const runner = new NodeRunner(':memory:', { readOnly: false });
  await loadBatch(runner, batch);
  return { runner, queries: loadPreflightQueries() };
}

/** A sheet `Data` with values A1:A5, `T1 =SUM(A1:A5)`, and a used range A1:Z10 (set by Z10) so `Z9` is blank inside it. */
export async function rangeFixture(): Promise<PreflightFixture> {
  const cells: Record<string, Spec> = { T1: { f: 'SUM(A1:A5)', v: 15 }, Z10: { v: 0 } };
  for (let r = 1; r <= 5; r++) cells[`A${r}`] = { v: r };
  return loadSheet('Data', cells, 'A1:Z10');
}
