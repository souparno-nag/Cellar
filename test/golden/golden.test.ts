// Golden tests: build each samples/golden workbook into a GraphBatch and compare it with its
// hand-written expected.json (format documented in scripts/make-golden.ts).
// Import_Metadata (sha256, imported_at, cellar_version) is never compared.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { deriveAll, buildGraphBatch } from '../../src/core/graph.js';
import { parseWorkbook } from '../../src/core/parse.js';
import type { GraphBatch, ImportMetadata } from '../../src/core/types.js';

const goldenDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'samples', 'golden');

const META: ImportMetadata = { sha256: 'test', importedAt: '2000-01-01T00:00:00.000Z', cellarVersion: '0.0.0' };

type Props = Record<string, unknown>;
interface Expected {
  workbook: string;
  workbookProps: Props;
  nodes: Record<string, number>;
  relationships: Record<string, number>;
  cells?: { id: string; props: Props }[];
  nodeProps?: { label: string; id: string; props: Props }[];
  edges?: { type: string; from: string; to: string; props?: Props }[];
  absentEdges?: { type: string; from: string; to: string }[];
  sameScc?: string[][];
  sameR1c1?: string[][];
}

export function buildGolden(name: string): { batch: GraphBatch; expected: Expected } {
  const bytes = readFileSync(join(goldenDir, `${name}.xlsx`));
  const expected = JSON.parse(readFileSync(join(goldenDir, `${name}.expected.json`), 'utf8')) as Expected;
  const model = parseWorkbook(bytes, expected.workbook);
  const batch = buildGraphBatch(model, deriveAll(model), META);
  return { batch, expected };
}

type Row = { from: string; to: string } & Props;

function relRows(b: GraphBatch): Record<string, Row[]> {
  return {
    HAS_SHEET: b.hasSheet,
    HAS_CELL: b.hasCell,
    READS: [...b.readsCell, ...b.readsRange],
    COVERS: b.coversCell,
    USES_NAME: b.usesName,
    REFERS_TO: [...b.refersToCell, ...b.refersToRange],
    DOWN: b.down,
    RIGHT: b.right,
    LABELLED_BY: b.labelledBy,
    USES_CONST: b.usesConst,
  } as unknown as Record<string, Row[]>;
}

function nodeRows(b: GraphBatch): Record<string, ({ id: string } & Props)[]> {
  return {
    Sheet: b.sheets,
    Cell: b.cells,
    Range: b.ranges,
    Name: b.names,
    Const: b.consts,
  } as unknown as Record<string, ({ id: string } & Props)[]>;
}

function matches(actual: Props, want: Props): boolean {
  return Object.entries(want).every(([k, v]) => JSON.stringify(actual[k]) === JSON.stringify(v));
}

/** Assert one batch against its expected.json. Handles every key of the format. */
export function runGolden(name: string): void {
  const { batch, expected } = buildGolden(name);
  const rels = relRows(batch);
  const nodes = nodeRows(batch);

  expect(batch.workbook.id).toBe(expected.workbook);
  const { sha256: _s, imported_at: _i, cellar_version: _c, ...wbProps } = batch.workbook;
  expect(matches(wbProps as Props, expected.workbookProps), JSON.stringify(wbProps)).toBe(true);

  for (const [label, n] of Object.entries(expected.nodes)) {
    expect(nodes[label]?.length, `node count ${label}`).toBe(n);
  }
  for (const [type, n] of Object.entries(expected.relationships)) {
    expect(rels[type]?.length, `relationship count ${type}`).toBe(n);
  }

  const cellById = new Map(batch.cells.map((c) => [c.id, c as unknown as Props]));
  for (const c of expected.cells ?? []) {
    const actual = cellById.get(c.id);
    expect(actual, `cell ${c.id} exists`).toBeDefined();
    for (const [k, v] of Object.entries(c.props)) {
      expect(actual![k], `${c.id}.${k}`).toEqual(v);
    }
  }

  for (const n of expected.nodeProps ?? []) {
    const actual = nodes[n.label]?.find((r) => r.id === n.id);
    expect(actual, `${n.label} ${n.id} exists`).toBeDefined();
    for (const [k, v] of Object.entries(n.props)) {
      expect(actual![k], `${n.id}.${k}`).toEqual(v);
    }
  }

  for (const e of expected.edges ?? []) {
    const cands = (rels[e.type] ?? []).filter((r) => r.from === e.from && r.to === e.to);
    const ok = cands.some((r) => matches(r, e.props ?? {}));
    expect(ok, `edge ${e.type} ${e.from} -> ${e.to} ${JSON.stringify(e.props ?? {})}; found ${JSON.stringify(cands)}`).toBe(true);
  }
  for (const e of expected.absentEdges ?? []) {
    const found = (rels[e.type] ?? []).some((r) => r.from === e.from && r.to === e.to);
    expect(found, `absent edge ${e.type} ${e.from} -> ${e.to}`).toBe(false);
  }

  for (const group of expected.sameScc ?? []) {
    const ids = group.map((id) => cellById.get(id)?.scc);
    expect(ids[0], `scc of ${group[0]}`).not.toBeNull();
    expect(new Set(ids).size, `sameScc ${group.join(',')}`).toBe(1);
  }
  for (const group of expected.sameR1c1 ?? []) {
    const forms = group.map((id) => cellById.get(id)?.r1c1);
    expect(forms[0], `r1c1 of ${group[0]}`).toBeTruthy();
    expect(new Set(forms).size, `sameR1c1 ${group.join(',')}`).toBe(1);
  }
}

describe('golden workbooks', () => {
  it('basic', () => runGolden('basic'));
  it('cross-sheet', () => runGolden('cross-sheet'));
  it('names', () => runGolden('names'));
  it('anchors', () => runGolden('anchors'));
  it('whole-column', () => runGolden('whole-column'));
  it('strings', () => runGolden('strings'));
  it('untraceable', () => runGolden('untraceable'));
  it('arrays', () => runGolden('arrays'));
  it('cycle', () => runGolden('cycle'));
});
