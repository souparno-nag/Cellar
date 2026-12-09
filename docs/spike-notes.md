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

## Timing check (Requirements 13.9, 14.4, 15.4)

- Script: `scripts/time-check.ts`. Run with `npm run build && node --experimental-strip-types --no-warnings scripts/time-check.ts`. The workbook is written to the OS temp directory and not committed.
- Workbook: 10,002 cells on three sheets. `Data!A` and `Data!B` hold 2,500 inputs each. `Calc!A` is a 2,500-step running total (`A_n = A_(n-1) + Data!A_n`). `Calc!B` is `A_n * Data!B_n` (cross-sheet). `Summary!A1 = SUM(Calc!B1:B2500)` and `Summary!A2 = Calc!A2500 + A1`.
- Method: wall time of the built CLI (`node dist/cli/index.js ...`), one process per run, 5 runs each, median reported. Node v22.16.0, Relate 1.6.0.

| Command | Median | Runs (ms) | Limit | Result |
|---|---|---|---|---|
| `import` | 3551 ms | 3504, 4501, 3767, 3551, 3488 | 2 s | FAIL |
| `trace Summary!A2` | 1760 ms | 1799, 1760, 1760, 1776, 1749 | 1 s | FAIL |
| `trace Calc!A2500` | 24260 ms | 24245, 24260, 24278, 24302, 24100 | 1 s | FAIL |
| `impact Data!A1` | 22180 ms | 22144, 22120, 22180, 22568, 22566 | 1 s | FAIL |

- Verdict: `ANY SHORTEST` did not pass. Trace and impact are over 1 s on a deep chain, so the breadth-first fallback (task 12.5) is needed. Import is also over its 2 s limit (3.5 s); the fallback does not address that, so import needs its own look (the time includes about 0.2 s of Node start-up; the split between parse, build and load was not measured).
