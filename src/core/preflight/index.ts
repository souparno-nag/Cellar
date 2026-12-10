// Preflight entry point. No Node built-ins and no @relate/* imports allowed here.
import type { Runner } from '../runner.js';
import { computeChanges, formulaToValue } from './blast.js';
import { findCycles } from './cycles.js';
import { findPlugs } from './plugs.js';
import { findRangeChanges } from './ranges.js';
import { findBlankOrText } from './reads.js';
import { findRuns } from './runs.js';
import { buildReport } from './report.js';
import { loadContext, validateEdit } from './validate.js';
import type { Edit, PreflightQueries, PreflightReport, Suggestion, Warning } from './types.js';

export type { Edit, PreflightQueries, PreflightReport } from './types.js';

/**
 * Runs the preflight stages over `edits`, which must already have a valid shape
 * (exactly one of formula or value each, no duplicate cells, at least one edit).
 * Later stages run for valid edits only; the Warnings of invalid edits are kept.
 * The report holds no timestamps or random values.
 */
export async function preflightEdits(
  runner: Runner,
  queries: PreflightQueries,
  edits: Edit[],
): Promise<PreflightReport> {
  const ctx = await loadContext(runner, queries, edits);
  const checks = edits.map((e) => validateEdit(ctx, e));
  const warnings: Warning[] = checks.flatMap((c) => c.warnings);
  const suggestions: Suggestion[] = [];

  const validEdits = checks.filter((c) => c.valid).map((c) => c.edit);
  const validIds = validEdits.map((e) => e.cell);

  const changes = await computeChanges(runner, validIds);
  warnings.push(...formulaToValue(ctx, validEdits));
  warnings.push(
    ...(await findPlugs(runner, queries, validIds, changes.dependents, edits.map((e) => e.cell))),
  );

  const runs = await findRuns(runner, queries, ctx, validEdits);
  warnings.push(...runs.warnings);
  suggestions.push(...runs.suggestions);
  warnings.push(...(await findCycles(runner, queries, ctx, validEdits)));
  warnings.push(...(await findRangeChanges(runner, queries, ctx, validEdits)));
  warnings.push(...(await findBlankOrText(runner, queries, ctx, validEdits)));

  return buildReport({
    cells: changes.cells,
    outputs: changes.outputs,
    max_steps: changes.max_steps,
    warnings,
    suggestions,
  });
}
