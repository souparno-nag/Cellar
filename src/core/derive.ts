// Derived properties: neighbours, labels, SCC and level.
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

// ---------- SCC and level ----------

export interface GraphProps {
  /** Shared id for cells in a cycle (component size > 1 or a self-read); null otherwise. */
  scc: number | null;
  /** Longest chain of formulas from an input cell; shared by all cells of a component. */
  level: number;
}

/**
 * Iterative Tarjan SCC plus level over a precedent graph.
 * `ids` lists every cell id; `precedents` maps a cell id to the cell ids it reads
 * (ranges already expanded to covered cells by the caller). Ids missing from `ids`
 * are ignored. No recursion, so very long chains are safe.
 */
export function deriveGraphProps(
  ids: readonly string[],
  precedents: ReadonlyMap<string, readonly string[]>,
): Map<string, GraphProps> {
  const n = ids.length;
  const index = new Map<string, number>();
  ids.forEach((id, i) => index.set(id, i));

  const adj: number[][] = new Array(n);
  const selfLoop = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    const list: number[] = [];
    for (const p of precedents.get(ids[i]!) ?? []) {
      const j = index.get(p);
      if (j === undefined) continue;
      if (j === i) selfLoop[i] = true;
      list.push(j);
    }
    adj[i] = list;
  }

  const idx = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const comp = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  const callNode: number[] = [];
  const callEdge: number[] = [];
  const compMembers: number[][] = [];
  let counter = 0;

  for (let root = 0; root < n; root++) {
    if (idx[root] !== -1) continue;
    callNode.push(root);
    callEdge.push(0);
    idx[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = 1;
    while (callNode.length > 0) {
      const top = callNode.length - 1;
      const v = callNode[top]!;
      const e = callEdge[top]!;
      const nb = adj[v]!;
      if (e < nb.length) {
        callEdge[top] = e + 1;
        const w = nb[e]!;
        if (idx[w] === -1) {
          idx[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = 1;
          callNode.push(w);
          callEdge.push(0);
        } else if (onStack[w]) {
          if (idx[w]! < low[v]!) low[v] = idx[w]!;
        }
      } else {
        if (low[v] === idx[v]) {
          const members: number[] = [];
          const c = compMembers.length;
          let w: number;
          do {
            w = stack.pop()!;
            onStack[w] = 0;
            comp[w] = c;
            members.push(w);
          } while (w !== v);
          compMembers.push(members);
        }
        callNode.pop();
        callEdge.pop();
        if (callNode.length > 0) {
          const parent = callNode[callNode.length - 1]!;
          if (low[v]! < low[parent]!) low[parent] = low[v]!;
        }
      }
    }
  }

  // Components complete in reverse topological order: precedents before dependents.
  const compLevel = new Int32Array(compMembers.length);
  const compScc = new Int32Array(compMembers.length).fill(-1);
  let nextScc = 0;
  for (let c = 0; c < compMembers.length; c++) {
    const members = compMembers[c]!;
    let level = 0;
    for (const v of members) {
      for (const w of adj[v]!) {
        const cw = comp[w]!;
        if (cw !== c && compLevel[cw]! + 1 > level) level = compLevel[cw]! + 1;
      }
    }
    compLevel[c] = level;
    if (members.length > 1 || selfLoop[members[0]!]) compScc[c] = nextScc++;
  }

  const out = new Map<string, GraphProps>();
  for (let i = 0; i < n; i++) {
    const c = comp[i]!;
    out.set(ids[i]!, { scc: compScc[c]! >= 0 ? compScc[c]! : null, level: compLevel[c]! });
  }
  return out;
}
