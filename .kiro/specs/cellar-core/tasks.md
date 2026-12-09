# Implementation Plan: Cellar Core

## Overview

Implements milestones M0 to M2 in this order: scaffold, spikes, core types, golden workbooks, parser, formula analysis, derive, graph builder, golden tests, runner and query files, loader, CLI commands with an early timing check, purity check, final checkpoint. The Requirement 20 gate is a manual, user-only step at the end of this document.

Conventions that apply to every task:

- Each task ends with its work committed (imperative subject, e.g. "Add tokenizer"). `npm test` passes before each commit. A task is not marked complete until the commit exists.
- Only these tests are written: golden tests (Req 17), Tokenizer/Resolver/R1C1/SCC unit tests (Req 18), and the no-Node-imports check (Req 19.2). They are required by the requirements, so they carry no `*` marker. No other tests are written.
- Files under `src/core` import no Node built-ins and no `@relate/*` package (Req 19).
- The golden workbooks and their `expected.json` files are written before the parser (Req 17.11). In task 8 the golden tests compare the in-memory `GraphBatch` with `expected.json`. Task 11.2 extends them to load each batch into an in-memory Store and to prove the query files (Req 11.8, 17.3).
- Each checkpoint adds an entry to `docs/ai-use.md`: what the agent wrote and what the user changed (Req 1.7).

## Tasks

- [x] 1. Repository scaffold and project rules
  - [x] 1.1 Create the TypeScript project
    - `package.json` (Node >= 18 in `engines`, scripts `build`, `test`), strict `tsconfig.json`, Vitest config, commander, fast-check, SheetJS from the CDN tarball, `@relate/relate`
    - Create directories `src/core`, `src/cli`, `queries`, `samples`, `stores`, `test`, `docs` (with `.gitkeep` where empty)
    - Verify `npm test` runs the Vitest suite and reports a result on a clean checkout
    - Commit the work
    - _Requirements: 1.1, 1.2, 1.5_

  - [x] 1.2 Write CLAUDE.md, .gitignore and docs
    - `CLAUDE.md` from the guide's template in "Working with Claude Code", with every rule listed in Requirement 1.3, including the commit rule, "never guess a reference" and "never recalculate formulas"
    - `.gitignore` excludes `data/`, `node_modules/` and `spike.rl`
    - Copy `Cellar master build guide.md` to `docs/build-guide.md`
    - Create `docs/ai-use.md` with a heading and a first entry for the scaffold
    - Commit the work
    - _Requirements: 1.3, 1.4, 1.6, 1.7_

- [x] 2. M0 spikes
  - [x] 2.1 Install Relate and save its agent context
    - Install the Relate CLI with `curl -sSfL https://relatedb.ai/install.sh | bash` and confirm `relate --version`
    - Save the output of `relate agent-context` to `docs/relate-agent-context.txt`
    - Download `client-javascript.md`, `client-wasm.md` and `agent-safety.md` from `https://relatedb.ai/skills/relate/references/` into `docs/relate/`
    - Add `docs/relate/README.md` noting the source URL, the fetch date and the `relate --version` they match
    - Commit the work
    - _Requirements: 2.6, 2.7_

  - [x] 2.2 Node spike
    - Add `scripts/spike-node.ts`: in one process create three Cell nodes and two READS relationships in `spike.rl`, run an `ANY SHORTEST` query with an unbounded `+` quantifier over READS and print the reached ids, then exit
    - A second process reopens the Store with `readOnly: true` and prints a query result; if the writer fails, report the failure and do not reopen
    - Create `docs/spike-notes.md` with the outcome, Relate version and any error text
    - Commit the work
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 2.3 WASM spike
    - Add `web/spike.ts` and a minimal page that creates one node through `@relate/relate-wasm` in a module worker and reads it back
    - Record success or failure, the Chrome version and any error text in `docs/spike-notes.md`; if it fails, note it and continue
    - Commit the work
    - _Requirements: 3.1, 3.2, 3.3_

- [x] 3. Core types and golden workbooks
  - [x] 3.1 Define shared core types
    - `src/core/types.ts`: `WorkbookModel`, `SheetModel`, `ParsedCell`, `ImportMetadata`, `GraphBatch` and all row types, Stable_Id helper functions
    - `GraphBatch` has `readsCell` and `readsRange` (name reads go into these with `via: 'name'`; there is no `readsName`) and `refersToCell` and `refersToRange`
    - `src/core/runner.ts` is created in task 10, not here
    - Commit the work
    - _Requirements: 9.1, 9.2, 9.3, 9.6, 9.11_

  - [x] 3.2 Write the golden generation script and expected files
    - `scripts/make-golden.ts` writes nine workbooks with SheetJS into `samples/golden/`: `basic`, `cross-sheet`, `names`, `anchors`, `whole-column`, `strings`, `untraceable`, `arrays`, `cycle`
    - Write each `expected.json` by hand from the design (node counts, relationship counts, specific edges), not by copying parser output
    - `strings` includes `"a,b"&A1` and `"Total:"`; `untraceable` includes INDIRECT, OFFSET, an external reference and a table reference; `cycle` has two cells reading each other; `anchors` has `$A$1`, `A$1`, `$A1` filled down and across
    - `names` has a name bound to a cell, one bound to a range and one bound to a constant
    - `basic` also covers the cached-value, empty-cell, consts/fns, neighbour, label, level and union cases named in the design
    - `expected.json` files do not include `sha256`, `imported_at` or `cellar_version`
    - Commit the work
    - _Requirements: 17.1, 17.2, 17.4, 17.5, 17.6, 17.7, 17.9, 17.10, 17.11_

- [x] 4. Parser
  - [x] 4.1 Implement `src/core/parse.ts`
    - Read bytes (not a path) with SheetJS with formulas enabled; produce per-cell sheet, row, col, A1, SheetJS type, cached value verbatim, formula text
    - Record defined names with scope and `refers_to`; one formula per cell for shared formulas; array formula text on the anchor cell and a read of the anchor for the other cells in the array range
    - Never recalculate; absent cached value becomes `null` and parsing continues; unreadable input throws an error naming the file and cause
    - Commit the work
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_

- [x] 5. Formula analysis
  - [x] 5.1 Implement `src/core/formula/refs.ts` and `tokenizer.ts`
    - Shared `CellRef`, `RangeRef`, `NameRef`, `UntraceableReason` types (`UntraceableReason` includes `name-expr`)
    - Hand-written tokenizer: operands (reference, number, text, boolean, error), functions, operators, separators, parentheses; `""` and `''` decoding, error literals, bracketed text kept inside the operand, no split at commas or ampersands inside strings; no GPL dependency
    - Commit the work
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_

  - [x] 5.2 Write Tokenizer unit tests
    - `test/core/tokenizer.test.ts`: examples for a quoted string with `""`, a quoted sheet name with `''`, an error literal, a bracketed external or table reference
    - **Property 2: Tokenizer round-trip and string-literal integrity** (fast-check, 100 runs)
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6**
    - Commit the work
    - _Requirements: 18.1_

  - [x] 5.3 Implement `src/core/formula/resolver.ts`
    - Resolve cell refs with `$` anchors, ranges (bounds, rows, cols, size), whole-column/row clipped to the used range with `whole_axis`, cross-sheet refs (including names with spaces, `&`, apostrophe), union arguments (one resolution per part)
    - Defined names: a name bound to a cell or range resolves to that target with `via: 'name'`; a name bound to a constant records the name use and no read; a name bound to any other expression records the name use, no read, and reason `name-expr`
    - Flag untraceable with reasons `dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `broken-ref`, `name-expr`; never create a read to a guessed target; every untraceable cell carries a reason
    - Record direct reads of blank cells so the graph builder can create `empty` Cells
    - Commit the work
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 6.16, 6.17_

  - [x] 5.4 Write Resolver unit tests
    - `test/core/resolver.test.ts`: one explicit example per reference form in Requirement 6, including a constant name and an expression name
    - **Property 3: Cell reference resolution matches decoded address and anchors**
    - **Property 4: Range bounds, size and clipping are arithmetically correct**
    - **Property 5: Cross-sheet references resolve on the named sheet regardless of name shape**
    - **Property 6 (resolver half): Defined-name reads are equivalent to reading the name's target**
    - **Property 7: Union arguments resolve independently, one read per part**
    - **Property 8: Untraceable constructs are classified correctly and never guessed**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.16, 6.17**
    - Commit the work
    - _Requirements: 18.2_

  - [x] 5.5 Implement `r1c1.ts` and `consts.ts`
    - R1C1 form: relative parts as offsets, absolute parts fixed, function names uppercased, whitespace removed
    - `consts.ts`: the single Constant_Ignore_List file (0, 1, and the count/position arguments of ROUND, VLOOKUP, INDEX, MATCH, LEFT, MID, RIGHT, CHOOSE); `recordConstants` and the uppercased deduplicated `fns` list
    - Commit the work
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

  - [x] 5.6 Write R1C1 unit tests
    - `test/core/r1c1.test.ts`: two copied formulas give identical forms, one differing formula gives a different form
    - **Property 10: R1C1 form is invariant under same-shape copying and distinguishes different shapes**
    - **Validates: Requirements 7.1, 7.2, 7.3**
    - Commit the work
    - _Requirements: 18.3_

- [x] 6. Derived properties
  - [x] 6.1 Implement neighbours and labels in `src/core/derive.ts`
    - DOWN/RIGHT to the next populated cell with `gap` on the relationship; no relationship when there is no populated cell in that direction; no gap properties on Cell nodes
    - Row and column labels: scan left/up through populated cells to the first text cell, at most 20; no label when none is found
    - Commit the work
    - _Requirements: 8.1, 8.2, 8.3, 8.8_

  - [x] 6.2 Implement iterative Tarjan SCC and level in `src/core/derive.ts`
    - Iterative Tarjan with an explicit stack and no recursion over the precedent graph with ranges expanded; shared `scc` id for components larger than 1 or with a self-read
    - `level` = longest chain from any input cell over the SCC-condensed graph; cells in one component share its level
    - Must handle a 100,000-cell running-total chain without stack overflow
    - Commit the work
    - _Requirements: 8.4, 8.5, 8.6, 8.7, 8.8_

  - [x] 6.3 Write SCC unit tests
    - `test/core/scc.test.ts`: self-read, two-cell cycle, acyclic chain, and one fixed run on a chain of at least 100,000 cells
    - **Property 15: Iterative SCC matches a reference SCC algorithm and never overflows** (fast-check, 100 runs, independent reference SCC)
    - **Validates: Requirements 8.4, 8.5, 8.6**
    - Commit the work
    - _Requirements: 18.4_

- [x] 7. Graph builder
  - [x] 7.1 Implement `src/core/graph.ts`
    - Pure `buildGraphBatch(model, derived, meta)`: node rows for Workbook, Sheet, Cell, Range, Name, Const and relationship rows for HAS_SHEET, HAS_CELL, READS (split into `readsCell` and `readsRange`), COVERS, USES_NAME, REFERS_TO (split into `refersToCell` and `refersToRange`), DOWN, RIGHT, LABELLED_BY, USES_CONST, with the guide's properties
    - Stable ids; Cell kind `formula`/`input`/`label`/`empty` with `empty` only for directly read blank addresses; one READS per distinct target per formula; one shared Range per distinct range with COVERS to each populated cell
    - Name reads: USES_NAME to the Name node, plus READS `via: 'name'` to the target Cell or Range, never to the Name node; constant and expression names get USES_NAME only
    - `sha256`, `imported_at` and `cellar_version` come from `meta`; core never hashes, reads the clock or reads the package version
    - Deterministic output (rows sorted by Stable_Id); Workbook `cells`, `formulas`, `untraceable` counted from the batch itself
    - Commit the work
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 6.14_

- [x] 8. Golden tests
  - [x] 8.1 Add the golden test harness with `basic`, `cross-sheet` and `names`
    - `test/golden/golden.test.ts` helper: parse each workbook, build the `GraphBatch` with fixed `meta`, compare node counts, relationship counts and listed edges with `expected.json`, excluding the Import_Metadata properties (batch level; the Store comparison is added in 11.2)
    - Write the `basic`, `cross-sheet` and `names` cases; `names` checks READS `via: 'name'` to the cell and range targets and none for the constant
    - Commit the work
    - _Requirements: 17.2, 17.3, 17.9, 17.10_

  - [x] 8.2 Add golden tests for `anchors`, `whole-column` and `strings`
    - `anchors`: copied cells have identical R1C1 strings
    - `strings`: no reads created from text inside strings
    - Commit the work
    - _Requirements: 17.3, 17.4, 17.7_

  - [x] 8.3 Add golden tests for `untraceable`, `arrays` and `cycle`
    - `untraceable`: each construct carries its reason and no guessed READS
    - `cycle`: both cells share one `scc` id
    - When all nine pass, the M1 exit is met
    - Commit the work
    - _Requirements: 17.3, 17.5, 17.6, 17.8_

- [x] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Add the M1 entry to `docs/ai-use.md` and commit it.

- [x] 10. Runner and query files
  - [x] 10.1 Define the `Runner` interface
    - `src/core/runner.ts`: `QueryRow` and `Runner.run(cypher, params)`
    - Commit the work
    - _Requirements: 10.1, 19.3_

  - [x] 10.2 Implement `src/cli/node-runner.ts`
    - `NodeRunner` over `@relate/relate`, `readOnly` defaulting to `true`; passes params straight to `conn.query` and never interpolates them
    - Wrap `RelateError` as `CellarRunnerError` carrying `gqlStatus`, `code`, `retryable`
    - Commit the work
    - _Requirements: 10.2, 10.3, 10.4, 10.5_

  - [x] 10.3 Write `queries/schema.cypher`
    - Unique constraints on `Cell.id`, `Range.id`, `Name.id`, `Const.id` and the indexes from the guide's Schema section
    - Commit the work
    - _Requirements: 11.1, 11.3_

  - [x] 10.4 Write `queries/trace.cypher` and `queries/impact.cypher`
    - Header fields `name`, `title`, `why`, `severity`, `params` in the guide's header format; all values as parameters
    - `trace`: every precedent of `$id` with id, kind, formula, value, step count, row label, column label, ordered by step then id
    - `impact`: every dependent of any `$ids` cell with id, formula, minimum step count, is-output flag, ordered by step then id
    - Both traverse READS and COVERS with `ANY SHORTEST` and an unbounded `+`
    - They are proven against golden Stores in task 11.2 and corrected there if needed
    - Commit the work
    - _Requirements: 11.1, 11.2, 11.4, 11.5, 11.6, 11.7_

- [x] 11. Loader
  - [x] 11.1 Implement `src/cli/loader.ts`
    - Delete any existing output file first; run `schema.cypher` before data; load nodes before relationships
    - `UNWIND $rows` in batches of about 2,000 with a commit per batch; match every node by id with its label; load each relationship type separately per target label (READS and REFERS_TO each have a Cell and a Range statement)
    - Strip null properties and send only string, number, boolean and lists of those
    - On any failure delete the entire partial `.rl` file and report the error; log rows loaded and rows per second
    - Commit the work
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8_

  - [x] 11.2 Extend golden tests to load into an in-memory Store and prove the queries
    - Load each golden `GraphBatch` into `Database.open(':memory:')` and compare Store counts and edges with `expected.json`
    - Run `trace.cypher` and `impact.cypher` against golden Stores; correct the query files until they return the expected rows
    - Commit the work
    - _Requirements: 17.3, 11.8_

- [x] 12. CLI commands
  - [x] 12.1 Implement `cellar import` and the commander entry point
    - `src/cli/index.ts` (commander), `src/cli/import.ts`: check the input exists before parsing, accept `.xlsx` and `.xls`, run parse, build and load in one process
    - Compute `sha256` with `node:crypto`, `imported_at` from the clock and `cellar_version` from `package.json`, and pass them to `buildGraphBatch` as `meta`
    - `-o <path>` or default `stores/<base name>.rl`
    - Print counts of sheets, cells, formulas, ranges, names, Parse_Coverage and the per-reason untraceable breakdown on success only
    - On failure print the failed stage (`parse`, `build` or `load`) and cause, print no counts, leave no `.rl` file, exit non-zero
    - Commit the work
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.10, 9.11_

  - [x] 12.2 Implement `cellar trace`
    - `src/cli/trace.ts`: open the Store read-only, check the cell id exists (error naming the id, non-zero exit), run `trace.cypher` with params, print id, kind, formula, value, step, row label, column label
    - Commit the work
    - _Requirements: 14.1, 14.2, 14.3_

  - [x] 12.3 Implement `cellar impact`
    - `src/cli/impact.ts`: accept one or more cell ids, error naming any missing id, run `impact.cypher`, print dependents with step count and the output mark
    - Commit the work
    - _Requirements: 15.1, 15.2, 15.3_

  - [x] 12.4 Run the Timing_Check
    - `scripts/time-check.ts` generates a workbook of about 10,000 cells, then times `import`, `trace` and `impact` and prints pass or fail against 2 s, 1 s and 1 s
    - Record the measurements in `docs/spike-notes.md`, and whether `ANY SHORTEST` passed or the breadth-first fallback is needed
    - No Vitest assertion is added
    - Commit the work
    - _Requirements: 13.9, 14.4, 15.4_

  - [x] 12.5 Implement the breadth-first fallback, only if the Timing_Check failed
    - Skip this task and say so in `docs/spike-notes.md` if 12.4 passed
    - `src/cli/bfs-fallback.ts`: one hop per query with `UNWIND $frontier`, accumulating visited ids and step counts until the frontier is empty; same output columns as `trace.cypher` and `impact.cypher`
    - Switch `trace` and `impact` to it, rerun the Timing_Check, and record the result in `docs/spike-notes.md`
    - Commit the work
    - _Requirements: 14.5, 15.5_

  - [x] 12.6 Implement `cellar query`
    - `src/cli/query.ts`: open read-only, run the statement, print rows; surface Relate's error unchanged for write attempts and exit non-zero with the Store unchanged; a missing Store path prints an error naming the path, creates no file, exits non-zero
    - Commit the work
    - _Requirements: 16.1, 16.2, 16.3_

  - [x] 12.7 Write the formula sample script
    - `scripts/sample-formulas.ts <store> [-n 10] [--seed N]`: open read-only, pick a seeded random sample of formula cells, print each cell's id, formula, direct precedents (one hop over READS) and any untraceable reasons
    - The same Store and seed always print the same sample; the script never writes
    - Commit the work
    - _Requirements: 21.1, 21.2, 21.3, 21.4_

  - [x] 12.8 Download the Enron files for the gate
    - Write `scripts/fetch-enron-gate.sh`: list blobs with `gh api "repos/SheetJS/enron_xls/git/trees/master?recursive=1"`, keep `nuix/*.xls` between 30 KB and 300 KB, pick 10 with `shuf`, download each from `https://raw.githubusercontent.com/SheetJS/enron_xls/master/<path>` into `data/enron/`
    - Write each file's source path and SHA-256 to `docs/enron-gate-files.txt`
    - Run the script, then run `cellar import` on each file and add its formula count and Parse_Coverage (or the import error) to `docs/enron-gate-files.txt`
    - Do not pick the three gate files; leave that to the user
    - Confirm `git status` shows nothing under `data/`, then commit the script and `docs/enron-gate-files.txt` only
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5_

- [x] 13. Core purity check
  - [x] 13.1 Write the no-Node-imports test
    - `test/no-node-imports.test.ts`: walk `src/core` and fail on any Node built-in import (`fs`, `path`, `crypto`, `node:*`, and so on) or `@relate/*` import
    - Extension points are verified by `tsc` only, with no separate test
    - Commit the work
    - _Requirements: 19.1, 19.2, 19.5_

- [x] 14. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Add the M2 entry to `docs/ai-use.md` and commit it.

## Manual verification gate (USER ONLY, NOT AN EXECUTABLE TASK)

**Requirement 20 gate. The agent must not execute this and must not mark it complete. It has no checkbox on purpose, so it cannot be started or ticked from the task runner.**

Owner: the project owner. Run after task 14.

1. Gate_Workbooks: five real workbooks, two authored by you and three from the Enron sample. Pick the three Enron files from `docs/enron-gate-files.txt` (task 12.8), choosing ones with formulas that imported.
2. Import each with `cellar import`. Confirm the import completes and the printed counts and Parse_Coverage are plausible.
3. For each workbook, run `scripts/sample-formulas.ts <store> -n 10` and confirm that each sampled formula's precedents match the spreadsheet application's Trace Precedents. The real workbooks are the only check on shared formulas (Req 4.4).
4. Confirm that `trace` and `impact` each answer in under 1 second on every workbook.
5. If a workbook fails to import or fails a check, record the failing construct in `docs/spike-notes.md`. Then either treat it as untraceable with a reason or fix the Parser, and repeat the gate.

_Requirements: 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8_

## Notes

- Tests are limited to those the requirements name: golden tests, Tokenizer/Resolver/R1C1/SCC unit tests, and the no-Node-imports check. They are required, not optional.
- Design invariant properties (1, 9, 11 to 14, 16 to 22) have no new tests. They are verified through golden `expected.json` files, `tsc`, and the manual gate.
- Each task ends with a commit, and the commit exists before the task is marked complete.
- Out of scope: smells, preflight, MCP, browser app, evaluation, Enron stats, README and video.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["3.2"] },
    { "id": 7, "tasks": ["4.1"] },
    { "id": 8, "tasks": ["5.1"] },
    { "id": 9, "tasks": ["5.2"] },
    { "id": 10, "tasks": ["5.3"] },
    { "id": 11, "tasks": ["5.4"] },
    { "id": 12, "tasks": ["5.5"] },
    { "id": 13, "tasks": ["5.6"] },
    { "id": 14, "tasks": ["6.1"] },
    { "id": 15, "tasks": ["6.2"] },
    { "id": 16, "tasks": ["6.3"] },
    { "id": 17, "tasks": ["7.1"] },
    { "id": 18, "tasks": ["8.1"] },
    { "id": 19, "tasks": ["8.2"] },
    { "id": 20, "tasks": ["8.3"] },
    { "id": 21, "tasks": ["9"] },
    { "id": 22, "tasks": ["10.1"] },
    { "id": 23, "tasks": ["10.2"] },
    { "id": 24, "tasks": ["10.3"] },
    { "id": 25, "tasks": ["10.4"] },
    { "id": 26, "tasks": ["11.1"] },
    { "id": 27, "tasks": ["11.2"] },
    { "id": 28, "tasks": ["12.1"] },
    { "id": 29, "tasks": ["12.2"] },
    { "id": 30, "tasks": ["12.3"] },
    { "id": 31, "tasks": ["12.4"] },
    { "id": 32, "tasks": ["12.5"] },
    { "id": 33, "tasks": ["12.6"] },
    { "id": 34, "tasks": ["12.7", "12.8"] },
    { "id": 35, "tasks": ["13.1"] },
    { "id": 36, "tasks": ["14"] }
  ]
}
```
