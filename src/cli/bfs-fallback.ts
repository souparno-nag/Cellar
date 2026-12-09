// Breadth-first fallback for trace and impact (Req 14.5, 15.5). Chosen once from the Timing_Check:
// ANY SHORTEST was too slow on deep chains. One hop per query with UNWIND $frontier; the visited set
// and step counts live in TypeScript. Steps count Cell nodes only, so a hop through a Range
// (READS to the Range, COVERS to a Cell) is one step. trace.cypher and impact.cypher stay in
// queries/ as the golden-proven reference. Every value is a parameter.
import type { QueryRow, Runner } from '../core/runner.js';

const TRACE_HOPS = [
  'UNWIND $frontier AS id MATCH (c:Cell {id: id})-[:READS]->(x:Cell) RETURN DISTINCT x.id AS id',
  'UNWIND $frontier AS id MATCH (c:Cell {id: id})-[:READS]->(:Range)-[:COVERS]->(x:Cell) RETURN DISTINCT x.id AS id',
];

const IMPACT_HOPS = [
  'UNWIND $frontier AS id MATCH (c:Cell {id: id})<-[:READS]-(x:Cell) RETURN DISTINCT x.id AS id',
  'UNWIND $frontier AS id MATCH (c:Cell {id: id})<-[:COVERS]-(:Range)<-[:READS]-(x:Cell) RETURN DISTINCT x.id AS id',
];

const TRACE_DETAIL =
  'UNWIND $ids AS id MATCH (x:Cell {id: id}) ' +
  "OPTIONAL MATCH (x)-[:LABELLED_BY {axis: 'row'}]->(rl:Cell) " +
  "OPTIONAL MATCH (x)-[:LABELLED_BY {axis: 'col'}]->(cl:Cell) " +
  'RETURN x.id AS cell, x.kind AS kind, x.formula AS formula, x.value AS value, rl.text AS row_label, cl.text AS col_label';

const IMPACT_DETAIL =
  'UNWIND $ids AS id MATCH (d:Cell {id: id}) ' +
  'RETURN d.id AS cell, d.formula AS formula, NOT EXISTS { (d)<-[:READS|COVERS]-() } AS is_output';

/** Multi-source BFS. Start cells are not pre-visited, so a start reached again gets a step count. */
async function bfs(runner: Runner, starts: string[], hops: string[]): Promise<Map<string, number>> {
  const steps = new Map<string, number>();
  let frontier = [...new Set(starts)];
  for (let level = 1; frontier.length > 0; level++) {
    const next: string[] = [];
    for (const hop of hops) {
      const rows = await runner.run(hop, { frontier });
      for (const r of rows) {
        const id = String(r.id);
        if (!steps.has(id)) {
          steps.set(id, level);
          next.push(id);
        }
      }
    }
    frontier = [...new Set(next)];
  }
  return steps;
}

function byStepsThenCell(a: QueryRow, b: QueryRow): number {
  const d = Number(a.steps) - Number(b.steps);
  if (d !== 0) return d;
  return String(a.cell) < String(b.cell) ? -1 : String(a.cell) > String(b.cell) ? 1 : 0;
}

/** Same columns and order as trace.cypher: cell, kind, formula, value, steps, row_label, col_label. */
export async function traceBfs(runner: Runner, id: string): Promise<QueryRow[]> {
  const steps = await bfs(runner, [id], TRACE_HOPS);
  if (steps.size === 0) return [];
  const detail = await runner.run(TRACE_DETAIL, { ids: [...steps.keys()] });
  const seen = new Set<string>();
  const out: QueryRow[] = [];
  for (const r of detail) {
    const cell = String(r.cell);
    if (seen.has(cell)) continue;
    seen.add(cell);
    out.push({ ...r, steps: steps.get(cell)! });
  }
  return out.sort(byStepsThenCell);
}

/** Same columns and order as impact.cypher: cell, formula, steps, is_output. */
export async function impactBfs(runner: Runner, ids: string[]): Promise<QueryRow[]> {
  const steps = await bfs(runner, ids, IMPACT_HOPS);
  if (steps.size === 0) return [];
  const detail = await runner.run(IMPACT_DETAIL, { ids: [...steps.keys()] });
  const out = detail.map((r) => ({ ...r, steps: steps.get(String(r.cell))! }));
  return out.sort(byStepsThenCell);
}
