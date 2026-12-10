// Preflight stages 3 and 4: changes and formula-to-value.
// No Node built-ins and no @relate/* imports allowed here.
import type { Runner } from '../runner.js';
import { impactBfs } from '../traversal.js';
import type { PreflightContext } from './validate.js';
import { SEVERITY_OF } from './report.js';
import type { Edit, Warning } from './types.js';

export interface Changes {
  /** Number of dependents of the valid edited cells. */
  cells: number;
  /** Ids of dependents nothing reads, in id order. */
  outputs: string[];
  /** Largest step count, 0 when there are no dependents. */
  max_steps: number;
  /** Ids of every dependent. */
  dependents: string[];
}

/** Stage 3: dependents of the valid edited cells, from the Traversal_Module. */
export async function computeChanges(runner: Runner, validIds: readonly string[]): Promise<Changes> {
  const rows = validIds.length === 0 ? [] : await impactBfs(runner, [...validIds]);
  let maxSteps = 0;
  const outputs: string[] = [];
  for (const r of rows) {
    maxSteps = Math.max(maxSteps, Number(r.steps));
    if (r.is_output === true) outputs.push(String(r.cell));
  }
  return {
    cells: rows.length,
    outputs: outputs.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    max_steps: maxSteps,
    dependents: rows.map((r) => String(r.cell)),
  };
}

/** Stage 4: a value edit on a Cell that holds a formula. */
export function formulaToValue(ctx: PreflightContext, validEdits: readonly Edit[]): Warning[] {
  const out: Warning[] = [];
  for (const e of validEdits) {
    if ('formula' in e) continue;
    const row = ctx.cells.get(e.cell);
    if (row?.kind !== 'formula') continue;
    out.push({
      code: 'formula-to-value',
      severity: SEVERITY_OF['formula-to-value'],
      cell: e.cell,
      message: `${e.cell} holds the formula =${row.formula ?? ''}; this edit replaces it with the typed value ${String(e.value)}`,
    });
  }
  return out;
}
