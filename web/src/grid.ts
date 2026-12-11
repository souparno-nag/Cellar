import type { GridCell } from './worker.js';

export interface SheetData {
  name: string;
  used: string | null;
  cells: GridCell[];
}

/** Column letters for a zero-based column index. */
export function colName(c: number): string {
  let s = '';
  let n = c + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Zero-based bounds from a used range such as "A1:C40". */
export function parseUsed(used: string | null): { r0: number; c0: number; r1: number; c1: number } | null {
  if (!used) return null;
  const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(used);
  if (!m) return null;
  return { c0: colIndex(m[1]), r0: Number(m[2]) - 1, c1: colIndex(m[3]), r1: Number(m[4]) - 1 };
}

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const wide = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const narrow = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
/** Display text only: numbers are rounded for the grid; the cached value is kept in the tooltip and the formula bar. */
function show(v: GridCell['value'], kind: string): string {
  if (v === null) return '';
  const n = typeof v === 'number' ? v : kind !== 'label' && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(String(v)) ? Number(v) : NaN;
  if (Number.isFinite(n)) return Number.isInteger(n) ? whole.format(n) : Math.abs(n) >= 1 ? wide.format(n) : narrow.format(n);
  return String(v);
}

/** Paint selection and highlight classes on the cells currently in the table. */
export function applyHighlight(
  host: HTMLElement,
  selected: string | null,
  precedents: Set<string>,
  dependents: Set<string>,
): void {
  host.querySelectorAll<HTMLElement>('td[data-id]').forEach((td) => {
    const id = td.dataset.id ?? '';
    td.classList.toggle('selected', id === selected);
    td.classList.toggle('precedent', precedents.has(id));
    td.classList.toggle('dependent', dependents.has(id));
  });
}

/**
 * Draw one sheet's used range as a table. Cells carry data-id so later code can
 * find them. Finding ids get the `finding` class. Values are clipped by CSS only.
 */
export function renderGrid(host: HTMLElement, sheet: SheetData, findingIds: Set<string>): void {
  host.replaceChildren();
  const b = parseUsed(sheet.used);
  if (!b) {
    host.textContent = 'This sheet is empty.';
    return;
  }
  const byPos = new Map<number, GridCell>();
  for (const c of sheet.cells) byPos.set(c.row * 16384 + c.col, c);
  const table = document.createElement('table');
  table.className = 'grid';
  const head = table.createTHead().insertRow();
  head.appendChild(document.createElement('th'));
  for (let c = b.c0; c <= b.c1; c++) {
    const th = document.createElement('th');
    th.textContent = colName(c);
    head.appendChild(th);
  }
  const body = table.createTBody();
  for (let r = b.r0; r <= b.r1; r++) {
    const tr = body.insertRow();
    const rh = document.createElement('th');
    rh.textContent = String(r + 1);
    tr.appendChild(rh);
    for (let c = b.c0; c <= b.c1; c++) {
      const td = tr.insertCell();
      const cell = byPos.get(r * 16384 + c);
      const a1 = `${colName(c)}${r + 1}`;
      const id = `${sheet.name}!${a1}`;
      td.dataset.id = id;
      if (cell) {
        td.className = cell.kind;
        td.textContent = show(cell.value, cell.kind);
        const raw = cell.value === null ? '' : String(cell.value);
        td.title = cell.formula !== null ? `=${cell.formula}\n${raw}` : raw;
      } else {
        td.className = 'empty';
      }
      if (findingIds.has(id)) td.classList.add('finding');
    }
  }
  host.appendChild(table);
}
