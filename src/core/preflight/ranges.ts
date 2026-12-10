// Preflight stage 8: range-changes.
// No Node built-ins and no @relate/* imports allowed here.
import type { RangeRef } from '../formula/refs.js';
import type { Runner } from '../runner.js';
import { a1Address, type Bounds } from '../types.js';
import { parseCellId } from './address.js';
import { LIST_CAP, SEVERITY_OF } from './report.js';
import { CHUNK_SIZE, readCovered } from './store.js';
import type { Edit, PreflightQueries, Warning } from './types.js';
import type { PreflightContext } from './validate.js';

function strip(formula: string): string {
  return formula.startsWith('=') ? formula.slice(1) : formula;
}

function rangesOf(ctx: PreflightContext, formula: string, sheet: string): RangeRef[] {
  const out: RangeRef[] = [];
  for (const ref of ctx.resolver.resolveFormula(strip(formula), sheet).reads) {
    const target = ref.kind === 'name' ? ref.target : ref;
    if (target !== null && target.kind === 'range') out.push(target);
  }
  return out;
}

const key = (r: RangeRef): string => `${r.sheet.toLowerCase()}!${r.r0},${r.c0},${r.r1},${r.c1}`;

function inside(sheet: string, row: number, col: number, ranges: readonly RangeRef[]): boolean {
  const s = sheet.toLowerCase();
  return ranges.some(
    (r) => r.sheet.toLowerCase() === s && row >= r.r0 && row <= r.r1 && col >= r.c0 && col <= r.c1,
  );
}

/**
 * Populated cells covered by `from` and by none of `excluded`, in row order. Stops once more
 * than LIST_CAP are found, so the report can detect truncation.
 */
async function populatedIn(
  runner: Runner,
  queries: PreflightQueries,
  from: readonly RangeRef[],
  excluded: readonly RangeRef[],
): Promise<string[]> {
  const found = new Set<string>();
  for (const r of from) {
    const b: Bounds = { r0: r.r0, c0: r.c0, r1: r.r1, c1: r.c1 };
    let batch: string[] = [];
    const flush = async (): Promise<void> => {
      if (batch.length > 0) for (const id of await readCovered(runner, queries, batch)) found.add(id);
      batch = [];
    };
    for (let row = b.r0; row <= b.r1 && found.size <= LIST_CAP; row++) {
      for (let col = b.c0; col <= b.c1; col++) {
        if (inside(r.sheet, row, col, excluded)) continue;
        batch.push(`${r.sheet}!${a1Address(row, col)}`);
        if (batch.length >= CHUNK_SIZE) {
          await flush();
          if (found.size > LIST_CAP) break;
        }
      }
    }
    if (found.size <= LIST_CAP) await flush();
    if (found.size > LIST_CAP) break;
  }
  return [...found].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).slice(0, LIST_CAP + 1);
}

/** For each valid formula edit on a formula Cell, reports range bounds that changed. */
export async function findRangeChanges(
  runner: Runner,
  queries: PreflightQueries,
  ctx: PreflightContext,
  validEdits: readonly Edit[],
): Promise<Warning[]> {
  const warnings: Warning[] = [];
  for (const e of validEdits) {
    if (!('formula' in e)) continue;
    const stored = ctx.cells.get(e.cell);
    const addr = parseCellId(e.cell);
    if (stored === undefined || stored.kind !== 'formula' || stored.formula === null || addr === null) continue;
    const sheet = ctx.sheetByLower.get(addr.sheet.toLowerCase())?.name ?? addr.sheet;

    const oldRanges = rangesOf(ctx, stored.formula, sheet);
    const newRanges = rangesOf(ctx, e.formula, sheet);
    const newKeys = new Set(newRanges.map(key));
    const oldKeys = new Set(oldRanges.map(key));
    const oldOnly = oldRanges.filter((r) => !newKeys.has(key(r)));
    const newOnly = newRanges.filter((r) => !oldKeys.has(key(r)));
    // A bound changed only when a range disappeared and another appeared.
    if (oldOnly.length === 0 || newOnly.length === 0) continue;

    const stops = await populatedIn(runner, queries, oldOnly, newRanges);
    const starts = await populatedIn(runner, queries, newOnly, oldRanges);
    warnings.push({
      code: 'range-changes',
      severity: SEVERITY_OF['range-changes'],
      cell: e.cell,
      message:
        `the ranges read by ${e.cell} change: ${stops.length} cell(s) stop being counted ` +
        `and ${starts.length} cell(s) start being counted`,
      stops_counted: stops,
      starts_counted: starts,
    });
  }
  return warnings;
}
