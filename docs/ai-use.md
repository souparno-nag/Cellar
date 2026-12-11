# AI use log

What the AI agent wrote and what the user changed, one entry per milestone checkpoint. This file becomes the Devpost AI-use statement.

## M0: Scaffold

**Agent wrote:**
- The TypeScript project: `package.json` (Node 18+, `build` and `test` scripts; commander, `@relate/relate`, SheetJS from the CDN tarball, Vitest, fast-check), a strict `tsconfig.json` and the Vitest config.
- The directory layout `src/core`, `src/cli`, `queries`, `samples`, `stores`, `test`, `docs`.
- `CLAUDE.md` from the build guide's template, with three added rules: commit after every meaningful change, never guess a reference, never recalculate formulas.
- `.gitignore` additions for `data/` and `spike.rl`, and the copy of the build guide at `docs/build-guide.md`.

**User changed:**
- Wrote the requirements, design and task plan the agent worked from, and chose the scope (M0 to M2).
- _Add any edits made to the scaffold here._

## M1: Parser, formula analysis, graph builder and golden tests

**Agent wrote:**
- The workbook parser (`src/core/parse.ts`): SheetJS read from bytes, cached values kept verbatim, shared and array formulas, defined names.
- The formula tokenizer and the reference resolver (`src/core/formula/tokenizer.ts`, `refs.ts`, `resolver.ts`): anchors, ranges, whole-column clipping, cross-sheet references, defined names, union arguments, and untraceable constructs with reason codes.
- The R1C1 normaliser and the constant ignore list (`src/core/formula/r1c1.ts`, `consts.ts`).
- Derived properties (`src/core/derive.ts`): DOWN/RIGHT neighbours, row and column labels, iterative Tarjan SCC and chain levels.
- The pure graph builder (`src/core/graph.ts`) and the shared types (`src/core/types.ts`).
- Nine golden workbooks with hand-written `expected.json` files (`scripts/make-golden.ts`, `samples/golden/`).
- Tests: the golden tests, Tokenizer, Resolver, R1C1 and SCC unit tests, and the fast-check property tests for Properties 2 to 8, 10 and 15.

**User changed:**
- _Add any edits made during M1 here._

## M2: Runner, loader and CLI

**Agent wrote:**
- The `Runner` interface (`src/core/runner.ts`) and `NodeRunner` (`src/cli/node-runner.ts`): read-only by default, parameters passed straight to the driver, Relate errors wrapped as `CellarRunnerError`.
- The query files `queries/schema.cypher`, `queries/trace.cypher` and `queries/impact.cypher`, proven against in-memory golden Stores.
- The loader (`src/cli/loader.ts`): schema first, nodes before relationships, `UNWIND $rows` batches with a commit per batch, null stripping, partial `.rl` file deleted on failure.
- The CLI commands `import`, `trace`, `impact` and `query` (`src/cli/`), with the breadth-first fallback (`src/cli/bfs-fallback.ts`) used by `trace` and `impact`.
- The timing check (`scripts/time-check.ts`), the formula sample script (`scripts/sample-formulas.ts`) and the Enron fetch script (`scripts/fetch-enron-gate.sh`).
- The no-Node-imports test (`test/no-node-imports.test.ts`).

**Timing_Check outcome (numbers in `docs/spike-notes.md`):**
- On a 10,002-cell workbook, `import` took about 3.5 s against a 2 s limit, with the load step about 94% of that.
- `ANY SHORTEST` took 22 to 24 s for `trace` and `impact` on a deep chain, so the fallback was added. It brought them to about 1.8 s, still over the 1 s limit.
- Opening the Store read-only takes about 1.3 s, so the limit cannot be met by changing the traversal. This needs a user decision.

**Enron sample files:** two of the ten downloaded files failed to import (`docs/enron-gate-files.txt`). One has a non-xls file signature. The other fails at the build stage with `n.refersTo.trim is not a function`.

**User changed:**
- _Add any edits made during M2 here._
## M3: Smells
**Agent wrote:**
- The `arith` flag (`src/core/formula/arith.ts`) and the re-import of the committed stores with it.
- The traversal move to `src/core/traversal.ts`.
- The smells golden workbook builder, the hand-written `samples/golden/smells.expected.json` and `test/golden/smells.test.ts`.
- The smell runner modules (`src/core/queryfile.ts`, `caps.ts`, `smells.ts`) and the Node-side loader (`src/cli/query-files.ts`).
- The six smell queries in `queries/smells/` and the `cellar smells` command.
- The Answer_Key `samples/lemonade.errors.md`, and the demo stores `stores/lemonade.rl`, `stores/lemonade-clean.rl` and `stores/rr-style.rl` imported from the user's workbooks.
**User changed:**
- Built `samples/lemonade-clean.xlsx`, `samples/lemonade.xlsx` and `samples/rr-style.xlsx` by hand from the Answer_Key.
- _Add any other edits made during M3 here._

## M4: Preflight, MCP server and skill file

**Agent wrote:**
- The preflight modules in `src/core/preflight/` (types, address helpers, report rules, store reader, validation, blast radius, plugs, runs, cycles, ranges, reads) and the seven queries in `queries/preflight/`.
- The `cellar preflight` command (`src/cli/preflight.ts`), with edit-argument parsing and read-only opens.
- `test/preflight/fixtures.ts` and `test/preflight/preflight.test.ts` (17 tests).
- `src/core/explain.ts` (`explainCell`, `blastRadius`), the MCP server (`src/mcp/server.ts`) with four read-only tools, and the `cellar mcp` command.
- `.mcp.json` registering the `cellar` and `relate` servers, and the skill file `.claude/skills/cellar/SKILL.md`.
- The final checkpoint: `npm test` (76 tests passed) and `tsc --noEmit` (no errors).

**Notes for review:**
- The preflight test file holds 17 tests, not the specified sixteen. The extra test is a second `creates-cycle` test: one for a single edit that closes a loop and one for two edits that close it together.
- In the lemonade check (`--cell Assumptions!B3 --value 5`), `plug-will-not-update` was reported twice for `Revenue!C20`, once per neighbour whose formula the plug differs from.

**User changed:**
- _Add any edits made during M4 here._
- Manual task B (the MCP demo check) is the user's and is not run or marked by the agent.

## M5: Evaluation

**Agent wrote:**
- The `cellar stats` command (`src/cli/stats.ts`, `src/cli/memory-import.ts`): corpus Parse_Coverage, import times and smell shares over `data/enron`, with output in `eval/results/corpus.json`.
- The `cellar handcheck` command and the seeded sampler (`src/eval/prng.ts`) for the hand-checked findings sample. The `label` column is left empty for the owner.
- The Enron corpus fetch script (`scripts/fetch-enron-corpus.sh`) and the sample hash list.
- The injection evaluation in `src/eval/`: workbook helpers, formula token editor and metrics (`workbook.ts`, `metrics.ts`), six injection operators with site finders (`operators.ts`), the runner and report (`run.ts`, `report.ts`), and `eval/results/injection.json` and `injection.md`.
- `test/eval/reproducible.test.ts`, which runs the evaluation twice with seed 42 on `samples/lemonade-clean.xlsx` and compares the output.
- The "Corpus run", "Evaluation run" and "Reproducibility test" sections of `docs/spike-notes.md`.

**Notes for review:**
- Recall for range stops short is 33.1% in the seed-42 run. It is reported as measured and was not tuned.
- The reproducibility test takes about 28 s, so `npm test` went from under 2 s to about 29 s.
- The corpus run covers all 50 files in `data/enron`, not the 15-workbook cut. One file failed to import.

**User changed:**
- _Add any edits made during M5 here._
- The hand-checked labels are the user's to fill in.

## M6: Browser page

**Agent wrote:**
- `src/core/load.ts`: the pure batch-loading logic moved out of `src/cli/loader.ts` (`loadGraph`), so the page and the CLI share it. `src/cli/loader.ts` now calls it.
- The Vite page scaffold: `vite` config, `scripts/copy-engine.mjs`, the page shell in `web/index.html`, and the `web:*` scripts in `package.json`. The WASM spike page `web/spike.ts` was deleted.
- The engine runner and worker (`web/src/wasm-runner.ts`, `web/src/queries.ts`, `web/src/worker.ts`): `WasmRunner`, the statement `Meter`, the 50,000 formula-cell cap, and a fresh `RelateDb` per load.
- The page (`web/src/main.ts`, `web/src/grid.ts`, `web/src/style.css`): drop zone, demo workbook button, sheet grid, precedent and dependent highlighting across sheets, the smells panel and the "Show the Cypher" toggle.
- The graph panel (`web/src/graph.ts`, `queries/web/edges-direct.cypher`, `queries/web/edges-range.cypher`) using Cytoscape.js.

**User changed:**
- _Add any edits made during M6 here._

## M7: Deploy, smoke and README

**Agent wrote:**
- `scripts/smoke.sh` and `scripts/smoke-check.mjs`: build, import and smells on `samples/lemonade.xlsx`, then compare the findings with the Answer_Key.
- `README.md` in the Devpost skeleton order, with results taken from `eval/results/` and `docs/spike-notes.md`.
- `.github/workflows/pages.yml` and the README page lines.
- The "Deployment check" section of `docs/spike-notes.md`: `curl -sI` against the published page and `relate_bg.wasm`, which returned HTTP 200 and `application/wasm`.

**Notes for review:**
- The submission checklist (`docs/submission-checklist.md`) is not written yet and is not part of this entry.
- Manual task D (fresh Chrome profile demo) is open, so the deployment is not signed off.

**User changed:**
- _Add any edits made during M7 here._
- Manual tasks A to E are the user's and are not run or marked by the agent.
