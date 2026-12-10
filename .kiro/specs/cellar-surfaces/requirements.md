# Requirements Document

## Introduction

Cellar Surfaces is the third and last spec. It covers milestones M5 to M9 of the Cellar master build guide: the evaluation (error injection, corpus statistics, hand-check sheet), the README, the smoke script, the browser page, the GitHub Pages deployment and the submission checklist.

Cellar Core and Cellar Analysis are finished and committed. This spec builds on them and does not rework them. The only change to existing code allowed is what the browser needs to reuse `src/core` and the `.cypher` files without Node built-ins.

The deadline is Friday 22:00 IST, a hard stop. Requirements are ordered so that a submittable project exists early: evaluation numbers, README and smoke script come before the browser page.

Decisions carried in from the owner, not to be re-decided:
- `trace`, `impact`, preflight and the MCP tools use the TypeScript breadth-first search in `src/core/traversal.ts`, not `ANY SHORTEST`, because `ANY SHORTEST` took 24 s on a long chain. The README says so and gives the reason. The README never lists `ANY SHORTEST` as a relied-on feature.
- `npx cellar` is not used anywhere. Commands are `node dist/cli/index.js <command>` after `npm run build`, or an npm script.
- `import` checkpoints the store. Every other command opens it read-only.
- The WASM spike passed in headless Chrome (`docs/spike-notes.md`). The page reuses its setup.
- Links to other workbooks in `.xls` files are tagged `broken-ref`, not `external`. The README limitations say so.
- Enron files live in `data/enron/` and are never committed. Only scripts, hashes and aggregate numbers are committed.

Out of scope: smells v2, `search_labels`, `cellar diff`, extension packaging, the agent A/B comparison, the browser query box, and every item in the project-wide scope guard. Tests are limited to one check that the evaluation runner is reproducible under a fixed seed.

Cut order when behind, from the first item to cut: (1) stretch items, which are out of scope here; (2) smells v2, out of scope here; (3) the Cytoscape graph panel (Requirement 11); (4) hand-checked findings from 40 to 20 and corpus from 50 to 15 workbooks (Requirements 3 and 4); (5) the browser page entirely (Requirements 10 to 13). Requirements 1, 2, 5, 6, 7, 14 and 15 are never cut. Cuttable requirements are marked **[CUTTABLE n]**, where n is the position in the cut order.

## Glossary

- **Cellar_CLI**: The `cellar` command-line program, run as `node dist/cli/index.js <command>` after `npm run build`.
- **Core_Modules**: All code under `src/core`. It imports no Node built-ins.
- **Store**: One Relate database holding one workbook. On disk it is a `.rl` file; in the evaluation and the browser it is an in-memory database.
- **Smell_Pack**: The six v1 smell queries in `queries/smells/`.
- **Finding**: One row from a smell query with the columns `smell`, `cell`, `severity` and `evidence`.
- **Eval_Runner**: The script behind `npm run eval`, in `eval/`.
- **Seed**: The integer given by `--seed` that fixes every random choice of the Eval_Runner.
- **Operator**: One of the six error-injection operators: `truncate-range`, `formula-to-value`, `off-by-one-ref`, `bury-constant`, `ref-to-blank`, `add-cycle`.
- **Expected_Smell**: The smell an Operator should trigger: `range-stops-short`, `hardcoded-in-formula-run`, `inconsistent-formula`, `repeated-constant`, `reads-blank-or-text`, `circular-reference` respectively.
- **Base**: A workbook that mutants are made from: `samples/lemonade-clean.xlsx` or an Enron workbook with no untraceable formulas.
- **Site**: A place in a Base where an Operator can be applied.
- **Mutant**: A copy of a Base, held in memory as a SheetJS workbook object, with one error injected at one Site.
- **Injected_Cell**: The cell an Operator changed, or the formula cell that holds the changed range.
- **New_Finding**: A Finding on a Mutant that is absent from the Base, matched on `smell` and `cell`.
- **Detected**: A Mutant is Detected when it has a New_Finding of the Expected_Smell on the Injected_Cell.
- **Recall**: For one Operator, Detected Mutants divided by all Mutants.
- **Precision**: For one Operator, New_Findings on the Injected_Cell divided by all New_Findings.
- **Injection_Results**: `eval/results/injection.json` and its Markdown table `eval/results/injection.md`.
- **Corpus_Sample**: 30 to 50 Enron workbooks with formulas, fetched into `data/enron/` by the fetch script.
- **Corpus_Stats**: The output of `cellar stats <dir>`, written to `eval/results/corpus.json`.
- **Parse_Coverage**: Fully traced formulas divided by all formulas in a workbook.
- **Handcheck_Sheet**: `eval/handcheck.csv`, 40 random Enron Findings with an empty `label` column.
- **README**: `README.md`, in the Devpost template of the build guide.
- **Smoke_Script**: `scripts/smoke.sh`.
- **Page**: The static browser page in `web/`.
- **Page_Worker**: The module worker that parses the workbook, loads it into an in-memory Relate database and answers queries.
- **Demo_Workbook**: `samples/lemonade.xlsx`, bundled with the Page.
- **Pages_Workflow**: The GitHub Action that builds the Page and publishes it to GitHub Pages under `/Cellar/`, the path of the repository `souparno-nag/Cellar`. GitHub Pages paths are case-sensitive.
- **Submission_Checklist**: The final checklist in the build guide, recorded in `docs/submission-checklist.md`.
- **Manual_Task**: A task only the owner can do. A Manual_Task is listed but never marked done by the agent.

## Requirements

### Requirement 1: Injection operators

**User Story:** As the project owner, I want six seeded error-injection operators, so that the evaluation measures whether each smell finds a known error.

#### Acceptance Criteria

1. THE Eval_Runner SHALL provide the six Operators, each defined in the build guide's Evaluation table.
2. WHEN an Operator is applied to a Base, THE Eval_Runner SHALL list the Sites in that Base where the Operator applies.
3. WHEN an Operator is applied at a Site, THE Eval_Runner SHALL change the in-memory SheetJS workbook object of the Base and write nothing to the original file.
4. THE Eval_Runner SHALL inject exactly one error into each Mutant.
5. WHEN the Operator is `truncate-range`, THE Eval_Runner SHALL shrink the end of a single-column aggregate range by 1 to 5 rows, chosen with the Seed.
6. WHEN the Operator is `formula-to-value`, THE Eval_Runner SHALL replace one formula in a run of identical formulas with its cached value.
7. WHEN the Operator is `bury-constant`, THE Eval_Runner SHALL replace a reference to an input cell with the input's number in at least 3 formulas.
8. WHEN the Operator is `add-cycle`, THE Eval_Runner SHALL make an upstream input cell read a downstream formula cell.
9. IF a Base has no Site for an Operator, THEN THE Eval_Runner SHALL record zero Mutants for that Base and Operator and continue.

### Requirement 2: Evaluation run and reproducibility

**User Story:** As a judge, I want `npm run eval -- --seed 42` to give the same numbers every time, so that I can trust the table in the README.

#### Acceptance Criteria

1. THE project SHALL provide the npm script `eval` that runs the Eval_Runner and accepts `--seed <integer>`.
2. THE Eval_Runner SHALL use `samples/lemonade-clean.xlsx` and 10 to 20 Enron workbooks as Bases, where each Enron Base has no untraceable formulas.
3. WHEN the Eval_Runner has Sites for a Base and Operator, THE Eval_Runner SHALL choose up to 20 Sites with a random generator initialised from the Seed.
4. THE Eval_Runner SHALL load each Base and each Mutant into its own `:memory:` Store through the normal parse, derive, build and load pipeline.
5. WHEN a Mutant is evaluated, THE Eval_Runner SHALL run every smell in the Smell_Pack on the Base and on the Mutant and compute the New_Findings.
6. THE Eval_Runner SHALL compute Recall and Precision for each Operator.
7. THE Eval_Runner SHALL write `eval/results/injection.json` with the Seed, the Base file names, and per Operator the Mutant count, Detected count, Recall and Precision.
8. THE Eval_Runner SHALL write `eval/results/injection.md` as a Markdown table whose columns are those of the README table template: error type, Mutants, Detected, Recall, Precision of new findings.
9. WHEN the Eval_Runner runs twice with the same Seed and the same Bases, THE Eval_Runner SHALL write byte-identical `injection.json` files.
10. THE Eval_Runner SHALL exclude timestamps and absolute paths from `injection.json`.
11. IF a Mutant fails to parse or load, THEN THE Eval_Runner SHALL record the Operator, the Base and the error message in `injection.json`, count the Mutant as not Detected, and continue.
12. THE project SHALL include one test that runs the Eval_Runner twice on `samples/lemonade-clean.xlsx` with Seed 42 and asserts equal `injection.json` content, and no other new test.
13. THE existing tests SHALL continue to pass.
14. IF an Operator has zero Sites in every Base, THEN THE Eval_Runner SHALL record that Operator with zero Mutants, zero Detected, and Recall and Precision set to null.
15. WHEN an Operator has null Recall and Precision, THE Eval_Runner SHALL include that Operator in `injection.json` and show `N/A` for Recall and Precision in its row of `injection.md`.
16. THE Eval_Runner SHALL draw every random choice from a seeded pseudo-random number generator initialised from the Seed, and SHALL call neither `Math.random` nor `Date`.
17. IF `data/enron/` is empty or missing, THEN THE Eval_Runner SHALL run on `samples/lemonade-clean.xlsx` alone and exit with status 0.

### Requirement 3: Corpus statistics command and Enron fetch **[CUTTABLE 4: corpus from 50 to 15 workbooks]**

**User Story:** As the project owner, I want per-workbook and aggregate statistics over the Enron sample, so that the README reports real-world numbers.

#### Acceptance Criteria

1. THE Cellar_CLI SHALL provide the command `stats <dir>`.
2. WHEN `stats <dir>` runs, THE Cellar_CLI SHALL import each spreadsheet file in `<dir>` into a `:memory:` Store.
3. WHEN a file is imported, THE Cellar_CLI SHALL record sheets, cells, formula cells, Parse_Coverage, untraceable counts per reason code, longest chain, Findings per smell and import time in milliseconds.
4. THE Cellar_CLI SHALL compute for the directory the share of workbooks with at least one Finding of each smell, and the median and slowest import time.
5. THE Cellar_CLI SHALL compute the overall Parse_Coverage and the number of workbooks.
6. THE Cellar_CLI SHALL write the result to `eval/results/corpus.json`, with workbook entries identified by file name and SHA-256 and with no cell contents.
7. IF a file cannot be parsed, THEN THE Cellar_CLI SHALL record the file name and the error message, count the file as failed, and continue with the next file.
8. THE Corpus_Sample SHALL be fetched by an extension of `scripts/fetch-enron-gate.sh` or by a new fetch script, which downloads 30 to 50 Enron workbooks that contain formulas into `data/enron/` and appends their source paths and SHA-256 hashes to a committed hash list.
9. IF fewer than 30 workbooks with formulas can be fetched, THEN THE fetch script SHALL report the count it reached and stop without error, so that the cut to 15 workbooks can be taken.
10. WHEN a workbook is an old `.xls` that yields no formulas, THE fetch script SHALL skip the file and record the reason in the hash list.
11. THE repository SHALL contain no file from `data/enron/` in the working tree or in git history.
12. THE fetch script SHALL target 30 to 50 workbooks on every run, independent of any cut applied to the Corpus_Sample size used by `stats`.
13. IF `<dir>` contains no spreadsheet files, THEN THE Cellar_CLI SHALL write `eval/results/corpus.json` with a workbook count of zero and exit with status 0.

### Requirement 4: Hand-check sheet **[CUTTABLE 4: from 40 to 20 findings]**

**User Story:** As the project owner, I want a sheet of 40 random real findings, so that I can label them and report an honest precision on real workbooks.

#### Acceptance Criteria

1. WHEN the Handcheck_Sheet is generated, THE Cellar_CLI SHALL select 40 Findings at random from the Corpus_Sample with a fixed Seed.
2. THE Handcheck_Sheet SHALL have the columns `workbook`, `smell`, `cell`, `severity`, `evidence`, `label` and `notes`, with `label` and `notes` empty.
3. THE Handcheck_Sheet SHALL contain only formulas and labels as evidence, and no other cell contents.
4. THE Handcheck_Sheet SHALL be generated directly after the corpus run, before the evaluation, so that the owner can label it while the agent works on the remaining tasks.
5. IF the Corpus_Sample has fewer than 40 Findings, THEN THE Cellar_CLI SHALL write all Findings and report the count.
6. THE README SHALL contain a hand-checked line with blank counts until the owner has labelled the sheet (Manual_Task A).

### Requirement 5: README

**User Story:** As a judge, I want a short README in the Devpost template with numbers I can reproduce, so that I can judge the project without running it.

#### Acceptance Criteria

1. THE README SHALL follow the section order of the build guide's README skeleton: title and links, Use case, How it uses Relate, Setup and run, Where the data lives, Results, Limitations, Tools data and AI use, License.
2. THE README SHALL contain fewer than 1,000 words, counted with `wc -w`.
3. THE README SHALL contain the strings `Mode: single file`, the graph model (nodes Cell, Range, Sheet, Name, Const; relationships READS, COVERS, DOWN, RIGHT, LABELLED_BY, USES_CONST) and the Relate features actually used.
4. THE README "How it uses Relate" section SHALL state that `trace`, `impact`, preflight and the MCP tools use a TypeScript breadth-first search and that `ANY SHORTEST` took 24 s on a long chain.
5. THE README SHALL NOT list `ANY SHORTEST` as a Relate feature the project relies on.
6. THE README SHALL NOT contain the string `npx cellar`.
7. THE README Setup section SHALL use `npm install`, `npm run build` and `node dist/cli/index.js <command>` for every Cellar command.
8. THE README SHALL state that `import` writes and checkpoints the store and that every other command opens it read-only.
9. THE README Results section SHALL contain the injection table copied from `eval/results/injection.md`, the Parse_Coverage line and the speed figures.
10. THE README SHALL take every number from `eval/results/`, `docs/spike-notes.md` or `samples/lemonade.errors.md`.
11. THE README Limitations section SHALL state: no recalculation; the untraceable reference kinds; Chrome only for the Page; the browser import cap; and that links to other workbooks in `.xls` files are tagged `broken-ref`, not `external`.
12. THE README SHALL credit Hermans and Murphy-Hill for the Enron spreadsheets dataset, Hermans, Pinzger and van Deursen for the spreadsheet smell catalogue, and ExceLint, with links.
13. THE README SHALL summarise AI use in at most 150 words, from `docs/ai-use.md`.
14. THE README SHALL state that no API key is needed.
15. THE README SHALL show Enron data only as aggregate numbers.
16. THE README SHALL have placeholders for the live demo link and the video link, which the owner fills in (Manual_Tasks).
17. THE README SHALL present the 24 s `ANY SHORTEST` timing as a benchmark comparison that explains why the TypeScript breadth-first search was chosen, and SHALL describe `ANY SHORTEST` as a rejected alternative.
18. IF `eval/results/corpus.json` has a workbook count of zero, THEN THE README SHALL mark every Enron figure as pending and state no invented number.

### Requirement 6: Smoke script

**User Story:** As a judge, I want one script that proves a clean clone works, so that I can trust the project runs without secrets.

#### Acceptance Criteria

1. THE Smoke_Script SHALL run `npm ci`, `npm run build`, an import of `samples/lemonade.xlsx` into a temporary store, and the `smells` command on that store.
2. THE Smoke_Script SHALL use `set -euo pipefail` and exit non-zero when any step fails.
3. WHEN the `smells` output is read, THE Smoke_Script SHALL check that it lists exactly the six findings in `samples/lemonade.errors.md`, and fail otherwise.
4. THE Smoke_Script SHALL run without any environment variable holding an API key.
5. THE Smoke_Script SHALL write only to a temporary directory outside the repository tree and delete it on exit.
6. THE Smoke_Script SHALL print the Node version and require Node 18 or later.
7. WHEN the Smoke_Script runs in a fresh `git clone` of the repository on Linux, THE Smoke_Script SHALL exit with status 0.
8. WHEN the Smoke_Script starts, THE Smoke_Script SHALL check that no API key environment variable is set, and SHALL print the result of that check on its own line, separate from the result of the other steps.
9. THE Smoke_Script SHALL read no API key environment variable and SHALL need none to complete.
10. IF a step of the Smoke_Script fails, THEN THE Smoke_Script SHALL print the name of the failing step before exiting non-zero.

### Requirement 7: Browser-ready core

**User Story:** As the project owner, I want the Page to reuse the existing parser, builder and queries, so that the browser and the CLI give the same answers.

#### Acceptance Criteria

1. THE Page_Worker SHALL import the parser, derive, graph-builder, smell-runner and traversal code from `src/core` without copying it.
2. THE Page_Worker SHALL load every `.cypher` file through Vite `?raw` imports and parse it with `parseQueryFile`.
3. THE Page_Worker SHALL implement the `Runner` interface over `RelateDb` from `@relate/relate-wasm`.
4. THE Page_Worker SHALL load the graph in `UNWIND $rows` batches of about 2,000 rows without explicit transactions.
5. THE Page_Worker SHALL strip `null` properties before sending them to the engine.
6. IF a statement returns an error envelope, THEN THE Page_Worker SHALL discard the `RelateDb` instance and create a fresh `new RelateDb()` before the next load.
7. IF `isWasmTrap(err)` is true, THEN THE Page_Worker SHALL report that the engine has stopped and require a page reload.
8. THE Core_Modules SHALL continue to import no Node built-ins.
9. IF the loader in `src/cli/loader.ts` holds logic the Page_Worker needs, THEN the batch-building part SHALL move to `src/core` with no change in behaviour, and the Node loader SHALL call it.
10. IF the loader in `src/cli/loader.ts` holds no logic the Page_Worker needs, THEN THE project SHALL leave `src/cli/loader.ts` unchanged.

### Requirement 8: Page loading and the demo workbook **[CUTTABLE 5: browser page]**

**User Story:** As a judge, I want to open a link, press one button and see the graph work, so that I can try Cellar without installing anything.

#### Acceptance Criteria

1. THE Page SHALL be a Vite project in `web/` that builds to static files.
2. THE Page SHALL show a drop zone and a "Try the demo workbook" button.
3. WHEN the user presses "Try the demo workbook", THE Page SHALL load the bundled Demo_Workbook.
4. WHEN the user drops a `.xlsx` or `.xls` file, THE Page SHALL pass its bytes to the Page_Worker, and THE Page SHALL upload nothing to any server.
5. WHILE a workbook is loading, THE Page SHALL show the stage and progress posted by the Page_Worker.
6. WHEN loading finishes, THE Page SHALL show the file name and the counts of sheets, cells and formula cells.
7. IF a workbook has more than 50,000 formula cells, THEN THE Page SHALL refuse to load it and tell the user to use the Cellar_CLI.
8. IF a file cannot be parsed, THEN THE Page SHALL show the error message and keep the previous workbook displayed.
9. THE Page SHALL state that it was tested in Chrome and that it is single-threaded.
10. THE Page SHALL build the engine URL from `import.meta.env.BASE_URL` so that it loads under `/Cellar/` and under `/`.
11. THE Page SHALL copy `relate.js`, `relate_bg.wasm`, `trap.js` and `snippets` from `@relate/relate-wasm` into `web/public/relate/` by an npm script, and SHALL NOT commit those copied files.
12. WHEN lemonade.xlsx is loaded in Chrome, THE Page SHALL finish loading with no console error.

### Requirement 9: Grid and highlighting **[CUTTABLE 5: browser page]**

**User Story:** As a user, I want to click a cell and see what feeds it and what it feeds, so that I can follow a number across sheets.

#### Acceptance Criteria

1. THE Page SHALL show sheet tabs and the used range of the selected sheet as a table.
2. THE Page SHALL tint input cells, grey label cells, leave formula cells plain, and outline in red every cell that has a Finding.
3. WHEN the user clicks a cell, THE Page SHALL compute its precedents with `traceBfs` and its dependents with `impactBfs` through the Page_Worker.
4. WHEN precedents are computed, THE Page SHALL highlight them in one colour on every sheet, and highlight dependents in a second colour.
5. WHEN a precedent lies on a sheet other than the selected one, THE Page SHALL mark that sheet's tab with the precedent count.
6. THE Page SHALL provide a toggle that switches between precedent mode, dependent mode and both.
7. WHEN the user clicks a cell in lemonade.xlsx that depends on other sheets, THE Page SHALL highlight its precedents on those sheets.
8. THE Page SHALL show the clicked cell's formula, cached value and level in a detail line.

### Requirement 10: Smells panel and Show the Cypher **[CUTTABLE 5: browser page]**

**User Story:** As a judge, I want the findings listed and the queries visible, so that I can see Relate doing the work.

#### Acceptance Criteria

1. WHEN loading finishes, THE Page_Worker SHALL run the Smell_Pack and THE Page SHALL list the Findings with severity, smell, cell and evidence, sorted by severity.
2. WHEN lemonade.xlsx is loaded, THE Page SHALL list the six findings in `samples/lemonade.errors.md`.
3. WHEN the user clicks a Finding row, THE Page SHALL select its sheet and cell in the grid and highlight it.
4. THE Page SHALL provide a "Show the Cypher" toggle.
5. WHILE "Show the Cypher" is on, THE Page SHALL show under each panel the text of the `.cypher` file that produced it.
6. WHILE "Show the Cypher" is on, THE Page SHALL show the query count and elapsed milliseconds as "N queries, X ms on Relate WASM".
7. WHERE a panel's data comes from the TypeScript breadth-first search, THE Page SHALL show the hop query text and say that the traversal runs in TypeScript.
8. THE Page SHALL contain no query box.
9. WHERE a panel's data comes from the TypeScript breadth-first search, WHILE "Show the Cypher" is on, THE Page SHALL hide the Cypher display for that panel and show only the hop query text and the note that the traversal ran in TypeScript.

### Requirement 11: Graph panel **[CUTTABLE 3: first to cut]**

**User Story:** As a viewer, I want a picture of the neighbourhood of a cell, so that the video shows a graph.

#### Acceptance Criteria

1. WHEN the user clicks a cell, THE Page SHALL draw a Cytoscape.js graph of that cell and its neighbours up to 3 steps in each direction.
2. THE Page SHALL colour nodes by sheet and draw Ranges as small rectangles.
3. THE Page SHALL lay out the graph with the built-in `breadthfirst` layout and no Cytoscape plugin.
4. IF the neighbourhood has more than 300 nodes, THEN THE Page SHALL draw the first 300 by step count and show how many were left out.
5. IF this requirement is cut, THEN THE Page SHALL keep Requirements 8 to 10 and the README SHALL not mention a graph panel.

### Requirement 12: Deployment **[CUTTABLE 5: browser page]**

**User Story:** As a judge, I want a public link that works, so that I can open the demo in Chrome.

#### Acceptance Criteria

1. THE Pages_Workflow SHALL run `npm ci`, the engine copy script and `vite build` with base `/Cellar/`, and publish the build output to GitHub Pages.
2. THE Pages_Workflow SHALL run on push to the default branch and on manual dispatch.
3. THE Pages_Workflow SHALL use only the permissions GitHub Pages deployment requires and no secrets.
4. WHEN the deployed site serves `relate_bg.wasm`, THE site SHALL return the header `Content-Type: application/wasm`, checked with `curl -I` and recorded in `docs/spike-notes.md`.
5. IF the site returns another content type for the wasm file, THEN THE project SHALL record the fallback behaviour and the console warning in `docs/spike-notes.md`.
6. WHEN the deployed Page is opened in a fresh Chrome profile and the demo button is pressed, THE Page SHALL highlight precedents across sheets (Manual_Task D checks this).
7. THE `web/dist/` directory SHALL stay out of git.
8. IF the fresh-Chrome demo does not highlight precedents across sheets, THEN THE agent SHALL record Manual_Task D as failed and SHALL block deployment sign-off.

### Requirement 13: AI-use log and docs

**User Story:** As the project owner, I want the AI-use log to cover this spec, so that the Devpost statement is complete.

#### Acceptance Criteria

1. WHEN the evaluation, README, Page and deployment are finished, THE AI-use log `docs/ai-use.md` SHALL have one entry per milestone M5 to M7 stating what the agent wrote and a placeholder for what the owner changed.
2. THE `docs/spike-notes.md` SHALL record the eval run (Seed, Bases, date), the corpus run and the deployment check.
3. THE `docs/build-guide.md` and the existing specs SHALL be left unchanged.

### Requirement 14: Submission checklist and repository hygiene

**User Story:** As the project owner, I want a verified checklist before submitting, so that nothing disqualifying ships.

#### Acceptance Criteria

1. THE project SHALL provide `docs/submission-checklist.md` with the build guide's Final checklist, each item marked by the agent as checked, failed or manual.
2. WHEN the checklist is run, THE agent SHALL verify that a licence file (MIT) exists and that `package.json` names the same licence.
3. WHEN the checklist is run, THE agent SHALL verify that no file under `data/` and no `.xls` file from the Enron sample appears in `git log --all --name-only`.
4. WHEN the checklist is run, THE agent SHALL scan the working tree and git history for key-like strings (for example `sk-`, `API_KEY`, `Bearer `) and report any match.
5. WHEN the checklist is run, THE agent SHALL verify that the committed Stores in `stores/` exist, that the README names where they are and the single-file mode, and that the README has no `npx cellar`.
6. WHEN the checklist is run, THE agent SHALL verify that `scripts/smoke.sh` passes in a fresh clone.
7. WHEN the checklist is run, THE agent SHALL verify that every link in the README resolves, except the owner's placeholders.
8. THE checklist SHALL list the Relate logo and mascot as unmodified and nothing in the README as implying Neo4j endorsement.
9. THE checklist SHALL list the Manual_Tasks and leave each unmarked.
10. IF the key-like string scan finds a match, THEN THE agent SHALL mark the corresponding checklist item as failed and SHALL block submission.

### Requirement 15: Manual tasks

**User Story:** As the project owner, I want the work only I can do listed in the spec, so that I do not lose time before the deadline.

#### Acceptance Criteria

1. THE tasks document SHALL list these Manual_Tasks and the agent SHALL NOT mark any of them done:
   - A: label the 40 rows in `eval/handcheck.csv` as real problem, deliberate pattern or Cellar mistake, then fill the README hand-checked line;
   - B: record the 2-minute video and the live Claude Code preflight demo, upload it publicly or unlisted, and put the link in the README;
   - C: confirm the repository `souparno-nag/Cellar` is public (it is, as of Friday 01:30 IST), add the topics `relate` and `relate-neo4j-hackathon`, and enable GitHub Pages with the Actions source;
   - D: open the deployed Page in a fresh Chrome profile and press the demo button;
   - E: fill in the Devpost form, including the AI statement, and submit by Friday 22:00 IST.
2. WHEN the owner reports Manual_Task A done, THE agent SHALL update the README hand-checked line from the labelled counts and from nothing else.
3. WHEN the owner reports Manual_Task A done, THE agent SHALL perform the README hand-checked update whether or not Manual_Task A appears in the tasks document.

## Notes

- Requirement 5.4 already states the TypeScript breadth-first search and the 24 s figure. Criterion 5.17 adds the benchmark-comparison and rejected-alternative framing instead of rewriting 5.4.
- Requirement 7.9 already makes the loader move conditional. Criterion 7.10 adds the "otherwise leave it unchanged" case.
- Requirement 6.4 is split into 6.8 (a start-of-run key check reported separately) and 6.9 (no key read or needed). Overall success stays in 6.7.
- Requirement 3.8 already states 30 to 50 workbooks. Criterion 3.12 adds only the independence from the cut in Requirement 4.
- Requirement 10.7 already requires the hop query text and the TypeScript note. Criterion 10.9 adds hiding the Cypher display.
- Recommendation 3 (Pages deploy needs no secrets) is already stated in 12.3 and is not repeated.
- Recommendation 5 (commit the Enron hash manifest, never the files) is already stated in 3.8 and 3.11 and is not repeated.
- Recommendation 1 is covered by 2.17, 3.13 and 5.18. Recommendation 2 is covered by 2.16. Recommendation 4 is covered by 6.10.
- Where the clarifications left a choice open, the chosen default is: the empty-corpus `stats` run writes a zero-count `corpus.json` rather than failing; the API key check in 6.8 runs at the start of the script.
