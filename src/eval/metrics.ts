import type { Finding } from '../core/smells.js';

/** The parts of an Operator that the metrics read. Operator in operators.ts satisfies this. */
export interface MetricOperator {
  name: string;
  expectedSmell: string;
}
/** The parts of an Injection that the metrics read. */
export interface MetricInjection {
  injectedCell: string;
  expectedCells: string[];
}

const key = (f: Finding): string => `${f.smell}\u0000${f.cell}`;

/** Findings in the mutant that are not in the base, compared on (smell, cell). */
export function newFindings(base: Finding[], mutant: Finding[]): Finding[] {
  const seen = new Set(base.map(key));
  return mutant.filter((f) => !seen.has(key(f)));
}

/** Does a Finding sit on the injected site? Only `add-cycle` matches through `evidence.cells`. */
export function onSite(op: MetricOperator, inj: MetricInjection, f: Finding): boolean {
  if (op.name === 'add-cycle') {
    const cells = f.evidence['cells'];
    return Array.isArray(cells) && cells.some((c) => String(c) === inj.injectedCell);
  }
  return f.cell === inj.injectedCell || inj.expectedCells.includes(f.cell);
}

/** A Mutant is Detected when a New_Finding of the expected smell sits on the site. */
export function isDetected(op: MetricOperator, inj: MetricInjection, news: Finding[]): boolean {
  return news.some((f) => f.smell === op.expectedSmell && onSite(op, inj, f));
}
