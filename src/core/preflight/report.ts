// Stage 10: severities, verdict, ordering, caps and truncation. No Node built-ins allowed here.

import { takeCapped } from '../caps.js';
import type {
  PreflightReport,
  Suggestion,
  Verdict,
  Warning,
  WarningCode,
  WarningSeverity,
} from './types.js';

export const LIST_CAP = 50;

export const SEVERITY_OF: Record<WarningCode, WarningSeverity> = {
  'unknown-cell': 'high',
  'invalid-formula': 'high',
  'unresolved-reference': 'high',
  'broken-reference': 'high',
  'creates-cycle': 'high',
  'formula-to-value': 'high',
  'plug-will-not-update': 'high',
  'breaks-run': 'high',
  'range-changes': 'medium',
  'reads-blank-or-text': 'medium',
  'untraceable-formula': 'medium',
  'fixes-run': 'info',
};

export const BLOCKING_CODES: ReadonlySet<WarningCode> = new Set<WarningCode>([
  'unknown-cell',
  'invalid-formula',
  'unresolved-reference',
  'broken-reference',
  'creates-cycle',
]);

/** Sort order of warning codes in the report. */
const CODE_RANK: WarningCode[] = [
  'unknown-cell',
  'invalid-formula',
  'unresolved-reference',
  'broken-reference',
  'formula-to-value',
  'creates-cycle',
  'breaks-run',
  'plug-will-not-update',
  'range-changes',
  'reads-blank-or-text',
  'untraceable-formula',
  'fixes-run',
];

/** Pure function of the warning list. */
export function verdictOf(warnings: readonly Pick<Warning, 'code' | 'severity'>[]): Verdict {
  if (warnings.some((w) => BLOCKING_CODES.has(w.code))) return 'block';
  if (warnings.some((w) => w.severity === 'high')) return 'review';
  return 'ok';
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortWarnings(warnings: readonly Warning[]): Warning[] {
  return [...warnings].sort(
    (a, b) =>
      CODE_RANK.indexOf(a.code) - CODE_RANK.indexOf(b.code) ||
      compare(a.cell, b.cell) ||
      compare(a.message, b.message),
  );
}

export interface ReportInput {
  /** Number of dependents of the valid edited cells. */
  cells: number;
  /** Output ids; callers may pass up to cap + 1 entries so truncation is detectable. */
  outputs: readonly string[];
  max_steps: number;
  warnings: readonly Warning[];
  suggestions: readonly Suggestion[];
}

/** Builds the final report. Callers fetch up to cap + 1 entries per list; this trims and flags. */
export function buildReport(input: ReportInput): PreflightReport {
  let truncated = false;
  const cap = (list: readonly string[] | undefined): string[] | undefined => {
    if (list === undefined) return undefined;
    const r = takeCapped([...list].sort(compare), LIST_CAP);
    if (r.truncated) truncated = true;
    return r.items;
  };

  const warnings = sortWarnings(input.warnings).map((w) => {
    const out: Warning = { ...w, severity: SEVERITY_OF[w.code] };
    if (w.cells !== undefined) out.cells = cap(w.cells);
    if (w.stops_counted !== undefined) out.stops_counted = cap(w.stops_counted);
    if (w.starts_counted !== undefined) out.starts_counted = cap(w.starts_counted);
    return out;
  });

  const suggestions = [...input.suggestions]
    .sort((a, b) => compare(a.code, b.code) || compare(a.cells[0] ?? '', b.cells[0] ?? ''))
    .map((s) => ({ ...s, cells: cap(s.cells) ?? [] }));

  const outputs = cap(input.outputs) ?? [];

  return {
    verdict: verdictOf(warnings),
    changes: { cells: input.cells, outputs, max_steps: input.max_steps },
    warnings,
    suggestions,
    truncated,
  };
}
