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

## WASM spike (Requirement 3)
- Files: `web/spike.ts` (module worker), `web/index.html` (page), `web/tsconfig.json` (DOM/worker libs, kept out of the main `tsc` build).
- Package: `@relate/relate-wasm` (installed from npm, latest at install time).
- Build: `npx esbuild web/spike.ts --bundle --format=esm --outfile=web/dist/spike.js`, then `cp node_modules/@relate/relate-wasm/relate_bg.wasm web/dist/`. Serve `web/` over HTTP and open `index.html`. The wasm URL is passed to `init({ module_or_path })` explicitly because the bundle moves the module.
- Browser: Google Chrome 159.0.8154.58, headless (`--headless=new`), driven over the DevTools protocol.
- Outcome: success. The worker created `(:Cell {id: 'A1'})` in an in-memory `RelateDb` and read it back; the page received `{"ok":true,"rows":[{"id":"A1"}]}`. No errors.
- Note: passing the wasm URL as a bare string to `init()` logs a deprecation warning; the object form is used.
