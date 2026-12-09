import { existsSync } from 'node:fs';
import type { QueryRow } from '../core/runner.js';
import { NodeRunner } from './node-runner.js';

/** Failure of the query command; the CLI prints the message and exits non-zero. */
export class QueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QueryError';
  }
}

/** One JSON object per row, so any column type prints unambiguously. */
export function formatQuery(rows: QueryRow[]): string {
  if (rows.length === 0) return '(no rows)';
  return rows.map((r) => JSON.stringify(r)).join('\n');
}

/**
 * Opens the store read-only and runs the statement. A missing path is
 * rejected before opening so no file is ever created. Relate's own error
 * (including write attempts on a read-only open) propagates unchanged.
 */
export async function runQuery(store: string, cypher: string): Promise<QueryRow[]> {
  if (!existsSync(store)) throw new QueryError(`store not found: ${store}`);
  const runner = new NodeRunner(store, { readOnly: true });
  return runner.run(cypher);
}
