// R1C1 form of a formula. Relative parts become offsets from the formula's own
// cell, absolute parts are fixed (1-based). Function names are uppercased and
// whitespace is removed. No Node built-ins and no @relate/* imports allowed here.

import { tokenize } from './tokenizer.js';
import type { Token } from './tokenizer.js';

const CELL_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;
const COL_RE = /^(\$?)([A-Za-z]{1,3})$/;
const ROW_RE = /^(\$?)(\d+)$/;

function lettersToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function part(letter: 'R' | 'C', abs: boolean, zeroBased: number, own: number): string {
  if (abs) return `${letter}${zeroBased + 1}`;
  const d = zeroBased - own;
  return d === 0 ? letter : `${letter}[${d}]`;
}

/** Convert one address corner (`$A1`, `C`, `3`), or null if it is not one. */
function corner(s: string, row: number, col: number): string | null {
  let m = CELL_RE.exec(s);
  if (m) {
    return part('R', m[3] === '$', Number(m[4]) - 1, row) + part('C', m[1] === '$', lettersToCol(m[2]), col);
  }
  m = COL_RE.exec(s);
  if (m) return part('C', m[1] === '$', lettersToCol(m[2]), col);
  m = ROW_RE.exec(s);
  if (m) return part('R', m[1] === '$', Number(m[2]) - 1, row);
  return null;
}

function endOfQuoted(s: string): number {
  let j = 1;
  while (j < s.length) {
    if (s[j] === "'") {
      if (s[j + 1] === "'") j += 2;
      else return j + 1;
    } else j++;
  }
  return j;
}

function rewriteOperand(text: string, row: number, col: number): string {
  if (text.includes('[') || text.includes('#') ) return text;
  let prefixLen = 0;
  if (text.startsWith("'")) {
    const end = endOfQuoted(text);
    if (text[end] !== '!') return text;
    prefixLen = end + 1;
  } else {
    const bang = text.lastIndexOf('!');
    prefixLen = bang < 0 ? 0 : bang + 1;
  }
  const prefix = text.slice(0, prefixLen);
  const addr = text.slice(prefixLen);
  const parts = addr.split(':');
  if (parts.length > 2) return text;
  const out: string[] = [];
  for (const p of parts) {
    const c = corner(p, row, col);
    if (c === null) return text; // a defined name or other non-address operand
    out.push(c);
  }
  return prefix + out.join(':');
}

/**
 * R1C1 form of `formula` (no leading '=') written in the cell at zero-based
 * (`row`, `col`). Accepts pre-computed tokens to avoid tokenizing twice.
 */
export function toR1C1(formula: string, row: number, col: number, tokens?: Token[]): string {
  let out = '';
  for (const t of tokens ?? tokenize(formula)) {
    if (t.type === 'whitespace') continue;
    if (t.type === 'function') out += t.text.toUpperCase();
    else if (t.type === 'operand-ref') out += rewriteOperand(t.text, row, col);
    else out += t.text;
  }
  return out;
}
