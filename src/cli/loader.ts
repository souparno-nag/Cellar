import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Runner } from '../core/runner.js';
import type { GraphBatch } from '../core/types.js';
import { NodeRunner } from './node-runner.js';

/** Rows per UNWIND statement. Each statement auto-commits, so this is also the commit size. */
export const BATCH_SIZE = 2000;

type Prop = string | number | boolean | Array<string | number | boolean>;
type Row = object;

export interface LoadStats {
  rows: number;
  ms: number;
  rowsPerSecond: number;
}

export interface LoadOptions {
  /** Schema statements file text. Defaults to queries/schema.cypher. */
  schemaText?: string;
  log?: (line: string) => void;
}

export function defaultSchemaText(): string {
  const path = fileURLToPath(new URL('../../queries/schema.cypher', import.meta.url));
  return readFileSync(path, 'utf8');
}

/** Drops `//` comment lines, splits on `;`, trims, skips empties. */
export function splitStatements(text: string): string[] {
  const body = text
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n');
  return body
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Removes null/undefined values; keeps only string, number, boolean and lists of those. */
export function sanitizeProps(row: Row): Record<string, Prop> {
  const out: Record<string, Prop> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v)) {
      out[k] = v.filter((x) => x !== null && x !== undefined) as Array<string | number | boolean>;
    } else if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

export function chunk<T>(rows: T[], size: number = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

const NODE_LABELS: Array<[keyof GraphBatch, string]> = [
  ['sheets', 'Sheet'],
  ['cells', 'Cell'],
  ['ranges', 'Range'],
  ['names', 'Name'],
  ['consts', 'Const'],
];

interface RelSpec {
  key: keyof GraphBatch;
  type: string;
  from: string;
  to: string;
}

const RELS: RelSpec[] = [
  { key: 'hasSheet', type: 'HAS_SHEET', from: 'Workbook', to: 'Sheet' },
  { key: 'hasCell', type: 'HAS_CELL', from: 'Sheet', to: 'Cell' },
  { key: 'readsCell', type: 'READS', from: 'Cell', to: 'Cell' },
  { key: 'readsRange', type: 'READS', from: 'Cell', to: 'Range' },
  { key: 'coversCell', type: 'COVERS', from: 'Range', to: 'Cell' },
  { key: 'usesName', type: 'USES_NAME', from: 'Cell', to: 'Name' },
  { key: 'refersToCell', type: 'REFERS_TO', from: 'Name', to: 'Cell' },
  { key: 'refersToRange', type: 'REFERS_TO', from: 'Name', to: 'Range' },
  { key: 'down', type: 'DOWN', from: 'Cell', to: 'Cell' },
  { key: 'right', type: 'RIGHT', from: 'Cell', to: 'Cell' },
  { key: 'labelledBy', type: 'LABELLED_BY', from: 'Cell', to: 'Cell' },
  { key: 'usesConst', type: 'USES_CONST', from: 'Cell', to: 'Const' },
];

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * An inline property map such as `{id: r.id, kind: r.kind}` for the keys present in `rows`.
 * Writing properties inline in CREATE is about three times faster in Relate than
 * `SET n = r`. Keys are Cellar's own row field names, checked against an identifier
 * pattern; values still travel only in `$rows`. A key missing from a row reads as
 * null, and Relate does not store null properties.
 */
export function propMap(rows: Array<Record<string, unknown>>, source: string): string {
  const keys = new Set<string>();
  for (const row of rows) for (const k of Object.keys(row)) keys.add(k);
  if (keys.size === 0) return '';
  const parts = [...keys].sort().map((k) => {
    if (!KEY_RE.test(k)) throw new Error(`unsafe property name: ${JSON.stringify(k)}`);
    return `${k}: ${source}.${k}`;
  });
  return ` {${parts.join(', ')}}`;
}

async function runBatches(runner: Runner, cypher: string, rows: object[]): Promise<number> {
  for (const part of chunk(rows)) {
    await runner.run(cypher, { rows: part });
  }
  return rows.length;
}

/**
 * Loads a batch into an already-open writable runner: schema, then nodes, then relationships.
 * Labels and relationship types in the Cypher text are fixed constants; all values go in `$rows`.
 */
export async function loadBatch(runner: Runner, batch: GraphBatch, options: LoadOptions = {}): Promise<LoadStats> {
  const start = Date.now();
  let total = 0;

  for (const stmt of splitStatements(options.schemaText ?? defaultSchemaText())) {
    await runner.run(stmt);
  }

  const workbook = [sanitizeProps(batch.workbook)];
  total += await runBatches(runner, `UNWIND $rows AS r CREATE (n:Workbook${propMap(workbook, 'r')})`, workbook);
  for (const [key, label] of NODE_LABELS) {
    const rows = (batch[key] as Row[]).map(sanitizeProps);
    total += await runBatches(runner, `UNWIND $rows AS r CREATE (n:${label}${propMap(rows, 'r')})`, rows);
  }

  for (const spec of RELS) {
    const rows = (batch[spec.key] as Array<Row & { from: string; to: string }>).map((row) => {
      const { from, to, ...rest } = row;
      return { from, to, props: sanitizeProps(rest) };
    });
    const cypher =
      `UNWIND $rows AS r MATCH (a:${spec.from} {id: r.from}), (b:${spec.to} {id: r.to}) ` +
      `CREATE (a)-[e:${spec.type}${propMap(rows.map((x) => x.props), 'r.props')}]->(b)`;
    total += await runBatches(runner, cypher, rows);
  }

  const ms = Date.now() - start;
  const rowsPerSecond = ms > 0 ? Math.round((total / ms) * 1000) : total;
  (options.log ?? (() => undefined))(`loaded ${total} rows in ${ms} ms (${rowsPerSecond} rows/s)`);
  return { rows: total, ms, rowsPerSecond };
}

/**
 * Writes a batch to a `.rl` file. Deletes any existing file first, and deletes the
 * partial file if anything fails. Pass `:memory:` to skip the file handling.
 * After loading it checkpoints, so later read-only opens load a snapshot
 * instead of replaying the write-ahead log.
 */
export async function loadToFile(path: string, batch: GraphBatch, options: LoadOptions = {}): Promise<LoadStats> {
  const onDisk = path !== ':memory:';
  if (onDisk) rmSync(path, { recursive: true, force: true });
  try {
    const runner = new NodeRunner(path, { readOnly: false });
    const stats = await loadBatch(runner, batch, options);
    if (onDisk) runner.checkpoint();
    return stats;
  } catch (e) {
    if (onDisk && existsSync(path)) rmSync(path, { recursive: true, force: true });
    throw e;
  }
}
