// Golden workbook generator (M1). Writes ten mini-workbooks with SheetJS into samples/golden/.
// Run: node --experimental-strip-types scripts/make-golden.ts
//
// Every formula cell is written with both its formula (`f`) and a cached value (`v`),
// because Cellar never recalculates. One cell in `basic` has no cached value on purpose.
//
// Each workbook has a hand-written sibling `<name>.expected.json` (NOT generated from parser
// output). Shape of expected.json:
//   {
//     "workbook": "<file name>",
//     "workbookProps": { sheets, cells, formulas, untraceable },   // Workbook node; Import_Metadata excluded
//     "nodes":         { Sheet, Cell, Range, Name, Const },        // exact node counts per label (Workbook is always 1)
//     "relationships": { HAS_SHEET, HAS_CELL, READS, COVERS, USES_NAME, REFERS_TO,
//                        DOWN, RIGHT, LABELLED_BY, USES_CONST },    // exact counts per type
//     "cells":  [ { "id": "...", "props": { subset of Cell properties } } ],   // listed props must match
//     "nodeProps": [ { "label": "Range|Name|Const|Sheet", "id": "...", "props": {...} } ],
//     "edges":  [ { "type": "...", "from": "...", "to": "...", "props": {...} } ],  // each must exist, props are a subset
//     "absentEdges": [ { "type": "...", "from": "...", "to": "..." } ],            // each must NOT exist
//     "sameScc": [ ["id", "id"] ],           // optional: groups of cells sharing one non-null scc id
//     "sameR1c1": [ ["id", "id"] ]           // optional: groups of cells with identical r1c1 strings
//   }
// r1c1 format: relative parts as R[n]C[n] (0 offset written R / C), absolute parts as R<n>C<n>,
// a range as two references joined by ':', function names uppercased, whitespace removed.
//
// Conventions the expectations rely on (from the design):
//   * Cell nodes = populated cells + `empty` cells that a formula reads directly.
//   * kind: formula = has formula text; input = typed number/bool/date (including the non-anchor
//     cells of a multi-cell array result); label = typed text; empty = blank cell read directly.
//   * DOWN/RIGHT go only between populated cells; `gap` = addresses skipped between them.
//   * LABELLED_BY starts at input/formula cells and ends at the first `label` cell (formula
//     cells that return text are not labels); `distance` = row/column index difference.
//   * READS.absolute is true only when every part of the reference carries `$`.
//   * level: input/label cells are not asserted; a formula is 1 + the max level of what it
//     reads (ranges expanded to populated covered cells; unpopulated cells count as 0).
import * as XLSX from 'xlsx';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

type Spec = {
  v?: string | number | boolean;
  f?: string; // formula without '='
  F?: string; // array formula range
};
type SheetSpec = { name: string; cells: Record<string, Spec> };
type Names = { Name: string; Ref: string; Sheet?: number }[];

function colIndex(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function build(sheets: SheetSpec[], names: Names = []): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws: XLSX.WorkSheet = {};
    let r0 = Infinity, c0 = Infinity, r1 = -1, c1 = -1;
    for (const [addr, spec] of Object.entries(s.cells)) {
      const m = /^([A-Z]+)(\d+)$/.exec(addr)!;
      const c = colIndex(m[1]);
      const r = Number(m[2]) - 1;
      r0 = Math.min(r0, r); c0 = Math.min(c0, c);
      r1 = Math.max(r1, r); c1 = Math.max(c1, c);
      const cell: XLSX.CellObject = { t: 'n' };
      if (typeof spec.v === 'string') cell.t = 's';
      else if (typeof spec.v === 'boolean') cell.t = 'b';
      if (spec.v !== undefined) cell.v = spec.v;
      if (spec.f !== undefined) cell.f = spec.f;
      if (spec.F !== undefined) (cell as XLSX.CellObject & { F?: string }).F = spec.F;
      ws[addr] = cell;
    }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: r0, c: c0 }, e: { r: r1, c: c1 } });
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  if (names.length) wb.Workbook = { ...(wb.Workbook ?? {}), Names: names };
  return wb;
}

// Smells golden workbook (cellar-analysis task 3.1). Layout follows design.md "Smells golden workbook".
function colLetter(i: number): string {
  return String.fromCharCode(65 + i);
}

function smellsWorkbook(): XLSX.WorkBook {
  // Numbers 1..n down a column starting at `row`.
  const nums = (cells: Record<string, Spec>, col: string, from: number, to: number) => {
    for (let r = from; r <= to; r++) cells[`${col}${r}`] = { v: r - from + 1 };
  };

  // Incons
  const incons: Record<string, Spec> = {};
  nums(incons, 'A', 1, 7);
  const bRefs = [1, 2, 3, 5, 5, 6, 7];
  bRefs.forEach((n, i) => { incons[`B${i + 1}`] = { f: `A${n}`, v: n }; });
  for (let i = 0; i < 7; i++) {
    const c = colLetter(3 + i); // D..J
    incons[`${c}1`] = { v: i + 1 };
    incons[`${c}2`] = c === 'G' ? { f: 'H1', v: 5 } : { f: `${c}1`, v: i + 1 };
  }
  for (let r = 1; r <= 5; r++) incons[`M${r}`] = { f: r % 2 ? '$A$1' : '$A$2', v: r % 2 ? 1 : 2 };
  for (let r = 10; r <= 14; r++) {
    for (let c = 1; c <= 5; c++) { // B..F
      const addr = `${colLetter(c)}${r}`;
      incons[addr] = addr === 'D12' ? { f: '$A$2', v: 2 } : { f: '$A$1', v: 1 };
    }
  }

  // Plugs
  const plugs: Record<string, Spec> = {};
  nums(plugs, 'A', 1, 7);
  for (let r = 1; r <= 7; r++) plugs[`B${r}`] = r === 4 ? { v: 99 } : { f: `A${r}`, v: r };
  for (let i = 0; i < 7; i++) {
    const c = colLetter(3 + i);
    plugs[`${c}1`] = { v: i + 1 };
    plugs[`${c}2`] = c === 'G' ? { v: 77 } : { f: `${c}1`, v: i + 1 };
  }
  plugs.A20 = { f: '$A$1', v: 1 }; plugs.B20 = { v: 5 }; plugs.C20 = { f: '$A$2', v: 2 };
  plugs.M1 = { f: '$A$1', v: 1 }; plugs.M2 = { v: 5 }; plugs.M3 = { f: '$A$2', v: 2 };
  plugs.Q1 = { v: 'Total' }; plugs.Q2 = { v: 3 }; plugs.Q3 = { f: '$A$1', v: 1 };

  // Short
  const short: Record<string, Spec> = {};
  nums(short, 'A', 1, 10);
  short.C1 = { f: 'SUM(A1:A7)', v: 28 };
  nums(short, 'E', 1, 10);
  short.G1 = { f: 'SUM(E4:E10)', v: 49 };
  nums(short, 'I', 1, 10);
  short.K1 = { f: 'SUM(I1:I5)', v: 15 };
  short.K2 = { f: 'SUM(I6:I10)', v: 40 };
  nums(short, 'M', 1, 5);
  short.M6 = { v: 'Total' };
  short.O1 = { f: 'SUM(M1:M5)', v: 15 };
  nums(short, 'Q', 1, 4);
  short.Q5 = { f: 'Q1', v: 1 };
  short.S1 = { f: 'SUM(Q1:Q4)', v: 10 };
  nums(short, 'U', 1, 4);
  short.U6 = { v: 6 };
  short.W1 = { f: 'SUM(U1:U4)', v: 10 };

  // Const
  const cnst: Record<string, Spec> = {
    A1: { v: 10 }, A2: { v: 20 }, A3: { v: 30 },
    B1: { f: 'A1*0.35', v: 3.5 }, B2: { f: 'A2*0.35', v: 7 }, B3: { f: 'A3*0.35', v: 10.5 },
    D1: { f: 'A1*0.5', v: 5 }, D2: { f: 'A2*0.5', v: 10 },
  };

  // Blank
  const blank: Record<string, Spec> = {
    A1: { v: 5 }, A2: { v: 'Rate' },
    C1: { f: 'A1*B1', v: 0 },
    C2: { f: 'A1*A2', v: '#VALUE!' },
    C3: { f: 'A2', v: 'Rate' },
    C4: { f: '-A2', v: '#VALUE!' },
    C5: { f: 'A1*A1', v: 25 },
    E1: { v: 1 }, E3: { v: 3 }, F1: { f: 'SUM(E1:E3)', v: 4 },
  };

  // Cycle
  const cycle: Record<string, Spec> = {
    A1: { v: 5 },
    B1: { f: 'C1+A1', v: 10 }, C1: { f: 'B1+A1', v: 10 },
    A5: { f: 'A5+A1', v: 5 },
    A3: { v: 1 }, B3: { f: 'A3', v: 1 }, C3: { f: 'B3', v: 1 },
  };

  return build([
    { name: 'Incons', cells: incons },
    { name: 'Plugs', cells: plugs },
    { name: 'Short', cells: short },
    { name: 'Const', cells: cnst },
    { name: 'Blank', cells: blank },
    { name: 'Cycle', cells: cycle },
  ]);
}

const golden: Record<string, XLSX.WorkBook> = {
  basic: build([
    {
      name: 'Sheet1',
      cells: {
        A1: { v: 'Item' }, B1: { v: 'Amount' },
        A2: { v: 'Revenue' }, B2: { v: 100 },
        A3: { v: 'Cost' }, B3: { v: 60 },
        A4: { v: 'Other' }, B4: { v: 15 },
        A5: { v: 'Total' }, B5: { f: 'SUM(B2:B4)', v: 175 },
        A6: { v: 'Tax' }, B6: { f: 'B5*0.35', v: 61.25 },
        A7: { v: 'Mix' }, B7: { f: 'sum(B2:B3,B4)', v: 175 },
        A8: { v: 'Blank ref' }, B8: { f: 'D1+1', v: 1 },
        A9: { v: 'No cache' }, B9: { f: 'B2*2' }, // deliberately no cached value
        A10: { v: 'Rounded' }, B10: { f: 'ROUND(B6,2)', v: 61.25 },
      },
    },
  ]),

  'cross-sheet': build([
    { name: 'Inputs', cells: { A1: { v: 2 } } },
    { name: 'P&L 2001', cells: { A1: { v: 5 }, A2: { v: 7 } } },
    { name: "Bob's Sheet", cells: { A1: { v: 3 } } },
    {
      name: 'Summary',
      cells: {
        A1: { f: "'P&L 2001'!A1+'Bob''s Sheet'!A1", v: 8 },
        A2: { f: "SUM('P&L 2001'!A1:A2)", v: 12 },
        A3: { f: 'Inputs!A1*A1', v: 16 },
      },
    },
  ]),

  names: build(
    [
      {
        name: 'Inputs',
        cells: {
          A1: { v: 'Tax rate' }, B1: { v: 0.2 },
          A2: { v: 'Price 1' }, B2: { v: 10 },
          A3: { v: 'Price 2' }, B3: { v: 20 },
          A4: { v: 'Price 3' }, B4: { v: 30 },
        },
      },
      {
        name: 'Calc',
        cells: {
          A1: { f: 'SUM(Prices)', v: 60 },
          A2: { f: 'A1*TaxRate', v: 12 },
          A3: { f: 'A1*Rate18', v: 10.8 },
        },
      },
    ],
    [
      { Name: 'TaxRate', Ref: 'Inputs!$B$1' },
      { Name: 'Prices', Ref: 'Inputs!$B$2:$B$4' },
      { Name: 'Rate18', Ref: '0.18' },
      // Same name scoped to two sheets: two Name nodes, ids carry the sheet.
      { Name: 'Local', Ref: 'Inputs!$B$1', Sheet: 0 },
      { Name: 'Local', Ref: 'Calc!$A$1', Sheet: 1 },
    ],
  ),

  anchors: build([
    {
      name: 'Sheet1',
      cells: {
        A1: { v: 2 }, C1: { v: 10 }, D1: { v: 20 },
        A3: { v: 100 }, A4: { v: 200 },
        C3: { f: '$A$1+C$1+$A3', v: 112 },
        D3: { f: '$A$1+D$1+$A3', v: 122 },
        C4: { f: '$A$1+C$1+$A4', v: 212 },
        D4: { f: '$A$1+D$1+$A4', v: 222 },
      },
    },
  ]),

  'whole-column': build([
    {
      name: 'Sheet1',
      cells: {
        C1: { v: 'Amount' }, C2: { v: 10 }, C3: { v: 20 }, C4: { v: 30 },
        E1: { f: 'SUM(C:C)', v: 60 },
        E2: { f: 'SUM(3:3)', v: 20 },
      },
    },
  ]),

  strings: build([
    {
      name: 'Sheet1',
      cells: {
        A1: { v: 5 },
        B1: { f: '"a,b"&A1', v: 'a,b5' },
        B2: { f: '"Total:"', v: 'Total:' },
        B3: { f: '"Sum of B1:B2"', v: 'Sum of B1:B2' },
        B4: { f: '"say ""A1"" now"', v: 'say "A1" now' },
      },
    },
  ]),

  untraceable: build([
    {
      name: 'Sheet1',
      cells: {
        A1: { v: 4 }, A2: { v: 5 },
        B1: { f: 'INDIRECT("A1")', v: 4 },
        B2: { f: 'OFFSET(A1,1,0)', v: 5 },
        B3: { f: '[1]Sheet1!A1', v: 7 },
        B4: { f: 'SUM(Sales[Amount])', v: 9 },
      },
    },
  ]),

  arrays: build([
    {
      name: 'Sheet1',
      cells: {
        A1: { v: 10 }, A2: { v: 20 }, A3: { v: 30 },
        C1: { f: 'SUM(A1:A3*2)', F: 'C1', v: 120 },
        E1: { f: 'A1:A3*2', F: 'E1:E3', v: 20 },
        E2: { v: 40 },
        E3: { v: 60 },
      },
    },
  ]),

  cycle: build([
    {
      name: 'Sheet1',
      cells: {
        A1: { v: 5 },
        B1: { f: 'C1+A1', v: 15 },
        C1: { f: 'B1*2', v: 30 },
      },
    },
  ]),

  smells: smellsWorkbook(),
};

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'samples', 'golden');
mkdirSync(outDir, { recursive: true });
for (const [name, wb] of Object.entries(golden)) {
  const bytes = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  writeFileSync(join(outDir, `${name}.xlsx`), bytes);
  console.log(`wrote samples/golden/${name}.xlsx`);
}
