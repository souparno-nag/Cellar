// Derived properties: neighbours and labels (SCC and level are added in a later task).
// No Node built-ins and no @relate/* imports allowed here.

import type { LabelledByRow, NeighbourRow, ParsedCell, SheetModel, WorkbookModel } from './types.js';
import { cellId } from './types.js';

export const MAX_LABEL_DISTANCE = 20;

export interface NeighbourDerived {
  down: NeighbourRow[];
  right: NeighbourRow[];
  labelledBy: LabelledByRow[];
}

/** A label cell is a typed-text cell with no formula. */
function isLabelCell(c: ParsedCell): boolean {
  return c.formula === null && c.sheetjsType === 's';
}

/** Cells that receive labels: formula cells and non-text typed cells. */
function needsLabel(c: ParsedCell): boolean {
  return c.formula !== null || c.sheetjsType !== 's';
}

function deriveSheet(sheet: SheetModel, out: NeighbourDerived): void {
  const at = new Map<string, ParsedCell>();
  const byRow = new Map<number, ParsedCell[]>();
  const byCol = new Map<number, ParsedCell[]>();
  for (const c of sheet.cells) {
    at.set(`${c.row},${c.col}`, c);
    let r = byRow.get(c.row);
    if (!r) byRow.set(c.row, (r = []));
    r.push(c);
    let k = byCol.get(c.col);
    if (!k) byCol.set(c.col, (k = []));
    k.push(c);
  }

  for (const cells of byRow.values()) {
    cells.sort((a, b) => a.col - b.col);
    for (let i = 0; i + 1 < cells.length; i++) {
      const a = cells[i]!;
      const b = cells[i + 1]!;
      out.right.push({
        from: cellId(sheet.name, a.row, a.col),
        to: cellId(sheet.name, b.row, b.col),
        gap: b.col - a.col - 1,
      });
    }
  }
  for (const cells of byCol.values()) {
    cells.sort((a, b) => a.row - b.row);
    for (let i = 0; i + 1 < cells.length; i++) {
      const a = cells[i]!;
      const b = cells[i + 1]!;
      out.down.push({
        from: cellId(sheet.name, a.row, a.col),
        to: cellId(sheet.name, b.row, b.col),
        gap: b.row - a.row - 1,
      });
    }
  }

  for (const c of sheet.cells) {
    if (!needsLabel(c)) continue;
    const from = cellId(sheet.name, c.row, c.col);
    for (let d = 1; d <= MAX_LABEL_DISTANCE && c.col - d >= 0; d++) {
      const n = at.get(`${c.row},${c.col - d}`);
      if (n && isLabelCell(n)) {
        out.labelledBy.push({ from, to: cellId(sheet.name, n.row, n.col), axis: 'row', distance: d });
        break;
      }
    }
    for (let d = 1; d <= MAX_LABEL_DISTANCE && c.row - d >= 0; d++) {
      const n = at.get(`${c.row - d},${c.col}`);
      if (n && isLabelCell(n)) {
        out.labelledBy.push({ from, to: cellId(sheet.name, n.row, n.col), axis: 'col', distance: d });
        break;
      }
    }
  }
}

/** Compute DOWN/RIGHT neighbours (with gap) and LABELLED_BY rows for every sheet. */
export function deriveNeighbours(model: WorkbookModel): NeighbourDerived {
  const out: NeighbourDerived = { down: [], right: [], labelledBy: [] };
  for (const sheet of model.sheets) deriveSheet(sheet, out);
  return out;
}
