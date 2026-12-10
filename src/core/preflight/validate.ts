// Preflight stages 0 to 2: context load, unknown-cell, formula validation and untraceable constructs.
// No Node built-ins and no @relate/* imports allowed here.
import { createResolver, type Resolver } from '../formula/resolver.js';
import { tokenize } from '../formula/tokenizer.js';
import type { Runner } from '../runner.js';
import type { Bounds, DefinedName } from '../types.js';
import { inBounds, parseCellId, parseUsedRange, type CellAddress } from './address.js';
import { readCells, readNames, readSheets, type CellRow } from './store.js';
import type { Edit, PreflightQueries, Warning, WarningCode } from './types.js';
import { SEVERITY_OF } from './report.js';

export interface SheetInfo {
  name: string;
  usedRange: Bounds | null;
}

/** Everything the stages share, read from the Store once. */
export interface PreflightContext {
  sheets: SheetInfo[];
  names: DefinedName[];
  /** Lower-cased sheet name to sheet. */
  sheetByLower: Map<string, SheetInfo>;
  resolver: Resolver;
  /** State of each edited id that has a Cell node. */
  cells: Map<string, CellRow>;
}

export interface EditCheck {
  edit: Edit;
  /** Parsed address; null when the id is not of the form `Sheet!A1`. */
  address: CellAddress | null;
  warnings: Warning[];
  valid: boolean;
}

/** Stage 0: reads sheets, names and the edited cells, and builds one Resolver. */
export async function loadContext(
  runner: Runner,
  queries: PreflightQueries,
  edits: readonly Edit[],
): Promise<PreflightContext> {
  const sheetRows = await readSheets(runner, queries);
  const nameRows = await readNames(runner, queries);
  const sheets: SheetInfo[] = sheetRows.map((s) => ({ name: s.name, usedRange: parseUsedRange(s.used_range) }));
  const names: DefinedName[] = nameRows.map((n) => ({ name: n.name, scope: n.scope, refersTo: n.refers_to }));
  const sheetByLower = new Map<string, SheetInfo>();
  for (const s of sheets) sheetByLower.set(s.name.toLowerCase(), s);
  const cellRows = await readCells(runner, queries, [...new Set(edits.map((e) => e.cell))]);
  const cells = new Map<string, CellRow>();
  for (const c of cellRows) cells.set(c.cell, c);
  return { sheets, names, sheetByLower, resolver: createResolver({ sheets, names }), cells };
}

const ADDRESS_LIKE = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const NAME_RE = /^[A-Za-z_\\][A-Za-z0-9_.\\?]*$/;

const CONSTRUCT_TEXT: Record<string, string> = {
  dynamic: 'a dynamic reference (INDIRECT or OFFSET)',
  '3d-ref': 'a 3D reference',
  external: 'an external workbook reference',
  'table-ref': 'a structured table reference',
  spill: 'a spill reference',
  'name-expr': 'a defined name that is a formula, not a cell or range',
};

/** Splits an operand-ref into its sheet prefix (null when none) and the rest. */
function splitPrefix(text: string): { sheet: string | null; rest: string } {
  if (text.startsWith("'")) {
    let j = 1;
    while (j < text.length) {
      if (text[j] === "'") {
        if (text[j + 1] === "'") j += 2;
        else break;
      } else j++;
    }
    if (text[j + 1] === '!') return { sheet: text.slice(1, j).replace(/''/g, "'"), rest: text.slice(j + 2) };
    return { sheet: null, rest: text };
  }
  const bang = text.indexOf('!');
  if (bang < 0) return { sheet: null, rest: text };
  return { sheet: text.slice(0, bang), rest: text.slice(bang + 1) };
}

function nameIsDefined(ctx: PreflightContext, name: string, sheet: string): boolean {
  const lower = name.toLowerCase();
  const sheetLower = sheet.toLowerCase();
  return ctx.names.some(
    (n) =>
      n.name.toLowerCase() === lower && (n.scope === null || n.scope.toLowerCase() === sheetLower),
  );
}

function validateFormula(ctx: PreflightContext, cell: string, sheet: string, text: string): Warning[] {
  const out: Warning[] = [];
  const seen = new Set<string>();
  const add = (code: WarningCode, message: string): void => {
    const key = `${code}\u0000${message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ code, severity: SEVERITY_OF[code], cell, message });
  };

  const formula = text.startsWith('=') ? text.slice(1) : text;
  if (formula.trim() === '') {
    add('invalid-formula', 'the formula is empty');
    return out;
  }

  const tokens = tokenize(formula);
  let depth = 0;
  let below = false;
  for (const t of tokens) {
    if (t.type !== 'paren') continue;
    if (t.text === '(') depth++;
    else if (t.text === ')') {
      depth--;
      if (depth < 0) below = true;
    }
  }
  if (below || depth !== 0) add('invalid-formula', 'the formula has unbalanced parentheses');

  for (const t of tokens) {
    if (t.type === 'operand-error' && /^#REF!/i.test(t.text)) {
      add('broken-reference', 'the formula contains #REF! in place of a reference');
    } else if (t.type === 'operand-ref') {
      if (/#REF!/i.test(t.text)) {
        add('broken-reference', `the reference ${t.text} contains #REF!`);
        continue;
      }
      const res = ctx.resolver.resolveOperand(t.text, sheet);
      if (res.reads.length > 0 || !res.untraceable.some((u) => u.reason === 'broken-ref')) continue;
      const { sheet: prefix, rest } = splitPrefix(t.text);
      if (prefix !== null && !prefix.includes(':') && !ctx.sheetByLower.has(prefix.toLowerCase())) {
        add('unresolved-reference', `the sheet ${prefix} does not exist`);
      } else if (NAME_RE.test(rest) && !ADDRESS_LIKE.test(rest)) {
        const scope = prefix !== null ? (ctx.sheetByLower.get(prefix.toLowerCase())?.name ?? sheet) : sheet;
        if (!nameIsDefined(ctx, rest, scope)) {
          add('unresolved-reference', `the defined name ${rest} does not exist`);
        } else {
          add('invalid-formula', `the reference ${t.text} cannot be resolved`);
        }
      } else {
        add('invalid-formula', `the reference ${t.text} is not a valid reference`);
      }
    }
  }
  return out;
}

/** Stages 1 and 2 for one edit. An edit is valid when it has no Warning from these stages. */
export function validateEdit(ctx: PreflightContext, edit: Edit): EditCheck {
  const address = parseCellId(edit.cell);
  const warnings: Warning[] = [];
  const unknown = (message: string): void => {
    warnings.push({ code: 'unknown-cell', severity: SEVERITY_OF['unknown-cell'], cell: edit.cell, message });
  };

  if (address === null) {
    unknown(`${edit.cell} is not a cell id of the form Sheet!A1`);
  } else {
    const sheet = ctx.sheetByLower.get(address.sheet.toLowerCase());
    if (!sheet) {
      unknown(`the sheet ${address.sheet} does not exist`);
    } else if (!ctx.cells.has(edit.cell) && !inBounds(address.row, address.col, sheet.usedRange)) {
      unknown(`${edit.cell} is outside the used range of ${sheet.name} and has no cell`);
    }
  }

  if ('formula' in edit && address !== null) {
    const sheetName = ctx.sheetByLower.get(address.sheet.toLowerCase())?.name ?? address.sheet;
    warnings.push(...validateFormula(ctx, edit.cell, sheetName, edit.formula));
    if (warnings.length === 0) {
      const text = edit.formula.startsWith('=') ? edit.formula.slice(1) : edit.formula;
      const reasons = ctx.resolver
        .resolveFormula(text, sheetName)
        .untraceable.map((u) => u.reason)
        .filter((r) => r !== 'broken-ref');
      if (reasons.length > 0) {
        const named = reasons.map((r) => CONSTRUCT_TEXT[r] ?? r).join(', ');
        warnings.push({
          code: 'untraceable-formula',
          severity: SEVERITY_OF['untraceable-formula'],
          cell: edit.cell,
          message: `the formula uses ${named}; its targets are not included in the checks`,
        });
      }
    }
  }

  // untraceable-formula is a note about a valid edit, not a validity error.
  const valid = warnings.every((w) => w.code === 'untraceable-formula');
  return { edit, address, warnings, valid };
}
