# Implementation Plan: Cellar Surfaces

## Overview

Implements milestones M5 to M9 on top of the finished Core and Analysis specs, in the design's delivery order so that a submittable project exists before the browser page is started: corpus fetch and `cellar stats`, injection operators and the eval run, the hand-check sheet, the smoke script, the README with real numbers, a checkpoint that marks the submittable floor, then the browser page (loader move, worker, grid, highlighting, smells panel, Show the Cypher), the graph panel, deployment, the AI-use and spike-notes entries, and the submission checklist. Five manual tasks (A to E) belong to the owner and sit outside the checklist.

Implementation language: TypeScript (the design's language), plus Bash for the scripts and a plain `.mjs` file for the smoke check.

Cut order, first to cut (from the build guide and the requirements). Tasks that can be cut carry a **[CUTTABLE n]** tag in their title, where n is the position in this list:

1. Stretch items (`search_labels`, `cellar diff`, extension packaging, agent A/B): out of scope for this spec, no task.
2. Smells v2: out of scope for this spec, no task.
3. The graph panel (task 8). Keep grid highlighting.
4. Hand-checked findings from 40 to 20 (task 3, `--count 20`) and corpus from 50 to 15 workbooks (task 1, the stats run on 15 files; the fetch script keeps its 30 to 50 target).
5. The browser page entirely (tasks 7, 8 and 9). If cut, README Limitations says the Chrome-only browser work was cut, the live-demo placeholder is removed, and Requirement 12 and Manual task D are marked not applicable in the checklist.

Never cut: parser correctness, trace and impact, the six v1 smells, preflight, MCP, README, video. In this spec that means tasks 2, 4, 5, 10, 11 and the loader move in task 7.1.

Conventions that apply to every task:

- Each task ends with its work committed. Stage files by name, never `git add -A` or `git add .`. Write the message in the imperative with a short subject, for example "Add corpus stats command". Do not amend, force-push, rebase or skip hooks. A task is not marked complete until the commit exists.
- Run `npm run build` and `npm test` before each commit. The existing tests must keep passing (Requirement 2.13). Do not commit code that breaks the build or the tests.
- The only new test is `test/eval/reproducible.test.ts` (task 2.4, Requirement 2.12). Command checks in other tasks are run by the agent and recorded in the commit message or in `docs/spike-notes.md`. They are not test files. No property-based tests: the design has no Correctness Properties section.
- Files under `src/core` import no Node built-ins and no `@relate/*` package. `test/no-node-imports.test.ts` already covers new core files.
- Every Cypher value is a parameter. Match nodes by label and id. Every `.cypher` file starts with the header `name`, `title`, `why`, `severity`, `params`.
- `src/eval/` calls neither `Math.random` nor `Date` (Requirement 2.16).
- Enron files in `data/enron/` are never committed and never staged. Only scripts, the hash list and aggregate numbers are committed. `eval/handcheck.csv` is never committed.
- No API keys and no secrets anywhere. The README never contains `npx cellar`.
- Do not edit `docs/build-guide.md`, the Core and Analysis specs, or any file under `.kiro/settings/`. Do not rework Core or Analysis code beyond the loader move in task 7.1.
- Before writing code that touches Relate, read `docs/relate-agent-context.txt` and the matching file under `docs/relate/`. One writer per `.rl` store. The Node client has no close method.

## Tasks

- [ ] 1. Corpus fetch and statistics **[CUTTABLE 4: corpus from 50 to 15 workbooks]**
  - [ ] 1.1 Add the memory import helper and `cellar stats`
    - `src/cli/memory-import.ts`: `importBytesToMemory(bytes, fileName, meta)` runs `parseWorkbook`, `deriveAll`, `buildGraphBatch` and `loadBatch` into a fresh `Database.open(':memory:')` through `NodeRunner` and returns `{ runner, batch, model, importMs }`, with `importMs` from `performance.now()`
    - `src/cli/stats.ts`: `WorkbookStats`, `CorpusStats` and `runStatsCommand(dir)` as in the design; for each `.xlsx` or `.xls` file sorted by name read the bytes, take the SHA-256, import to memory, run `runSmells` with `loadSmellQueries()`, and record sheets, cells, formulas, Parse_Coverage, untraceable counts per reason code, longest chain (largest `Cell.level`), Findings per smell (all six keys present) and import milliseconds (parse, derive, build and load only); compute the overall Parse_Coverage, the share of workbooks with at least one Finding per smell, and the median and slowest import time with the slowest file name
    - A file that fails is recorded in `failures` with its error message cut at 200 characters, counted in `failed`, and the loop continues; the output holds file names, hashes and numbers and no cell contents
    - Write `eval/results/corpus.json` with `JSON.stringify(obj, null, 2)` and a trailing newline, creating `eval/results/` if needed; an empty directory or one with no spreadsheets writes `workbooks: 0` with null aggregates and exits 0; print a short summary
    - Register `stats <dir>` in `src/cli/index.ts`; `stats` uses only `:memory:` stores and opens nothing on disk
    - Command check: run `node dist/cli/index.js stats samples/golden` and confirm the six smell keys, no cell contents and a sorted file list; run it on an empty temporary directory and confirm `workbooks: 0` and exit 0; delete the two outputs afterwards if they are not the real corpus run
    - Run `npm run build` and `npm test`, then commit
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.13_

  - [ ] 1.2 Write the corpus fetch script and fetch the sample
    - `scripts/fetch-enron-corpus.sh` in the style of `scripts/fetch-enron-gate.sh` (`set -euo pipefail`, temp directory with a trap that cleans up): list `nuix/*.xls` blobs of 10 KB to 300 KB from the `SheetJS/enron_xls` tree, remove paths already in `docs/enron-gate-files.txt` or `docs/enron-corpus-files.txt`, count the files in `data/enron/` already marked `ok` with formulas above 0, and add files until the count is 40 (target 30 to 50 on every run, independent of any cut in task 1.3)
    - For each candidate in `shuf` order: download to `data/enron/`, take `sha256sum`, run `node dist/cli/index.js import <file> -o <tmp>.rl` and read `formulas:`; keep the file when it is above 0, otherwise delete it and log `skipped; formulas=0` or `skipped; import error: <message>`; stop at the target or after 150 downloads; do not convert `.xls` files and never stage a file
    - Append `source_path<TAB>sha256<TAB>status` lines to `docs/enron-corpus-files.txt` under a batch header comment; status is `ok; formulas=N; parse_coverage=P`, `skipped; formulas=0` or `skipped; import error: <message>`
    - Print the kept count; fewer than 30 prints that count and exits 0 so the cut to 15 can be taken
    - Run `npm run build`, run the script, and confirm that `git ls-files data/` prints nothing and that `git status` shows nothing under `data/` to stage
    - Commit `scripts/fetch-enron-corpus.sh` and `docs/enron-corpus-files.txt` only
    - _Requirements: 3.8, 3.9, 3.10, 3.11, 3.12_

  - [ ] 1.3 Run `cellar stats` on the Enron sample
    - Run `node dist/cli/index.js stats data/enron` and write `eval/results/corpus.json`; check that it names files by file name and SHA-256 only, has `workbooks` equal to the number of spreadsheets, and has all six smell keys on every file
    - If time is short, take the cut: run `stats` on a directory of 15 workbooks (copy or link 15 files into a temporary directory outside the repository) and note the count in the commit message
    - Record the stats run (workbook count, failed, median and slowest import) in a new "Corpus run" section of `docs/spike-notes.md`
    - Run `git log --all --name-only --pretty=format: | sort -u | grep -E '^data/|\.xls$'` and confirm it prints nothing
    - Commit `eval/results/corpus.json` and `docs/spike-notes.md`
    - _Requirements: 3.2, 3.3, 3.4, 3.5, 3.6, 3.11, 13.2_

- [ ] 2. Injection operators and the evaluation run
  - [ ] 2.1 Add the seeded generator, workbook helpers and metrics
    - `src/eval/prng.ts`: `Rng`, `mulberry32(seed)`, `seedFor(seed, base, operator)` (FNV-1a of `` `${seed}|${base}|${operator}` ``) and `sample(items, k, rng)` (partial Fisher-Yates); no `Math.random`, no `Date`
    - `src/eval/workbook.ts`: read bytes into a SheetJS workbook object, write it back with `XLSX.write` to xlsx bytes, and cell-edit helpers (set value, delete formula keeping `v` and `t`, replace a formula, set a formula keeping the old cached value); an edit changes only the in-memory object
    - A formula-text editor that replaces one token by position using `tokenize` from `src/core/formula/tokenizer.ts`, keeping a sheet prefix when a reference is shifted
    - `src/eval/metrics.ts`: `newFindings(base, mutant)` on `(smell, cell)`, `isDetected(op, inj, news)` and `onSite(op, inj, f)`
    - Run `npm run build` and `npm test`, then commit
    - _Requirements: 1.3, 1.4, 2.5, 2.6, 2.16_

  - [ ] 2.2 Implement the six operators
    - `src/eval/operators.ts`: `BaseView`, `Site`, `Injection`, `Operator` and the six operators in the design's order (`truncate-range`, `formula-to-value`, `off-by-one-ref`, `bury-constant`, `ref-to-blank`, `add-cycle`), each with `expectedSmell`, a deterministic `sites(base)` sorted by `Site.id` that uses no random numbers, and an `apply(wb, base, site, rng)` that edits the workbook in place and returns the `Injection`
    - Find Sites from the Base's `GraphBatch` rows (`kind`, `r1c1`, `formula`, `consts`, `fns`, READS and COVERS rows), not from extra queries; eligibility follows the design table exactly, including the `truncate-range` rule that the dropped rows are populated numeric cells and `n` is at most `min(5, rows - 2)`
    - `truncate-range` draws `n` (1 to 5) from the `rng`; `add-cycle` picks its downstream cell from the sorted dependents with the `rng` after a TypeScript breadth-first search over `readsCell`, `readsRange` and `coversCell`; `ref-to-blank` and `off-by-one-ref` edit the first eligible operand in text order with no random draw; `bury-constant` edits the first 6 readers in id order and reports the smallest edited id as the Injected_Cell; `add-cycle` is matched through `evidence.cells`
    - Command check on `samples/lemonade-clean.xlsx`: list Sites per Operator and confirm `Revenue!F2:F13` (a column) is a `truncate-range` Site and `P&L!B2:D2` (a row) is not
    - Run `npm run build` and `npm test`, then commit
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_

  - [ ] 2.3 Add the runner, report and `npm run eval`, and make the first run
    - `src/eval/report.ts`: `InjectionResult`, `OperatorResult`, pure `renderInjectionJson(result)` and `renderInjectionMarkdown(result)`; keys in a fixed order, `JSON.stringify(obj, null, 2)` plus a trailing newline, Recall and Precision rounded once with `Math.round(x * 10000) / 10000`, base file names only, error messages cut at 200 characters, no timestamps, no timing; Markdown rows labelled "Range stops short", "Hard-coded value in a formula run", "Inconsistent formula", "Repeated constant", "Reads blank or text", "Circular reference", rates as `92.5%`, null as `N/A`
    - `src/eval/run.ts`: `runEval({ seed, bases, enronDir })` and the entry point with `--seed <integer>` (missing or non-integer prints a usage line and exits 2); Bases are `samples/lemonade-clean.xlsx` plus the first 15 Enron files in name order that parse, have 20 to 1,500 formulas and `untraceable = 0` (use what passes and print the count if fewer than 10; lemonade-clean alone and exit 0 when `data/enron/` is missing or empty); per Base and Operator list the Sites, take all if 20 or fewer otherwise `sample(sites, 20, rng)`, sort the chosen Sites by id, and run the per-Mutant pipeline in the design with fresh `:memory:` stores; a Mutant or `apply` failure goes into `failures` sorted by (operator, base, site), counts as not Detected, and the run continues; an Operator with no Site anywhere is recorded with zero Mutants and null Recall and Precision, and Precision is null when there are no New_Findings
    - Add `"eval": "npm run build && node dist/eval/run.js"` to `package.json`; write `eval/results/injection.json` and `eval/results/injection.md`
    - Measure resident memory over 100 `:memory:` loads and record the figure in `docs/spike-notes.md`; if memory grows without bound, build the one-Base-per-child-process fallback from the design before the full run
    - Run `npm run eval -- --seed 42` twice and confirm with `cmp` that `eval/results/injection.json` is identical; run `grep -nE 'Math\.random|new Date|Date\.now' src/eval/*.ts` and confirm it prints nothing; confirm `injection.json` holds no timestamp and no absolute path
    - Record the eval run (seed, Bases, date, run time) in a new "Evaluation run" section of `docs/spike-notes.md`
    - Run `npm test`, then commit `src/eval/report.ts`, `src/eval/run.ts`, `package.json`, `eval/results/injection.json`, `eval/results/injection.md` and `docs/spike-notes.md`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 2.14, 2.15, 2.16, 2.17, 13.2_

  - [ ] 2.4 Write the reproducibility test
    - `test/eval/reproducible.test.ts`: call `runEval({ seed: 42, bases: ['samples/lemonade-clean.xlsx'], enronDir: null })` twice and assert `renderInjectionJson(first) === renderInjectionJson(second)`, with a timeout of about 5 minutes
    - This is the only new test in the spec; it needs no `*` marker because Requirement 2.12 requires it
    - Record the test's measured run time and the new `npm test` total time in `docs/spike-notes.md`
    - Run `npm test` and confirm all existing tests still pass, then commit the test and `docs/spike-notes.md`
    - _Requirements: 2.9, 2.12, 2.13_

- [ ] 3. Hand-check sheet (runs right after task 1.3, before task 2; see the dependency graph) **[CUTTABLE 4: from 40 to 20 findings]**
  - Add `handcheck <dir>` with `--seed 42` and `--count 40` to `src/cli/stats.ts` and register it in `src/cli/index.ts`: run the same per-file pipeline, collect every Finding, sort by (file, smell, cell), draw `count` with `sample` and the seeded generator, and write `eval/handcheck.csv` with the header `workbook,smell,cell,severity,evidence,label,notes`
  - Evidence is the Finding's evidence serialised as a JSON string in one quoted CSV field (quotes doubled); drop the `value` key for `hardcoded-in-formula-run` so no typed data value is written; `label` and `notes` stay empty; `workbook` is the file name only
  - Fewer Findings than `count`: write all of them and print the number
  - Add `eval/handcheck.csv` to `.gitignore`; confirm `git check-ignore eval/handcheck.csv` prints the path
  - Command check: run `node dist/cli/index.js handcheck data/enron` twice and confirm identical files, 40 data rows (or all, with the count printed), and an empty `label` column; to take the cut, run with `--count 20`
  - Do not stage `eval/handcheck.csv`; commit `src/cli/stats.ts`, `src/cli/index.ts` and `.gitignore` after `npm run build` and `npm test`
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

- [ ] 4. Smoke script
  - `scripts/smoke.sh` with `set -euo pipefail`, a `step` function that sets the current step name and prints `== <name>`, an `ERR` trap that prints `FAILED at step: <name>` to standard error, and an `EXIT` trap that deletes the temporary directory made with `mktemp -d`
  - Steps in order: `node version` (print `node --version`, fail below major version 18); `api key check` (scan `env` names with a case-insensitive `grep -E 'api[_-]?key'` pattern and print one line `api key environment variables: none` or list the names found, then continue; never read a value; the script text contains neither the literal `API_KEY` nor `sk-`); `npm ci`; `npm run build`; `import` (`node dist/cli/index.js import samples/lemonade.xlsx -o "$TMP/lemonade.rl"`); `smells` (`node dist/cli/index.js smells "$TMP/lemonade.rl" --json > "$TMP/findings.json"`); `answer key` (`node scripts/smoke-check.mjs samples/lemonade.errors.md "$TMP/findings.json"`)
  - `scripts/smoke-check.mjs`: plain JavaScript, no build; read the bullet lines in section "2.1 Expected result" of `samples/lemonade.errors.md` that match ``^- (one )?`([a-z-]+)` on `([^`]+)` ``, build the set of `smell cell` pairs, build the same set from the findings JSON, and fail printing the missing and extra pairs unless both sets are equal and each has exactly six entries
  - Command check: run `bash scripts/smoke.sh` and confirm exit 0; run it with a deliberately wrong findings file (a temporary copy outside the repository) and confirm it prints the failing step and exits non-zero; run `git clone . "$(mktemp -d)/c"` and `bash scripts/smoke.sh` inside the clone and confirm exit 0
  - Commit `scripts/smoke.sh` and `scripts/smoke-check.mjs` after `npm test`
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10_

- [ ] 5. README
  - Write `README.md` in the build guide's Devpost skeleton order (title and links, Use case, How it uses Relate, Setup and run, Where the data lives, Results, Limitations, Tools data and AI use, License) with the word budget in the design; keep it under 999 words by `wc -w`
  - Contents: the tagline "Every number traced. Every edit checked."; the placeholders `<!-- DEMO LINK -->` and `<!-- VIDEO LINK -->` for Manual tasks B and C; `Mode: single file`; the graph model (nodes Cell, Range, Sheet, Name, Const; relationships READS, COVERS, DOWN, RIGHT, LABELLED_BY, USES_CONST); only Relate features the code uses, checked against the source (the Node binding `@relate/relate`, the WASM build `@relate/relate-wasm`, unique-id constraints and indexes, `EXISTS` subqueries and `UNION ALL` in the smell queries, `relate serve --mcp stdio --read-only` from `.mcp.json`, `relate query`); one paragraph saying `trace`, `impact`, preflight and the MCP tools use a TypeScript breadth-first search, with `ANY SHORTEST` presented as a benchmarked and rejected alternative (24 s on a 2,500-step chain against 0.76 s, from `docs/spike-notes.md`) and never listed as a feature relied on
  - Setup uses `npm install`, `npm run build` and `node dist/cli/index.js <command>` for every Cellar command; state that `import` writes and checkpoints the store and every other command opens it read-only; state that no API key is needed; no `npx cellar` anywhere
  - Results: paste the table from `eval/results/injection.md`; the Parse_Coverage line and corpus figures from `eval/results/corpus.json`; the speed line from `docs/spike-notes.md`; the hand-checked line `Hand-checked: 40 random findings on __ Enron workbooks: __ real problems, __ deliberate, __ Cellar mistakes.` with blanks; if `corpus.json` has `workbooks: 0`, write every Enron figure as "pending" and invent no number; show Enron data only as aggregate numbers and name no file from `data/enron/`
  - Limitations: no recalculation; the untraceable kinds (`dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `broken-ref`, `name-expr`); Chrome only for the page; the 50,000 formula-cell browser cap; links to other workbooks in `.xls` files are tagged `broken-ref`, not `external`
  - Credits and AI use: Relate, SheetJS, the MCP SDK, Vite, Hermans and Murphy-Hill (Enron spreadsheets dataset), Hermans, Pinzger and van Deursen (smell catalogue) and ExceLint, with links; Cytoscape.js is added only if the graph panel ships (task 8); AI use in at most 150 words, condensed from `docs/ai-use.md`; License: MIT
  - Every number comes from `eval/results/`, `docs/spike-notes.md` or `samples/lemonade.errors.md`
  - Checks: `wc -w README.md` is under 1,000; `grep -c 'npx cellar' README.md` prints 0; read every sentence that contains `ANY SHORTEST`; the README names `stores/`
  - Commit `README.md` after `npm test`
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 5.14, 5.15, 5.16, 5.17, 5.18_

- [ ] 6. Checkpoint - the submittable floor
  - Ensure all tests pass, ask the user if questions arise.
  - Confirm that `npm run eval -- --seed 42`, `bash scripts/smoke.sh` and the README checks pass and that tasks 1 to 5 are committed. The project is now submittable without the browser page; everything after this point is the cuttable page work.
  - _Requirements: 2.13, 6.7, 5.2_

- [ ] 7. Browser page **[CUTTABLE 5: browser page]**
  - [ ] 7.1 Move the pure loader logic to core (never cut: Requirement 7)
    - Before editing, import `samples/lemonade.xlsx` to a store outside the repository and record the node and relationship counts from `cellar query`
    - Create `src/core/load.ts` by cutting and pasting, with no logic edit, `BATCH_SIZE`, `sanitizeProps`, `chunk`, `splitStatements`, `propMap`, the `NODE_LABELS` and `RELS` tables and the loop of `loadBatch`, exposed as `loadGraph(runner, batch, { schemaText, skipStatement?, onProgress? })` returning the rows loaded; the file imports no Node built-ins and no `@relate/*` package and never reads files
    - Edit `src/cli/loader.ts` so `loadBatch` calls `loadGraph` and keeps the `Date.now` timing, the `log` callback, `defaultSchemaText`, `loadToFile` and the `LoadStats` return, and re-exports `BATCH_SIZE`, `sanitizeProps`, `chunk`, `splitStatements` and `propMap`, so every existing import and test works unchanged
    - Re-import `samples/lemonade.xlsx` and confirm the node and relationship counts equal the recorded ones; run `npm test` (the golden store test and `test/no-node-imports.test.ts` must pass)
    - Commit `src/core/load.ts` and `src/cli/loader.ts`
    - _Requirements: 7.8, 7.9, 7.10_

  - [ ] 7.2 Scaffold the Vite page
    - Add `vite` (6.x) as a root `devDependency` and the scripts `web:copy-engine`, `web:dev` and `web:build` (`vite build web --base /Cellar/`) to `package.json`; run `npm install`
    - `scripts/copy-engine.mjs` copies `relate.js`, `relate_bg.wasm`, `trap.js` and the `snippets` directory from `node_modules/@relate/relate-wasm/` to `web/public/relate/` with `node:fs`; add `web/public/relate/` to `.gitignore` and confirm `web/dist/` is already ignored
    - `web/vite.config.ts` (`build.outDir: 'dist'`, `worker.format: 'es'`, `define: { __CELLAR_VERSION__ }` from `package.json`); edit `web/tsconfig.json` to include `web/src` and the `src/core` files it imports; replace `web/index.html` (the WASM spike page) with the page shell: drop zone, "Try the demo workbook" button, status line, sheet tabs, grid area, smells panel, "Show the Cypher" checkbox, the lines "Tested in Chrome. The engine is single-threaded." and "Nothing is uploaded."; no query box; delete `web/spike.ts` and note its removal in the "Evaluation run" neighbour of `docs/spike-notes.md` as a "WASM spike history" line
    - Run `npm run web:copy-engine` and `npm run web:build` and confirm the build succeeds; if Vite cannot bundle `xlsx` for the worker, add the `xlsx/xlsx.mjs` alias in `web/vite.config.ts`
    - Commit `package.json`, `package-lock.json`, `.gitignore`, `scripts/copy-engine.mjs`, `web/vite.config.ts`, `web/tsconfig.json`, `web/index.html`, `docs/spike-notes.md` and the deletion of `web/spike.ts`
    - _Requirements: 8.1, 8.2, 8.9, 8.10, 8.11, 10.8_

  - [ ] 7.3 Write the engine runner and the worker
    - `web/src/wasm-runner.ts`: `EngineError`, `WasmRunner implements Runner` over `RelateDb` (parse the JSON envelope returned by `db.execute`, throw `EngineError` on an error envelope), and `Meter implements Runner` (counts statements, sums `performance.now()` time, records distinct statement texts, `reset()` and `snapshot()`)
    - `web/src/queries.ts`: `import.meta.glob('../../queries/smells/*.cypher', { query: '?raw', import: 'default', eager: true })`, build each `SmellQuery` with `parseQueryFile` from `src/core/queryfile.ts`, and keep the raw text for display
    - `web/src/worker.ts`: engine start with `import.meta.env.BASE_URL` and the object form of the wasm init; on `load` run `parseWorkbook`, refuse above 50,000 formula cells with the message in the design, `deriveAll`, `buildGraphBatch` with `crypto.subtle` SHA-256 and `new Date().toISOString()` metadata, then a candidate `new RelateDb()` and `loadGraph` through the `Meter` with `schemaText` from `queries/schema.cypher?raw`, no explicit transaction, `skipStatement` skipping `CREATE FULLTEXT INDEX`, and progress posts for the stages `reading`, `parsing`, `deriving`, `building`, `loading` and `smells`; run `runSmells`; swap the candidate in and post `loaded` with counts, sheets, the compact cell table (`row, col, a1, kind, value, formula, level`), findings and the load-time meter snapshot
    - A parse error or `EngineError` posts `error` and keeps the previous workbook and database; a candidate is always a fresh `new RelateDb()`; `isWasmTrap(err)` posts `{ type: 'error', fatal: true }` and the worker ignores later messages
    - Run `npm run web:build` and `npm test`, then commit
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 8.5, 8.7, 8.8, 10.1_

  - [ ] 7.4 Write the page: loading and the grid
    - `web/src/main.ts` and `web/src/grid.ts`: the demo button fetches `samples/lemonade.xlsx` through `import demoUrl from '../../samples/lemonade.xlsx?url'` and posts the bytes to the worker; a dropped `.xlsx` or `.xls` is read with `File.arrayBuffer()` and sent as a transferable, with nothing uploaded; show the latest stage and progress; on `loaded` show the file name and the counts of sheets, cells and formula cells; on a non-fatal `error` show the message and keep the previous workbook; on a fatal error show "The engine has stopped. Reload the page."
    - Sheet tabs and the used range of the selected sheet as one `<table>` drawn from the cell table: `input` tinted, `label` grey, `formula` plain, `empty` blank, a red outline on every cell id that has a Finding, cached values clipped by CSS only
    - Command check: `npm run web:build`, serve `web/dist` under `/` and under a `/Cellar/` prefix with a static server, load lemonade in headless Chrome over the DevTools protocol as the WASM spike did, and confirm no console error and the expected counts (an ad hoc script outside the repository, not committed)
    - Commit `web/src/main.ts` and `web/src/grid.ts` and any CSS file by name after `npm test`
    - _Requirements: 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.12, 9.1, 9.2_

  - [ ] 7.5 Add cell selection and highlighting
    - Worker `select` message: run `traceBfs(meter, id)` and `impactBfs(meter, [id])` as the mode requires (precedents only, dependents only, or both), split each result `cell` at its last `!` into `{ sheet, a1, steps }`, and post `selected` with both hit lists and the meter snapshot
    - Page: a click posts `select`; paint precedents in one colour and dependents in a second on every sheet; show a count badge on each tab whose sheet holds precedents; a three-way control (precedents, dependents, both) re-applies the highlight from the last result without another query; the detail line shows the cell's formula, cached value and `level` from the cell table
    - Command check in headless Chrome on the local build: click a lemonade cell that depends on other sheets (for example `Summary` or `P&L` totals) and confirm precedents are highlighted on those sheets and the tab badge shows the count
    - Commit `web/src/worker.ts`, `web/src/main.ts` and `web/src/grid.ts` after `npm run web:build` and `npm test`
    - _Requirements: 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

  - [ ] 7.6 Add the smells panel and Show the Cypher
    - Smells panel from `loaded.findings`: severity, smell, cell and evidence as compact JSON, sorted by severity; a click on a row selects its sheet tab, scrolls the cell into view, outlines it and posts `select`
    - "Show the Cypher" checkbox: the smells panel shows the text of the six `queries/smells/*.cypher` files and "N queries, X ms on Relate WASM" from the load-time meter; the highlight panel hides the `.cypher` file text and shows only the distinct hop statements the meter recorded, the note "These traversals run in TypeScript: one hop query per level, repeated until no new cells appear." and the count line
    - Command check in headless Chrome on the local build: load lemonade and confirm the panel lists the six findings in `samples/lemonade.errors.md`, a row click selects the cell, and the toggle shows the expected text
    - Commit `web/src/main.ts`, `web/index.html` and any CSS file by name after `npm run web:build` and `npm test`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_

- [ ] 8. Graph panel **[CUTTABLE 3: first to cut]**
  - [ ] 8.1 Add the edge queries and the graph data
    - `queries/web/edges-direct.cypher` and `queries/web/edges-range.cypher` with the standard header (`params: ids`) and the bodies in the design, each matching by label and id and using `$ids`; prove both with `cellar query` on a store outside the repository imported from `samples/lemonade.xlsx`
    - Worker `select`: build the node set as the clicked cell plus every trace and impact row with `steps <= 3`, ordered by steps then id, capped at 300 with a "left out" count; run the two edge queries through the `Meter` and post `graph` data (nodes with sheet and kind, edges, a Range node per range edge, the left-out count) in `selected`
    - Add `cytoscape` as a root `devDependency`
    - Run `npm run web:build` and `npm test`, then commit `queries/web/edges-direct.cypher`, `queries/web/edges-range.cypher`, `web/src/worker.ts`, `package.json` and `package-lock.json`
    - _Requirements: 11.1, 11.4_

  - [ ] 8.2 Draw the graph panel
    - `web/src/graph.ts`: draw the neighbourhood with Cytoscape.js, node colour from a fixed palette by sheet index, Ranges as small rectangles, the built-in `breadthfirst` layout rooted at the clicked cell and no plugin; show how many nodes were left out when the cap applied
    - When "Show the Cypher" is on, the graph panel shows the hop statements, the TypeScript note, the text of the two edge queries labelled "edges", and the count line
    - Command check in headless Chrome on the local build: click a lemonade cell and confirm the graph draws with no console error
    - If this task is cut instead, build none of 8.1 and 8.2 (remove the `cytoscape` dependency if added), and the README and page text must not mention a graph
    - Commit `web/src/graph.ts`, `web/src/main.ts` and `web/index.html` by name after `npm run web:build` and `npm test`
    - Update `README.md` to credit Cytoscape.js (word count stays under 1,000) and commit it
    - _Requirements: 10.5, 11.1, 11.2, 11.3, 11.4, 11.5_

- [ ] 9. Deployment **[CUTTABLE 5: browser page]**
  - [ ] 9.1 Write the Pages workflow and the README page lines
    - `.github/workflows/pages.yml` exactly as in the design: triggers `push` to `main` and `workflow_dispatch`; permissions `contents: read`, `pages: write`, `id-token: write`; concurrency group `pages`; a build job with `actions/checkout@v4`, `actions/setup-node@v4` (Node 20, npm cache), `npm ci`, `npm run web:copy-engine`, `npm run web:build` and `actions/upload-pages-artifact@v3` with path `web/dist`; a deploy job with `actions/deploy-pages@v4`; no secrets
    - Replace the README live-demo placeholder text surroundings as needed, keeping `<!-- DEMO LINK -->` for the owner, add the page to Setup and run, and keep the README under 1,000 words
    - Run `npm run web:copy-engine`, `npm run web:build` and `npm test`; confirm `git status` shows no file under `web/dist/` or `web/public/relate/`
    - Commit `.github/workflows/pages.yml` and `README.md`
    - _Requirements: 12.1, 12.2, 12.3, 12.7, 5.7_

  - [ ] 9.2 Record the deployment check (after Manual task C)
    - Do not start until the owner reports Manual task C done (repository public and named `cellar`, Pages enabled with the Actions source, workflow run succeeded); never enable Pages or change repository settings
    - Run `curl -sI https://souparno-nag.github.io/Cellar/relate/relate_bg.wasm | grep -i content-type` and record the result in a new "Deployment check" section of `docs/spike-notes.md`; if the type is not `application/wasm`, record the observed type, the console warning and the slower fallback load
    - If the owner reports Manual task D failed, record it as failed in the checklist and do not sign off deployment
    - Commit `docs/spike-notes.md`
    - _Requirements: 12.4, 12.5, 12.8, 13.2_

- [ ] 10. AI-use log
  - Add entries M5 (evaluation), M6 (browser page) and M7 (deploy, smoke, README, checklist) to `docs/ai-use.md` in the format of M0 to M4: an "Agent wrote" list and an empty "User changed" placeholder; leave out the M6 and M7 page and deployment lines if the page was cut
  - Check that `docs/spike-notes.md` has the "Evaluation run" and "Corpus run" sections, and a "Deployment check" section if the page shipped
  - Leave `docs/build-guide.md` and the earlier specs unchanged (`git diff --stat` on them is empty)
  - Commit `docs/ai-use.md` and `docs/spike-notes.md`
  - _Requirements: 13.1, 13.2, 13.3_

- [ ] 11. Submission checklist
  - Write `docs/submission-checklist.md` from the build guide's Final checklist, one line per item, each marked `[x] checked`, `[ ] failed` or `[ ] manual`, with the command and result recorded under every agent-checked item
  - Run and record: licence (`test -f LICENSE`, first line contains "MIT", `node -p "require('./package.json').license"` prints `MIT`); no Enron or `data/` files in history (`git log --all --name-only --pretty=format: | sort -u | grep -E '^data/|\.xls$'` prints nothing); key-like strings, with the value-shaped patterns in the design, over the working tree and over `git rev-list --all` excluding `package-lock.json`, and record the deviation from a bare string match; `git ls-files stores/` lists the committed stores, the README names `stores/` and `Mode: single file`, and `grep -c 'npx cellar' README.md` prints 0; `scripts/smoke.sh` passes in a fresh `git clone`; every README link resolves with `curl -sIL -o /dev/null -w '%{http_code}'`, skipping the two owner placeholders; no Relate logo or mascot file in the repo (`git ls-files` search) and no README wording implying Neo4j endorsement
  - Any key-like match marks that item failed and blocks submission; report it and do not commit a "passed" mark
  - List Manual tasks A to E, each `[ ]` and left unmarked; if the page was cut, mark Requirement 12 items and Manual task D not applicable
  - Commit `docs/submission-checklist.md`
  - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.10_

- [ ] 12. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Run `npm run build`, `npm test` and `bash scripts/smoke.sh` once more; confirm that every task above is committed and `git status` shows only files that must stay uncommitted (`data/enron/`, `eval/handcheck.csv`, `web/public/relate/`, `web/dist/`).
  - _Requirements: 2.13, 6.7, 14.1_

## Manual tasks A to E (USER ONLY, NOT EXECUTABLE TASKS)

**The agent must not execute, mark done or tick any of these. They have no checkbox on purpose, so they cannot be started or completed from the task runner.**

**Manual task A: label the hand-check sheet.** Run after task 3, which now runs straight after task 1.3, so you can label while the agent does tasks 2, 4 and 5. Label the 40 rows in `eval/handcheck.csv` as real problem, deliberate pattern or Cellar mistake, then tell the agent the three counts and the number of workbooks. When the owner reports it done, the agent updates the README hand-checked line from those counts and from nothing else, whether or not this item is in the tasks document (Requirement 15.2, 15.3).

**Manual task B: record the video.** Run after task 5, and after the page if it shipped. Record the 2-minute video and the live Claude Code preflight demo (the MCP demo check from the Analysis spec), upload it publicly or unlisted, and put the link in the README in place of `<!-- VIDEO LINK -->`.

**Manual task C: publish the repository.** Confirm `souparno-nag/Cellar` is public (it already is) and keep its name, since the page is built for `/Cellar/`; add the topics `relate` and `relate-neo4j-hackathon`, and enable GitHub Pages with the Actions source. Run before task 9.2. Put the live link in the README in place of `<!-- DEMO LINK -->`.

**Manual task D: check the deployed page.** After task 9.2, open the deployed page in a fresh Chrome profile and press "Try the demo workbook". Confirm that precedents are highlighted across sheets. Tell the agent if it fails; the agent then records it as failed and does not sign off deployment.

**Manual task E: submit.** Fill in the Devpost form, including the AI statement, and submit by Friday 22:00 IST.

_Requirements: 15.1, 15.2, 15.3, 4.6, 12.6, 12.8_

## Notes

- The only new test is `test/eval/reproducible.test.ts` (task 2.4). It is required by Requirement 2.12, so it carries no `*` marker. All other checks are command checks run by the agent.
- Tasks 1 to 6 are the floor: a submittable project with the eval numbers, the smoke script and the README. Tasks 7 to 9 are the page and are cut together (cut 5); task 8 alone is cut first (cut 3).
- Task 1.3 and task 3 carry cut 4. The fetch script keeps its 30 to 50 target whatever the cut (Requirement 3.12).
- Task 7.1 (the loader move) is never cut because Requirement 7 is never cut, but nothing else in task 7 depends on it if the page is dropped.
- The agent never marks Manual tasks A to E done. Task 9.2 waits for Manual task C. Task 11 lists A to E unmarked.
- Each task ends with a commit staged by file name, and the commit exists before the task is marked complete.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["3"] },
    { "id": 4, "tasks": ["2.1"] },
    { "id": 5, "tasks": ["2.2"] },
    { "id": 6, "tasks": ["2.3"] },
    { "id": 7, "tasks": ["2.4"] },
    { "id": 8, "tasks": ["4"] },
    { "id": 9, "tasks": ["5"] },
    { "id": 10, "tasks": ["6"] },
    { "id": 11, "tasks": ["7.1"] },
    { "id": 12, "tasks": ["7.2"] },
    { "id": 13, "tasks": ["7.3"] },
    { "id": 14, "tasks": ["7.4"] },
    { "id": 15, "tasks": ["7.5"] },
    { "id": 16, "tasks": ["7.6"] },
    { "id": 17, "tasks": ["8.1"] },
    { "id": 18, "tasks": ["8.2"] },
    { "id": 19, "tasks": ["9.1"] },
    { "id": 20, "tasks": ["9.2"] },
    { "id": 21, "tasks": ["10"] },
    { "id": 22, "tasks": ["11"] },
    { "id": 23, "tasks": ["12"] }
  ]
}
```
