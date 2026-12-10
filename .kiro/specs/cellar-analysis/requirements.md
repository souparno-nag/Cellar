# Requirements Document

## Introduction

Cellar Analysis adds the checking layer on top of Cellar Core. It covers milestones M3 and M4 of the Cellar master build guide: the six v1 smells, the `smells` command, the smells golden workbook, the three demo workbooks and their stores, edit preflight, the Cellar MCP server, `.mcp.json` and the Claude Code skill.

Cellar Core (M0 to M2) is finished and is not reworked. Three narrow changes to Core are allowed: moving the breadth-first traversal from `src/cli` to `src/core` (no behaviour change), adding the `arith` Cell property to the importer, and re-importing the committed stores.

Out of scope for this spec: smells v2 (`broken-reference`, `long-chain`, `feature-envy`, `untraceable`), `search_labels`, `cellar diff`, the evaluation harness, Enron statistics, the browser page, the README and the video. Kiro's own MCP configuration under `.kiro/settings/` is not edited.

Decisions carried in from the owner and from Core:
- `trace` and `impact` use the TypeScript breadth-first search, not `ANY SHORTEST`, because `ANY SHORTEST` took 24 s on a long chain. Preflight and the MCP tools reuse that search, not `impact.cypher`.
- Import checkpoints the store before exiting. Every other command opens the store read-only.
- Links to other workbooks in `.xls` files are still labelled `broken-ref`. This spec does not change that.
- The user authors the three demo workbooks by hand. The agent never creates or edits them.
- The guide's Cypher is a sketch. Each query is proved on a golden workbook before it is trusted.
- Every smell and preflight query matches nodes by label and id, and takes values only as parameters.

## Glossary

- **Cellar_CLI**: The `cellar` command-line program in `src/cli`, extended here with `smells`, `preflight` and `mcp`.
- **Core_Modules**: All code under `src/core`. It imports no Node built-ins.
- **Store**: One Relate single-file database, `<name>.rl`, holding one workbook.
- **Node_Runner**: The Runner implementation over `@relate/relate` in `src/cli`.
- **Traversal_Module**: The breadth-first trace and impact code, currently `src/cli/bfs-fallback.ts`, moved to `src/core`.
- **Smell**: A named check for a silent spreadsheet error, written as a Smell_Query.
- **Smell_Query**: A `.cypher` file in `queries/smells/` whose base name is the smell name.
- **Finding**: One row returned by a Smell_Query, with exactly the columns `smell`, `cell`, `severity` and `evidence`.
- **Severity_Order**: `high`, then `medium`, then `low`, then `info`.
- **Smell_Runner**: The component that loads every Smell_Query, runs the chosen ones and returns Findings.
- **Run**: A column or row of formula cells with the same R1C1_Form, linked by DOWN or RIGHT relationships with `gap` 0.
- **Plug**: A typed numeric Cell (`kind` `input`, `vtype` `n`) that sits directly between two formula Cells of the same Run.
- **Run_Qualification_Gate**: A condition, `qualifies_vertical` for the DOWN orientation and `qualifies_horizontal` for the RIGHT orientation, that encodes the run-boundary exclusions of a Run. It holds independently of the neighbour conditions stated for a Smell.
- **Sibling_Block**: A range in the same column, read by another formula, that starts at the cell directly after (or ends at the cell directly before) the range under test.
- **Arith_Flag**: The Cell property `arith`. It is true on a formula Cell whose formula has at least one infix arithmetic operator (`+`, `-`, `*`, `/` or `^`) outside string literals, and false on every other formula Cell. Cells that are not formulas carry no `arith` property.
- **Smells_Golden**: The Golden_Workbook `samples/golden/smells.xlsx` with `samples/golden/smells.expected.json`.
- **Near_Miss**: A construct that looks like a Smell but is correct, placed in the Smells_Golden to prove the Smell does not flag it.
- **Lemonade_Workbook**: The user-authored `samples/lemonade.xlsx`, the demo plan with five planted errors.
- **Lemonade_Clean**: The user-authored `samples/lemonade-clean.xlsx`, the same plan before any error is planted.
- **RR_Workbook**: The user-authored `samples/rr-style.xlsx`, a synthetic reproduction of the Reinhart-Rogoff averaging error.
- **Answer_Key**: The file `samples/lemonade.errors.md`. It holds the cell-by-cell build instructions and the list of planted errors.
- **Preflight**: The component that checks proposed edits against a Store without changing it.
- **Edit**: One proposed change, `{cell, formula}` or `{cell, value}`.
- **Preflight_Report**: The Preflight output with `verdict`, `changes`, `warnings` and `suggestions`.
- **Verdict**: One of `ok`, `review` or `block`.
- **Warning**: One Preflight_Report entry with `code`, `severity`, `cell` and `message`, and optionally `run`.
- **Preflight_Query**: A `.cypher` file in `queries/preflight/`.
- **Cellar_MCP_Server**: The stdio MCP server in `src/mcp/server.ts`, started by `cellar mcp <store>`.
- **Relate_MCP_Server**: The server started by `relate serve --mcp stdio --read-only`.
- **Agent_Contract**: Call `preflight_edit` before every workbook edit. If the Verdict is not `ok`, show the Warnings to the user before writing. After writing, re-import and run `find_smells` to confirm nothing new appeared.
- **Skill_File**: `.claude/skills/cellar/SKILL.md`.
- **AI_Use_Log**: The file `docs/ai-use.md`.

## Requirements

### Requirement 1: Traversal code moves to core

**User Story:** As a developer, I want the breadth-first trace and impact code in core, so that Preflight and the MCP server reuse it without copying.

#### Acceptance Criteria

1. THE Traversal_Module SHALL reside under `src/core` and SHALL depend only on the Runner interface.
2. THE Cellar_CLI `trace` and `impact` commands SHALL call the Traversal_Module from its new location with unchanged output.
3. THE Traversal_Module SHALL import no Node built-in modules.
4. WHEN `npm test` runs after the move, THE existing Cellar Core tests SHALL pass.

### Requirement 2: Arithmetic flag on formula cells

**User Story:** As a developer, I want the importer to mark formulas that use arithmetic, so that the reads-blank-or-text smell can tell arithmetic from a plain reference.

#### Acceptance Criteria

1. WHEN a formula Cell is built, THE Graph_Builder SHALL set the Arith_Flag to true if the formula has an infix `+`, `-`, `*`, `/` or `^` outside string literals.
2. WHEN a formula Cell is built and its formula has no such operator, THE Graph_Builder SHALL set the Arith_Flag to false.
3. WHEN a formula contains a unary minus and no infix arithmetic operator, THE Graph_Builder SHALL set the Arith_Flag to false.
4. THE Graph_Builder SHALL set no Arith_Flag on Cells whose `kind` is not `formula`.
5. THE Arith_Flag SHALL be the only importer change made by this spec.
6. WHEN the Arith_Flag is added, THE project SHALL re-import every committed store in `stores/` with the new importer and commit the regenerated files.
7. THE agent SHALL NOT commit the regenerated stores until every store in `stores/` has been re-imported with the new importer and verified to carry the Arith_Flag on its formula Cells.

### Requirement 3: Smell query files

**User Story:** As a developer, I want every smell as one named Cypher file with a fixed result shape, so that the CLI, the MCP server and a later browser page render findings the same way.

#### Acceptance Criteria

1. THE Repository SHALL contain one Smell_Query for each of `inconsistent-formula`, `hardcoded-in-formula-run`, `range-stops-short`, `repeated-constant`, `reads-blank-or-text` and `circular-reference` in `queries/smells/`.
2. THE Smell_Query files SHALL each begin with a header containing `name`, `title`, `why`, `severity` and `params`, and the `name` field SHALL equal the file's base name.
3. THE Smell_Query files SHALL each return exactly the columns `smell`, `cell`, `severity` and `evidence`, in that order.
4. THE Smell_Query files SHALL match every node by label and id where an id is used, and SHALL take every value as a parameter.
5. THE Smell_Runner SHALL discover Smell_Queries by reading the files in `queries/smells/`, so that a later spec adds a smell by adding a file.
6. THE `smell` column SHALL equal the file's `name` header, and the `severity` column SHALL be one of the Severity_Order values.
7. THE `evidence` column SHALL be a map of property names to string, number, boolean or list values.
8. THE Smell_Query for each smell SHALL report Findings from every version of that smell under the same `smell` name.

### Requirement 4: inconsistent-formula

**User Story:** As a spreadsheet owner, I want to see a formula that differs from its neighbours, so that a one-off wrong reference does not hide inside a filled-down column.

#### Acceptance Criteria

1. WHEN a formula Cell has a formula Cell directly above and a formula Cell directly below (DOWN `gap` 0), the two neighbours have equal R1C1_Form, and the Cell's R1C1_Form differs from theirs, THE inconsistent-formula Smell SHALL report a Finding on that Cell with severity `high`.
2. WHEN a formula Cell has a formula Cell directly to the left and a formula Cell directly to the right (RIGHT `gap` 0), the two neighbours have equal R1C1_Form, and the Cell's R1C1_Form differs from theirs, THE inconsistent-formula Smell SHALL report a Finding on that Cell with severity `high`.
3. THE inconsistent-formula Finding SHALL carry evidence with the Cell's formula, the neighbour's id and the neighbour's formula.
4. WHEN a Cell is the first or last of a Run, or its neighbours differ from each other, THE inconsistent-formula Smell SHALL report no Finding for that Cell.
5. WHEN the same Cell qualifies in both orientations, THE inconsistent-formula Smell SHALL report one Finding for that Cell.
6. THE inconsistent-formula Smell SHALL report a Finding under criterion 1 only WHEN the Run_Qualification_Gate `qualifies_vertical` also holds for the Cell, in addition to the neighbour conditions of criterion 1.
7. THE inconsistent-formula Smell SHALL report a Finding under criterion 2 only WHEN the Run_Qualification_Gate `qualifies_horizontal` also holds for the Cell, in addition to the neighbour conditions of criterion 2.

### Requirement 5: hardcoded-in-formula-run

**User Story:** As a spreadsheet owner, I want to see a typed number sitting inside a run of formulas, so that I find plugs that will not update.

#### Acceptance Criteria

1. WHEN a Plug has a formula Cell directly above and a formula Cell directly below (DOWN `gap` 0) with equal R1C1_Form, THE hardcoded-in-formula-run Smell SHALL report a Finding on the Plug with severity `high`.
2. WHEN a Plug has a formula Cell directly to the left and a formula Cell directly to the right (RIGHT `gap` 0) with equal R1C1_Form, THE hardcoded-in-formula-run Smell SHALL report a Finding on the Plug with severity `high`.
3. THE hardcoded-in-formula-run Finding SHALL carry evidence with the Plug's value and the neighbour's formula.
4. WHEN the two formula neighbours of a typed number have different R1C1_Form, THE hardcoded-in-formula-run Smell SHALL report no Finding for that typed number.
5. WHEN a typed number has an input Cell or a label Cell as a neighbour on the checked axis, THE hardcoded-in-formula-run Smell SHALL report no Finding for that typed number.

### Requirement 6: range-stops-short

**User Story:** As a spreadsheet owner, I want to see an aggregate range that ends before its data does, so that I catch the Reinhart-Rogoff kind of error.

#### Acceptance Criteria

1. WHEN a formula reads a single-column range of at least 3 rows, the cell directly below the range's last row (DOWN `gap` 0) is a numeric Cell of the same `kind` as the range's last cell, and the formula does not read that cell, THE range-stops-short Smell SHALL report a Finding on the formula Cell with severity `high`.
2. WHEN a formula reads a single-column range of at least 3 rows, the cell directly above the range's first row (`gap` 0) is a numeric Cell of the same `kind` as the range's first cell, and the formula does not read that cell, THE range-stops-short Smell SHALL report a Finding on the formula Cell with severity `high` (the starts-late variant).
3. THE range-stops-short Finding SHALL carry evidence with the range id and the id of the first cell left out.
4. WHEN the cell left out of a range is covered by a Sibling_Block, THE range-stops-short Smell SHALL report no Finding for that range.
5. WHEN the cell below or above a range is a label Cell, an empty position or a Cell of a different `kind`, THE range-stops-short Smell SHALL report no Finding for that range.

### Requirement 7: repeated-constant

**User Story:** As a spreadsheet owner, I want to see the same literal typed into several formulas, so that I can move it to one input cell.

#### Acceptance Criteria

1. WHEN a Const node is used by 3 or more formula Cells, THE repeated-constant Smell SHALL report one Finding for that Const with severity `medium`.
2. THE repeated-constant Finding SHALL set `cell` to the smallest id, in text order, among the formula Cells that use the Const.
3. THE repeated-constant Finding SHALL carry evidence with the constant's value, the number of formulas that use it and the first 10 cell ids in text order.
4. WHEN a Const is used by fewer than 3 formula Cells, THE repeated-constant Smell SHALL report no Finding for that Const.

### Requirement 8: reads-blank-or-text

**User Story:** As a spreadsheet owner, I want to see arithmetic that reads a blank cell or a text label, so that I catch a reference that points at the wrong place.

#### Acceptance Criteria

1. WHEN a formula Cell has a direct READS to a Cell whose `kind` is `empty`, THE reads-blank-or-text Smell SHALL report a Finding on the formula Cell with severity `medium`.
2. WHEN a formula Cell with Arith_Flag true has a direct READS to a Cell whose `kind` is `label`, THE reads-blank-or-text Smell SHALL report a Finding on the formula Cell with severity `medium`.
3. THE reads-blank-or-text Finding SHALL carry evidence with the target cell id and the target's `kind`.
4. WHEN a formula Cell with Arith_Flag false has a direct READS to a `label` Cell, THE reads-blank-or-text Smell SHALL report no Finding for that read.
5. WHEN a blank cell lies inside a range that a formula reads, THE reads-blank-or-text Smell SHALL report no Finding for that formula.

### Requirement 9: circular-reference

**User Story:** As a spreadsheet owner, I want to see cells that sit on a circular reference, so that I find loops before they cause wrong totals.

#### Acceptance Criteria

1. WHEN Cells share an `scc` value, THE circular-reference Smell SHALL report one Finding per `scc` value with severity `high`.
2. THE circular-reference Finding SHALL set `cell` to the smallest id, in text order, among the Cells that share the `scc` value.
3. THE circular-reference Finding SHALL carry evidence with the list of the Cells that share the `scc` value.
4. WHEN a Cell has no `scc` property, THE circular-reference Smell SHALL report no Finding for that Cell.

### Requirement 10: Smells golden workbook

**User Story:** As a developer, I want one golden workbook that plants each smell and its near-miss, so that every smell query is proved before I trust it.

#### Acceptance Criteria

1. THE golden script `scripts/make-golden.ts` SHALL write `samples/golden/smells.xlsx` with SheetJS, and the Repository SHALL contain `samples/golden/smells.expected.json`.
2. THE Smells_Golden SHALL contain one planted example of each of the six v1 Smells, and the range-stops-short Smell SHALL have a planted example of both the stops-short case and the starts-late case.
3. THE Smells_Golden SHALL contain, for each v1 Smell, at least one Near_Miss that the Smell must not flag, including a DOWN example and a RIGHT example for `inconsistent-formula` and `hardcoded-in-formula-run`.
4. THE Smells_Golden SHALL include as Near_Misses at least: two adjacent blocks each summed by its own formula (Sibling_Block), a typed number between two formulas with different R1C1_Form, a Const used by two formulas, a label read by a formula with no arithmetic, and a blank cell inside a summed range.
5. THE `smells.expected.json` file SHALL list every expected Finding with its `smell`, `cell` and `severity`, and the evidence keys of each Finding.
6. WHEN `npm test` runs, THE Vitest suite SHALL build the Smells_Golden into an in-memory Store, run every Smell_Query, and require the returned Findings to equal the expected Findings, with no missing and no extra Findings.
7. THE Smells_Golden test SHALL fail WHEN any Smell_Query returns a column set other than `smell`, `cell`, `severity` and `evidence`.
8. THE golden script and `smells.expected.json` SHALL be written before the Smell_Queries, so the queries are developed against them.

### Requirement 11: smells command

**User Story:** As a user, I want `cellar smells <store>` to list findings in one place, so that I see the silent errors in a workbook.

#### Acceptance Criteria

1. WHEN the user runs `cellar smells <store>`, THE Cellar_CLI SHALL open the Store read-only, run every Smell_Query and print the Findings as a table with the columns `severity`, `smell`, `cell` and `evidence`.
2. THE Cellar_CLI SHALL sort Findings by Severity_Order, then by `cell` in text order, then by `smell`.
3. WHERE the user supplies `--json`, THE Cellar_CLI SHALL print a JSON array of Findings with the keys `smell`, `cell`, `severity` and `evidence`, in the same sort order, and nothing else on standard output.
4. WHERE the user supplies `--only` with one or more smell names, THE Cellar_CLI SHALL run only those Smell_Queries.
5. IF a name given to `--only` is not a known smell, THEN THE Cellar_CLI SHALL print an error that names the unknown smell and lists the known smells, and exit with a non-zero code.
6. WHEN a run finds nothing, THE Cellar_CLI SHALL print `No findings.` in table mode, print `[]` in `--json` mode, and exit with code 0.
7. WHEN a run finds Findings, THE Cellar_CLI SHALL exit with code 0.
8. IF the Store path does not exist, THEN THE Cellar_CLI SHALL print an error naming the path, exit with a non-zero code, and create no file.
9. THE Cellar_CLI SHALL leave the Store unchanged.

### Requirement 12: Demo workbook build instructions

**User Story:** As the project owner, I want exact cell-by-cell instructions for the demo workbooks, so that I can build them by hand and the planted errors match what the smells expect.

#### Acceptance Criteria

1. THE agent SHALL write the Answer_Key at `samples/lemonade.errors.md` containing the full build instructions of criteria 3 to 9, the five planted errors of criterion 10, and the expected Finding for each.
2. THE user SHALL build `samples/lemonade-clean.xlsx`, `samples/lemonade.xlsx` and `samples/rr-style.xlsx` by hand in a spreadsheet application, and THE agent SHALL NOT create, edit or generate these three files.
3. THE Lemonade_Clean SHALL contain five sheets named `Assumptions`, `Revenue`, `Costs`, `P&L` and `Summary`. The sheet `Assumptions` SHALL hold, in columns A and B starting at row 1: header `Assumption` and `Value`; `Growth` 0.05 in row 2; `Price` 4.5 in row 3; `Unit cost` 1.8 in row 4; `Tax rate` 0.25 in row 5; `Opening units` 1000 in row 6; `Iced tea share` 0.5 in row 7; `Iced tea price` 3.5 in row 8. Cell `Assumptions!B9` SHALL stay blank.
4. THE sheet `Revenue` SHALL have headers in row 1: `Month`, `Lemonade units`, `Lemonade revenue`, `Iced tea units`, `Iced tea revenue`, `Total revenue` in columns A to F. Rows 2 to 37 SHALL hold month labels `M01` to `M36` in column A, and formulas as follows, with every formula filled down from row 2 to row 37: `B2` is `=Assumptions!$B$6`; `B3` to `B37` are `=B2*(1+Assumptions!$B$2)` relative to their row; `C` is `=B2*Assumptions!$B$3`; `D` is `=B2*Assumptions!$B$7`; `E` is `=D2*Assumptions!$B$8`; `F` is `=C2+E2`.
5. THE sheet `Costs` SHALL have headers in row 1: `Month`, `Cost of goods`, `Labour`, `Total costs`, `Tax provision` in columns A to E. Rows 2 to 37 SHALL hold month labels `M01` to `M36` in column A; `B` is `=(Revenue!B2+Revenue!D2)*Assumptions!$B$4`; `C` is the typed number 1800 in every row; `D` is `=B2+C2`; `E` is `=(Revenue!F2-D2)*Assumptions!$B$5`; each formula filled down from row 2 to row 37.
6. THE sheet `P&L` SHALL have the labels `Line`, `Revenue`, `Costs`, `Operating profit`, `Tax`, `Net profit` in column A at rows 1, 2, 3, 4, 6 and 7, with row 5 left blank, and the labels `2025`, `2026`, `2027` as text in `B1`, `C1`, `D1`. Revenue in row 2 SHALL be `B2` `=SUM(Revenue!F2:F13)`, `C2` `=SUM(Revenue!F14:F25)`, `D2` `=SUM(Revenue!F26:F37)`. Costs in row 3 SHALL be `B3` `=SUM(Costs!D2:D13)`, `C3` `=SUM(Costs!D14:D25)`, `D3` `=SUM(Costs!D26:D37)`. Row 4 SHALL be `=B2-B3` filled across to `D4`. Row 6 SHALL be `=B4*Assumptions!$B$5` filled across to `D6`. Row 7 SHALL be `=B4-B6` filled across to `D7`.
7. THE sheet `Summary` SHALL hold labels in column A and formulas in column B: row 1 `Metric` and `Value`; `B2` `=SUM('P&L'!B2:D2)` labelled `Total revenue`; `B3` `=SUM('P&L'!B7:D7)` labelled `Total net profit`; `B4` `=B3/B2` labelled `Net margin`; `B5` `=AVERAGE(Revenue!F2:F37)` labelled `Average monthly revenue`; `B6` `=MAX(Revenue!F2:F37)` labelled `Peak month revenue`.
8. THE Lemonade_Clean SHALL contain exactly 308 formula cells (180 on `Revenue`, 108 on `Costs`, 15 on `P&L`, 5 on `Summary`) and no numeric literal inside any formula other than 0 and 1, and SHALL be saved as `.xlsx` from a spreadsheet application so that cached values exist.
9. THE Lemonade_Workbook SHALL be a copy of the Lemonade_Clean, saved under the name `lemonade.xlsx`, with the five errors of criterion 10 applied and saved with cached values.
10. THE Answer_Key SHALL list these planted errors, to be applied to the Lemonade_Workbook only: (1) `P&L!D2` changed from `=SUM(Revenue!F26:F37)` to `=SUM(Revenue!F26:F34)`, expected `range-stops-short` on `P&L!D2` with `Revenue!F35` left out; (2) `Revenue!C20` replaced by the typed number equal to its displayed value in the Lemonade_Clean, expected `hardcoded-in-formula-run` on `Revenue!C20`; (3) `Revenue!E25` changed from `=D25*Assumptions!$B$8` to `=D26*Assumptions!$B$8`, expected `inconsistent-formula` on `Revenue!E25`; (4) `Costs!E2`, `Costs!E3`, `Costs!E4`, `P&L!B6`, `P&L!C6` and `P&L!D6` changed so that `Assumptions!$B$5` is replaced by the typed number `0.25`, expected one `repeated-constant` Finding with `cell` `Costs!E2` and evidence listing all six cells; (5) `Costs!B15` changed from `...*Assumptions!$B$4` to `...*Assumptions!$B$9`, expected `reads-blank-or-text` on `Costs!B15` with target `Assumptions!B9`, and also `inconsistent-formula` on `Costs!B15`.
11. THE RR_Workbook SHALL contain one sheet named `Debt`. Row 29 SHALL hold the headers `Country`, `Below 30%`, `30-60%`, `60-90%`, `Above 90%` in columns A to E. Rows 30 to 49 SHALL hold 20 country names in column A and typed numbers in columns B to E, with the five countries `Australia`, `Austria`, `Belgium`, `Canada` and `Denmark` in rows 45 to 49. Row 50 SHALL be blank. Row 51 SHALL hold the label `Average` in `A51` and the formulas `=AVERAGE(B30:B44)`, `=AVERAGE(C30:C44)`, `=AVERAGE(D30:D44)` and `=AVERAGE(E30:E44)` in `B51` to `E51`. The sheet SHALL contain no other formulas.
12. THE Answer_Key SHALL state that the RR_Workbook is a synthetic reproduction of the published error pattern, not the authors' data, and that the user labels it so on the sheet.
13. THE Answer_Key SHALL record, for the Lemonade_Clean, that no Smell is expected, and for the RR_Workbook, that `range-stops-short` is expected on `Debt!B51`, `Debt!C51`, `Debt!D51` and `Debt!E51`, each with row 45 as the first cell left out.
14. THE tasks document SHALL list the building of the three workbooks as one manual task assigned to the user, placed before every task that runs the Smells or Preflight against them, and THE agent SHALL NOT mark that task complete.
15. IF the user deviates from the layout in criteria 3 to 11, THEN THE user SHALL update the Answer_Key to match the workbooks before the smell check of Requirement 13 is run.

### Requirement 13: Demo stores and smell acceptance

**User Story:** As the project owner, I want the demo stores committed and checked against the answer key, so that the smells are proved on a realistic workbook before preflight and MCP build on them.

#### Acceptance Criteria

1. WHEN the three demo workbooks exist, THE agent SHALL import them with `cellar import` into `stores/lemonade.rl`, `stores/lemonade-clean.rl` and `stores/rr-style.rl`, and commit the three stores.
2. WHEN `cellar smells stores/lemonade.rl` runs, THE Cellar_CLI SHALL report every planted error listed in the Answer_Key.
3. WHEN `cellar smells stores/lemonade-clean.rl` runs, THE Cellar_CLI SHALL report none of the planted errors listed in the Answer_Key, and no other Finding.
4. WHEN `cellar smells stores/rr-style.rl` runs, THE Cellar_CLI SHALL report `range-stops-short` on `Debt!B51`, `Debt!C51`, `Debt!D51` and `Debt!E51`.
5. IF a demo workbook does not satisfy criteria 2 to 4, THEN THE agent SHALL record the discrepancy and the cause in `docs/spike-notes.md`, and the fix SHALL be made in the Smell_Query or in the Answer_Key build instructions, which the user applies to regenerate the workbook.
6. THE criteria of this requirement SHALL be verified by running the commands, not by an added test.

### Requirement 14: Preflight input and command

**User Story:** As a user or agent, I want to run `cellar preflight` on one edit or several, so that I see the consequences before anything is written.

#### Acceptance Criteria

1. WHEN the user runs `cellar preflight <store> --cell <id> --formula "<formula>"`, THE Cellar_CLI SHALL run Preflight on one formula Edit and print the Preflight_Report.
2. WHEN the user runs `cellar preflight <store> --cell <id> --value <number>`, THE Cellar_CLI SHALL run Preflight on one value Edit and print the Preflight_Report.
3. WHERE the user supplies `--edits <path>` naming a JSON file of the form `{"edits": [{"cell": "...", "formula": "..."}, {"cell": "...", "value": 0.07}]}`, THE Cellar_CLI SHALL run Preflight on all the Edits together and print one Preflight_Report.
4. IF the user supplies `--edits` together with `--cell`, `--formula` or `--value`, THEN THE Cellar_CLI SHALL print an error and exit with a non-zero code.
5. IF an Edit has both `formula` and `value`, or neither, or `--cell` is given without exactly one of `--formula` and `--value`, THEN THE Cellar_CLI SHALL print an error naming the problem and exit with a non-zero code.
6. THE Cellar_CLI SHALL print the Preflight_Report as JSON with the shape of Requirement 15 criterion 1, and THE exit code SHALL be 0 for every Verdict.
7. IF the Store path does not exist, THEN THE Cellar_CLI SHALL print an error naming the path, exit with a non-zero code, and create no file.
8. THE Preflight SHALL open the Store read-only and SHALL NOT write to the Store in any step.
9. THE Preflight logic SHALL reside under `src/core` and depend only on the Runner interface, the Tokenizer and the Resolver, so that the CLI and the MCP server share it.
10. THE Preflight SHALL parse each proposed formula with the existing Tokenizer and Resolver, using the sheet names, used ranges and defined names it reads from the Store.
11. THE Preflight_Queries SHALL reside in `queries/preflight/` with the standard header, SHALL take all values as parameters, SHALL match nodes by label and id, and SHALL NOT replace the Traversal_Module for dependents.

### Requirement 15: Preflight report and verdict

**User Story:** As an agent, I want a structured report and one verdict, so that I know whether to write the edit, ask first, or stop.

#### Acceptance Criteria

1. THE Preflight_Report SHALL be a JSON object with `verdict`; `changes` holding `cells` (a count), `outputs` (a list of cell ids) and `max_steps`; `warnings`, a list of Warnings each with `code`, `severity`, `cell`, `message` and, for run-related codes, `run`; and `suggestions`, a list of objects each with `code` and `cells`.
2. IF the Preflight_Report contains a Warning with code `invalid-formula`, `unresolved-reference`, `broken-reference`, `unknown-cell` or `creates-cycle`, THEN THE Preflight SHALL set the Verdict to `block`.
3. IF the Verdict is not `block` and the Preflight_Report contains a Warning with severity `high`, THEN THE Preflight SHALL set the Verdict to `review`.
4. IF the Preflight_Report contains neither a blocking Warning nor a high-severity Warning, THEN THE Preflight SHALL set the Verdict to `ok`.
5. THE Preflight SHALL assign severity `high` to `formula-to-value`, `plug-will-not-update` and `breaks-run`, severity `medium` to `range-changes`, `reads-blank-or-text` and `untraceable-formula`, and severity `info` to `fixes-run`.
6. THE Preflight SHALL assign severity `high` to each blocking Warning code.
7. THE Preflight SHALL cap `changes.outputs` and each list of cells in `warnings` and `suggestions` at 50 entries.
8. WHEN entries were dropped from any capped list in the Preflight_Report because more than 50 entries existed, THE Preflight SHALL set `truncated` to true on the Preflight_Report.
9. WHEN no capped list in the Preflight_Report had more than 50 entries, including a list of exactly 50 entries, THE Preflight SHALL set `truncated` to false on the Preflight_Report.
10. THE Preflight SHALL determine truncation by fetching one more entry than the cap for each capped list and trimming the list to the cap.
11. WHEN the Preflight_Report is built twice from the same Store and the same Edits, THE Preflight SHALL produce identical reports.

### Requirement 16: Preflight checks 1 to 3

**User Story:** As an agent, I want invalid edits stopped early and the blast radius reported, so that I never write a formula that cannot work.

#### Acceptance Criteria

1. WHEN an Edit names a cell that does not exist in the Store and lies outside the used range of its sheet, or names a sheet that does not exist, THE Preflight SHALL add a Warning with code `unknown-cell` for that Edit.
2. WHEN an Edit names a blank cell inside the used range of its sheet, THE Preflight SHALL accept the cell as editable.
3. WHEN a proposed formula cannot be tokenized or has unbalanced parentheses, THE Preflight SHALL add a Warning with code `invalid-formula`.
4. WHEN a proposed formula uses a defined name that does not exist, or a sheet that does not exist, THE Preflight SHALL add a Warning with code `unresolved-reference` that names the missing name or sheet.
5. WHEN a proposed formula contains `#REF!` in place of a reference, THE Preflight SHALL add a Warning with code `broken-reference`.
6. WHEN any Edit produces a Warning under criteria 1, 3, 4 or 5, THE Preflight SHALL treat that Edit as invalid, SHALL skip the checks of criteria 8, 9 and 11 and of Requirement 17 for it, and SHALL keep the Warnings of the other Edits.
7. WHEN any Edit produces Warnings under criteria 1, 3, 4 or 5, THE Preflight SHALL keep every Warning produced for that Edit by those criteria, so that the user can fix them in one pass.
8. THE Preflight SHALL compute `changes` with the Traversal_Module over the valid edited cells: the count of dependent cells, the dependents that no other cell reads (outputs) and the largest step count.
9. WHEN an Edit sets a value on a Cell whose `kind` is `formula`, THE Preflight SHALL add a Warning with code `formula-to-value` for that Cell.
10. WHEN an Edit sets a value or formula on a Cell with no dependents, THE Preflight SHALL report `changes.cells` as 0.
11. WHEN a valid proposed formula contains a dynamic, 3D, external, table or spill reference, THE Preflight SHALL add a Warning with code `untraceable-formula` and severity `medium` that names the construct and states that its targets are not included in the checks.

### Requirement 17: Preflight checks 4 to 8

**User Story:** As an agent, I want to know which cells will not update, which runs the edit breaks or fixes, which loops it creates and which ranges it changes, so that I can fix everything in one pass.

#### Acceptance Criteria

1. WHEN a typed numeric Cell lies directly beside a Cell in the impact set of the Edits (the edited Cells and their dependents) and on the other side beside a formula Cell with equal R1C1_Form to that impacted Cell, checked above and below, and left and right, in both orders, THE Preflight SHALL add a Warning with code `plug-will-not-update` for that Cell, with a message that gives the Plug's value and the neighbour's formula.
2. WHEN an Edit gives a formula Cell a formula whose R1C1_Form differs from its neighbours, the neighbours agree with each other, and the old formula matched them, THE Preflight SHALL add a Warning with code `breaks-run` that names the Run, and a suggestion with code `apply-to-run` that lists every Cell of the Run.
3. WHEN an Edit gives a formula Cell a formula whose R1C1_Form equals its neighbours' and the old formula was the one that differed, THE Preflight SHALL add a Warning with code `fixes-run` that names the Run.
4. WHEN an Edit adds a new precedent that is already among the edited Cell's dependents, THE Preflight SHALL add a Warning with code `creates-cycle` that names the Cell.
5. WHEN a proposed formula changes the bounds of a range that the old formula read, THE Preflight SHALL add a Warning with code `range-changes` that lists the cells that stop being counted and the cells that start being counted.
6. WHEN a proposed formula adds a direct reference to a Cell whose `kind` is `empty`, or adds a direct reference to a `label` Cell in a formula with infix arithmetic, THE Preflight SHALL add a Warning with code `reads-blank-or-text`.
7. WHEN several Edits are given together, THE Preflight SHALL evaluate checks 4 to 8 against the Store plus all the Edits, so that two Edits that together close a loop produce `creates-cycle`.
8. THE Preflight SHALL give each Warning the cell id it concerns in `cell`.

### Requirement 18: Preflight tests

**User Story:** As a developer, I want one test per preflight warning code and per verdict, so that the report's meaning is pinned down.

#### Acceptance Criteria

1. THE test suite SHALL contain one test for each Warning code: `unknown-cell`, `invalid-formula`, `unresolved-reference`, `broken-reference`, `formula-to-value`, `plug-will-not-update`, `breaks-run`, `fixes-run`, `creates-cycle`, `range-changes`, `reads-blank-or-text` and `untraceable-formula`.
2. THE test suite SHALL contain one test for each Verdict: `block`, `review` and `ok`.
3. THE preflight tests SHALL build their workbooks from small in-memory SheetJS workbooks, use `Database.open(':memory:')`, and create no files.
4. THE preflight tests SHALL include one assertion that the Store contents are unchanged after Preflight runs.
5. THE test suite SHALL NOT contain tests for Preflight beyond those in criteria 1, 2 and 4.

### Requirement 19: Cellar MCP server

**User Story:** As an agent, I want task-shaped tools over MCP, so that I can explain a cell, see a blast radius, find smells and check an edit before I write it.

#### Acceptance Criteria

1. WHEN the user runs `cellar mcp <store>`, THE Cellar_CLI SHALL start the Cellar_MCP_Server on stdio using `@modelcontextprotocol/sdk` with `zod` input schemas.
2. THE Cellar_MCP_Server SHALL open the Store with `readOnly: true`.
3. THE Cellar_MCP_Server SHALL write only MCP protocol messages to standard output, and SHALL write all diagnostics to standard error.
4. IF the Store path does not exist, THEN THE Cellar_CLI SHALL print an error naming the path to standard error, exit with a non-zero code, and create no file.
5. THE Cellar_MCP_Server SHALL expose exactly the four tools `explain_cell`, `blast_radius`, `find_smells` and `preflight_edit`.
6. WHILE the Relate_MCP_Server has the same Store open, THE Cellar_MCP_Server SHALL start and answer tool calls without error.
7. IF a tool call fails because a cell does not exist or an input is invalid, THEN THE Cellar_MCP_Server SHALL return an MCP tool error result with a message that names the problem, and SHALL keep running.
8. THE Cellar_MCP_Server SHALL add `@modelcontextprotocol/sdk` and `zod` to `package.json` and SHALL need no API key.
9. THE Cellar_MCP_Server SHALL import the same Traversal_Module, Smell_Runner and Preflight code as the CLI, and SHALL NOT use `impact.cypher`.
10. THE Cellar_MCP_Server SHALL open the Store read-only for each tool call and SHALL NOT keep a connection between calls, so that a tool call made after the workbook is re-imported reads the new Store.

### Requirement 20: MCP tool contracts

**User Story:** As an agent, I want each tool to say when to call it and return capped, labelled output, so that I use the tools in the right order and know when a list was cut.

#### Acceptance Criteria

1. THE `explain_cell` tool SHALL take `cell` (string) and `max_steps` (integer, default 6), and SHALL return the precedents nearest first with, for each, its id, step count, kind, formula, value, row label and column label, plus a one-line derivation of the cell naming its formula, its cached value and its direct precedents with their labels.
2. THE `explain_cell` tool SHALL return at most 100 precedents, nearest first.
3. THE `blast_radius` tool SHALL take `cells` (list of strings), and SHALL return the count of dependents, the outputs reached, and at most 50 dependents with their step counts, nearest first.
4. THE `find_smells` tool SHALL take `only` (optional list of smell names) and `min_severity` (optional, one of the Severity_Order values), and SHALL return at most 100 Findings in the sort order of Requirement 11.
5. THE `preflight_edit` tool SHALL take `edits`, a list of objects each with `cell` and exactly one of `formula` or `value`, and SHALL return the Preflight_Report of Requirement 15.
6. THE description of each tool SHALL be written as an instruction to the agent that says when to call the tool.
7. THE description of `preflight_edit` SHALL state the Agent_Contract: call before editing any cell of this workbook; if the Verdict is not `ok`, show the Warnings to the user before writing; after writing, re-import the workbook and call `find_smells` to confirm nothing new appeared.
8. THE tool results SHALL be JSON text content.
9. IF `min_severity` is given, THEN THE `find_smells` tool SHALL return only Findings at that severity or higher in the Severity_Order.
10. IF a name in `only` is not a known smell, THEN THE `find_smells` tool SHALL return a tool error that lists the known smells.
11. IF both `only` and `min_severity` are given, THEN THE `find_smells` tool SHALL return the intersection: only Findings of the named smells that are also at or above the given severity.
12. WHEN precedents were dropped from the `explain_cell` result because more than 100 existed, THE `explain_cell` tool SHALL include `truncated: true`; otherwise THE `explain_cell` tool SHALL include `truncated: false`, including when exactly 100 precedents exist.
13. WHEN dependents were dropped from the `blast_radius` result because more than 50 existed, THE `blast_radius` tool SHALL include `truncated: true`; otherwise THE `blast_radius` tool SHALL include `truncated: false`, including when exactly 50 dependents exist.
14. WHEN Findings were dropped from the `find_smells` result because more than 100 existed, THE `find_smells` tool SHALL include `truncated: true`; otherwise THE `find_smells` tool SHALL include `truncated: false`, including when exactly 100 Findings exist.
15. THE `explain_cell`, `blast_radius` and `find_smells` tools SHALL determine truncation by fetching one more entry than the cap and trimming the list to the cap.

### Requirement 21: MCP registration and skill file

**User Story:** As a project owner, I want the repo to register both MCP servers and carry an agent skill, so that Claude Code can use Cellar from a clean clone.

#### Acceptance Criteria

1. THE Repository SHALL contain `.mcp.json` in the root with a server named `cellar` that runs `cellar mcp ./stores/lemonade.rl`, and a server named `relate` that runs `relate serve --mcp stdio --database ./stores/lemonade.rl --read-only`.
2. THE `.mcp.json` file SHALL contain no secrets and no API keys.
3. THE Repository SHALL NOT change any file under `.kiro/settings/`.
4. THE Skill_File SHALL contain front matter with `name: cellar` and a `description` that says to use the skill when reading, auditing or editing Excel workbooks.
5. THE Skill_File SHALL follow the build guide's template: import the workbook, call `explain_cell` to answer why a cell has its value, call `preflight_edit` before any edit with the `block` and `review` handling, and re-import then call `find_smells` after writing.
6. THE Skill_File SHALL state that Cellar checks structure and not business logic, and that no Findings does not mean the workbook is correct.
7. THE Skill_File SHALL state that Cellar is read-only and that the agent applies edits with its own tools.
8. THE Skill_File SHALL give every Cellar command as `node dist/cli/index.js <command>` and SHALL NOT use `npx cellar`, because `npx cellar` resolves to an unrelated package of that name on the npm registry.

### Requirement 22: Core protection and records

**User Story:** As a developer, I want Core to keep working and each milestone recorded, so that the project stays buildable and the AI-use statement stays accurate.

#### Acceptance Criteria

1. WHEN `npm test` runs at the end of each task, THE existing Cellar Core tests SHALL pass together with the tests this spec adds.
2. THE test suite SHALL include the existing check that fails WHEN any file under `src/core` imports a Node built-in, and THE new Core_Modules of this spec (Traversal_Module and Preflight) SHALL pass that check.
3. THE new code SHALL parameterise every Cypher value and match nodes by label and id.
4. THE AI_Use_Log SHALL gain an entry at the end of M3 and an entry at the end of M4.
5. THE project SHALL add no tests beyond those listed in Requirements 10 and 18.
6. THE project SHALL make one commit per task, with the task's work committed before the task is marked complete.
7. WHEN a task finishes, THE agent SHALL run `npm test`, and THE agent SHALL NOT mark the task complete until `npm test` has run and passed, except for the manual tasks owned by the user.

### Requirement 23: Manual MCP demo check

**User Story:** As the project owner, I want a manual end-to-end check with a real agent, so that I see the tools work as the demo needs.

#### Acceptance Criteria

1. THE tasks document SHALL list the demo check as a manual task assigned to the user, placed last.
2. WHEN the user performs the check, THE user SHALL connect the Cellar_MCP_Server to an agent and, on the Lemonade_Workbook, ask the agent to explain a total with `explain_cell`, run `find_smells`, and propose the edit `Assumptions!B3` to the value 5, which reaches the Plug at `Revenue!C20`.
3. WHEN the agent proposes that edit, THE `preflight_edit` tool SHALL return Verdict `review` with a `plug-will-not-update` Warning, and THE user SHALL confirm that the agent shows the Warnings before writing.
4. THE agent SHALL NOT mark the manual demo check complete.
