import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { QueryRow } from '../core/runner.js';
import { splitStatements } from './loader.js';
import { traceBfs } from '../core/traversal.js';
import { NodeRunner } from './node-runner.js';

/** Failure of the trace command; the CLI prints the message and exits non-zero. */
export class TraceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TraceError';
  }
}

export function traceQueryText(): string {
  const path = fileURLToPath(new URL('../../queries/trace.cypher', import.meta.url));
  const [stmt] = splitStatements(readFileSync(path, 'utf8'));
  return stmt;
}

function show(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

export function formatTrace(rows: QueryRow[]): string {
  const header = ['cell', 'kind', 'formula', 'value', 'step', 'row_label', 'col_label'];
  const lines = [header.join('\t')];
  for (const r of rows) {
    lines.push(
      [r.cell, r.kind, r.formula, r.value, r.steps, r.row_label, r.col_label].map(show).join('\t'),
    );
  }
  return lines.join('\n');
}

/** Opens the store read-only, checks the cell exists, and returns the trace rows. */
export async function runTrace(store: string, cellId: string): Promise<QueryRow[]> {
  if (!existsSync(store)) throw new TraceError(`store not found: ${store}`);
  const runner = new NodeRunner(store, { readOnly: true });
  const found = await runner.run('MATCH (c:Cell {id: $id}) RETURN c.id AS id', { id: cellId });
  if (found.length === 0) throw new TraceError(`cell not found in ${store}: ${cellId}`);
  // Breadth-first fallback (Req 14.5); trace.cypher remains the golden-proven reference.
  return traceBfs(runner, cellId);
}
