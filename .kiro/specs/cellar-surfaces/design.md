# Design Document: Cellar Surfaces

## Overview

Cellar Surfaces is the third spec. It covers milestones M5 to M9 of the build guide: the evaluation (error injection, corpus statistics, hand-check sheet), the smoke script, the README, the browser page, the GitHub Pages deployment, the AI-use entries and the submission checklist.

It builds on the finished Core and Analysis specs and reworks neither. The only change to existing code is the one the browser needs: the pure batch-loading logic in `src/cli/loader.ts` moves to `src/core/load.ts`, and `src/cli/loader.ts` calls it (Requirement 7.9). The existing `.cypher` files, smell runner, `traceBfs` and `impactBfs` are used as they are.

Decisions carried in from the owner and not re-decided: `trace`, `impact`, preflight and the MCP tools use the TypeScript breadth-first search in `src/core/traversal.ts`, not `ANY SHORTEST` (24 s on a long chain, `docs/spike-notes.md`); `npx cellar` is never used; `import` checkpoints and every other command opens read-only; Enron files are never committed; links to other workbooks in `.xls` files are tagged `broken-ref`.

### Design decisions

| Decision | Reason |
|---|---|
| Eval and stats code lives in `src/eval/` and `src/cli/`, compiled by the existing `tsc`. `npm run eval` runs `npm run build && node dist/eval/run.js`. Output goes to `eval/results/`. | The glossary says "in `eval/`". `tsconfig.json` has `rootDir: src`, and the code imports the `.js` specifiers of `src/core` and `src/cli`, which `node --experimental-strip-types` cannot resolve. `npm run eval -- --seed 42` still works because npm appends the arguments to the last command. `eval/` holds results and the hand-check sheet only. |
| Each Mutant is made by editing a SheetJS workbook object, writing it to xlsx bytes with `XLSX.write`, and sending the bytes through the existing `parseWorkbook`, `deriveAll`, `buildGraphBatch` and `loadBatch`. The Base goes through the same read, write, parse round trip. | Base and Mutant then differ only by the injected error, so New_Findings are not changed by SheetJS round-trip effects. It also needs no new parser entry point. |
| Sites are found from the Base's `GraphBatch` rows (`kind`, `r1c1`, `formula`, `consts`, READS and COVERS rows), not from extra queries. | The batch is already built for the Base. It is pure TypeScript and needs no store. |
| A Mutation edits formula text by token position, using `tokenize` from `src/core/formula/tokenizer.ts`. | Text search and replace would hit the wrong reference. The tokenizer is already tested. |
| Seeded generator is mulberry32. Each (Base, Operator) pair gets its own stream seeded from FNV-1a of `seed|base|operator`. | Adding a Base or Operator does not change the other streams. No `Math.random` and no `Date` in the Eval_Runner (Req 2.16). |
| The page worker uses `loadGraph` from `src/core/load.ts`, `traceBfs`, `impactBfs`, `runSmells` and `parseQueryFile` unchanged. | One code path for CLI and browser (Req 7.1). |
| The page does not copy the hop query strings from `traversal.ts`. A metering wrapper around the `Runner` records every statement it runs. | "Show the Cypher" then shows the exact text that ran, with no change to `traversal.ts`. |
| `vite` and `cytoscape` are root `devDependencies`. Scripts in the root `package.json` build the page. | One `npm ci` installs everything, which is what the Pages workflow and the smoke script run. Vite 6 is chosen because it supports Node 18, the project minimum. |
| `scripts/fetch-enron-corpus.sh` is a new script. `scripts/fetch-enron-gate.sh` is left alone. | The gate script takes 10 files and does not check for formulas. The corpus script must keep only files with formulas. |

### Assumptions made without asking the owner

1. Eval code in `src/eval/` instead of top-level `eval/` (reason above).
2. `eval/handcheck.csv` is gitignored. It holds Enron formulas and labels. Only the owner's label counts reach the README. Aggregate files `eval/results/*.json|md` are committed.
3. Precision is null when an Operator produced no New_Findings at all, and Recall is null when it has zero Mutants. The two are decided separately. Requirement 2.14 requires both null for zero Mutants, which this satisfies. A row shows `N/A` for each null value.
4. The corpus is "every spreadsheet in `data/enron/`". The 19 gate files already there with formulas count towards the target of 40.
5. The graph panel is a mixed panel: its node set comes from the TypeScript search, its edges from two new `.cypher` files. With "Show the Cypher" on, it shows the hop text, the TypeScript note and the edge queries. Requirement 10.9 hides the Cypher display only for the highlight panel, whose whole content comes from the search. (Open to the owner's reading.)
6. Key-like string scan uses value-shaped patterns (see Submission checklist), so documents that merely name `API_KEY` do not fail it.

## Architecture

```mermaid
flowchart LR
    subgraph Existing["Core and Analysis (unchanged)"]
        P["parseWorkbook"] --> D["deriveAll"] --> B["buildGraphBatch"]
        T["traceBfs / impactBfs"]
        S["runSmells + queries/smells/*.cypher"]
    end
    subgraph Moved["Moved, same behaviour"]
        L["src/core/load.ts<br/>loadGraph, propMap, chunk"]
    end
    subgraph Node["Node side"]
        LD["src/cli/loader.ts<br/>timing, file handling, re-exports"]
        MI["src/cli/memory-import.ts<br/>bytes to :memory: store"]
        ST["cellar stats / handcheck"]
        EV["src/eval/run.ts<br/>operators, metrics, report"]
        SM["scripts/smoke.sh"]
    end
    subgraph Browser["Browser (web/)"]
        W["worker.ts<br/>WasmRunner + Meter"]
        UI["main.ts<br/>grid, smells, Cypher toggle, graph"]
    end
    B --> L
    L --> LD
    L --> W
    MI --> ST
    MI --> EV
    ST --> CORPUS["eval/results/corpus.json"]
    EV --> INJ["eval/results/injection.json, injection.md"]
    W --> UI
    S --> W
    T --> W
    INJ --> README
    CORPUS --> README
```

### Delivery order (deadline driven)

A submittable project must exist before the browser page is started. Friday 22:00 IST is a hard stop.

| Order | Work | Requirements | Cut position |
|---|---|---|---|
| 1 | Corpus fetch script, `stats`, run on the corpus | 3 | corpus 50 to 15 (cut 4) |
| 2 | Injection operators, runner, reproducibility test, first run | 1, 2 | never cut |
| 3 | `handcheck` command and sheet | 4 | 40 to 20 (cut 4) |
| 4 | `scripts/smoke.sh` | 6 | never cut |
| 5 | README with real numbers, placeholders for demo and video links | 5 | never cut |
| 6 | Core loader move, worker, load, grid, highlighting, smells panel, Show the Cypher | 7 to 10 | page (cut 5) |
| 7 | Graph panel | 11 | first to cut (cut 3) |
| 8 | Pages workflow, deploy, wasm header check | 12 | page (cut 5) |
| 9 | AI-use entries, spike-notes records, submission checklist | 13, 14 | never cut |
| 10 | Manual tasks listed, not marked | 15 | never cut |

Steps 1 to 5 and 9 are the floor. If the page is cut, README Limitations says Chrome-only browser work was cut, the live-demo placeholder is removed, and Requirement 12 and Manual_Task D are marked not applicable in the checklist. If only the graph panel is cut, the README does not mention it (Req 11.5).

### Module layout

```text
src/core/load.ts              NEW  pure loading logic moved from the CLI loader
src/cli/loader.ts             EDIT calls loadGraph; keeps timing, fs, re-exports
src/cli/memory-import.ts      NEW  bytes to model, batch, :memory: store
src/cli/stats.ts              NEW  stats and handcheck commands
src/cli/index.ts              EDIT registers stats and handcheck
src/eval/prng.ts              NEW  seeded generator, no Math.random
src/eval/workbook.ts          NEW  SheetJS read, write, cell edit helpers
src/eval/operators.ts         NEW  six operators: sites and apply
src/eval/metrics.ts           NEW  New_Findings, Detected, Recall, Precision
src/eval/report.ts            NEW  injection.json and injection.md rendering
src/eval/run.ts               NEW  entry point and runEval()
queries/web/edges-direct.cypher   NEW (cuttable with the graph panel)
queries/web/edges-range.cypher    NEW (cuttable with the graph panel)
scripts/fetch-enron-corpus.sh NEW
scripts/smoke.sh              NEW
scripts/smoke-check.mjs       NEW  compares smells output with the answer key
.github/workflows/pages.yml   NEW
web/index.html                REPLACED (was the WASM spike page)
web/vite.config.ts            NEW
web/src/main.ts, worker.ts, wasm-runner.ts, queries.ts, grid.ts, graph.ts   NEW
web/tsconfig.json             EDIT includes web/src and the src/core files it imports
web/spike.ts                  DELETED (superseded; kept in git history, recorded in spike-notes)
eval/results/                 injection.json, injection.md, corpus.json (committed)
eval/handcheck.csv            local only, gitignored
docs/enron-corpus-files.txt   NEW  source paths and SHA-256 of fetched files
docs/submission-checklist.md  NEW
test/eval/reproducible.test.ts NEW  the only new test
```

`src/core` gains one file, `load.ts`. It imports no Node built-ins, so `test/no-node-imports.test.ts` covers it.

## Components and Interfaces

### Core loader move (Requirement 7.9)

`src/cli/loader.ts` holds both Node-only code (`readFileSync`, `rmSync`, `fileURLToPath`, `NodeRunner`, `Date.now`) and pure logic (`sanitizeProps`, `chunk`, `splitStatements`, `propMap`, the `NODE_LABELS` and `RELS` tables, and the loop in `loadBatch`). The browser needs the pure part, so it moves.

```ts
// src/core/load.ts  (no Node built-ins, no @relate/* import)
export const BATCH_SIZE = 2000;
export function sanitizeProps(row: object): Record<string, Prop>;
export function chunk<T>(rows: T[], size?: number): T[][];
export function splitStatements(text: string): string[];
export function propMap(rows: Array<Record<string, unknown>>, source: string): string;

export interface LoadGraphOptions {
  schemaText: string;                                  // required; core never reads files
  skipStatement?: (statement: string) => boolean;      // browser skips the full-text index
  onProgress?: (done: number, total: number) => void;  // called after every batch
}
/** Schema, then nodes, then relationships, in UNWIND $rows batches of 2,000. Returns rows loaded. */
export function loadGraph(runner: Runner, batch: GraphBatch, options: LoadGraphOptions): Promise<number>;
```

`src/cli/loader.ts` keeps `defaultSchemaText`, `loadBatch` (wraps `loadGraph` with `Date.now` timing and the `log` callback, same return `LoadStats`), `loadToFile`, and re-exports `BATCH_SIZE`, `sanitizeProps`, `chunk`, `splitStatements` and `propMap`, so every existing import and test keeps working. Timing stays in the CLI file so the Eval_Runner, which must not call `Date`, only reaches `Date.now` through the existing `loadBatch` log path and never writes it to any output.

The move is a cut and paste with no logic edit. Verification is the existing golden store test and a byte-for-byte equal `cellar query` count of nodes and relationships for `stores/lemonade.rl` re-imported before and after.

### Memory import (shared by stats, handcheck and eval)

```ts
// src/cli/memory-import.ts
export interface MemoryImport {
  runner: NodeRunner;           // a fresh ':memory:' store, opened writable
  batch: GraphBatch;
  model: WorkbookModel;
  importMs: number;             // parse + derive + build + load, from performance.now()
}
export async function importBytesToMemory(bytes: Uint8Array, fileName: string, meta: ImportMetadata): Promise<MemoryImport>;
```

`meta` is passed in by the caller. Stats passes the real SHA-256 and `new Date()`; the Eval_Runner passes fixed values (`sha256: ''`, `importedAt: ''`, `cellarVersion: 'eval'`) because they are not written to any result. `importMs` uses `performance.now()`, which the Eval_Runner ignores.

### Error injection (Requirements 1 and 2)

#### Operator contract

```ts
// src/eval/operators.ts
export interface BaseView {
  name: string;                 // file name only
  batch: GraphBatch;            // Base rows, used to find Sites
  model: WorkbookModel;
}
export interface Site { id: string; }   // sort key and error key, e.g. "P&L!D2" or "Assumptions!B4>Summary!B6"
export interface Injection {
  injectedCell: string;         // see "Detected" below
  expectedCells: string[];      // cells a matching Finding may report, see below
}
export interface Operator {
  name: 'truncate-range' | 'formula-to-value' | 'off-by-one-ref' | 'bury-constant' | 'ref-to-blank' | 'add-cycle';
  expectedSmell: string;
  sites(base: BaseView): Site[];                                   // sorted by Site.id, no randomness
  apply(wb: XLSX.WorkBook, base: BaseView, site: Site, rng: Rng): Injection;   // edits wb in place, one error
}
```

`sites` is deterministic and uses no random numbers. `apply` is the only place that draws from `rng`, and only where the requirement asks for a random choice (the truncation size, the cycle's downstream cell).

#### The six operators

All edits are to the SheetJS cell object `ws['C5']` of an in-memory workbook read freshly from the Base bytes for every Mutant. Nothing is written to the Base file (Req 1.3). Each Site changes exactly one thing (Req 1.4), except `bury-constant`, which by its definition changes 3 or more formulas as one error.

| Operator | Site (what makes it eligible) | Edit | Injected_Cell | Finding that counts as Detected |
|---|---|---|---|---|
| `truncate-range` | A formula cell with one range operand written as `X1:X9` (not a whole column, not a name), single column, 3 or more rows, that is a direct argument of `SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `MEDIAN` or `PRODUCT`; and the last `n` rows it would drop are all populated numeric cells (`vtype = 'n'`), where `n` is at most `min(5, rows - 2)`. | Replace the end row of that range token by `end - n`, with `n` drawn from 1 to 5 (limited to the Site's maximum). Cached value kept. | the formula cell | `range-stops-short` on the formula cell |
| `formula-to-value` | A formula cell with a cached `value`, whose two neighbours on an axis (above and below, or left and right, `gap` 0) are formulas with the same `r1c1` as its own. | Delete `f`, keep `v` and `t`. | the cell | `hardcoded-in-formula-run` on the cell |
| `off-by-one-ref` | An interior run cell as above, with at least one single-cell operand whose row has no `$` anchor. | Shift the first such operand down one row (`B7` to `B8`). | the cell | `inconsistent-formula` on the cell |
| `bury-constant` | An `input` cell with a numeric value not in the Constant_Ignore_List (`IGNORED_VALUES`), read directly (`READS` Cell to Cell, bare single-cell operand) by 3 or more formula cells. | In the first 6 readers in id order, replace the operand token by the input's number as written by `String(value)`. The input cell stays. | the smallest id among the edited formulas | `repeated-constant` whose `cell` is the Injected_Cell |
| `ref-to-blank` | A formula cell with a single-cell operand `X` with no `$` before the column, such that `X` is a numeric cell and the cell one column to the right is absent or `empty`. | Shift that operand one column right. | the cell | `reads-blank-or-text` on the cell |
| `add-cycle` | An `input` cell `I` with a numeric value that has a non-empty set of transitive dependents in the Base. The dependents are found by a breadth-first search over the batch's `readsCell`, `readsRange` and `coversCell` rows in TypeScript. | Pick a downstream formula cell `F` from the dependents (sorted by id) with `rng`. Replace `I`'s value by the formula `F` (sheet-qualified when on another sheet), keeping the old cached value. | `I` | `circular-reference` whose `evidence.cells` includes `I` |

Notes on the definitions:

- Eligibility uses structural conditions only (the guide's operator definitions). It does not test whether the smell would see the error, so Recall counts honest misses such as a truncated range whose new last cell is blank. The `truncate-range` condition on the dropped rows keeps the edit a real error: dropping blank rows leaves out no data.
- `bury-constant` reports the smallest id because `repeated-constant` returns `cells[0]` of the sorted list. `add-cycle` is matched through `evidence.cells` because `circular-reference` returns the smallest id of the cycle, which is not always `I`. This refines Requirement 2's "on the Injected_Cell" for these two operators.
- The `truncate-range` Site uses the `fns` property and the tokenizer to see that the range is a direct function argument. The exact token walk is an implementation detail covered by the first run on `lemonade-clean.xlsx`, where `P&L!B2:D2` (a row) is excluded and `Revenue!F2:F13` (a column) is included.
- `ref-to-blank` and `off-by-one-ref` edit the first eligible operand in text order so the choice needs no random draw.
- A reference that the tokenizer reports with a sheet prefix keeps the prefix when shifted.

#### Selection and reproducibility

```ts
// src/eval/prng.ts
export interface Rng { next(): number; int(maxExclusive: number): number; }
export function mulberry32(seed: number): Rng;
export function seedFor(seed: number, base: string, operator: string): number;  // FNV-1a of `${seed}|${base}|${operator}`
export function sample<T>(items: T[], k: number, rng: Rng): T[];                 // partial Fisher-Yates, then caller sorts by Site.id
```

For each Base (sorted by file name) and each Operator (in table order): list Sites; if there are none, record zero Mutants and continue (Req 1.9); if there are 20 or fewer, take them all; otherwise `sample(sites, 20, rng)`. Sort the chosen Sites by id, then process them in that order with the same `rng`. The result depends only on the seed, the Base bytes and the code.

Byte-identical output (Req 2.9, 2.10) comes from: bases and operators in fixed order; chosen Sites sorted by id; failures sorted by (operator, base, site); `JSON.stringify(obj, null, 2)` with keys built in a fixed order and a trailing newline; Recall and Precision rounded once with `Math.round(x * 10000) / 10000`; Base file names only (no paths); error messages cut at 200 characters; no timestamps; no timing.

#### Bases

`samples/lemonade-clean.xlsx` plus up to 15 Enron files from `data/enron/`. An Enron file is a Base when it parses, has between 20 and 1,500 formulas, and has `untraceable = 0` on the Workbook node (Req 2.2). The first 15 passing files in name order are used. If fewer than 10 pass, the run uses what it has and prints the count. If `data/enron/` is missing or empty, the run uses lemonade-clean alone and exits 0 (Req 2.17). The 1,500 cap keeps the run time bounded (see Risks).

#### Per-mutant pipeline

```mermaid
sequenceDiagram
    participant R as run.ts
    participant W as workbook.ts
    participant M as memory-import.ts
    participant S as runSmells
    R->>W: read Base bytes (XLSX.read), write xlsx bytes
    R->>M: Base bytes
    M-->>R: batch and :memory: runner
    R->>S: six smells on Base (once per Base)
    loop each chosen Site, in id order
        R->>W: read Base bytes again, apply operator edit
        W-->>R: Mutant xlsx bytes and Injection
        R->>M: Mutant bytes
        M-->>R: :memory: runner
        R->>S: six smells on Mutant
        R->>R: New_Findings = Mutant minus Base on (smell, cell)
    end
```

If a Mutant fails at parse, build or load, the runner records `{operator, base, site, error}`, counts the Mutant as not Detected and continues (Req 2.11). If `apply` throws (a Site that turned out not to be editable), the same record is written with the message.

The Node client has no close method, so each `:memory:` store lives until the process ends or the garbage collector reclaims it. The worst case is about 16 Bases times 6 Operators times 20 Mutants, or 1,920 stores. The first task measures resident memory over 100 loads. If it grows without bound, the fallback is to run each Base in a child process (`node dist/eval/run.js --one-base <file>` printing its partial result as JSON), which frees memory on exit. That fallback is not built unless the measurement shows the need.

#### Metrics

```ts
// src/eval/metrics.ts
export function newFindings(base: Finding[], mutant: Finding[]): Finding[];        // in mutant, not in base, on (smell, cell)
export function isDetected(op: Operator, inj: Injection, news: Finding[]): boolean;
export function onSite(op: Operator, inj: Injection, f: Finding): boolean;
```

Per Operator, summed over all Bases and Mutants: `mutants`, `detected`, `recall = detected / mutants`, `new_findings` (all smells), `on_site` (New_Findings that `onSite` accepts, any smell), `precision = on_site / new_findings`. A failed Mutant adds 1 to `mutants` and 0 elsewhere.

#### Output

`eval/results/injection.json`:

```json
{
  "seed": 42,
  "bases": ["lemonade-clean.xlsx", "..."],
  "operators": [
    { "operator": "truncate-range", "expected_smell": "range-stops-short",
      "mutants": 0, "detected": 0, "recall": null,
      "new_findings": 0, "on_site": 0, "precision": null }
  ],
  "failures": [ { "operator": "...", "base": "...", "site": "...", "error": "..." } ]
}
```

`eval/results/injection.md` has the README template's header and one row per Operator, with the row labels "Range stops short", "Hard-coded value in a formula run", "Inconsistent formula", "Repeated constant", "Reads blank or text", "Circular reference". Rates print as `92.5%`; null prints `N/A`.

`runEval(options)` returns the result object. `renderInjectionJson(result)` and `renderInjectionMarkdown(result)` are pure. `run.ts` parses `--seed`, calls them and writes the files. The reproducibility test calls `runEval` twice and compares `renderInjectionJson` strings, which tests the same bytes the file would hold.

### Corpus fetch (Requirement 3.8 to 3.12)

`scripts/fetch-enron-corpus.sh`, written in the style of the gate script (`set -euo pipefail`, `gh` or public REST for the tree, `curl` for each blob, `sha256sum`, temp dir with trap cleanup). It does not clone and never stages a file.

1. List `nuix/*.xls` blobs of 10 KB to 300 KB from the `SheetJS/enron_xls` tree. Remove paths already in `docs/enron-gate-files.txt` or `docs/enron-corpus-files.txt`.
2. Count files already in `data/enron/` whose list line says `ok` with `formulas` above 0. Target is 40, so the script adds `40 - count` files (never fewer than a target of 30 to 50 per run, Req 3.12).
3. Shuffle with `shuf`. For each candidate, download to `data/enron/`, hash, run `node dist/cli/index.js import <file> -o <tmp>.rl` and read `formulas:` from the output. Keep the file when formulas is above 0. Delete it and log `skipped; formulas=0` or `skipped; import error: ...` otherwise (Req 3.10). Stop at the target or after 150 downloads.
4. Append `source_path<TAB>sha256<TAB>status` to `docs/enron-corpus-files.txt`, with a batch header line.
5. At the end print the kept count. If it is under 30, print that and exit 0 so the owner can take the cut to 15 (Req 3.9).

`.xls` files that yield no formulas are skipped, not converted. `soffice` conversion is left out to keep the script free of extra tools. This is the "drop the file and say so" branch of the guide.

### `cellar stats <dir>` (Requirement 3)

```ts
// src/cli/stats.ts
export interface WorkbookStats {
  file: string; sha256: string;
  sheets: number; cells: number; formulas: number;
  parse_coverage: number | null;             // (formulas - untraceable) / formulas
  untraceable: Record<string, number>;        // by reason code
  longest_chain: number;                      // max Cell.level in the batch
  findings: Record<string, number>;           // per smell, all six keys present
  import_ms: number;
}
export interface CorpusStats {
  workbooks: number; failed: number;
  parse_coverage: number | null;              // sum(traced) / sum(formulas) over all workbooks
  share_with_finding: Record<string, number>; // per smell: workbooks with at least one / workbooks
  median_import_ms: number | null; slowest_import_ms: number | null; slowest_file: string | null;
  files: WorkbookStats[];                     // sorted by file name
  failures: Array<{ file: string; error: string }>;
}
```

For each `.xlsx` or `.xls` file in the directory, sorted by name: read bytes, SHA-256, `importBytesToMemory`, `runSmells` with `loadSmellQueries()`, count findings per smell, and record. A failure adds an entry to `failures` and the loop continues (Req 3.7). The output holds file names, hashes and numbers and no cell contents (Req 3.6). An empty or spreadsheet-free directory writes `workbooks: 0` with null aggregates and exits 0 (Req 3.13). `import_ms` covers parse, derive, build and load, not the smell queries. The file is written to `eval/results/corpus.json` (the directory is created if needed) and a short summary is printed.

Stats uses `:memory:` stores and opens nothing on disk, so it never contends with a writer.

### `cellar handcheck <dir>` (Requirement 4)

`cellar handcheck <dir> [--seed 42] [--count 40]` runs the same per-file pipeline, collects all Findings, sorts them by (file, smell, cell), draws `count` with `sample` and the seeded generator, and writes `eval/handcheck.csv` with the header `workbook,smell,cell,severity,evidence,label,notes`. Fewer Findings than `count`: write all and print the number (Req 4.4). `--count` exists so the cut from 40 to 20 is a flag, not a code change.

Evidence is serialised as a JSON string in one CSV field. Keys that carry a cell's data value are removed: `value` is dropped for `hardcoded-in-formula-run` (a typed number). The other evidence keys are formulas, cell ids, range ids or constants taken from formulas, which Requirement 4.3 allows. `label` and `notes` are empty. Fields are quoted with doubled quotes.

### `scripts/smoke.sh` (Requirement 6)

```text
set -euo pipefail
trap cleanup EXIT           # removes the temp directory
step() { CURRENT="$1"; echo "== $1"; }
trap 'echo "FAILED at step: $CURRENT" >&2' ERR
```

Steps, in order, each announced by `step`:

1. `node version`: print `node --version`; fail when the major version is below 18 (Req 6.6).
2. `api key check`: scan `env` names with `grep -iE 'api[_-]?key'`; print one line `api key environment variables: none` or list the names found, as its own step, then continue (Req 6.8). The script never reads any such variable (Req 6.9). The case-insensitive pattern is written so that the literal strings `API_KEY` and `sk-` do not appear in the script, which keeps the submission scan clean.
3. `npm ci`.
4. `npm run build`.
5. `import`: `node dist/cli/index.js import samples/lemonade.xlsx -o "$TMP/lemonade.rl"` with `TMP=$(mktemp -d)`.
6. `smells`: `node dist/cli/index.js smells "$TMP/lemonade.rl" --json > "$TMP/findings.json"`.
7. `answer key`: `node scripts/smoke-check.mjs samples/lemonade.errors.md "$TMP/findings.json"`.

`scripts/smoke-check.mjs` is plain JavaScript, so it needs no build. It reads the bullet lines of section "2.1 Expected result" in `lemonade.errors.md` that match `` ^- (one )?`([a-z-]+)` on `([^`]+)` ``, builds the set of `smell cell` pairs (six), builds the same set from the findings JSON, and fails with the differences unless the sets are equal and each has exactly six entries (Req 6.3). The answer key stays the single source of truth.

The store and the findings file live in the temp directory (Req 6.5). `npm ci` and `npm run build` still write `node_modules/` and `dist/` in the clone, which is unavoidable and gitignored.

### README (Requirement 5)

Written by hand by the agent after the first full eval run, from the files named below. Word budget, counted with `wc -w` (limit 999):

| Section | Words | Content and source |
|---|---|---|
| Title, tagline, links | 50 | Tagline "Every number traced. Every edit checked." Placeholders `<!-- DEMO LINK -->` and `<!-- VIDEO LINK -->` (Manual_Tasks B and C). |
| Use case | 90 | The problem, Reinhart-Rogoff in one sentence, the four verbs (trace, impact, smells, preflight). |
| How it uses Relate | 190 | `Mode: single file`, why, the graph model, features used, and the TypeScript search paragraph. |
| Setup and run | 120 | `npm install`, `npm run build`, `node dist/cli/index.js import samples/lemonade.xlsx -o stores/lemonade.rl`, `... smells stores/lemonade.rl`, the `relate query` line, MCP, page link, no API key, read-only rule for commands other than `import`. |
| Where the data lives | 70 | Table of `samples/`, `stores/`, `eval/results/`, `docs/enron-corpus-files.txt`, and the fetch script. |
| Results | 160 | Injection table pasted from `eval/results/injection.md`; hand-checked line with blanks; Parse_Coverage line from `corpus.json`; speed from `docs/spike-notes.md`. |
| Limitations | 110 | No recalculation; untraceable kinds (`dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `broken-ref`, `name-expr`); Chrome only; 50,000 formula-cell cap; `.xls` links tagged `broken-ref`. |
| Tools, data and AI use | 130 | Relate, SheetJS, Cytoscape.js (only if the graph panel shipped), MCP SDK, Vite; Hermans and Murphy-Hill (Enron corpus), Hermans, Pinzger and van Deursen (smell catalogue) and ExceLint with links; AI use in at most 150 words, shortened to fit from `docs/ai-use.md`. |
| License | 10 | MIT. |

Rules applied while writing:

- "How it uses Relate" lists only features the code uses, checked against the source: the Node binding (`@relate/relate`), the WASM build (`@relate/relate-wasm`), unique-id constraints and indexes, `EXISTS` subqueries and `UNION ALL` in the smell queries, `relate serve --mcp stdio --read-only` (from `.mcp.json`), and `relate query`. The guide's "quantified paths with ANY SHORTEST" is not listed (Req 5.5). The full-text index is created by the schema but no shipped query uses it, so it is not listed as a used feature.
- One paragraph states that `trace`, `impact`, preflight and the MCP tools use a TypeScript breadth-first search over one-hop queries. It presents `ANY SHORTEST` as a benchmarked alternative that was rejected, with the figure 24 s on a 2,500-step chain against 0.76 s for the search (`docs/spike-notes.md`, Timing_Check rerun). (Req 5.4, 5.17)
- The speed line uses the spike-notes figures: `import` 2.49 s on the largest gate workbook (lynn_blair, 7,202 cells) and 0.39 s on the smaller ones; trace and impact 237 ms and 190 ms on that workbook. Corpus medians and slowest come from `corpus.json`.
- The hand-checked line reads `Hand-checked: 40 random findings on __ Enron workbooks: __ real problems, __ deliberate, __ Cellar mistakes.` until Manual_Task A is reported (Req 4.6, 15.2).
- If `corpus.json` has `workbooks: 0`, every Enron figure is written as "pending" and no number is invented (Req 5.18).
- The README shows Enron data only as aggregate numbers. No file name from `data/enron/` appears.
- After writing, the checks listed in the Testing Strategy run: `wc -w`, `grep -c 'npx cellar'`, and a read of every sentence that contains `ANY SHORTEST`.

### Browser page (Requirements 7 to 11)

#### Build and layout

`web/` is a Vite project. Root `package.json` gains:

```json
"scripts": {
  "web:copy-engine": "node scripts/copy-engine.mjs",
  "web:dev": "vite web",
  "web:build": "vite build web --base /Cellar/"
}
```

`scripts/copy-engine.mjs` copies `relate.js`, `relate_bg.wasm`, `trap.js` and the `snippets` directory from `node_modules/@relate/relate-wasm/` to `web/public/relate/` using `node:fs` (Req 8.11). `web/public/relate/` is added to `.gitignore`. `web/vite.config.ts` sets `root: 'web'` behavior through the CLI argument, `build.outDir: 'dist'`, `worker.format: 'es'`, and `define: { __CELLAR_VERSION__: JSON.stringify(pkg.version) }`.

The page is written in plain TypeScript with no framework: one `main.ts` for the DOM, one worker. This keeps the bundle small and the code short.

#### Worker (Requirements 7.1 to 7.7)

```ts
// web/src/wasm-runner.ts
export class EngineError extends Error {}
export class WasmRunner implements Runner {
  constructor(private db: RelateDb, private isWasmTrap: (e: unknown) => boolean) {}
  async run(cypher: string, params?: Record<string, unknown>): Promise<QueryRow[]> {
    const env = JSON.parse(this.db.execute(cypher, params ? JSON.stringify(params) : null));
    if (env.error) throw new EngineError(env.error);       // error envelope, not an exception
    return env.rows;
  }
}
// Meter wraps any Runner: counts statements, sums performance.now() time, records distinct statement texts.
export class Meter implements Runner { /* run(), reset(), snapshot(): {queries, ms, statements} */ }
```

Engine start follows the guide's snippet with `BASE_URL` (Req 8.10):

```ts
const engine = (f: string) => new URL(`${import.meta.env.BASE_URL}relate/${f}`, self.location.origin).href;
const ready = (async () => {
  const [relate, trap] = await Promise.all([
    import(/* @vite-ignore */ engine('relate.js')),
    import(/* @vite-ignore */ engine('trap.js')),
  ]);
  await relate.default({ module_or_path: engine('relate_bg.wasm') });   // object form: no deprecation warning
  return { RelateDb: relate.RelateDb, isWasmTrap: trap.isWasmTrap };
})();
```

Messages from the page to the worker: `{type:'load', bytes, fileName}`, `{type:'select', cell, mode}`. Messages back: `{type:'progress', stage, done, total}`, `{type:'loaded', ...}`, `{type:'selected', ...}`, `{type:'error', message, fatal}`.

Load sequence, for each `load` message:

1. `parseWorkbook(bytes, fileName)`. A throw posts `error` and leaves the previous workbook and database untouched (Req 8.8).
2. Count formula cells from the model. Above 50,000: post `error` "This workbook has N formula cells. The page accepts up to 50,000. Use the Cellar CLI." (Req 8.7).
3. `deriveAll`, then `buildGraphBatch` with `ImportMetadata` `{ sha256: hex of crypto.subtle.digest, importedAt: new Date().toISOString(), cellarVersion: __CELLAR_VERSION__ }`. The core stays free of clocks and hashing because the caller supplies these.
4. `new RelateDb()` as a candidate. `loadGraph(meter, batch, { schemaText, skipStatement, onProgress })`, where `schemaText` comes from `import schemaText from '../../queries/schema.cypher?raw'` and `skipStatement` skips `CREATE FULLTEXT INDEX` (the page runs no label search, and the WASM build's support for that index is not known). No `begin()`, no explicit transaction. `sanitizeProps` already strips nulls (Req 7.5).
5. `runSmells` with the smell queries, then sort (already sorted by `runSmells`).
6. Swap: the candidate becomes the current database; post `loaded`.

If step 4 or 5 throws `EngineError`, the candidate is discarded, a message is posted and the old database stays current. The next load builds a fresh `new RelateDb()` anyway, which is the rule in Req 7.6. If `isWasmTrap(err)` is true, the worker posts `{type:'error', fatal:true}` and ignores later messages; the page shows "The engine has stopped. Reload the page." (Req 7.7). A trap poisons the whole wasm module, so no instance is reused.

`loaded` carries: file name, counts (sheets, cells, formulas from `batch.workbook`), the sheet list with used range, a compact cell table per sheet (`row, col, a1, kind, value, formula, level`, taken from `batch.cells`), and the findings. The grid is drawn from this table, so rendering needs no query.

`select` runs `traceBfs(meter, id)` and `impactBfs(meter, [id])` and returns, for each, `{sheet, a1, steps}` per row, built by splitting each `cell` id at its last `!`, plus the metering snapshot (query count, ms, distinct statement texts). Precedent mode runs only trace, dependent mode only impact, both runs both.

#### Queries in the browser

```ts
// web/src/queries.ts
const smellFiles = import.meta.glob('../../queries/smells/*.cypher', { query: '?raw', import: 'default', eager: true });
// for each file: parseQueryFile(text) from src/core/queryfile.ts, build a SmellQuery
// { name, title, why, severity, params, text: statement }
```

The browser does not run the Node loader's header validation (`loadSmellQueries` uses `node:fs`). It builds the `SmellQuery` objects from the same files and the same `parseQueryFile`. The six files are already validated by `cellar smells` and the golden test, and `runSmells` re-checks every returned row. Duplicating the five-field header check in the browser would add code without catching anything new, and moving it would touch Analysis. The page also keeps the raw file text for the "Show the Cypher" display.

#### Page behaviour (Requirements 8 to 10)

- **Top bar:** drop zone, "Try the demo workbook" button, file name and counts. The demo bytes come from `import demoUrl from '../../samples/lemonade.xlsx?url'` fetched on the page thread (Req 8.3). A line states "Tested in Chrome. The engine is single-threaded." (Req 8.9) and "Nothing is uploaded." Files are read with `File.arrayBuffer()` and passed to the worker as a transferable (Req 8.4).
- **Progress:** the worker's stages are `reading`, `parsing`, `deriving`, `building`, `loading` (with rows done and total) and `smells`. The page shows the latest.
- **Grid:** one `<table>` per selected sheet, drawn from the cell table over the sheet's used range. Class by kind: `input` tinted, `label` grey, `formula` plain, `empty` blank. A red outline for every cell id that has a Finding (Req 9.2). Cells show cached values; a cell is clipped with CSS, not truncated in data.
- **Selection:** a click posts `select`. The returned precedent set is painted in one colour on every sheet, the dependent set in a second colour. A tab whose sheet holds precedents shows a badge with the count (Req 9.5). A three-way control (precedents, dependents, both) re-applies the highlight from the last result without another query (Req 9.6). The detail line shows formula, cached value and `level` from the cell table (Req 9.8).
- **Smells panel:** rows from `loaded.findings`, with severity, smell, cell and evidence as compact JSON. A click selects the sheet tab, scrolls the cell into view, outlines it and posts `select` (Req 10.3).
- **No query box** (Req 10.8).
- **Show the Cypher:** one checkbox. When on, each panel gets a `<details>`-style block under it:

| Panel | Shown when the toggle is on |
|---|---|
| Smells | The text of the six `queries/smells/*.cypher` files, then "N queries, X ms on Relate WASM" from the load-time meter. |
| Highlight (precedents and dependents) | The distinct hop statements the meter recorded, then "These traversals run in TypeScript: one hop query per level, repeated until no new cells appear." and "N queries, X ms on Relate WASM". The `.cypher` file text is not shown (Req 10.7, 10.9). |
| Graph | The hop statements and the TypeScript note, then the text of `edges-direct.cypher` and `edges-range.cypher` labelled "edges", then the count line. |

#### Graph panel (Requirement 11, cut position 3)

On `select`, the worker already holds the trace and impact rows. The node set is the clicked cell plus every row with `steps <= 3` from both searches, ordered by steps then id, capped at 300 with a "N left out" count (Req 11.4). Two queries, each over `$ids`, return the edges among those nodes:

```cypher
// queries/web/edges-direct.cypher   (name, title, why, severity: none, params: ids)
UNWIND $ids AS id
MATCH (a:Cell {id: id})-[:READS]->(b:Cell)
WHERE b.id IN $ids
RETURN a.id AS source, b.id AS target
```

```cypher
// queries/web/edges-range.cypher    (params: ids)
UNWIND $ids AS id
MATCH (a:Cell {id: id})-[:READS]->(r:Range)-[:COVERS]->(b:Cell)
WHERE b.id IN $ids
RETURN a.id AS source, r.id AS range, b.id AS target
```

A direct edge reads `source` reading `target` (source is the dependent). A range edge becomes two edges through a Range node, drawn as a small rectangle (Req 11.2). Node colour is chosen from a fixed palette by sheet index. Layout is Cytoscape's built-in `breadthfirst` with the clicked cell as root and no plugin (Req 11.3). Both files start with the standard header and match by label and id. If this requirement is cut, the two files, `graph.ts`, the `cytoscape` dependency and the graph row of the Cypher table are not built, and the README and page text do not mention a graph.

### Deployment (Requirement 12)

`.github/workflows/pages.yml`:

```yaml
name: pages
on:
  push: { branches: [main] }
  workflow_dispatch:
permissions: { contents: read, pages: write, id-token: write }
concurrency: { group: pages, cancel-in-progress: true }
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci
      - run: npm run web:copy-engine
      - run: npm run web:build
      - uses: actions/upload-pages-artifact@v3
        with: { path: web/dist }
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment: { name: github-pages, url: '${{ steps.deployment.outputs.page_url }}' }
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

No secrets are referenced (Req 12.3). The default branch is `main`. The base `/Cellar/` matches the repository `souparno-nag/Cellar`. GitHub Pages paths are case-sensitive, so `/cellar/` would return 404 for every asset. The repository is not renamed. `web/dist/` is already ignored by the existing `dist` pattern in `.gitignore` (Req 12.7).

Header check, after the first deploy: `curl -sI https://souparno-nag.github.io/Cellar/relate/relate_bg.wasm | grep -i content-type`. The result goes into `docs/spike-notes.md` under a new "Deployment check" heading (Req 12.4). If the type is not `application/wasm`, the same section records the observed type, the console warning and the slower fallback load (Req 12.5). The agent can do this only after Manual_Task C (repository public, Pages enabled) is done. Until then Requirement 12 stays open. Manual_Task D is the fresh-Chrome check; if the owner reports it failed, the agent records it as failed and does not sign off deployment (Req 12.8).

Local check of Requirement 8.12 and 9.7 before deploy: build the page, serve `web/dist` with a static server under both `/` and a `/Cellar/` prefix, load lemonade in headless Chrome over the DevTools protocol (as the WASM spike did), and read the console and the highlight classes. This is an ad hoc script, not committed.

### AI-use log and docs (Requirement 13)

`docs/ai-use.md` gets entries M5 (evaluation), M6 (browser page), M7 (deploy, smoke, README, checklist), each with the "Agent wrote" list and an empty "User changed" placeholder, in the same format as M0 to M4. `docs/spike-notes.md` gets three new sections: "Evaluation run" (seed, Bases, date, run time), "Corpus run" (workbook count, kept and skipped), "Deployment check" (the `curl -I` result). `docs/build-guide.md` and the two earlier specs are not edited (Req 13.3). The one edit to `web/spike.ts` (deleted) is noted in the "WASM spike" history line of the new spike-notes section rather than by rewriting the old text.

### Submission checklist (Requirement 14)

`docs/submission-checklist.md` copies the guide's Final checklist, one line each, marked `[x] checked`, `[ ] failed` or `[ ] manual`, with the command and result recorded under each agent-checked item.

| Item | Command or method |
|---|---|
| Licence | `test -f LICENSE`, first line contains "MIT", and `node -p "require('./package.json').license"` prints `MIT`. |
| Enron and data not in history | `git log --all --name-only --pretty=format: \| sort -u \| grep -E '^data/\|\.xls$'` prints nothing. |
| Key-like strings | `git grep -InE '(sk-[A-Za-z0-9_-]{20,}\|Bearer [A-Za-z0-9._-]{20,}\|API_KEY[[:space:]]*[=:][[:space:]]*[^[:space:]]{8,})' $(git rev-list --all) -- . ':!package-lock.json'` and the same on the working tree. Any match: item failed, submission blocked (Req 14.10). |
| Stores committed and described | `git ls-files stores/` lists the five `.rl` files; README contains `stores/` and `Mode: single file`; `grep -c 'npx cellar' README.md` prints 0. |
| Smoke in a fresh clone | `git clone . "$(mktemp -d)/c" && cd that && bash scripts/smoke.sh` exits 0. |
| README links | Extract URLs with `grep -oE 'https?://[^) ]+'`, `curl -sIL -o /dev/null -w '%{http_code}'` each, skipping the two placeholders. |
| Logo and endorsement | Listed as: no Relate logo or mascot file in the repo (`git ls-files` search for logo or mascot) and README wording read for any Neo4j endorsement claim. |
| Manual tasks | A to E listed, each `[ ]`. |

The key-like patterns are value-shaped on purpose. The specs, the build guide and the smoke script name `API_KEY` as text, so a bare string match would fail on documentation. The deviation is recorded in the checklist.

### Manual tasks (Requirement 15)

The tasks document lists A to E from Requirement 15.1 in a separate section that has no checkbox the agent may tick. When the owner reports task A done, the agent reads the owner's labelled counts, writes them into the README hand-checked line and touches nothing else in the README; this holds whether or not task A appears in the document (Req 15.2, 15.3).

## Data Models

### `eval/results/injection.json`

As in the Output section. Types:

```ts
interface InjectionResult {
  seed: number;
  bases: string[];                       // file names, sorted
  operators: OperatorResult[];           // six, in table order
  failures: Array<{ operator: string; base: string; site: string; error: string }>;
}
interface OperatorResult {
  operator: string; expected_smell: string;
  mutants: number; detected: number; recall: number | null;
  new_findings: number; on_site: number; precision: number | null;
}
```

### `eval/results/corpus.json`

`CorpusStats` as in the stats component. It contains file names, SHA-256 hashes and numbers only.

### `eval/handcheck.csv`

`workbook,smell,cell,severity,evidence,label,notes`. Local file, gitignored. `workbook` is the file name from `data/enron/`.

### `docs/enron-corpus-files.txt`

Tab-separated `source_path`, `sha256`, `status`, where status is `ok; formulas=N; parse_coverage=P`, `skipped; formulas=0` or `skipped; import error: <message>`. Comment lines start with `#`. Committed.

### Worker messages

```ts
type ToWorker =
  | { type: 'load'; bytes: ArrayBuffer; fileName: string }
  | { type: 'select'; cell: string; mode: 'precedents' | 'dependents' | 'both' };
type FromWorker =
  | { type: 'progress'; stage: string; done: number; total: number }
  | { type: 'loaded'; fileName: string; counts: { sheets: number; cells: number; formulas: number };
      sheets: Array<{ name: string; used: string | null; cells: GridCell[] }>;
      findings: Finding[]; smellMeter: Snapshot }
  | { type: 'selected'; cell: string; precedents: Hit[]; dependents: Hit[]; meter: Snapshot; graph?: GraphData }
  | { type: 'error'; message: string; fatal: boolean };
interface Snapshot { queries: number; ms: number; statements: string[] }
interface Hit { sheet: string; a1: string; steps: number }
```

## Error Handling

| Situation | Handling |
|---|---|
| A Mutant fails to parse or load | Recorded in `failures`, counted as a Mutant and not Detected, run continues (Req 2.11). |
| `apply` cannot edit a Site | Same record, same continuation. |
| Operator has no Site in any Base | Zero Mutants, `recall` null, `precision` null, `N/A` in the table (Req 2.14, 2.15). |
| No new findings for an Operator | `precision` null, `N/A`. |
| `data/enron/` missing or empty | Eval uses lemonade-clean alone, exit 0 (Req 2.17). `stats` writes `workbooks: 0`, exit 0. README marks Enron figures pending. |
| `--seed` missing or not an integer | Eval prints a usage line and exits 2. |
| A corpus file cannot be parsed | Listed in `failures` of `corpus.json`, `failed` incremented, run continues. |
| Fewer than 30 corpus files fetched | Fetch script prints the count and exits 0. |
| Fewer than 40 findings for the hand-check | All findings written, count printed. |
| Smoke step fails | The `ERR` trap prints `FAILED at step: <name>`; exit is non-zero (Req 6.10). A wrong finding set prints the missing and extra pairs. |
| Wrong Node version | Smoke prints the version and fails at the first step. |
| Page: file cannot be parsed | Error shown, previous workbook stays (Req 8.8). |
| Page: over 50,000 formula cells | Refused with a CLI pointer (Req 8.7). |
| Page: error envelope during load | Candidate `RelateDb` discarded; message shown; next load starts with `new RelateDb()` (Req 7.6). |
| Page: `isWasmTrap(err)` | Fatal message, page reload required (Req 7.7). |
| Page: browser is not Chrome | The page states it was tested in Chrome only. No detection or blocking. |
| Pages deploy serves the wrong wasm type | Recorded in spike-notes with the console warning (Req 12.5). |
| Key-like string found | Checklist item failed, submission blocked (Req 14.10). |

Points the owner should confirm: the `src/eval/` location; Precision null when there are no New_Findings; the mixed graph panel reading of Requirement 10.9; the value-shaped key scan.

### Risks

| Risk | Early sign | Fallback |
|---|---|---|
| Eval run is long. Each import of a few thousand cells costs about 0.3 to 2.5 s (`docs/spike-notes.md`), and 1,920 Mutants are possible. | First timed run on lemonade-clean plus two Enron Bases. | The 1,500-formula cap on Bases already limits it. If still too long, reduce the number of Enron Bases toward 10, which the requirements allow (2.2). |
| `:memory:` stores are never closed. | Resident memory grows during 100 loads. | Run each Base in a child process. |
| WASM rejects a statement the Node engine accepts (schema, `EXISTS` subquery, map-valued `evidence`). | Smells panel is empty or errors on the demo. | The full-text index is skipped by design. For others, record the error and fall back to the CLI-only submission (page cut). |
| Evidence map or list values arrive in a different shape from the Node client. | `toFinding` throws in the worker. | Normalise in `WasmRunner.run` (JSON values are plain objects and arrays already). |
| Vite cannot bundle `xlsx` for the worker. | Build error about `fs` or `stream`. | Import `xlsx/xlsx.mjs` through a Vite alias. This is a build setting, not a code change. |
| Pages base path differs from `/Cellar/` (case matters). | Blank page with 404s for `relate/relate.js`. | Change `--base` in `web:build`. |

## Testing Strategy

Property-based testing is not used in this spec. The work is a command-line report generator, a shell script, a README, a UI and a deployment workflow, and the project rules say not to add tests beyond the ones the spec lists. The spec lists one: the evaluation reproducibility check (Requirement 2.12). That check is an example-based test with a fixed seed, not a property test, so the Correctness Properties section and the prework step are omitted. The two properties worth stating (the eval is deterministic for a fixed seed; no result file holds a timestamp or path) are held by that one test and by the output rules in the Output section.

**The one new test**, `test/eval/reproducible.test.ts`:

- Calls `runEval({ seed: 42, bases: ['samples/lemonade-clean.xlsx'], enronDir: null })` twice.
- Asserts `renderInjectionJson(first) === renderInjectionJson(second)`.
- Sets a long timeout (about 5 minutes) because each run imports up to 120 Mutants into `:memory:` stores. The first measurement of this runtime is recorded in the task, and `npm test` time is noted in `docs/spike-notes.md`.

The existing tests must keep passing (Req 2.13). The loader move is covered by the existing golden store test and by `test/no-node-imports.test.ts`, which now also scans `src/core/load.ts`.

**Command checks** (run by the agent, results written to the task notes or the checklist, none committed as test files):

| Check | Requirement |
|---|---|
| `npm run eval -- --seed 42` twice, `cmp eval/results/injection.json` between runs | 2.9 |
| `grep -nE 'Math\.random\|new Date\|Date\.now' src/eval/*.ts` prints nothing | 2.16 |
| `node dist/cli/index.js stats data/enron` and an empty directory | 3.13 |
| Corpus fetch run, then `git ls-files data/ \| wc -l` is 0 and the history scan is empty | 3.11 |
| `wc -w README.md` under 1,000; `grep -c 'npx cellar' README.md` is 0; each `ANY SHORTEST` sentence read | 5.2, 5.5, 5.6 |
| Fresh clone, `bash scripts/smoke.sh`, exit 0 | 6.7 |
| `cellar import` of `samples/lemonade.xlsx` before and after the loader move, node and relationship counts equal | 7.9 |
| Headless Chrome on the local build: no console error, six findings, cross-sheet precedent highlight | 8.12, 9.7, 10.2 |
| `curl -I` on the deployed `relate_bg.wasm` | 12.4 |
| The checklist table commands | 14 |

Manual checks stay with the owner: Manual_Tasks A to E (Requirement 15).

## Requirements Coverage

| Requirement | Where it is designed |
|---|---|
| 1 Injection operators | Error injection: operator contract, six operators, selection |
| 2 Evaluation run | Error injection: bases, pipeline, metrics, output; Testing Strategy |
| 3 Corpus statistics and fetch | Corpus fetch; `cellar stats` |
| 4 Hand-check sheet | `cellar handcheck` |
| 5 README | README |
| 6 Smoke script | `scripts/smoke.sh` |
| 7 Browser-ready core | Core loader move; Worker; Queries in the browser |
| 8 Page loading | Build and layout; Worker; Page behaviour |
| 9 Grid and highlighting | Page behaviour |
| 10 Smells panel and Show the Cypher | Page behaviour (Cypher table) |
| 11 Graph panel | Graph panel |
| 12 Deployment | Deployment |
| 13 AI-use log and docs | AI-use log and docs |
| 14 Submission checklist | Submission checklist |
| 15 Manual tasks | Manual tasks |
