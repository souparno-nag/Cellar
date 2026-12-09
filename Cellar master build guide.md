# Cellar: master build guide

Relate by Neo4j Hackathon · Dec 9, 2026 · @Souparno

## What Cellar is

Cellar turns a spreadsheet into a graph of cells and references, stored in one Relate file. People and agents can then trace any number to its inputs, see what an edit will break, and catch silent formula errors before they ship.

**The problem.** Spreadsheets are programs with no tests, no linter and no review. In the Enron corpus, 24% of workbooks with at least one formula contain an Excel error ([Hermans and Murphy-Hill](https://figshare.com/articles/Enron_s_Spreadsheets_and_Related_Emails_A_Dataset_and_Analysis/1222882)). Reinhart and Rogoff's debt paper averaged rows 30 to 44 instead of 30 to 49 and silently dropped five countries. Now agents edit spreadsheets too, and they cannot see the dependency structure either.

**What it does.** Four verbs over one graph:

- **Trace:** why this number has this value: the chain of formulas back to the input cells, with their row and column labels.
- **Impact:** what changes if this cell changes (the blast radius), and which outputs it reaches.
- **Smells:** named Cypher checks for silent errors: a SUM that stops short of its data, a hard-coded number inside a column of formulas, one formula that differs from its neighbours, a magic constant copied into 14 formulas.
- **Preflight:** before an agent writes an edit, check it: cells that will change, outputs reached, hard-coded cells that will not update, formulas the edit makes inconsistent, cycles it creates.

Three ways in: a `cellar` CLI, a browser page where you drop a workbook and nothing is uploaded, and an MCP server so Claude Code or any agent can ask the graph before it edits.

**How a formula becomes a graph.**

```text
Sheet "P&L"
  B1   0.18                    tax rate          (input)
  C2   1200                    revenue Jan       (input)
  C3   1350                    revenue Feb       (input)
  C4   1100                    revenue Mar       (input)
  C5   =SUM(C2:C4)*(1-B1)      net Q1            (formula)

Graph
  (C5)-[:READS]->(B1)
  (C5)-[:READS]->(Range C2:C4)-[:COVERS]->(C2), (C3), (C4)

"What breaks if I change C3?"
  = follow READS and COVERS backwards from C3: C3 <- C2:C4 <- C5 <- every cell that reads C5
```

**The demo moment.** Click a total and its ancestry fans out across four sheets. A smell flags an average that skips five rows. An agent proposes an edit; preflight answers that 214 cells will change and two hard-coded plugs downstream will silently not update. (Numbers here are placeholders until your demo workbook exists.)

**Why it can score.** The idea comes from the organizers' own idea vault ([Spreadsheets are Graphs](https://github.com/jexp/relate-ideas)), and no spreadsheet entry appeared in the \~200 gallery entries checked on 9 Dec.

| Criterion | Points | How Cellar earns them |
| --- | --- | --- |
| Relate and connected context | 30 | Every answer is a traversal over READS and COVERS; one `.rl` file per workbook; a store judges can open with `relate query` |
| Functionality and completeness | 25 | Import, trace, impact, 8 to 10 smells, preflight, MCP, browser page, all working on real workbooks |
| Usefulness | 20 | Every finance team and every spreadsheet-editing agent has this problem |
| Documentation and reproducibility | 15 | Three commands from a clean clone, no API key, committed stores, measured detection numbers |
| Creativity | 10 | Agent preflight on top of a classic research idea; graph travels with the workbook |

## Primer: graphs, Cypher and Relate

You need three ideas to build Cellar: a property graph, Cypher patterns, and Relate's embedded store. Everything else is ordinary TypeScript.

**Property graph.** Data is **nodes** (things) and **relationships** (typed, directed connections). Both carry **properties** (key-value pairs). Nodes carry **labels** that group them. In Cellar a cell is a `:Cell` node, and "C5 uses B1" is a `READS` relationship from C5 to B1.

**Cypher** describes data as ASCII-art patterns: `(a)` is a node, `-[:READS]->` a relationship. You write the shape you want and the engine finds every match. The five patterns Cellar uses:

```cypher
// 1. Find a starting cell (an index on :Cell(id) makes this fast)
MATCH (c:Cell {id: $id}) RETURN c.formula, c.value

// 2. One hop: what does C5 read directly?
MATCH (c:Cell {id: $id})-[:READS]->(x) RETURN x

// 3. Many hops: everything downstream of a cell (+ = one or more hops;
//    ANY SHORTEST keeps one path per reached cell instead of every path)
MATCH p = ANY SHORTEST (c:Cell {id: $id})<-[:READS|COVERS]-+(d:Cell) RETURN d.id

// 4. A shortest chain between two cells
MATCH p = SHORTEST 1 (a:Cell {id: $from})-[:READS|COVERS]->+(b:Cell {id: $to}) RETURN p

// 5. Bulk load: one statement, many rows passed as a parameter
UNWIND $rows AS r CREATE (:Cell {id: r.id, a1: r.a1, formula: r.formula})
```

Parameters (`$id`, `$rows`) are passed separately from the query text. Always use them: they keep values out of the query and let one statement load thousands of rows.

**Neo4j vs Relate.** Neo4j is the graph database server (or the Aura cloud service). Relate is Neo4j's new embedded engine, written in Rust: it runs inside your process like SQLite, with no server. The same Cypher works in both for what Cellar needs.

| Relate surface | What Cellar uses it for | Call |
| --- | --- | --- |
| Node.js binding `@relate/relate` | CLI and MCP server open and query `.rl` files | `Database.open("wb.rl")`, `db.connect()`, `conn.query(cypher, params)` |
| Read-only open (Node) | MCP server and queries never modify the store | `Database.open("wb.rl", { readOnly: true })` |
| Transactions (Node) | Import commits as one unit | `conn.begin()`, `conn.commit()`, `conn.rollback()` |
| Browser build `@relate/relate-wasm` | Drop-a-workbook page, in-memory store in a module worker | `new relate.RelateDb()`, `db.execute(statement, JSON.stringify(params))` returns a JSON envelope |
| CLI `relate` | Judges open your committed stores; quick checks | `relate query -d stores/demo.rl "MATCH (c:Cell) RETURN count(c)"` |
| MCP server | Generic Cypher access for any agent | `relate serve --mcp stdio --database ./stores/demo.rl --read-only` (tools `read_cypher`, `get_schema`) |

Sources: [Node.js guide](https://relatedb.ai/docs/get-started/node/), [browser guide](https://relatedb.ai/docs/get-started/browser/), [MCP guide](https://relatedb.ai/docs/guides/agents/connect-over-mcp/), [Cypher dialect](https://relatedb.ai/docs/concepts/cypher-dialect/).

**Relate rules that shape the design.**

- **One writer per store.** A `.rl` file cannot be opened at all, even read-only, while a writer holds it. So: import first, close, then query or serve. Read-only opens never create a store.
- **The browser cannot open `.rl` files.** It uses an in-memory store (or OPFS in a dedicated worker), has no explicit transactions (`BEGIN` is a syntax error), and was tested in Chrome only. The page seeds its own store from the parsed workbook.
- **Whole graph in memory.** Fine for workbooks; sample, do not load the whole Enron corpus into one store.
- **No graph-algorithm library.** Cycles (strongly connected components) and chain depth are computed in TypeScript at import and stored as properties. Cypher answers the questions.
- **Traversal cap.** An explicit variable-length bound above 500 hops is refused unless `--max-traversal-depth` raises it. Unbounded \`+\` is exempt, so Cellar writes \`+\` under an \`ANY SHORTEST\` selector, which keeps one path per reachable cell instead of every path.
- **Errors are typed.** `RelateError` carries `gqlStatus`, `code` and `retryable`; the browser returns errors inside the envelope instead of throwing.

## Scope

Ship the must-haves by Thursday night; everything after that is polish. Tick items off as they land.

**Must have (the submission is weak without these)**

- [ ] `cellar import` turns an `.xlsx` or `.xls` into one `.rl` store per workbook
- [ ] `cellar trace` and `cellar impact` answer from the store with labels
- [ ] Smell pack v1: six smells, each a documented `.cypher` file
- [ ] `cellar preflight` for value and formula edits
- [ ] MCP server with four tools: `explain_cell`, `blast_radius`, `find_smells`, `preflight_edit`
- [ ] Your own demo workbook with planted errors, plus its committed store
- [ ] Evaluation numbers from error injection
- [ ] README in the Devpost template, video of at most 2 minutes, repo topic `relate`

**Should have**

- [ ] Browser page: drop a workbook, see the graph, click a cell to light up its precedents or dependents, smells panel; deployed as a static site
- [ ] Enron corpus statistics over 30 to 50 real workbooks, including parse coverage
- [ ] Smell pack v2: eight to ten smells
- [ ] Claude Code skill file in the repo

**Stretch, only if ahead**

- [ ] Full-text search over labels ("where is churn computed?") then traverse
- [ ] `cellar diff old.xlsx new.xlsx`: formulas turned into values, ranges that shrank, new inconsistencies
- [ ] Package the importer as a Relate extension (`xlsx-to-graph`)
- [ ] Agent A/B: the same model with and without Cellar's tools on edit tasks

**Out of scope (say so in the README)**

- Calculating formulas. Cellar reads the cached values Excel saved; it never recalculates.
- Writing edits back. Cellar is read-only; the agent applies edits with its own tools after preflight.
- Macros, pivot tables, charts, conditional formatting, data validation.
- Structured table references, 3D references, external links, `INDIRECT` and `OFFSET` targets: recorded as untraceable, never guessed.
- Google Sheets.

## Architecture

One TypeScript core turns a workbook into nodes and relationships; three front ends load that into Relate and ask it questions. The CLI and MCP server write and read a `.rl` file through the Node binding. The browser page builds an in-memory store through the WASM build. Every question is a named `.cypher` file shared by all three.

&#91;embedded content: Cellar architecture: one core, two Relate stores, four front ends\]

The workbook is parsed once; the CLI path writes a `.rl` file that the CLI and both MCP servers read, and the browser path builds its own in-memory store from the same batch.

| Component | Runs in | Does | Main dependencies |
| --- | --- | --- | --- |
| `core/parse` | Node and browser | Reads workbook bytes into a model of sheets, cells, formulas and defined names | SheetJS |
| `core/formula` | Node and browser | Tokenizes formulas; resolves references to cells, ranges and names; R1C1 form; constants; functions; untraceable flags | none (own tokenizer) |
| `core/graph` | Node and browser | Builds the node and relationship batches; neighbours, labels, chain levels and cycles | none |
| `core/runner` | Node and browser | One `Runner` interface: `run(cypher, params) -> rows`, with a Node and a WASM implementation | none |
| `queries/` | shared files | Named, documented Cypher: trace, impact, smells, preflight steps | none |
| `cli` | Node 18+ | `cellar import`, `trace`, `impact`, `smells`, `preflight`, `stats` | `@relate/relate`, `commander` |
| `mcp` | Node 18+ | stdio MCP server with four tools; opens the store read-only | `@modelcontextprotocol/sdk`, `zod` |
| `web` | Chrome | Drop a file; a module worker parses and loads it; grid, graph and smells views | `@relate/relate-wasm`, `cytoscape`, Vite |
| `eval` | Node | Error injection and corpus statistics | core, cli |

**Data flow**

1. **Read.** SheetJS reads the bytes with `cellFormula: true`. Shared formulas arrive expanded per cell; array formulas carry an `F` range.
2. **Model.** Walk every sheet: `{sheet, row, col, a1, type, value, formula}` per populated cell, plus defined names.
3. **Analyse.** Tokenize each formula, resolve every reference, compute its R1C1 form, its numeric constants, its functions and any untraceable parts.
4. **Derive.** In TypeScript: column and row neighbours, header labels, chain level per cell and cycles (Tarjan's strongly connected components).
5. **Emit.** A `GraphBatch` of nodes and relationships with stable ids.
6. **Load.** Schema statements first (indexes), then `UNWIND $rows` batches of about 2,000 rows. The CLI wraps the import in one transaction; the browser commits per statement.
7. **Ask.** Named queries return rows; the CLI prints them, the MCP server returns JSON, the page highlights cells.

**Repo layout**

```text
cellar/
  src/core/        parse.ts formula.ts refs.ts r1c1.ts graph.ts derive.ts runner.ts   (no Node APIs)
  src/cli/         index.ts import.ts trace.ts impact.ts smells.ts preflight.ts stats.ts
  src/mcp/         server.ts
  queries/         trace.cypher impact.cypher smells/*.cypher preflight/*.cypher schema.cypher
  web/             Vite app: index.html main.ts worker.ts grid.ts graph.ts public/relate/
  eval/            inject.ts run-eval.ts corpus-stats.ts
  samples/         demo workbooks you authored (CC0) + golden mini-workbooks
  stores/          committed .rl stores for the samples
  test/            golden tests (vitest)
  .claude/skills/cellar/SKILL.md
  .mcp.json  CLAUDE.md  README.md  LICENSE
```

**Technology choices**

- **TypeScript everywhere.** One parser serves the CLI and the browser, and Relate's Node and WASM bindings have matching shapes (`query(cypher, params)` and `execute(statement, paramsJSON)`).
- **SheetJS community edition** reads `.xlsx`, `.xls` (BIFF2 to BIFF8), SYLK and HTML-as-xls: exactly the messy Enron formats. Install the current release from the SheetJS CDN; the npm registry copy (`xlsx@0.18.5`) is old.
- **Own formula tokenizer** (about 200 lines, a port of the classic Excel tokenizer algorithm that openpyxl also uses). Avoid HyperFormula's parser in an MIT or Apache repo: it is GPL-3.0 or commercial.
- **Cytoscape.js** for the neighbourhood graph and a plain HTML grid for the sheet. A spreadsheet reads best as a grid; the graph shows the cross-sheet chain.
- **Vitest** for golden tests; **commander** for the CLI.

## Graph model

One store holds one workbook: six node labels and nine relationship types. Ids are readable strings such as `P&L!C5`, so a judge can query any cell by its address.

```text
(:Workbook)-[:HAS_SHEET]->(:Sheet)-[:HAS_CELL]->(:Cell)
(:Cell)-[:READS]->(:Cell | :Range)          a formula reads a cell or a range
(:Range)-[:COVERS]->(:Cell)                 populated cells inside a range
(:Cell)-[:USES_NAME]->(:Name)-[:REFERS_TO]->(:Cell | :Range)
(:Cell)-[:DOWN]->(:Cell)                    next populated cell below, same column
(:Cell)-[:RIGHT]->(:Cell)                   next populated cell to the right, same row
(:Cell)-[:LABELLED_BY {axis}]->(:Cell)      nearest text label in the row or above in the column
(:Cell)-[:USES_CONST]->(:Const)             numeric literal typed inside a formula
```

**Nodes**

| Label | Id | Properties |
| --- | --- | --- |
| `Workbook` | file name | `name`, `sha256`, `sheets`, `imported_at`, `cellar_version`, `cells`, `formulas`, `untraceable` |
| `Sheet` | sheet name | `name`, `idx`, `used_range` |
| `Cell` | `Sheet!A1` | `sheet`, `a1`, `row`, `col`, `kind` (`formula`, `input`, `label`, `empty`), `vtype` (`n`, `s`, `b`, `e`, `d`), `value`, `text`, `formula`, `r1c1`, `fns`, `consts`, `level`, `scc`, `untraceable`, `reasons` |
| `Range` | `Sheet!C2:C40` | `sheet`, `a1`, `r0`, `c0`, `r1`, `c1`, `rows`, `cols`, `size`, `whole_axis` |
| `Name` | `name:Revenue` | `name`, `scope`, `refers_to` |
| `Const` | `const:0.35` | `value`, `uses` |

**Relationships**

| Type | Properties | Rule |
| --- | --- | --- |
| `READS` | `via` (`direct`, `range`, `name`), `absolute`, `cross_sheet` | One per distinct target per formula. A name reference adds a `READS` to the name's target with `via: 'name'`, so traversals need only `READS` and `COVERS` |
| `COVERS` | none | Range to each populated cell inside it. Ranges are shared: every formula using `C2:C40` reads the same node |
| `DOWN`, `RIGHT` | `gap` (cells skipped) | Turns "the cell next to me" into one hop, so consistency smells are patterns, not row arithmetic |
| `LABELLED_BY` | `axis` (`row`, `col`), `distance` | Scan left for the row label and up for the column header, stopping at the first text cell |
| `USES_CONST` | `count` | Makes "the same 0.35 typed into 14 formulas" a degree query |
| `HAS_SHEET`, `HAS_CELL`, `USES_NAME`, `REFERS_TO` | none | Structure and named ranges |

**Cell kinds.** `formula` has a formula. `input` is a typed number, date or boolean. `label` is typed text. `empty` is created only when a formula points directly at a blank cell, so that mistake is visible in the graph.

**Computed at import, stored as properties.** Relate has no graph-algorithm library, so TypeScript computes these once: `level` (longest chain of formulas from any input), `scc` (cycle id when the cell sits on a circular reference), `r1c1` (the formula with references written relative to its own cell), `consts` and `fns`.

**Schema (`queries/schema.cypher`)**

```cypher
CREATE CONSTRAINT cell_id IF NOT EXISTS FOR (c:Cell) REQUIRE c.id IS UNIQUE;
CREATE CONSTRAINT range_id IF NOT EXISTS FOR (r:Range) REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT name_id IF NOT EXISTS FOR (n:Name) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT const_id IF NOT EXISTS FOR (k:Const) REQUIRE k.id IS UNIQUE;
CREATE INDEX cell_kind IF NOT EXISTS FOR (c:Cell) ON (c.kind);
CREATE INDEX cell_pos IF NOT EXISTS FOR (c:Cell) ON (c.sheet, c.col, c.row);
CREATE FULLTEXT INDEX cell_text IF NOT EXISTS FOR (c:Cell) ON EACH [c.text];
```

Syntax from Relate's [indexes and constraints guide](https://relatedb.ai/docs/guides/cypher/indexes-and-constraints.md) and [full-text guide](https://relatedb.ai/docs/guides/cypher/full-text-and-hybrid-search.md). Check with `EXPLAIN` that `MATCH (c:Cell {id: $id})` plans as an index seek; the guide shows this only for a literal value.

## Parsing workbooks

The parser is the riskiest code, so it is built first and proven on ten generated mini-workbooks before any real file. A wrong reference makes every later answer wrong.

**Reading with SheetJS**

```ts
import * as XLSX from 'xlsx';            // installed from the SheetJS CDN tarball
const wb = XLSX.read(bytes, { type: 'array', cellFormula: true });
for (const name of wb.SheetNames) {
  const ws = wb.Sheets[name];
  const used = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null;
  for (const addr of Object.keys(ws)) {
    if (addr.startsWith('!')) continue;
    const cell = ws[addr];               // { t, v, f?, F?, w? }
    const { r, c } = XLSX.utils.decode_cell(addr);
    // t: 'n' number, 's' string, 'b' boolean, 'e' error, 'd' date; f: formula without '='
  }
}
const names = wb.Workbook?.Names ?? [];   // [{ Name, Ref, Sheet? }]
```

Shared formulas arrive expanded, one formula per cell. An array formula keeps its text on the top-left cell, and every cell in the block carries the block's range in `F`; give the other cells a `READS` to the anchor cell ([SheetJS formulae docs](https://git.sheetjs.com/sheetjs/docs.sheetjs.com/commit/403a102cb85e0ebd264dc984c510c63df47c6063.diff)). Cellar never calculates: `value` is the cached result Excel saved, and it may be missing in generated files.

**Tokenizer.** Split each formula into operands (reference, number, text, boolean, error), functions, operators, separators and parentheses. Handle double-quoted strings with `""` escapes, single-quoted sheet names with `''` escapes, error literals such as `#REF!`, and square brackets for table and external references. Port the classic Excel tokenizer algorithm (openpyxl's `Tokenizer` is a readable MIT reference) and test it before resolving anything.

**References to resolve**

| Form | Example | Handling |
| --- | --- | --- |
| Cell | `B7`, `$B$7`, `B$7` | `READS` the cell; create an `empty` cell if it is blank |
| Range | `C2:C40` | `READS` a shared `Range`; `COVERS` each populated cell inside |
| Whole column or row | `C:C`, `3:3` | Range clipped to the sheet's used range, `whole_axis: true` |
| Other sheet | `Inputs!B2`, `'P&L 2001'!C2:C9` | Resolve on that sheet; `cross_sheet: true` |
| Defined name | `TaxRate`, `Revenue` | `USES_NAME` the name, plus `READS {via: 'name'}` to its target |
| Union inside a function | `SUM(A1:A5, C1:C5)` | One `READS` per part |
| Dynamic | `INDIRECT(...)`, `OFFSET(A1,1,0)` | Read the static arguments; mark `untraceable`, reason `dynamic` |
| 3D | `Jan:Dec!B2` | `untraceable`, reason `3d-ref` |
| External workbook | `[1]Sheet1!A1` | `untraceable`, reason `external` |
| Table | `Sales[Amount]` | `untraceable`, reason `table-ref` |
| Spill | `A1#` | `untraceable`, reason `spill` |
| Broken | `#REF!` inside a formula | Reason `broken-ref`; this is also a smell |

**R1C1 form.** Rewrite every reference relative to the formula's own cell: relative parts become offsets, absolute parts stay fixed. In C5, `=A5*B5` becomes `RC[-2]*RC[-1]`; in C6, `=A6*B6` gives the same string; in C7, `=A7*B6` gives `RC[-2]*R[-1]C[-1]`, which differs. Equal R1C1 strings mean "the same formula copied", and that is what the consistency smells compare. Uppercase function names and drop whitespace first.

**Constants.** Record numeric literals typed inside formulas. Ignore 0 and 1, and ignore counts and positions passed to functions such as `ROUND`, `VLOOKUP`, `INDEX`, `MATCH`, `LEFT`, `MID`, `RIGHT` and `CHOOSE`. Keep the ignore list in one file so it is easy to tune.

**Labels.** For each number or formula cell, walk left along its row to the first text cell (row label) and up its column to the first text cell (column header), at most 20 cells each way.

**Levels and cycles.** Build the precedent lists (ranges expanded to their covered cells) in memory. Run Tarjan's strongly connected components **iteratively**: a recursive version overflows the JavaScript stack on a long running-total column. Any component with more than one cell, or a cell reading itself, is a cycle. Then take a topological order of the components and set `level` = longest chain from an input.

**Golden mini-workbooks.** A script writes each one with SheetJS, so they are reproducible. Each has an `expected.json` with node counts, relationship counts and specific edges; Vitest compares.

1. `basic`: three inputs, a `SUM`, a formula reading the `SUM`
2. `cross-sheet`: sheet names with a space, `&` and an apostrophe
3. `names`: `TaxRate` pointing at `Inputs!$B$1`
4. `anchors`: `$A$1`, `A$1`, `$A1` filled down and across
5. `whole-column`: `SUM(C:C)` under a header
6. `strings`: `"a,b"&A1` and `"Total:"` so commas and quotes inside strings are not references
7. `untraceable`: `INDIRECT`, `OFFSET`, an external reference, a table reference
8. `arrays`: a single-cell and a multi-cell array formula
9. `cycle`: two cells that read each other
10. `smells`: one planted example of each smell, with the expected findings

## Loading into Relate

Import writes one single-file store per workbook: schema first, then nodes, then relationships, each phase sent as `UNWIND $rows` batches of about 2,000 rows. A failed import deletes its partial file, so a store on disk is always complete.

**Why single-file mode.** The graph travels with the workbook as one `stores/<name>.rl`, and a judge opens it with one flag: `relate query -d stores/demo.rl --read-only "..."`. Directory mode would add live read-only tailing, which Cellar does not need. Write this reasoning into the README's "How it uses Relate" section.

**Node loader**

```ts
const { Database } = require('@relate/relate');

export function writeStore(path: string, g: GraphBatch) {
  if (existsSync(path)) rmSync(path);
  const conn = Database.open(path).connect();
  try {
    for (const ddl of SCHEMA) conn.query(ddl);
    load(conn, 'UNWIND $rows AS r CREATE (n:Cell) SET n = r', g.cells);
    load(conn, 'UNWIND $rows AS r CREATE (n:Range) SET n = r', g.ranges);
    // ... Workbook, Sheet, Name, Const
    load(conn, `UNWIND $rows AS r
                MATCH (a:Cell {id: r.src}) MATCH (b:Cell {id: r.dst})
                CREATE (a)-[:READS {via: r.via, absolute: r.absolute, cross_sheet: r.cross}]->(b)`, g.readsCell);
    load(conn, `UNWIND $rows AS r
                MATCH (a:Cell {id: r.src}) MATCH (b:Range {id: r.dst})
                CREATE (a)-[:READS {via: r.via, absolute: r.absolute, cross_sheet: r.cross}]->(b)`, g.readsRange);
    // ... COVERS, DOWN, RIGHT, LABELLED_BY, USES_CONST, USES_NAME, REFERS_TO, HAS_SHEET, HAS_CELL
  } catch (e) { rmSync(path, { force: true }); throw e; }
}

const load = (conn, cypher, rows) => {
  for (let i = 0; i < rows.length; i += 2000) conn.query(cypher, { rows: rows.slice(i, i + 2000) });
};
```

**Rules**

- Always give the label when matching by id (`MATCH (b:Range {id: ...})`), so the lookup uses the constraint's index. Split each relationship type by target label.
- Strip `null` properties in TypeScript before sending. Keep property values to strings, numbers, booleans and lists of those.
- Commit per batch rather than one giant transaction: a single commit's write-ahead-log record is capped at 64 MiB. Deleting the partial file on failure gives the same all-or-nothing result.
- Import runs in its own process and exits. A `.rl` cannot be opened, even read-only, while a writer holds it, and the Node client has no close method. Every later command opens the store with `{ readOnly: true }`.
- The evaluation harness and corpus statistics use `Database.open(':memory:')`: no files, no locks, hundreds of workbooks in one process.
- Log rows per second. Target: the demo workbook imports in under 2 seconds.

**Browser loader.** The same `GraphBatch` goes to the worker, which runs the same statements through `db.execute(statement, JSON.stringify({ rows }))`. The browser has no explicit transactions, so each batch commits on its own. If a statement returns an error envelope, discard that instance and start a fresh `new RelateDb()`; if `isWasmTrap(err)` is true the instance is dead anyway.

**Where the data lives**

| Path | Holds | Committed |
| --- | --- | --- |
| `samples/*.xlsx` | Demo workbooks you authored, golden mini-workbooks | Yes |
| `stores/*.rl` | One store per sample workbook | Yes |
| `data/enron/` | Enron sample fetched by script | No (`.gitignore`); commit the fetch script and the list of file hashes |
| `eval/results/*.json` | Evaluation and corpus numbers | Yes |

## Query and smell pack

Every command runs a named `.cypher` file with a header, and every smell returns the same four columns (`smell`, `cell`, `severity`, `evidence`), so the CLI, the MCP server and the browser render findings the same way. All Cypher below is a sketch: run each against its golden workbook before trusting it.

**Commands**

| Command | Query | Returns |
| --- | --- | --- |
| `cellar import <file> [-o stores/x.rl]` | `schema.cypher` + loader | Counts, parse coverage, untraceable reasons |
| `cellar trace <store> <cell>` | `trace.cypher` | Every precedent with steps, kind, formula and labels |
| `cellar impact <store> <cell>...` | `impact.cypher` | Every dependent with steps; which are outputs |
| `cellar smells <store> [--only ...] [--json]` | `smells/*.cypher` | Findings |
| `cellar preflight <store> --cell X (--formula "=..." \| --value N)` | `preflight/*.cypher` + TypeScript | Preflight report |
| `cellar query <store> "<cypher>"` | passthrough, read-only | Rows, for debugging and the video |
| `cellar stats <dir>` | in-memory stores | Corpus table |
| `cellar mcp <store>` | all of the above | stdio MCP server |

**File header**

```cypher
// name: range-stops-short
// title: Aggregate range stops before the end of its data
// why: Reinhart-Rogoff averaged rows 30-44 of a block that ran to row 49
// severity: high
// params: none
```

**Trace and impact.** `+` means one or more hops, and `ANY SHORTEST` keeps one path per reachable cell instead of enumerating every path, which can explode in a filled-down model. Unbounded `+` is also exempt from Relate's 500-hop cap ([patterns reference](https://relatedb.ai/docs/reference/cypher/patterns.md)).

```cypher
// trace.cypher: everything $id depends on, nearest first
MATCH p = ANY SHORTEST (c:Cell {id: $id})-[:READS|COVERS]->+(x:Cell)
OPTIONAL MATCH (x)-[:LABELLED_BY {axis: 'row'}]->(rl:Cell)
OPTIONAL MATCH (x)-[:LABELLED_BY {axis: 'col'}]->(cl:Cell)
RETURN x.id AS cell, x.kind AS kind, x.formula AS formula, x.value AS value,
       size([n IN nodes(p) WHERE n:Cell]) - 1 AS steps, rl.text AS row_label, cl.text AS col_label
ORDER BY steps, cell;

// impact.cypher: everything that changes if any of $ids changes
UNWIND $ids AS id
MATCH p = ANY SHORTEST (c:Cell {id: id})<-[:READS|COVERS]-+(d:Cell)
WITH d, min(size([n IN nodes(p) WHERE n:Cell]) - 1) AS steps
RETURN d.id AS cell, d.formula AS formula, steps,
       NOT EXISTS { (d)<-[:READS|COVERS]-() } AS is_output
ORDER BY steps, cell;
```

Fallback if either is slow on your largest workbook: breadth-first search in TypeScript, one hop per query, `UNWIND $frontier AS id MATCH (:Cell {id: id})<-[:READS|COVERS]-(n) RETURN DISTINCT n.id, labels(n)`. Measure both at the 19:00 gate.

**Smells**

| Smell | Finds | Severity | Version |
| --- | --- | --- | --- |
| `inconsistent-formula` | A formula whose R1C1 differs from its neighbours above and below (or left and right), which agree with each other | high | v1 |
| `hardcoded-in-formula-run` | A typed number sitting between two copies of the same formula: a plug that will not update | high | v1 |
| `range-stops-short` | A single-column range whose last covered cell is followed directly by more numbers of the same kind | high | v1 |
| `repeated-constant` | The same literal typed into 3 or more formulas instead of one input cell | medium | v1 |
| `reads-blank-or-text` | Arithmetic reading a blank cell or a text label directly | medium | v1 |
| `circular-reference` | Cells on a cycle (from the `scc` property) | high | v1 |
| `broken-reference` | `#REF!` inside a formula | high | v2 |
| `long-chain` | Outputs at the end of a chain of 12 or more formulas | low | v2 |
| `feature-envy` | A formula that reads 3 or more cells, all on one other sheet (from Hermans' inter-worksheet smells) | low | v2 |
| `untraceable` | Formulas with dynamic, 3D, external, table or spill references, with reasons | info | v2 |

```cypher
// inconsistent-formula (also write the RIGHT version)
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1 AND c.r1c1 <> up.r1c1
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {formula: c.formula, neighbour: up.id, neighbour_formula: up.formula} AS evidence;

// hardcoded-in-formula-run (also the RIGHT version)
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1
RETURN 'hardcoded-in-formula-run' AS smell, c.id AS cell, 'high' AS severity,
       {value: c.value, neighbour_formula: up.formula} AS evidence;

// range-stops-short (add a starts-late variant that walks DOWN into the first covered cell)
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(last:Cell {row: r.r1})-[:DOWN {gap: 0}]->(nxt:Cell)
WHERE nxt.vtype = 'n' AND nxt.kind = last.kind AND nxt.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(nxt) }
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {range: r.a1, first_left_out: nxt.id} AS evidence;

// repeated-constant
MATCH (k:Const)<-[:USES_CONST]-(c:Cell)
WITH k, collect(c.id) AS cells
WHERE size(cells) >= 3
RETURN 'repeated-constant' AS smell, cells[0] AS cell, 'medium' AS severity,
       {value: k.value, used_in: size(cells), cells: cells[0..10]} AS evidence;

// reads-blank-or-text (arith is set at parse time: the formula uses + - * / or ^)
MATCH (f:Cell {kind: 'formula'})-[:READS {via: 'direct'}]->(x:Cell)
WHERE x.kind = 'empty' OR (x.kind = 'label' AND f.arith)
RETURN 'reads-blank-or-text' AS smell, f.id AS cell, 'medium' AS severity,
       {target: x.id, target_kind: x.kind} AS evidence;

// circular-reference
MATCH (c:Cell) WHERE c.scc IS NOT NULL
WITH c.scc AS cycle, collect(c.id) AS cells
RETURN 'circular-reference' AS smell, cells[0] AS cell, 'high' AS severity, {cells: cells} AS evidence;
```

The smells draw on Hermans' spreadsheet-smell research and on ExceLint, whose authors ran it on the Reinhart-Rogoff workbook and found the excluded-countries error ([ExceLint paper](https://arxiv.org/pdf/1901.11100)). Credit both in the README.

## Preflight edit

Preflight answers "what happens if I make this edit?" before anyone writes to the workbook, and returns a verdict of `ok`, `review` or `block`. It never modifies the store: one impact query plus checks on the proposed formula, parsed by the same tokenizer and resolver as the import.

**Input**

```json
{ "edits": [
  { "cell": "P&L!C7", "formula": "=C6*(1+Inputs!B3)" },
  { "cell": "Inputs!B3", "value": 0.07 }
] }
```

**Checks, in order**

1. **Validate.** The cell exists (or is blank inside the used range); the new formula tokenizes and every reference resolves. An unknown name or sheet ends here with `block`.
2. **Blast radius.** Run `impact.cypher` over all edited cells: cells that will change, outputs reached, longest chain.
3. **Formula to value.** A `value` edit on a formula cell is how plugs are born: high severity.
4. **Plugs that will not update.** Typed numbers sitting inside the same formula run as a changed cell keep their old value. Query both axes:

   ```cypher
   UNWIND $changed AS id
   MATCH (d:Cell {id: id})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(q:Cell {kind: 'formula'})
   WHERE q.r1c1 = d.r1c1
   RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside
   // plus the mirror pattern (q above, d below) and the RIGHT versions
   ```
5. **Breaks or fixes a run.** Compare the new formula's R1C1 with its neighbours. If the neighbours agree with each other and the old formula matched them, the edit breaks the run. If the old formula was the odd one out, the edit fixes it. Either way, list the whole run so an agent can apply the change to every copy.
6. **Creates a cycle.** If any new precedent of an edited cell is already among that cell's dependents, the edit closes a loop: `block`.
7. **Range shrinks or grows.** If the new formula changes a range's bounds, report the cells that stop or start being counted ("C36:C40 will no longer be summed").
8. **Reads blank or text.** New direct references to an `empty` or `label` cell inside arithmetic.

**Output**

```json
{
  "verdict": "review",
  "changes": { "cells": 214, "outputs": ["Summary!D4", "Summary!D5"], "max_steps": 9 },
  "warnings": [
    { "code": "plug-will-not-update", "severity": "high", "cell": "P&L!C9",
      "message": "C9 is a typed 1200 between copies of =C8*(1+Inputs!$B$3); it keeps 1200 after this edit" },
    { "code": "breaks-run", "severity": "high", "cell": "P&L!C7", "run": "P&L!C5:C20",
      "message": "C7 no longer matches the formula copied down C5:C20" }
  ],
  "suggestions": [ { "code": "apply-to-run", "cells": ["P&L!C5", "P&L!C6", "P&L!C8"] } ]
}
```

**Verdict rule.** `block` for a cycle, a broken reference or an unresolved name; `review` for any high-severity warning; otherwise `ok`. The numbers in the example are placeholders.

**The agent contract** (written into the Claude Code skill and the MCP tool description): call `preflight_edit` before every workbook edit; if the verdict is not `ok`, show the warnings to the user before writing; after writing, re-import and run `find_smells` to confirm nothing new appeared.

## Agent layer

Agents get two MCP servers side by side: Cellar's own, with four task-shaped tools, and Relate's generic read-only server for anything else. Both open the same `.rl` read-only; read-only opens take no writer lease, so they can run together.

**Cellar MCP tools** (`src/mcp/server.ts`, stdio, `@modelcontextprotocol/sdk` with `zod` schemas)

| Tool | Input | Returns |
| --- | --- | --- |
| `explain_cell` | `cell`, `max_steps` (default 6) | Precedents nearest first, each with formula, value and row and column labels, plus a one-line derivation |
| `blast_radius` | `cells[]` | Count of dependents, outputs reached, the first 50 dependents with steps |
| `find_smells` | `only[]`, `min_severity` | Findings in the shared four-column shape, at most 100 |
| `preflight_edit` | `edits[]` of `{cell, formula}` or `{cell, value}` | The preflight report |
| `search_labels` (stretch) | `text` | Cells whose label matches, through the full-text index, then the formulas that read them |

Cap every list and say so in the result (`truncated: true`). Write each tool description as an instruction to the agent, for example: "Call before editing any cell of this workbook. If verdict is not ok, show the warnings to the user before writing."

**Registering both** (`.mcp.json` in the repo root; use absolute paths when the host may start servers elsewhere)

```json
{
  "mcpServers": {
    "cellar": { "command": "npx", "args": ["cellar", "mcp", "./stores/lemonade.rl"] },
    "relate": { "command": "relate", "args": ["serve", "--mcp", "stdio", "--database", "./stores/lemonade.rl", "--read-only"] }
  }
}
```

Relate's server exposes `read_cypher` and `get_schema`; with `--read-only`, writes return a tool error ([MCP guide](https://relatedb.ai/docs/guides/agents/connect-over-mcp/)). Claude Code asks for approval before using project-scoped servers.

**Claude Code skill** (`.claude/skills/cellar/SKILL.md`)

```markdown
---
name: cellar
description: Use when reading, auditing or editing Excel workbooks (.xlsx, .xls). Builds a formula graph with Cellar and checks every edit before it is written.
---
# Cellar
1. Import the workbook: `npx cellar import <file> -o stores/<name>.rl`. Re-run after any change to the file.
2. To answer "why is X this value", call explain_cell and cite the chain.
3. Before any edit, call preflight_edit with every cell you intend to change.
   - verdict block: do not write; explain why.
   - verdict review: show the warnings; offer the apply-to-run suggestion; ask before writing.
4. After writing, re-import and call find_smells; report anything new.
Cellar checks structure, not business logic. Never say a workbook is correct because no smells were found.
```

**Editing the workbook.** Cellar is read-only, so in the demo Claude Code writes the edit with a short openpyxl or SheetJS script. openpyxl saves formulas without their cached results; re-import still gets the structure right, and values come back once the file is recalculated (open and save in LibreOffice, or `soffice --headless --convert-to xlsx`).

**Demo flow for the video.** Prompt: "Raise the 2027 growth assumption to 7% in samples/lemonade.xlsx." Claude calls `preflight_edit`, gets `review` with two plugs that will not update and an apply-to-run suggestion, asks you, fixes the plugs too, re-imports, and `find_smells` comes back clean.

## Browser demo

One static page: drop a workbook (or press "Try the demo workbook"), and a module worker parses it, loads it into an in-memory Relate store and answers every click with the same `.cypher` files the CLI uses. Nothing is uploaded. This is the zero-install link judges will actually open.

**Engine setup** (from Relate's [browser guide](https://relatedb.ai/docs/get-started/browser/))

```bash
npm install @relate/relate-wasm
mkdir -p web/public/relate
cp -R node_modules/@relate/relate-wasm/{relate.js,relate_bg.wasm,trap.js,snippets} web/public/relate/
```

```ts
// web/worker.ts (module worker)
const engine = (f: string) => new URL(`${import.meta.env.BASE_URL}relate/${f}`, self.location.origin).href;
const ready = (async () => {
  const [relate, trap] = await Promise.all([
    import(/* @vite-ignore */ engine('relate.js')),
    import(/* @vite-ignore */ engine('trap.js')),
  ]);
  await relate.default();
  return { db: new relate.RelateDb(), isWasmTrap: trap.isWasmTrap };
})();
// messages: {type:'load', bytes} -> parse with SheetJS + core, run schema + batches, post progress
//           {type:'query', id, name, params} -> db.execute(cypher, JSON.stringify(params)) -> JSON.parse(envelope)
```

The guide's version builds the engine URL from the site root. Use `BASE_URL` as above, or the page breaks when hosted under `/cellar/` on GitHub Pages. Errors come back inside the envelope as an `error` string rather than throwing.

**Layout**

- **Top bar:** drop zone, "Try the demo workbook" button (bundled `lemonade.xlsx`), file name, counts.
- **Grid (left, about 60%):** sheet tabs and the used range as a table. Inputs tinted, labels grey, formulas plain, smell cells outlined in red. Click a cell: precedents light up in one colour, dependents in another; a toggle switches modes.
- **Graph (right):** Cytoscape neighbourhood of the clicked cell, three steps each way, coloured by sheet, ranges drawn as small rectangles; built-in `breadthfirst` layout, no plugin needed.
- **Smells (bottom):** severity, smell, cell, evidence; click a row to jump to the cell.
- **"Show the Cypher" toggle:** every panel reveals the query that produced it, plus "N queries, X ms on Relate WASM". This is how a judge sees Relate doing the work.
- **Stretch:** a read-only query box against the loaded graph.

**Limits to state on the page.** Tested in Chrome, which is what Relate's own browser steps were tested in. The browser build is single-threaded with no statement timeout, so cap browser imports (start at 50,000 formula cells) and point bigger files to the CLI.

**Hosting.** GitHub Pages through a GitHub Action: `vite build` with `base: '/cellar/'`, publish `dist/`. Check in DevTools that `relate_bg.wasm` is served as `application/wasm`; otherwise the glue falls back to a slower load and logs a warning.

## Data

Your own demo workbook carries the video and the committed stores; an Enron sample gives real-world numbers; Reinhart-Rogoff is the headline story, reproduced if the original file cannot be found.

| Dataset | Source | Licence | Committed | Used for |
| --- | --- | --- | --- | --- |
| `lemonade.xlsx` and `lemonade-clean.xlsx` | You author them | CC0 (yours) | Yes, with stores | Video, browser demo, agent demo, clean-twin evaluation |
| `rr-style.xlsx` | You author it from the published description | CC0 (yours) | Yes | The range-stops-short story |
| Golden mini-workbooks | Generated by script | CC0 (yours) | Yes | Parser tests |
| Enron sample, 30 to 50 workbooks | [SheetJS/enron\_xls](https://github.com/SheetJS/enron_xls) | CC0 | No: fetch script and hashes only | Parse coverage, corpus smell rates, evaluation bases |
| Original Reinhart-Rogoff workbook | Herndon, Ash and Pollin replication package (PERI, [Zenodo 4017423](https://zenodo.org/records/4017423)) | Check before committing | Only if clearly allowed | Bonus: run Cellar on the real file |

**The demo workbook (`lemonade.xlsx`).** A believable three-year plan for a small business: `Assumptions` (growth, price, unit cost, tax rate), `Revenue` (monthly by product), `Costs`, `P&L` (annual), `Summary`. Aim for 300 to 800 formula cells. Build it in Excel, LibreOffice Calc or Google Sheets (export as `.xlsx`) so cached values exist; about 45 minutes. Plant these errors and record them in `samples/lemonade.errors.md` as the answer key:

- A `P&L` total whose `SUM` stops three rows short
- A typed number in the middle of a filled-down `Revenue` row
- One formula in a column that points at the wrong row
- The tax rate 0.25 typed into six formulas instead of `Assumptions!B5`
- One formula that multiplies by a blank cell

Save a copy before planting as `lemonade-clean.xlsx`.

**The Reinhart-Rogoff reproduction (`rr-style.xlsx`).** Twenty country rows and debt-to-GDP category columns, with `AVERAGE` ranges that cover rows 30 to 44 while the data runs to row 49. That is the published error pattern: the working spreadsheet left Australia, Austria, Belgium, Canada and Denmark out of the averages ([Herndon, Ash and Pollin, as quoted by AlterNet](https://www.economics.utoronto.ca/munro5/AlternetParramore18Apr2013.pdf)). Label it on the sheet and in the README as a synthetic reproduction of the pattern, not their data. Spend at most 30 minutes looking for the original file.

**The Enron sample.** The repository keeps the files in their original formats (BIFF2, SYLK, HTML saved as `.xls`, and others); the full source archive is about 74 GB, and its `parse.mjs` script fetches selected files. Pick 30 to 50 workbooks that contain formulas. Its README notes the original data contained personal information, so do not commit the files, and do not show cell contents in the README or video beyond formulas and labels you have checked. Commit the fetch script, the list of hashes and the aggregate statistics.

## Evaluation

The headline numbers come from injecting known errors into clean workbooks and checking which new findings land on the injected cell. A second, smaller set of numbers comes from hand-checking real Enron findings, because injected errors only test that each smell works as written.

**Error injection (`npm run eval -- --seed 42`)**

| Operator | What it changes | Should trigger |
| --- | --- | --- |
| `truncate-range` | Shrinks the end of a single-column aggregate range by 1 to 5 rows | `range-stops-short` |
| `formula-to-value` | Replaces one formula in a run with its cached value | `hardcoded-in-formula-run` |
| `off-by-one-ref` | Shifts one reference in one formula of a run by one row | `inconsistent-formula` |
| `bury-constant` | Replaces a reference to an input cell with the input's number in 3 or more formulas | `repeated-constant` |
| `ref-to-blank` | Points one reference a column past its block | `reads-blank-or-text` |
| `add-cycle` | Makes an upstream input read a downstream formula | `circular-reference` |

1. **Bases:** `lemonade-clean.xlsx` plus 10 to 20 Enron workbooks that parse with no untraceable formulas.
2. **Mutants:** for each base and operator, up to 20 eligible sites chosen with a seeded random generator; one error per mutant, so the ground truth is unambiguous. Mutate the SheetJS workbook object in memory, then run the normal pipeline into a `:memory:` store.
3. **Findings:** run every smell on the base and on the mutant. New findings = mutant findings not present in the base (matched on smell and cell).
4. **Detected:** a new finding of the expected smell on the injected cell, or on the formula that holds the injected range.
5. **Metrics:** recall per operator = detected / mutants; precision of new findings = new findings on the injected site / all new findings. Write `eval/results/injection.json`.

**Hand-checked real findings.** Take 40 random findings from the Enron sample, look at each in a spreadsheet app, and label it a real problem, a deliberate pattern, or a Cellar mistake. Report the counts. This is the number a sceptical judge will trust most; budget an hour.

**Corpus statistics (`cellar stats data/enron`).** Per workbook: sheets, cells, formula cells, parse coverage (fully traced formulas / all formulas), untraceable reasons, longest chain, findings per smell, import time. Aggregate: share of workbooks with at least one finding of each smell, median and slowest import. Do not compare these rates with the published 24% Excel-error figure: that measures something else.

**Speed (your own software only).** Import time for the demo and the largest Enron workbook; median and slowest `trace` and `impact` times.

**README table template**

```markdown
| Error type | Mutants | Detected | Recall | Precision of new findings |
| --- | --- | --- | --- | --- |
| Range stops short | | | | |
| Hard-coded value in a formula run | | | | |
| Inconsistent formula | | | | |
| Repeated constant | | | | |
| Reads blank or text | | | | |
| Circular reference | | | | |

Hand-checked: 40 random findings on 30 Enron workbooks: __ real problems, __ deliberate, __ Cellar mistakes.
Parse coverage: __% of formulas fully traced across __ workbooks.
```

## Build plan

Ten milestones from Wednesday noon to a Friday 22:00 IST submission, with one go/no-go gate at Wednesday 19:00. Devpost closes Saturday 07:30 IST, but Friday 22:00 is the hard stop because the QNX build needs Saturday to Monday. All times IST.

&#91;embedded content: Build timeline: ten milestones, one gate, a Friday 22:00 hard stop\]

The gaps after each evening are sleep; Friday night to Saturday morning is buffer only, not build time.

- [ ] **M0 Setup and spike** (Wed 12:00 to 13:00)
  - Install Relate: `curl -sSfL https://relatedb.ai/install.sh | bash`; then `relate skill install --agent claude-code` and save `relate agent-context` output to `docs/relate-agent-context.txt`.
  - Scaffold the repo (TypeScript, Vitest, commander), `CLAUDE.md`, `.gitignore`, `LICENSE`.
  - Node spike: create three cells and two `READS` in `spike.rl`, run an `ANY SHORTEST` query, reopen read-only from a second process.
  - WASM spike: a Vite page that creates a node and reads it back in Chrome.
  - Exit: both spikes print results.
- [ ] **M1 Parser** (Wed 13:00 to 16:30)
  - SheetJS from the CDN; tokenizer with tests; resolver; R1C1; constants; labels; iterative cycles and levels; golden workbooks 1 to 9.
  - Exit: golden tests pass.
- [ ] **M2 Store, trace and impact** (Wed 16:30 to 19:00)
  - Loader, schema, `cellar import`, `trace`, `impact`, `query`. Import two of your own and three Enron workbooks; check 10 formulas each against Trace Precedents in a spreadsheet app.
  - **Gate at 19:00:** five real workbooks import correctly and trace and impact answer in under a second. If not, switch to Detour (process mining) tonight.
- [ ] **M3 Smells v1 and demo workbooks** (Wed 19:30 to 23:30)
  - Author `lemonade.xlsx`, `lemonade-clean.xlsx`, the answer key and `rr-style.xlsx`. Write the six v1 smells and `cellar smells`; golden workbook 10.
  - Exit: `cellar smells stores/lemonade.rl` lists every planted error.
- [ ] **M4 Preflight, MCP and skill** (Thu 09:00 to 13:00)
  - Preflight checks 1 to 8; MCP server with four tools; `.mcp.json`; `SKILL.md`.
  - Exit: the demo flow works end to end inside Claude Code.
- [ ] **M5 Evaluation** (Thu 14:00 to 18:00)
  - Enron fetch script and sample; `cellar stats`; injection harness; hand-check 40 findings; v2 smells if time allows.
  - Exit: `injection.json` and `corpus.json` written and pasted into the README draft.
- [ ] **M6 Browser page** (Thu 19:00 to 24:00)
  - Worker, load, grid, click highlighting, graph, smells panel, "Show the Cypher".
  - Exit: `lemonade.xlsx` loads and highlights in Chrome locally.
- [ ] **M7 Deploy and harden** (Fri 09:00 to 13:00)
  - GitHub Pages; test in a fresh Chrome profile; commit stores; clean-clone test (three commands to a result).
- [ ] **M8 README and video** (Fri 13:00 to 18:00)
  - README in the template, numbers filled in; record and upload the video.
- [ ] **M9 Submit** (Fri 18:00 to 22:00)
  - Devpost form, topics, AI statement, links; submit by 22:00; check the repo is public and the video plays logged out.

## Working with Claude Code

Give Claude Code this guide as a file, a `CLAUDE.md` with the rules that must never drift, and one prompt per milestone. Export this doc as Markdown into `docs/build-guide.md`; the prompts below point at its section names.

**Habits**

- Start each milestone in plan mode, read the plan, then let it run. Ask for tests before code on M1, M3 and M4.
- Commit at every milestone exit; `/clear` between milestones so each starts with a small context.
- Append a few lines per milestone to `docs/ai-use.md` (what Claude wrote, what you changed). The rules require you to describe significant AI use, and this file becomes that statement.

**`CLAUDE.md`**

```markdown
# Cellar
Spreadsheet formula graph on Relate, Neo4j's embedded graph database. Hackathon build; submit Fri 22:00 IST.
The full design is in docs/build-guide.md. Relate CLI reference: docs/relate-agent-context.txt.

## Rules
- TypeScript strict. src/core must not import Node APIs: it also runs in the browser worker.
- Every query lives in queries/ as a .cypher file with the header (name, title, why, severity, params).
- Smells return exactly four columns: smell, cell, severity, evidence.
- Always pass values as parameters; never build Cypher by string concatenation of values.
- npm test must pass before every commit.
- Relate: one writer per store; a .rl cannot be opened while a writer holds it; open with
  Database.open(path, { readOnly: true }) for every read; WASM cannot open .rl and has no BEGIN;
  reachability = ANY SHORTEST with an unbounded + quantifier.
- Never commit API keys or anything under data/ (Enron files).
- Append to docs/ai-use.md after each milestone.

## Commands
npm test | npx cellar import samples/lemonade.xlsx -o stores/lemonade.rl | npx cellar smells stores/lemonade.rl
npm run eval -- --seed 42 | cd web && npx vite
```

**Prompts, one per milestone**

1. **M0:** "Read docs/build-guide.md, sections Architecture and Graph model. Scaffold the repo exactly as the repo layout shows. Then write scripts/spike-node.ts (create three cells and two READS in spike.rl with @relate/relate, run an ANY SHORTEST query, reopen read-only in a child process) and a minimal web/ Vite page that loads Relate WASM in a module worker, creates a node and reads it back. Run both and show me the output."
2. **M1:** "Implement the parser from 'Parsing workbooks'. First scripts/make-golden.ts, which writes golden workbooks 1 to 9 with expected.json; then the tests; then the code until they pass. The cycle finder must be iterative."
3. **M2:** "Implement the graph builder and loader from 'Loading into Relate', and the import, trace, impact and query commands. Import every file in samples/ and data/enron/. Print 10 random formulas per workbook with their resolved precedents so I can check them by hand. Time trace and impact on the largest file; if either takes over a second, implement the breadth-first fallback."
4. **M3:** "Write the six v1 smells from 'Query and smell pack' as queries/smells/\*.cypher, the smells command (table and --json), and golden workbook 10 with expected findings. Run on stores/lemonade.rl and compare with samples/lemonade.errors.md."
5. **M4:** "Implement preflight from 'Preflight edit', with a test per warning code. Then src/mcp/server.ts with the four tools from 'Agent layer', .mcp.json and .claude/skills/cellar/SKILL.md."
6. **M5:** "Implement the six injection operators, the evaluation runner and cellar stats from 'Evaluation'. Seeded random generator; write JSON and Markdown tables to eval/results/. Then sample 40 Enron findings into eval/handcheck.csv for me to label."
7. **M6:** "Build web/ from 'Browser demo'. Reuse src/core and import the .cypher files with Vite's ?raw. Bundle samples/lemonade.xlsx for the demo button."
8. **M7:** "Add a GitHub Action that deploys web/ to GitHub Pages with base /cellar/. Add scripts/smoke.sh: install, import the demo, run smells, fail on any error. Run it in a fresh clone."
9. **M8:** "Draft README.md from the template in 'Submission', filling every number from eval/results/. Under 1,000 words."

## Submission

The README follows the Devpost template exactly, the video shows the graph answering within its first 15 seconds, and nothing needs an API key. Tagline: "Every number traced. Every edit checked."

**README skeleton**

````markdown
# Cellar: spreadsheets as a formula graph, checked before agents edit them
One sentence. Links: live demo, 2-minute video.

## Use case
The problem (no tests; Reinhart-Rogoff; agents now edit spreadsheets) and the four verbs.

## How it uses Relate
- Mode: single file, one `stores/<workbook>.rl` per workbook.
- Why this mode: the graph travels with the workbook; one flag opens it; nothing to run.
- What the graph models: Cell, Range, Sheet, Name, Const; READS, COVERS, DOWN, RIGHT, LABELLED_BY, USES_CONST.
- Relate features used: Node binding, WASM build, quantified paths with ANY SHORTEST, constraints
  and indexes, full-text index, `relate serve --mcp stdio --read-only`, `relate query`.

## Setup and run
```bash
npm install
npx cellar import samples/lemonade.xlsx -o stores/lemonade.rl
npx cellar smells stores/lemonade.rl
```
Explore the committed store directly:
`relate query -d stores/lemonade.rl --read-only "MATCH (c:Cell {kind: 'formula'}) RETURN count(c)"`
Agents: open Claude Code in the repo; `.mcp.json` registers both servers. Browser: the demo link (Chrome).
No API key is needed anywhere.

## Where the data lives
Table of samples/, stores/, eval/results/, and how to fetch the Enron sample.

## Results
Injection table, hand-checked findings, parse coverage, speed.

## Limitations
No recalculation; untraceable reference kinds; Chrome only for the page.

## Tools, data and AI use
Relate, SheetJS, Cytoscape.js, MCP SDK, Vite; Enron corpus (Hermans and Murphy-Hill);
prior work credited (Hermans' smells, ExceLint); Claude Code use summarised from docs/ai-use.md.

## License
````

**Video script (2:00 at most)**

| Time | On screen | Say |
| --- | --- | --- |
| 0:00 to 0:12 | `rr-style.xlsx` in the page, the five left-out rows outlined | A spreadsheet range dropped five countries from a famous economics paper. Spreadsheets have no tests, and now agents edit them. |
| 0:12 to 0:35 | Drop `lemonade.xlsx`; click the Summary total; precedents light up across four sheets; graph panel; flick "Show the Cypher" | Cellar turns every workbook into a graph in Relate. Any number traces back to its inputs. |
| 0:35 to 0:55 | Smells panel: range stops short, plug, inconsistent formula; click one to jump | Named Cypher checks catch the silent errors. |
| 0:55 to 1:30 | Claude Code: the growth prompt; preflight returns review with two plugs and apply-to-run; Claude asks; fixes; re-imports; smells clean | Agents call preflight before they write, so they see what an edit will break. |
| 1:30 to 1:48 | Results table; Enron numbers | Measured, not claimed: injected-error recall, hand-checked real findings. |
| 1:48 to 2:00 | Terminal: `relate query -d stores/lemonade.rl ...`; repo URL | One file per workbook, open in any Relate client. Repo and live demo below. |

Record at 1080p with a voice-over or captions, no music you do not own, and upload to YouTube as public or unlisted so it plays without logging in.

**Devpost page.** Sections: Inspiration, What it does, How we built it (name each Relate feature), Challenges (formula grammar, the one-writer rule, the browser build), What we learned, What's next (`cellar diff` in CI, an extension package). Built-with tags: relate, neo4j, cypher, typescript, webassembly, sheetjs, mcp, claude-code, cytoscape.

**Final checklist**

- [ ] Repo public with topics `relate` and `relate-neo4j-hackathon`; licence file (MIT or Apache-2.0)
- [ ] Stores committed; README says where they are and which mode
- [ ] `scripts/smoke.sh` passes in a fresh clone
- [ ] No keys, no Enron files in git history
- [ ] Video under 2:00, your own footage, plays logged out
- [ ] Demo link works in a fresh Chrome profile
- [ ] Statement of Relate features, third-party tools and AI tools in the Devpost form and the README
- [ ] Relate logo and mascot unmodified; nothing implies Neo4j endorsement
- [ ] Submitted by Fri 22:00 IST; repo stays public until after 17 Dec

## Risks, fallbacks and cut order

The parser is the biggest risk and the 19:00 gate exists for it; every other risk has a cheaper fallback that keeps the submission whole.

| Risk | Early sign | Fallback |
| --- | --- | --- |
| Formula grammar edge cases | Golden tests still failing at 15:30; Enron parse coverage under 80% | Record the construct as untraceable with a reason, never guess; evaluate only on workbooks above 90% coverage |
| Old `.xls` files yield no formulas | Zero formulas from a file that visibly has them | Convert with `soffice --headless --convert-to xlsx`; else drop the file and say so |
| `ANY SHORTEST` slow or refused with an unbound end | `trace` or `impact` over 1 second | Breadth-first search in TypeScript, one hop per query |
| Browser build will not load | M0 WASM spike fails | Drop the page; the video shows the CLI and Claude Code; README says Chrome-only work was cut |
| Store locked | Exit code 5, or `RelateError` on open | Make import its own process; open every read with `readOnly: true`; use `:memory:` in the evaluation |
| Demo workbook lacks cached values | Grid shows blanks | Open and save it once in a spreadsheet app |
| Clean clone fails for judges | `scripts/smoke.sh` fails on another OS | State Node 18 or later; use `npm ci`; test on Linux and on your own OS |
| Another spreadsheet entry appears | Gallery check on Thursday morning and Friday | Lead with agent preflight and measured numbers, which a plain analyser will not have |

**Cut order when behind** (cut from the top; never cut the last group)

1. Stretch items: `search_labels`, `cellar diff`, extension packaging, agent A/B
2. Smells v2
3. The graph panel in the browser (keep grid highlighting)
4. Hand-checked findings from 40 down to 20; corpus from 50 down to 15 workbooks
5. The browser page entirely
6. Never cut: parser correctness, trace and impact, six v1 smells, preflight, MCP, README, video

**Sources:** [Relate docs](https://relatedb.ai/docs/) (Node, browser, MCP, Cypher dialect, patterns, indexes, full-text, CLI query, extensions); [SheetJS formulae docs](https://git.sheetjs.com/sheetjs/docs.sheetjs.com/commit/403a102cb85e0ebd264dc984c510c63df47c6063.diff); [SheetJS/enron\_xls](https://github.com/SheetJS/enron_xls); [Hermans and Murphy-Hill, Enron spreadsheets](https://figshare.com/articles/Enron_s_Spreadsheets_and_Related_Emails_A_Dataset_and_Analysis/1222882); [ExceLint](https://arxiv.org/pdf/1901.11100); [relate-ideas vault](https://github.com/jexp/relate-ideas); [Hackathon rules](https://relate.devpost.com/rules).
