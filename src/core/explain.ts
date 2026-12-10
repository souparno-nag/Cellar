// Shared results for the MCP tools: explain a cell and report a blast radius. No Node built-ins allowed here.
// Both use the breadth-first traversal, never impact.cypher. Every value is a parameter.
import { takeCapped } from './caps.js';
import type { QueryRow, QueryScalar, Runner } from './runner.js';
import { impactBfs, traceBfs } from './traversal.js';

const PRECEDENT_CAP = 100;
const DEPENDENT_CAP = 50;
const DERIVATION_PRECEDENTS = 5;

export class CellNotFoundError extends Error {
  readonly id: string;
  constructor(id: string) {
    super(`cell not found: ${id}`);
    this.name = 'CellNotFoundError';
    this.id = id;
  }
}

export interface PrecedentRow {
  cell: string;
  kind: QueryScalar;
  formula: QueryScalar;
  value: QueryScalar;
  steps: number;
  row_label: QueryScalar;
  col_label: QueryScalar;
}

export interface DependentRow {
  cell: string;
  formula: QueryScalar;
  steps: number;
  is_output: boolean;
}

export interface ExplainResult {
  cell: string;
  formula: string | null;
  value: QueryScalar;
  derivation: string;
  precedents: PrecedentRow[];
  truncated: boolean;
}

export interface BlastResult {
  cells: string[];
  dependents: number;
  outputs: string[];
  top: DependentRow[];
  truncated: boolean;
}

const scalar = (v: QueryRow[string] | undefined): QueryScalar =>
  v === undefined || Array.isArray(v) ? null : v;

async function requireCells(runner: Runner, ids: readonly string[]): Promise<QueryRow[]> {
  const found: QueryRow[] = [];
  for (const id of ids) {
    const rows = await runner.run(
      'MATCH (c:Cell {id: $id}) RETURN c.id AS id, c.formula AS formula, c.value AS value',
      { id },
    );
    if (rows.length === 0) throw new CellNotFoundError(id);
    found.push(rows[0]);
  }
  return found;
}

function labelled(p: PrecedentRow): string {
  const labels = [p.row_label, p.col_label].filter((l): l is string => typeof l === 'string' && l !== '');
  return labels.length > 0 ? `${p.cell} [${labels.join('; ')}]` : p.cell;
}

function show(v: QueryScalar): string {
  return typeof v === 'string' ? JSON.stringify(v) : String(v);
}

function derive(cell: string, formula: string | null, value: QueryScalar, direct: PrecedentRow[]): string {
  if (formula === null) return `${cell} is a typed value ${show(value)}`;
  const shown = direct.slice(0, DERIVATION_PRECEDENTS).map(labelled);
  const more = direct.length - shown.length;
  const reads = shown.length > 0 ? `reads ${shown.join(', ')}` : 'reads no cells';
  return `${cell} = ${formula} (cached ${show(value)}); ${reads}${more > 0 ? `, and ${more} more` : ''}`;
}

export async function explainCell(runner: Runner, cell: string, maxSteps: number): Promise<ExplainResult> {
  const [row] = await requireCells(runner, [cell]);
  const formula = typeof row.formula === 'string' ? row.formula : null;
  const value = scalar(row.value);
  const all = (await traceBfs(runner, cell)).filter((r) => Number(r.steps) <= maxSteps) as unknown as PrecedentRow[];
  const direct = all.filter((r) => Number(r.steps) === 1);
  const capped = takeCapped(all, PRECEDENT_CAP);
  return {
    cell,
    formula,
    value,
    derivation: derive(cell, formula, value, direct),
    precedents: capped.items,
    truncated: capped.truncated,
  };
}

export async function blastRadius(runner: Runner, cells: string[]): Promise<BlastResult> {
  await requireCells(runner, cells);
  const rows = (await impactBfs(runner, cells)) as unknown as DependentRow[];
  const capped = takeCapped(rows, DEPENDENT_CAP);
  return {
    cells,
    dependents: rows.length,
    outputs: rows.filter((r) => r.is_output).map((r) => r.cell),
    top: capped.items,
    truncated: capped.truncated,
  };
}
