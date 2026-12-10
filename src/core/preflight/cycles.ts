// Preflight stage 7: creates-cycle.
// No Node built-ins and no @relate/* imports allowed here.
import type { CellRef, RangeRef } from '../formula/refs.js';
import type { Runner } from '../runner.js';
import { a1Address } from '../types.js';
import { enumerateCellIds, parseCellId } from './address.js';
import { SEVERITY_OF } from './report.js';
import { readCovered, readReaders } from './store.js';
import type { Edit, PreflightQueries, Warning } from './types.js';
import type { PreflightContext } from './validate.js';

/** Cells that the new formula of an edited Cell reads, as ids. */
async function newReads(
  runner: Runner,
  queries: PreflightQueries,
  ctx: PreflightContext,
  cell: string,
  formula: string,
): Promise<Set<string>> {
  const addr = parseCellId(cell);
  const out = new Set<string>();
  if (addr === null) return out;
  const sheetName = ctx.sheetByLower.get(addr.sheet.toLowerCase())?.name ?? addr.sheet;
  const text = formula.startsWith('=') ? formula.slice(1) : formula;

  const direct = (r: CellRef): void => {
    out.add(`${r.sheet}!${a1Address(r.row, r.col)}`);
  };
  const range = async (r: RangeRef): Promise<void> => {
    const used = ctx.sheetByLower.get(r.sheet.toLowerCase())?.usedRange ?? null;
    if (used === null) return;
    const b = {
      r0: Math.max(r.r0, used.r0),
      c0: Math.max(r.c0, used.c0),
      r1: Math.min(r.r1, used.r1),
      c1: Math.min(r.c1, used.c1),
    };
    if (b.r0 <= b.r1 && b.c0 <= b.c1) {
      for (const id of await readCovered(runner, queries, enumerateCellIds(r.sheet, b))) out.add(id);
    }
    // The edited Cell itself, when inside the range, is read by the new formula.
    if (
      r.sheet.toLowerCase() === addr.sheet.toLowerCase() &&
      addr.row >= r.r0 && addr.row <= r.r1 && addr.col >= r.c0 && addr.col <= r.c1
    ) {
      out.add(cell);
    }
  };

  for (const ref of ctx.resolver.resolveFormula(text, sheetName).reads) {
    const target = ref.kind === 'name' ? ref.target : ref;
    if (target === null) continue;
    if (target.kind === 'cell') direct(target);
    else await range(target);
  }
  return out;
}

/**
 * A cycle through edited Cell `e` exists when `e` is among its own dependents in the edited
 * graph: the Store's readers, minus the old reads of edited Cells, plus the new reads of
 * every valid formula edit.
 */
export async function findCycles(
  runner: Runner,
  queries: PreflightQueries,
  ctx: PreflightContext,
  validEdits: readonly Edit[],
): Promise<Warning[]> {
  const editedIds = new Set(validEdits.map((e) => e.cell));
  const formulaEdits = validEdits.filter((e): e is { cell: string; formula: string } => 'formula' in e);
  if (formulaEdits.length === 0) return [];

  // n -> edited formula cells whose new formula reads n.
  const overlay = new Map<string, string[]>();
  for (const e of formulaEdits) {
    for (const n of await newReads(runner, queries, ctx, e.cell, e.formula)) {
      const list = overlay.get(n);
      if (list) list.push(e.cell);
      else overlay.set(n, [e.cell]);
    }
  }

  const storeReaders = new Map<string, string[]>();
  const readersOf = async (frontier: string[]): Promise<void> => {
    const missing = frontier.filter((id) => !storeReaders.has(id));
    for (const id of missing) storeReaders.set(id, []);
    if (missing.length === 0) return;
    for (const row of await readReaders(runner, queries, missing)) storeReaders.get(row.from)?.push(row.reader);
  };

  const warnings: Warning[] = [];
  for (const e of formulaEdits) {
    const visited = new Set<string>();
    let frontier = [e.cell];
    let reached = false;
    while (frontier.length > 0 && !reached) {
      await readersOf(frontier);
      const next: string[] = [];
      for (const n of frontier) {
        const readers = [
          ...(storeReaders.get(n) ?? []).filter((r) => !editedIds.has(r)),
          ...(overlay.get(n) ?? []),
        ];
        for (const r of readers) {
          if (r === e.cell) {
            reached = true;
            break;
          }
          if (!visited.has(r)) {
            visited.add(r);
            next.push(r);
          }
        }
        if (reached) break;
      }
      frontier = next;
    }
    if (reached) {
      warnings.push({
        code: 'creates-cycle',
        severity: SEVERITY_OF['creates-cycle'],
        cell: e.cell,
        message: `after this edit ${e.cell} depends on itself`,
      });
    }
  }
  return warnings;
}
