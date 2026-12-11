# Spike notes

## Node spike (Requirement 2)

- Script: `scripts/spike-node.ts`. Run with `node --experimental-strip-types --no-warnings scripts/spike-node.ts` (Node v22.16.0).
- Relate version: `@relate/relate` 1.6.0, Relate CLI 1.6.0.
- Outcome: success. No errors.
  - Writer process created three Cell nodes (A1, B1, C1) and two READS edges (C1->B1, B1->A1) in `spike.rl`.
  - `MATCH p = ANY SHORTEST (c:Cell {id: $id})-[:READS]->+(x:Cell) RETURN x.id` from `C1` returned `['B1', 'A1']`.
  - After the writer exited, a second process opened `spike.rl` with `{ readOnly: true }` and returned both READS edges (`B1->A1`, `C1->B1`).
- If the writer fails, the script reports the failure and does not start the reader.
- The Node client has no close method; the writer lease is released when the writer process exits.

## WASM spike (Requirement 3)
- Files: `web/spike.ts` (module worker), `web/index.html` (page), `web/tsconfig.json` (DOM/worker libs, kept out of the main `tsc` build).
- Package: `@relate/relate-wasm` (installed from npm, latest at install time).
- Build: `npx esbuild web/spike.ts --bundle --format=esm --outfile=web/dist/spike.js`, then `cp node_modules/@relate/relate-wasm/relate_bg.wasm web/dist/`. Serve `web/` over HTTP and open `index.html`. The wasm URL is passed to `init({ module_or_path })` explicitly because the bundle moves the module.
- Browser: Google Chrome 159.0.8154.58, headless (`--headless=new`), driven over the DevTools protocol.
- Outcome: success. The worker created `(:Cell {id: 'A1'})` in an in-memory `RelateDb` and read it back; the page received `{"ok":true,"rows":[{"id":"A1"}]}`. No errors.
- Note: passing the wasm URL as a bare string to `init()` logs a deprecation warning; the object form is used.

## Timing check (Requirements 13.9, 14.4, 15.4)

- Script: `scripts/time-check.ts`. Run with `npm run build && node --experimental-strip-types --no-warnings scripts/time-check.ts`. The workbook is written to the OS temp directory and not committed.
- Workbook: 10,002 cells on three sheets. `Data!A` and `Data!B` hold 2,500 inputs each. `Calc!A` is a 2,500-step running total (`A_n = A_(n-1) + Data!A_n`). `Calc!B` is `A_n * Data!B_n` (cross-sheet). `Summary!A1 = SUM(Calc!B1:B2500)` and `Summary!A2 = Calc!A2500 + A1`.
- Method: wall time of the built CLI (`node dist/cli/index.js ...`), one process per run, 5 runs each, median reported. Node v22.16.0, Relate 1.6.0.

| Command | Median | Runs (ms) | Limit | Result |
|---|---|---|---|---|
| `import` | 3551 ms | 3504, 4501, 3767, 3551, 3488 | 2 s | FAIL |
| `trace Summary!A2` | 1760 ms | 1799, 1760, 1760, 1776, 1749 | 1 s | FAIL |
| `trace Calc!A2500` | 24260 ms | 24245, 24260, 24278, 24302, 24100 | 1 s | FAIL |
| `impact Data!A1` | 22180 ms | 22144, 22120, 22180, 22568, 22566 | 1 s | FAIL |

- Verdict: `ANY SHORTEST` did not pass. Trace and impact are over 1 s on a deep chain, so the breadth-first fallback (task 12.5) is needed. Import is also over its 2 s limit (3.5 s); the fallback does not address that, so import needs its own look (the time includes about 0.2 s of Node start-up; the split between parse, build and load was not measured).

## Breadth-first fallback (task 12.5, Requirements 14.5, 15.5)

- Choice: `trace` and `impact` now use `src/cli/bfs-fallback.ts`. It runs one hop per query with `UNWIND $frontier` (two queries per level: direct `READS`, and `READS` to a Range then `COVERS`), keeps the visited set and step counts in TypeScript, then fetches properties, labels and the output flag in one query. Steps count Cell nodes only, as in the Cypher files. `queries/trace.cypher` and `queries/impact.cypher` stay as the golden-proven reference.
- Equivalence: an ad-hoc script (deleted) compared the fallback with the Cypher files for every cell as the start cell in the `basic`, `cross-sheet`, `cycle`, `names`, `arrays` and `whole-column` golden stores. Rows were identical (same columns, same order).
- Rerun of `scripts/time-check.ts` (same workbook and method as above):

| Command | Median | Limit | Result |
|---|---|---|---|
| `import` | 3545 ms | 2 s | FAIL (unchanged, not touched) |
| `trace Summary!A2` | 1834 ms | 1 s | FAIL |
| `trace Calc!A2500` | 1849 ms | 1 s | FAIL |
| `impact Data!A1` | 1880 ms | 1 s | FAIL |

- Trace and impact dropped from 22-24 s to about 1.8 s but are still over 1 s. The remaining time is mostly opening the store, not the traversal. Measured on `timing.rl`: `NodeRunner` open (read-only) 1344 ms; 1,000 direct hop queries 80 ms; 1,000 range hop queries 59 ms. The 2,500-level traversal is therefore about 0.3 s, and Node start-up is about 0.2 s. No change to the traversal can bring the CLI under 1 s while the open costs 1.3 s. A decision is needed on the limit, on what the open is doing (the whole graph is held in memory), or on measuring query time separately from open time.
- Import time split (one process, same workbook, two runs, ms): read 0, parse 55, derive 84, build 33, load 3300. Load is about 94% of the import. The loader was not changed.
## Gate run, 2026-12-10 (Requirement 20)

Gate_Workbooks: `samples/budget.xlsx` and `samples/edge-cases.xlsx` (authored), and the Enron files `lynn_blair_000_1_1.pst.152.xls`, `brad_mckay_000_1_1.pst.11.xls` and `theresa_staab_000_1_1.pst.156.xls`. theresa_staab replaces `scott_neal_000_1_1.pst.752.xls`, which was used in the first run, because it is the file that found the defined-name bug below. Enron stores are in `data/stores/` (not committed). All five were imported with the store checkpoint below in place.

### Fixes found by the gate

1. **theresa_staab crashed at build** with `n.refersTo.trim is not a function`. In this `.xls` file SheetJS returns two hidden `_Order1` names as the number 255, not text. The parser now converts every name's value to text, so `255` becomes a constant name (`ef1960a`).
2. **Same-named names on different sheets were merged into one node.** Sheet-scoped names now have ids of the form `name:Sheet!Name`; workbook-scoped ids stay `name:Name` (`348a76c`). theresa now has 11 Name nodes instead of 9, and lynn 21 instead of 14.
3. **Every open replayed the whole write-ahead log.** The import never wrote a snapshot, so each read-only open of the store rebuilt it from the log. `cellar import` now calls `Database.checkpoint()` after loading an on-disk store (`NodeRunner.checkpoint()`, called from `loadToFile`).

4. **The loader set properties slowly.** `CREATE (n:Cell) SET n = r` took 865 ms for lynn's 7,202 cells. Writing the properties inline, `CREATE (n:Cell {a1: r.a1, col: r.col, ...})`, took 275 ms and stored the same 96,714 properties. Indexes, batch size and disk versus memory made no measurable difference. The loader now builds the inline map from the row keys (`propMap` in `src/cli/loader.ts`), for nodes and relationships. Keys are checked against an identifier pattern; values still go only in `$rows`.

### Imports

Wall time of the built CLI, one run each, except lynn (median of 5).

| Workbook | Sheets | Cells | Formulas | Ranges | Names | Parse_Coverage | Untraceable | Import |
|---|---|---|---|---|---|---|---|---|
| budget | 3 | 72 | 44 | 4 | 1 | 100.0% | none | 0.39 s |
| edge-cases | 2 | 29 | 10 | 2 | 0 | 80.0% | dynamic 2 | 0.35 s |
| lynn_blair 152 | 5 | 7,202 | 1,398 | 216 | 21 | 98.4% | broken-ref 22 | 2.49 s |
| brad_mckay 11 | 16 | 164 | 62 | 17 | 0 | 100.0% | none | 0.39 s |
| theresa_staab 156 | 5 | 909 | 369 | 54 | 11 | 98.4% | broken-ref 6 | 0.70 s |

- lynn's import, median of 5: 2.80 s in the first gate run (one run, no checkpoint), 3.19 s with the checkpoint, and 2.49 s with the faster loader (runs 2444, 2477, 2487, 2501, 2530 ms). Limit 2 s: FAIL.
- Split before the loader change (two runs, ms): parse 70, derive 55, build 43, open 17, load 2540, checkpoint 200.
- What is left after the loader change: Node start-up about 0.2 s, parse to build 0.17 s, checkpoint 0.2 s, node rows 0.4 s, relationship rows about 1.5 s. Each relationship statement spends about 150 ms of every 270 ms matching its two endpoints by id, and no rewrite of the statement changed that. Creating each Cell with its HAS_CELL edge in one statement saved only 70 ms and was not kept. The remaining option is Relate's bulk `relate import` from CSV, which would mean rewriting the loader around a subprocess. It was not tried.

### Trace and impact timing on lynn

Built CLI, one process per run, 5 runs, median. Same cells as the first run.

| Command | Before checkpoint | After checkpoint | Runs after (ms) | Rows | Limit | Result |
|---|---|---|---|---|---|---|
| `trace July!AC16` (the deepest formula, level 9) | 1036 ms | 237 ms | 225, 230, 237, 240, 255 | 777 | 1 s | pass |
| `impact July!B1` (the input with most direct readers, 24) | 996 ms | 190 ms | 185, 186, 190, 195, 196 | 81 | 1 s | pass |
| `query 'RETURN 1 AS x'` (start-up and open only) | 980 ms | 179 ms | 170, 179, 179, 184, 201 | 1 | n/a | n/a |

- The roughly 800 ms saved is the write-ahead-log replay on open. The earlier Timing_Check sections blame "opening the store" for the same cost.

### Spot check of sampled cells

`scripts/sample-formulas.ts <store> -n 10 --seed 1` on all five stores (50 cells).

- Formula text: for every sampled cell, the stored formula equals the formula SheetJS reads from the source file (50 of 50).
- Precedents: each sampled cell's precedent list was read against its formula by eye. All 50 match the references in the formula, including cross-sheet reads (lynn `Page 2!F6` reading `July!B$1` and `July!B$2`), sheet names with `''` and double spaces (edge-cases `P&L 2001!B2`, theresa `Enron  Wire!E37` reading `'CIG  WKST'!$A$2`), a defined name (budget `Monthly!C8` reading `TaxRate` as `Inputs!B1`), ranges and unions.
- budget `Summary!B4 = MAX(Monthly!D:D)` reads `Monthly!D1:D14`. Cellar clips whole columns to the used range (Requirement 6.3). Excel's Trace Precedents shows the whole column, so the two differ on display only.

### Check against a spreadsheet application (gate step 3)

The user did not run Trace Precedents by hand. Instead, the same 50 cells were checked against LibreOffice 7.3.7.2, driven headless through its Python UNO API. Each source file was opened hidden and read-only, with link updates and macros off, and never saved.

- Method: for each sampled cell, LibreOffice's own parsed formula tokens (`XFormulaTokens.getTokens()`) give its direct references, with relative offsets resolved against the cell and the real sheet of each reference. Defined names are resolved through LibreOffice's `NamedRanges` to the cells they refer to. Both sides are expanded to sets of cells and compared. This is LibreOffice's parser, independent of SheetJS and Cellar, and it is the reference data its Detective draws arrows from. It is not the on-screen Trace Precedents, and it is not Excel.
- `XFormulaQuery.queryPrecedents` was tried first and rejected. It returns the queried cell along with its precedents, and it reports references to other sheets on the current sheet (`Inputs!$B$2` came back as `Monthly!B2`).
- Result: 50 of 50 match (budget, edge-cases, lynn, brad and theresa each 10 of 10).
  - budget `Summary!B4 = MAX(Monthly!D:D)`: LibreOffice gives `Monthly!D1:D1048576`, and Cellar gives the used part, `Monthly!D1:D14`. This counts as a match (Requirement 6.3).
  - edge-cases `INDIRECT("B1")`: neither side has a precedent. `OFFSET(B1,1,0)`: both have `B1`.
  - lynn `July!AA102`: LibreOffice reads the formula as `'file:///U:/MKT/OMA/SUMAUG00.XLS'#$Aug.T45`, a link to another workbook. Cellar has no precedent. This confirms finding 1.
- Negative control: with one precedent removed from a Cellar list and one range widened, the check reported both as DIFF (8 of 10).
- The check script was ad hoc and is not in the repository.

### Trace and impact on the other gate workbooks (gate step 4)

Built CLI, median of 5 runs. Targets: the formula with the highest `level`, and the input with the most direct readers.

| Store | Trace | Impact | Limit |
|---|---|---|---|
| budget | `Summary!B5` 80 ms (43 rows) | `Inputs!B1` 81 ms (29 rows) | 1 s, pass |
| edge-cases | `P&L 2001!B10` 78 ms (5 rows) | `Bob's Data!B2` 74 ms (8 rows) | 1 s, pass |
| brad_mckay 11 | `Sheet1!D27` 85 ms (55 rows) | `Sheet1!D10` 82 ms (51 rows) | 1 s, pass |
| theresa_staab 156 | `Enron  Wire!G21` 118 ms (245 rows) | `CIG  WKST!K68` 109 ms (121 rows) | 1 s, pass |
| lynn_blair 152 | `July!AC16` 237 ms (777 rows) | `July!B1` 190 ms (81 rows) | 1 s, pass |

### Findings

1. **Links to other workbooks are labelled `broken-ref`, not `external` (lynn, 22 cells).** LibreOffice shows the full link, for example `'file:///U:/MKT/OMA/SUMAUG00.XLS'#$Aug.T45`. Every one refers to a sheet that is not in the workbook (`Aug!T43` to `Aug!T48`, `June!$AA$47`, `'OGE '!$R$47`, `Tenaska!$R$46`, `Texaco!$R$48` and others), and every one has a non-error cached value (for example `July!AA102 = Aug!T45`, cached 185.9). SheetJS drops the book prefix when it reads these `.xls` links. Cellar creates no READS for them either way, so nothing is guessed; only the reason code is wrong. **Accepted for now.** It goes in the README's limitations when the README is written (a later spec).
2. **theresa_staab's 6 broken-ref cells are genuine.** Each formula contains a literal `#REF!` (for example `Renegade Invoice!H119 = ROUND(#REF!*-#REF!,0)`).
3. **Timing:** after the checkpoint, trace and impact on lynn pass with about 760 ms to spare. lynn's import (2.49 s after the loader change) fails its 2 s limit; the relationship rows are the largest part.

### Timing_Check rerun after both fixes

`scripts/time-check.ts`, same 10,002-cell workbook as above, median of 5.

| Command | First run | After fallback | After checkpoint and loader change | Limit | Result |
|---|---|---|---|---|---|
| `import` | 3551 ms | 3545 ms | 2649 ms | 2 s | FAIL |
| `trace Summary!A2` | 1760 ms | 1834 ms | 657 ms | 1 s | pass |
| `trace Calc!A2500` | 24260 ms | 1849 ms | 757 ms | 1 s | pass |
| `impact Data!A1` | 22180 ms | 1880 ms | 785 ms | 1 s | pass |

Requirements 14.4 and 15.4 are now met. Requirement 13.9 (import under 2 s) is not: 2.65 s here and 2.49 s on lynn. The script's last line still says the fallback is needed; that refers to `ANY SHORTEST`, which `trace` and `impact` no longer use.

### Gate status

| Step | Status |
|---|---|
| 1. Five Gate_Workbooks | done |
| 2. Each imports, counts and Parse_Coverage plausible | done; all five import |
| 3. Sampled precedents match a spreadsheet application | done against LibreOffice's parsed formulas (50 of 50); Excel and the on-screen Trace Precedents were not used |
| 4. Trace and impact under 1 s on every workbook | done; 74 to 237 ms |
| 5. Failures recorded | done |

**Gate passed.** Every gate step is done. The owner accepted the LibreOffice formula check for step 3. Requirement 13.9 was changed to match the build guide's target: the demo workbook imports in under 2 s, and a workbook of about 10,000 cells in under 3 s. Both measured imports meet it (2.49 s on lynn, 2.65 s on the Timing_Check workbook; budget takes 0.30 s). The `relate import` CSV route was not taken.

## Cellar Analysis: manual task B (MCP demo check)

Run by Kiro on the owner's behalf on 2026-12-10, not by the owner. A scripted MCP client (`@modelcontextprotocol/sdk` stdio client) started the server with the `cellar` command from `.mcp.json` and called the tools on `stores/lemonade.rl`.

- Tools listed: `explain_cell`, `blast_radius`, `find_smells`, `preflight_edit`. The `preflight_edit` description states the Agent_Contract.
- `explain_cell Summary!B2`: derivation `Summary!B2 = SUM('P&L'!B2:D2) (cached 500667.33); reads P&L!B2 [Revenue; 2025], P&L!C2 [Revenue; 2026], P&L!D2 [Revenue; 2027]`. 100 precedents, `truncated: true`.
- `find_smells`: the six expected findings from `samples/lemonade.errors.md`, `truncated: false`.
- `preflight_edit Assumptions!B3 := 5`: verdict `review`, 122 cells change, max 6 steps, `plug-will-not-update` on `Revenue!C20`. `Costs!E20` is correctly absent from the outputs, because the plug cuts its chain to the edit.
- Not checked: that an LLM agent shows the warnings to the user before writing (Req 23.3). A script has no such behaviour. The tool description instructs it, but the behaviour of a real agent was not observed.
- Minor: the plug warning appears twice, once for each formula neighbour (`Revenue!C19` and `Revenue!C21`). Not fixed.

## Corpus run
`node dist/cli/index.js stats data/enron` on 2026-12-10, output in `eval/results/corpus.json` (file names and SHA-256 only, no cell contents). Not the 15-workbook cut.
- `data/enron/` holds 50 files. 10 are older gate files with formulas=0 (not deleted, so the run covers the whole directory as the task says): 9 of them import with 0 formulas and 1 fails.
- Workbooks imported: 49. Failed: 1 (`benjamin_rogers_000_1_1.pst.72.xls`, unrecognized file signature).
- Overall Parse_Coverage: 99.17%.
- Import time: median 113 ms, slowest 2150 ms (`dutch_quigley_000_1_1.pst.199.xls`).
- Share of workbooks with at least one Finding: repeated-constant 59.2%, range-stops-short 28.6%, reads-blank-or-text 26.5%, inconsistent-formula 18.4%, hardcoded-in-formula-run 10.2%, circular-reference 0%. The shares are over 49 workbooks, 9 of which have no formulas.
- `git log --all --name-only` shows no `data/` path and no `.xls` file in history.

## Evaluation run

- Command: `npm run eval -- --seed 42`, run on 2026-12-11. Two runs gave byte-identical `eval/results/injection.json` (`cmp`). The file holds no timestamp and no absolute path, and `grep` finds no `Math.random`, `new Date` or `Date.now` in `src/eval/`.
- Bases: 14 (lemonade-clean.xlsx and 13 Enron files that parse, have 20 to 1,500 formulas and no untraceable formula). Mutants per Operator: 142, 226, 186, 70, 162, 212 (truncate-range, formula-to-value, off-by-one-ref, bury-constant, ref-to-blank, add-cycle). No Mutant failed.
- Run time: 6 min 45 s wall clock. Peak resident memory: 1.32 GB.
- Memory over 100 `:memory:` loads of lemonade-clean.xlsx: resident memory went from 65 MB to 830 MB (about 7 MB per load) with no collection, and to 200 MB after a forced collection. The stores are reclaimed, but V8 does not collect them on its own because the memory is native. `runEval` forces a collection every 10 Mutants (`--expose-gc` set at run time through `node:v8`), so the one-Base-per-child-process fallback was not built.
- Results: recall 33.1% (range stops short), 100.0% (hard-coded value), 94.1% (inconsistent formula), 100.0% (repeated constant), 100.0% (reads blank or text), 100.0% (circular reference). Precision of new findings: 68.6%, 93.4%, 100.0%, 63.2%, 100.0%, 100.0%. The low recall for range stops short is a real finding of the run and is not tuned away here.
- `bury-constant` writes a negative input as `(-5)`, so `B1-A1` becomes `B1-(-5)` and never `B1--5`.
## Reproducibility test
- `test/eval/reproducible.test.ts` runs `runEval` twice (seed 42, `samples/lemonade-clean.xlsx` only, no Enron) and compares `renderInjectionJson`. Measured on 2026-12-11: 28.0 s for the test, 28.5 s for `vitest run` on that file alone.
- `npm test` total: 29.1 s wall clock (77 tests in 10 files, all passing). Before this test the suite ran in under 2 s, so the test accounts for nearly all of the time.
## WASM spike history
- `web/spike.ts` (the WASM spike worker) was deleted in task 7.2 of the Surfaces spec. The Vite page replaces it and `web/index.html` is no longer the spike page. The file stays in git history.

## Deployment check

Checked 2026-12-11 (UTC) against the remote `https://github.com/souparno-nag/Cellar.git`, after Manual task C.

```
curl -sI https://souparno-nag.github.io/Cellar/
curl -sI https://souparno-nag.github.io/Cellar/relate/relate_bg.wasm
```

| URL | Status | Content-Type | Size |
| --- | --- | --- | --- |
| `/Cellar/` | HTTP 200 | `text/html; charset=utf-8` | 1549 bytes |
| `/Cellar/relate/relate_bg.wasm` | HTTP 200 | `application/wasm` | 9506040 bytes |

The wasm file is served as `application/wasm`, so streaming instantiation works and no fallback fix is needed. Manual task D (fresh Chrome profile, "Try the demo workbook") is still open, and deployment is not signed off.

## Hand-check of 40 Enron findings (Manual task A, done by the agent)

The owner delegated Manual task A. Kiro labelled the 40 rows of `eval/handcheck.csv` by reading each finding's formula, cached value and neighbouring cells with SheetJS. No spreadsheet application was used. The CSV stays git-ignored.

| Label | Count | What |
|---|---|---|
| real problem | 1 | A rate of 0.5995 typed into 52 formulas (`repeated-constant`) |
| deliberate pattern | 31 | 29 `reads-blank-or-text` on filled-down templates whose blank cells are unused rows or columns; 2 `repeated-constant` on `/12` (annual to monthly) |
| Cellar mistake | 8 | 6 `reads-blank-or-text` where the "label" is a number stored as text, which Excel coerces; 1 `repeated-constant` on `*-1`, which the ignore list should drop like 1; 1 `hardcoded-in-formula-run` on a typed data column between difference columns |

The sample is skewed: 30 of the 40 come from two versions of one workbook (`lynn_blair` 144 and 152), and 35 are `reads-blank-or-text`. One blank read (`Sheet1!AL35` reading `July!AE49`, a blank between two filled rows) is labelled deliberate but may be missing data. Not fixed: number-stored-as-text targets and `-1` in the constant ignore list.

### Fixes after the hand-check

- `-1` added to the constant ignore list (`604bd27`), so `*-1` sign flips are no longer `repeated-constant`.
- A label that is a number stored as text (for example `"36"`) no longer counts as text in `reads-blank-or-text` or in preflight (`47915c1`). Excel converts it in arithmetic.
- Found while checking: piped CLI output was cut at 64 KiB because the CLI exited before stdout flushed. Fixed in `3fafb34`.
- Re-checked on the Enron files: the 6 numeric-text findings and the `-1` finding are gone. The `hardcoded-in-formula-run` mistake (a data column between difference columns) is not fixed.
- Re-run with seed 42: `injection.json` is unchanged. `corpus.json`: reads-blank-or-text share 26.5% -> 22.4%; median import 118 ms, slowest 1,950 ms. Other aggregates unchanged.
