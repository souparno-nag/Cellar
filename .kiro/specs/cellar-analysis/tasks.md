# Implementation Plan: Cellar Analysis

## Overview

Implements milestones M3 and M4 in this order: shared traversal and the `arith` flag, query plumbing, the smells golden workbook (before the queries), the six smell queries, `cellar smells`, the user's manual authoring of the demo workbooks, the smell check on those workbooks, preflight (checks 1 to 8, then the command), the MCP server, `.mcp.json` and the skill, a final checkpoint, and the user's manual agent check.

Conventions that apply to every task:
- Each task ends with its work committed (imperative subject, files staged by name). `npm test` and `npm run build` pass before each commit. A task is not marked complete until the commit exists.
- Only these tests are written: the smells golden workbook (Req 11) and the preflight tests (Req 17: one per warning code, one per verdict). They are required by the requirements, so they carry no `*` marker. No other tests are written. Checks of the MCP server, the demo stores and concurrency are run by hand or with a throwaway script that is deleted afterwards, and are recorded in `docs/spike-notes.md`.
- Files under `src/core` import no Node built-ins and no `@relate/*` package (Req 21.3).
- Every new `.cypher` file starts with the header (`name`, `title`, `why`, `severity`, `params`), passes values as parameters and matches nodes by label and id.
- Do not change the importer, the Resolver, the Tokenizer, the Deriver or the schema, except for `arith` in task 2. Do not touch `.kiro/settings/`.
- If the build guide and a rule in this spec disagree, stop and ask.

## Tasks

- [ ] 1. Move the traversal into core
  - `git mv src/cli/bfs-fallback.ts src/core/traversal.ts`; add the optional `{ maxSteps?: number }` argument to `traceBfs` (stop after that many levels); change the imports in `src/cli/trace.ts` and `src/cli/impact.ts`
  - Check the file imports only `../core/runner`-level types (fix the relative import path after the move) and no Node built-ins
  - Run `trace` and `impact` on `stores/budget.rl` before and after the move and confirm the output is identical; run `npm test`
  - Commit the work
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.6_

- [ ] 2. Add the `arith` flag
  - [ ] 2.1 Compute and store `arith`
    - Add `src/core/formula/arith.ts` with `usesArithmetic(tokens)`; call it in `src/core/graph.ts` for formula cells only; add `arith?: boolean` to `CellNodeRow`
    - Confirm `npm test` passes with no edit to any `expected.json`
    - Commit the work
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7_
  - [ ] 2.2 Re-import the committed stores
    - `npm run build`, then re-import `samples/budget.xlsx` and `samples/edge-cases.xlsx` with `node dist/cli/index.js import <file> -o stores/<name>.rl`
    - Check with `relate query -d stores/budget.rl --read-only "MATCH (c:Cell {kind: 'formula'}) RETURN c.id, c.arith LIMIT 5"` that `arith` is present, and that counts are unchanged from the import summary before the change
    - Commit the two stores
    - _Requirements: 1.6_

- [ ] 3. Query plumbing
  - [ ] 3.1 Query file type and loader
    - `src/core/queries.ts`: `QueryFile`, `Severity`, `SEVERITY_ORDER`, `parseQueryFile` (throws when a header field is missing or `name` differs from the file name)
    - `src/cli/query-files.ts`: `loadQueryFiles('smells' | 'preflight')` reading `queries/<dir>/*.cypher`, reusing `splitStatements` where a file holds more than one statement
    - Commit the work
    - _Requirements: 3.2, 3.10_
  - [ ] 3.2 Smell runner
    - `src/core/smells.ts`: `runSmells`, `UnknownSmellError`, the params table (`repeated-constant: { min_uses: 3 }`), the column check, the severity filter and the sort (severity, cell, smell)
    - Commit the work
    - _Requirements: 3.4, 3.5, 3.8, 3.9, 10.3_

- [ ] 4. Smells golden workbook
  - [ ] 4.1 Write the workbook and its expected file
    - Extend `scripts/make-golden.ts` with workbook 10, `smells`, laid out as in the design's "Smells_Golden layout" table: sheets `Inconsistent`, `Hardcoded`, `Ranges`, `Constants`, `BlankText`, `Cycles`, every Planted_Example and every Near_Miss listed there, with cached values on every formula
    - Write `samples/golden/smells.expected.json` by hand from the layout (graph counts, key edges, `findings`, `absentFindings`), not from importer output; fix the exact cell addresses in the script and use the same ones in the file
    - Run the script; the nine existing workbooks and their expected files must come out unchanged (`git status` shows only the two new files)
    - Commit the work
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.7_
  - [ ] 4.2 Wire the golden tests
    - Add `it('smells', ...)` to `test/golden/golden.test.ts` and `test/golden/store.test.ts`
    - In `store.test.ts`, when `expected.findings` exists: load the real files with `loadQueryFiles('smells')`, run `runSmells` on the in-memory Store, and compare the sorted `(smell, cell)` pairs with `findings`, restricted to the smells whose file exists so far, and assert no pair of `absentFindings` appears
    - Run `npm test`; the graph part must pass now
    - Commit the work
    - _Requirements: 11.5, 11.6_

- [ ] 5. Smell queries (each proven on Smells_Golden before commit)
  - [ ] 5.1 `circular-reference`
    - Write `queries/smells/circular-reference.cypher`; run the golden test; the Cycles planted example is found and the running-total column is not
    - Commit the work
    - _Requirements: 3.1 to 3.8, 9.1, 9.2, 9.3_
  - [ ] 5.2 `reads-blank-or-text`
    - Write the file; confirm Relate accepts `arith: true` in the node pattern; the BlankText planted examples are found and the near-misses are not
    - Commit the work
    - _Requirements: 3.1 to 3.8, 8.1 to 8.4_
  - [ ] 5.3 `repeated-constant`
    - Write the file with `$min_uses`; confirm `ORDER BY` before `collect` gives ascending ids; the Constants planted example is found and the two-use constant and the `ROUND` digits are not
    - Commit the work
    - _Requirements: 3.1 to 3.8, 7.1 to 7.4_
  - [ ] 5.4 `inconsistent-formula`
    - Write the file with the DOWN and RIGHT versions joined by `UNION`; confirm `UNION` with a map column works (otherwise two statements); both planted examples are found and both near-misses are not
    - Commit the work
    - _Requirements: 3.1 to 3.8, 3.7, 4.1 to 4.5_
  - [ ] 5.5 `hardcoded-in-formula-run`
    - Write the file with both axes; both planted examples are found and both near-misses are not
    - Commit the work
    - _Requirements: 3.1 to 3.8, 3.7, 5.1 to 5.4_
  - [ ] 5.6 `range-stops-short`
    - Write the file with the stops-short and starts-late variants, the self exclusion, the stacked-aggregate exclusion and the sibling exclusion; confirm Relate accepts `-[:RIGHT|DOWN {gap: 0}]-` and `NOT EXISTS { ... }` with bound variables, and rewrite the form if it is refused
    - Both planted examples are found; all six near-misses are not; the findings test now covers all six smells, so change the restriction in `store.test.ts` to assert that all six files exist
    - Record any rewritten Cypher form in `docs/spike-notes.md`
    - Commit the work
    - _Requirements: 3.1 to 3.8, 6.1 to 6.7, 11.5_

- [ ] 6. `cellar smells`
  - `src/cli/smells.ts` (`runSmellsCommand`, `formatFindings`) and the commander entry in `src/cli/index.ts`: `<store>`, `--only`, `--json`
  - Check by hand on `stores/budget.rl` and `stores/edge-cases.rl`: table output, `--json` is valid JSON with nothing else on stdout, `--only no-such` lists the known names and exits 1, a missing store path exits 1 and creates no file
  - Commit the work
  - _Requirements: 10.1 to 10.7_

- [ ] 7. MANUAL (USER ONLY, NOT AN EXECUTABLE TASK): author the demo workbooks
  - The agent does not create or edit these files. Use Excel, LibreOffice Calc or Google Sheets exported as `.xlsx`, so cached values are saved. Plan on about an hour. Type formulas exactly as written; "fill down to row N" means copy the cell down so each row gets its own relative references.
  - Typing note: month labels are text such as `Month 1`. Do not type dates. Sheet names are `Assumptions`, `Revenue`, `Costs`, `P&L`, `Summary`.
  - _Requirements: 12.1 to 12.6, 12.8_
  - [ ] 7.1 Build `samples/lemonade-clean.xlsx` first (no errors)
    - **Assumptions** (label in A, value in B). A1 `Lemonade Co. assumptions`. Then A2 to A15 and B2 to B15:

      | Row | A (label) | B (value) |
      |---|---|---|
      | 2 | Monthly growth in cups | 0.02 |
      | 3 | Price per cup | 3.5 |
      | 4 | Unit cost per cup | 1.2 |
      | 5 | Tax rate | 0.25 |
      | 6 | Opening cups per month, Classic | 1000 |
      | 7 | Opening cups per month, Pink | 600 |
      | 8 | Opening cups per month, Mint | 400 |
      | 9 | Wages per month | 3200 |
      | 10 | Rent per month | 1500 |
      | 11 | Marketing per month | 400 |
      | 12 | Delivery cost per cup | 0.15 |
      | 13 | Utilities per month | 220 |
      | 14 | Insurance per month | 150 |
      | 15 | Other costs per month | 300 |

    - **Revenue**. A1 `Revenue by month`. Row 4 headers: A4 `Month`, B4 `Classic cups`, C4 `Pink cups`, D4 `Mint cups`, E4 `Total cups`, F4 `Classic revenue`, G4 `Pink revenue`, H4 `Mint revenue`, I4 `Total revenue`. A5 to A40: `Month 1` to `Month 36` (type `Month 1` and fill down).
      - B5 `=Assumptions!B6`, C5 `=Assumptions!B7`, D5 `=Assumptions!B8` (row 5 only).
      - B6 `=B5*(1+Assumptions!$B$2)`; copy B6 across to C6 and D6; then fill B6:D6 down to row 40.
      - E5 `=SUM(B5:D5)`, fill down to row 40.
      - F5 `=B5*Assumptions!$B$3`; copy across to G5 and H5 (G5 must read `=C5*Assumptions!$B$3`, H5 `=D5*Assumptions!$B$3`); fill F5:H5 down to row 40.
      - I5 `=SUM(F5:H5)`, fill down to row 40.
    - **Costs**. A1 `Costs by month`. Row 4 headers: A4 `Month`, B4 `Cost of cups`, C4 `Wages`, D4 `Rent`, E4 `Marketing`, F4 `Utilities`, G4 `Insurance`, H4 `Other`, I4 `Total costs`. A5 to A40: `Month 1` to `Month 36`.
      - B5 `=Revenue!E5*Assumptions!$B$4`
      - C5 `=Assumptions!$B$9`, D5 `=Assumptions!$B$10`, E5 `=Assumptions!$B$11`, F5 `=Assumptions!$B$13`, G5 `=Assumptions!$B$14`, H5 `=Assumptions!$B$15`
      - I5 `=SUM(B5:H5)`
      - Fill B5:I5 down to row 40.
    - **P&L**. A1 `Profit and loss (annual)`. Row 4: A4 `Line`, B4 `FY2025`, C4 `FY2026`, D4 `FY2027` (text). Type these cells; each line has one formula per year, typed in B, C and D:

      | Row | A | B | C | D |
      |---|---|---|---|---|
      | 5 | Classic revenue | `=SUM(Revenue!F5:F16)` | `=SUM(Revenue!F17:F28)` | `=SUM(Revenue!F29:F40)` |
      | 6 | Pink revenue | `=SUM(Revenue!G5:G16)` | `=SUM(Revenue!G17:G28)` | `=SUM(Revenue!G29:G40)` |
      | 7 | Mint revenue | `=SUM(Revenue!H5:H16)` | `=SUM(Revenue!H17:H28)` | `=SUM(Revenue!H29:H40)` |
      | 8 | Total revenue | `=SUM(B5:B7)` | `=SUM(C5:C7)` | `=SUM(D5:D7)` |
      | 12 | Operating costs | (label only, no numbers) | | |
      | 13 | Cost of cups | `=SUM(Costs!B5:B16)` | `=SUM(Costs!B17:B28)` | `=SUM(Costs!B29:B40)` |
      | 14 | Wages | `=SUM(Costs!C5:C16)` | `=SUM(Costs!C17:C28)` | `=SUM(Costs!C29:C40)` |
      | 15 | Rent | `=SUM(Costs!D5:D16)` | `=SUM(Costs!D17:D28)` | `=SUM(Costs!D29:D40)` |
      | 16 | Marketing | `=SUM(Costs!E5:E16)` | `=SUM(Costs!E17:E28)` | `=SUM(Costs!E29:E40)` |
      | 17 | Utilities | `=SUM(Costs!F5:F16)` | `=SUM(Costs!F17:F28)` | `=SUM(Costs!F29:F40)` |
      | 18 | Insurance | `=SUM(Costs!G5:G16)` | `=SUM(Costs!G17:G28)` | `=SUM(Costs!G29:G40)` |
      | 19 | Other | `=SUM(Costs!H5:H16)` | `=SUM(Costs!H17:H28)` | `=SUM(Costs!H29:H40)` |
      | 20 | Total operating costs | `=SUM(B13:B19)` | `=SUM(C13:C19)` | `=SUM(D13:D19)` |
      | 22 | Profit before tax | `=B8-B20` | `=C8-C20` | `=D8-D20` |
      | 23 | Tax | `=B22*Assumptions!$B$5` | `=C22*Assumptions!$B$5` | `=D22*Assumptions!$B$5` |
      | 24 | Net profit | `=B22-B23` | `=C22-C23` | `=D22-D23` |

      Rows 9 to 11 and 21 stay empty.
    - **Summary**. A1 `Summary`. Row 3: A3 `Metric`, B3 `FY2025`, C3 `FY2026`, D3 `FY2027` (text).

      | Row | A | B | C | D |
      |---|---|---|---|---|
      | 4 | Total revenue | `='P&L'!B8` | `='P&L'!C8` | `='P&L'!D8` |
      | 5 | Net profit | `='P&L'!B24` | `='P&L'!C24` | `='P&L'!D24` |
      | 6 | Tax cross-check | `='P&L'!B22*Assumptions!$B$5` | `='P&L'!C22*Assumptions!$B$5` | `='P&L'!D22*Assumptions!$B$5` |
      | 7 | Cups sold | `=SUM(Revenue!E5:E16)` | `=SUM(Revenue!E17:E28)` | `=SUM(Revenue!E29:E40)` |
      | 8 | Profit per cup | `=B5/B7` | `=C5/C7` | `=D5/D7` |
      | 10 | Delivery cost estimate | `=B7*Assumptions!B12` | (empty) | (empty) |

    - Check: about 640 formula cells; no error values (`#REF!`, `#DIV/0!`) anywhere. Save as `samples/lemonade-clean.xlsx`.
  - [ ] 7.2 Plant the five errors and save as `samples/lemonade.xlsx`
    - Open `lemonade-clean.xlsx`, use Save As `samples/lemonade.xlsx`, and make exactly these five changes. Change nothing else.

      | # | Cell | Clean content | Type this instead |
      |---|---|---|---|
      | 1 | `P&L!C20` | `=SUM(C13:C19)` | `=SUM(C13:C16)` |
      | 2 | `Revenue!C20` | `=C19*(1+Assumptions!$B$2)` | the number `800` (no formula) |
      | 3 | `Costs!B25` | `=Revenue!E25*Assumptions!$B$4` | `=Revenue!E24*Assumptions!$B$4` |
      | 4 | `P&L!B23`, `P&L!C23`, `P&L!D23` | `=B22*Assumptions!$B$5` (and C, D) | `=B22*0.25`, `=C22*0.25`, `=D22*0.25` |
      | 4 | `Summary!B6`, `Summary!C6`, `Summary!D6` | `='P&L'!B22*Assumptions!$B$5` (and C, D) | `='P&L'!B22*0.25`, `='P&L'!C22*0.25`, `='P&L'!D22*0.25` |
      | 5 | `Assumptions!B12` | `0.15` | delete the cell content, leave it empty (keep the label in A12) |

    - Save so cached values are written (in LibreOffice: Save as Excel 2007-365; in Excel: Save). The `Summary!B10` value will show `0`.
  - [ ] 7.3 Write the answer key `samples/lemonade.errors.md`
    - Paste this and keep it up to date if you change a cell:

      ```markdown
      # lemonade.xlsx answer key

      Five errors are planted. `lemonade-clean.xlsx` is the same workbook without them.
      `cellar smells stores/lemonade.rl` must report every row below, and
      `cellar smells stores/lemonade-clean.rl` must report none of them.

      | # | Cell | Clean | Planted | Smell (cell) | Also reported by |
      |---|---|---|---|---|---|
      | 1 | P&L!C20 | =SUM(C13:C19) | =SUM(C13:C16), stops three rows short | range-stops-short (P&L!C20, first left out P&L!C17) | inconsistent-formula (P&L!C20, axis row) |
      | 2 | Revenue!C20 | =C19*(1+Assumptions!$B$2) | typed 800 | hardcoded-in-formula-run (Revenue!C20, reported once for axis col and once for axis row) | none |
      | 3 | Costs!B25 | =Revenue!E25*Assumptions!$B$4 | =Revenue!E24*Assumptions!$B$4, wrong row | inconsistent-formula (Costs!B25, axis col) | none |
      | 4 | P&L!B23:D23, Summary!B6:D6 | rate read from Assumptions!$B$5 | 0.25 typed into six formulas | repeated-constant (P&L!B23, used in 6) | none |
      | 5 | Summary!B10 | Assumptions!B12 = 0.15 | Assumptions!B12 blank | reads-blank-or-text (Summary!B10, target Assumptions!B12) | none |
      ```
  - [ ] 7.4 Build `samples/rr-style.xlsx`
    - One sheet named `RR`. A1 `Synthetic reproduction of the Reinhart-Rogoff averaging error pattern. Not their data.` A2 `Made-up GDP growth by debt-to-GDP category. The averages stop at row 44; the data runs to row 49.`
    - Row 29: A29 `Country`, B29 `Below 30%`, C29 `30 to 60%`, D29 `60 to 90%`, E29 `Above 90%` (text).
    - Rows 30 to 49, typed as numbers (no blanks):

      | Row | Country | B | C | D | E |
      |---|---|---|---|---|---|
      | 30 | Finland | 3.1 | 2.7 | 2.4 | 1.9 |
      | 31 | France | 3.0 | 2.6 | 2.1 | 1.5 |
      | 32 | Germany | 3.4 | 2.9 | 2.2 | 1.1 |
      | 33 | Greece | 3.8 | 3.0 | 1.6 | -0.4 |
      | 34 | Ireland | 4.9 | 4.1 | 3.0 | 2.3 |
      | 35 | Italy | 3.6 | 2.4 | 1.7 | 0.8 |
      | 36 | Japan | 4.2 | 3.2 | 2.5 | 0.7 |
      | 37 | Netherlands | 3.3 | 2.8 | 2.3 | 1.8 |
      | 38 | New Zealand | 3.2 | 2.9 | 2.6 | 2.0 |
      | 39 | Norway | 3.0 | 3.1 | 2.8 | 2.2 |
      | 40 | Portugal | 3.9 | 2.7 | 1.8 | 0.9 |
      | 41 | Spain | 3.5 | 2.6 | 1.9 | 1.2 |
      | 42 | Sweden | 3.4 | 2.9 | 2.5 | 1.7 |
      | 43 | UK | 2.8 | 2.4 | 2.0 | 1.6 |
      | 44 | US | 3.5 | 3.1 | 2.2 | -1.8 |
      | 45 | Australia | 3.8 | 3.3 | 2.9 | 3.4 |
      | 46 | Austria | 3.0 | 2.8 | 2.4 | 2.6 |
      | 47 | Belgium | 3.2 | 2.7 | 2.1 | 2.9 |
      | 48 | Canada | 3.7 | 3.3 | 2.6 | 3.0 |
      | 49 | Denmark | 3.1 | 2.9 | 2.7 | 2.8 |

    - Row 51: A51 `Average (rows 30 to 44 only)`, B51 `=AVERAGE(B30:B44)`, then copy across to C51, D51 and E51. Row 50 stays empty.
    - Save as `samples/rr-style.xlsx` with cached values.
  - Tell the agent when the three `.xlsx` files and the answer key are in `samples/`.

- [ ] 8. Check smells on the demo workbooks
  - Build, then import: `node dist/cli/index.js import samples/lemonade.xlsx -o stores/lemonade.rl`, the same for `lemonade-clean` and `rr-style`; check the import summaries show no parse failures and counts near the expected sizes (about 640 formulas for lemonade)
  - Run `cellar smells` on each store and compare with `samples/lemonade.errors.md`: every row of the key is reported on its cell by its smell (and secondary smells where the key lists them); `lemonade-clean` reports none of the key's errors; `rr-style` reports `range-stops-short` on `RR!B51` to `RR!E51`
  - Print every finding on `lemonade-clean.rl` and every finding on `lemonade.rl` that is not in the key, and record them in `docs/spike-notes.md` with the commands and the dates, so the user can judge each one. The target is zero findings on the clean twin
  - If a planted error is missed or the clean twin is flagged, fix the smell file, add the matching Near_Miss or Planted_Example to Smells_Golden first, prove the fix there, and rerun. Do not change the importer or the workbooks. If the fix changes a rule in this spec, stop and ask
  - Commit the three workbooks, `samples/lemonade.errors.md`, the three stores and the notes
  - _Requirements: 12.7, 13.1 to 13.6_

- [ ] 9. Checkpoint: smells
  - Run `npm test` and `npm run build`; run `cellar smells` on all three demo stores once more; append an entry to `docs/ai-use.md` (what the agent wrote, what the user authored)
  - Commit the work
  - _Requirements: 21.1, 21.7_

- [ ] 10. Preflight
  - [ ] 10.1 Pipeline skeleton, validation and verdict
    - `src/core/preflight.ts`: `Edit`, `Warning`, `PreflightReport`, `PreflightInputError`, input normalisation (max 50, exactly one of `formula` or `value`), the report builder (sorting, cap of 100, `truncated`) and the verdict rule
    - `queries/preflight/world-sheets.cypher`, `world-names.cypher`, `cells-info.cypher`; build the `ResolverWorkbook` from the Store (parse `used_range` text such as `A1:D40` into `Bounds`; confirm it matches the Core's address helpers on a real store)
    - Check 1: `unknown-sheet`, `unknown-name`, `broken-reference` (classified from tokens, as in the design), `unknown-cell`, `untraceable-reference`; invalid Edits skip checks 4 to 8
    - Create `test/preflight.test.ts` with a helper that builds a small workbook with SheetJS and loads it into an in-memory Store; add tests: `unknown-sheet`, `unknown-name`, `broken-reference`, `unknown-cell`, `untraceable-reference`, and the verdict `ok` for an edit with no warning
    - Commit the work
    - _Requirements: 14.7 to 14.12, 15.1 to 15.5, 16.1 to 16.7, 17.1 to 17.4_
  - [ ] 10.2 Blast radius, formula to value and plugs
    - Check 2 with `impactBfs` (multi-source) and the `is_output` lookup for Edit cells (`queries/preflight/cells-readers.cypher`); `changes.cells`, `outputs`, `max_steps`
    - Check 3 `formula-to-value`; check 4 with `queries/preflight/plugs.cypher` (four directions, chunks of 2,000)
    - Tests: `formula-to-value`, `plug-will-not-update` (plug beside a changed cell, and the plug that is itself an Edit is not reported), and the verdict `review`; also assert the `changes` numbers in one of them
    - Commit the work
    - _Requirements: 15.6, 15.7, 15.8, 16.2, 17.1, 17.2_
  - [ ] 10.3 Runs
    - Check 5 with `queries/preflight/run-neighbours.cypher`, the iterative run walk, `breaks-run` with `apply-to-run`, and `fixes-run`; the case where every run member is edited to the same new form gives no warning
    - Tests: `breaks-run` (including the suggestion's cells), `fixes-run`
    - Commit the work
    - _Requirements: 15.9, 15.10, 17.1_
  - [ ] 10.4 Cycle
    - Check 6: new precedents (cells, cells inside ranges as id candidates filtered by `cells-info`), per-Edit dependents with `impactBfs`, the graph `H` of Edit cells, iterative cycle detection; one `creates-cycle` per loop with its cells
    - Tests: `creates-cycle` (a self read and a loop through two Edits in one call, two assertions in one test), and the verdict `block`
    - Commit the work
    - _Requirements: 15.11, 16.1, 17.1, 17.2_
  - [ ] 10.5 Range bounds
    - Check 7 with `queries/preflight/stored-ranges.cypher`; pairing rule, the set differences, populated-cell filter through `cells-info`, caps of 50 ids and the 100,000-address limit
    - Tests: `range-shrinks`, `range-grows`
    - Commit the work
    - _Requirements: 15.12, 17.1_
  - [ ] 10.6 Blank or text reads
    - Check 8 with `usesArithmetic`; skip targets given a value or formula by another Edit in the same call
    - Test: `reads-blank-or-text`
    - Commit the work
    - _Requirements: 15.13, 15.14, 17.1_
  - [ ] 10.7 `cellar preflight`
    - `src/cli/preflight.ts` and the commander entry: `--cell`, `--formula`, `--value`, `--edits <path|->`, `--json`; input errors exit 1; any report exits 0; readable summary by default
    - Check by hand on `stores/lemonade.rl`: a value edit to `Assumptions!B2` reports the plug `Revenue!C20` and verdict `review`; a formula edit that reads its own cell reports `block`; a no-op value edit on an input nothing reads reports `ok`; the Store file is byte-identical before and after (`sha256sum`)
    - Record the three outputs in `docs/spike-notes.md`
    - Commit the work
    - _Requirements: 14.1 to 14.8, 16.5_

- [ ] 11. Checkpoint: preflight
  - Run `npm test` and `npm run build`; append an entry to `docs/ai-use.md`; confirm the preflight test file has 13 code tests and 3 verdict tests
  - Commit the work
  - _Requirements: 17.1, 17.2, 17.5, 21.1_

- [ ] 12. MCP server
  - [ ] 12.1 Add the dependencies
    - `npm install @modelcontextprotocol/sdk zod`; read the installed SDK's server and stdio transport types to choose between `registerTool` and `tool`, and between a zod shape and a zod object for `inputSchema`
    - Check the licences are MIT or Apache; confirm no key is needed
    - Commit `package.json` and `package-lock.json`
    - _Requirements: 18.9, 21.2_
  - [ ] 12.2 Server and four tools
    - `src/mcp/server.ts`: `createServer(runner, smellFiles, preflightFiles)` with `explain_cell`, `blast_radius`, `find_smells`, `preflight_edit`, the zod schemas and caps from the design, tool errors, and the descriptions written to the agent (the `preflight_edit` description carries the full Agent_Contract)
    - `explain_cell` derivation built from stored values only; `max_steps + 1` trick for `truncated`
    - Commit the work
    - _Requirements: 18.1, 18.6, 18.7, 18.8, 19.1 to 19.11_
  - [ ] 12.3 `cellar mcp`
    - `src/cli/mcp.ts` and the commander entry: check the Store path exists (error to stderr, exit 1, nothing created), open read-only, connect `StdioServerTransport`; stdout carries only protocol messages
    - Commit the work
    - _Requirements: 18.2, 18.3, 18.4_
  - [ ] 12.4 Smoke run and concurrency check
    - With an ad-hoc script (deleted afterwards): start `node dist/cli/index.js mcp stores/lemonade.rl`, send `initialize`, `tools/list` (exactly four tools) and one `tools/call` per tool (`explain_cell` on `Summary!B5`, `blast_radius` on `Assumptions!B2`, `find_smells`, `preflight_edit` with a value edit on `Assumptions!B2`), check the shapes and the caps, check an unknown cell id returns a tool error and the server keeps answering
    - Start `relate serve --mcp stdio --database ./stores/lemonade.rl --read-only` first and repeat the calls while it runs
    - Record what was run and the results in `docs/spike-notes.md`; confirm `git status` shows no leftover script
    - Commit the notes
    - _Requirements: 18.5, 19.8, 19.9, 19.11_

- [ ] 13. Registration and skill
  - [ ] 13.1 `.mcp.json`
    - Write `.mcp.json` as in the design (`node ./dist/cli/index.js mcp ./stores/lemonade.rl`, and Relate's read-only server); confirm `.kiro/settings/` is untouched (`git status`)
    - Commit the work
    - _Requirements: 20.1, 20.2_
  - [ ] 13.2 Skill file
    - `.claude/skills/cellar/SKILL.md` from the guide's template, with `node dist/cli/index.js import` in step 1, the Agent_Contract, and the closing line about structure versus business logic
    - Commit the work
    - _Requirements: 20.3, 20.4_

- [ ] 14. Final checkpoint
  - Run `npm test` and `npm run build`; run the three `cellar smells` commands, one preflight and the MCP smoke list once more; confirm every new `.cypher` file has the header and no query is built by string concatenation (`grep` for template literals in the new files); confirm `src/core` has no Node imports (the existing test passes)
  - Append the final entry to `docs/ai-use.md`; update `CLAUDE.md` only if it has a command list, adding `smells`, `preflight` and `mcp`
  - Confirm `git status` is clean and `.kiro/settings/` has no change
  - Commit the work
  - _Requirements: 20.5, 21.1 to 21.7_

- [ ] 15. MANUAL (USER ONLY, NOT AN EXECUTABLE TASK): connect an agent and run the demo flow
  - The agent must not mark this task done.
  - Run `npm install && npm run build`. Open the repo in Claude Code (or another MCP client) and approve the project-scoped `cellar` and `relate` servers from `.mcp.json`. Check the `cellar` server lists four tools.
  - Ask the agent to explain a total: for example "Why is Summary!C5 that value?" The agent calls `explain_cell` and cites the chain with labels.
  - Ask it to audit: "Check this workbook for formula problems." The agent calls `find_smells` and reports the five planted errors from `samples/lemonade.errors.md`. Check that it does not say the workbook is correct.
  - Give it an edit that reaches the plug: "Raise the monthly growth assumption to 7% in samples/lemonade.xlsx." Check that the agent calls `preflight_edit` first, gets `review`, names `Revenue!C20` as a plug that will not update, shows you the warnings and asks before writing.
  - Let it write the edit (and fix the plug if you agree), re-import, and call `find_smells`. Check it reports what changed.
  - Also try the same edit with `relate serve` running in the same session, to see both servers answer from one store.
  - If anything fails, write down the prompt, the tool call and the reply, and send them to the agent.
  - _Requirements: 22.1, 22.2_
