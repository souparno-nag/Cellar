# Implementation Plan: Cellar Core

## Overview

Implements milestones M0 to M2 in the mandated order: scaffold, spikes, parser, formula analysis, derive, graph builder, golden tests, runner and query files, loader, CLI commands, purity check and timing checks, final checkpoint. The Requirement 20 gate is a manual, user-only step at the end of this document.

Conventions that apply to every task:

- Each task ends with its work committed (imperative subject, e.g. "Add tokenizer"). A task is not marked complete until the commit exists.
- Only these tests are written: golden tests (Req 17), Tokenizer/Resolver/R1C1/SCC unit tests (Req 18), and the no-Node-imports check (Req 19.2). They are required by the requirements, so they carry no `*` marker. No other tests are written.
- Files under `src/core` import no Node built-ins and no `@relate/*` package (Req 19).
- Golden tests precede the loader, so in task 7 they compare the in-memory `GraphBatch` with `expected.json`. Task 10.2 extends them to load each batch into an in-memory Store and to prove the query files (Req 11.8, 17.3).

## Tasks

- [ ] 1. Repository scaffold and project rules
  - [ ] 1.1 Create the TypeScript project
    - `package.json` (Node >= 18 in `engines`, scripts `build`, `test`), strict `tsconfig.json`, Vitest config, commander, fast-check, SheetJS from the CDN tarball, `@relate/relate`
    - Create directories `src/core`, `src/cli`, `queries`, `samples`, `stores`, `test`, `docs` (with `.gitkeep` where empty)
    - Verify `npm test` runs the Vitest suite and reports a result on a clean checkout
    - Commit the work
    - _Requirements: 1.1, 1.2, 1.5_

  - [ ] 1.2 Write CLAUDE.md and .gitignore
    - `CLAUDE.md` states: core imports no Node built-ins, Cellar never guesses a reference, Cellar never recalculates formulas, all Cypher values are parameters
    - `.gitignore` excludes `data/` and `node_modules/`
    - Commit the work
    - _Requirements: 1.3, 1.4_

- [ ] 2. M0 spikes
  - [ ] 2.1 Node spike
    - Add `scripts/spike-node.ts`: in one process create three Cell nodes and two READS relationships in a spike Store, run an `ANY SHORTEST` query with an unbounded `+` quantifier over READS and print the reached ids, then exit
    - A second process reopens the Store with `readOnly: true` and prints a query result; if the writer fails, report the failure and do not reopen
    - Create `docs/spike-notes.md` with the outcome, Relate version and any error text
    - Commit the work
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [ ] 2.2 WASM spike
    - Add `web/spike.ts` and a minimal page that creates one node through `@relate/relate-wasm` in a module worker and reads it back
    - Record success or failure, the Chrome version and any error text in `docs/spike-notes.md`; if it fails, note it and continue
    - Commit the work
    - _Requirements: 3.1, 3.2, 3.3_

- [ ] 3. Core types and parser
  - [ ] 3.1 Define shared core types
    - `src/core/types.ts`: `WorkbookModel`, `SheetModel`, `ParsedCell`, `GraphBatch` and all row types, Stable_Id helper functions
    - `src/core/runner.ts` is created in task 9, not here
    - Commit the work
    - _Requirements: 9.1, 9.2, 9.3_

  - [ ] 3.2 Implement `src/core/parse.ts`
    - Read bytes (not a path) with SheetJS with formulas enabled; produce per-cell sheet, row, col, A1, SheetJS type, cached value verbatim, formula text
    - Record defined names with scope and `refers_to`; one formula per cell for shared formulas; array formula text on the anchor cell and a read of the anchor for the other cells in the array range
    - Never recalculate; absent cached value becomes `null` and parsing continues; unreadable input throws an error naming the file and cause
    - Commit the work
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_

- [ ] 4. Formula analysis
  - [ ] 4.1 Implement `src/core/formula/refs.ts` and `tokenizer.ts`
    - Shared `CellRef`, `RangeRef`, `NameRef`, `UntraceableReason` types
    - Hand-written tokenizer: operands (reference, number, text, boolean, error), functions, operators, separators, parentheses; `""` and `''` decoding, error literals, bracketed text kept inside the operand, no split at commas or ampersands inside strings; no GPL dependency
    - Commit the work
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8_

  - [ ] 4.2 Write Tokenizer unit tests
    - `test/core/tokenizer.test.ts`: examples for a quoted string with `""`, a quoted sheet name with `''`, an error literal, a bracketed external or table reference
    - **Property 2: Tokenizer round-trip and string-literal integrity** (fast-check, 100 runs)
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6**
    - Commit the work
    - _Requirements: 18.1_

  - [ ] 4.3 Implement `src/core/formula/resolver.ts`
    - Resolve cell refs with `$` anchors, ranges (bounds, rows, cols, size), whole-column/row clipped to the used range with `whole_axis`, cross-sheet refs (including names with spaces, `&`, apostrophe), defined names (`via: 'name'`), union arguments (one resolution per part)
    - Flag untraceable with reasons `dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `broken-ref`; never create a read to a guessed target; every untraceable cell carries a reason
    - Record direct reads of blank cells so the graph builder can create `empty` Cells
    - Commit the work
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15_

  - [ ] 4.4 Write Resolver unit tests
    - `test/core/resolver.test.ts`: one explicit example per reference form in Requirement 6
    - **Property 3: Cell reference resolution matches decoded address and anchors**
    - **Property 4: Range bounds, size and clipping are arithmetically correct**
    - **Property 5: Cross-sheet references resolve on the named sheet regardless of name shape**
    - **Property 6 (resolver half): Defined-name reads are equivalent to reading the name's target**
    - **Property 7: Union arguments resolve independently, one read per part**
    - **Property 8: Untraceable constructs are classified correctly and never guessed**
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13**
    - Commit the work
    - _Requirements: 18.2_

  - [ ] 4.5 Implement `r1c1.ts` and `consts.ts`
    - R1C1 form: relative parts as offsets, absolute parts fixed, function names uppercased, whitespace removed
    - `consts.ts`: the single Constant_Ignore_List file (0, 1, and the count/position arguments of ROUND, VLOOKUP, INDEX, MATCH, LEFT, MID, RIGHT, CHOOSE); `recordConstants` and the uppercased deduplicated `fns` list
    - Commit the work
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

  - [ ] 4.6 Write R1C1 unit tests
    - `test/core/r1c1.test.ts`: two copied formulas give identical forms, one differing formula gives a different form
    - **Property 10: R1C1 form is invariant under same-shape copying and distinguishes different shapes**
    - **Validates: Requirements 7.1, 7.2, 7.3**
    - Commit the work
    - _Requirements: 18.3_

- [ ] 5. Derived properties
  - [ ] 5.1 Implement neighbours and labels in `src/core/derive.ts`
    - DOWN/RIGHT next populated cell with `gap`; `gap_below`/`gap_right` non-negative for every cell
    - Row and column labels: scan left/up through populated cells to the first text cell, at most 20; no label when none is found
    - Commit the work
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.9_

  - [ ] 5.2 Implement iterative Tarjan SCC and level in `src/core/derive.ts`
    - Iterative Tarjan with an explicit stack and no recursion over the precedent graph with ranges expanded; shared `scc` id for components larger than 1 or with a self-read
    - `level` = longest chain from any input cell over the SCC-condensed graph
    - Must handle a 100,000-cell running-total chain without stack overflow
    - Commit the work
    - _Requirements: 8.5, 8.6, 8.7, 8.8, 8.9_

  - [ ] 5.3 Write SCC unit tests
    - `test/core/scc.test.ts`: self-read, two-cell cycle, acyclic chain, and one fixed run on a chain of at least 100,000 cells
    - **Property 15: Iterative SCC matches a reference SCC algorithm and never overflows** (fast-check, 100 runs, independent reference SCC)
    - **Validates: Requirements 8.5, 8.6, 8.7**
    - Commit the work
    - _Requirements: 18.4_

- [ ] 6. Graph builder
  - [ ] 6.1 Implement `src/core/graph.ts`
    - Pure `buildGraphBatch(model, derived)`: node rows for Workbook, Sheet, Cell, Range, Name, Const and relationship rows for HAS_SHEET, HAS_CELL, READS (pre-split by target label), COVERS, USES_NAME, REFERS_TO, DOWN, RIGHT, LABELLED_BY, USES_CONST, with the guide's properties
    - Stable ids; Cell kind `formula`/`input`/`label`/`empty` with `empty` only for directly read blank addresses; one READS per distinct target per formula; defined-name reads produce USES_NAME, REFERS_TO and READS `via: 'name'`; one shared Range per distinct range with COVERS to each populated cell
    - Deterministic output (rows sorted by Stable_Id); Workbook `cells`, `formulas`, `untraceable` counted from the batch itself
    - Commit the work
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 6.14_

- [ ] 7. Golden workbooks and golden tests
  - [ ] 7.1 Write the golden generation script
    - `scripts/make-golden.ts` writes nine workbooks with SheetJS into `samples/golden/`: `basic`, `cross-sheet`, `names`, `anchors`, `whole-column`, `strings`, `untraceable`, `arrays`, `cycle`, each with an `expected.json` of node counts, relationship counts and specific edges
    - `strings` includes `"a,b"&A1` and `"Total:"`; `untraceable` includes INDIRECT, OFFSET, an external reference and a table reference; `cycle` has two cells reading each other; `anchors` has `$A$1`, `A$1`, `$A1` filled down and across
    - `basic` also covers the cached-value, empty-cell, consts/fns, neighbour, label, level and union cases named in the design
    - Commit the work
    - _Requirements: 17.1, 17.2, 17.4, 17.5, 17.6, 17.7_

  - [ ] 7.2 Add the golden test harness with `basic`, `cross-sheet` and `names`
    - `test/golden/golden.test.ts` helper: parse each workbook, build the `GraphBatch`, compare node counts, relationship counts and listed edges with `expected.json` (batch level; the Store comparison is added in 10.2)
    - Write the `basic`, `cross-sheet` and `names` cases
    - Commit the work
    - _Requirements: 17.3, 17.2_

  - [ ] 7.3 Add golden tests for `anchors`, `whole-column` and `strings`
    - `anchors`: copied cells have identical R1C1 strings
    - `strings`: no reads created from text inside strings
    - Commit the work
    - _Requirements: 17.3, 17.4, 17.7_

  - [ ] 7.4 Add golden tests for `untraceable`, `arrays` and `cycle`
    - `untraceable`: each construct carries its reason and no guessed READS
    - `cycle`: both cells share one `scc` id
    - When all nine pass, the M1 exit is met
    - Commit the work
    - _Requirements: 17.3, 17.5, 17.6, 17.8_

- [ ] 8. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 9. Runner and query files
  - [ ] 9.1 Define the `Runner` interface
    - `src/core/runner.ts`: `QueryRow` and `Runner.run(cypher, params)`
    - Commit the work
    - _Requirements: 10.1, 19.3_

  - [ ] 9.2 Implement `src/cli/node-runner.ts`
    - `NodeRunner` over `@relate/relate`, `readOnly` defaulting to `true`; passes params straight to `conn.query` and never interpolates them
    - Wrap `RelateError` as `CellarRunnerError` carrying `gqlStatus`, `code`, `retryable`
    - Commit the work
    - _Requirements: 10.2, 10.3, 10.4, 10.5_

  - [ ] 9.3 Write `queries/schema.cypher`
    - Unique constraints on `Cell.id`, `Range.id`, `Name.id`, `Const.id` and the indexes from the guide's Schema section
    - Commit the work
    - _Requirements: 11.1, 11.3_

  - [ ] 9.4 Write `queries/trace.cypher` and `queries/impact.cypher`
    - Header fields `name`, `title`, `why`, `severity`, `params` in the guide's header format; all values as parameters
    - `trace`: every precedent of `$id` with id, kind, formula, value, step count, row label, column label, ordered by step then id
    - `impact`: every dependent of any `$ids` cell with id, formula, minimum step count, is-output flag, ordered by step then id
    - Both traverse READS and COVERS with `ANY SHORTEST` and an unbounded `+`
    - They are proven against golden Stores in task 10.2 and corrected there if needed
    - Commit the work
    - _Requirements: 11.1, 11.2, 11.4, 11.5, 11.6, 11.7_

- [ ] 10. Loader
  - [ ] 10.1 Implement `src/cli/loader.ts`
    - Delete any existing output file first; run `schema.cypher` before data; load nodes before relationships
    - `UNWIND $rows` in batches of about 2,000 with a commit per batch; match every node by id with its label; load each relationship type separately per target label
    - Strip null properties and send only string, number, boolean and lists of those
    - On any failure delete the entire partial `.rl` file and report the error; log rows loaded and rows per second
    - Commit the work
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9_

  - [ ] 10.2 Extend golden tests to load into an in-memory Store and prove the queries
    - Load each golden `GraphBatch` into `Database.open(':memory:')` and compare Store counts and edges with `expected.json`
    - Run `trace.cypher` and `impact.cypher` against golden Stores; correct the query files until they return the expected rows
    - Commit the work
    - _Requirements: 17.3, 11.8_

- [ ] 11. CLI commands
  - [ ] 11.1 Implement `cellar import` and the commander entry point
    - `src/cli/index.ts` (commander), `src/cli/import.ts`: check the input exists before parsing, accept `.xlsx` and `.xls`, run parse, build and load in one process
    - `-o <path>` or default `stores/<base name>.rl`
    - Print counts of sheets, cells, formulas, ranges, names, Parse_Coverage and the per-reason untraceable breakdown on success only
    - On failure print the failed stage (`parse`, `build` or `load`) and cause, print no counts, leave no `.rl` file, exit non-zero
    - Commit the work
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.10_

  - [ ] 11.2 Implement `cellar trace` and the BFS fallback
    - `src/cli/trace.ts`: open the Store read-only, check the cell id exists (error naming the id, non-zero exit), run `trace.cypher` with params, print id, kind, formula, value, step, row label, column label
    - `src/cli/bfs-fallback.ts`: one hop per query, `UNWIND $frontier`, used when `ANY SHORTEST` is slower than 1 second or refused on a 10k-cell workbook; record the fallback in the design document
    - Commit the work
    - _Requirements: 14.1, 14.2, 14.3, 14.5_

  - [ ] 11.3 Implement `cellar impact`
    - `src/cli/impact.ts`: accept one or more cell ids, error naming any missing id, run `impact.cypher`, print dependents with step count and the output mark; reuse the BFS fallback when needed
    - Commit the work
    - _Requirements: 15.1, 15.2, 15.3, 15.5_

  - [ ] 11.4 Implement `cellar query`
    - `src/cli/query.ts`: open read-only, run the statement, print rows; surface Relate's error unchanged for write attempts and exit non-zero with the Store unchanged; a missing Store path prints an error naming the path, creates no file, exits non-zero
    - Commit the work
    - _Requirements: 16.1, 16.2, 16.3_

- [ ] 12. Core purity check
  - [ ] 12.1 Write the no-Node-imports test
    - `test/no-node-imports.test.ts`: walk `src/core` and fail on any Node built-in import (`fs`, `path`, `node:*`, and so on) or `@relate/*` import
    - Extension points are verified by `tsc` only, with no separate test
    - Commit the work
    - _Requirements: 19.1, 19.2, 19.5_

- [ ] 13. Timing checks (scripted, not automated assertions)
  - [ ] 13.1 Add a timing script
    - `scripts/time-check.ts` generates a workbook of about 10,000 cells, then times `import`, `trace` and `impact` with `time`-style output and prints pass or fail against 2 s, 1 s and 1 s
    - Use the result to decide whether the BFS fallback is the default for `trace` and `impact`, and record the outcome in `docs/spike-notes.md`
    - No Vitest assertion is added
    - Commit the work
    - _Requirements: 13.9, 14.4, 14.5, 15.4, 15.5_

- [ ] 14. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Manual verification gate (USER ONLY, NOT AN EXECUTABLE TASK)

**Requirement 20 gate. The agent must not execute this and must not mark it complete. It has no checkbox on purpose, so it cannot be started or ticked from the task runner.**

Owner: the project owner. Run after task 14.

1. Gate_Workbooks: five real workbooks, two authored by you and three from the Enron sample.
2. Import each with `cellar import`. Confirm the import completes and the printed counts and Parse_Coverage are plausible.
3. For each workbook choose 10 formulas. Confirm that `cellar trace` precedents match the spreadsheet application's Trace Precedents.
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
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["3.2"] },
    { "id": 6, "tasks": ["4.1"] },
    { "id": 7, "tasks": ["4.2"] },
    { "id": 8, "tasks": ["4.3"] },
    { "id": 9, "tasks": ["4.4"] },
    { "id": 10, "tasks": ["4.5"] },
    { "id": 11, "tasks": ["4.6"] },
    { "id": 12, "tasks": ["5.1"] },
    { "id": 13, "tasks": ["5.2"] },
    { "id": 14, "tasks": ["5.3"] },
    { "id": 15, "tasks": ["6.1"] },
    { "id": 16, "tasks": ["7.1"] },
    { "id": 17, "tasks": ["7.2"] },
    { "id": 18, "tasks": ["7.3"] },
    { "id": 19, "tasks": ["7.4"] },
    { "id": 20, "tasks": ["8"] },
    { "id": 21, "tasks": ["9.1"] },
    { "id": 22, "tasks": ["9.2"] },
    { "id": 23, "tasks": ["9.3"] },
    { "id": 24, "tasks": ["9.4"] },
    { "id": 25, "tasks": ["10.1"] },
    { "id": 26, "tasks": ["10.2"] },
    { "id": 27, "tasks": ["11.1"] },
    { "id": 28, "tasks": ["11.2"] },
    { "id": 29, "tasks": ["11.3"] },
    { "id": 30, "tasks": ["11.4"] },
    { "id": 31, "tasks": ["12.1"] },
    { "id": 32, "tasks": ["13.1"] },
    { "id": 33, "tasks": ["14"] }
  ]
}
```
