# Spike notes

## Node spike (Requirement 2)

- Script: `scripts/spike-node.ts`. Run with `node --experimental-strip-types --no-warnings scripts/spike-node.ts` (Node v22.16.0).
- Relate version: `@relate/relate` 1.6.0, Relate CLI 1.6.0.
- Outcome: success. No errors.
  - Writer process created three Cell nodes (A1, B1, C1) and two READS edges (C1->B1, B1->A1) in `spike.rl`.
  - `MATCH p = ANY SHORTEST (c:Cell {id: $id})-[:READS]->+(x:Cell) RETURN x.id` from `C1` returned `['B1', 'A1']`.
  - After the writer exited, a second process opened `spike.rl` with `{ readOnly: true }` and returned both READS edges (`B1->A1`, `C1->B1`).
- If the writer fails, the script reports the failure and does not start the reader.
- The Node client has no close method; the writer lease is released when the writer process exits.
