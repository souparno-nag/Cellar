# Implementation Plan: Cellar Analysis

## Overview

Implements milestones M3 and M4 on top of the finished Cellar Core, in this order: move the breadth-first traversal to `src/core`, add the `arith` Cell property and re-import the committed stores, write the smells golden workbook and its expected file, build the smell runner, write the six smell queries against the golden test, add `cellar smells`, write the Answer_Key, hand off the demo workbooks to the user, import the demo stores and check them, add the M3 AI-use entry, build Preflight with its tests and command, build the MCP server, `.mcp.json` and the skill file, add the M4 AI-use entry. Two manual tasks belong to the user and sit outside the checklist: building the three demo workbooks (before task 8) and the MCP demo check (last).

Conventions that apply to every task:

- Each task ends with its work committed. Stage files by name, never `git add -A` or `git add .`. Write the message in the imperative with a short subject, for example "Add smell runner". Do not amend, force-push, rebase or skip hooks.
- `npm test` runs and passes before each commit, and a task is not marked complete until it has run and passed and the commit exists.
- Only two kinds of test are written: `test/golden/smells.test.ts` (Requirement 10) and `test/preflight/preflight.test.ts` with `test/preflight/fixtures.ts` (Requirement 18). They are required by the requirements, so they carry no `*` marker. No other tests are written, and no property-based tests are added. The Correctness Properties in the design are checked by those two files and by command checks.
- Files under `src/core` import no Node built-ins and no `@relate/*` package. The existing `test/no-node-imports.test.ts` covers the new core files.
- Every Cypher value is a parameter. Every node is matched by label and id where an id is used. Every `.cypher` file starts with the header `name`, `title`, `why`, `severity`, `params`.
- Every command and server in this spec opens the Store with `readOnly: true`. Nothing in this spec writes to a Store.
- Do not create, edit or generate `samples/lemonade.xlsx`, `samples/lemonade-clean.xlsx` or `samples/rr-style.xlsx`. Do not change any file under `.kiro/settings/`.

## Tasks

- [ ] 1. Move the traversal code to core
  - Use `smart_relocate` to move `src/cli/bfs-fallback.ts` to `src/core/traversal.ts` so that imports in `src/cli/trace.ts`, `src/cli/impact.ts` and the existing tests are updated
  - Keep the exported names `traceBfs` and `impactBfs` and keep the code unchanged; the module depends only on the `Runner` interface and imports no Node built-ins
  - Confirm `cellar trace` and `cellar impact` print the same output as before on a golden Store
  - Run `npm test`; the existing Core tests and the no-Node-imports check pass
  - Commit the work
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 22.1, 22.2_

- [ ] 2. Arithmetic flag and store re-import
  - [ ] 2.1 Add the Arith_Flag to the importer
    - Create `src/core/formula/arith.ts` with `hasInfixArithmetic(tokens)`: an operator `+`, `-`, `*`, `/` or `^` is infix when the previous non-whitespace token is an operand, a closing parenthesis or brace, or a postfix `%`; a leading or post-operator `+` or `-` is unary and does not count; string literals are operand tokens, so operators inside them are never seen
    - In `src/core/types.ts` give `CellNodeRow` the field `arith: boolean | null`; in `src/core/graph.ts` add `arith` to `FormulaAnalysis`, set by `analyse()` from the tokens it already has, and write `arith` on formula rows and `null` on every other row so that null stripping leaves no `arith` property on non-formula Cells
    - Make no other importer change
    - Run `npm test`; the existing golden tests must still pass (extend a golden `expected.json` only if the existing harness compares Cell properties and now sees `arith`)
    - Commit the work
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 22.1_

  - [ ] 2.2 Re-import every committed store and verify
    - List `stores/` and re-import every committed store with the new importer from its source workbook (design: `budget.rl` from `samples/budget.xlsx` and `edge-cases.rl` from `samples/edge-cases.xlsx`); do not regenerate stores under `data/stores/`
    - For each re-imported store run `cellar query` with `MATCH (c:Cell {kind: 'formula'}) WHERE c.arith IS NULL RETURN count(c) AS missing` (expect 0) and `MATCH (c:Cell) WHERE c.kind <> 'formula' AND c.arith IS NOT NULL RETURN count(c) AS stray` (expect 0)
    - Do not stage or commit any regenerated store until every store in `stores/` has been re-imported and has passed both checks; then commit all of them in one commit, staged by name
    - Run `npm test` before the commit
    - _Requirements: 2.6, 2.7, 22.1, 22.6_

- [ ] 3. Smells golden workbook and expected file
  - [ ] 3.1 Add the smells builder to the golden script
    - In `scripts/make-golden.ts` add a tenth builder that writes `samples/golden/smells.xlsx` through the existing `build()` helper, with every formula given a cached value
    - Build the six sheets and the planted cells and near-misses exactly as in the design's workbook table: `Incons`, `Plugs`, `Short`, `Const`, `Blank` and `Cycle`, including both stops-short and starts-late cases, the alternating column, the five-by-five block with a changed centre, the Sibling_Block pair, the label-below, different-kind-below and blank-gap-below cases, the two-use constant, the plain-reference, unary-minus and numbers-only formulas, the blank cell inside a summed range, the two-cell cycle, the self-read and the acyclic chain
    - Run the script and check that `npm test` still passes
    - Commit the script and `samples/golden/smells.xlsx`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.8, 22.1_

  - [ ] 3.2 Write `samples/golden/smells.expected.json` by hand
    - Write it from the design, not from query output: the twelve expected findings `Incons!B4`, `Incons!G2`, `Incons!D12`, `Plugs!B4`, `Plugs!G2`, `Short!C1`, `Short!G1`, `Const!B1`, `Blank!C1`, `Blank!C2`, `Cycle!B1`, `Cycle!A5`, each with `smell`, `cell`, `severity`, the full sorted `evidenceKeys` and the evidence values worth pinning
    - Add the `nearMisses` list of `(smell, cell)` pairs that must have no finding
    - This file and the workbook are committed before any Smell_Query exists
    - Run `npm test` (the existing golden harness must not break on the new file)
    - Commit the work
    - _Requirements: 10.5, 10.8, 22.1_

- [ ] 4. Smell runner and query-file loader
  - [ ] 4.1 Implement the core runner modules
    - `src/core/queryfile.ts`: `parseQueryFile(text)` returns the header fields and the statement text (comment lines dropped, one trailing `;` removed)
    - `src/core/caps.ts`: `takeCapped(items, cap)` returns `{ items, truncated }`, with `truncated` true only when more than `cap` items were given
    - `src/core/smells.ts`: `SmellQuery`, `Finding`, `Severity`, `SmellQueryError`, `runSmells`, `sortFindings`, `filterFindings`, `unknownSmells`; `runSmells` checks that each row has exactly the keys `smell`, `cell`, `severity`, `evidence` in that order, that `smell` equals the header `name`, that `severity` is in Severity_Order, and that every evidence value is a string, number, boolean or list of those, and throws `SmellQueryError` naming the file otherwise; `sortFindings` orders by Severity_Order, then `cell` by code-unit comparison, then `smell`
    - Run `npm test` and commit the work
    - _Requirements: 3.2, 3.3, 3.5, 3.6, 3.7, 11.2, 20.9, 22.1, 22.2_

  - [ ] 4.2 Implement the Node-side query loader
    - `src/cli/query-files.ts`: `loadSmellQueries()` reads every `*.cypher` file in `queries/smells/`, sorted by file name, with the directory resolved through `new URL('../../queries/smells/', import.meta.url)` so it works from `src/` and `dist/`; a header `name` that differs from the file base name is a load error
    - Create `queries/smells/` (with a `.gitkeep` that is removed when the first query is added)
    - Run `npm test` and commit the work
    - _Requirements: 3.2, 3.5, 22.1_

- [ ] 5. Smell queries, proved against the golden workbook
  - [ ] 5.1 Write the smells golden test
    - `test/golden/smells.test.ts`: build `smells.xlsx` into `Database.open(':memory:')` through `parseWorkbook`, `deriveAll`, `buildGraphBatch` and `loadBatch`, as `store.test.ts` does
    - Check that every loaded query's raw rows have exactly the keys `smell`, `cell`, `severity`, `evidence` in that order
    - Run `runSmells` over `loadSmellQueries()` and require the sorted `(smell, cell, severity)` triples, the evidence keys and the listed evidence values to equal `smells.expected.json` for each smell that has a query file, with no missing and no extra Findings, and no finding for any near-miss
    - The filter to loaded smells lets each query be committed on its own; task 5.7 removes it
    - Run `npm test` and commit the work
    - _Requirements: 10.6, 10.7, 18.5, 22.1, 22.5_

  - [ ] 5.2 Write `queries/smells/inconsistent-formula.cypher`
    - Header, severity `high`, evidence keys `formula`, `neighbour`, `neighbour_formula`
    - Vertical and horizontal branches joined with `UNION ALL`, each with the anchored-run Run_Qualification_Gate from the design, and the horizontal branch guarded by the `NOT EXISTS` vertical pattern so a Cell that qualifies both ways gives one Finding
    - If the golden test shows the nested `NOT EXISTS` misbehaves, drop it, de-duplicate on `(smell, cell)` in `runSmells`, and say so in the query's header, as the design allows
    - Run the golden test until `Incons!B4`, `Incons!G2` and `Incons!D12` are found and the alternating column, three-cell runs and run ends give nothing; run `npm test` and commit
    - _Requirements: 3.1, 3.4, 3.8, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 10.6, 22.3_

  - [ ] 5.3 Write `queries/smells/hardcoded-in-formula-run.cypher`
    - Header, severity `high`, evidence keys `value`, `neighbour_formula`
    - Vertical branch, and a horizontal branch guarded against the vertical pattern; require `kind: 'input'` and `vtype: 'n'` on the typed number and `kind: 'formula'` with equal `r1c1` on both neighbours
    - Run the golden test until `Plugs!B4` and `Plugs!G2` are found and the different-shape, vertical, horizontal and label-neighbour near-misses give nothing; run `npm test` and commit
    - _Requirements: 3.1, 3.4, 5.1, 5.2, 5.3, 5.4, 5.5, 10.6, 22.3_

  - [ ] 5.4 Write `queries/smells/range-stops-short.cypher`
    - Header, severity `high`, evidence keys `range`, `first_left_out`, `direction`
    - Stops-short branch (cell directly below the last covered cell) and starts-late branch (cell directly above the first covered cell) joined with `UNION ALL`; single-column ranges of at least 3 rows; the left-out cell must be numeric, of the same `kind`, not read by the formula, not the formula's own Cell, and not the start (or end) of a Sibling_Block; use `WHERE last.row = r.r1` rather than a pattern map that refers to another variable
    - Put the known limit (a range whose last row is blank is not checked) in the header `why`
    - Run the golden test until `Short!C1` and `Short!G1` are found and the Sibling_Block, label, different-kind and blank-gap near-misses give nothing; run `npm test` and commit
    - _Requirements: 3.1, 3.4, 6.1, 6.2, 6.3, 6.4, 6.5, 10.6, 22.3_

  - [ ] 5.5 Write `queries/smells/repeated-constant.cypher`
    - Header, severity `medium`, evidence keys `value`, `used_in`, `cells`; order cells before `collect`, require 3 or more formula Cells, set `cell` to the first id, list at most 10
    - Run the golden test until `Const!B1` is found and the two-use constant gives nothing; run `npm test` and commit
    - _Requirements: 3.1, 3.4, 7.1, 7.2, 7.3, 7.4, 10.6, 22.3_

  - [ ] 5.6 Write `queries/smells/reads-blank-or-text.cypher`
    - Header, severity `medium`, evidence keys `target`, `target_kind`; direct `READS {via: 'direct'}` to an `empty` Cell, or to a `label` Cell when the formula's `arith` is true
    - Run the golden test until `Blank!C1` and `Blank!C2` are found and the plain reference, unary minus, numbers-only formula and blank-in-range cases give nothing; run `npm test` and commit
    - _Requirements: 3.1, 3.4, 8.1, 8.2, 8.3, 8.4, 8.5, 10.6, 22.3_

  - [ ] 5.7 Write `queries/smells/circular-reference.cypher` and finish the golden test
    - Header, severity `high`, evidence key `cells`; one Finding per `scc` value, `cell` the smallest id, nothing for a Cell without `scc`
    - Remove the loaded-smells filter from `test/golden/smells.test.ts` and assert that all six smell names are loaded, so the test now requires every expected Finding and no extra one
    - Run the golden test until `Cycle!B1` and `Cycle!A5` are found and the acyclic chain gives nothing; run `npm test` and commit
    - _Requirements: 3.1, 3.4, 9.1, 9.2, 9.3, 9.4, 10.6, 10.7, 22.3_

- [ ] 6. Implement `cellar smells`
  - `src/cli/smells.ts` with `runSmellsCommand` and `formatFindings`, registered in `src/cli/index.ts` as `cellar smells <store> [--only <names...>] [--json]`
  - Check that the Store path exists before opening (error naming the path, non-zero exit, no file created); open `new NodeRunner(store, { readOnly: true })`; split `--only` on commas and spaces and reject an unknown name with a message that names it and lists the known smells, exit non-zero
  - Table mode prints tab-separated lines with the header `severity`, `smell`, `cell`, `evidence` (evidence as compact JSON) or `No findings.`; `--json` prints only `JSON.stringify(findings, null, 2)` or `[]`; exit code 0 whenever the run completes, with or without Findings; errors go to standard error and exit non-zero; the Store is never changed
  - Command check: import `samples/golden/smells.xlsx` into a Store outside the repository (for example under `/tmp`), run `cellar smells` on it in table, `--json` and `--only` modes, and confirm the output matches `smells.expected.json`; run it on a missing path and confirm no file is created
  - Run `npm test` and commit the work
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 20.9, 22.1_

- [ ] 7. Write the Answer_Key
  - Write `samples/lemonade.errors.md` in full before any demo workbook exists; the agent writes the text and never creates, edits or generates any `.xlsx` for the demo
  - Include the cell-by-cell build instructions for `lemonade-clean.xlsx` (five sheets `Assumptions`, `Revenue`, `Costs`, `P&L` and `Summary`, with the exact labels, values and filled-down formulas from Requirement 12 criteria 3 to 8, `Assumptions!B9` left blank, saved from a spreadsheet application so cached values exist), the instruction to copy it to `lemonade.xlsx` and apply the five planted errors of criterion 10 with the expected Finding for each (`P&L!D2` with `Revenue!F35` left out; `Revenue!C20`; `Revenue!E25`; the six-cell `repeated-constant` on `Costs!E2`; `Costs!B15` with target `Assumptions!B9`, which also gives `inconsistent-formula`), and the `rr-style.xlsx` layout of criterion 11
  - State that `rr-style.xlsx` is a synthetic reproduction of the published error pattern, not the authors' data, and that the user labels it so on the sheet
  - Record the expected results: no Finding for `lemonade-clean`; `range-stops-short` on `Debt!B51`, `Debt!C51`, `Debt!D51` and `Debt!E51` for `rr-style`, each with `Debt!B45` to `Debt!E45` as the first cell left out
  - State that if the user deviates from the layout, the user updates this file to match before the check in task 8
  - Commit the work
  - _Requirements: 12.1, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 12.10, 12.11, 12.12, 12.13, 12.15, 22.1_

## Manual task A (USER ONLY, NOT AN EXECUTABLE TASK)

**Build the three demo workbooks. The agent must not execute this, must not create, edit or generate any of the three files, and must not mark it complete. It has no checkbox on purpose, so it cannot be started or ticked from the task runner.**

Owner: the project owner. Run after task 7 and before task 8, and before any task that runs the Smells or Preflight against these workbooks.

1. Follow `samples/lemonade.errors.md` and build `samples/lemonade-clean.xlsx` by hand in a spreadsheet application; save it as `.xlsx` so cached values exist.
2. Copy it to `samples/lemonade.xlsx` and apply the five planted errors listed in the Answer_Key; save with cached values.
3. Build `samples/rr-style.xlsx` as one sheet named `Debt` and label it a synthetic reproduction on the sheet.
4. If you deviate from the layout, update `samples/lemonade.errors.md` to match before task 8.
5. Tell the agent when the three files are in `samples/`.

_Requirements: 12.2, 12.14, 12.15_

- [ ] 8. Import the demo stores and check the smells
  - Do not start until the user has built the three workbooks (Manual task A); never create them
  - Import them with `cellar import` into `stores/lemonade.rl`, `stores/lemonade-clean.rl` and `stores/rr-style.rl`
  - Run `cellar smells` on each and compare with the Answer_Key: `lemonade` reports every planted error; `lemonade-clean` reports none of them and no other Finding; `rr-style` reports `range-stops-short` on `Debt!B51` to `Debt!E51`
  - On a mismatch, record the discrepancy and its cause in `docs/spike-notes.md`; fix the Smell_Query, or the Answer_Key instructions for the user to apply and re-save the workbook (re-run `npm test` after any query change)
  - Add no test for this check
  - Run `npm test`, then commit the three stores (and any notes or query fix) staged by name
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 22.1_

- [ ] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Add the M3 entry to `docs/ai-use.md` (what the agent wrote and what the user changed) and commit it.
  - _Requirements: 22.1, 22.4_

- [ ] 10. Preflight foundations
  - [ ] 10.1 Define the preflight types, address helpers and report rules
    - `src/core/preflight/types.ts`: `Edit`, `Warning`, `WarningCode` (the twelve codes), `Suggestion`, `PreflightReport`, `PreflightQueries`
    - `src/core/preflight/address.ts`: `parseCellId`, `parseUsedRange`, enumeration of candidate cell ids within bounds
    - `src/core/preflight/report.ts` (stage 10): the code-to-severity table, the Verdict rule (`block` for `unknown-cell`, `invalid-formula`, `unresolved-reference`, `broken-reference` or `creates-cycle`; otherwise `review` for any `high`; otherwise `ok`), warning sort by code rank then `cell` then `message`, list caps of 50 through `takeCapped` with a fetch-one-more convention, and `truncated` as the OR of every list's flag
    - Run `npm test` and commit the work
    - _Requirements: 14.9, 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7, 15.8, 15.9, 15.10, 15.11, 22.1, 22.2_

  - [ ] 10.2 Write the Preflight_Queries and the store reader
    - `queries/preflight/` files with the standard header: `sheets`, `names`, `cells`, `neighbours`, `plugs`, `readers`, `covered`, each parameterised (`$ids`, `$frontier`, `$dirs`), matching by label and id where an id is known, with the returns listed in the design; none replaces the Traversal_Module for dependents
    - `loadPreflightQueries()` in `src/cli/query-files.ts`
    - `src/core/preflight/store.ts`: reads sheets, names and cell state through the Runner, sending lists longer than 2,000 ids in chunks of 2,000
    - Prove each query by running it with `cellar query` on a Store outside the repository, imported from a small golden workbook
    - Run `npm test` and commit the work
    - _Requirements: 14.8, 14.10, 14.11, 22.3_

- [ ] 11. Preflight validation stages
  - [ ] 11.1 Implement stages 0 to 2 and the entry point
    - `src/core/preflight/validate.ts`: build one `createResolver` from the Store's sheets, used ranges and names; `unknown-cell`, `invalid-formula` (unbalanced parentheses or empty formula after removing one leading `=`), `unresolved-reference` naming the missing sheet or name, and `broken-reference` for `#REF!`; every matching condition for an edit adds a Warning; a blank address inside the used range is accepted; for a valid edit, a 3D, external, table, spill or dynamic construct adds one `untraceable-formula` Warning (severity `medium`) naming the construct, and is not a validity error
    - `src/core/preflight/index.ts`: `preflightEdits(runner, queries, edits)` runs the stages for valid edits only, keeps the Warnings of invalid edits, and finishes with `report.ts`; the report holds no timestamps or random values
    - Run `npm test` and commit the work
    - _Requirements: 14.9, 14.10, 15.11, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.11, 22.2_

  - [ ] 11.2 Create the preflight fixtures and the validation tests
    - `test/preflight/fixtures.ts`: small in-memory SheetJS workbooks loaded with `Database.open(':memory:')`, creating no files
    - `test/preflight/preflight.test.ts`: one test each for `unknown-cell` (edit `Nope!A1` value 1), `invalid-formula` (`=SUM(A1:A3`), `unresolved-reference` (`=Missing+1` and `=Nope!A1`) and `broken-reference` (`=#REF!+1`), and `untraceable-formula` (`=INDIRECT("A1")`, verdict stays `ok`)
    - **Property 20: Validity checks name the problem**
    - **Validates: Requirements 16.1, 16.2, 16.3, 16.4, 16.5, 16.11**
    - Run `npm test` and commit the work
    - _Requirements: 18.1, 18.3, 18.5, 22.5_

- [ ] 12. Preflight changes and plugs
  - [ ] 12.1 Implement stages 3 to 5
    - `src/core/preflight/blast.ts`: `changes` from `impactBfs` over the valid edited cells (cell count, `is_output` ids, largest step count, 0 when no dependents); `formula-to-value` on a value edit of a `formula` Cell
    - `src/core/preflight/plugs.ts`: impact set of valid edited ids plus dependents, `plugs.cypher` in chunks, drop plugs that are themselves edited, one `plug-will-not-update` Warning per plug with a message that gives the plug's value and the neighbour's formula
    - Wire both into `preflightEdits`
    - Run `npm test` and commit the work
    - _Requirements: 14.11, 16.8, 16.9, 16.10, 17.1, 17.8, 22.2_

  - [ ] 12.2 Write the changes, plug and verdict tests
    - Tests for `formula-to-value` (run `B1:B6` of `=A1`, value edit on `B3`) and `plug-will-not-update` (same run with `B4` typed, value edit on `A3`), each also asserting `changes`
    - Verdict `block` test: one valid edit and one invalid edit together, checking both Edits' results
    - Verdict `review` test: the plug case
    - **Property 14: An invalid Edit does not hide or add other Edits' results**
    - **Property 15: Changes equal the Store's dependents of the valid edited cells**
    - **Property 16: Every plug beside an impacted formula of the same shape is reported, and nothing else**
    - **Validates: Requirements 15.2, 15.3, 16.6, 16.7, 16.8, 16.9, 16.10, 17.1**
    - Run `npm test` and commit the work
    - _Requirements: 18.1, 18.2, 22.5_

- [ ] 13. Preflight runs and cycles
  - [ ] 13.1 Implement stages 6 and 7
    - `src/core/preflight/runs.ts`: for each valid formula edit on a `formula` Cell compute the new R1C1 form with `toR1C1`, read the four gap-0 neighbours with `neighbours.cypher`, use each neighbour's effective form (new if also edited by a formula, none if edited by a value), emit `breaks-run` (severity `high`, `run` as the bounding range of the Run, `apply-to-run` suggestion listing every Cell of the Run including the edited Cell, in id order) or `fixes-run` (severity `info`, no suggestion); walk the full Run before capping
    - `src/core/preflight/cycles.ts`: for each valid formula edit compute the new reads (direct cells, populated cells of each range through `covered.cypher`, name targets, itself when inside a range) and search the dependents direction with the overlay `readers_G'(n)` from the design; add `creates-cycle` when the search reaches the edited Cell, so two edits that close a loop together both get the Warning
    - Wire both into `preflightEdits`; run `npm test` and commit the work
    - _Requirements: 17.2, 17.3, 17.4, 17.7, 17.8, 22.2_

  - [ ] 13.2 Write the run and cycle tests
    - Tests for `breaks-run` (formula edit `B3` `=A4` in the run; assert the `apply-to-run` suggestion), `fixes-run` (a run with an odd `B3` edited to match) and `creates-cycle` (`B1 =A1` with edit `A1 =B1`, and a second case with both cells edited)
    - **Property 17: Runs are broken or fixed according to the neighbours' agreement**
    - **Property 18: Edits that close a loop, alone or together, give creates-cycle**
    - **Validates: Requirements 17.2, 17.3, 17.4, 17.7**
    - Run `npm test` and commit the work
    - _Requirements: 18.1, 22.5_

- [ ] 14. Preflight range and read checks
  - [ ] 14.1 Implement stages 8 and 9
    - `src/core/preflight/ranges.ts`: resolve the old and new formulas, compare range bounds, emit `range-changes` (severity `medium`) with `stops_counted` and `starts_counted` from `covered.cypher` over enumerated ids, stopping once more than 50 are found for a list; a range that appears or disappears with no counterpart gives no Warning
    - `src/core/preflight/reads.ts`: new direct cell references checked with `cells.cypher`; `reads-blank-or-text` (severity `medium`) for a blank target inside the used range or with a Cell node, and for a `label` target when `hasInfixArithmetic` is true; one Warning per offending target
    - Wire both into `preflightEdits`; run `npm test` and commit the work
    - _Requirements: 17.5, 17.6, 17.8, 22.2_

  - [ ] 14.2 Write the range, read, ok-verdict and unchanged-store tests
    - Tests for `range-changes` (`T1 =SUM(A1:A5)` edited to `=SUM(A1:A3)`, asserting the two cells that stop being counted) and `reads-blank-or-text` (edit to `=A1*Z9` with `Z9` blank inside the used range)
    - Verdict `ok` test: a value edit with dependents and no plug
    - One assertion that the Store's node count, relationship count and a digest of every Cell's properties are the same before and after Preflight runs
    - **Property 13: Preflight never changes the Store**
    - **Property 19: Range and read warnings describe exactly the changed ranges and new references**
    - **Validates: Requirements 14.8, 15.4, 17.5, 17.6, 18.4**
    - Run `npm test` and confirm the file now holds exactly fifteen tests; commit the work
    - _Requirements: 18.1, 18.2, 18.4, 18.5, 22.5_

- [ ] 15. Implement `cellar preflight`
  - `src/cli/preflight.ts` with `runPreflightCommand` and edit-argument parsing, registered in `src/cli/index.ts`
  - Accept `--cell <id>` with exactly one of `--formula "<formula>"` or `--value <number>`, or `--edits <path>` naming JSON of the form `{"edits": [{"cell": "...", "formula": "..."}, {"cell": "...", "value": 0.07}]}`; error and non-zero exit for `--edits` combined with `--cell`, `--formula` or `--value`, an edit with both or neither of `formula` and `value`, `--cell` without exactly one of them, a non-numeric `--value`, an empty edits list or two edits for the same cell
  - Check that the Store path exists before opening (error naming the path, non-zero exit, no file created); open read-only; load the preflight queries; print `JSON.stringify(report, null, 2)`; exit code 0 for every Verdict
  - Command check: run it twice on the same Store and edits and confirm identical output; with a Store whose edit reaches more than 50 outputs or cells confirm the lists are capped at 50 and `truncated` is true, and that a list of exactly 50 gives `truncated: false`; on `stores/lemonade.rl` run `--cell Assumptions!B3 --value 5` and confirm Verdict `review` with `plug-will-not-update` on `Revenue!C20`
  - Run `npm test` and commit the work
  - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 15.6, 15.7, 15.8, 15.9, 15.11, 22.1_

- [ ] 16. Cellar MCP server
  - [ ] 16.1 Add the MCP dependencies and the explain helpers
    - Add `@modelcontextprotocol/sdk` (1.x) and `zod` to `package.json` and install; no API key is needed
    - `src/core/explain.ts`: `explainCell(runner, cell, maxSteps)` (precedents from `traceBfs` with `steps <= maxSteps`, capped at 100 with `takeCapped`, plus the one-line derivation naming the formula, the cached value and up to 5 direct precedents with their row and column labels) and `blastRadius(runner, cells)` (dependents from `impactBfs`, outputs, first 50 rows nearest first); both throw `CellNotFoundError(id)` for an absent id; neither uses `impact.cypher`
    - Run `npm test` and commit `package.json`, `package-lock.json` and the new file
    - _Requirements: 19.8, 19.9, 20.1, 20.2, 20.3, 20.12, 20.13, 20.15, 22.2_

  - [ ] 16.2 Implement the MCP server
    - `src/mcp/server.ts` exports `startMcpServer(store)`: load the smell and preflight queries once, open `new NodeRunner(store, { readOnly: true })` inside each tool call and keep no connection between calls (so a re-import is seen by the next call), redirect `console.log` and `console.info` to `console.error`, create `McpServer` and register exactly the four tools with `registerTool`, connect `StdioServerTransport`
    - Tool input schemas and results exactly as in the design: `explain_cell` (`cell`, `max_steps` default 6), `blast_radius` (`cells`), `find_smells` (`only`, `min_severity`; validate `only` against the loaded smell names; apply `filterFindings`, then `sortFindings`; fetch 101 and trim to 100 with `truncated`), `preflight_edit` (`edits` with the exactly-one-of-formula-or-value check, at least one edit, no duplicate cells)
    - Each description is written as an instruction to the agent saying when to call the tool; the `preflight_edit` description states the Agent_Contract; results are JSON text content
    - Wrap every handler so any thrown error becomes `{ isError: true, content: [{ type: 'text', text: message }] }` that names the problem, with the stack on standard error, and the server keeps running
    - Run `npm test` and commit the work
    - _Requirements: 19.1, 19.2, 19.3, 19.5, 19.7, 19.8, 19.9, 19.10, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8, 20.9, 20.10, 20.11, 20.12, 20.13, 20.14, 20.15, 22.3_

  - [ ] 16.3 Add `cellar mcp` and run the command checks
    - `src/cli/mcp.ts` and its registration in `src/cli/index.ts`: `cellar mcp <store>` checks that the path exists (error to standard error, non-zero exit, no file created), then calls `startMcpServer`; unlike the other commands it does not call `process.exit(0)` after starting and exits when the transport closes
    - Run `npm run build`; with a scripted stdio session against `stores/lemonade.rl` confirm that only protocol messages reach standard output, that each of the four tools answers, that a missing cell id and an unknown smell name return a tool error naming the problem and the next call still succeeds, and that a call made after re-importing `lemonade.xlsx` to the same path answers from the new Store; the cap and `truncated` rules are covered by `takeCapped` and not re-checked here, because lemonade has too few findings to reach a cap
    - Start `relate serve --mcp stdio --database ./stores/lemonade.rl --read-only` with stdin held open, then run `cellar smells` and call each Cellar tool, and confirm they answer without error
    - Run `npm test` and commit the work
    - _Requirements: 19.1, 19.3, 19.4, 19.6, 19.7, 20.10, 20.12, 20.13, 20.14, 22.1_

- [ ] 17. MCP registration and skill file
  - [ ] 17.1 Write `.mcp.json`
    - A server `cellar` that runs `node dist/cli/index.js mcp ./stores/lemonade.rl` and a server `relate` that runs `relate serve --mcp stdio --database ./stores/lemonade.rl --read-only`; no `env` block, no secrets, no API keys
    - Do not touch any file under `.kiro/settings/`
    - Run `npm test` and commit `.mcp.json`
    - _Requirements: 21.1, 21.2, 21.3, 22.1_

  - [ ] 17.2 Write the skill file
    - `.claude/skills/cellar/SKILL.md` with front matter `name: cellar` and a `description` that says to use it when reading, auditing or editing Excel workbooks
    - Body: import the workbook (`node dist/cli/index.js import <file> -o stores/<name>.rl`, re-run after any change; every command is written as `node dist/cli/index.js <command>`, never `npx cellar`, which resolves to an unrelated npm package); call `explain_cell` to answer why a cell has its value; call `preflight_edit` before any edit with every cell to change, with `block` meaning do not write and `review` meaning show the Warnings, offer the `apply-to-run` suggestion and ask first; after writing, re-import and call `find_smells`; Cellar is read-only and the agent applies edits with its own tools; Cellar checks structure, not business logic, and no Findings does not mean the workbook is correct
    - Run `npm test` and commit the file
    - _Requirements: 21.4, 21.5, 21.6, 21.7, 21.8, 22.1_

- [ ] 18. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Add the M4 entry to `docs/ai-use.md` (what the agent wrote and what the user changed) and commit it.
  - _Requirements: 22.1, 22.4, 22.6_

## Manual task B (USER ONLY, NOT AN EXECUTABLE TASK)

**Requirement 23 demo check. The agent must not execute this and must not mark it complete. It has no checkbox on purpose, so it cannot be started or ticked from the task runner.**

Owner: the project owner. Run after task 18.

1. Run `npm run build`, then connect the Cellar MCP server and the Relate MCP server to an agent through `.mcp.json`.
2. On `stores/lemonade.rl`, ask the agent to explain a total with `explain_cell`.
3. Ask the agent to run `find_smells`.
4. Ask the agent to change `Assumptions!B3` to the value 5, which reaches the plug at `Revenue!C20`.
5. Confirm `preflight_edit` returns Verdict `review` with a `plug-will-not-update` Warning, and that the agent shows the Warnings before writing.

_Requirements: 23.1, 23.2, 23.3, 23.4_

## Notes

- Tests are limited to `test/golden/smells.test.ts` and the sixteen tests of `test/preflight/preflight.test.ts` (twelve Warning codes, three Verdicts and one unchanged-Store assertion). They are required, not optional.
- The Correctness Properties in the design have no tests of their own. They are checked by the golden test, the preflight tests and the command checks written into the tasks.
- The agent never creates the three demo workbooks, never marks Manual task A or Manual task B complete, and never edits `.kiro/settings/`.
- Regenerated stores are committed only after every committed store has been re-imported and verified (task 2.2).
- Each task ends with a commit staged by file name, and the commit exists before the task is marked complete.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["3.2"] },
    { "id": 5, "tasks": ["4.1"] },
    { "id": 6, "tasks": ["4.2"] },
    { "id": 7, "tasks": ["5.1"] },
    { "id": 8, "tasks": ["5.2"] },
    { "id": 9, "tasks": ["5.3"] },
    { "id": 10, "tasks": ["5.4"] },
    { "id": 11, "tasks": ["5.5"] },
    { "id": 12, "tasks": ["5.6"] },
    { "id": 13, "tasks": ["5.7"] },
    { "id": 14, "tasks": ["6"] },
    { "id": 15, "tasks": ["7"] },
    { "id": 16, "tasks": ["8"] },
    { "id": 17, "tasks": ["9"] },
    { "id": 18, "tasks": ["10.1"] },
    { "id": 19, "tasks": ["10.2"] },
    { "id": 20, "tasks": ["11.1"] },
    { "id": 21, "tasks": ["11.2"] },
    { "id": 22, "tasks": ["12.1"] },
    { "id": 23, "tasks": ["12.2"] },
    { "id": 24, "tasks": ["13.1"] },
    { "id": 25, "tasks": ["13.2"] },
    { "id": 26, "tasks": ["14.1"] },
    { "id": 27, "tasks": ["14.2"] },
    { "id": 28, "tasks": ["15"] },
    { "id": 29, "tasks": ["16.1"] },
    { "id": 30, "tasks": ["16.2"] },
    { "id": 31, "tasks": ["16.3"] },
    { "id": 32, "tasks": ["17.1"] },
    { "id": 33, "tasks": ["17.2"] },
    { "id": 34, "tasks": ["18"] }
  ]
}
```
