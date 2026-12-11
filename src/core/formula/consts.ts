// The single Constant_Ignore_List plus helpers that record the numeric constants
// and function names of a formula. No Node built-ins and no @relate/* imports.

import { tokenize } from './tokenizer.js';
import type { Token } from './tokenizer.js';

/** Numeric values never recorded as constants. -1 is a sign flip, like 1 a unit. */
export const IGNORED_VALUES: ReadonlySet<number> = new Set([0, 1, -1]);

/**
 * Zero-based argument positions that are counts or positions rather than data,
 * per function. Edit this table to change what is ignored.
 */
export const IGNORED_ARGS: Readonly<Record<string, readonly number[]>> = {
  ROUND: [1],
  VLOOKUP: [2, 3],
  INDEX: [1, 2],
  MATCH: [2, 3],
  LEFT: [1],
  MID: [1, 2],
  RIGHT: [1],
  CHOOSE: [0],
};

function normFn(name: string): string {
  return name.toUpperCase().replace(/^_XLFN\./, '');
}

/** Numeric literals not excluded by the ignore list, in source order, deduplicated. */
export function recordConstants(formula: string, tokens?: Token[]): number[] {
  const toks = (tokens ?? tokenize(formula)).filter((t) => t.type !== 'whitespace');
  const stack: ({ fn: string; arg: number } | null)[] = [];
  const found: number[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'paren') {
      if (t.text === '(') {
        const prev = toks[i - 1];
        stack.push(prev && prev.type === 'function' ? { fn: normFn(prev.text), arg: 0 } : null);
      } else if (t.text === ')') stack.pop();
    } else if (t.type === 'separator') {
      const top = stack[stack.length - 1];
      if (top) top.arg++;
    } else if (t.type === 'operand-number') {
      let value = Number(t.text);
      const prev = toks[i - 1];
      const before = toks[i - 2];
      if (
        prev &&
        prev.type === 'operator' &&
        prev.text === '-' &&
        (!before ||
          before.type === 'operator' ||
          before.type === 'separator' ||
          (before.type === 'paren' && before.text === '('))
      ) {
        value = -value;
      }
      if (!Number.isFinite(value) || IGNORED_VALUES.has(value)) continue;
      const top = stack[stack.length - 1];
      if (top && IGNORED_ARGS[top.fn]?.includes(top.arg)) continue;
      if (!found.includes(value)) found.push(value);
    }
  }
  return found;
}

/** Uppercased, deduplicated function names in first-seen order. */
export function recordFunctions(formula: string, tokens?: Token[]): string[] {
  const out: string[] = [];
  for (const t of tokens ?? tokenize(formula)) {
    if (t.type !== 'function') continue;
    const name = normFn(t.text);
    if (!out.includes(name)) out.push(name);
  }
  return out;
}
