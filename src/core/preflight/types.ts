// Preflight types. No Node built-ins and no @relate/* imports allowed here.

export type Edit =
  | { cell: string; formula: string }
  | { cell: string; value: string | number | boolean };

export type WarningCode =
  | 'unknown-cell'
  | 'invalid-formula'
  | 'unresolved-reference'
  | 'broken-reference'
  | 'formula-to-value'
  | 'creates-cycle'
  | 'breaks-run'
  | 'plug-will-not-update'
  | 'range-changes'
  | 'reads-blank-or-text'
  | 'untraceable-formula'
  | 'fixes-run';

export type WarningSeverity = 'high' | 'medium' | 'info';

export interface Warning {
  code: WarningCode;
  severity: WarningSeverity;
  cell: string;
  message: string;
  /** breaks-run and fixes-run: bounding range of the Run. */
  run?: string;
  /** creates-cycle may list the loop. */
  cells?: string[];
  /** range-changes. */
  stops_counted?: string[];
  starts_counted?: string[];
}

export interface Suggestion {
  code: 'apply-to-run';
  cells: string[];
}

export type Verdict = 'ok' | 'review' | 'block';

export interface PreflightReport {
  verdict: Verdict;
  changes: { cells: number; outputs: string[]; max_steps: number };
  warnings: Warning[];
  suggestions: Suggestion[];
  truncated: boolean;
}

/** Statement text of the files in queries/preflight/, loaded by the Node side. */
export interface PreflightQueries {
  sheets: string;
  names: string;
  cells: string;
  neighbours: string;
  plugs: string;
  readers: string;
  covered: string;
}
