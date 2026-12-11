// Preflight stage 9: reads-blank-or-text.
// No Node built-ins and no @relate/* imports allowed here.
import { hasInfixArithmetic } from '../formula/arith.js';
import { tokenize } from '../formula/tokenizer.js';
import type { Runner } from '../runner.js';
import { a1Address } from '../types.js';
import { inBounds, parseCellId } from './address.js';
import { SEVERITY_OF } from './report.js';
import { readCells } from './store.js';
import type { Edit, PreflightQueries, Warning } from './types.js';
import type { PreflightContext } from './validate.js';

/** Kind of a target after all the edits are applied; null when the edits do not decide it. */
/** True for text that Excel converts to a number in arithmetic, such as "36" or " 1e3". */
export function isNumericText(v: unknown): boolean {
  return typeof v === 'string' && /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/.test(v);
}

function editedKind(edit: Edit | undefined): 'label' | 'other' | null {
  if (edit === undefined) return null;
  if ('formula' in edit) return 'other';
  return typeof edit.value === 'string' && !isNumericText(edit.value) ? 'label' : 'other';
}

/** One Warning per new direct reference to a blank cell, or to a label in arithmetic. */
export async function findBlankOrText(
  runner: Runner,
  queries: PreflightQueries,
  ctx: PreflightContext,
  validEdits: readonly Edit[],
): Promise<Warning[]> {
  const editByCell = new Map(validEdits.map((e) => [e.cell, e] as const));
  const warnings: Warning[] = [];

  for (const e of validEdits) {
    if (!('formula' in e)) continue;
    const addr = parseCellId(e.cell);
    if (addr === null) continue;
    const sheet = ctx.sheetByLower.get(addr.sheet.toLowerCase())?.name ?? addr.sheet;
    const text = e.formula.startsWith('=') ? e.formula.slice(1) : e.formula;
    const arith = hasInfixArithmetic(tokenize(text));

    const targets = new Map<string, { sheet: string; row: number; col: number }>();
    for (const ref of ctx.resolver.resolveFormula(text, sheet).reads) {
      if (ref.kind !== 'cell') continue;
      targets.set(`${ref.sheet}!${a1Address(ref.row, ref.col)}`, ref);
    }
    if (targets.size === 0) continue;

    const rows = new Map((await readCells(runner, queries, [...targets.keys()])).map((r) => [r.cell, r] as const));
    for (const [id, t] of [...targets].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const decided = editedKind(editByCell.get(id));
      const node = rows.get(id);
      let blank: boolean;
      let label: boolean;
      if (decided !== null) {
        blank = false;
        label = decided === 'label';
      } else if (node !== undefined) {
        blank = node.kind === 'empty';
        label = node.kind === 'label' && !isNumericText(node.value);
      } else {
        blank = inBounds(t.row, t.col, ctx.sheetByLower.get(t.sheet.toLowerCase())?.usedRange ?? null);
        label = false;
      }
      if (blank) {
        warnings.push({
          code: 'reads-blank-or-text',
          severity: SEVERITY_OF['reads-blank-or-text'],
          cell: e.cell,
          message: `the formula reads ${id}, which is blank`,
        });
      } else if (label && arith) {
        warnings.push({
          code: 'reads-blank-or-text',
          severity: SEVERITY_OF['reads-blank-or-text'],
          cell: e.cell,
          message: `the formula uses ${id}, which holds text, in arithmetic`,
        });
      }
    }
  }
  return warnings;
}
