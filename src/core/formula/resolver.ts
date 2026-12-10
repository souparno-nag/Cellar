// Reference resolver. Turns the operands of a tokenized formula into cell, range
// and name targets, or flags the formula untraceable with a reason. It never
// guesses a target. No Node built-ins and no @relate/* imports allowed here.

import type { Bounds, DefinedName } from '../types.js';
import type { CellRef, NameRef, RangeRef, Untraceable, UntraceableReason } from './refs.js';
import { tokenize } from './tokenizer.js';

export type Ref = CellRef | RangeRef | NameRef;

export interface ResolveResult {
  /**
   * One entry per reference operand, in source order, with no deduplication
   * (the graph builder dedupes). A NameRef with a non-null target means
   * "read the target via the name"; with a null target it is a use only.
   */
  reads: Ref[];
  /** Distinct reasons, in first-seen order. Empty when the formula is traceable. */
  untraceable: Untraceable[];
}

/** Structurally satisfied by WorkbookModel. */
export interface ResolverWorkbook {
  sheets: ReadonlyArray<{ name: string; usedRange: Bounds | null }>;
  names: ReadonlyArray<DefinedName>;
}

export interface Resolver {
  /** Resolve every reference in `formula` (no leading '=') found on `sheet`. */
  resolveFormula(formula: string, sheet: string): ResolveResult;
  /** Resolve one operand-ref text such as `$A1`, `'P&L'!C2:C9` or `TaxRate`. */
  resolveOperand(text: string, sheet: string): ResolveResult;
}

const MAX_COL = 16383;
const MAX_ROW = 1048575;
const DYNAMIC_FUNCTIONS = new Set(['INDIRECT', 'OFFSET']);

const CELL_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;
const COL_RE = /^(\$?)([A-Za-z]{1,3})$/;
const ROW_RE = /^(\$?)(\d+)$/;
const NAME_RE = /^[A-Za-z_\\][A-Za-z0-9_.\\?]*$/;

function lettersToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

interface Corner {
  row: number | null;
  col: number | null;
  absRow: boolean;
  absCol: boolean;
}

function parseCorner(s: string): Corner | null {
  let m = CELL_RE.exec(s);
  if (m) {
    const col = lettersToCol(m[2]);
    const row = Number(m[4]) - 1;
    if (col > MAX_COL || row < 0 || row > MAX_ROW) return null;
    return { row, col, absRow: m[3] === '$', absCol: m[1] === '$' };
  }
  m = COL_RE.exec(s);
  if (m) {
    const col = lettersToCol(m[2]);
    if (col > MAX_COL) return null;
    return { row: null, col, absRow: false, absCol: m[1] === '$' };
  }
  m = ROW_RE.exec(s);
  if (m) {
    const row = Number(m[2]) - 1;
    if (row < 0 || row > MAX_ROW) return null;
    return { row, col: null, absRow: m[1] === '$', absCol: false };
  }
  return null;
}

/** Index just past a quoted sheet name starting at `i` ('' is an escaped apostrophe). */
function endOfQuoted(s: string, i: number): number {
  let j = i + 1;
  while (j < s.length) {
    if (s[j] === "'") {
      if (s[j + 1] === "'") j += 2;
      else return j + 1;
    } else j++;
  }
  return j;
}

/** Split `Sheet!rest` / `'Sheet name'!rest`. `sheet` is null when unqualified. */
function splitSheet(text: string): { sheet: string | null; rest: string } | null {
  if (text.startsWith("'")) {
    const end = endOfQuoted(text, 0);
    if (text[end] !== '!') return null;
    return { sheet: text.slice(1, end - 1).replace(/''/g, "'"), rest: text.slice(end + 1) };
  }
  const bang = text.indexOf('!');
  if (bang < 0) return { sheet: null, rest: text };
  return { sheet: text.slice(0, bang), rest: text.slice(bang + 1) };
}

interface NameTarget {
  name: string;
  target: CellRef | RangeRef | null;
  constant: boolean;
  reason: UntraceableReason | null;
}

interface Outcome {
  ref?: Ref;
  reason?: UntraceableReason;
}

export function createResolver(wb: ResolverWorkbook): Resolver {
  const sheetByLower = new Map<string, { name: string; usedRange: Bounds | null }>();
  for (const s of wb.sheets) sheetByLower.set(s.name.toLowerCase(), s);

  const nameByKey = new Map<string, DefinedName>();
  for (const n of wb.names) {
    const key = `${n.scope === null ? '' : n.scope.toLowerCase()}\u0000${n.name.toLowerCase()}`;
    if (!nameByKey.has(key)) nameByKey.set(key, n);
  }
  const nameTargets = new Map<DefinedName, NameTarget>();

  function findName(name: string, scopeSheet: string): DefinedName | undefined {
    const lower = name.toLowerCase();
    return (
      nameByKey.get(`${scopeSheet.toLowerCase()}\u0000${lower}`) ?? nameByKey.get(`\u0000${lower}`)
    );
  }

  /** Resolve an address (no sheet prefix) on a known sheet; null if it is not an address. */
  function resolveAddress(
    addr: string,
    sheetName: string,
    usedRange: Bounds | null,
    fromSheet: string,
  ): CellRef | RangeRef | 'empty' | null {
    const cross = sheetName !== fromSheet;
    const parts = addr.split(':');
    if (parts.length === 1) {
      const c = parseCorner(parts[0]);
      if (!c || c.row === null || c.col === null) return null;
      return {
        kind: 'cell',
        sheet: sheetName,
        row: c.row,
        col: c.col,
        absolute: { row: c.absRow, col: c.absCol },
        cross_sheet: cross,
      };
    }
    if (parts.length !== 2) return null;
    const a = parseCorner(parts[0]);
    const b = parseCorner(parts[1]);
    if (!a || !b) return null;
    const absolute = a.absRow && a.absCol && b.absRow && b.absCol;
    const aFull = a.row !== null && a.col !== null;
    const bFull = b.row !== null && b.col !== null;
    let r0: number, r1: number, c0: number, c1: number;
    let wholeAxis = false;
    if (aFull && bFull) {
      r0 = Math.min(a.row!, b.row!);
      r1 = Math.max(a.row!, b.row!);
      c0 = Math.min(a.col!, b.col!);
      c1 = Math.max(a.col!, b.col!);
    } else if (a.row === null && b.row === null && a.col !== null && b.col !== null) {
      // whole columns: clip rows to the used range
      if (!usedRange) return 'empty';
      wholeAxis = true;
      c0 = Math.min(a.col, b.col);
      c1 = Math.max(a.col, b.col);
      r0 = usedRange.r0;
      r1 = usedRange.r1;
    } else if (a.col === null && b.col === null && a.row !== null && b.row !== null) {
      // whole rows: clip columns to the used range
      if (!usedRange) return 'empty';
      wholeAxis = true;
      r0 = Math.min(a.row, b.row);
      r1 = Math.max(a.row, b.row);
      c0 = usedRange.c0;
      c1 = usedRange.c1;
    } else {
      return null;
    }
    const rows = r1 - r0 + 1;
    const cols = c1 - c0 + 1;
    return {
      kind: 'range',
      sheet: sheetName,
      r0,
      c0,
      r1,
      c1,
      rows,
      cols,
      size: rows * cols,
      whole_axis: wholeAxis,
      absolute,
      cross_sheet: cross,
    };
  }

  function resolveNameTarget(def: DefinedName): NameTarget {
    const cached = nameTargets.get(def);
    if (cached) return cached;
    const result: NameTarget = { name: def.name, target: null, constant: false, reason: 'name-expr' };
    let text = def.refersTo.trim();
    if (text.startsWith('=')) text = text.slice(1).trim();
    const toks = tokenize(text).filter((t) => t.type !== 'whitespace');
    if (toks.length === 1) {
      const t = toks[0];
      if (t.type === 'operand-number' || t.type === 'operand-text' || t.type === 'operand-bool') {
        result.constant = true;
        result.reason = null;
      } else if (t.type === 'operand-error' && /^#REF!/i.test(t.text)) {
        result.reason = 'broken-ref';
      } else if (t.type === 'operand-ref') {
        const out = resolveRefText(t.text, def.scope ?? wb.sheets[0]?.name ?? '', false);
        if (out.ref && out.ref.kind !== 'name') {
          result.target = out.ref;
          result.reason = null;
        } else if (out.reason === 'broken-ref' && /#REF!/i.test(t.text)) {
          result.reason = 'broken-ref';
        }
      }
    }
    nameTargets.set(def, result);
    return result;
  }

  function resolveRefText(text: string, fromSheet: string, allowNames: boolean): Outcome {
    if (/#REF!/i.test(text)) return { reason: 'broken-ref' };
    if (text.endsWith('#')) return { reason: 'spill' };

    // External workbook or structured table reference.
    const lb = text.indexOf('[');
    if (lb >= 0) {
      if (text.startsWith("'")) {
        const end = endOfQuoted(text, 0);
        if (text.slice(0, end).includes('[')) return { reason: 'external' };
      } else if (lb === 0 && text.includes('!', text.indexOf(']'))) {
        return { reason: 'external' };
      }
      return { reason: 'table-ref' };
    }

    const split = splitSheet(text);
    if (!split) return { reason: 'broken-ref' };
    let { rest } = split;
    const { sheet: sheetPart } = split;

    if (sheetPart !== null && sheetPart.includes(':')) return { reason: '3d-ref' };

    // `Sheet1!A1:Sheet1!B2`: both ends on the same sheet is an ordinary range.
    if (rest.includes('!')) {
      const colon = rest.indexOf(':');
      if (colon < 0) return { reason: 'broken-ref' };
      const second = splitSheet(rest.slice(colon + 1));
      if (!second || second.sheet === null || sheetPart === null) return { reason: 'broken-ref' };
      if (second.sheet.toLowerCase() !== sheetPart.toLowerCase()) return { reason: '3d-ref' };
      rest = `${rest.slice(0, colon)}:${second.rest}`;
    }

    let sheetName = fromSheet;
    let usedRange: Bounds | null;
    if (sheetPart !== null) {
      const sh = sheetByLower.get(sheetPart.toLowerCase());
      if (!sh) return { reason: 'broken-ref' };
      sheetName = sh.name;
      usedRange = sh.usedRange;
    } else {
      usedRange = sheetByLower.get(fromSheet.toLowerCase())?.usedRange ?? null;
      const own = sheetByLower.get(fromSheet.toLowerCase());
      if (own) sheetName = own.name;
    }

    const addr = resolveAddress(rest, sheetName, usedRange, fromSheet);
    if (addr === 'empty') return {}; // whole-axis reference on an empty sheet: nothing to read
    if (addr) return { ref: addr };

    if (allowNames && NAME_RE.test(rest)) {
      const def = findName(rest, sheetPart !== null ? sheetName : fromSheet);
      if (!def) return { reason: 'broken-ref' }; // undefined name: never guess a target
      const nt = resolveNameTarget(def);
      const ref: NameRef = { kind: 'name', name: def.name, scope: def.scope, target: null };
      if (nt.target) {
        ref.target = { ...nt.target, cross_sheet: nt.target.sheet !== fromSheet };
      } else if (nt.constant) {
        ref.constant = true;
      }
      return nt.reason ? { ref, reason: nt.reason } : { ref };
    }
    return { reason: 'broken-ref' };
  }

  function resolveOperand(text: string, sheet: string): ResolveResult {
    const out = resolveRefText(text, sheet, true);
    return {
      reads: out.ref ? [out.ref] : [],
      untraceable: out.reason ? [{ reason: out.reason }] : [],
    };
  }

  function resolveFormula(formula: string, sheet: string): ResolveResult {
    const reads: Ref[] = [];
    const reasons: UntraceableReason[] = [];
    const addReason = (r: UntraceableReason): void => {
      if (!reasons.includes(r)) reasons.push(r);
    };
    for (const tok of tokenize(formula)) {
      if (tok.type === 'function') {
        const fn = tok.text.toUpperCase().replace(/^_XLFN\./, '');
        if (DYNAMIC_FUNCTIONS.has(fn)) addReason('dynamic');
      } else if (tok.type === 'operand-error') {
        if (/^#REF!/i.test(tok.text)) addReason('broken-ref');
      } else if (tok.type === 'operand-ref') {
        const out = resolveRefText(tok.text, sheet, true);
        if (out.ref) reads.push(out.ref);
        if (out.reason) addReason(out.reason);
      }
    }
    return { reads, untraceable: reasons.map((reason) => ({ reason })) };
  }

  return { resolveFormula, resolveOperand };
}
