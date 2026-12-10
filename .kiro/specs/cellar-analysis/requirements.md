# Requirements Document

## Introduction

Cellar Analysis adds the smell pack, preflight and the agent layer on top of Cellar Core. This spec covers milestones M3 and M4 of the build guide: six v1 smells as Cypher files, `cellar smells`, a golden workbook for them, the three hand-authored demo workbooks and their committed stores, `cellar preflight`, the MCP server with `cellar mcp`, `.mcp.json`, and the Claude Code skill.

Cellar Core (M0 to M2) is finished. This spec builds on it and does not rework it. The one allowed importer change is the `arith` Cell property.

Out of scope: smells v2 (`broken-reference`, `long-chain`, `feature-envy`, `untraceable`), `search_labels`, `cellar diff`, the evaluation harness, Enron statistics, the browser page, the README and the video. Kiro's own MCP config in `.kiro/settings/` is not edited.

Decisions carried over from Cellar Core and the user's brief (not re-decided here):
- `trace` and `impact` use the TypeScript breadth-first search, not `ANY SHORTEST`, which took 24 s on a long chain. Preflight and the MCP tools reuse that search.
- Import checkpoints the store before exiting. Every other command opens it read-only.
- Cross-workbook links in `.xls` files are tagged `broken-ref`, not `external`. That is not fixed here.
- Two read-only opens of one store can run side by side (checked on 2026-12-10 with `relate serve --mcp stdio --read-only` and a Node read-only open at the same time).

Decisions made while writing this spec (each is easy to reverse; see "Open points" at the end):
- `reads-blank-or-text` requires arithmetic for both blank and text targets. The guide's prose says "arithmetic reading a blank cell or a text label", but its Cypher sketch drops the arithmetic condition for blank targets. The prose wins.
- `range-stops-short` needs a sibling exclusion. A yearly `SUM(Revenue!F5:F16)` sits next to `SUM(Revenue!F17:F28)`, so the cell after the first range is data of the second. The guide's sketch would flag every yearly total of a monthly block. The refinement is in the design.
- `.mcp.json` and the skill call `node dist/cli/index.js`, not `npx cellar`. The repo does not link its own bin, so `npx cellar` fails from a clean clone.

## Glossary

- **Smell**: A named Cypher check for a silent error. Every smell returns the columns `smell`, `cell`, `severity`, `evidence`.
- **Finding**: One row returned by a Smell.
- **Smell_File**: A `.cypher` file in `queries/smells/` with the header `name`, `title`, `why`, `severity`, `params`.
- **Preflight_File**: A `.cypher` file in `queries/preflight/` with the same header.
- **Smell_Runner**: The code that runs Smell_Files against a Store through a Runner and returns sorted Findings.
- **Traversal_Module**: The breadth-first trace and impact code, moved from `src/cli/bfs-fallback.ts` to `src/core/`.
- **Arith_Flag**: The Cell property `arith`, true on a formula cell whose formula contains an operator among `+ - * / ^`.
- **Smells_Golden**: Golden workbook 10, `samples/golden/smells.xlsx`, with `smells.expected.json`.
- **Planted_Example**: A cell in Smells_Golden that a given Smell must report.
- **Near_Miss**: A cell in Smells_Golden that looks like a Smell but must not be reported.
- **Demo_Workbooks**: `samples/lemonade.xlsx`, `samples/lemonade-clean.xlsx` and `samples/rr-style.xlsx`, authored by the user.
- **Answer_Key**: `samples/lemonade.errors.md`, the list of planted errors in `lemonade.xlsx`, each with its location and the Smell that must report it.
- **Edit**: One proposed change: `{cell, formula}` or `{cell, value}`.
- **Preflight**: The pipeline that checks a list of Edits against a Store and returns a Preflight_Report. It never writes.
- **Preflight_Report**: `{verdict, changes, warnings, suggestions}` as in the design.
- **Warning**: One entry of `warnings`: `code`, `severity`, `cell`, `message`, plus code-specific fields.
- **Verdict**: `ok`, `review` or `block`.
- **Blocking_Code**: A Warning code that forces `block`: `creates-cycle`, `broken-reference`, `unknown-name`, `unknown-sheet`.
- **Changed_Set**: The Edit cells plus every dependent of them, from one multi-source impact search.
- **Run**: A maximal sequence of formula cells that are neighbours with gap 0 on one axis and share one R1C1 form.
- **MCP_Server**: `src/mcp/server.ts`, a stdio server built with `@modelcontextprotocol/sdk` and `zod`.
- **Agent_Contract**: Call `preflight_edit` before every workbook edit. If the verdict is not `ok`, show the warnings to the user before writing. After writing, re-import and run `find_smells` to confirm nothing new appeared.
- **Skill_File**: `.claude/skills/cellar/SKILL.md`.
- **Cellar_CLI**: The existing `cellar` program, with `smells`, `preflight` and `mcp` added.
- **Store**, **Runner**, **Node_Runner**, **Golden_Workbook**, **Stable_Id**: as defined in Cellar Core.

## Requirements

### Requirement 1: Arithmetic flag on formula cells

**User Story:** As a smell author, I want to know whether a formula does arithmetic, so that `reads-blank-or-text` can ignore functions such as `SUM(B1)` and `COUNTA`.

#### Acceptance Criteria

1. WHEN the importer builds a formula Cell, THE Graph_Builder SHALL set `arith` to `true` if the tokenized formula contains an operator token among `+`, `-`, `*`, `/` and `^`, including a prefix minus, and to `false` otherwise.
2. THE Graph_Builder SHALL derive `arith` from tokens, so an operator character inside a string literal or a quoted sheet name does not count.
3. THE Graph_Builder SHALL NOT set `arith` on cells that are not formulas.
4. THE Core_Modules SHALL contain one shared function that decides `arith` from a token list, and Preflight SHALL call that function for a proposed formula.
5. THE `arith` change SHALL be the only change to the importer, the Resolver, the Tokenizer, the Deriver and the schema made by this spec.
6. WHEN the change is committed, THE stores `stores/budget.rl` and `stores/edge-cases.rl` SHALL be re-imported and committed in the same task.
7. WHEN `npm test` runs after the change, THE existing golden tests SHALL still pass without edits to their `expected.json` files.

### Requirement 2: Shared traversal in core

**User Story:** As a developer, I want preflight and the MCP tools to reuse the trace and impact search, so that there is one implementation.

#### Acceptance Criteria

1. THE Traversal_Module SHALL live in `src/core/` and depend only on the `Runner` interface.
2. WHEN the Traversal_Module is moved, THE `trace` and `impact` commands SHALL import it from its new location and keep their output byte-identical.
3. THE Traversal_Module SHALL NOT be copied: `src/cli/bfs-fallback.ts` SHALL be removed or reduced to a re-export.
4. THE Traversal_Module SHALL accept an optional depth limit for trace, so `explain_cell` can stop at `max_steps`.
5. THE Preflight and the MCP_Server SHALL NOT run `impact.cypher` or `trace.cypher`.
6. THE `src/core` modules SHALL still import no Node built-ins and no `@relate/*` package.

### Requirement 3: Smell file format and Smell_Runner

**User Story:** As a user, I want every smell to be a documented query with the same output, so that the CLI, the MCP server and later the browser render findings the same way.

#### Acceptance Criteria

1. THE Repository SHALL contain these Smell_Files in `queries/smells/`: `inconsistent-formula.cypher`, `hardcoded-in-formula-run.cypher`, `range-stops-short.cypher`, `repeated-constant.cypher`, `reads-blank-or-text.cypher`, `circular-reference.cypher`.
2. THE first lines of every Smell_File SHALL be the header comments `name`, `title`, `why`, `severity`, `params`, and `name` SHALL equal the file name without its extension.
3. THE `severity` in the header SHALL be the severity the guide gives: `high` for `inconsistent-formula`, `hardcoded-in-formula-run`, `range-stops-short` and `circular-reference`, `medium` for `repeated-constant` and `reads-blank-or-text`.
4. THE statement in every Smell_File SHALL return exactly the columns `smell`, `cell`, `severity`, `evidence`, in that order.
5. THE `smell` column SHALL equal the file's `name`, the `severity` column SHALL equal the header severity, and `evidence` SHALL be a map.
6. THE Smell_Files SHALL pass every value as a parameter, never by string concatenation, and SHALL match nodes by label and id where they match by id.
7. WHEN a smell has a DOWN version and a RIGHT version, THE Smell_File SHALL contain both, joined by `UNION` in one statement, and each row's `evidence` SHALL include `axis` with the value `col` or `row`.
8. THE Smell_Runner SHALL run each Smell_File through a Runner with its params, and SHALL return Findings sorted by severity (`high`, `medium`, `low`, `info`), then `cell`, then `smell`.
9. IF one cell is reported twice by the same smell, once on each axis, THEN THE Smell_Runner SHALL return both rows, distinguished by `evidence.axis`.
10. THE Smell_Runner SHALL read no files itself: the Smell_File text and header are passed in by `src/cli`, so the runner can sit in `src/core`.

### Requirement 4: Smell `inconsistent-formula`

**User Story:** As a reviewer, I want to see the one formula that differs from its neighbours, so that I catch a copy-down mistake.

#### Acceptance Criteria

1. THE `inconsistent-formula` smell SHALL report a formula cell whose R1C1 form differs from that of its neighbour above and its neighbour below, when those two neighbours are formula cells with gap 0 and have the same R1C1 form as each other.
2. THE `inconsistent-formula` smell SHALL also report the same pattern with the neighbours to the left and to the right.
3. THE `evidence` SHALL contain `axis`, `formula`, `neighbour` and `neighbour_formula`.
4. THE `inconsistent-formula` smell SHALL NOT report a cell at the end of a run, a cell whose two neighbours differ from each other, or a cell whose neighbour is separated by a gap.
5. THE `inconsistent-formula` smell SHALL NOT report a typed number between two formulas. That is `hardcoded-in-formula-run`.

### Requirement 5: Smell `hardcoded-in-formula-run`

**User Story:** As a reviewer, I want to find a typed number sitting inside a column or row of formulas, so that I find plugs that will not update.

#### Acceptance Criteria

1. THE `hardcoded-in-formula-run` smell SHALL report an `input` cell with a numeric value that has a formula cell directly above and below it (gap 0), where the two formulas have the same R1C1 form.
2. THE `hardcoded-in-formula-run` smell SHALL also report the same pattern with the formula cells to the left and to the right.
3. THE `evidence` SHALL contain `axis`, `value` and `neighbour_formula`.
4. THE `hardcoded-in-formula-run` smell SHALL NOT report a typed number at the start or end of a run, a typed number between two formulas with different R1C1 forms, or a typed number separated from the formulas by a gap.

### Requirement 6: Smell `range-stops-short`

**User Story:** As a reviewer, I want to find an aggregate that leaves out data directly next to its range, so that I catch the Reinhart-Rogoff error.

#### Acceptance Criteria

1. THE `range-stops-short` smell SHALL report a formula cell that reads a single-column range of 3 or more rows whose last covered cell is followed directly (gap 0) by a numeric cell of the same kind that the formula does not read through any of its ranges.
2. THE `range-stops-short` smell SHALL also report the starts-late variant: the cell directly before the first covered cell is numeric, of the same kind, and not read by the formula.
3. THE `range-stops-short` smell SHALL NOT report the cell that holds the formula itself as the left-out cell.
4. THE `range-stops-short` smell SHALL NOT report a left-out cell that is itself a formula reading the same range, such as an `AVERAGE` stacked under a `SUM` of a formula block.
5. THE `range-stops-short` smell SHALL NOT report a left-out cell that is read through a range by a sibling formula, where the sibling is a formula cell directly to the left, right, above or below the formula (gap 0). This is the yearly total over a block of monthly cells, next to the total of the next block.
6. THE `evidence` SHALL contain `range`, `first_left_out` and `variant` (`stops-short` or `starts-late`).
7. THE `range-stops-short` smell SHALL NOT report ranges of fewer than 3 rows, ranges followed by a blank gap, ranges followed by a cell of a different kind or type, or complete ranges.

### Requirement 7: Smell `repeated-constant`

**User Story:** As a reviewer, I want to find a magic number typed into several formulas, so that I can move it into one input cell.

#### Acceptance Criteria

1. THE `repeated-constant` smell SHALL report each `Const` node used by at least `$min_uses` distinct formula cells, with `$min_uses` passed as a parameter and set to 3 by the Smell_Runner.
2. THE `cell` column SHALL be the first used-in cell id in ascending order, and the `evidence` SHALL contain `value`, `used_in` and `cells` (the first 10 ids in ascending order).
3. THE `repeated-constant` smell SHALL NOT report a constant used in fewer than `$min_uses` formulas.
4. THE `repeated-constant` smell SHALL NOT report the values on the Constant_Ignore_List, because the Core never records them.

### Requirement 8: Smell `reads-blank-or-text`

**User Story:** As a reviewer, I want to find arithmetic that reads a blank cell or a text label, so that I catch a multiplication by nothing.

#### Acceptance Criteria

1. THE `reads-blank-or-text` smell SHALL report a formula cell with `arith = true` that has a direct `READS` to a cell of kind `empty` or kind `label`.
2. THE `evidence` SHALL contain `target` and `target_kind`.
3. THE `reads-blank-or-text` smell SHALL NOT report a formula without arithmetic that reads such a cell, such as `=SUM(B1)` or `=COUNTA(A1)`.
4. THE `reads-blank-or-text` smell SHALL NOT report a read through a range, and SHALL NOT report arithmetic that reads a populated numeric cell.

### Requirement 9: Smell `circular-reference`

**User Story:** As a reviewer, I want every circular reference listed, so that I can remove it.

#### Acceptance Criteria

1. THE `circular-reference` smell SHALL return one Finding per distinct `scc` value, with `cell` set to the first member id in ascending order and `evidence.cells` listing all members in ascending order.
2. THE `circular-reference` smell SHALL read the `scc` property and SHALL NOT traverse the graph.
3. THE `circular-reference` smell SHALL NOT report a long chain of formulas that each read the one before.

### Requirement 10: `cellar smells`

**User Story:** As a user, I want to list the findings of a store from the command line.

#### Acceptance Criteria

1. WHEN the user runs `cellar smells <store>`, THE Cellar_CLI SHALL open the Store read-only, run all six smells and print a table with the columns severity, smell, cell and evidence, sorted by severity then cell.
2. WHEN the user passes `--only <names>`, THE Cellar_CLI SHALL run only the named smells. `<names>` is a comma-separated list, and the option may be repeated.
3. IF a name in `--only` is not a known smell, THEN THE Cellar_CLI SHALL print the unknown name and the list of known names, exit non-zero and run nothing.
4. WHEN the user passes `--json`, THE Cellar_CLI SHALL print a JSON array of Findings with `evidence` as an object, and print nothing else on stdout.
5. IF there are no findings, THEN THE Cellar_CLI SHALL print `No smells found.` in table mode and `[]` in JSON mode, and exit 0.
6. IF the Store does not exist, THEN THE Cellar_CLI SHALL print an error naming the path and exit non-zero, and SHALL NOT create a file.
7. THE `cellar smells` command SHALL NOT write to the Store.

### Requirement 11: Smells golden workbook

**User Story:** As the author of the smell queries, I want one workbook that proves each query finds its target and ignores near-misses.

#### Acceptance Criteria

1. THE `scripts/make-golden.ts` SHALL write `samples/golden/smells.xlsx` and the hand-written `samples/golden/smells.expected.json`, written before the smell queries.
2. THE Smells_Golden SHALL contain, for each of the six smells, at least one Planted_Example, and for `inconsistent-formula` and `hardcoded-in-formula-run` one on each axis, and for `range-stops-short` one of each variant.
3. THE Smells_Golden SHALL contain for each smell at least one Near_Miss from this list, and every item SHALL be present:
   - `inconsistent-formula`: the last cell of a run that differs; a cell between two neighbours that differ from each other.
   - `hardcoded-in-formula-run`: a typed number at the start of a run (an opening balance); a typed number between two formulas with different R1C1 forms.
   - `range-stops-short`: a complete range; a range of 2 rows; a range followed by a blank gap and then data; a `SUM` directly above its range's end; a yearly total over a block of monthly cells next to the total of the next block; an `AVERAGE` stacked under a `SUM` of a formula block.
   - `repeated-constant`: a constant used in only two formulas; `ROUND(x, 2)` repeated in three formulas.
   - `reads-blank-or-text`: `=SUM(B1)` with B1 blank; arithmetic reading a populated number.
   - `circular-reference`: a long chain where each formula reads the one before.
4. THE `smells.expected.json` SHALL list the graph counts in the format the existing golden tests read, plus `findings` (each `{smell, cell}`) and `absentFindings` (each `{smell, cell}`) for every Near_Miss.
5. WHEN the golden tests run, THE Smell_Runner SHALL return exactly the Findings listed in `findings`, with no others, and none from `absentFindings`.
6. WHEN the golden tests run, THE `smells` workbook SHALL also pass the existing graph-count comparison and the existing in-memory Store comparison.
7. THE existing golden workbooks SHALL be unchanged.

### Requirement 12: Demo workbooks, authored by the user

**User Story:** As the project owner, I want to author the demo workbooks myself, from exact instructions, so that the planted errors are known and the cached values are real.

#### Acceptance Criteria

1. THE tasks SHALL include one manual task, marked for the user only, with cell-by-cell instructions for `lemonade-clean.xlsx`, then for `lemonade.xlsx` with the five planted errors, then for `rr-style.xlsx`.
2. THE manual task SHALL come before the task that checks smells against the Demo_Workbooks.
3. THE manual task SHALL include the exact template of `samples/lemonade.errors.md`, with, for each planted error, the cell, the typed content, the Smell that must report it and any secondary Smell that also reports it.
4. THE manual task SHALL state that the files are saved from a spreadsheet application, so cached values exist.
5. THE `lemonade.xlsx` and `lemonade-clean.xlsx` SHALL differ only in the planted errors, and `lemonade-clean.xlsx` SHALL have no planted error.
6. THE `rr-style.xlsx` SHALL be labelled on its first sheet as a synthetic reproduction of the published pattern, not their data.
7. WHEN the user confirms the workbooks exist, THE agent SHALL import the three into `stores/lemonade.rl`, `stores/lemonade-clean.rl` and `stores/rr-style.rl` and commit the workbooks, the Answer_Key and the stores.
8. THE agent SHALL NOT create or edit the Demo_Workbooks or the Answer_Key itself.

### Requirement 13: Smell results on the demo workbooks

**User Story:** As the project owner, I want the smells to find every planted error and nothing in the clean twin.

#### Acceptance Criteria

1. WHEN `cellar smells stores/lemonade.rl` runs, THE Cellar_CLI SHALL report every error listed in the Answer_Key, on the cell and with the smell the key names.
2. WHEN `cellar smells stores/lemonade-clean.rl` runs, THE Cellar_CLI SHALL report none of the errors listed in the Answer_Key.
3. THE task SHALL print every finding on `lemonade-clean.rl` and record it in `docs/spike-notes.md`, so the user can judge any finding that is not in the key. The target is zero findings.
4. WHEN `cellar smells stores/rr-style.rl` runs, THE Cellar_CLI SHALL report `range-stops-short` on each `AVERAGE` cell that stops at row 44 while the data runs to row 49.
5. IF a Smell_File misses a planted error or flags the clean twin, THEN THE fix SHALL be made in that Smell_File and proven again on Smells_Golden, and SHALL NOT change the importer or the Demo_Workbooks.
6. THE results, with the command run, SHALL be recorded in `docs/spike-notes.md`.

### Requirement 14: Preflight input and pipeline

**User Story:** As an agent or a person, I want to ask what an edit will do before I make it.

#### Acceptance Criteria

1. WHEN the user runs `cellar preflight <store> --cell <id> --formula "=..."`, THE Cellar_CLI SHALL run Preflight for one formula Edit.
2. WHEN the user runs `cellar preflight <store> --cell <id> --value <n>`, THE Cellar_CLI SHALL run Preflight for one value Edit.
3. WHEN the user runs `cellar preflight <store> --edits <path>`, THE Cellar_CLI SHALL read `{"edits": [...]}` from the file, or from standard input when `<path>` is `-`, and run Preflight for all Edits together.
4. THE Cellar_CLI SHALL print the Preflight_Report as a readable summary by default and as the JSON of the report with `--json`.
5. IF an Edit has both or neither of `formula` and `value`, or the input has no Edits, or `--cell` is combined with `--edits`, THEN THE Cellar_CLI SHALL print the problem and exit 1 without running Preflight.
6. THE Cellar_CLI SHALL exit 0 whenever a Preflight_Report is produced, whatever its Verdict.
7. THE Preflight SHALL accept at most 50 Edits per call and SHALL reject more with an error.
8. THE Preflight SHALL open the Store read-only and SHALL NOT write to it, to the workbook or to any other file.
9. THE Preflight SHALL parse each proposed formula with the existing Tokenizer and Resolver, using the Store's Sheet and Name nodes as the workbook description.
10. THE Preflight SHALL run the checks in the guide's order: validate, blast radius, formula to value, plugs, runs, cycle, range bounds, blank or text reads.
11. THE Preflight SHALL run every query with parameters and SHALL match nodes by label and id.
12. THE Preflight SHALL put each query in a Preflight_File, except the Traversal_Module hops.

### Requirement 15: Preflight checks

**User Story:** As an agent, I want precise warnings with a code, a severity and the cells involved.

#### Acceptance Criteria

1. WHEN an Edit names a sheet that is not in the Store, THE Preflight SHALL emit `unknown-sheet` and skip the remaining checks for that Edit.
2. WHEN a proposed formula contains a name that is not defined, or a sheet qualifier that is not in the Store, THE Preflight SHALL emit `unknown-name` or `unknown-sheet` respectively, and skip the remaining checks for that Edit.
3. WHEN a proposed formula contains `#REF!`, THE Preflight SHALL emit `broken-reference` and skip the remaining checks for that Edit.
4. WHEN an Edit's cell does not exist in the Store and lies outside its sheet's used range, THE Preflight SHALL emit `unknown-cell` (severity high) and skip the remaining checks for that Edit.
5. WHEN a proposed formula contains a construct the Resolver marks `dynamic`, `3d-ref`, `external`, `table-ref`, `spill` or `name-expr`, THE Preflight SHALL emit `untraceable-reference` (severity medium) naming the reason, and SHALL continue with the other checks.
6. THE Preflight SHALL compute the Changed_Set with one multi-source impact search over all Edit cells, and report `changes.cells` as the size of the Changed_Set, `changes.outputs` as its cells that nothing reads (at most 50, ascending) and `changes.max_steps` as the largest step count (0 if there are no dependents).
7. WHEN a `value` Edit targets a formula cell, THE Preflight SHALL emit `formula-to-value` (severity high).
8. WHEN a typed numeric cell has a formula cell on each side along one axis (gap 0), where one of them is in the Changed_Set and the other has the same R1C1 form, and the typed cell is not itself an Edit cell, THE Preflight SHALL emit `plug-will-not-update` (severity high) for the plug, with the plug's value and the changed cell beside it. THE Preflight SHALL check both axes and both sides.
9. WHEN a formula Edit changes a cell that belongs to a Run of 3 or more cells so that the new R1C1 form no longer equals the Run's form, and not every member of the Run is edited to that same new form in this call, THE Preflight SHALL emit `breaks-run` (severity high) with `run` (for example `P&L!C5:C20`) and SHALL add the `apply-to-run` suggestion listing the other Run members that are not Edit cells.
10. WHEN a formula Edit changes a cell whose old R1C1 form differs from its two neighbours on one axis, which agree with each other, so that the new form equals theirs, THE Preflight SHALL emit `fixes-run` (severity info) with the Run.
11. WHEN the new precedents of a formula Edit include the Edit cell itself, or a cell that depends on the Edit cell, or a cell that depends on another Edit cell in a way that returns to the first (a cycle through several Edits), THE Preflight SHALL emit `creates-cycle` (severity high) naming the cells on the loop.
12. WHEN a formula Edit replaces a formula that read a range with a formula that reads an overlapping range of the same width (same columns) or same height (same rows), THE Preflight SHALL list the populated cells that stop being counted as `range-shrinks` (severity high) and the ones that start being counted as `range-grows` (severity medium), at most 50 ids each.
13. WHEN a proposed formula does arithmetic and reads a cell directly that is `empty`, `label` or missing from the Store, and that cell is not given a value or formula by another Edit in the same call, THE Preflight SHALL emit `reads-blank-or-text` (severity medium) with the target.
14. THE Preflight SHALL NOT recalculate any value.

### Requirement 16: Verdict and report shape

**User Story:** As an agent, I want a single verdict I can act on and the same JSON every time.

#### Acceptance Criteria

1. IF any Warning has a Blocking_Code, THEN THE Preflight SHALL return Verdict `block`.
2. IF no Warning has a Blocking_Code and any Warning has severity `high`, THEN THE Preflight SHALL return Verdict `review`.
3. IF no Warning has a Blocking_Code and none has severity `high`, THEN THE Preflight SHALL return Verdict `ok`.
4. THE Blocking_Codes SHALL be `creates-cycle`, `broken-reference`, `unknown-name` and `unknown-sheet`, each with severity `high`.
5. THE Preflight_Report SHALL have the keys `verdict`, `changes` (`cells`, `outputs`, `max_steps`), `warnings` and `suggestions`, and SHALL add `truncated` (boolean) when any list was capped.
6. THE `warnings` list SHALL be capped at 100, sorted by severity (`high`, `medium`, `low`, `info`), then `code`, then `cell`.
7. THE Preflight SHALL NOT return `ok` with a high-severity Warning, and SHALL still report the blast radius when it returns `block`, for the Edits that passed validation.

### Requirement 17: Preflight tests

**User Story:** As the author, I want every warning code and every verdict covered, because the guide asks for it.

#### Acceptance Criteria

1. THE Repository SHALL contain one Vitest test for each Warning code: `unknown-sheet`, `unknown-name`, `broken-reference`, `unknown-cell`, `untraceable-reference`, `formula-to-value`, `plug-will-not-update`, `breaks-run`, `fixes-run`, `creates-cycle`, `range-shrinks`, `range-grows` and `reads-blank-or-text`.
2. THE Repository SHALL contain one test for each Verdict: `ok`, `review` and `block`.
3. THE tests SHALL build their Store in memory from small workbooks written in the test, and SHALL NOT read the committed stores.
4. THE tests SHALL assert the code, the severity and the cells of each Warning, and the Verdict.
5. NO other tests SHALL be added by this spec, apart from those in Requirement 11.

### Requirement 18: MCP server

**User Story:** As an agent user, I want a Cellar server my agent can connect to over stdio.

#### Acceptance Criteria

1. THE MCP_Server SHALL be in `src/mcp/server.ts`, use stdio and use `@modelcontextprotocol/sdk` with `zod` schemas.
2. WHEN the user runs `cellar mcp <store>`, THE Cellar_CLI SHALL start the MCP_Server for that Store.
3. THE MCP_Server SHALL open the Store with `readOnly: true` and SHALL NOT create the Store if it is missing; IF the Store does not exist, THEN THE Cellar_CLI SHALL print an error naming the path to stderr and exit non-zero.
4. THE MCP_Server SHALL write only MCP protocol messages to stdout and everything else to stderr.
5. WHILE `relate serve --mcp stdio --read-only` has the same Store open, THE MCP_Server SHALL still open it and answer.
6. THE MCP_Server SHALL register exactly four tools: `explain_cell`, `blast_radius`, `find_smells` and `preflight_edit`.
7. THE MCP_Server SHALL NOT register `search_labels`.
8. IF a tool call fails, THEN THE MCP_Server SHALL return a tool error with a message naming the problem (for example the missing cell id), and SHALL keep running.
9. THE `package.json` SHALL list `@modelcontextprotocol/sdk` and `zod` as dependencies.

### Requirement 19: MCP tools

**User Story:** As an agent, I want tools shaped for tasks, with descriptions that tell me when to call them.

#### Acceptance Criteria

1. THE `explain_cell` tool SHALL take `cell` and `max_steps` (default 6) and return the precedents up to that depth, nearest first, each with `cell`, `kind`, `formula`, `value`, `steps`, `row_label` and `col_label`, plus a one-line `derivation`, at most 100 precedents, with `truncated: true` when the list was capped or `max_steps` cut off deeper precedents.
2. THE `blast_radius` tool SHALL take `cells` (a list of ids) and return `dependents_count`, `outputs_count`, `outputs` (at most 50 ids), `dependents` (at most 50, each with `cell`, `formula`, `steps`, `is_output`) and `truncated`.
3. THE `find_smells` tool SHALL take `only` (list of smell names, optional) and `min_severity` (`high`, `medium`, `low`, `info`; default `info`), and return `findings` in the four-column shape (at most 100, sorted as in Requirement 3.8), `total` and `truncated`.
4. THE `preflight_edit` tool SHALL take `edits`, a list of `{cell, formula}` or `{cell, value}`, and return the Preflight_Report of Requirement 16.
5. THE description of every tool SHALL be written as an instruction to the agent, saying when to call it.
6. THE description of `preflight_edit` SHALL contain the Agent_Contract in full, and SHALL say that a `block` verdict means do not write.
7. THE description of `find_smells` SHALL say that no findings does not mean the workbook is correct.
8. IF a `cell` id is not in the Store, THEN `explain_cell` and `blast_radius` SHALL return a tool error naming the id.
9. IF `only` contains an unknown smell name, THEN `find_smells` SHALL return a tool error listing the known names.
10. THE tools SHALL reuse the Traversal_Module, the Smell_Runner and the Preflight, and SHALL NOT duplicate their logic.
11. THE tools SHALL NOT write to the Store.

### Requirement 20: Registration and skill

**User Story:** As an agent user, I want the repo to register both servers and teach the agent the workflow.

#### Acceptance Criteria

1. THE Repository SHALL contain `.mcp.json` in its root, registering `cellar` (`node`, with `dist/cli/index.js`, `mcp` and `./stores/lemonade.rl`) and `relate` (`relate serve --mcp stdio --database ./stores/lemonade.rl --read-only`).
2. THE Repository SHALL NOT change `.kiro/settings/mcp.json` or any other file in `.kiro/settings/`.
3. THE Repository SHALL contain `.claude/skills/cellar/SKILL.md` following the guide's template: the front matter `name: cellar` and the `description`, the four numbered steps, and the closing line that Cellar checks structure, not business logic.
4. THE Skill_File SHALL state the Agent_Contract and SHALL use `node dist/cli/index.js import <file> -o stores/<name>.rl` for the import step.
5. THE `CLAUDE.md` file SHALL NOT be edited, except to add the three new commands to its command list if it has one.

### Requirement 21: Constraints and regression

**User Story:** As the maintainer, I want the project rules to hold for the new code.

#### Acceptance Criteria

1. THE existing Cellar Core tests SHALL pass after every task of this spec.
2. THE Repository SHALL import no GPL dependency and SHALL need no API key.
3. THE new code in `src/core` SHALL import no Node built-ins and no `@relate/*` package, and the existing no-Node-imports test SHALL pass.
4. THE new Cypher SHALL be parameterised, SHALL match nodes by label and id, and every new `.cypher` file SHALL start with the header.
5. THE smell and preflight code SHALL NOT use recursion for graph walks of unbounded depth.
6. WHEN a task is finished, THE agent SHALL commit its work, staging files by name, before the next task starts.
7. WHEN the final checkpoint is reached, THE `docs/ai-use.md` file SHALL have an entry for this spec.

### Requirement 22: Manual agent check

**User Story:** As the project owner, I want to see the agent flow work with my own eyes.

#### Acceptance Criteria

1. THE tasks SHALL end with one manual task for the user, not marked done by the agent, to connect the MCP_Server to an agent and run the demo flow on lemonade.
2. THE manual task SHALL list these steps: explain a total, find smells, preflight an edit that reaches the planted plug, confirm the agent shows the warnings before writing.

## Open points

1. **Plugs in the demo.** The guide's error list has one typed number in the Revenue block, but its demo flow says the preflight finds "two plugs". This spec plants one (`Revenue!C20`), as the list says. If you want two, add a second row to the Answer_Key (for example `Revenue!D30`) and tell me.
2. **Launch command.** `.mcp.json` and the skill use `node dist/cli/index.js`, not the guide's `npx cellar`. The guide's form needs the package installed or linked, and `dist/` is not committed, so a clean clone must run `npm install && npm run build` first. Say so if you want `npx cellar` anyway.
3. **Unknown cell.** The guide says an Edit cell must exist or be blank inside the used range, but gives no verdict for a cell outside it. This spec emits `unknown-cell` as a high-severity warning, which gives `review`, not `block`.
4. **Warnings outside the guide's list.** `unknown-cell`, `untraceable-reference`, `fixes-run`, `range-shrinks` and `range-grows` need codes and severities the guide does not give. They are listed in the design table and are easy to change.
5. **Demo prompt.** The lemonade workbook has one monthly growth assumption (`Assumptions!B2`), not one per year. The guide's prompt "Raise the 2027 growth assumption to 7%" becomes "Raise the monthly growth assumption to 7%" in the manual check.
