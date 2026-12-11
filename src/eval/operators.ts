/**
 * The six error-injection operators. `sites` is deterministic and uses no random numbers.
 * `apply` edits the in-memory SheetJS workbook and is the only place that draws from `rng`.
 * Sites are found from the Base's GraphBatch rows, not from extra queries.
 */
import type * as XLSX from 'xlsx';
import { IGNORED_VALUES } from '../core/formula/consts.js';
import { tokenize } from '../core/formula/tokenizer.js';
import type { Token } from '../core/formula/tokenizer.js';
import type { CellNodeRow, GraphBatch, WorkbookModel } from '../core/types.js';
import { cellId } from '../core/types.js';
import type { Rng } from './prng.js';
import { deleteFormula, getFormula, replaceFormula, replaceTokenAt, setFormulaKeepValue, shiftRef } from './workbook.js';

export interface BaseView {
  /** File name only. */
  name: string;
  batch: GraphBatch;
  model: WorkbookModel;
}

/** `id` is the sort key and error key, e.g. "P&L!D2" or an input cell id. */
export interface Site {
  id: string;
}

export interface Injection {
  injectedCell: string;
  expectedCells: string[];
}

export interface Operator {
  name: 'truncate-range' | 'formula-to-value' | 'off-by-one-ref' | 'bury-constant' | 'ref-to-blank' | 'add-cycle';
  expectedSmell: string;
  sites(base: BaseView): Site[];
  apply(wb: XLSX.WorkBook, base: BaseView, site: Site, rng: Rng): Injection;
}

// ---------- shared helpers ----------

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a: Site, b: Site): number => cmp(a.id, b.id);

interface Index {
  cells: Map<string, CellNodeRow>;
}
const indexCache = new WeakMap<GraphBatch, Index>();
function indexOf(batch: GraphBatch): Index {
  let idx = indexCache.get(batch);
  if (!idx) {
    idx = { cells: new Map(batch.cells.map((c) => [c.id, c])) };
    indexCache.set(batch, idx);
  }
  return idx;
}

function cellAt(base: BaseView, sheet: string, row: number, col: number): CellNodeRow | undefined {
  return indexOf(base.batch).cells.get(cellId(sheet, row, col));
}

function requireCell(base: BaseView, id: string): CellNodeRow {
  const c = indexOf(base.batch).cells.get(id);
  if (!c) throw new Error(`site cell not found: ${id}`);
  return c;
}

/** The workbook formula of a cell, or an error when the cell has none. */
function wbFormula(wb: XLSX.WorkBook, c: CellNodeRow): string {
  const f = getFormula(wb, c.sheet, c.a1);
  if (f === undefined) throw new Error(`no formula in workbook at ${c.id}`);
  return f;
}

const OPERAND_RE =
  /^((?:'(?:[^']|'')+'|[^'!:[\]]+)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?::(\$?)([A-Za-z]{1,3})(\$?)(\d+))?$/;

interface Operand {
  token: Token;
  prefix: string;
  sheet: string | null;
  absColA: string;
  colA: string;
  absRowA: string;
  rowA: number;
  /** Present for a range. */
  b: { absCol: string; col: string; absRow: string; row: number } | null;
}

function parseOperand(token: Token): Operand | null {
  const m = OPERAND_RE.exec(token.text);
  if (!m) return null;
  const prefix = m[1] ?? '';
  let sheet: string | null = null;
  if (prefix) {
    const raw = prefix.slice(0, -1);
    sheet = raw.startsWith("'") ? raw.slice(1, -1).replace(/''/g, "'") : raw;
  }
  return {
    token,
    prefix,
    sheet,
    absColA: m[2]!,
    colA: m[3]!,
    absRowA: m[4]!,
    rowA: Number(m[5]),
    b: m[7] !== undefined ? { absCol: m[6]!, col: m[7], absRow: m[8]!, row: Number(m[9]) } : null,
  };
}

function operands(formula: string): Operand[] {
  const out: Operand[] = [];
  for (const t of tokenize(formula)) {
    if (t.type !== 'operand-ref') continue;
    const o = parseOperand(t);
    if (o) out.push(o);
  }
  return out;
}

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Target cell id of a single-cell operand written in `ownSheet`. */
function targetId(o: Operand, ownSheet: string): string {
  return cellId(o.sheet ?? ownSheet, o.rowA - 1, colIndex(o.colA));
}

const quoteSheet = (name: string): string => `'${name.replace(/'/g, "''")}'`;

// ---------- truncate-range ----------

const AGGREGATES = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT', 'COUNTA', 'MEDIAN', 'PRODUCT']);

/** Range operands that are the whole of a direct argument of an aggregate function. */
function aggregateRanges(formula: string): Operand[] {
  const tokens = tokenize(formula);
  const stack: Array<string | null> = [];
  let pending: string | null = null;
  const out: Operand[] = [];
  const near = (i: number, step: number): Token | undefined => {
    for (let j = i + step; j >= 0 && j < tokens.length; j += step) if (tokens[j]!.type !== 'whitespace') return tokens[j];
    return undefined;
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t.type === 'function') pending = t.text.toUpperCase();
    else if (t.type === 'paren') {
      if (t.text === '(') {
        stack.push(pending);
        pending = null;
      } else if (t.text === ')') stack.pop();
    } else if (t.type === 'operand-ref') {
      const top = stack[stack.length - 1];
      if (!top || !AGGREGATES.has(top)) continue;
      const prev = near(i, -1);
      const next = near(i, 1);
      const open = prev && (prev.type === 'separator' || (prev.type === 'paren' && prev.text === '('));
      const close = next && (next.type === 'separator' || (next.type === 'paren' && next.text === ')'));
      if (!open || !close) continue;
      const o = parseOperand(t);
      if (o?.b) out.push(o);
    }
  }
  return out;
}

interface Truncation {
  operand: Operand;
  maxN: number;
}

/** First eligible range in text order, and how many trailing rows can be dropped. */
function findTruncation(base: BaseView, c: CellNodeRow, formula: string): Truncation | null {
  for (const o of aggregateRanges(formula)) {
    const b = o.b!;
    if (o.colA.toUpperCase() !== b.col.toUpperCase()) continue;
    const rows = b.row - o.rowA + 1;
    if (rows < 3) continue;
    const col = colIndex(o.colA);
    const sheet = o.sheet ?? c.sheet;
    const cap = Math.min(5, rows - 2);
    let run = 0;
    while (run < cap) {
      const cell = cellAt(base, sheet, b.row - 1 - run, col);
      if (!cell || cell.vtype !== 'n') break;
      run++;
    }
    if (run >= 1) return { operand: o, maxN: run };
  }
  return null;
}

const truncateRange: Operator = {
  name: 'truncate-range',
  expectedSmell: 'range-stops-short',
  sites(base) {
    const out: Site[] = [];
    for (const c of base.batch.cells) {
      if (c.kind !== 'formula' || c.formula === null) continue;
      if (findTruncation(base, c, c.formula)) out.push({ id: c.id });
    }
    return out.sort(byId);
  },
  apply(wb, base, site, rng) {
    const c = requireCell(base, site.id);
    const formula = wbFormula(wb, c);
    const t = findTruncation(base, c, formula);
    if (!t) throw new Error(`no truncatable range at ${site.id}`);
    const n = 1 + rng.int(t.maxN);
    const { operand: o } = t;
    const b = o.b!;
    const text = `${o.prefix}${o.absColA}${o.colA}${o.absRowA}${o.rowA}:${b.absCol}${b.col}${b.absRow}${b.row - n}`;
    replaceFormula(wb, c.sheet, c.a1, replaceTokenAt(formula, o.token.start, text));
    return { injectedCell: c.id, expectedCells: [c.id] };
  },
};

// ---------- formula-to-value and off-by-one-ref ----------

/** A formula cell whose two neighbours on one axis are formulas with the same r1c1. */
function isInteriorRunCell(base: BaseView, c: CellNodeRow): boolean {
  if (c.kind !== 'formula' || c.r1c1 === null) return false;
  const same = (row: number, col: number): boolean => {
    const n = cellAt(base, c.sheet, row, col);
    return !!n && n.kind === 'formula' && n.r1c1 === c.r1c1;
  };
  return (
    (same(c.row - 1, c.col) && same(c.row + 1, c.col)) || (same(c.row, c.col - 1) && same(c.row, c.col + 1))
  );
}

const formulaToValue: Operator = {
  name: 'formula-to-value',
  expectedSmell: 'hardcoded-in-formula-run',
  sites(base) {
    const out: Site[] = [];
    for (const c of base.batch.cells) {
      if (c.value !== null && isInteriorRunCell(base, c)) out.push({ id: c.id });
    }
    return out.sort(byId);
  },
  apply(wb, base, site) {
    const c = requireCell(base, site.id);
    deleteFormula(wb, c.sheet, c.a1);
    return { injectedCell: c.id, expectedCells: [c.id] };
  },
};

/** First single-cell operand in text order whose row has no `$`. */
function firstRelativeRowOperand(formula: string): Operand | null {
  return operands(formula).find((o) => !o.b && o.absRowA === '') ?? null;
}

const offByOneRef: Operator = {
  name: 'off-by-one-ref',
  expectedSmell: 'inconsistent-formula',
  sites(base) {
    const out: Site[] = [];
    for (const c of base.batch.cells) {
      if (c.formula === null || !isInteriorRunCell(base, c)) continue;
      if (firstRelativeRowOperand(c.formula)) out.push({ id: c.id });
    }
    return out.sort(byId);
  },
  apply(wb, base, site) {
    const c = requireCell(base, site.id);
    const formula = wbFormula(wb, c);
    const o = firstRelativeRowOperand(formula);
    if (!o) throw new Error(`no relative-row operand at ${site.id}`);
    replaceFormula(wb, c.sheet, c.a1, replaceTokenAt(formula, o.token.start, shiftRef(o.token.text, 1, 0)));
    return { injectedCell: c.id, expectedCells: [c.id] };
  },
};

// ---------- bury-constant ----------

/** Direct readers of `input` that have a bare single-cell operand pointing at it, in id order. */
function bareReaders(base: BaseView, input: CellNodeRow): string[] {
  const out: string[] = [];
  const idx = indexOf(base.batch).cells;
  for (const r of base.batch.readsCell) {
    if (r.to !== input.id || r.via !== 'direct') continue;
    const f = idx.get(r.from);
    if (!f || f.kind !== 'formula' || f.formula === null) continue;
    if (operands(f.formula).some((o) => !o.b && targetId(o, f.sheet) === input.id)) out.push(f.id);
  }
  return out.sort(cmp);
}

const buryConstant: Operator = {
  name: 'bury-constant',
  expectedSmell: 'repeated-constant',
  sites(base) {
    const out: Site[] = [];
    for (const c of base.batch.cells) {
      if (c.kind !== 'input' || c.vtype !== 'n' || typeof c.value !== 'number') continue;
      if (!Number.isFinite(c.value) || IGNORED_VALUES.has(c.value)) continue;
      if (bareReaders(base, c).length >= 3) out.push({ id: c.id });
    }
    return out.sort(byId);
  },
  apply(wb, base, site) {
    const input = requireCell(base, site.id);
    if (typeof input.value !== 'number') throw new Error(`input is not numeric: ${site.id}`);
    // A negative literal is parenthesised so `B1-A1` becomes `B1-(-5)`, never `B1--5`.
    const text = input.value < 0 ? `(${input.value})` : String(input.value);
    const edited: string[] = [];
    for (const rid of bareReaders(base, input).slice(0, 6)) {
      const r = requireCell(base, rid);
      let formula = wbFormula(wb, r);
      const hits = operands(formula).filter((o) => !o.b && targetId(o, r.sheet) === input.id);
      for (const o of hits.reverse()) formula = replaceTokenAt(formula, o.token.start, text);
      replaceFormula(wb, r.sheet, r.a1, formula);
      edited.push(rid);
    }
    if (edited.length < 3) throw new Error(`fewer than 3 readers edited at ${site.id}`);
    const smallest = edited.slice().sort(cmp)[0]!;
    return { injectedCell: smallest, expectedCells: [smallest] };
  },
};

// ---------- ref-to-blank ----------

/** First single-cell operand with a relative column that is numeric, whose right neighbour is absent or empty. */
function firstBlankNeighbourOperand(base: BaseView, c: CellNodeRow, formula: string): Operand | null {
  for (const o of operands(formula)) {
    if (o.b || o.absColA !== '') continue;
    const sheet = o.sheet ?? c.sheet;
    const row = o.rowA - 1;
    const col = colIndex(o.colA);
    const here = cellAt(base, sheet, row, col);
    if (!here || here.vtype !== 'n') continue;
    const right = cellAt(base, sheet, row, col + 1);
    if (!right || right.kind === 'empty') return o;
  }
  return null;
}

const refToBlank: Operator = {
  name: 'ref-to-blank',
  expectedSmell: 'reads-blank-or-text',
  sites(base) {
    const out: Site[] = [];
    for (const c of base.batch.cells) {
      if (c.kind !== 'formula' || c.formula === null) continue;
      if (firstBlankNeighbourOperand(base, c, c.formula)) out.push({ id: c.id });
    }
    return out.sort(byId);
  },
  apply(wb, base, site) {
    const c = requireCell(base, site.id);
    const formula = wbFormula(wb, c);
    const o = firstBlankNeighbourOperand(base, c, formula);
    if (!o) throw new Error(`no operand with a blank right neighbour at ${site.id}`);
    replaceFormula(wb, c.sheet, c.a1, replaceTokenAt(formula, o.token.start, shiftRef(o.token.text, 0, 1)));
    return { injectedCell: c.id, expectedCells: [c.id] };
  },
};

// ---------- add-cycle ----------

const forwardCache = new WeakMap<GraphBatch, Map<string, string[]>>();
/** precedent id -> dependent ids, over READS cell, READS range and COVERS rows. */
function forwardEdges(batch: GraphBatch): Map<string, string[]> {
  let adj = forwardCache.get(batch);
  if (adj) return adj;
  adj = new Map();
  const add = (from: string, to: string): void => {
    const list = adj!.get(from);
    if (list) list.push(to);
    else adj!.set(from, [to]);
  };
  for (const r of batch.readsCell) add(r.to, r.from);
  for (const r of batch.readsRange) add(r.to, r.from);
  for (const r of batch.coversCell) add(r.to, r.from);
  forwardCache.set(batch, adj);
  return adj;
}

/** Formula cells that transitively depend on `start`, sorted by id. Breadth-first, in TypeScript. */
function dependentsOf(base: BaseView, start: string): string[] {
  const adj = forwardEdges(base.batch);
  const cells = indexOf(base.batch).cells;
  const seen = new Set<string>([start]);
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const next of adj.get(queue[head]!) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  const out: string[] = [];
  for (const id of seen) if (id !== start && cells.get(id)?.kind === 'formula') out.push(id);
  return out.sort(cmp);
}

const addCycle: Operator = {
  name: 'add-cycle',
  expectedSmell: 'circular-reference',
  sites(base) {
    const out: Site[] = [];
    for (const c of base.batch.cells) {
      if (c.kind !== 'input' || c.vtype !== 'n' || typeof c.value !== 'number') continue;
      if (dependentsOf(base, c.id).length > 0) out.push({ id: c.id });
    }
    return out.sort(byId);
  },
  apply(wb, base, site, rng) {
    const input = requireCell(base, site.id);
    const deps = dependentsOf(base, input.id);
    if (deps.length === 0) throw new Error(`no dependents at ${site.id}`);
    const f = requireCell(base, deps[rng.int(deps.length)]!);
    const text = f.sheet === input.sheet ? f.a1 : `${quoteSheet(f.sheet)}!${f.a1}`;
    setFormulaKeepValue(wb, input.sheet, input.a1, text);
    return { injectedCell: input.id, expectedCells: [input.id] };
  },
};

/** The six operators in the design's order. */
export const OPERATORS: readonly Operator[] = [
  truncateRange,
  formulaToValue,
  offByOneRef,
  buryConstant,
  refToBlank,
  addCycle,
];
