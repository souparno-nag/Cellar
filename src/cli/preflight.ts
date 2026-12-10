import { existsSync, readFileSync } from 'node:fs';
import { preflightEdits, type Edit, type PreflightReport } from '../core/preflight/index.js';
import { NodeRunner } from './node-runner.js';
import { loadPreflightQueries } from './query-files.js';

/** Failure of the preflight command; the CLI prints the message and exits non-zero. */
export class PreflightError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PreflightError';
  }
}

export interface PreflightOptions {
  cell?: string;
  formula?: string;
  value?: string;
  edits?: string;
}

function checkEdit(raw: unknown, where: string): Edit {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new PreflightError(`${where} must be an object`);
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.cell !== 'string' || o.cell === '') {
    throw new PreflightError(`${where} needs a "cell" string`);
  }
  const hasF = o.formula !== undefined;
  const hasV = o.value !== undefined;
  if (hasF === hasV) {
    throw new PreflightError(`${where} (${o.cell}) needs exactly one of "formula" or "value"`);
  }
  if (hasF) {
    if (typeof o.formula !== 'string') throw new PreflightError(`${where} (${o.cell}) "formula" must be a string`);
    return { cell: o.cell, formula: o.formula };
  }
  const v = o.value;
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
    throw new PreflightError(`${where} (${o.cell}) "value" must be a string, number or boolean`);
  }
  return { cell: o.cell, value: v };
}

/** Builds the edit list from the command options, or throws PreflightError. */
export function parseEditArgs(opts: PreflightOptions): Edit[] {
  let edits: Edit[];
  if (opts.edits !== undefined) {
    if (opts.cell !== undefined || opts.formula !== undefined || opts.value !== undefined) {
      throw new PreflightError('--edits cannot be combined with --cell, --formula or --value');
    }
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(opts.edits, 'utf8'));
    } catch (e) {
      throw new PreflightError(`cannot read edits file ${opts.edits}: ${e instanceof Error ? e.message : String(e)}`);
    }
    const list = (json as { edits?: unknown } | null)?.edits;
    if (!Array.isArray(list) || list.length === 0) {
      throw new PreflightError('edits file must hold a non-empty "edits" list');
    }
    edits = list.map((raw, i) => checkEdit(raw, `edit ${i + 1}`));
  } else {
    if (opts.cell === undefined) throw new PreflightError('give --cell with --formula or --value, or give --edits');
    if ((opts.formula !== undefined) === (opts.value !== undefined)) {
      throw new PreflightError('--cell needs exactly one of --formula or --value');
    }
    if (opts.formula !== undefined) {
      edits = [{ cell: opts.cell, formula: opts.formula }];
    } else {
      const text = (opts.value as string).trim();
      const n = Number(text);
      if (text === '' || !Number.isFinite(n)) throw new PreflightError(`--value must be a number, got "${opts.value}"`);
      edits = [{ cell: opts.cell, value: n }];
    }
  }
  const seen = new Set<string>();
  for (const e of edits) {
    if (seen.has(e.cell)) throw new PreflightError(`two edits for the same cell: ${e.cell}`);
    seen.add(e.cell);
  }
  return edits;
}

/** Opens the store read-only and checks the edits. */
export async function runPreflightCommand(store: string, opts: PreflightOptions): Promise<PreflightReport> {
  const edits = parseEditArgs(opts);
  if (!existsSync(store)) throw new PreflightError(`store not found: ${store}`);
  const queries = loadPreflightQueries();
  const runner = new NodeRunner(store, { readOnly: true });
  return preflightEdits(runner, queries, edits);
}
