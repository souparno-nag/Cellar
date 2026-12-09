// Golden Store tests: load each golden GraphBatch into an in-memory Relate store, compare counts and
// edges with expected.json, and run the real trace.cypher and impact.cypher files against it.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadBatch } from '../../src/cli/loader.js';
import { NodeRunner } from '../../src/cli/node-runner.js';
import { buildGraphBatch, deriveAll } from '../../src/core/graph.js';
import { parseWorkbook } from '../../src/core/parse.js';
import type { ImportMetadata } from '../../src/core/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const META: ImportMetadata = { sha256: 'test', importedAt: '2000-01-01T00:00:00.000Z', cellarVersion: '0.0.0' };

type Props = Record<string, unknown>;
interface Expected {
  workbook: string;
  nodes: Record<string, number>;
  relationships: Record<string, number>;
  edges?: { type: string; from: string; to: string; props?: Props }[];
  absentEdges?: { type: string; from: string; to: string }[];
}

const LABELS: Record<string, string> = { Sheet: 'Sheet', Cell: 'Cell', Range: 'Range', Name: 'Name', Const: 'Const' };
const ENDS: Record<string, [string[], string[]]> = {
  HAS_SHEET: [['Workbook'], ['Sheet']],
  HAS_CELL: [['Sheet'], ['Cell']],
  READS: [['Cell'], ['Cell', 'Range']],
  COVERS: [['Range'], ['Cell']],
  USES_NAME: [['Cell'], ['Name']],
  REFERS_TO: [['Name'], ['Cell', 'Range']],
  DOWN: [['Cell'], ['Cell']],
  RIGHT: [['Cell'], ['Cell']],
  LABELLED_BY: [['Cell'], ['Cell']],
  USES_CONST: [['Cell'], ['Const']],
};

async function loadGolden(name: string): Promise<{ runner: NodeRunner; expected: Expected }> {
  const dir = join(root, 'samples', 'golden');
  const expected = JSON.parse(readFileSync(join(dir, `${name}.expected.json`), 'utf8')) as Expected;
  const model = parseWorkbook(readFileSync(join(dir, `${name}.xlsx`)), expected.workbook);
  const batch = buildGraphBatch(model, deriveAll(model), META);
  const runner = new NodeRunner(':memory:', { readOnly: false });
  await loadBatch(runner, batch);
  return { runner, expected };
}

/** Loads a query file and drops its `//` header lines. */
function queryText(file: string): string {
  return readFileSync(join(root, 'queries', file), 'utf8')
    .split(/\r?\n/)
    .filter((l) => !l.trimStart().startsWith('//'))
    .join('\n')
    .trim()
    .replace(/;$/, '');
}

const num = (v: unknown): number => Number(v);

async function checkStore(name: string): Promise<void> {
  const { runner, expected } = await loadGolden(name);

  for (const [label, n] of Object.entries(expected.nodes)) {
    const rows = await runner.run(`MATCH (n:${LABELS[label]}) RETURN count(n) AS n`);
    expect(num(rows[0]?.n), `store ${label} count`).toBe(n);
  }
  for (const [type, n] of Object.entries(expected.relationships)) {
    const [from, to] = ENDS[type]!;
    let total = 0;
    for (const f of from) {
      for (const t of to) {
        const rows = await runner.run(`MATCH (:${f})-[e:${type}]->(:${t}) RETURN count(e) AS n`);
        total += num(rows[0]?.n);
      }
    }
    expect(total, `store ${type} count`).toBe(n);
  }
  for (const e of expected.edges ?? []) {
    const [from, to] = ENDS[e.type]!;
    let found: Props[] = [];
    for (const f of from) {
      for (const t of to) {
        const rows = await runner.run(
          `MATCH (a:${f} {id: $from})-[e:${e.type}]->(b:${t} {id: $to}) RETURN properties(e) AS p`,
          { from: e.from, to: e.to },
        );
        found = found.concat(rows.map((r) => r.p as Props));
      }
    }
    const ok = found.some((p) => Object.entries(e.props ?? {}).every(([k, v]) => JSON.stringify(p[k]) === JSON.stringify(v)));
    expect(ok, `store edge ${e.type} ${e.from} -> ${e.to}; found ${JSON.stringify(found)}`).toBe(true);
  }
  for (const e of expected.absentEdges ?? []) {
    const [from, to] = ENDS[e.type]!;
    let n = 0;
    for (const f of from) {
      for (const t of to) {
        const rows = await runner.run(
          `MATCH (a:${f} {id: $from})-[e:${e.type}]->(b:${t} {id: $to}) RETURN count(e) AS n`,
          { from: e.from, to: e.to },
        );
        n += num(rows[0]?.n);
      }
    }
    expect(n, `store absent edge ${e.type} ${e.from} -> ${e.to}`).toBe(0);
  }
}

describe('golden stores', () => {
  for (const name of [
    'basic', 'cross-sheet', 'names', 'anchors', 'whole-column', 'strings', 'untraceable', 'arrays', 'cycle',
  ]) {
    it(`loads ${name} and matches expected.json`, () => checkStore(name));
  }
});

describe('trace.cypher', () => {
  const trace = queryText('trace.cypher');

  it('returns precedents nearest first through a range, with labels (basic)', async () => {
    const { runner } = await loadGolden('basic');
    const rows = await runner.run(trace, { id: 'Sheet1!B10' });
    expect(rows.map((r) => [r.cell, num(r.steps)])).toEqual([
      ['Sheet1!B6', 1],
      ['Sheet1!B5', 2],
      ['Sheet1!B2', 3],
      ['Sheet1!B3', 3],
      ['Sheet1!B4', 3],
    ]);
    const b2 = rows.find((r) => r.cell === 'Sheet1!B2')!;
    expect(b2.kind).toBe('input');
    expect(b2.value).toBe(100);
    expect(b2.row_label).toBe('Revenue');
    expect(rows.find((r) => r.cell === 'Sheet1!B5')!.formula).toBe('SUM(B2:B4)');
  });

  it('follows cross-sheet reads (cross-sheet)', async () => {
    const { runner } = await loadGolden('cross-sheet');
    const rows = await runner.run(trace, { id: 'Summary!A3' });
    expect(rows.map((r) => [r.cell, num(r.steps)])).toEqual([
      ['Inputs!A1', 1],
      ['Summary!A1', 1],
      ['Bob\'s Sheet!A1', 2],
      ['P&L 2001!A1', 2],
    ]);
  });

  it('terminates on a cycle (cycle)', async () => {
    const { runner } = await loadGolden('cycle');
    const rows = await runner.run(trace, { id: 'Sheet1!B1' });
    const ids = rows.map((r) => r.cell);
    expect(ids).toContain('Sheet1!A1');
    expect(ids).toContain('Sheet1!C1');
  });
});

describe('impact.cypher', () => {
  const impact = queryText('impact.cypher');

  it('returns dependents nearest first with output flags (basic)', async () => {
    const { runner } = await loadGolden('basic');
    const rows = await runner.run(impact, { ids: ['Sheet1!B2'] });
    expect(rows.map((r) => [r.cell, num(r.steps), r.is_output])).toEqual([
      ['Sheet1!B5', 1, false],
      ['Sheet1!B7', 1, true],
      ['Sheet1!B9', 1, true],
      ['Sheet1!B6', 2, false],
      ['Sheet1!B10', 3, true],
    ]);
  });

  it('takes the minimum step count over several start cells (cross-sheet)', async () => {
    const { runner } = await loadGolden('cross-sheet');
    const rows = await runner.run(impact, { ids: ['P&L 2001!A1', 'Inputs!A1'] });
    expect(rows.map((r) => [r.cell, num(r.steps)])).toEqual([
      ['Summary!A1', 1],
      ['Summary!A2', 1],
      ['Summary!A3', 1],
    ]);
  });
});
