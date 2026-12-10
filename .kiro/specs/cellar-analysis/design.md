# Design Document: Cellar Analysis

## Overview

Cellar Analysis adds the checking layer on top of the finished Cellar Core: six v1 smells and `cellar smells`, edit preflight and `cellar preflight`, a stdio MCP server with four tools, `.mcp.json`, and a Claude Code skill. It covers milestones M3 and M4 of the build guide.

The design reuses Core as it is. A `.rl` Store is opened read-only by every command in this spec. Core gets three narrow changes: the breadth-first traversal moves from `src/cli` to `src/core`, the importer adds the `arith` Cell property, and the committed stores are re-imported.

Key decisions, with the reason for each:

| Decision | Reason |
|---|---|
| All smell logic is Cypher in `queries/smells/*.cypher`; the runner only discovers, runs, validates and sorts | A later spec adds a smell by adding a file (Req 3.5). The browser page can reuse the same files. |
| Preflight and the MCP tools use the TypeScript breadth-first search, not `impact.cypher` | `ANY SHORTEST` took 24 s on a long chain (`docs/spike-notes.md`). |
| Preflight logic lives in `src/core/preflight/` and takes only a `Runner`, query text and the existing tokenizer and resolver | The CLI and the MCP server share it, and it passes the no-Node-imports check (Req 14.9, 22.2). |
| Core code never reads files. Query text is passed in by a Node-side loader in `src/cli/query-files.ts` | `src/core` imports no Node built-ins. |
| `inconsistent-formula` has a Run_Qualification_Gate defined as "anchored run" (see Smell queries) | The requirements name the gate but do not define it. This definition removes alternating patterns and three-cell runs, which the build guide's sketch flags wrongly. |
| `.mcp.json` starts Cellar with `node dist/cli/index.js mcp ./stores/lemonade.rl` | A package cannot be started by `npx cellar` from its own root without being linked, and `dist/` is built by `npm run build`. This is the same program as `cellar mcp`. `npx cellar` must not be used: it resolves to an unrelated npm package named `cellar` (Req 21.8). |
| A Warning may carry extra optional keys (`cells`, `stops_counted`, `starts_counted`) | Req 15.1 caps "each list of cells in warnings", so warnings do carry lists. The listed keys are a superset of the required ones. |
| `apply-to-run` lists every Cell of the Run, including the edited Cell | Req 17.2 says "every Cell of the Run". The build guide's example leaves the edited cell out. This follows the requirement. |

Points the owner should confirm are listed at the end of the Error Handling section.

## Architecture

```mermaid
flowchart LR
    subgraph Node["Node side (src/cli, src/mcp)"]
        CLI["cellar CLI<br/>smells · preflight · mcp"]
        MCP["Cellar_MCP_Server<br/>explain_cell · blast_radius<br/>find_smells · preflight_edit"]
        QF["query-files.ts<br/>reads queries/*.cypher"]
        NR["NodeRunner<br/>readOnly: true"]
    end
    subgraph Core["src/core (no Node built-ins)"]
        SM["smells.ts<br/>run · validate · sort · filter"]
        PF["preflight/*<br/>stages 1 to 10"]
        TR["traversal.ts<br/>traceBfs · impactBfs (moved)"]
        EX["explain.ts<br/>explain · blast radius"]
        FM["formula/*<br/>tokenizer · resolver · r1c1 · arith"]
    end
    Q[("queries/smells/*.cypher<br/>queries/preflight/*.cypher")]
    S[(".rl Store")]
    CLI --> QF
    MCP --> QF
    QF --> Q
    CLI --> SM
    CLI --> PF
    MCP --> SM
    MCP --> PF
    MCP --> EX
    EX --> TR
    PF --> TR
    PF --> FM
    SM --> NR
    PF --> NR
    TR --> NR
    NR --> S
```

The Store is never written by anything in this spec. Import is the only writer and it runs in its own process.

### Module layout

New and changed files. Files marked "moved" keep their behaviour.

```text
src/core/
  traversal.ts              moved from src/cli/bfs-fallback.ts (traceBfs, impactBfs; unchanged code)
  queryfile.ts              parseQueryFile(text): { header, statement } for the // name/title/why/severity/params header
  smells.ts                 SmellQuery, Finding, runSmells, sortFindings, filterFindings, SmellQueryError
  caps.ts                   takeCapped(items, cap): { items, truncated }
  explain.ts                explainCell, blastRadius (shared by the MCP tools)
  formula/arith.ts          hasInfixArithmetic(tokens)
  graph.ts                  changed: FormulaAnalysis.arith, CellNodeRow.arith (only importer change)
  types.ts                  changed: CellNodeRow gains arith: boolean | null
  preflight/
    types.ts                Edit, PreflightReport, Warning, Suggestion, PreflightQueries
    address.ts              parseCellId, parseUsedRange, candidate id enumeration
    store.ts                reads sheets, names and cell state through the Runner
    validate.ts             stages 1 and 2 (unknown-cell, invalid-formula, unresolved-reference, broken-reference)
    blast.ts                stages 3 and 4 (changes, formula-to-value)
    plugs.ts                stage 5
    runs.ts                 stage 6 (breaks-run, fixes-run, Run walk)
    cycles.ts               stage 7 (creates-cycle, overlay search)
    ranges.ts               stage 8 (range-changes)
    reads.ts                stage 9 (reads-blank-or-text)
    report.ts               stage 10 (sort, caps, truncated, verdict)
    index.ts                preflightEdits(runner, queries, edits)
src/cli/
  query-files.ts            loadSmellQueries(), loadPreflightQueries() (fs, path from import.meta.url)
  smells.ts                 runSmellsCommand, formatFindings
  preflight.ts              runPreflightCommand, edit-argument parsing
  mcp.ts                    `cellar mcp <store>` launcher
  index.ts                  changed: three new commands
  trace.ts, impact.ts       changed: import from ../core/traversal.js
src/mcp/
  server.ts                 startMcpServer(store), tool registration, error wrapping
queries/smells/             six files, one per smell
queries/preflight/          sheets, names, cells, neighbours, plugs, readers, covered
scripts/make-golden.ts      changed: writes samples/golden/smells.xlsx
samples/golden/smells.xlsx, samples/golden/smells.expected.json
samples/lemonade.errors.md  Answer_Key (agent writes the text; the user builds the workbooks)
test/golden/smells.test.ts
test/preflight/preflight.test.ts, test/preflight/fixtures.ts
.mcp.json
.claude/skills/cellar/SKILL.md
package.json                changed: @modelcontextprotocol/sdk, zod
docs/ai-use.md              entries at the end of M3 and M4
```

`src/core/traversal.ts` depends only on `Runner`. It is moved with `smart_relocate` so `trace.ts`, `impact.ts` and the existing tests keep their imports. The file name changes from `bfs-fallback.ts`; the exported names `traceBfs` and `impactBfs` do not.

`package.json` gets `@modelcontextprotocol/sdk` (1.x, Node 18 or later, peer `zod ^3.25 || ^4`) and `zod`. Neither needs an API key.

### The query-file contract

Every file in `queries/smells/` and `queries/preflight/` starts with the header the product rules require:

```cypher
// name: range-stops-short
// title: Aggregate range stops before the end of its data
// why: Reinhart-Rogoff averaged rows 30-44 of a block that ran to row 49
// severity: high
// params: none
```

`parseQueryFile` returns the header fields and the statement text (comment lines dropped, one trailing `;` removed). A smell file holds one statement. Branches for DOWN, RIGHT and starts-late are joined with `UNION ALL` inside that one statement, because Req 3.8 asks for one `smell` name per file. `UNION ALL` is supported by Relate 1.6.0 (probed). A header `name` that differs from the file base name is a load error.

The guide's Cypher is a sketch. The sketches below differ from it where the guide's version is wrong (see each smell). Each is proved on `smells.xlsx` before it is trusted (Req 10.6).

## Components and Interfaces

### Arith flag (Requirement 2)

`formula/arith.ts`:

```ts
/** True when the token list has at least one infix + - * / ^ outside string literals. */
export function hasInfixArithmetic(tokens: Token[]): boolean;
```

An operator token with text `+`, `-`, `*`, `/` or `^` is infix when the previous non-whitespace token is an `operand-*`, a `)` or `}` paren, or the postfix operator `%`. A `-` or `+` at the start, or after another operator, `(`, `{`, a separator or a function name, is unary and does not count. String literals are `operand-text` tokens, so operators inside them are never seen. `analyse()` in `graph.ts` calls it with the tokens it already has and stores the result on `FormulaAnalysis`. `buildGraphBatch` writes `arith` on formula rows and `null` on every other row, which `sanitizeProps` strips, so non-formula Cells carry no `arith` property. `propMap` already takes the union of row keys, so the loader needs no change.

Re-import and commit process (Req 2.6, 2.7): `stores/` holds `budget.rl` and `edge-cases.rl`. Both are rebuilt from `samples/budget.xlsx` and `samples/edge-cases.xlsx`. The agent verifies each store with two `cellar query` commands, `MATCH (c:Cell {kind: 'formula'}) WHERE c.arith IS NULL RETURN count(c) AS missing` (expect 0) and `MATCH (c:Cell) WHERE c.kind <> 'formula' AND c.arith IS NOT NULL RETURN count(c) AS stray` (expect 0). The agent commits the two stores in one commit, after both pass. Enron stores under `data/stores/` are not committed and are not regenerated.

### Smell runner (`src/core/smells.ts`)

```ts
export type Severity = 'high' | 'medium' | 'low' | 'info';           // Severity_Order
export type EvidenceValue = string | number | boolean | Array<string | number | boolean>;
export interface SmellQuery { name: string; title: string; why: string; severity: Severity; params: string; text: string }
export interface Finding { smell: string; cell: string; severity: Severity; evidence: Record<string, EvidenceValue> }

export function runSmells(runner: Runner, queries: SmellQuery[], only?: string[]): Promise<Finding[]>;
export function sortFindings(f: Finding[]): Finding[];
export function filterFindings(f: Finding[], opts: { minSeverity?: Severity }): Finding[];
export function unknownSmells(queries: SmellQuery[], names: string[]): string[];
```

`runSmells` runs each selected query with no parameters. For each row it checks that `Object.keys(row)` equals `['smell', 'cell', 'severity', 'evidence']`, that `smell` equals the query's header `name`, that `severity` is in Severity_Order, and that every `evidence` value is a string, number, boolean or list of those. Any violation throws `SmellQueryError` naming the file. This is a developer-defect error, not a user error (Req 3.3, 3.6, 3.7). The result is returned through `sortFindings`.

`sortFindings` orders by Severity_Order rank, then `cell` by code-unit comparison (`a < b`, the same comparison `traversal.ts` uses), then `smell`. `filterFindings` keeps findings whose rank is less than or equal to the rank of `minSeverity`.

`src/cli/query-files.ts` finds `queries/` as `trace.ts` does, with `new URL('../../queries/…', import.meta.url)`, which resolves from both `src/` and `dist/`. `loadSmellQueries()` reads every `*.cypher` file in `queries/smells/`, sorted by file name.

### `cellar smells <store>` (Requirement 11)

```text
cellar smells <store> [--only <names...>] [--json]
```

Steps: check that the path exists (error naming the path, exit 1, no file created); open `new NodeRunner(store, { readOnly: true })`; load queries; if `--only` is given, split on commas and spaces and call `unknownSmells`. An unknown name prints `Unknown smell "x". Known smells: a, b, c` to standard error and exits 1. Then `runSmells`. The command never writes.

Output:

| Mode | Findings | Nothing found |
|---|---|---|
| table (default) | Tab-separated lines with header `severity\tsmell\tcell\tevidence`; `evidence` is compact JSON | `No findings.` |
| `--json` | `JSON.stringify(findings, null, 2)`, objects with keys `smell`, `cell`, `severity`, `evidence`, nothing else on standard output | `[]` |

Exit code is 0 in both cases. Errors go to standard error and exit 1, as the other commands do.

### Smell queries (Requirements 3 to 9)

All six take no parameters (`params: none`) and match by label. None builds Cypher from values. Where a query fixes a literal such as `'formula'`, it is a constant of the smell definition, not a user value.

#### Run_Qualification_Gate

The gate is a condition on a Cell `c` and one orientation, evaluated in addition to the neighbour conditions of Req 4.1 and 4.2.

`qualifies_vertical(c)` holds when `c` has a formula neighbour above (`up`) and below (`dn`) at DOWN `gap` 0 with `up.r1c1 = dn.r1c1`, and the pair is anchored: `up` has its own formula neighbour above with the same R1C1_Form, or `dn` has its own formula neighbour below with the same R1C1_Form. `qualifies_horizontal(c)` is the same with RIGHT.

What the gate excludes:

| Pattern (X, Y are different formulas) | Without the gate | With the gate |
|---|---|---|
| `X X Y X X` | Y flagged | Y flagged |
| `X Y X` (three cells) | Y flagged | no finding |
| `X Y X Y X` (alternating) | every Y flagged | no finding |
| `X X Y` (Y last) | no finding | no finding |

The golden workbook contains the alternating column and the five-by-five block with a changed centre to prove these rows.

#### inconsistent-formula

File: `queries/smells/inconsistent-formula.cypher`. Params: none. Columns: `smell`, `cell`, `severity`, `evidence`. Severity `high`. Evidence keys: `formula` (the Cell's formula text), `neighbour` (id of the neighbour above, or to the left), `neighbour_formula`.

```cypher
// vertical
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1 AND c.r1c1 <> up.r1c1
  AND ( EXISTS { (uu:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(up) WHERE uu.r1c1 = up.r1c1 }
     OR EXISTS { (dn)-[:DOWN {gap: 0}]->(dd:Cell {kind: 'formula'}) WHERE dd.r1c1 = dn.r1c1 } )
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {formula: c.formula, neighbour: up.id, neighbour_formula: up.formula} AS evidence
UNION ALL
// horizontal, only for cells that did not already qualify vertically (Req 4.5)
MATCH (lf:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(c:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(rt:Cell {kind: 'formula'})
WHERE lf.r1c1 = rt.r1c1 AND c.r1c1 <> lf.r1c1
  AND ( EXISTS { (ll:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(lf) WHERE ll.r1c1 = lf.r1c1 }
     OR EXISTS { (rt)-[:RIGHT {gap: 0}]->(rr:Cell {kind: 'formula'}) WHERE rr.r1c1 = rt.r1c1 } )
  AND NOT EXISTS {
    (u2:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c)-[:DOWN {gap: 0}]->(d2:Cell {kind: 'formula'})
    WHERE u2.r1c1 = d2.r1c1 AND c.r1c1 <> u2.r1c1
      AND ( EXISTS { (uu2:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(u2) WHERE uu2.r1c1 = u2.r1c1 }
         OR EXISTS { (d2)-[:DOWN {gap: 0}]->(dd2:Cell {kind: 'formula'}) WHERE dd2.r1c1 = d2.r1c1 } ) }
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {formula: c.formula, neighbour: lf.id, neighbour_formula: lf.formula} AS evidence
```

Nested `EXISTS` subqueries with `WHERE` parse in Relate 1.6.0 (probed). If the golden test shows the nested `NOT EXISTS` misbehaves, the fallback is to drop it and have `runSmells` keep the first row for each `(smell, cell)` pair in row order, which `UNION ALL` preserves (vertical first). The query file would then say so in its header. The golden test decides.

#### hardcoded-in-formula-run

File: `queries/smells/hardcoded-in-formula-run.cypher`. Severity `high`. Evidence keys: `value`, `neighbour_formula`. Both orientations; the horizontal branch carries the same `NOT EXISTS` guard on the vertical pattern.

```cypher
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1
RETURN 'hardcoded-in-formula-run' AS smell, p.id AS cell, 'high' AS severity,
       {value: p.value, neighbour_formula: up.formula} AS evidence
UNION ALL
MATCH (lf:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:RIGHT {gap: 0}]->(rt:Cell {kind: 'formula'})
WHERE lf.r1c1 = rt.r1c1
  AND NOT EXISTS { (u2:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(p)-[:DOWN {gap: 0}]->(d2:Cell {kind: 'formula'}) WHERE u2.r1c1 = d2.r1c1 }
RETURN 'hardcoded-in-formula-run' AS smell, p.id AS cell, 'high' AS severity,
       {value: p.value, neighbour_formula: lf.formula} AS evidence
```

A neighbour that is an `input` or `label` Cell fails the `kind: 'formula'` pattern, which gives Req 5.5. Different R1C1_Form on the two sides fails `up.r1c1 = dn.r1c1`, which gives Req 5.4. A typed number between two formulas of different shape is a real pattern (`Costs!C` in the lemonade plan sits between `B` and `D`) and the golden workbook contains it.

#### range-stops-short

File: `queries/smells/range-stops-short.cypher`. Severity `high`. Evidence keys: `range` (the Range id), `first_left_out` (the cell directly below the range, or directly above for the starts-late branch), `direction` (`below` or `above`). `direction` is an addition to the two keys Req 6.3 names.

```cypher
// stops short: the cell directly below the last covered cell
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(last:Cell)-[:DOWN {gap: 0}]->(nxt:Cell)
WHERE last.row = r.r1 AND nxt.vtype = 'n' AND nxt.kind = last.kind AND nxt.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(nxt) }
  AND NOT EXISTS { (:Cell)-[:READS]->(s:Range)-[:COVERS]->(nxt) WHERE s.c0 = r.c0 AND s.c1 = r.c1 AND s.r0 = nxt.row }
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {range: r.id, first_left_out: nxt.id, direction: 'below'} AS evidence
UNION ALL
// starts late: the cell directly above the first covered cell
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(first:Cell)<-[:DOWN {gap: 0}]-(prv:Cell)
WHERE first.row = r.r0 AND prv.vtype = 'n' AND prv.kind = first.kind AND prv.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(prv) }
  AND NOT EXISTS { (:Cell)-[:READS]->(s:Range)-[:COVERS]->(prv) WHERE s.c0 = r.c0 AND s.c1 = r.c1 AND s.r1 = prv.row }
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {range: r.id, first_left_out: prv.id, direction: 'above'} AS evidence
```

Differences from the guide's sketch:

- The guide wrote `(last:Cell {row: r.r1})` inside the pattern. This design uses `WHERE last.row = r.r1`, which does not depend on a pattern map referring to another variable.
- The Sibling_Block exemption is new. A Sibling_Block is another formula's range, in the same columns, that starts at `nxt` (below case) or ends at `prv` (above case). `P&L!B2:D2` over twelve-month blocks and the golden's two adjacent sums would otherwise flag each other. The test is `s.r0 = nxt.row` (or `s.r1 = prv.row`) with the same `c0` and `c1` as the range under test. `COVERS` already pins `s` to `nxt`'s sheet.
- Both branches exclude the formula's own cell (`nxt.id <> f.id`), so a subtotal that sits directly under its range is not a finding.
- A label, a blank position (DOWN `gap` > 0, so no `gap: 0` edge) or a Cell of a different `kind` (for example a formula under inputs) fails the `WHERE` and gives Req 6.5.
- The range under test must end on a populated Cell. A range whose last row is blank has no covered Cell at `r.r1` and is not checked. This is a known limit and goes in the query's `why` text.

`kind` equality uses `nxt.kind = last.kind`, so a run of formulas followed by a formula can still be flagged. That is intended: `SUM` over a column of formulas that stops one row short is the same error.

#### repeated-constant

File: `queries/smells/repeated-constant.cypher`. Severity `medium`. Evidence keys: `value`, `used_in`, `cells` (at most 10 ids in text order).

```cypher
MATCH (k:Const)<-[:USES_CONST]-(c:Cell {kind: 'formula'})
WITH k, c ORDER BY c.id
WITH k, collect(c.id) AS cells
WHERE size(cells) >= 3
RETURN 'repeated-constant' AS smell, cells[0] AS cell, 'medium' AS severity,
       {value: k.value, used_in: size(cells), cells: cells[0..10]} AS evidence
```

`USES_CONST` is one edge per Cell and constant, so `size(cells)` counts formula Cells, not occurrences. Ordering before `collect` keeps the list in text order; Relate preserves the order (probed).

#### reads-blank-or-text

File: `queries/smells/reads-blank-or-text.cypher`. Severity `medium`. Evidence keys: `target`, `target_kind`.

```cypher
MATCH (f:Cell {kind: 'formula'})-[:READS {via: 'direct'}]->(x:Cell)
WHERE x.kind = 'empty' OR (x.kind = 'label' AND f.arith = true)
RETURN 'reads-blank-or-text' AS smell, f.id AS cell, 'medium' AS severity,
       {target: x.id, target_kind: x.kind} AS evidence
```

A blank Cell inside a range is not a Cell that the formula reads directly: the formula has `READS` to the Range, so the pattern does not match (Req 8.5). `f.arith = true` is false for plain references (`=A2`), for unary minus (`=-A2`) and for stores imported before the Arith_Flag existed (the property is missing), which is why the stores are re-imported. A formula that reads two bad targets produces two findings, one per target.

#### circular-reference

File: `queries/smells/circular-reference.cypher`. Severity `high`. Evidence key: `cells` (all ids sharing the `scc` value, in text order).

```cypher
MATCH (c:Cell) WHERE c.scc IS NOT NULL
WITH c ORDER BY c.id
WITH c.scc AS cycle, collect(c.id) AS cells
RETURN 'circular-reference' AS smell, cells[0] AS cell, 'high' AS severity, {cells: cells} AS evidence
```

`scc` is set at import for any component with more than one Cell and for a Cell that reads itself, so a self-read is also a finding.

### Smells golden workbook (Requirements 10, 3)

`scripts/make-golden.ts` gains a tenth builder that writes `samples/golden/smells.xlsx` through the existing `build()` helper. Every formula gets a cached value `v`. Six sheets keep each smell isolated, so one sheet's near-miss cannot trigger another smell. The expected file is written by hand before any query (Req 10.8).

Cell contents (columns not listed are empty; "n" is a typed number):

| Sheet | Cells | Role |
|---|---|---|
| `Incons` | `A1:A7` n 1..7; `B1:B7` `=A1`, `=A2`, `=A3`, `=A5`, `=A5`, `=A6`, `=A7` | Planted, vertical: `B4` |
| | `D1:J1` n 1..7; `D2:J2` `=D1` … with `G2` `=H1` | Planted, horizontal: `G2` |
| | `M1:M5` `=$A$1`, `=$A$2`, `=$A$1`, `=$A$2`, `=$A$1` | Near-miss: alternating, no finding |
| | `B10:F14` all `=$A$1`, except `D12` `=$A$2` | Planted in both orientations: one finding `D12` |
| `Plugs` | `A1:A7` n 1..7; `B1:B7` `=A1` … `=A7` except `B4` n 99 | Planted, vertical: `B4` |
| | `D1:J1` n 1..7; `D2:J2` `=D1` … except `G2` n 77 | Planted, horizontal: `G2` |
| | `A20` `=$A$1`, `B20` n 5, `C20` `=$A$2` | Near-miss: number between different shapes, horizontal |
| | `M1` `=$A$1`, `M2` n 5, `M3` `=$A$2` | Near-miss: number between different shapes, vertical |
| | `Q1` label `Total`, `Q2` n 3, `Q3` `=$A$1` | Near-miss: label neighbour |
| `Short` | `A1:A10` n; `C1` `=SUM(A1:A7)` | Planted, stops short: `C1`, left out `Short!A8` |
| | `E1:E10` n; `G1` `=SUM(E4:E10)` | Planted, starts late: `G1`, left out `Short!E3` |
| | `I1:I10` n; `K1` `=SUM(I1:I5)`, `K2` `=SUM(I6:I10)` | Near-miss: Sibling_Block, both directions |
| | `M1:M5` n, `M6` label `Total`; `O1` `=SUM(M1:M5)` | Near-miss: label below |
| | `Q1:Q4` n, `Q5` `=Q1`; `S1` `=SUM(Q1:Q4)` | Near-miss: different `kind` below |
| | `U1:U4` n, `U6` n; `W1` `=SUM(U1:U4)` | Near-miss: blank position below |
| `Const` | `A1:A3` n 10, 20, 30; `B1:B3` `=A1*0.35`, `=A2*0.35`, `=A3*0.35` | Planted: `B1`, 3 uses |
| | `D1` `=A1*0.5`, `D2` `=A2*0.5` | Near-miss: two uses |
| `Blank` | `A1` n 5, `A2` label `Rate`; `C1` `=A1*B1` | Planted: `C1` reads blank `B1` |
| | `C2` `=A1*A2` | Planted: arithmetic on a label |
| | `C3` `=A2`, `C4` `=-A2`, `C5` `=A1*A1` | Near-misses: plain reference, unary minus, numbers only |
| | `E1` n 1, `E3` n 3 (`E2` blank), `F1` `=SUM(E1:E3)` | Near-miss: blank inside a range |
| `Cycle` | `A1` n 5; `B1` `=C1+A1`, `C1` `=B1+A1` | Planted: two-cell cycle |
| | `A5` `=A5+A1` | Planted: self-read |
| | `A3` n 1, `B3` `=A3`, `C3` `=B3` | Near-miss: acyclic chain |

Columns in `Short` are separated by one empty column, so no RIGHT edge has `gap` 0 across them. The run-boundary near-misses (first or last of a Run, two neighbours that differ) come from the other cells of the same runs.

`smells.expected.json` shape, written by hand:

```json
{
  "workbook": "smells.xlsx",
  "findings": [
    { "smell": "inconsistent-formula", "cell": "Incons!B4", "severity": "high",
      "evidenceKeys": ["formula", "neighbour", "neighbour_formula"],
      "evidence": { "formula": "A5", "neighbour": "Incons!B3", "neighbour_formula": "A3" } },
    { "smell": "range-stops-short", "cell": "Short!C1", "severity": "high",
      "evidenceKeys": ["direction", "first_left_out", "range"],
      "evidence": { "range": "Short!A1:A7", "first_left_out": "Short!A8", "direction": "below" } }
  ],
  "nearMisses": [
    { "smell": "range-stops-short", "cell": "Short!K1", "why": "Sibling_Block starts at I6" }
  ]
}
```

`evidenceKeys` is the full sorted key list. `evidence` lists the values to compare exactly; it may leave out values that are not worth pinning. `nearMisses` is documentation that the test also checks: no finding may appear for the listed `(smell, cell)` pairs. The twelve expected findings are: `Incons!B4`, `Incons!G2`, `Incons!D12`, `Plugs!B4`, `Plugs!G2`, `Short!C1`, `Short!G1`, `Const!B1`, `Blank!C1`, `Blank!C2`, `Cycle!B1`, `Cycle!A5`.

`test/golden/smells.test.ts` builds the workbook into `Database.open(':memory:')` through `parseWorkbook`, `deriveAll`, `buildGraphBatch` and `loadBatch`, as `store.test.ts` does. It then:

1. runs each query's raw text through the `Runner` and requires `Object.keys(row)` to equal `['smell', 'cell', 'severity', 'evidence']` for every row of every query (Req 10.7);
2. runs `runSmells` over `loadSmellQueries()` and requires the sorted `(smell, cell, severity)` triples to equal the expected triples, with no missing and no extra Findings, and the `evidence` keys and listed values to match (Req 10.6).

### Shared traversal and explain helpers

`traversal.ts` keeps its two exports. `explain.ts` adds the two results the MCP tools need so that the server file only wires them:

```ts
export interface ExplainResult {
  cell: string; formula: string | null; value: QueryScalar;
  derivation: string; precedents: PrecedentRow[]; truncated: boolean;
}
export function explainCell(runner: Runner, cell: string, maxSteps: number): Promise<ExplainResult>;   // cap 100
export interface BlastResult { cells: string[]; dependents: number; outputs: string[]; top: DependentRow[]; truncated: boolean }
export function blastRadius(runner: Runner, cells: string[]): Promise<BlastResult>;                   // cap 50
```

Both throw `CellNotFoundError(id)` when a cell id is absent (checked with `MATCH (c:Cell {id: $id}) RETURN c.id AS id`, the same check `trace` does). `explainCell` calls `traceBfs`, keeps rows with `steps <= maxSteps`, and trims to 100 using `takeCapped`. The derivation is one line: `<cell> = <formula> (cached <value>); reads <up to 5 direct precedents as "id [row label; column label]">, and N more`. A cell with no formula says `<cell> is a typed value <value>`. `blastRadius` calls `impactBfs` over all cells, reports the number of dependents, the ids with `is_output`, and the first 50 rows (already sorted by steps, then id).

`takeCapped(items, cap)` returns `{ items: items.slice(0, cap), truncated: items.length > cap }`. A list of exactly `cap` entries is not truncated. Callers that page their source stop at `cap + 1` rows, which is the fetch-one-more rule of Req 15.10 and 20.15.

### Preflight (Requirements 14 to 17)

#### Inputs

```ts
export type Edit =
  | { cell: string; formula: string }                      // with or without a leading '='
  | { cell: string; value: string | number | boolean };
export function preflightEdits(runner: Runner, queries: PreflightQueries, edits: Edit[]): Promise<PreflightReport>;
```

`PreflightQueries` holds the statement text of the seven files in `queries/preflight/`, loaded by `loadPreflightQueries()`. `preflightEdits` assumes the shape is valid. Shape checks live in two thin adapters, so the core function has no error path for them:

| Entry point | Shape checks (error, exit 1 or tool error) |
|---|---|
| CLI `--cell` with exactly one of `--formula` or `--value` | `--cell` alone, both, or neither is an error. `--value` must parse with `Number()` and not be `NaN`. |
| CLI `--edits <path>` | JSON `{"edits": [...]}`; each edit has `cell` and exactly one of `formula` and `value`. Combining `--edits` with `--cell`, `--formula` or `--value` is an error. |
| MCP `preflight_edit` | The zod schema (below), plus the same exactly-one check. |
| Both | An empty `edits` list is an error. Two edits for the same `cell` are an error (the second would overwrite the first, so the result would depend on order). |

A missing Store path prints an error naming the path and creates no file. The Store opens read-only. Exit code is 0 for every Verdict.

The CLI prints the report with `JSON.stringify(report, null, 2)`.

#### Store reads

Seven queries, all read-only, all parameterised, all matching by label and id where an id is known. `sheets` and `names` are label scans because no id exists to match.

| File | Params | Returns |
|---|---|---|
| `sheets.cypher` | none | `name`, `used_range` (A1 text or null), ordered by `name` |
| `names.cypher` | none | `name`, `scope`, `refers_to`, ordered by `id` |
| `cells.cypher` | `$ids` | per id that exists: `cell`, `sheet`, `row`, `col`, `kind`, `vtype`, `value`, `formula`, `r1c1`, `arith`, `scc` |
| `neighbours.cypher` | `$frontier`, `$dirs` (list of `up`, `down`, `left`, `right`) | `dir`, `from`, `cell`, `kind`, `r1c1`, `formula` for each gap-0 neighbour |
| `plugs.cypher` | `$ids` | `plug`, `value`, `beside`, `neighbour_formula` |
| `readers.cypher` | `$frontier` | `from`, `reader`: cells that read `from` directly, or through a Range that covers it |
| `covered.cypher` | `$ids` | `cell` for each id that exists and has `kind <> 'empty'` |

```cypher
// neighbours.cypher (one branch shown; down, left and right are the same shape)
UNWIND $frontier AS id
MATCH (a:Cell {id: id})-[:DOWN {gap: 0}]->(b:Cell)
WHERE 'down' IN $dirs
RETURN 'down' AS dir, a.id AS from, b.id AS cell, b.kind AS kind, b.r1c1 AS r1c1, b.formula AS formula
UNION ALL
UNWIND $frontier AS id
MATCH (b:Cell)-[:DOWN {gap: 0}]->(a:Cell {id: id})
WHERE 'up' IN $dirs
RETURN 'up' AS dir, a.id AS from, b.id AS cell, b.kind AS kind, b.r1c1 AS r1c1, b.formula AS formula
// … left (RIGHT reversed) and right (RIGHT forward)

// plugs.cypher: plugs directly beside an impacted formula, with a same-shape formula on the other side
UNWIND $ids AS id
MATCH (d:Cell {id: id})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(q:Cell {kind: 'formula'})
WHERE q.r1c1 = d.r1c1
RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside, q.formula AS neighbour_formula
UNION ALL
// … q above, d below; then the RIGHT pair in both orders (four branches in all)
```

The `query` text sent to the Store never contains an id or a value; ids go in `$ids` and `$frontier`. Lists longer than 2,000 ids are sent in chunks of 2,000, as the loader does.

`impactBfs`, from the moved Traversal_Module, is the only way dependents are found for `changes` and for the plug impact set (Req 14.11). `readers.cypher` is used only by the cycle check, for the reason given under stage 7. It does not replace `impactBfs`.

#### Pipeline

```mermaid
flowchart TD
    A[Edits from CLI or MCP] --> B[Stage 0: load context<br/>sheets, names, edited-cell state]
    B --> C[Stage 1 and 2: validate each edit<br/>unknown-cell, invalid-formula,<br/>unresolved-reference, broken-reference]
    C -->|valid edits V| D[Stage 3: changes<br/>impactBfs over V]
    C -->|invalid edits| Z
    D --> E[Stage 4: formula-to-value]
    E --> F[Stage 5: plug-will-not-update]
    F --> G[Stage 6: breaks-run, fixes-run]
    G --> H[Stage 7: creates-cycle]
    H --> I[Stage 8: range-changes]
    I --> J[Stage 9: reads-blank-or-text]
    J --> Z[Stage 10: sort, cap, truncated, verdict]
    Z --> R[PreflightReport]
```

The stage numbers differ from the guide's check numbers by one for the context load: guide check 1 is stages 1 and 2, check 2 is stage 3, check 3 is stage 4, checks 4 to 8 are stages 5 to 9.

**Stage 0, context.** Read `sheets` (parse `used_range` into `Bounds` with `parseUsedRange`; `null` for an empty sheet), `names` (map to `DefinedName`) and `cells` for every edited id. Build one `createResolver({ sheets, names })`. This is the Resolver the importer uses, fed from the Store (Req 14.10). Every list the stages build is sorted before it is reported, so the order of the edits does not change the report.

**Stage 1, unknown-cell (Req 16.1, 16.2).** An edit is `unknown-cell` when its id does not match `Sheet!A1` form, its sheet is not in `sheets` (case-insensitive, as the resolver is), or the address is outside that sheet's used range and no Cell node exists for it. A blank address inside the used range is accepted.

**Stage 2, formula validation (Req 16.3 to 16.5, 16.7).** Only formula edits. Strip one leading `=`. Tokenize (the tokenizer never throws). Then:

| Condition | Warning |
|---|---|
| Parentheses unbalanced (a running depth goes below 0 or ends above 0), or the formula is empty after stripping | `invalid-formula` |
| An `operand-error` token that starts with `#REF!`, or an `operand-ref` token containing `#REF!` | `broken-reference` |
| An `operand-ref` token with a sheet prefix whose sheet is not in `sheets` | `unresolved-reference`, message names the sheet |
| An `operand-ref` token with no sheet prefix that is not an address, matches the name grammar and is not a defined name (workbook scope or the edit's sheet scope) | `unresolved-reference`, message names the name |
| Any other `operand-ref` for which `resolveOperand` returns no ref and a `broken-ref` reason | `invalid-formula`, message names the token |

The resolver reports an undefined name, a missing sheet and a literal `#REF!` all as `broken-ref`, so these rules look at the tokens to tell them apart. Every matching condition for an edit adds a Warning, so the user can fix them in one pass. 3D, external, table, spill and dynamic constructs are not validity errors. For a valid edit they add one `untraceable-formula` Warning (severity `medium`, Req 16.11) naming the construct and stating that its targets are not in the checks, so an `ok` verdict on such an edit is never silent.

A valid edit is one with no Warning from stages 1 and 2. Stages 3 to 9 run for valid edits only (Req 16.6). Warnings of the other edits are kept.

**Stage 3, changes (Req 16.8, 16.10).** `impactBfs(runner, validEditIds)` returns every dependent. `changes.cells` is the number of rows. `changes.outputs` is the ids where `is_output` is true. `changes.max_steps` is the largest `steps`, or 0 when there are none. When every edit is valid, this covers all edits (Req 16.8). When some are invalid, it covers the valid ones, and the Verdict is `block` in any case.

Why the Store's dependents are exact even when edits change formulas: a cell's value can change only if it is an edited cell or a descendant of one. Every edge that leaves a non-edited cell is unchanged by the edits. A path from an edited cell can pass through another edited cell, but that cell is itself a start of the search. So the union of the edited cells and their dependents in the Store equals the changed set in the edited graph.

**Stage 4, formula-to-value (Req 16.9).** A value edit whose Cell has `kind` `formula` adds `formula-to-value` on that Cell.

**Stage 5, plug-will-not-update (Req 17.1).** The impact set is the valid edited ids plus the stage 3 dependents. Send it to `plugs.cypher` in chunks. Drop any plug that is itself an edited Cell. For each remaining row add a Warning on the plug with `message` "`<plug>` is a typed `<value>` beside `<beside>` and a copy of `=<neighbour_formula>`; it keeps `<value>` after this edit". The query uses the Store's R1C1_Form of the impacted Cell. A value edit on a non-formula Cell has no R1C1_Form, so it matches nothing.

**Stage 6, breaks-run and fixes-run (Req 17.2, 17.3).** For each valid formula edit on a Cell whose Store `kind` is `formula`, compute `newR1C1 = toR1C1(formula, row, col)` (row and column come from the Store row, or from `parseCellId`). Read the Cell's four gap-0 neighbours with `neighbours.cypher`. The effective R1C1_Form of a neighbour is the new one if that neighbour is also edited by a valid formula edit, `null` if it is edited by a value edit, and the Store value otherwise (Req 17.7). For each axis where both neighbours are formulas with equal effective R1C1_Form `N`:

- `breaks-run` when `oldR1C1 = N` and `newR1C1 <> N`;
- `fixes-run` when `oldR1C1 <> N` and `newR1C1 = N`.

The Run is found by walking from the Cell along the axis with `neighbours.cypher` (one query per step, both directions), following neighbours that are formulas with effective R1C1_Form `N`. For `fixes-run` the Cell itself is added to the Run. `run` is the bounding range `Sheet!A1:A9` of the Run. A `breaks-run` Warning has `severity: high`, `cell` the edited Cell and `run`; it adds the suggestion `{ code: 'apply-to-run', cells: [...] }` with every Cell of the Run in id order, including the edited Cell. A `fixes-run` Warning has severity `info` and no suggestion. The walk is complete before the list is capped, so `run` always has the true extent.

**Stage 7, creates-cycle (Req 17.4, 17.7).** Let the edited graph G' be the Store graph with each edited Cell's outgoing reads replaced by the reads of its new formula (none for a value edit). A cycle through an edited Cell `e` exists exactly when `e` is among its own dependents in G'.

For each valid formula edit `e`, compute `newReads(e)`: the cells read directly, the populated cells covered by each range (`covered.cypher` over ids enumerated within the range bounds clipped to the sheet's used range), the targets of defined names, and `e` itself when `e`'s address lies inside a range. Then run a breadth-first search in the dependents direction from `e`. The readers of a cell `n` in G' are:

```text
readers_G'(n) = { r : (n, r) in readers.cypher } − editedCells        // drop the old reads of edited cells
              ∪ { e' in editedFormulaCells : n ∈ newReads(e') }
```

If the search reaches `e`, add `creates-cycle` on `e` with a message "after this edit `<e>` depends on itself". Because every edited Cell's new reads are in the overlay, two edits that close a loop together (`A1 := =B1` and `B1 := =A1`) both get the Warning. `readers.cypher` is needed because the Traversal_Module walks the Store graph and has no overlay; it is used here only to answer the cycle question, never for `changes` or the plug impact set.

**Stage 8, range-changes (Req 17.5).** Resolve the old formula (from the Store) and the new formula with the resolver. Take the range references of each. `oldOnly` are old ranges whose bounds are not among the new ranges, and `newOnly` the reverse. When both are non-empty, a bound changed. `stops_counted` is the populated cells covered by `oldOnly` and by no new range. `starts_counted` is the populated cells covered by `newOnly` and by no old range. Populated cells come from `covered.cypher` over ids enumerated within the bounds, with enumeration stopping once more than 50 are found for a list. The Warning has severity `medium`, the edited Cell as `cell`, and both lists in `stops_counted` and `starts_counted`. A range that appears or disappears entirely, with no counterpart, is not a bound change and produces no Warning.

**Stage 9, reads-blank-or-text (Req 17.6).** Take the direct cell references of the new formula (`CellRef` results that are not part of a range and not a name). Read their state with `cells.cypher`. A target is blank when it has no Cell node or its `kind` is `empty`, and the address lies in the sheet's used range or has a Cell node. A target is text when its effective `kind` is `label` (a Store `label`, or a value edit of a string). `hasInfixArithmetic(tokenize(newFormula))` decides whether text targets count. One Warning per offending target, on the edited Cell, severity `medium`.

**Stage 10, report.** See the report model below.

#### Report model and rules

```ts
export interface Warning {
  code: WarningCode; severity: 'high' | 'medium' | 'info'; cell: string; message: string;
  run?: string;                      // breaks-run, fixes-run
  cells?: string[];                  // plug-will-not-update does not use it; creates-cycle may list the loop
  stops_counted?: string[]; starts_counted?: string[];   // range-changes
}
export interface Suggestion { code: 'apply-to-run'; cells: string[] }
export interface PreflightReport {
  verdict: 'ok' | 'review' | 'block';
  changes: { cells: number; outputs: string[]; max_steps: number };
  warnings: Warning[]; suggestions: Suggestion[]; truncated: boolean;
}
```

| Code | Severity | Blocks |
|---|---|---|
| `unknown-cell` | high | yes |
| `invalid-formula` | high | yes |
| `unresolved-reference` | high | yes |
| `broken-reference` | high | yes |
| `creates-cycle` | high | yes |
| `formula-to-value` | high | no |
| `plug-will-not-update` | high | no |
| `breaks-run` | high | no |
| `range-changes` | medium | no |
| `reads-blank-or-text` | medium | no |
| `untraceable-formula` | medium | no |
| `fixes-run` | info | no |

Verdict rule (a pure function of the warning list): any code from the blocking set gives `block`; otherwise any warning with severity `high` gives `review`; otherwise `ok`. A report with only `fixes-run`, `range-changes`, `reads-blank-or-text` or `untraceable-formula` warnings is `ok`.

Caps and truncation: `changes.outputs`, `Warning.cells`, `stops_counted`, `starts_counted` and `Suggestion.cells` hold at most 50 entries. The stages produce, or fetch, one more than the cap, and `takeCapped` trims and reports. `truncated` is the OR of every list's flag, so it is `false` when every list has at most 50 entries, including exactly 50. The `warnings` array itself is not capped by the requirements; see the open points.

Determinism (Req 15.11): the report contains no timestamps or random values. Warnings are sorted by code rank (`unknown-cell`, `invalid-formula`, `unresolved-reference`, `broken-reference`, `formula-to-value`, `creates-cycle`, `breaks-run`, `plug-will-not-update`, `range-changes`, `reads-blank-or-text`, `untraceable-formula`, `fixes-run`), then `cell`, then `message`. Lists of cells are in id order. Every Store query that feeds a list has an `ORDER BY` or is sorted in TypeScript.

Never-write guarantee (Req 14.8): the Runner is opened with `readOnly: true`, so Relate refuses a write. Every preflight query is a `MATCH`/`RETURN` statement. The preflight tests assert the Store's node and relationship counts and a digest of every Cell's properties are the same before and after a run.

### MCP server (Requirements 19 to 21)

`src/mcp/server.ts` exports `startMcpServer(store: string): Promise<void>`. `cellar mcp <store>` checks that the path exists (error to standard error, exit 1, no file created), then calls it. The server:

1. loads smell and preflight queries once, and opens `new NodeRunner(store, { readOnly: true })` inside each tool call, keeping no connection between calls (Req 19.10). Import deletes and rewrites the `.rl` file, so a connection held from startup would keep answering from the old Store, and the Agent_Contract's re-import then `find_smells` check would report stale findings. A read-only open of a checkpointed Store costs about 50 ms;
2. creates `new McpServer({ name: 'cellar', version })` from `@modelcontextprotocol/sdk/server/mcp.js` and registers the four tools with `registerTool`;
3. connects a `StdioServerTransport` and stays alive until the transport closes.

Stdout hygiene (Req 19.3): the server code and the code it calls never use `console.log`. `startMcpServer` also replaces `console.log` and `console.info` with `console.error` before registering tools, as a guard against a library that prints. Diagnostics go to standard error. The `mcp` command does not call `process.exit(0)` after it starts, unlike the other commands, which exit explicitly because the Relate client has no close method. It exits when the transport closes.

Read-only open while `relate serve --mcp stdio --read-only` runs (Req 19.6): both processes open the Store read-only, and read-only opens take no writer lease (build guide, Agent layer; `docs/relate/agent-safety.md`). No code in this spec depends on exclusive access. The task list includes a command check: start `relate serve --mcp stdio --database ./stores/lemonade.rl --read-only` with stdin held open, then run `cellar smells` and call each Cellar tool.

Error handling: each handler runs inside a wrapper that turns any thrown error into `{ isError: true, content: [{ type: 'text', text: message }] }` and logs the stack to standard error. The server keeps running. `CellNotFoundError`, unknown smell names and invalid `edits` give messages that name the problem (Req 19.7, 20.10).

All results are `{ content: [{ type: 'text', text: JSON.stringify(result) }] }` (Req 20.8).

#### Tool schemas and results

```ts
const Severity = z.enum(['high', 'medium', 'low', 'info']);

explain_cell:   inputSchema { cell: z.string().min(1), max_steps: z.number().int().positive().default(6) }
blast_radius:   inputSchema { cells: z.array(z.string().min(1)).min(1) }
find_smells:    inputSchema { only: z.array(z.string()).optional(), min_severity: Severity.optional() }
preflight_edit: inputSchema { edits: z.array(
                    z.object({ cell: z.string().min(1), formula: z.string().optional(),
                               value: z.union([z.number(), z.string(), z.boolean()]).optional() })
                     .refine(e => (e.formula !== undefined) !== (e.value !== undefined),
                             { message: 'give exactly one of formula or value' })).min(1) }
```

| Tool | Result |
|---|---|
| `explain_cell` | `{ cell, formula, value, derivation, precedents: [{ cell, steps, kind, formula, value, row_label, col_label }], truncated }`, at most 100 precedents, nearest first |
| `blast_radius` | `{ cells, dependents, outputs, top: [{ cell, formula, steps, is_output }], truncated }`, `top` at most 50, `outputs` at most 50 |
| `find_smells` | `{ findings: [Finding], truncated }`, at most 100, sorted as Req 11.2 |
| `preflight_edit` | the `PreflightReport` above |

`blast_radius.truncated` is true when the 50 dependents were cut. `outputs` is a subset of the dependents, so it can only exceed 50 when the dependents do.

`find_smells` validates `only` against the loaded smell names first (Req 20.10). It runs the selected queries, applies `filterFindings` for `min_severity` (so both options give the intersection, Req 20.11), sorts, fetches 101 and trims to 100 (Req 20.14, 20.15).

#### Tool descriptions (written to the agent)

- `explain_cell`: "Call this when the user asks why a cell has its value, where a number comes from, or what feeds a total. Returns the chain of precedents nearest first, with formulas, cached values and row and column labels. Values are the cached results Excel saved; Cellar never recalculates."
- `blast_radius`: "Call this when the user asks what a change to one or more cells would affect, before proposing an edit to inputs. Returns how many cells depend on them, which dependents are final outputs that nothing else reads, and the nearest 50 dependents. For a full check of a specific edit, call preflight_edit instead."
- `find_smells`: "Call this when asked to audit the workbook, and after you have written an edit and re-imported the workbook, to confirm nothing new appeared. Returns named silent-error findings (smell, cell, severity, evidence), highest severity first. Finding nothing does not mean the workbook is correct."
- `preflight_edit`: "Call this before editing any cell of this workbook, with every cell you intend to change. If the verdict is not ok, show the warnings to the user before writing. After writing, re-import the workbook and call find_smells to confirm nothing new appeared. Verdict block means do not write. This tool never changes the workbook."

These carry the Agent_Contract (Req 20.7).

### `.mcp.json` (Requirement 21)

```json
{
  "mcpServers": {
    "cellar": {
      "command": "node",
      "args": ["dist/cli/index.js", "mcp", "./stores/lemonade.rl"]
    },
    "relate": {
      "command": "relate",
      "args": ["serve", "--mcp", "stdio", "--database", "./stores/lemonade.rl", "--read-only"]
    }
  }
}
```

No `env` block, no secrets. `npm run build` must have produced `dist/` first (the README of a later spec states this). `.kiro/settings/` is not touched. The store `stores/lemonade.rl` exists only after the user builds `lemonade.xlsx` and the agent imports it.

### Skill file (`.claude/skills/cellar/SKILL.md`, Requirement 21)

Front matter: `name: cellar`; `description: Use when reading, auditing or editing Excel workbooks (.xlsx, .xls). Builds a formula graph with Cellar and checks every edit before it is written.`

Body outline, following the guide's template:

1. Import: `node dist/cli/index.js import <file> -o stores/<name>.rl`; re-run after any change to the file. Every command in the skill uses `node dist/cli/index.js`, never `npx cellar`: Cellar is a private package that is not on the PATH, and `npx cellar` would download and run an unrelated npm package named `cellar` (Req 21.8).
2. To answer "why is X this value", call `explain_cell` and cite the chain.
3. Before any edit, call `preflight_edit` with every cell to be changed. `block`: do not write, explain why. `review`: show the warnings, offer the `apply-to-run` suggestion, ask before writing.
4. After writing, re-import and call `find_smells`; report anything new.
5. Cellar is read-only; the agent applies edits with its own tools.
6. Cellar checks structure, not business logic. No findings does not mean the workbook is correct.

### Demo workbooks and stores (Requirements 12, 13)

The agent writes `samples/lemonade.errors.md` (the Answer_Key) with the build instructions of Req 12.3 to 12.11, the five planted errors of 12.10 with the Finding each must produce, the note that `rr-style.xlsx` is a synthetic reproduction (12.12), and the expected results of 12.13. The agent never creates or edits the three `.xlsx` files. The tasks document lists their construction as one manual task for the user, placed before every task that runs Smells or Preflight on them; the agent does not mark it complete.

After the user builds the files, in this order:

1. `cellar import` each of the three into `stores/lemonade.rl`, `stores/lemonade-clean.rl`, `stores/rr-style.rl`; commit the three stores.
2. Run `cellar smells` on each and compare with the Answer_Key (Req 13.2 to 13.4). This is a command check, not a test (Req 13.6).
3. On a mismatch, the agent records the discrepancy and cause in `docs/spike-notes.md`. The fix goes into the smell query, or into the Answer_Key instructions for the user to apply and re-save the workbook.

Expected `lemonade` results derived from the Answer_Key: `range-stops-short` on `P&L!D2` (left out `Revenue!F35`); `hardcoded-in-formula-run` on `Revenue!C20`; `inconsistent-formula` on `Revenue!E25`; one `repeated-constant` on `Costs!E2` listing six cells; `reads-blank-or-text` on `Costs!B15` (target `Assumptions!B9`) and `inconsistent-formula` on `Costs!B15`. `lemonade-clean` has no findings. `rr-style` has `range-stops-short` on `Debt!B51` to `Debt!E51`, each with `Debt!B45` to `Debt!E45` left out.

Two properties of the plan that the queries depend on, checked against the layout in Req 12: `Costs!C` (a typed 1800 per row) sits between `Costs!B` and `Costs!D` whose shapes differ, so it is the horizontal near-miss and no `hardcoded-in-formula-run` appears on the clean workbook; and every monthly block on `P&L` (`Revenue!F2:F13`, `F14:F25`, `F26:F37`) is a Sibling_Block of the next, so only the planted `D2` is flagged.

### Core protection and records

`npm test` runs at the end of every task and passes before the commit (Req 22.1, 22.7). The new core files (`traversal.ts`, `smells.ts`, `caps.ts`, `explain.ts`, `queryfile.ts`, `formula/arith.ts`, `preflight/*`) are covered by the existing `test/no-node-imports.test.ts`, which scans `src/core` (Req 22.2). New Cypher is parameterised and matches by label and id (Req 22.3). `docs/ai-use.md` gets an entry at the end of M3 and at the end of M4 (Req 22.4). One commit per task, files staged by name (Req 22.6).

## Data Models

### Finding

| Field | Type | Rule |
|---|---|---|
| `smell` | string | equals the query header `name` |
| `cell` | string | a Cell id, for example `P&L!D2` |
| `severity` | `high`, `medium`, `low` or `info` | Severity_Order |
| `evidence` | map | values are string, number, boolean or lists of those |

Evidence keys per smell:

| Smell | Evidence keys |
|---|---|
| `inconsistent-formula` | `formula`, `neighbour`, `neighbour_formula` |
| `hardcoded-in-formula-run` | `value`, `neighbour_formula` |
| `range-stops-short` | `range`, `first_left_out`, `direction` |
| `repeated-constant` | `value`, `used_in`, `cells` |
| `reads-blank-or-text` | `target`, `target_kind` |
| `circular-reference` | `cells` |

### Cell properties read by this spec

`id`, `sheet`, `row`, `col`, `kind`, `vtype`, `value`, `formula`, `r1c1`, `scc`, and the new `arith`. Relationship properties read: `DOWN` and `RIGHT` `gap`, `READS` `via`. Node properties read from `Range`: `r0`, `c0`, `r1`, `c1`, `rows`, `id`. From `Sheet`: `name`, `used_range`. From `Name`: `name`, `scope`, `refers_to`. From `Const`: `value`. No new node label or relationship type is added.

### Preflight types

`Edit`, `Warning`, `Suggestion` and `PreflightReport` are given above. `WarningCode` is the union of the twelve codes in the severity table.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The workspace scope-guard and the `testing` steering allow only two test files in this spec: the smells golden test and the preflight tests. They forbid more. Properties here are therefore specifications, and each says how it is checked. No property gets its own property-based test, and `fast-check` is not used by this spec. The "Validated by" line names the vehicle:

- **Golden** is `test/golden/smells.test.ts` with `smells.expected.json`.
- **Preflight tests** are the sixteen tests of Req 18 (twelve codes, three verdicts, one unchanged-Store assertion).
- **Command check** means running the CLI or the MCP server and comparing with the Answer_Key, as in Req 13 and Req 23.

Reflection on redundancy: the per-orientation and starts-late variants of each smell are folded into one property per smell. The cap rule for three MCP tools and for preflight is one property. The verdict property subsumes the severity mapping, because the severity of a code decides the verdict.

### Property 1: Smell results have the fixed shape

*For any* Store and any Smell_Query, every returned row has exactly the keys `smell`, `cell`, `severity`, `evidence` in that order, `smell` equals the query's header `name`, `severity` is a Severity_Order value, and every `evidence` value is a string, number, boolean or list of those.

**Validates: Requirements 3.2, 3.3, 3.6, 3.7, 10.7**

Validated by: Golden (column check on each query's raw rows; `runSmells` enforces the rest at run time).

### Property 2: inconsistent-formula flags exactly the qualified odd-one-out cells, once

*For any* workbook, `inconsistent-formula` reports a Finding on a formula Cell if and only if, in the vertical or the horizontal orientation, its two gap-0 neighbours are formulas with equal R1C1_Form, its own R1C1_Form differs, and the Run_Qualification_Gate holds; a Cell that qualifies in both orientations has one Finding.

**Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7**

Validated by: Golden (`B4`, `G2`, `D12` planted; alternating column, three-cell runs and run ends as near-misses).

### Property 3: hardcoded-in-formula-run flags exactly the plugs between same-shape formulas

*For any* workbook, `hardcoded-in-formula-run` reports a Finding on a numeric input Cell if and only if its two gap-0 neighbours on one axis are formulas with equal R1C1_Form.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5**

Validated by: Golden (`Plugs!B4`, `Plugs!G2`; three near-miss shapes).

### Property 4: range-stops-short flags a range exactly when numeric data of the same kind adjoins it unread and unclaimed

*For any* workbook, `range-stops-short` reports a Finding on a formula Cell that reads a single-column range of at least 3 rows if and only if the cell directly below the last row (or directly above the first row) is numeric and of the same `kind`, is not read by the formula, and is not covered by a Sibling_Block.

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

Validated by: Golden (both planted variants; sibling, label, different-kind and blank-gap near-misses); Command check on `lemonade` and `rr-style`.

### Property 5: repeated-constant counts formula Cells, reports the smallest id and lists at most ten

*For any* workbook, `repeated-constant` reports one Finding for each Const used by three or more formula Cells, with `cell` the smallest id in text order, `used_in` the number of formula Cells, and `cells` the first ten ids in text order; a Const used by fewer than three formula Cells has no Finding.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4**

Validated by: Golden (`Const!B1`; two-use near-miss).

### Property 6: reads-blank-or-text depends on the target kind, the arithmetic flag and directness

*For any* workbook, `reads-blank-or-text` reports a Finding on a formula Cell for each direct `READS` target that is an `empty` Cell, and for each direct `READS` target that is a `label` Cell when the formula's Arith_Flag is true; it reports nothing for a plain reference to a label, for unary minus on a label, or for a blank Cell that is only covered by a read Range.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

Validated by: Golden (`Blank!C1`, `Blank!C2`; `C3`, `C4`, `C5` and `F1` as near-misses).

### Property 7: circular-reference reports one Finding per cycle

*For any* workbook, `circular-reference` reports one Finding per distinct `scc` value, with `cell` the smallest id in text order among the Cells that share it and `cells` all of them, and nothing for a Cell with no `scc`.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4**

Validated by: Golden (two-cell cycle, self-read, acyclic chain).

### Property 8: The Arith_Flag is true exactly for formulas with an infix arithmetic operator

*For any* formula, the importer sets `arith` to true if and only if the formula has an infix `+`, `-`, `*`, `/` or `^` outside string literals; a formula with only a unary minus has it false; Cells that are not formulas have no `arith` property.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4**

Validated by: Golden (the `Blank` sheet exercises true, plain-reference false and unary-minus false through `reads-blank-or-text`); Command check on re-imported stores (the two `cellar query` counts).

### Property 9: Findings are sorted and filtered consistently

*For any* list of Findings, `sortFindings` orders by Severity_Order, then `cell` in text order, then `smell`; `filterFindings` with a minimum severity keeps exactly the Findings at that severity or higher; and the CLI and `find_smells` apply the same functions, so `only` plus `min_severity` give the intersection.

**Validates: Requirements 11.2, 11.3, 20.4, 20.9, 20.11**

Validated by: Command check (`cellar smells` on the demo stores, with and without `--only` and `--json`); Golden indirectly, because it compares the sorted output.

### Property 10: The Verdict is a function of the Warning codes and severities

*For any* list of Warnings, the Verdict is `block` if any code is `invalid-formula`, `unresolved-reference`, `broken-reference`, `unknown-cell` or `creates-cycle`; otherwise `review` if any Warning has severity `high`; otherwise `ok`. Each code has the severity in the severity table.

**Validates: Requirements 15.2, 15.3, 15.4, 15.5, 15.6**

Validated by: Preflight tests (one test per Verdict; one per code, which also fixes the code's severity).

### Property 11: Capped lists are trimmed to the cap and `truncated` is true only when entries were dropped

*For any* capped list, the output holds at most the cap (50 for preflight lists and `blast_radius`, 100 for `explain_cell` and `find_smells`), and `truncated` is true if and only if the source had more entries than the cap, so a list of exactly the cap is not truncated.

**Validates: Requirements 15.7, 15.8, 15.9, 15.10, 20.2, 20.3, 20.12, 20.13, 20.14, 20.15**

Validated by: Command check (a store or edit that exceeds the cap, run through the CLI and the MCP tools). `takeCapped` is one four-line function shared by all callers.

### Property 12: Preflight is deterministic

*For any* Store and any list of Edits, running Preflight twice yields identical reports.

**Validates: Requirements 15.11**

Validated by: Command check (run the same `cellar preflight` twice and compare the JSON); the report has no timestamps and every list is sorted.

### Property 13: Preflight never changes the Store

*For any* Store and any Edits, the Store's node count, relationship count and every Cell's properties are the same after Preflight as before.

**Validates: Requirements 14.8, 18.4**

Validated by: Preflight tests (the unchanged-Store assertion); the read-only open enforces it at run time.

### Property 14: An invalid Edit does not hide or add other Edits' results

*For any* list of Edits in which some are invalid, every invalid Edit contributes all its validity Warnings and no stage 3 to 9 Warning, and every valid Edit contributes the same Warnings it would contribute alone, apart from effects of the other Edits that Req 17.7 requires.

**Validates: Requirements 16.6, 16.7**

Validated by: Preflight tests (the `block` Verdict test uses one valid and one invalid Edit and checks both).

### Property 15: Changes equal the Store's dependents of the valid edited cells

*For any* Store and valid Edits, `changes.cells` is the number of dependents `impactBfs` returns for the edited cells, `changes.outputs` are those with `is_output`, `changes.max_steps` is the largest step count, and an edited Cell with no dependents gives 0.

**Validates: Requirements 16.8, 16.10**

Validated by: Preflight tests (`formula-to-value` and `plug-will-not-update` tests assert `changes`); Command check on `lemonade` (`Assumptions!B3` reaches `Revenue!C20`).

### Property 16: Every plug beside an impacted formula of the same shape is reported, and nothing else

*For any* Store and Edits, `plug-will-not-update` is reported for a typed numeric Cell if and only if it is not itself edited, lies directly beside a Cell in the impact set, and has on its other side a formula with the same R1C1_Form as that impacted Cell.

**Validates: Requirements 17.1**

Validated by: Preflight tests (`plug-will-not-update`); Command check (Req 23 demo).

### Property 17: Runs are broken or fixed according to the neighbours' agreement

*For any* Store and formula Edit, `breaks-run` is reported if and only if the neighbours on an axis agree, the old formula matched them and the new one does not; `fixes-run` if and only if they agree, the old formula differed and the new one matches. A `breaks-run` carries an `apply-to-run` suggestion listing every Cell of the Run.

**Validates: Requirements 17.2, 17.3**

Validated by: Preflight tests (`breaks-run`, `fixes-run`).

### Property 18: Edits that close a loop, alone or together, give creates-cycle

*For any* Store and Edits, `creates-cycle` is reported on an edited Cell if and only if, in the Store with every edit applied, that Cell is among its own dependents.

**Validates: Requirements 17.4, 17.7**

Validated by: Preflight tests (`creates-cycle`, including a two-edit loop).

### Property 19: Range and read warnings describe exactly the changed ranges and new references

*For any* formula Edit, `range-changes` lists the populated cells that stop and start being counted when a range's bounds change, and `reads-blank-or-text` is reported for each new direct reference to a blank Cell, and to a label Cell when the new formula has infix arithmetic.

**Validates: Requirements 17.5, 17.6, 17.8**

Validated by: Preflight tests (`range-changes`, `reads-blank-or-text`).

### Property 20: Validity checks name the problem

*For any* Edit, an unknown sheet or an address outside the used range gives `unknown-cell`; an unbalanced or empty formula gives `invalid-formula`; an undefined name or sheet gives `unresolved-reference` naming it; a `#REF!` gives `broken-reference`; and a blank address inside the used range is accepted.

**Validates: Requirements 16.1, 16.2, 16.3, 16.4, 16.5**

Validated by: Preflight tests (`unknown-cell`, `invalid-formula`, `unresolved-reference`, `broken-reference`).

### Property 21: A failed tool call returns an error result and the server keeps running

*For any* MCP tool call with a missing cell or invalid input, the server returns a tool error result whose message names the problem, and the next call succeeds.

**Validates: Requirements 19.7, 20.10**

Validated by: Command check (the Req 23 manual demo and an MCP call with a bad cell id).

## Error Handling

| Where | Failure | Behaviour |
|---|---|---|
| `smells`, `preflight`, `mcp` | Store path does not exist | Error naming the path on standard error, exit 1, no file created (the check runs before `Database.open`, which never creates a store read-only anyway) |
| `smells` | `--only` names an unknown smell | Error names it and lists the known smells; exit 1 |
| `smells` | Findings found | Exit 0 |
| `smells` | A query returns the wrong columns or a bad `smell`, `severity` or `evidence` | `SmellQueryError` naming the file; exit 1. A defect, not a user error. |
| `smells` | Relate error | `CellarRunnerError` message printed; exit 1 |
| `preflight` | `--edits` with `--cell`, `--formula` or `--value`; both or neither of formula and value; `--cell` without exactly one of them; non-numeric `--value`; empty or duplicate edits | Error naming the problem; exit 1 |
| `preflight` | A bad edit (unknown cell, invalid formula, loop) | Not an error. It is a Warning in the report and the exit code is 0 for every Verdict. |
| MCP | Unknown cell, bad input, unknown smell name | Tool error result `{ isError: true }` with a message naming the problem; server keeps running |
| MCP | Unexpected exception inside a handler | Same tool error result; stack to standard error |
| MCP | A library prints to standard output | Guarded by redirecting `console.log` and `console.info` to standard error |
| Smell query | Nested `NOT EXISTS` unsupported or wrong | Fallback to `(smell, cell)` de-duplication in `runSmells`; decided by the golden test |
| Stores | A store imported before the `arith` change | `reads-blank-or-text` misses text reads (property missing). The re-import task and the two `cellar query` checks prevent this. |
| Demo workbooks | The user's layout differs from the Answer_Key | The user updates the Answer_Key (Req 12.15) before the smell check runs. A real mismatch goes to `docs/spike-notes.md` (Req 13.5). |

Open points for the owner:

1. **Run_Qualification_Gate.** The requirements name it but do not define it. This design defines it as an anchored run (one neighbour has a same-shape neighbour beyond it). A three-cell run with a bad middle cell is therefore not flagged. Confirm, or give a different definition.
2. **`apply-to-run` contents.** It includes the edited Cell, as Req 17.2 says. The build guide's example leaves it out.
3. **Uncapped `warnings` array.** Req 15.7 caps lists of cells but not the number of Warnings. A broad edit could produce one `plug-will-not-update` per plug. A cap on Warnings would be a requirements change; none is made here.
4. **Duplicate edits and an empty edits list** are rejected as input errors. The requirements do not mention them.
5. **Warning extras.** `cells`, `stops_counted`, `starts_counted` and the `direction` evidence key are additions to the keys the requirements list.
6. **`.mcp.json` command.** `node dist/cli/index.js mcp …` instead of `npx cellar mcp …`.
7. **`creates-cycle` on a cell that was already on a cycle.** It is reported if the new formula keeps the cell on a loop. The message says "after this edit", not "new".

## Testing Strategy

Property-based testing applies to this feature in principle, because smells and preflight are logic over structured data. This spec does not add property-based tests, because the workspace scope-guard and the `testing` steering allow no tests beyond those the requirements list. The workflow's usual rule of one property-based test per property is set aside for that reason. The properties above are specifications, checked by the two permitted test files and by commands. This is also why `fast-check` is not used in this spec.

**Tests added (and only these):**

1. `test/golden/smells.test.ts` (Req 10). It builds `smells.xlsx` into an in-memory Store, checks every query's column set, runs every smell and requires the findings to equal `smells.expected.json` with no missing and no extra Findings. It also covers the Arith_Flag path through the `Blank` sheet.
2. `test/preflight/preflight.test.ts` (Req 18). Sixteen tests: one for each of the twelve Warning codes; one for each Verdict (`block`, `review`, `ok`); and one assertion that the Store is unchanged after Preflight runs. They use small in-memory SheetJS workbooks from `test/preflight/fixtures.ts`, `Database.open(':memory:')`, and create no files.

| Test | Fixture and edit |
|---|---|
| `unknown-cell` | Edit `Nope!A1` value 1 |
| `invalid-formula` | Edit `Sheet1!B2` formula `=SUM(A1:A3` |
| `unresolved-reference` | Edit with `=Missing+1`, and one with `=Nope!A1` |
| `broken-reference` | Edit with `=#REF!+1` |
| `formula-to-value` | Run `B1:B6` of `=A1`..; value edit on `B3` |
| `plug-will-not-update` | Same run with `B4` typed; value edit on `A3` |
| `breaks-run` | Same run; formula edit `B3` `=A4`; asserts `apply-to-run` |
| `fixes-run` | Run with an odd `B3`; edit `B3` to match |
| `untraceable-formula` | Edit `B1` to `=INDIRECT("A1")`; verdict stays `ok` |
| `creates-cycle` | `B1 =A1`; edits `A1 =B1`, and a second case with both cells edited |
| `range-changes` | `T1 =SUM(A1:A5)` edited to `=SUM(A1:A3)`; asserts the two cells that stop being counted |
| `reads-blank-or-text` | Edit to `=A1*Z9` with `Z9` blank inside the used range |
| Verdict `block` | One valid and one invalid edit together (also checks Property 14) |
| Verdict `review` | The plug case |
| Verdict `ok` | A value edit with dependents and no plug; also the unchanged-Store assertion |

**Not tested by code (checked by commands or by hand):**

- The three stores and `cellar smells` results against the Answer_Key (Req 13). The criteria are verified by running the commands.
- The Arith_Flag on the re-imported stores (two `cellar query` counts).
- MCP behaviour: start, stdout hygiene, tool errors, read-only open next to `relate serve --mcp stdio --read-only`, and the `truncated` flags at the cap. Verified with a scripted stdio session and by the manual demo check.
- The Req 23 demo on `lemonade.xlsx`: `explain_cell` on a total, `find_smells`, and a proposed edit of `Assumptions!B3` to 5, which must return `review` with `plug-will-not-update` on `Revenue!C20`. The user performs it; the agent does not mark it complete.

**Existing checks that keep running:** the Core suite, and `test/no-node-imports.test.ts`, which now also scans the new `src/core` files.

**Order of work (Req 10.8):** `make-golden.ts` and `smells.expected.json` first; then the arith change and the traversal move; then the six queries until the golden test passes; then the runner and `cellar smells`; then the Answer_Key and the manual workbook task; then re-import of `budget.rl` and `edge-cases.rl`; then preflight with its tests; then the MCP server, `.mcp.json` and the skill; the manual demo check last. Each task ends with `npm test` and one commit of the files it touched, staged by name.
