// Cell id and used-range helpers for preflight. No Node built-ins allowed here.

import { a1Address, type Bounds } from '../types.js';

export interface CellAddress {
  sheet: string;
  /** Zero-based. */
  row: number;
  /** Zero-based. */
  col: number;
}

const A1 = /^\$?([A-Za-z]{1,3})\$?([1-9][0-9]*)$/;

function lettersToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Parses `Sheet!A1`. The sheet is everything before the last `!`. Returns null if not of that form. */
export function parseCellId(id: string): CellAddress | null {
  const bang = id.lastIndexOf('!');
  if (bang <= 0) return null;
  const m = A1.exec(id.slice(bang + 1));
  if (!m) return null;
  const col = lettersToCol(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || col > 16383 || row > 1048575) return null;
  return { sheet: id.slice(0, bang), row, col };
}

/** Parses a sheet's `used_range` text (`A1:C40`, or `A1`). Null for null or malformed text. */
export function parseUsedRange(text: string | null): Bounds | null {
  if (text === null) return null;
  const parts = text.split(':');
  if (parts.length > 2) return null;
  const a = A1.exec(parts[0]);
  const b = A1.exec(parts[parts.length - 1]);
  if (!a || !b) return null;
  const c0 = lettersToCol(a[1]);
  const c1 = lettersToCol(b[1]);
  const r0 = Number(a[2]) - 1;
  const r1 = Number(b[2]) - 1;
  return { r0: Math.min(r0, r1), c0: Math.min(c0, c1), r1: Math.max(r0, r1), c1: Math.max(c0, c1) };
}

export function inBounds(row: number, col: number, b: Bounds | null): boolean {
  return b !== null && row >= b.r0 && row <= b.r1 && col >= b.c0 && col <= b.c1;
}

/**
 * Candidate cell ids inside `bounds`, row by row. Stops after `limit` ids so a large
 * range is never fully enumerated when the caller needs only cap + 1 hits.
 */
export function enumerateCellIds(sheet: string, bounds: Bounds, limit = Infinity): string[] {
  const out: string[] = [];
  for (let r = bounds.r0; r <= bounds.r1; r++) {
    for (let c = bounds.c0; c <= bounds.c1; c++) {
      if (out.length >= limit) return out;
      out.push(`${sheet}!${a1Address(r, c)}`);
    }
  }
  return out;
}
