// Hand-written Excel formula tokenizer. No dependencies, no Node built-ins.
// Concatenating every token's `text` reproduces the input exactly (whitespace
// is emitted as its own token).

export type TokenType =
  | 'operand-ref'
  | 'operand-number'
  | 'operand-text'
  | 'operand-bool'
  | 'operand-error'
  | 'function'
  | 'operator'
  | 'separator'
  | 'paren'
  | 'whitespace';

export interface Token {
  type: TokenType;
  /** Exact source text of the token. */
  text: string;
  start: number;
  end: number;
  /** Decoded string content for 'operand-text' (surrounding quotes removed, "" -> "). */
  value?: string;
}

const ERROR_RE = /^#(?:REF!|N\/A|NAME\?|VALUE!|DIV\/0!|NULL!|NUM!|SPILL!|CALC!|GETTING_DATA)/i;
const NUMBER_RE = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const ROW_RANGE_RE = /^\$?\d+:\$?\d+/;
const FUNC_NAME_RE = /^[A-Za-z_\\][A-Za-z0-9_.\\]*$/;
const OPERAND_CHAR_RE = /[A-Za-z0-9_.$:!?\\]/;
const OPERATORS_2 = new Set(['<>', '<=', '>=']);
const OPERATORS_1 = new Set(['+', '-', '*', '/', '^', '&', '=', '<', '>', '%', '@', ':']);

/** Index just past a double-quoted string starting at `i` ("" is an escaped quote). */
function endOfString(f: string, i: number): number {
  let j = i + 1;
  while (j < f.length) {
    if (f[j] === '"') {
      if (f[j + 1] === '"') j += 2;
      else return j + 1;
    } else j++;
  }
  return j; // unterminated: consume to the end
}

/** Index just past a single-quoted sheet name starting at `i` ('' is an escaped apostrophe). */
function endOfQuotedName(f: string, i: number): number {
  let j = i + 1;
  while (j < f.length) {
    if (f[j] === "'") {
      if (f[j + 1] === "'") j += 2;
      else return j + 1;
    } else j++;
  }
  return j;
}

/** Index just past a bracketed section starting at `i` (nested; `'` escapes the next char). */
function endOfBrackets(f: string, i: number): number {
  let depth = 0;
  let j = i;
  while (j < f.length) {
    const ch = f[j];
    if (ch === "'") {
      j += 2;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return j + 1;
    }
    j++;
  }
  return j;
}

/** Consume a reference-like operand (cell, range, name, sheet-qualified, external, table, spill). */
function endOfOperand(f: string, i: number): number {
  let j = i;
  while (j < f.length) {
    const ch = f[j];
    if (ch === "'") j = endOfQuotedName(f, j);
    else if (ch === '[') j = endOfBrackets(f, j);
    else if (ch === '#') {
      const m = ERROR_RE.exec(f.slice(j));
      j += m ? m[0].length : 1; // error literal inside a reference, or a trailing spill '#'
    } else if (OPERAND_CHAR_RE.test(ch)) j++;
    else break;
  }
  return j;
}

export function tokenize(formula: string): Token[] {
  const f = formula;
  const out: Token[] = [];
  let i = 0;

  const push = (type: TokenType, end: number, value?: string): void => {
    const t: Token = { type, text: f.slice(i, end), start: i, end };
    if (value !== undefined) t.value = value;
    out.push(t);
    i = end;
  };

  while (i < f.length) {
    const ch = f[i];

    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < f.length && /\s/.test(f[j])) j++;
      push('whitespace', j);
    } else if (ch === '"') {
      const end = endOfString(f, i);
      const closed = end - i >= 2 && f[end - 1] === '"';
      const inner = f.slice(i + 1, closed ? end - 1 : end);
      push('operand-text', end, inner.replace(/""/g, '"'));
    } else if (ch === '#') {
      const m = ERROR_RE.exec(f.slice(i));
      push('operand-error', i + (m ? m[0].length : 1));
    } else if (ch === ',' || ch === ';') {
      push('separator', i + 1);
    } else if (ch === '(' || ch === ')' || ch === '{' || ch === '}') {
      push('paren', i + 1);
    } else if (OPERATORS_2.has(f.slice(i, i + 2))) {
      push('operator', i + 2);
    } else if (/\d|\./.test(ch) && !ROW_RANGE_RE.test(f.slice(i))) {
      const m = NUMBER_RE.exec(f.slice(i));
      if (m) push('operand-number', i + m[0].length);
      else push('operator', i + 1); // lone '.'
    } else if (ch === "'" || ch === '[' || ch === '$' || ch === '\\' || ch === '_' || /[A-Za-z0-9]/.test(ch)) {
      const end = endOfOperand(f, i);
      const text = f.slice(i, end);
      if (f[end] === '(' && FUNC_NAME_RE.test(text)) push('function', end);
      else if (/^(?:TRUE|FALSE)$/i.test(text)) push('operand-bool', end);
      else push('operand-ref', end);
    } else if (OPERATORS_1.has(ch)) {
      push('operator', i + 1);
    } else {
      push('operator', i + 1); // unknown character: emit it so scanning always advances
    }
  }
  return out;
}
