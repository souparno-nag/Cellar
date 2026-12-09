// Node spike (M0): proves create, ANY SHORTEST reachability, and a read-only
// reopen from a second process against @relate/relate.
// Run: node --experimental-strip-types scripts/spike-node.ts
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const STORE = 'spike.rl';
const mode = process.argv[2];

function describeError(e: unknown): string {
  const x = e as { message?: string; code?: string; gqlStatus?: string; kind?: string; retryable?: boolean };
  return JSON.stringify({ message: x?.message, code: x?.code, gqlStatus: x?.gqlStatus, kind: x?.kind, retryable: x?.retryable });
}

if (mode === 'write') {
  const { Database } = require('@relate/relate');
  const db = Database.open(STORE);
  const conn = db.connect();
  conn.query('CREATE CONSTRAINT cell_id IF NOT EXISTS FOR (c:Cell) REQUIRE c.id IS UNIQUE');
  conn.query('UNWIND $ids AS id CREATE (:Cell {id: id})', { ids: ['A1', 'B1', 'C1'] });
  conn.query(
    'UNWIND $rows AS r MATCH (a:Cell {id: r.from}), (b:Cell {id: r.to}) CREATE (a)-[:READS]->(b)',
    { rows: [{ from: 'C1', to: 'B1' }, { from: 'B1', to: 'A1' }] },
  );
  const res = conn.query(
    'MATCH p = ANY SHORTEST (c:Cell {id: $id})-[:READS]->+(x:Cell) RETURN x.id AS id',
    { id: 'C1' },
  );
  console.log('writer: reached ids', res.rows.map((r: { id: string }) => r.id));
  // No close method on the Node client; process exit releases the store.
} else if (mode === 'read') {
  const { Database } = require('@relate/relate');
  const db = Database.open(STORE, { readOnly: true });
  const conn = db.connect();
  const res = conn.query('MATCH (a:Cell)-[:READS]->(b:Cell) RETURN a.id AS a, b.id AS b ORDER BY a');
  console.log('reader: READS edges', res.rows);
} else {
  rmSync(STORE, { recursive: true, force: true });
  const self = process.argv[1];
  const flags = ['--experimental-strip-types', '--no-warnings'];
  const w = spawnSync(process.execPath, [...flags, self, 'write'], { stdio: 'inherit' });
  if (w.status !== 0) {
    console.error(`spike FAILED: writer process exited with ${w.status}; not reopening the store`);
    process.exit(1);
  }
  const r = spawnSync(process.execPath, [...flags, self, 'read'], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`spike FAILED: reader process exited with ${r.status}`);
    process.exit(1);
  }
  console.log('spike OK');
}

export { describeError };
