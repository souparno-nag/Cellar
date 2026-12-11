import { describe, expect, it } from 'vitest';
import { runEval } from '../../src/eval/run.js';
import { renderInjectionJson } from '../../src/eval/report.js';

describe('evaluation run', () => {
  it('gives identical injection JSON for the same seed', async () => {
    const opts = { seed: 42, bases: ['samples/lemonade-clean.xlsx'], enronDir: null };
    const first = await runEval(opts);
    const second = await runEval(opts);
    expect(renderInjectionJson(first)).toBe(renderInjectionJson(second));
  }, 300_000);
});
