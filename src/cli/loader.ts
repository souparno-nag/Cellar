import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadGraph } from '../core/load.js';
import type { Runner } from '../core/runner.js';
import type { GraphBatch } from '../core/types.js';
import { NodeRunner } from './node-runner.js';

export { BATCH_SIZE, chunk, propMap, sanitizeProps, splitStatements } from '../core/load.js';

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

/**
 * Loads a batch into an already-open writable runner: schema, then nodes, then relationships.
 * Labels and relationship types in the Cypher text are fixed constants; all values go in `$rows`.
 */
export async function loadBatch(runner: Runner, batch: GraphBatch, options: LoadOptions = {}): Promise<LoadStats> {
  const start = Date.now();
  const total = await loadGraph(runner, batch, { schemaText: options.schemaText ?? defaultSchemaText() });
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
