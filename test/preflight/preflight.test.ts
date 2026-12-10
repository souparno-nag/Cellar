// Preflight validation tests (stages 0 to 2).
// Property 20: Validity checks name the problem.
// **Validates: Requirements 16.1, 16.2, 16.3, 16.4, 16.5, 16.11**
import { describe, expect, it } from 'vitest';
import { preflightEdits } from '../../src/core/preflight/index.js';
import type { Edit } from '../../src/core/preflight/types.js';
import { basicFixture, runFixture } from './fixtures.js';

async function run(edits: Edit[]) {
  const { runner, queries } = await basicFixture();
  return preflightEdits(runner, queries, edits);
}

describe('preflight validation', () => {
  it('unknown-cell: an edit on a sheet that does not exist', async () => {
    const report = await run([{ cell: 'Nope!A1', value: 1 }]);
    const w = report.warnings.filter((x) => x.code === 'unknown-cell');
    expect(w).toHaveLength(1);
    expect(w[0].cell).toBe('Nope!A1');
    expect(w[0].message).toContain('Nope');
    expect(report.verdict).toBe('block');
  });

  it('invalid-formula: unbalanced parentheses', async () => {
    const report = await run([{ cell: 'Data!B1', formula: '=SUM(A1:A3' }]);
    const w = report.warnings.filter((x) => x.code === 'invalid-formula');
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('parentheses');
    expect(report.verdict).toBe('block');
  });

  it('unresolved-reference: a missing name and a missing sheet', async () => {
    const name = await run([{ cell: 'Data!B1', formula: '=Missing+1' }]);
    const nameW = name.warnings.filter((x) => x.code === 'unresolved-reference');
    expect(nameW).toHaveLength(1);
    expect(nameW[0].message).toContain('Missing');

    const sheet = await run([{ cell: 'Data!B1', formula: '=Nope!A1' }]);
    const sheetW = sheet.warnings.filter((x) => x.code === 'unresolved-reference');
    expect(sheetW).toHaveLength(1);
    expect(sheetW[0].message).toContain('Nope');
  });

  it('broken-reference: #REF! in a formula', async () => {
    const report = await run([{ cell: 'Data!B1', formula: '=#REF!+1' }]);
    const w = report.warnings.filter((x) => x.code === 'broken-reference');
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain('#REF!');
    expect(report.verdict).toBe('block');
  });

  it('untraceable-formula: INDIRECT adds a medium Warning and the verdict stays ok', async () => {
    const report = await run([{ cell: 'Data!B1', formula: '=INDIRECT("A1")' }]);
    const w = report.warnings.filter((x) => x.code === 'untraceable-formula');
    expect(w).toHaveLength(1);
    expect(w[0].severity).toBe('medium');
    expect(w[0].message).toContain('INDIRECT');
    expect(report.verdict).toBe('ok');
  });
});

// Changes, plug and verdict tests (stages 3 to 5).
// Property 14: An invalid Edit does not hide or add other Edits' results.
// Property 15: Changes equal the Store's dependents of the valid edited cells.
// Property 16: Every plug beside an impacted formula of the same shape is reported, and nothing else.
// **Validates: Requirements 15.2, 15.3, 16.6, 16.7, 16.8, 16.9, 16.10, 17.1**
describe('preflight changes, plugs and verdict', () => {
  it('formula-to-value: a value edit on a run formula warns and reports no dependents', async () => {
    const { runner, queries } = await runFixture();
    const report = await preflightEdits(runner, queries, [{ cell: 'Data!B3', value: 7 }]);
    const w = report.warnings.filter((x) => x.code === 'formula-to-value');
    expect(w).toHaveLength(1);
    expect(w[0].cell).toBe('Data!B3');
    expect(report.changes).toEqual({ cells: 0, outputs: [], max_steps: 0 });
  });

  it('plug-will-not-update: a typed number inside the run keeps its value', async () => {
    const { runner, queries } = await runFixture(4);
    const report = await preflightEdits(runner, queries, [{ cell: 'Data!A3', value: 10 }]);
    const w = report.warnings.filter((x) => x.code === 'plug-will-not-update');
    expect(w).toHaveLength(1);
    expect(w[0].cell).toBe('Data!B4');
    expect(w[0].message).toContain('99');
    expect(w[0].message).toContain('=A');
    expect(report.changes).toEqual({ cells: 1, outputs: ['Data!B3'], max_steps: 1 });
  });

  it('verdict block: an invalid edit blocks but the valid edit keeps its results', async () => {
    const { runner, queries } = await basicFixture();
    const report = await preflightEdits(runner, queries, [
      { cell: 'Data!A1', value: 5 },
      { cell: 'Nope!A1', value: 1 },
    ]);
    expect(report.verdict).toBe('block');
    expect(report.warnings.filter((x) => x.code === 'unknown-cell').map((x) => x.cell)).toEqual(['Nope!A1']);
    expect(report.changes).toEqual({ cells: 1, outputs: ['Data!B1'], max_steps: 1 });
  });

  it('verdict review: the plug case without an invalid edit', async () => {
    const { runner, queries } = await runFixture(4);
    const report = await preflightEdits(runner, queries, [{ cell: 'Data!A3', value: 10 }]);
    expect(report.verdict).toBe('review');
  });
});

// Run and cycle tests (stages 6 and 7).
// Property 17: Runs are broken or fixed according to the neighbours' agreement.
// Property 18: Edits that close a loop, alone or together, give creates-cycle.
// **Validates: Requirements 17.2, 17.3, 17.4, 17.7**
describe('preflight runs and cycles', () => {
  it('breaks-run: B3 =A4 inside the run warns and suggests the whole run', async () => {
    const { runner, queries } = await runFixture();
    const report = await preflightEdits(runner, queries, [{ cell: 'Data!B3', formula: '=A4' }]);
    const w = report.warnings.filter((x) => x.code === 'breaks-run');
    expect(w).toHaveLength(1);
    expect(w[0].cell).toBe('Data!B3');
    expect(w[0].severity).toBe('high');
    expect(report.suggestions).toHaveLength(1);
    expect(report.suggestions[0].code).toBe('apply-to-run');
    expect(report.suggestions[0].cells).toEqual(['B1', 'B2', 'B3', 'B4', 'B5', 'B6'].map((c) => `Data!${c}`));
  });

  it('fixes-run: editing the odd B3 to match its neighbours reports info', async () => {
    const { runner, queries } = await runFixture(undefined, 3);
    const report = await preflightEdits(runner, queries, [{ cell: 'Data!B3', formula: '=A3' }]);
    const w = report.warnings.filter((x) => x.code === 'fixes-run');
    expect(w).toHaveLength(1);
    expect(w[0].cell).toBe('Data!B3');
    expect(w[0].severity).toBe('info');
    expect(report.warnings.some((x) => x.code === 'breaks-run')).toBe(false);
    expect(report.suggestions).toEqual([]);
  });

  it('creates-cycle: A1 =B1 when B1 already reads A1', async () => {
    const { runner, queries } = await runFixture();
    const report = await preflightEdits(runner, queries, [{ cell: 'Data!A1', formula: '=B1' }]);
    const w = report.warnings.filter((x) => x.code === 'creates-cycle');
    expect(w.map((x) => x.cell)).toEqual(['Data!A1']);
    expect(report.verdict).toBe('block');
  });

  it('creates-cycle: two edits that close a loop together both warn', async () => {
    const { runner, queries } = await runFixture();
    const report = await preflightEdits(runner, queries, [
      { cell: 'Data!A1', formula: '=B2' },
      { cell: 'Data!B2', formula: '=A1' },
    ]);
    const w = report.warnings.filter((x) => x.code === 'creates-cycle');
    expect(w.map((x) => x.cell).sort()).toEqual(['Data!A1', 'Data!B2']);
  });
});
