import type { Runner } from './runner.js';

/** Severity_Order, most severe first. */
export const SEVERITY_ORDER = ['high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITY_ORDER)[number];
export type EvidenceValue = string | number | boolean | Array<string | number | boolean>;

export interface SmellQuery {
  name: string;
  title: string;
  why: string;
  severity: Severity;
  params: string;
  text: string;
}

export interface Finding {
  smell: string;
  cell: string;
  severity: Severity;
  evidence: Record<string, EvidenceValue>;
}

/** A smell query broke the output contract. This is a defect in the query file. */
export class SmellQueryError extends Error {
  constructor(
    readonly file: string,
    detail: string,
  ) {
    super(`${file}: ${detail}`);
    this.name = 'SmellQueryError';
  }
}

const COLUMNS = ['smell', 'cell', 'severity', 'evidence'];

function rank(s: string): number {
  return SEVERITY_ORDER.indexOf(s as Severity);
}

function isScalar(v: unknown): v is string | number | boolean {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

function toFinding(q: SmellQuery, row: Record<string, unknown>): Finding {
  const file = `${q.name}.cypher`;
  const keys = Object.keys(row);
  if (keys.length !== COLUMNS.length || keys.some((k, i) => k !== COLUMNS[i])) {
    throw new SmellQueryError(file, `columns must be ${COLUMNS.join(', ')} in that order, got ${keys.join(', ')}`);
  }
  if (row.smell !== q.name) {
    throw new SmellQueryError(file, `smell "${String(row.smell)}" does not equal header name "${q.name}"`);
  }
  if (typeof row.cell !== 'string') {
    throw new SmellQueryError(file, 'cell must be a string');
  }
  if (typeof row.severity !== 'string' || rank(row.severity) < 0) {
    throw new SmellQueryError(file, `severity "${String(row.severity)}" is not one of ${SEVERITY_ORDER.join(', ')}`);
  }
  const ev = row.evidence;
  if (typeof ev !== 'object' || ev === null || Array.isArray(ev)) {
    throw new SmellQueryError(file, 'evidence must be a map');
  }
  for (const [k, v] of Object.entries(ev as Record<string, unknown>)) {
    const ok = isScalar(v) || (Array.isArray(v) && v.every(isScalar));
    if (!ok) throw new SmellQueryError(file, `evidence "${k}" must be a string, number, boolean or list of those`);
  }
  return {
    smell: row.smell,
    cell: row.cell,
    severity: row.severity as Severity,
    evidence: ev as Record<string, EvidenceValue>,
  };
}

/** Orders by Severity_Order, then cell (code-unit comparison), then smell. */
export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const r = rank(a.severity) - rank(b.severity);
    if (r !== 0) return r;
    if (a.cell !== b.cell) return a.cell < b.cell ? -1 : 1;
    if (a.smell !== b.smell) return a.smell < b.smell ? -1 : 1;
    return 0;
  });
}

/** Keeps findings at or above `minSeverity`. */
export function filterFindings(findings: Finding[], opts: { minSeverity?: Severity }): Finding[] {
  if (!opts.minSeverity) return findings;
  const limit = rank(opts.minSeverity);
  return findings.filter((f) => rank(f.severity) <= limit);
}

/** Names in `names` that match no query. */
export function unknownSmells(queries: SmellQuery[], names: string[]): string[] {
  const known = new Set(queries.map((q) => q.name));
  return names.filter((n) => !known.has(n));
}

/** Runs the selected smell queries, validates every row, and returns sorted findings. */
export async function runSmells(runner: Runner, queries: SmellQuery[], only?: string[]): Promise<Finding[]> {
  const selected = only ? queries.filter((q) => only.includes(q.name)) : queries;
  const out: Finding[] = [];
  for (const q of selected) {
    const rows = await runner.run(q.text);
    for (const row of rows) out.push(toFinding(q, row as Record<string, unknown>));
  }
  return sortFindings(out);
}
