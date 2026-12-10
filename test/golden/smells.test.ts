// Golden smells test: loads smells.xlsx into an in-memory store and checks every smell query
// against the hand-written smells.expected.json.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadSmellQueries } from '../../src/cli/query-files.js';
import { loadBatch } from '../../src/cli/loader.js';
import { NodeRunner } from '../../src/cli/node-runner.js';
import { buildGraphBatch, deriveAll } from '../../src/core/graph.js';
import { parseWorkbook } from '../../src/core/parse.js';
import { runSmells, type EvidenceValue } from '../../src/core/smells.js';
import type { ImportMetadata } from '../../src/core/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const META: ImportMetadata = { sha256: 'test', importedAt: '2000-01-01T00:00:00.000Z', cellarVersion: '0.0.0' };

interface ExpectedFinding {
  smell: string;
  cell: string;
  severity: string;
  evidenceKeys: string[];
  evidence: Record<string, EvidenceValue>;
}
interface Expected {
  workbook: string;
  findings: ExpectedFinding[];
  nearMisses: { smell: string; cell: string }[];
}

const triple = (f: { smell: string; cell: string; severity: string }): string =>
  JSON.stringify([f.smell, f.cell, f.severity]);

describe('smells golden workbook', () => {
  const dir = join(root, 'samples', 'golden');
  const expected = JSON.parse(readFileSync(join(dir, 'smells.expected.json'), 'utf8')) as Expected;

  async function load(): Promise<NodeRunner> {
    const model = parseWorkbook(readFileSync(join(dir, 'smells.xlsx')), expected.workbook);
    const batch = buildGraphBatch(model, deriveAll(model), META);
    const runner = new NodeRunner(':memory:', { readOnly: false });
    await loadBatch(runner, batch);
    return runner;
  }

  it('every query returns smell, cell, severity, evidence and finds exactly the expected findings', async () => {
    const runner = await load();
    const queries = loadSmellQueries();
    expect(queries.map((q) => q.name).sort()).toEqual([
      'circular-reference',
      'hardcoded-in-formula-run',
      'inconsistent-formula',
      'range-stops-short',
      'reads-blank-or-text',
      'repeated-constant',
    ]);

    for (const q of queries) {
      const rows = await runner.run(q.text);
      for (const row of rows) {
        expect(Object.keys(row), `${q.name} columns`).toEqual(['smell', 'cell', 'severity', 'evidence']);
      }
    }

    const found = await runSmells(runner, queries);
    const want = [...expected.findings]
      .sort((a, b) => (triple(a) < triple(b) ? -1 : triple(a) > triple(b) ? 1 : 0));
    const got = [...found].sort((a, b) => (triple(a) < triple(b) ? -1 : triple(a) > triple(b) ? 1 : 0));

    expect(got.map(triple), 'findings (missing or extra)').toEqual(want.map(triple));
    for (let i = 0; i < want.length; i++) {
      const w = want[i]!;
      const g = got[i]!;
      expect(Object.keys(g.evidence).sort(), `${w.cell} evidence keys`).toEqual([...w.evidenceKeys].sort());
      for (const [k, v] of Object.entries(w.evidence)) {
        expect(g.evidence[k], `${w.smell} ${w.cell} evidence.${k}`).toEqual(v);
      }
    }

    const foundKeys = new Set(found.map((f) => `${f.smell}\u0000${f.cell}`));
    for (const n of expected.nearMisses) {
      expect(foundKeys.has(`${n.smell}\u0000${n.cell}`), `near miss ${n.smell} ${n.cell}`).toBe(false);
    }
  });
});
