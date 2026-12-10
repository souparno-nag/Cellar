// Preflight stage 6: breaks-run and fixes-run.
// No Node built-ins and no @relate/* imports allowed here.
import { toR1C1 } from '../formula/r1c1.js';
import type { Runner } from '../runner.js';
import { rangeId } from '../types.js';
import { parseCellId } from './address.js';
import { SEVERITY_OF } from './report.js';
import { readNeighbours, type Dir, type NeighbourRow } from './store.js';
import type { Edit, PreflightQueries, Suggestion, Warning } from './types.js';
import type { PreflightContext } from './validate.js';

export interface RunFindings {
  warnings: Warning[];
  suggestions: Suggestion[];
}

const AXES: ReadonlyArray<readonly [Dir, Dir]> = [
  ['up', 'down'],
  ['left', 'right'],
];

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * For each valid formula edit on a formula Cell, compares the new R1C1_Form with the Cell's
 * neighbours on each axis. A neighbour's effective form is the new one when it is also edited by
 * a formula, none when edited by a value, and the Store's otherwise.
 */
export async function findRuns(
  runner: Runner,
  queries: PreflightQueries,
  ctx: PreflightContext,
  validEdits: readonly Edit[],
): Promise<RunFindings> {
  const newForm = new Map<string, string>();
  const valueEdited = new Set<string>();
  for (const e of validEdits) {
    if ('formula' in e) {
      const a = parseCellId(e.cell);
      if (a === null) continue;
      newForm.set(e.cell, toR1C1(e.formula.startsWith('=') ? e.formula.slice(1) : e.formula, a.row, a.col));
    } else {
      valueEdited.add(e.cell);
    }
  }

  const effective = (n: NeighbourRow): string | null => {
    const edited = newForm.get(n.cell);
    if (edited !== undefined) return edited;
    if (valueEdited.has(n.cell)) return null;
    return n.kind === 'formula' ? n.r1c1 : null;
  };

  const warnings: Warning[] = [];
  const suggestions: Suggestion[] = [];

  for (const e of validEdits) {
    const next = newForm.get(e.cell);
    const stored = ctx.cells.get(e.cell);
    if (next === undefined || stored === undefined || stored.kind !== 'formula') continue;
    const old = stored.r1c1;

    const rows = await readNeighbours(runner, queries, [e.cell], ['up', 'down', 'left', 'right']);
    for (const [d1, d2] of AXES) {
      const a = rows.find((r) => r.dir === d1);
      const b = rows.find((r) => r.dir === d2);
      if (!a || !b) continue;
      const fa = effective(a);
      const fb = effective(b);
      if (fa === null || fa !== fb) continue;
      const n = fa;
      const breaks = old === n && next !== n;
      const fixes = old !== n && next === n;
      if (!breaks && !fixes) continue;

      // Walk the whole Run in both directions before anything is capped.
      const members = new Set<string>([e.cell]);
      for (const dir of [d1, d2]) {
        let cur = e.cell;
        for (;;) {
          const step = (await readNeighbours(runner, queries, [cur], [dir])).find((r) => r.from === cur);
          if (!step || members.has(step.cell) || effective(step) !== n) break;
          members.add(step.cell);
          cur = step.cell;
        }
      }
      const cells = [...members].sort(compare);
      let r0 = Infinity, c0 = Infinity, r1 = -1, c1 = -1;
      let sheet = '';
      for (const id of cells) {
        const p = parseCellId(id);
        if (p === null) continue;
        sheet = p.sheet;
        r0 = Math.min(r0, p.row); c0 = Math.min(c0, p.col);
        r1 = Math.max(r1, p.row); c1 = Math.max(c1, p.col);
      }
      const run = rangeId(sheet, r0, c0, r1, c1);

      if (breaks) {
        warnings.push({
          code: 'breaks-run',
          severity: SEVERITY_OF['breaks-run'],
          cell: e.cell,
          run,
          message: `${e.cell} sits in a run of ${cells.length} cells on ${run} that share one formula pattern; this edit makes it differ`,
        });
        suggestions.push({ code: 'apply-to-run', cells });
      } else {
        warnings.push({
          code: 'fixes-run',
          severity: SEVERITY_OF['fixes-run'],
          cell: e.cell,
          run,
          message: `this edit makes ${e.cell} match the formula pattern of the run on ${run}`,
        });
      }
    }
  }
  return { warnings, suggestions };
}
