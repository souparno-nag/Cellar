// Store reads for preflight. No Node built-ins allowed here.
import type { QueryRow, Runner } from '../runner.js';
import type { PreflightQueries } from './types.js';

/** Lists longer than this are sent in several queries. */
export const CHUNK_SIZE = 2000;

export type Dir = 'up' | 'down' | 'left' | 'right';

export interface SheetRow { name: string; used_range: string | null }
export interface NameRow { name: string; scope: string | null; refers_to: string }
export interface CellRow {
  cell: string;
  sheet: string;
  row: number;
  col: number;
  kind: string;
  vtype: string | null;
  value: string | number | boolean | null;
  formula: string | null;
  r1c1: string | null;
  arith: boolean | null;
  scc: number | null;
}
export interface NeighbourRow {
  dir: Dir;
  from: string;
  cell: string;
  kind: string;
  r1c1: string | null;
  formula: string | null;
}
export interface PlugRow {
  plug: string;
  value: number | null;
  beside: string;
  neighbour_formula: string;
}
export interface ReaderRow { from: string; reader: string }

/** Runs `text` once per chunk of `list`, passing the chunk as `key`, and joins the rows. */
async function chunked(
  runner: Runner,
  text: string,
  key: string,
  list: readonly string[],
  extra: Record<string, unknown> = {},
): Promise<QueryRow[]> {
  const rows: QueryRow[] = [];
  for (let i = 0; i < list.length; i += CHUNK_SIZE) {
    rows.push(...(await runner.run(text, { ...extra, [key]: list.slice(i, i + CHUNK_SIZE) })));
  }
  return rows;
}

export async function readSheets(runner: Runner, q: PreflightQueries): Promise<SheetRow[]> {
  return (await runner.run(q.sheets, {})) as unknown as SheetRow[];
}

export async function readNames(runner: Runner, q: PreflightQueries): Promise<NameRow[]> {
  return (await runner.run(q.names, {})) as unknown as NameRow[];
}

/** One row per id that has a Cell node. */
export async function readCells(runner: Runner, q: PreflightQueries, ids: readonly string[]): Promise<CellRow[]> {
  return (await chunked(runner, q.cells, 'ids', ids)) as unknown as CellRow[];
}

/** Gap-0 neighbours of the frontier in the given directions. */
export async function readNeighbours(
  runner: Runner,
  q: PreflightQueries,
  frontier: readonly string[],
  dirs: readonly Dir[],
): Promise<NeighbourRow[]> {
  return (await chunked(runner, q.neighbours, 'frontier', frontier, { dirs: [...dirs] })) as unknown as NeighbourRow[];
}

export async function readPlugs(runner: Runner, q: PreflightQueries, ids: readonly string[]): Promise<PlugRow[]> {
  return (await chunked(runner, q.plugs, 'ids', ids)) as unknown as PlugRow[];
}

export async function readReaders(runner: Runner, q: PreflightQueries, frontier: readonly string[]): Promise<ReaderRow[]> {
  return (await chunked(runner, q.readers, 'frontier', frontier)) as unknown as ReaderRow[];
}

/** The ids, from the given list, that exist and are not empty. */
export async function readCovered(runner: Runner, q: PreflightQueries, ids: readonly string[]): Promise<string[]> {
  return (await chunked(runner, q.covered, 'ids', ids)).map((r) => r.cell as string);
}
