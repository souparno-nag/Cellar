import { buildGraphBatch, deriveAll } from '../../src/core/graph.js';
import { loadGraph } from '../../src/core/load.js';
import { parseWorkbook } from '../../src/core/parse.js';
import { runSmells, type Finding } from '../../src/core/smells.js';
import { impactBfs, traceBfs } from '../../src/core/traversal.js';
import type { QueryRow } from '../../src/core/runner.js';
import schemaText from '../../queries/schema.cypher?raw';
import { smellQueries } from './queries.js';
import { EngineError, Meter, WasmRunner, type Snapshot } from './wasm-runner.js';

declare const __CELLAR_VERSION__: string;

export const MAX_FORMULAS = 50_000;

export interface GridCell {
  row: number;
  col: number;
  a1: string;
  kind: string;
  value: string | number | boolean | null;
  formula: string | null;
  level: number | null;
}
export interface Hit {
  sheet: string;
  a1: string;
  steps: number;
}
export type ToWorker =
  | { type: 'load'; bytes: ArrayBuffer; fileName: string }
  | { type: 'select'; cell: string; mode: 'precedents' | 'dependents' | 'both' };
export type FromWorker =
  | { type: 'progress'; stage: string; done: number; total: number }
  | {
      type: 'loaded';
      fileName: string;
      counts: { sheets: number; cells: number; formulas: number };
      sheets: Array<{ name: string; used: string | null; cells: GridCell[] }>;
      findings: Finding[];
      smellMeter: Snapshot;
    }
  | { type: 'selected'; cell: string; precedents: Hit[]; dependents: Hit[]; meter: Snapshot }
  | { type: 'error'; message: string; fatal: boolean };

const engine = (f: string): string =>
  new URL(`${import.meta.env.BASE_URL}relate/${f}`, self.location.origin).href;

const ready = (async () => {
  const [relate, trap] = await Promise.all([
    import(/* @vite-ignore */ engine('relate.js')),
    import(/* @vite-ignore */ engine('trap.js')),
  ]);
  await relate.default({ module_or_path: engine('relate_bg.wasm') });
  return { RelateDb: relate.RelateDb as new () => { execute(q: string, p?: string | null): string }, isWasmTrap: trap.isWasmTrap as (e: unknown) => boolean };
})();

const post = (m: FromWorker): void => (self as unknown as Worker).postMessage(m);

let dead = false;
let current: Meter | null = null;

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function splitId(id: string): { sheet: string; a1: string } {
  const i = id.lastIndexOf('!');
  return { sheet: id.slice(0, i), a1: id.slice(i + 1) };
}

function toHits(rows: QueryRow[]): Hit[] {
  return rows.map((r) => ({ ...splitId(String(r.cell)), steps: Number(r.steps) }));
}

async function load(bytes: ArrayBuffer, fileName: string): Promise<void> {
  const { RelateDb } = await ready;
  post({ type: 'progress', stage: 'reading', done: 0, total: 1 });
  const hash = await sha256Hex(bytes);
  post({ type: 'progress', stage: 'parsing', done: 0, total: 1 });
  const model = parseWorkbook(new Uint8Array(bytes), fileName);
  const formulas = model.sheets.reduce((n, s) => n + s.cells.filter((c) => c.formula !== null).length, 0);
  if (formulas > MAX_FORMULAS) {
    post({
      type: 'error',
      message: `This workbook has ${formulas} formula cells. The page accepts up to ${MAX_FORMULAS}. Use the Cellar CLI.`,
      fatal: false,
    });
    return;
  }
  post({ type: 'progress', stage: 'deriving', done: 0, total: 1 });
  const derived = deriveAll(model);
  post({ type: 'progress', stage: 'building', done: 0, total: 1 });
  const batch = buildGraphBatch(model, derived, {
    sha256: hash,
    importedAt: new Date().toISOString(),
    cellarVersion: __CELLAR_VERSION__,
  });
  const candidate = new RelateDb();
  const meter = new Meter(new WasmRunner(candidate));
  await loadGraph(meter, batch, {
    schemaText,
    skipStatement: (s) => /^CREATE\s+FULLTEXT\s+INDEX/i.test(s),
    onProgress: (done, total) => post({ type: 'progress', stage: 'loading', done, total }),
  });
  meter.reset();
  post({ type: 'progress', stage: 'smells', done: 0, total: smellQueries.length });
  const findings = await runSmells(meter, smellQueries);
  const smellMeter = meter.snapshot();
  meter.reset();
  current = meter;

  const byId = new Map<string, number | null>();
  for (const c of batch.cells) byId.set(c.id, c.level);
  const sheets = model.sheets.map((sh) => ({
    name: sh.name,
    used: batch.sheets.find((s) => s.name === sh.name)?.used_range ?? null,
    cells: batch.cells
      .filter((c) => c.sheet === sh.name && c.kind !== 'empty')
      .map((c) => ({
        row: c.row,
        col: c.col,
        a1: c.a1,
        kind: c.kind,
        value: c.value,
        formula: c.formula,
        level: c.level,
      })),
  }));
  post({
    type: 'loaded',
    fileName,
    counts: { sheets: batch.workbook.sheets, cells: batch.workbook.cells, formulas: batch.workbook.formulas },
    sheets,
    findings,
    smellMeter,
  });
}

async function select(cell: string, mode: 'precedents' | 'dependents' | 'both'): Promise<void> {
  if (!current) return;
  current.reset();
  const precedents = mode === 'dependents' ? [] : toHits(await traceBfs(current, cell));
  const dependents = mode === 'precedents' ? [] : toHits(await impactBfs(current, [cell]));
  post({ type: 'selected', cell, precedents, dependents, meter: current.snapshot() });
}

self.onmessage = async (ev: MessageEvent<ToWorker>) => {
  if (dead) return;
  const msg = ev.data;
  try {
    if (msg.type === 'load') await load(msg.bytes, msg.fileName);
    else if (msg.type === 'select') await select(msg.cell, msg.mode);
  } catch (err) {
    const { isWasmTrap } = await ready.catch(() => ({ isWasmTrap: () => false }));
    if (isWasmTrap(err)) {
      dead = true;
      post({ type: 'error', message: 'The engine has stopped. Reload the page.', fatal: true });
      return;
    }
    const message = err instanceof EngineError || err instanceof Error ? err.message : String(err);
    post({ type: 'error', message, fatal: false });
  }
};
