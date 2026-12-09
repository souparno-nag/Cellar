# Requirements Document

## Introduction

Cellar Core turns a spreadsheet into a graph of cells and references, stores the graph in one Relate `.rl` file, and answers trace, impact and query questions from that file. This spec covers milestones M0 to M2 of the Cellar master build guide: the repository scaffold, the Node and WASM spikes, the parser, formula analysis, graph builder, Relate store loader, and the `import`, `trace`, `impact` and `query` commands.

Out of scope for this spec: smells, preflight, the MCP server, the browser app, the evaluation harness, Enron corpus statistics, the README and the video. The design leaves extension points for them but does not build them.

Decisions confirmed with the user:
- The import-speed target applies to a workbook of about 10,000 cells.
- The `Runner` interface lives in `src/core`. The Node implementation lives in `src/cli`, so core imports no Node built-ins.
- The loader commits per batch and deletes the partial file on failure. It does not use one import-wide transaction.

## Glossary

- **Cellar**: The overall system described by the master build guide.
- **Cellar_CLI**: The `cellar` command-line program (commander, Node 18+) providing `import`, `trace`, `impact` and `query`.
- **Workbook_File**: An `.xlsx` or `.xls` file given to the importer.
- **Parser**: The `core/parse` module. It reads Workbook_File bytes with SheetJS into a Workbook_Model.
- **Workbook_Model**: The in-memory model of sheets, populated cells, formulas and defined names.
- **Tokenizer**: The `core/formula` component that splits a formula into operands, functions, operators, separators and parentheses.
- **Resolver**: The `core/formula` component that turns the references in a tokenized formula into cell, range and name targets, or into untraceable flags.
- **Untraceable_Reason**: One of `dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `broken-ref`.
- **R1C1_Form**: A formula written with references relative to its own cell, with absolute parts kept fixed.
- **Constant_Ignore_List**: The single file listing functions and argument positions whose numeric literals are not recorded as constants, plus the values 0 and 1.
- **Deriver**: The `core/derive` module. It computes neighbours, labels, strongly connected components and `level`.
- **SCC**: Strongly connected component, computed with an iterative Tarjan algorithm.
- **Level**: The longest chain of formulas from any input cell to a given cell.
- **Graph_Builder**: The `core/graph` module that produces a GraphBatch.
- **GraphBatch**: The set of node rows and relationship rows, with stable ids, for one workbook.
- **Stable_Id**: A readable string id: `Sheet!A1` for cells, `Sheet!C2:C40` for ranges, `name:Revenue` for names, `const:0.35` for constants.
- **Runner**: The interface `run(cypher, params) -> rows`, defined in `src/core`.
- **Node_Runner**: The Runner implementation over `@relate/relate`, located in `src/cli`.
- **Loader**: The component that writes a GraphBatch into a Store.
- **Store**: One Relate single-file database, `<name>.rl`, holding one workbook.
- **Query_File**: A `.cypher` file in `queries/` that starts with the header fields `name`, `title`, `why`, `severity` and `params`.
- **Core_Modules**: All code under `src/core`.
- **Golden_Workbook**: A mini-workbook written by a script, with an `expected.json` of node counts, relationship counts and specific edges.
- **Parse_Coverage**: The number of formulas with no Untraceable_Reason divided by the number of formulas.
- **Gate_Workbooks**: Five real workbooks: two authored by the user and three from the Enron sample.
- **Spike_Notes**: The file `docs/spike-notes.md`.

## Requirements

### Requirement 1: Repository scaffold and project rules

**User Story:** As a developer, I want a scaffolded TypeScript repository with the project rules written down, so that later milestones do not drift from the design.

#### Acceptance Criteria

1. THE Repository SHALL contain a TypeScript project in strict mode with Vitest, commander, a `.gitignore`, and the layout `src/core`, `src/cli`, `queries`, `samples`, `stores`, `test` and `docs`.
2. THE Repository SHALL declare Node 18 or later as the supported runtime in `package.json`.
3. THE `CLAUDE.md` file SHALL state these rules: Core_Modules import no Node built-ins, Cellar never guesses a reference, Cellar never recalculates formulas, and all Cypher values are passed as parameters.
4. THE `.gitignore` file SHALL exclude `data/` and `node_modules/`.
5. WHEN `npm test` is run on a clean checkout, THE Repository SHALL execute the Vitest suite and report its result.

### Requirement 2: Node spike

**User Story:** As a developer, I want a Node spike proving the Relate behaviours Cellar depends on, so that I find platform problems before building on them.

#### Acceptance Criteria

1. WHEN the Node spike runs, THE Node_Spike SHALL create three Cell nodes and two READS relationships in a spike Store using `@relate/relate`.
2. WHEN the Node spike runs, THE Node_Spike SHALL run an `ANY SHORTEST` query with an unbounded `+` quantifier over READS and print the reached cell ids.
3. WHEN the writing process exits successfully, THE Node_Spike SHALL reopen the Store with `readOnly: true` from a second process and print a query result.
4. IF the writing process fails, THEN THE Node_Spike SHALL report the failure and SHALL NOT attempt to reopen the Store.
5. THE Spike_Notes SHALL record the outcome of the Node spike, including the Relate version and any error text.

### Requirement 3: WASM spike

**User Story:** As a developer, I want a WASM spike, so that I learn early whether the browser build works, without blocking this spec.

#### Acceptance Criteria

1. WHEN the WASM spike page is loaded in Chrome, THE WASM_Spike SHALL create one node through `@relate/relate-wasm` in a module worker and read it back.
2. THE Spike_Notes SHALL record whether the WASM spike succeeded, with the Chrome version and any error text.
3. IF the WASM spike fails, THEN THE Spike_Notes SHALL record the failure and THE project SHALL continue with the remaining requirements of this spec.

### Requirement 4: Workbook parsing

**User Story:** As a user, I want Cellar to read my workbook faithfully, so that every later answer rests on correct cells and formulas.

#### Acceptance Criteria

1. THE Parser SHALL read Workbook_File bytes with SheetJS installed from the SheetJS CDN tarball, with formula reading enabled.
2. WHEN a Workbook_File is read, THE Parser SHALL produce for each populated cell its sheet, row, column, A1 address, SheetJS type, cached value and formula text.
3. WHEN a Workbook_File contains defined names, THE Parser SHALL record each name with its scope and `refers_to` text.
4. WHEN a sheet contains shared formulas, THE Parser SHALL record one formula per cell as expanded by SheetJS.
5. WHEN a sheet contains an array formula, THE Parser SHALL keep the formula text on the top-left anchor cell and record, for every other cell in the array range, a read of the anchor cell.
6. THE Parser SHALL keep the cached value saved in the Workbook_File and SHALL NOT recalculate any formula.
7. WHEN a formula cell has no cached value, THE Parser SHALL record the cell with an empty value and continue.
8. IF a Workbook_File cannot be read, THEN THE Parser SHALL raise an error that names the file and the cause.
9. THE Parser SHALL import no Node built-ins and SHALL accept bytes rather than a file path.

### Requirement 5: Formula tokenizing

**User Story:** As a developer, I want an own tokenizer with no GPL dependency, so that Cellar can split formulas correctly and stay permissively licensed.

#### Acceptance Criteria

1. THE Tokenizer SHALL split a formula into operands (reference, number, text, boolean, error), functions, operators, separators and parentheses.
2. WHEN a formula contains a double-quoted string, THE Tokenizer SHALL treat the string as one text operand and SHALL decode `""` as an escaped quote.
3. WHEN a formula contains a single-quoted sheet name, THE Tokenizer SHALL treat the name as part of the reference and SHALL decode `''` as an escaped apostrophe.
4. WHEN a formula contains an error literal such as `#REF!`, THE Tokenizer SHALL emit it as an error operand.
5. WHEN a formula contains square brackets, THE Tokenizer SHALL keep the bracketed text inside the enclosing operand.
6. WHEN a comma or an ampersand appears inside a string, THE Tokenizer SHALL NOT report it as a separator or operator.
7. THE Tokenizer SHALL depend on no GPL-licensed or commercially licensed library.
8. THE Tokenizer SHALL import no Node built-ins.

### Requirement 6: Reference resolution

**User Story:** As a user, I want every reference in a formula resolved to the right target, so that trace and impact follow real dependencies.

#### Acceptance Criteria

1. WHEN a formula contains a cell reference with any mix of `$` anchors, THE Resolver SHALL resolve it to that cell and record whether it is absolute.
2. WHEN a formula contains a range reference, THE Resolver SHALL resolve it to one range target with its bounds, row count, column count and size.
3. WHEN a formula contains a whole-column or whole-row reference, THE Resolver SHALL clip the range to the used range of the sheet and set `whole_axis` to true.
4. WHEN a reference names another sheet, THE Resolver SHALL resolve it on that sheet and set `cross_sheet` to true, including for sheet names containing spaces, `&` or an apostrophe.
5. WHEN a formula uses a defined name, THE Resolver SHALL resolve the name to its target and record the read with `via` equal to `name`.
6. WHEN a function argument list contains a union of references such as `SUM(A1:A5, C1:C5)`, THE Resolver SHALL resolve one read per part.
7. WHEN a formula contains `INDIRECT` or `OFFSET`, THE Resolver SHALL resolve the static arguments and flag the cell untraceable with reason `dynamic`.
8. WHEN a formula contains a 3D reference, THE Resolver SHALL flag the cell untraceable with reason `3d-ref`.
9. WHEN a formula contains a reference to an external workbook, THE Resolver SHALL flag the cell untraceable with reason `external`.
10. WHEN a formula contains a structured table reference, THE Resolver SHALL flag the cell untraceable with reason `table-ref`.
11. WHEN a formula contains a spill reference such as `A1#`, THE Resolver SHALL flag the cell untraceable with reason `spill`.
12. WHEN a formula contains `#REF!` in place of a reference, THE Resolver SHALL flag the cell with reason `broken-ref`.
13. IF a reference cannot be resolved, THEN THE Resolver SHALL record the cell as untraceable with a reason and SHALL NOT create a read to a guessed target.
14. WHEN a formula points directly at a blank cell, THE Resolver SHALL cause the Graph_Builder to create an `empty` Cell for that address.
15. THE Resolver SHALL import no Node built-ins.

### Requirement 7: R1C1 form, constants and function names

**User Story:** As a developer, I want a relative form, constants and function names recorded per formula, so that later smell and preflight specs can compare formulas without changing the importer.

#### Acceptance Criteria

1. WHEN a formula is analysed, THE Resolver SHALL produce its R1C1_Form with relative parts as offsets and absolute parts fixed, after uppercasing function names and removing whitespace.
2. WHEN two formulas in different cells are copies of one formula, THE Resolver SHALL produce identical R1C1_Form strings for them.
3. WHEN two formulas have different relative structure, THE Resolver SHALL produce different R1C1_Form strings for them.
4. WHEN a formula contains a numeric literal not excluded by the Constant_Ignore_List, THE Resolver SHALL record the literal in the cell's `consts` list.
5. THE Resolver SHALL exclude the values 0 and 1 and the arguments of `ROUND`, `VLOOKUP`, `INDEX`, `MATCH`, `LEFT`, `MID`, `RIGHT` and `CHOOSE` that serve as counts or positions, as defined in the Constant_Ignore_List.
6. THE Constant_Ignore_List SHALL live in one file so that it can be changed without editing resolver logic.
7. WHEN a formula is analysed, THE Resolver SHALL record the uppercase names of the functions it calls in the cell's `fns` list.

### Requirement 8: Derived properties

**User Story:** As a user, I want neighbours, labels, cycles and chain depth computed at import, so that queries stay simple Cypher.

#### Acceptance Criteria

1. THE Deriver SHALL compute, for each populated cell, the next populated cell below in the same column with its `gap`, and the next populated cell to the right in the same row with its `gap`.
2. THE Deriver SHALL set `gap_below` and `gap_right` to a non-negative value for every cell, independent of whether the cell is populated.
3. THE Deriver SHALL compute for each number or formula cell a row label by scanning left to the first text cell, and a column label by scanning up to the first text cell, at most 20 cells in each direction.
4. IF no text cell is found within 20 cells in a direction, THEN THE Deriver SHALL record no label for that direction.
5. THE Deriver SHALL compute strongly connected components with an iterative Tarjan algorithm that uses no recursion.
6. WHEN a strongly connected component contains more than one cell, or a cell reads itself, THE Deriver SHALL assign the same `scc` id to every cell in the component.
7. WHEN a long running-total column of at least 100,000 dependent cells is processed, THE Deriver SHALL complete without a stack overflow.
8. THE Deriver SHALL set `level` for each cell to the longest chain of formulas from any input cell, expanding ranges to their covered cells.
9. THE Deriver SHALL import no Node built-ins.

### Requirement 9: Graph batch

**User Story:** As a developer, I want one `GraphBatch` with stable ids, so that the Node loader and a future browser loader consume identical data.

#### Acceptance Criteria

1. THE Graph_Builder SHALL produce node rows for the labels Workbook, Sheet, Cell, Range, Name and Const, with the properties listed in the guide's Graph model.
2. THE Graph_Builder SHALL produce relationship rows for HAS_SHEET, HAS_CELL, READS, COVERS, USES_NAME, REFERS_TO, DOWN, RIGHT, LABELLED_BY and USES_CONST, with the properties listed in the guide's Graph model.
3. THE Graph_Builder SHALL assign each node its Stable_Id.
4. THE Graph_Builder SHALL classify each Cell as `formula`, `input`, `label` or `empty`, and SHALL create `empty` Cells only for addresses that a formula reads directly.
5. THE Graph_Builder SHALL create one READS relationship per distinct target per formula.
6. WHEN a formula reads a defined name, THE Graph_Builder SHALL create the USES_NAME relationship and a READS relationship with `via` equal to `name` to the name's target.
7. THE Graph_Builder SHALL create one shared Range node per distinct range and one COVERS relationship from the Range to each populated cell inside it.
8. WHEN the same workbook bytes are built twice, THE Graph_Builder SHALL produce identical GraphBatch contents.
9. THE Graph_Builder SHALL store the counts of cells, formulas and untraceable formulas on the Workbook node.
10. THE Graph_Builder SHALL import no Node built-ins.

### Requirement 10: Runner interface and Node implementation

**User Story:** As a developer, I want a Runner interface in core with a Node implementation outside core, so that the same queries can later run in the browser.

#### Acceptance Criteria

1. THE Core_Modules SHALL define a Runner interface with `run(cypher, params)` returning rows.
2. THE Node_Runner SHALL implement the Runner interface over `@relate/relate` and SHALL be located in `src/cli`.
3. WHEN the Node_Runner opens a Store for any command other than `import`, THE Node_Runner SHALL open it with `readOnly: true`.
4. WHEN `cypher` parameters are supplied, THE Node_Runner SHALL pass them as parameters and SHALL NOT interpolate values into the Cypher text.
5. IF Relate raises a `RelateError`, THEN THE Node_Runner SHALL surface its `gqlStatus`, `code` and `retryable` fields to the caller.

### Requirement 11: Query files

**User Story:** As a developer, I want trace, impact and schema as named Cypher files, so that every front end can later reuse the same queries.

#### Acceptance Criteria

1. THE Repository SHALL contain `queries/schema.cypher`, `queries/trace.cypher` and `queries/impact.cypher`.
2. THE Query_File for trace and impact SHALL begin with a header containing `name`, `title`, `why`, `severity` and `params`.
3. THE `schema.cypher` file SHALL create the unique constraints on `Cell.id`, `Range.id`, `Name.id` and `Const.id`, and the indexes listed in the guide's Schema section.
4. THE `trace.cypher` file SHALL return, for every precedent of `$id`, its id, kind, formula, value, step count, row label and column label, ordered by step count then id.
5. THE `impact.cypher` file SHALL return, for every dependent of any cell in `$ids`, its id, formula, minimum step count and whether it is an output, ordered by step count then id.
6. THE Query_Files for trace and impact SHALL traverse READS and COVERS using `ANY SHORTEST` with an unbounded `+` quantifier.
7. THE Query_Files SHALL take all values as parameters.
8. WHEN the guide's Cypher sketches fail against a Golden_Workbook Store, THE Query_Files SHALL be corrected until they return the expected rows.

### Requirement 12: Store loading

**User Story:** As a user, I want a complete, single-file store per workbook, so that the graph travels with the workbook and is never half-written.

#### Acceptance Criteria

1. WHEN a GraphBatch is loaded, THE Loader SHALL run the statements of `schema.cypher` before any node or relationship rows.
2. THE Loader SHALL load nodes before relationships.
3. THE Loader SHALL send rows with `UNWIND $rows` in batches of about 2,000 rows and commit after each batch.
4. THE Loader SHALL match every node by id with its label, and SHALL load each relationship type separately per target label so that the id index is used.
5. THE Loader SHALL remove properties whose value is null before sending rows, and SHALL send only string, number, boolean and list-of-those property values.
6. WHEN the output path already holds a file, THE Loader SHALL delete it before writing.
7. IF any load statement fails, THEN THE Loader SHALL delete the partial `.rl` file and report the error.
8. IF any load statement fails, THEN THE Loader SHALL delete the entire partial `.rl` output file, including every batch committed before the failure, so that no separate rollback of committed batches is required.
9. WHEN a load completes, THE Loader SHALL log the number of rows loaded and rows per second.

### Requirement 13: Import command

**User Story:** As a user, I want `cellar import book.xlsx` to produce one `.rl` store and tell me how well it understood the workbook.

#### Acceptance Criteria

1. WHEN the user runs `cellar import <file>`, THE Cellar_CLI SHALL parse the file, build the GraphBatch, and write one Store.
2. WHERE the user supplies `-o <path>`, THE Cellar_CLI SHALL write the Store to that path.
3. WHERE the user does not supply `-o`, THE Cellar_CLI SHALL write the Store to `stores/<file base name>.rl`.
4. WHEN an import completes successfully, THE Cellar_CLI SHALL print the counts of sheets, cells, formulas, ranges and names, the Parse_Coverage, and the number of formulas per Untraceable_Reason.
5. IF an import fails, THEN THE Cellar_CLI SHALL print an error that names the failed stage (`parse`, `build` or `load`) and the cause, and SHALL NOT print the counts, the Parse_Coverage or the Untraceable_Reason breakdown.
6. THE Cellar_CLI SHALL run each import in its own process and release the Store before the process exits.
7. IF the input file is missing or unreadable, THEN THE Cellar_CLI SHALL print an error naming the file and exit with a non-zero code without creating a Store.
8. IF an import fails at any stage, THEN THE Cellar_CLI SHALL leave no `.rl` file at the output path and exit with a non-zero code.
9. WHEN a workbook of about 10,000 cells is imported, THE Cellar_CLI SHALL complete the import in under 2 seconds.
10. THE Cellar_CLI SHALL support both `.xlsx` and `.xls` input.

### Requirement 14: Trace command

**User Story:** As a user, I want to ask why a cell has its value, so that I see the chain of inputs behind it with labels.

#### Acceptance Criteria

1. WHEN the user runs `cellar trace <store> <cell>`, THE Cellar_CLI SHALL run `trace.cypher` with the cell id as a parameter and print every precedent nearest first.
2. THE Cellar_CLI SHALL print, for each precedent, its id, kind, formula, value, step count, row label and column label.
3. IF the cell id does not exist in the Store, THEN THE Cellar_CLI SHALL print an error naming the cell id and exit with a non-zero code.
4. WHEN a trace runs on a workbook of about 10,000 cells, THE Cellar_CLI SHALL return in under 1 second.
5. IF `ANY SHORTEST` is slower than 1 second or refused on such a workbook, THEN THE Cellar_CLI SHALL use a TypeScript breadth-first search that issues one hop per query, and the design documentation SHALL record this fallback.

### Requirement 15: Impact command

**User Story:** As a user, I want to see what changes if a cell changes, so that I know the blast radius of an edit.

#### Acceptance Criteria

1. WHEN the user runs `cellar impact <store> <cell>...`, THE Cellar_CLI SHALL run `impact.cypher` with the cell ids as a parameter and print every dependent with its step count.
2. THE Cellar_CLI SHALL mark each dependent that no other cell reads as an output.
3. IF any given cell id does not exist in the Store, THEN THE Cellar_CLI SHALL print an error naming that id and exit with a non-zero code.
4. WHEN an impact query runs on a workbook of about 10,000 cells, THE Cellar_CLI SHALL return in under 1 second.
5. IF `ANY SHORTEST` is slower than 1 second or refused on such a workbook, THEN THE Cellar_CLI SHALL use the same TypeScript breadth-first fallback as Requirement 14, and the design documentation SHALL record it.

### Requirement 16: Query command

**User Story:** As a user, I want to run my own Cypher against a store, so that I can inspect the graph for debugging and demos.

#### Acceptance Criteria

1. WHEN the user runs `cellar query <store> "<cypher>"`, THE Cellar_CLI SHALL open the Store read-only, run the statement and print the rows.
2. IF the statement attempts to write to the Store, THEN THE Cellar_CLI SHALL print Relate's error and exit with a non-zero code, leaving the Store unchanged.
3. IF the Store path does not exist, THEN THE Cellar_CLI SHALL print an error naming the path and exit with a non-zero code without creating a file.

### Requirement 17: Golden tests

**User Story:** As a developer, I want reproducible mini-workbooks with expected graphs, so that parser errors are caught before real files are used.

#### Acceptance Criteria

1. THE Repository SHALL contain a script that writes nine Golden_Workbooks with SheetJS: `basic`, `cross-sheet`, `names`, `anchors`, `whole-column`, `strings`, `untraceable`, `arrays` and `cycle`.
2. THE Repository SHALL contain an `expected.json` for each Golden_Workbook listing node counts, relationship counts and specific edges.
3. WHEN `npm test` runs, THE Vitest suite SHALL build each Golden_Workbook into an in-memory Store and compare it with its `expected.json`.
4. THE `strings` Golden_Workbook SHALL include `"a,b"&A1` and `"Total:"` and SHALL expect no reads created from text inside the strings.
5. THE `untraceable` Golden_Workbook SHALL include `INDIRECT`, `OFFSET`, an external reference and a table reference, and SHALL expect each to carry its Untraceable_Reason and no guessed READS.
6. THE `cycle` Golden_Workbook SHALL contain two cells that read each other and SHALL expect both to share one `scc` id.
7. THE `anchors` Golden_Workbook SHALL contain `$A$1`, `A$1` and `$A1` filled down and across and SHALL expect identical R1C1_Form strings for copied cells.
8. WHEN all nine Golden_Workbook tests pass, THE project SHALL consider the parser milestone (M1) exit met.

### Requirement 18: Unit tests for core algorithms

**User Story:** As a developer, I want focused unit tests on the algorithms most likely to be wrong, so that failures are located quickly.

#### Acceptance Criteria

1. THE test suite SHALL contain unit tests for the Tokenizer covering quoted strings, quoted sheet names, error literals and bracketed text.
2. THE test suite SHALL contain unit tests for the Resolver covering each reference form in Requirement 6.
3. THE test suite SHALL contain unit tests for R1C1_Form covering copied formulas and one differing formula.
4. THE test suite SHALL contain unit tests for the SCC computation covering a self-read, a two-cell cycle, an acyclic chain, and a chain long enough to overflow a recursive implementation.

### Requirement 19: Core purity

**User Story:** As a developer, I want core to stay free of Node APIs, so that the browser build can reuse it later.

#### Acceptance Criteria

1. THE Core_Modules SHALL import no Node built-in modules.
2. THE test suite SHALL include a check that fails WHEN any file under `src/core` imports a Node built-in module.
3. THE Core_Modules SHALL expose the GraphBatch, the Runner interface and the Query_Files as extension points.
4. THE extension points SHALL be usable by later specs without changes to the importer.
5. THE TypeScript compiler (`tsc`) SHALL verify the extension points through type-checking, and THE test suite SHALL NOT contain a separate test for them.

### Requirement 20: Manual verification gate

**User Story:** As the project owner, I want an explicit manual check on real workbooks, so that I trust the parser before building smells and preflight on it.

#### Acceptance Criteria

1. THE gate SHALL apply to five Gate_Workbooks: two authored by the user and three from the Enron sample.
2. WHEN a Gate_Workbook is imported, THE user SHALL confirm that the import completes and that the printed counts and Parse_Coverage are plausible.
3. THE user SHALL select 10 formulas per Gate_Workbook and confirm that each formula's `trace` precedents match the spreadsheet application's Trace Precedents.
4. THE user SHALL confirm that `trace` and `impact` answer in under 1 second on each Gate_Workbook.
5. THE tasks document SHALL list the gate as a manual task assigned to the user.
6. THE agent SHALL NOT mark the gate task as complete.
7. IF a Gate_Workbook fails the gate, THEN THE user SHALL record the failing construct in `docs/spike-notes.md` and the project SHALL treat it as untraceable with a reason, or fix the Parser, before the gate is repeated.
8. IF a Gate_Workbook fails to import, THEN THE gate SHALL treat the failure as a gate failure under the remediation process of criterion 7.
