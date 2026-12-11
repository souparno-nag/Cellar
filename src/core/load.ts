import type { Runner } from './runner.js';
import type { GraphBatch } from './types.js';

/** Rows per UNWIND statement. Each statement auto-commits, so this is also the commit size. */
export const BATCH_SIZE = 2000;

type Prop = string | number | boolean | Array<string | number | boolean>;
type Row = object;

export interface LoadGraphOptions {
  /** Schema statements file text. Core never reads files. */
  schemaText: string;
  /** Return true to skip a schema statement (the browser skips the full-text index). */
  skipStatement?: (statement: string) => boolean;
  /** Called after every batch with rows done and rows total. */
  onProgress?: (done: number, total: number) => void;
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

async function runBatches(
  runner: Runner,
  cypher: string,
  rows: object[],
  onBatch: (n: number) => void,
): Promise<number> {
  for (const part of chunk(rows)) {
    await runner.run(cypher, { rows: part });
    onBatch(part.length);
  }
  return rows.length;
}

/**
 * Loads a batch into an already-open writable runner: schema, then nodes, then relationships.
 * Labels and relationship types in the Cypher text are fixed constants; all values go in `$rows`.
 * Returns the number of rows loaded.
 */
export async function loadGraph(runner: Runner, batch: GraphBatch, options: LoadGraphOptions): Promise<number> {
  let total = 0;
  let done = 0;
  const grand =
    1 +
    NODE_LABELS.reduce((n, [key]) => n + (batch[key] as Row[]).length, 0) +
    RELS.reduce((n, spec) => n + (batch[spec.key] as Row[]).length, 0);
  const onBatch = (n: number): void => {
    done += n;
    options.onProgress?.(done, grand);
  };

  for (const stmt of splitStatements(options.schemaText)) {
    if (options.skipStatement?.(stmt)) continue;
    await runner.run(stmt);
  }

  const workbook = [sanitizeProps(batch.workbook)];
  total += await runBatches(runner, `UNWIND $rows AS r CREATE (n:Workbook${propMap(workbook, 'r')})`, workbook, onBatch);
  for (const [key, label] of NODE_LABELS) {
    const rows = (batch[key] as Row[]).map(sanitizeProps);
    total += await runBatches(runner, `UNWIND $rows AS r CREATE (n:${label}${propMap(rows, 'r')})`, rows, onBatch);
  }

  for (const spec of RELS) {
    const rows = (batch[spec.key] as Array<Row & { from: string; to: string }>).map((row) => {
      const { from, to, ...rest } = row;
      return { from, to, props: sanitizeProps(rest) };
    });
    const cypher =
      `UNWIND $rows AS r MATCH (a:${spec.from} {id: r.from}), (b:${spec.to} {id: r.to}) ` +
      `CREATE (a)-[e:${spec.type}${propMap(rows.map((x) => x.props), 'r.props')}]->(b)`;
    total += await runBatches(runner, cypher, rows, onBatch);
  }
  return total;
}
