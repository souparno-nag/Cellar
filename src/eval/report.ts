/** Pure renderers for the injection results. No timestamps, no timing, no paths. */

export interface OperatorResult {
  operator: string;
  expected_smell: string;
  mutants: number;
  detected: number;
  recall: number | null;
  new_findings: number;
  on_site: number;
  precision: number | null;
}

export interface InjectionResult {
  seed: number;
  /** File names, sorted. */
  bases: string[];
  /** Six, in table order. */
  operators: OperatorResult[];
  failures: Array<{ operator: string; base: string; site: string; error: string }>;
}

export function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

const LABELS: Record<string, string> = {
  'range-stops-short': 'Range stops short',
  'hardcoded-in-formula-run': 'Hard-coded value in a formula run',
  'inconsistent-formula': 'Inconsistent formula',
  'repeated-constant': 'Repeated constant',
  'reads-blank-or-text': 'Reads blank or text',
  'circular-reference': 'Circular reference',
};

/** Rebuilds every object with keys in a fixed order, so the output never depends on how the result was built. */
export function renderInjectionJson(result: InjectionResult): string {
  const obj = {
    seed: result.seed,
    bases: result.bases,
    operators: result.operators.map((o) => ({
      operator: o.operator,
      expected_smell: o.expected_smell,
      mutants: o.mutants,
      detected: o.detected,
      recall: o.recall === null ? null : round4(o.recall),
      new_findings: o.new_findings,
      on_site: o.on_site,
      precision: o.precision === null ? null : round4(o.precision),
    })),
    failures: result.failures.map((f) => ({
      operator: f.operator,
      base: f.base,
      site: f.site,
      error: f.error.slice(0, 200),
    })),
  };
  return JSON.stringify(obj, null, 2) + '\n';
}

function pct(x: number | null): string {
  return x === null ? 'N/A' : `${(Math.round(x * 1000) / 10).toFixed(1)}%`;
}

export function renderInjectionMarkdown(result: InjectionResult): string {
  const lines = [
    '| Error type | Mutants | Detected | Recall | Precision of new findings |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const o of result.operators) {
    const label = LABELS[o.expected_smell] ?? o.expected_smell;
    lines.push(`| ${label} | ${o.mutants} | ${o.detected} | ${pct(o.recall)} | ${pct(o.precision)} |`);
  }
  return lines.join('\n') + '\n';
}
