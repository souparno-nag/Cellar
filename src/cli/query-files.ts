import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseQueryFile } from '../core/queryfile.js';
import type { PreflightQueries } from '../core/preflight/types.js';
import { SEVERITY_ORDER, SmellQueryError, type Severity, type SmellQuery } from '../core/smells.js';

const SMELLS_DIR = new URL('../../queries/smells/', import.meta.url);
const PREFLIGHT_DIR = new URL('../../queries/preflight/', import.meta.url);
const PREFLIGHT_NAMES = ['sheets', 'names', 'cells', 'neighbours', 'plugs', 'readers', 'covered'] as const;
const FIELDS = ['name', 'title', 'why', 'severity', 'params'] as const;

/** Reads every `*.cypher` file in `queries/smells/`, sorted by file name. */
export function loadSmellQueries(): SmellQuery[] {
  const dir = fileURLToPath(SMELLS_DIR);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.cypher'))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return files.map((file) => {
    const { header, statement } = parseQueryFile(readFileSync(new URL(file, SMELLS_DIR), 'utf8'));
    for (const f of FIELDS) {
      if (!(f in header)) throw new SmellQueryError(file, `header is missing "${f}"`);
    }
    const base = file.slice(0, -'.cypher'.length);
    if (header.name !== base) {
      throw new SmellQueryError(file, `header name "${header.name}" does not match file name "${base}"`);
    }
    if (!(SEVERITY_ORDER as readonly string[]).includes(header.severity)) {
      throw new SmellQueryError(file, `header severity "${header.severity}" is not one of ${SEVERITY_ORDER.join(', ')}`);
    }
    return {
      name: header.name,
      title: header.title,
      why: header.why,
      severity: header.severity as Severity,
      params: header.params,
      text: statement,
    };
  });
}

/** Reads the seven files in `queries/preflight/` and returns their statement text. */
export function loadPreflightQueries(): PreflightQueries {
  const out: Record<string, string> = {};
  for (const name of PREFLIGHT_NAMES) {
    const file = `${name}.cypher`;
    const { header, statement } = parseQueryFile(readFileSync(new URL(file, PREFLIGHT_DIR), 'utf8'));
    for (const f of FIELDS) {
      if (!(f in header)) throw new SmellQueryError(file, `header is missing "${f}"`);
    }
    if (header.name !== name) {
      throw new SmellQueryError(file, `header name "${header.name}" does not match file name "${name}"`);
    }
    out[name] = statement;
  }
  return out as unknown as PreflightQueries;
}
