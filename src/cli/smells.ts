import { existsSync } from 'node:fs';
import { runSmells, unknownSmells, type Finding } from '../core/smells.js';
import { NodeRunner } from './node-runner.js';
import { loadSmellQueries } from './query-files.js';

/** Failure of the smells command; the CLI prints the message and exits non-zero. */
export class SmellsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmellsError';
  }
}

/** Opens the store read-only, validates `--only`, and returns sorted findings. */
export async function runSmellsCommand(store: string, only?: string[]): Promise<Finding[]> {
  if (!existsSync(store)) throw new SmellsError(`store not found: ${store}`);
  const queries = loadSmellQueries();
  const names = (only ?? []).flatMap((s) => s.split(/[,\s]+/)).filter((s) => s.length > 0);
  if (only) {
    const unknown = unknownSmells(queries, names);
    if (unknown.length > 0) {
      throw new SmellsError(
        `Unknown smell "${unknown[0]}". Known smells: ${queries.map((q) => q.name).join(', ')}`,
      );
    }
  }
  const runner = new NodeRunner(store, { readOnly: true });
  return runSmells(runner, queries, only ? names : undefined);
}

export function formatFindings(findings: Finding[], json: boolean): string {
  if (json) return JSON.stringify(findings, null, 2);
  if (findings.length === 0) return 'No findings.';
  const lines = ['severity\tsmell\tcell\tevidence'];
  for (const f of findings) {
    lines.push([f.severity, f.smell, f.cell, JSON.stringify(f.evidence)].join('\t'));
  }
  return lines.join('\n');
}
