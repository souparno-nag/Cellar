// Preflight stage 5: plug-will-not-update.
// No Node built-ins and no @relate/* imports allowed here.
import type { Runner } from '../runner.js';
import { readPlugs } from './store.js';
import { SEVERITY_OF } from './report.js';
import type { PreflightQueries, Warning } from './types.js';

/**
 * The impact set is the valid edited ids plus their dependents. A typed number beside an impacted
 * formula, with a formula of the same shape on its other side, keeps its value after the edit.
 * Plugs that are themselves edited are dropped.
 */
export async function findPlugs(
  runner: Runner,
  queries: PreflightQueries,
  validIds: readonly string[],
  dependents: readonly string[],
  editedIds: readonly string[],
): Promise<Warning[]> {
  const impact = [...new Set([...validIds, ...dependents])];
  if (impact.length === 0) return [];
  const edited = new Set(editedIds);
  const seen = new Set<string>();
  const out: Warning[] = [];
  for (const p of await readPlugs(runner, queries, impact)) {
    if (edited.has(p.plug)) continue;
    const key = `${p.plug}\u0000${p.beside}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      code: 'plug-will-not-update',
      severity: SEVERITY_OF['plug-will-not-update'],
      cell: p.plug,
      message:
        `${p.plug} is a typed ${String(p.value)} beside ${p.beside} and a copy of =${p.neighbour_formula}; ` +
        `it keeps ${String(p.value)} after this edit`,
    });
  }
  return out;
}
