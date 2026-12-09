import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { toR1C1 } from '../../src/core/formula/r1c1';

function colLetters(c: number): string {
  let s = '';
  let n = c + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

interface Ref { row: number; col: number; absRow: boolean; absCol: boolean }
const render = (r: Ref): string => `${r.absCol ? '$' : ''}${colLetters(r.col)}${r.absRow ? '$' : ''}${r.row + 1}`;
const shift = (r: Ref, dr: number, dc: number): Ref => ({
  ...r,
  row: r.absRow ? r.row : r.row + dr,
  col: r.absCol ? r.col : r.col + dc,
});

const arbRef = fc.record({
  row: fc.integer({ min: 100, max: 500 }),
  col: fc.integer({ min: 30, max: 200 }),
  absRow: fc.boolean(),
  absCol: fc.boolean(),
});
const arbFormula = fc.record({
  own: fc.record({ row: fc.integer({ min: 100, max: 500 }), col: fc.integer({ min: 30, max: 200 }) }),
  refs: fc.array(arbRef, { minLength: 1, maxLength: 4 }),
  fn: fc.constantFrom('sum', 'Max', 'MIN', 'average'),
  dr: fc.integer({ min: -50, max: 50 }),
  dc: fc.integer({ min: -20, max: 20 }),
});
const build = (fn: string, refs: Ref[]): string => `${fn}(${refs.map(render).join(', ')})`;

describe('R1C1 examples', () => {
  it('gives identical forms for two copies of one formula', () => {
    // B2 = A1+$C$3 copied to C3 = B2+$C$3
    expect(toR1C1('A1+$C$3', 1, 1)).toBe(toR1C1('B2+$C$3', 2, 2));
    expect(toR1C1('A1+$C$3', 1, 1)).toBe('R[-1]C[-1]+R3C3');
  });
  it('gives a different form for a differently shaped formula', () => {
    expect(toR1C1('A1+$C$3', 1, 1)).not.toBe(toR1C1('A1+C3', 1, 1));
    expect(toR1C1('A1+B1', 1, 1)).not.toBe(toR1C1('A1+B2', 1, 1));
  });
  it('uppercases function names and removes whitespace', () => {
    expect(toR1C1('sum( A1 , B1 )', 0, 2)).toBe('SUM(RC[-2],RC[-1])');
  });
  it('handles ranges and sheet-qualified references', () => {
    expect(toR1C1("'My Sheet'!A1:B2", 3, 3)).toBe("'My Sheet'!R[-3]C[-3]:R[-2]C[-2]");
  });
});

describe('R1C1 properties', () => {
  // Feature: cellar-core, Property 10: R1C1 form is invariant under same-shape copying
  // and distinguishes different shapes
  it('is invariant when a formula is copied by (dr, dc)', () => {
    fc.assert(
      fc.property(arbFormula, ({ own, refs, fn, dr, dc }) => {
        const original = toR1C1(build(fn, refs), own.row, own.col);
        const copied = toR1C1(build(fn, refs.map((r) => shift(r, dr, dc))), own.row + dr, own.col + dc);
        expect(copied).toBe(original);
      }),
      { numRuns: 100 },
    );
  });

  it('differs when a reference changes its relative offset or anchoring', () => {
    fc.assert(
      fc.property(
        arbFormula,
        fc.constantFrom('row', 'col', 'anchorRow', 'anchorCol'),
        ({ own, refs, fn }, change) => {
          const a = build(fn, refs);
          const first = refs[0];
          const altered: Ref =
            change === 'row' && !first.absRow ? { ...first, row: first.row + 1 }
            : change === 'col' && !first.absCol ? { ...first, col: first.col + 1 }
            : change === 'anchorRow' ? { ...first, absRow: !first.absRow }
            : change === 'anchorCol' ? { ...first, absCol: !first.absCol }
            : { ...first, row: first.row + 1, absRow: false };
          const b = build(fn, [altered, ...refs.slice(1)]);
          expect(toR1C1(b, own.row, own.col)).not.toBe(toR1C1(a, own.row, own.col));
        },
      ),
      { numRuns: 100 },
    );
  });
});
