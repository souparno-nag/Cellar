// WASM spike (Requirement 3). Runs inside a module worker: create one node, read it back.
import init, { RelateDb } from '@relate/relate-wasm';

self.onmessage = async (ev: MessageEvent<{ wasmUrl: string }>) => {
  try {
    await init({ module_or_path: ev.data.wasmUrl });
    const db = new RelateDb(); // in-memory; WASM cannot open .rl files
    const created = JSON.parse(db.execute("CREATE (:Cell {id: $id})", JSON.stringify({ id: 'A1' })));
    if (created.error) throw new Error(created.error);
    const read = JSON.parse(db.execute('MATCH (c:Cell) RETURN c.id AS id', null));
    if (read.error) throw new Error(read.error);
    (self as unknown as Worker).postMessage({ ok: true, rows: read.rows });
  } catch (e) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(e) });
  }
};
