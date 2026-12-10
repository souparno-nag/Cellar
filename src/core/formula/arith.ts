// Arith_Flag: does a formula contain infix arithmetic (+ - * / ^)?
// No Node built-ins.

import type { Token } from './tokenizer.js';

const ARITH = new Set(['+', '-', '*', '/', '^']);

/**
 * True when some `+ - * / ^` operator is infix: the previous non-whitespace token
 * is an operand, a closing parenthesis or brace, or a postfix `%`. A leading or
 * post-operator `+`/`-` is unary and does not count. String literals are single
 * operand tokens, so operators inside them are never seen.
 */
export function hasInfixArithmetic(tokens: readonly Token[]): boolean {
  let prev: Token | null = null;
  for (const t of tokens) {
    if (t.type === 'whitespace') continue;
    if (t.type === 'operator' && ARITH.has(t.text) && prev !== null) {
      if (
        prev.type.startsWith('operand-') ||
        (prev.type === 'paren' && (prev.text === ')' || prev.text === '}')) ||
        (prev.type === 'operator' && prev.text === '%')
      ) {
        return true;
      }
    }
    prev = t;
  }
  return false;
}
