import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { tokenize } from '../../src/core/formula/tokenizer';

const join = (f: string): string => tokenize(f).map((t) => t.text).join('');
const nonWs = (f: string) => tokenize(f).filter((t) => t.type !== 'whitespace');

describe('tokenizer examples', () => {
  it('keeps a string with "" and embedded comma/ampersand as one text operand', () => {
    const f = '"a ""x"", b & c"&A1';
    const toks = nonWs(f);
    expect(toks.map((t) => t.type)).toEqual(['operand-text', 'operator', 'operand-ref']);
    expect(toks[0].text).toBe('"a ""x"", b & c"');
    expect(toks[0].value).toBe('a "x", b & c');
    expect(join(f)).toBe(f);
  });

  it('keeps a quoted sheet name with \'\' inside the reference', () => {
    const f = "SUM('Bob''s & Co'!A1:B2,C3)";
    const toks = nonWs(f);
    expect(toks[0]).toMatchObject({ type: 'function', text: 'SUM' });
    expect(toks[2]).toMatchObject({ type: 'operand-ref', text: "'Bob''s & Co'!A1:B2" });
    expect(toks[3].type).toBe('separator');
    expect(join(f)).toBe(f);
  });

  it('emits an error literal as an error operand', () => {
    const toks = nonWs('IFERROR(#REF!,#N/A)');
    expect(toks.filter((t) => t.type === 'operand-error').map((t) => t.text)).toEqual(['#REF!', '#N/A']);
  });

  it('keeps bracketed external and table references inside one operand', () => {
    const ext = nonWs('[1]Sheet1!A1+1');
    expect(ext[0]).toMatchObject({ type: 'operand-ref', text: '[1]Sheet1!A1' });
    const tbl = nonWs('SUM(Sales[Amount])');
    expect(tbl[2]).toMatchObject({ type: 'operand-ref', text: 'Sales[Amount]' });
    expect(tbl.filter((t) => t.type === 'separator')).toHaveLength(0);
  });
});

// Feature: cellar-core, Property 2: Tokenizer round-trip and string-literal integrity
// **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6**
describe('Property 2: tokenizer round-trip and string-literal integrity', () => {
  const strChars = fc.constantFrom('a', 'Z', '1', ' ', ',', '&', '"', '(', ')', '+', '!', ';');
  const nameChars = fc.constantFrom('a', 'B', '1', ' ', '&', "'", ',', '-');

  const stringLit = fc
    .array(strChars, { maxLength: 8 })
    .map((cs) => `"${cs.join('').replace(/"/g, '""')}"`);
  const quotedRef = fc
    .tuple(fc.array(nameChars, { minLength: 1, maxLength: 8 }), fc.constantFrom('A1', '$B$2', 'C1:D9'))
    .map(([cs, addr]) => `'${cs.join('').replace(/'/g, "''")}'!${addr}`);
  const other = fc.constantFrom(
    'A1', '$A$1', 'B2:C9', '42', '3.5', 'TRUE', 'SUM(', ')', '#REF!', '#N/A', '[1]Sheet1!A1', 'Sales[Amount]',
    '+', '*', '<=',
  );
  const piece = fc.oneof(
    stringLit.map((text) => ({ kind: 'str' as const, text })),
    quotedRef.map((text) => ({ kind: 'qref' as const, text })),
    other.map((text) => ({ kind: 'other' as const, text })),
  );
  const sep = fc.constantFrom(',', '&', ' + ', ' ');

  it('round-trips and never splits string literals or quoted sheet names', () => {
    fc.assert(
      fc.property(fc.array(piece, { minLength: 1, maxLength: 6 }), sep, (pieces, s) => {
        const formula = pieces.map((p) => p.text).join(s);
        const toks = tokenize(formula);
        expect(toks.map((t) => t.text).join('')).toBe(formula);
        for (const p of pieces) {
          if (p.kind === 'str') {
            expect(toks.some((t) => t.type === 'operand-text' && t.text === p.text)).toBe(true);
          } else if (p.kind === 'qref') {
            expect(toks.some((t) => t.type === 'operand-ref' && t.text === p.text)).toBe(true);
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
