import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { QueryRow } from '../core/runner.js';
import { splitStatements } from './loader.js';
import { impactBfs } from '../core/traversal.js';
import { NodeRunner } from './node-runner.js';

/** Failure of the impact command; the CLI prints the message and exits non-zero. */
export class ImpactError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImpactError';
  }
}

export function impactQueryText(): string {
  const path = fileURLToPath(new URL('../../queries/impact.cypher', import.meta.url));
  const [stmt] = splitStatements(readFileSync(path, 'utf8'));
  return stmt;
}

function show(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

export function formatImpact(rows: QueryRow[]): string {
  const header = ['cell', 'formula', 'step', 'output'];
  const lines = [header.join('\t')];
  for (const r of rows) {
    lines.push(
      [r.cell, r.formula, r.steps, r.is_output ? 'output' : ''].map(show).join('\t'),
    );
  }
  return lines.join('\n');
}

/** Opens the store read-only, checks every cell exists, and returns the impact rows. */
export async function runImpact(store: string, cellIds: string[]): Promise<QueryRow[]> {
  if (!existsSync(store)) throw new ImpactError(`store not found: ${store}`);
  const runner = new NodeRunner(store, { readOnly: true });
  for (const id of cellIds) {
    const found = await runner.run('MATCH (c:Cell {id: $id}) RETURN c.id AS id', { id });
    if (found.length === 0) throw new ImpactError(`cell not found in ${store}: ${id}`);
  }
  // Breadth-first fallback (Req 15.5); impact.cypher remains the golden-proven reference.
  return impactBfs(runner, cellIds);
}
