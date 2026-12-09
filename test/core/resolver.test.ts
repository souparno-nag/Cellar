import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as XLSX from 'xlsx';
import { createResolver } from '../../src/core/formula/resolver';
import type { ResolverWorkbook } from '../../src/core/formula/resolver';
import type { CellRef, RangeRef } from '../../src/core/formula/refs';

const colName = (c: number): string => XLSX.utils.encode_col(c);
const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`;

function wb(
  extra: Partial<ResolverWorkbook> = {},
  used: { r0: number; c0: number; r1: number; c1: number } | null = { r0: 0, c0: 0, r1: 9, c1: 4 },
): ResolverWorkbook {
  return {
    sheets: [
      { name: 'Sheet1', usedRange: used },
      { name: 'Inputs', usedRange: { r0: 0, c0: 0, r1: 4, c1: 4 } },
    ],
    names: [],
    ...extra,
  };
}

const base = createResolver(wb());
const reasons = (f: string): string[] => base.resolveFormula(f, 'Sheet1').untraceable.map((u) => u.reason);

describe('resolver examples (Requirement 6)', () => {
  it('6.1 resolves a cell with anchors', () => {
    const { reads, untraceable } = base.resolveFormula('$B$3+C$4', 'Sheet1');
    expect(untraceable).toEqual([]);
    expect(reads[0]).toMatchObject({ kind: 'cell', row: 2, col: 1, absolute: { row: true, col: true } });
    expect(reads[1]).toMatchObject({ kind: 'cell', row: 3, col: 2, absolute: { row: true, col: false } });
  });
  it('6.2 resolves a range', () => {
    const [r] = base.resolveFormula('SUM(B2:C4)', 'Sheet1').reads as RangeRef[];
    expect(r).toMatchObject({ kind: 'range', r0: 1, c0: 1, r1: 3, c1: 2, rows: 3, cols: 2, size: 6, whole_axis: false });
  });
  it('6.3 clips whole columns and rows to the used range', () => {
    const [c] = base.resolveFormula('SUM(B:B)', 'Sheet1').reads as RangeRef[];
    expect(c).toMatchObject({ r0: 0, r1: 9, c0: 1, c1: 1, whole_axis: true });
    const [r] = base.resolveFormula('SUM(3:3)', 'Sheet1').reads as RangeRef[];
    expect(r).toMatchObject({ r0: 2, r1: 2, c0: 0, c1: 4, whole_axis: true });
  });
  it('6.4 resolves cross-sheet references, including quoted names', () => {
    const w = createResolver({ ...wb(), sheets: [...wb().sheets, { name: "P&L 'x", usedRange: null }] });
    const [a] = w.resolveFormula('Inputs!B2', 'Sheet1').reads as CellRef[];
    expect(a).toMatchObject({ sheet: 'Inputs', cross_sheet: true });
    const [b] = w.resolveFormula("'P&L ''x'!C2:C9", 'Sheet1').reads as RangeRef[];
    expect(b).toMatchObject({ sheet: "P&L 'x", cross_sheet: true, size: 8 });
  });
  it('6.5 resolves a name bound to a cell or range', () => {
    const r = createResolver(
      wb({
        names: [
          { name: 'Rate', scope: null, refersTo: '=Inputs!$B$2' },
          { name: 'Tbl', scope: null, refersTo: '=Sheet1!$A$1:$A$3' },
        ],
      }),
    );
    const a = r.resolveFormula('Rate*2', 'Sheet1');
    expect(a.untraceable).toEqual([]);
    expect(a.reads[0]).toMatchObject({ kind: 'name', name: 'Rate', target: { kind: 'cell', sheet: 'Inputs', row: 1, col: 1 } });
    const b = r.resolveFormula('SUM(Tbl)', 'Sheet1');
    expect(b.reads[0]).toMatchObject({ kind: 'name', target: { kind: 'range', size: 3 } });
  });
  it('6.16 a constant name records the use, no target, not untraceable', () => {
    const r = createResolver(wb({ names: [{ name: 'Tax', scope: null, refersTo: '=0.18' }] }));
    const out = r.resolveFormula('A1*Tax', 'Sheet1');
    expect(out.untraceable).toEqual([]);
    expect(out.reads[1]).toMatchObject({ kind: 'name', name: 'Tax', target: null, constant: true });
  });
  it('6.17 an expression name is untraceable with name-expr and has no target', () => {
    const r = createResolver(wb({ names: [{ name: 'Dbl', scope: null, refersTo: '=Sheet1!$A$1*2' }] }));
    const out = r.resolveFormula('Dbl+1', 'Sheet1');
    expect(out.untraceable).toEqual([{ reason: 'name-expr' }]);
    expect(out.reads[0]).toMatchObject({ kind: 'name', target: null });
  });
  it('6.6 resolves each union part', () => {
    expect(base.resolveFormula('SUM(A1:A5,C1:C5)', 'Sheet1').reads).toHaveLength(2);
  });
  it('6.7 flags INDIRECT and OFFSET as dynamic and keeps static arguments', () => {
    expect(reasons('INDIRECT("A1")')).toEqual(['dynamic']);
    const out = base.resolveFormula('OFFSET(A1,1,1)', 'Sheet1');
    expect(out.untraceable).toEqual([{ reason: 'dynamic' }]);
    expect(out.reads).toHaveLength(1);
  });
  it('6.8 to 6.12 classify untraceable constructs', () => {
    expect(reasons('SUM(Jan:Dec!B2)')).toEqual(['3d-ref']);
    expect(reasons("SUM('Jan:Dec'!B2)")).toEqual(['3d-ref']);
    expect(reasons('[1]Sheet1!A1')).toEqual(['external']);
    expect(reasons('SUM(Sales[Amount])')).toEqual(['table-ref']);
    expect(reasons('SUM(A1#)')).toEqual(['spill']);
    expect(reasons('#REF!+1')).toEqual(['broken-ref']);
    expect(reasons('Sheet1!#REF!')).toEqual(['broken-ref']);
  });
  it('6.13 an unresolvable reference gives a reason and no read', () => {
    const out = base.resolveFormula('Missing!A1+Undefined', 'Sheet1');
    expect(out.reads).toEqual([]);
    expect(out.untraceable).toEqual([{ reason: 'broken-ref' }]);
  });
  it('6.14 a direct read of a blank address is still a read', () => {
    const [c] = base.resolveFormula('Z99', 'Sheet1').reads as CellRef[];
    expect(c).toMatchObject({ row: 98, col: 25 });
  });
});

const arbCell = fc.record({
  row: fc.integer({ min: 0, max: 1048575 }),
  col: fc.integer({ min: 0, max: 16383 }),
  ar: fc.boolean(),
  ac: fc.boolean(),
});

describe('resolver properties', () => {
  // Feature: cellar-core, Property 3: Cell reference resolution matches decoded address and anchors
  // **Validates: Requirements 6.1**
  it('Property 3: cell address decodes with anchors', () => {
    fc.assert(
      fc.property(arbCell, ({ row, col, ar, ac }) => {
        const text = `${ac ? '$' : ''}${colName(col)}${ar ? '$' : ''}${row + 1}`;
        const dec = XLSX.utils.decode_cell(text.replace(/\$/g, ''));
        const [r] = base.resolveFormula(text, 'Sheet1').reads as CellRef[];
        expect(r.row).toBe(dec.r);
        expect(r.col).toBe(dec.c);
        expect(r.absolute).toEqual({ row: ar, col: ac });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: cellar-core, Property 4: Range bounds, size and clipping are arithmetically correct
  // **Validates: Requirements 6.2, 6.3**
  it('Property 4: range arithmetic and whole-axis clipping', () => {
    const corner = fc.record({ row: fc.integer({ min: 0, max: 5000 }), col: fc.integer({ min: 0, max: 200 }) });
    fc.assert(
      fc.property(corner, corner, (a, b) => {
        const t = `${colName(a.col)}${a.row + 1}:${colName(b.col)}${b.row + 1}`;
        const [r] = base.resolveFormula(t, 'Sheet1').reads as RangeRef[];
        expect(r.r0).toBe(Math.min(a.row, b.row));
        expect(r.r1).toBe(Math.max(a.row, b.row));
        expect(r.c0).toBe(Math.min(a.col, b.col));
        expect(r.c1).toBe(Math.max(a.col, b.col));
        expect(r.rows).toBe(r.r1 - r.r0 + 1);
        expect(r.cols).toBe(r.c1 - r.c0 + 1);
        expect(r.size).toBe(r.rows * r.cols);
        expect(r.whole_axis).toBe(false);
      }),
      { numRuns: 100 },
    );
    const used = fc.record({
      r0: fc.integer({ min: 0, max: 50 }),
      c0: fc.integer({ min: 0, max: 50 }),
      dr: fc.integer({ min: 0, max: 50 }),
      dc: fc.integer({ min: 0, max: 50 }),
    });
    fc.assert(
      fc.property(used, fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), fc.boolean(), (u, i, j, isCol) => {
        const ur = { r0: u.r0, c0: u.c0, r1: u.r0 + u.dr, c1: u.c0 + u.dc };
        const res = createResolver(wb({}, ur));
        const t = isCol ? `${colName(i)}:${colName(j)}` : `${i + 1}:${j + 1}`;
        const [r] = res.resolveFormula(t, 'Sheet1').reads as RangeRef[];
        expect(r.whole_axis).toBe(true);
        if (isCol) {
          expect([r.r0, r.r1]).toEqual([ur.r0, ur.r1]);
          expect([r.c0, r.c1]).toEqual([Math.min(i, j), Math.max(i, j)]);
        } else {
          expect([r.c0, r.c1]).toEqual([ur.c0, ur.c1]);
          expect([r.r0, r.r1]).toEqual([Math.min(i, j), Math.max(i, j)]);
        }
        expect(r.size).toBe(r.rows * r.cols);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: cellar-core, Property 5: Cross-sheet references resolve on the named sheet regardless of name shape
  // **Validates: Requirements 6.4**
  it('Property 5: cross-sheet names of any shape', () => {
    const sheetName = fc
      .stringMatching(/^[A-Za-z][A-Za-z &']{0,12}$/)
      .filter((s) => s.toLowerCase() !== 'sheet1');
    fc.assert(
      fc.property(sheetName, arbCell, fc.boolean(), (name, c, asRange) => {
        const w = createResolver({
          sheets: [
            { name: 'Sheet1', usedRange: null },
            { name, usedRange: null },
          ],
          names: [],
        });
        const addr = `${colName(c.col)}${c.row + 1}`;
        const text = `${quote(name)}!${asRange ? `${addr}:${addr}` : addr}`;
        const out = w.resolveFormula(text, 'Sheet1');
        expect(out.untraceable).toEqual([]);
        const [r] = out.reads as (CellRef | RangeRef)[];
        expect(r.sheet).toBe(name);
        expect(r.cross_sheet).toBe(true);
        expect(r.kind).toBe(asRange ? 'range' : 'cell');
      }),
      { numRuns: 100 },
    );
  });

  // Feature: cellar-core, Property 6: Defined-name reads are equivalent to reading the name's target
  // **Validates: Requirements 6.5, 6.16**
  it('Property 6 (resolver half): name read targets equal direct read of refersTo', () => {
    const corner = fc.record({ row: fc.integer({ min: 0, max: 500 }), col: fc.integer({ min: 0, max: 40 }) });
    fc.assert(
      fc.property(corner, corner, fc.boolean(), (a, b, asRange) => {
        const a1 = `$${colName(a.col)}$${a.row + 1}`;
        const b1 = `$${colName(b.col)}$${b.row + 1}`;
        const target = `Inputs!${asRange ? `${a1}:${b1}` : a1}`;
        const r = createResolver(wb({ names: [{ name: 'MyName', scope: null, refersTo: `=${target}` }] }));
        const viaName = r.resolveFormula('MyName', 'Sheet1');
        const direct = r.resolveFormula(target, 'Sheet1');
        expect(viaName.untraceable).toEqual([]);
        expect(viaName.reads).toHaveLength(1);
        expect(viaName.reads[0]).toMatchObject({ kind: 'name', name: 'MyName' });
        const ref = viaName.reads[0];
        expect(ref.kind === 'name' && ref.target).toEqual(direct.reads[0]);
      }),
      { numRuns: 100 },
    );
    fc.assert(
      fc.property(fc.oneof(fc.double({ noNaN: true, noDefaultInfinity: true }).map(String), fc.constant('TRUE'), fc.constant('"txt"')), (k) => {
        const r = createResolver(wb({ names: [{ name: 'K', scope: null, refersTo: `=${k.replace(/^-/, '')}` }] }));
        const out = r.resolveFormula('K', 'Sheet1');
        expect(out.untraceable).toEqual([]);
        expect(out.reads).toHaveLength(1);
        expect(out.reads[0]).toMatchObject({ kind: 'name', target: null, constant: true });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: cellar-core, Property 7: Union arguments resolve independently, one read per part
  // **Validates: Requirements 6.6**
  it('Property 7: each union part resolves as it would alone', () => {
    const part = fc
      .tuple(arbCell, arbCell, fc.boolean())
      .map(([a, b, rng]) => {
        const f = (c: { row: number; col: number }) => `${colName(c.col)}${c.row + 1}`;
        return rng ? `${f(a)}:${f(b)}` : f(a);
      });
    fc.assert(
      fc.property(fc.array(part, { minLength: 1, maxLength: 6 }), (parts) => {
        const union = base.resolveFormula(`SUM(${parts.join(',')})`, 'Sheet1');
        expect(union.reads).toHaveLength(parts.length);
        parts.forEach((p, i) => {
          expect(union.reads[i]).toEqual(base.resolveFormula(p, 'Sheet1').reads[0]);
        });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: cellar-core, Property 8: Untraceable constructs are classified correctly and never guessed
  // **Validates: Requirements 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.17**
  it('Property 8: one construct yields exactly its reason and no guessed read', () => {
    const cases: [(n: number) => string, string][] = [
      [(n) => `INDIRECT("A${n}")`, 'dynamic'],
      [(n) => `OFFSET(A${n},1,1)`, 'dynamic'],
      [(n) => `SUM(Jan:Dec!B${n})`, '3d-ref'],
      [(n) => `[1]Sheet1!A${n}`, 'external'],
      [(n) => `'[Book2.xlsx]Sheet1'!A${n}`, 'external'],
      [(n) => `SUM(Sales[Amount${n}])`, 'table-ref'],
      [(n) => `SUM(A${n}#)`, 'spill'],
      [() => `#REF!`, 'broken-ref'],
      [(n) => `Sheet1!#REF!+${n}`, 'broken-ref'],
      [() => `Dbl`, 'name-expr'],
    ];
    const r = createResolver(wb({ names: [{ name: 'Dbl', scope: null, refersTo: '=Sheet1!$A$1*2' }] }));
    fc.assert(
      fc.property(fc.constantFrom(...cases), fc.integer({ min: 1, max: 9999 }), ([mk, reason], n) => {
        const out = r.resolveFormula(mk(n), 'Sheet1');
        expect(out.untraceable.map((u) => u.reason)).toEqual([reason]);
        // Only the static OFFSET argument may be read; no other construct yields a target.
        const targets = out.reads.filter((x) => x.kind !== 'name');
        if (reason === 'dynamic' && mk(n).startsWith('OFFSET')) expect(targets).toHaveLength(1);
        else expect(targets).toEqual([]);
        for (const x of out.reads) if (x.kind === 'name') expect(x.target).toBeNull();
      }),
      { numRuns: 100 },
    );
  });
});
