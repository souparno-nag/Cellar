// Preflight validation tests (stages 0 to 2).
// Property 20: Validity checks name the problem.
// **Validates: Requirements 16.1, 16.2, 16.3, 16.4, 16.5, 16.11**
import { describe, expect, it } from 'vitest';
import { preflightEdits } from '../../src/core/preflight/index.js';
import type { Edit } from '../../src/core/preflight/types.js';
import { basicFixture } from './fixtures.js';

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
