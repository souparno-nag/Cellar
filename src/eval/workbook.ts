/** SheetJS helpers for the injection operators. Edits change only the in-memory object. */
import * as XLSX from 'xlsx';
import { tokenize } from '../core/formula/tokenizer.js';
import type { Token } from '../core/formula/tokenizer.js';

export function readWorkbook(bytes: Uint8Array): XLSX.WorkBook {
  return XLSX.read(bytes, { type: 'array', cellFormula: true, cellDates: false });
}

export function writeWorkbook(wb: XLSX.WorkBook): Uint8Array {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | number[];
  return out instanceof Uint8Array ? out : new Uint8Array(out);
}

function sheetOf(wb: XLSX.WorkBook, sheet: string): XLSX.WorkSheet {
  const ws = wb.Sheets[sheet];
  if (!ws) throw new Error(`sheet not found: ${sheet}`);
  return ws;
}

function cellOf(wb: XLSX.WorkBook, sheet: string, a1: string): XLSX.CellObject {
  const cell = sheetOf(wb, sheet)[a1] as XLSX.CellObject | undefined;
  if (!cell) throw new Error(`cell not found: ${sheet}!${a1}`);
  return cell;
}

/** Replace a cell by a plain value (drops any formula). */
export function setValue(wb: XLSX.WorkBook, sheet: string, a1: string, value: string | number | boolean): void {
  const ws = sheetOf(wb, sheet);
  const t = typeof value === 'number' ? 'n' : typeof value === 'boolean' ? 'b' : 's';
  ws[a1] = { t, v: value } as XLSX.CellObject;
}

/** Delete the formula, keeping the cached value `v` and type `t`. */
export function deleteFormula(wb: XLSX.WorkBook, sheet: string, a1: string): void {
  const cell = cellOf(wb, sheet, a1);
  delete cell.f;
  delete cell.F;
}

/** Replace the formula text (no leading `=`). The cached value is dropped by SheetJS on write only if absent, so it is kept. */
export function replaceFormula(wb: XLSX.WorkBook, sheet: string, a1: string, formula: string): void {
  const cell = cellOf(wb, sheet, a1);
  cell.f = formula.startsWith('=') ? formula.slice(1) : formula;
}

/** Make the cell a formula while keeping its old cached value and type. */
export function setFormulaKeepValue(wb: XLSX.WorkBook, sheet: string, a1: string, formula: string): void {
  const ws = sheetOf(wb, sheet);
  const old = ws[a1] as XLSX.CellObject | undefined;
  const f = formula.startsWith('=') ? formula.slice(1) : formula;
  ws[a1] = old ? ({ ...old, f } as XLSX.CellObject) : ({ t: 'n', v: 0, f } as XLSX.CellObject);
}

/** Read the formula text of a cell, without a leading `=`, or undefined. */
export function getFormula(wb: XLSX.WorkBook, sheet: string, a1: string): string | undefined {
  const cell = sheetOf(wb, sheet)[a1] as XLSX.CellObject | undefined;
  return cell?.f;
}

// ---- formula-text token editor ----

/** Replace the token at `index` (position in `tokenize(formula)`) with `text`. */
export function replaceToken(formula: string, index: number, text: string): string {
  const tokens = tokenize(formula);
  const tok = tokens[index];
  if (!tok) throw new Error(`no token at index ${index}`);
  return formula.slice(0, tok.start) + text + formula.slice(tok.end);
}

/** Replace the token covering [start, end) exactly. */
export function replaceTokenAt(formula: string, start: number, text: string): string {
  const tok = tokenize(formula).find((t) => t.start === start);
  if (!tok) throw new Error(`no token at position ${start}`);
  return formula.slice(0, tok.start) + text + formula.slice(tok.end);
}

const REF_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;

function colToNum(col: string): number {
  let n = 0;
  for (const ch of col.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function numToCol(n: number): string {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Shift a single-cell reference token by rows and columns, keeping `$` marks and any
 * sheet prefix (`Sheet!B7`, `'P&L'!B7`). Throws when the text is not a single-cell reference.
 */
export function shiftRef(ref: string, dRow: number, dCol: number): string {
  const bang = ref.lastIndexOf('!');
  const prefix = bang >= 0 ? ref.slice(0, bang + 1) : '';
  const m = REF_RE.exec(ref.slice(bang + 1));
  if (!m) throw new Error(`not a single-cell reference: ${ref}`);
  const col = colToNum(m[2]!) + dCol;
  const row = Number(m[4]) + dRow;
  if (col < 1 || row < 1) throw new Error(`shift leaves the sheet: ${ref}`);
  return `${prefix}${m[1]}${numToCol(col)}${m[3]}${row}`;
}

/** Tokens of a formula, for operators that walk them. */
export function formulaTokens(formula: string): Token[] {
  return tokenize(formula);
}
