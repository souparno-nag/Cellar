# Design Document

## Overview

Cellar Analysis adds three things on top of the Cellar Core store:

1. **Smells.** Six Cypher files in `queries/smells/`, a runner, and `cellar smells`.
2. **Preflight.** A pipeline of eight checks over a list of proposed edits, in `src/core/preflight.ts`, with its queries in `queries/preflight/`, and `cellar preflight`.
3. **Agent layer.** `src/mcp/server.ts` with four tools, `cellar mcp`, `.mcp.json` and `.claude/skills/cellar/SKILL.md`.

The design follows the build guide's "Query and smell pack", "Preflight edit" and "Agent layer" sections. This document states only what the guide leaves open: module boundaries, exact columns, the smell refinements found while reading the sketches against the demo workbook, the preflight algorithms, and the tool schemas.

Cellar Core is not reworked. The only change to it is the `arith` property and the move of the breadth-first search into `src/core`.

## Architecture

```mermaid
graph TD
  subgraph core["src/core (no Node built-ins, no @relate/*)"]
    trav["traversal.ts<br/>traceBfs, impactBfs (moved)"]
    arith["formula/arith.ts<br/>usesArithmetic(tokens)"]
    qlib["queries.ts<br/>QueryFile type, header parser"]
    smells["smells.ts<br/>runSmells(runner, files, opts)"]
    pre["preflight.ts<br/>preflight(runner, files, edits)"]
    existing["tokenizer, resolver, r1c1 (existing)"]
  end
  subgraph cli["src/cli"]
    qfiles["query-files.ts<br/>reads queries/**/*.cypher"]
    cmdsm["smells.ts"]
    cmdpre["preflight.ts"]
    cmdmcp["mcp.ts"]
    nr["node-runner.ts (existing)"]
  end
  subgraph mcp["src/mcp"]
    srv["server.ts<br/>4 tools"]
  end
  qfiles --> smells
  qfiles --> pre
  cmdsm --> smells
  cmdpre --> pre
  cmdmcp --> srv
  srv --> trav
  srv --> smells
  srv --> pre
  pre --> trav
  pre --> existing
  pre --> arith
  nr --> store[(".rl Store, read-only")]
```

**Boundary rule.** `src/core` never reads files and never imports `@relate/*`. File reading (`queries/**/*.cypher`) lives in `src/cli/query-files.ts`; the core receives the text. `src/mcp` imports from `src/cli` (Node runner, query files) and `src/core`. The MCP server is a Node program, so this is allowed.

**Process model.** `cellar smells`, `cellar preflight` and `cellar mcp` each open the Store with `new NodeRunner(path, { readOnly: true })` in their own process and never write. Two read-only opens of one store work side by side, so the MCP server can run while `relate serve --mcp stdio --read-only` has the same file open (checked 2026-12-10).

### Module layout (new and moved files)

```text
src/core/
  traversal.ts            # moved from src/cli/bfs-fallback.ts (git mv)
  formula/arith.ts        # usesArithmetic(tokens): boolean
  queries.ts              # QueryFile, parseHeader, severity order
  smells.ts               # runSmells, SMELL_NAMES-independent (names come from the files)
  preflight.ts            # pipeline, warning codes, verdict
src/cli/
  query-files.ts          # loadQueryFiles('smells' | 'preflight') -> QueryFile[]
  smells.ts               # runSmellsCommand, formatFindings
  preflight.ts            # input parsing, formatReport
  mcp.ts                  # starts the server for a store path
src/mcp/server.ts         # createServer(runner, files) + stdio start
queries/smells/*.cypher   # six files
queries/preflight/*.cypher
samples/golden/smells.xlsx, smells.expected.json
samples/lemonade.xlsx, lemonade-clean.xlsx, rr-style.xlsx, lemonade.errors.md   # user-authored
stores/lemonade.rl, lemonade-clean.rl, rr-style.rl
.mcp.json
.claude/skills/cellar/SKILL.md
test/golden/ (smells added to the two existing golden test files)
test/preflight.test.ts
```

## Components and interfaces

### Importer change: `arith`

`src/core/formula/arith.ts` exports `usesArithmetic(tokens: Token[]): boolean`: true if any token has type `operator` and its text is one of `+ - * / ^` (the tokenizer's prefix and infix operator types both count). Strings and quoted sheet names are single operand tokens, so characters inside them never count. `graph.ts` calls it for each formula cell and sets `arith` on the Cell row; non-formula rows carry no `arith`. The loader already writes whatever keys a row has, and strips nulls, so no loader change is needed. `CellNodeRow` gains an optional `arith?: boolean`.

### Shared traversal

`src/cli/bfs-fallback.ts` moves to `src/core/traversal.ts` unchanged except for an optional `{ maxSteps?: number }` argument on `traceBfs`, which stops the search after that many levels. `trace.ts` and `impact.ts` change only their import path. `queries/trace.cypher` and `queries/impact.cypher` stay as the golden-proven reference. Preflight and the MCP tools call `traceBfs` and `impactBfs`.

### Query files

```ts
// src/core/queries.ts
export type Severity = 'high' | 'medium' | 'low' | 'info';
export const SEVERITY_ORDER: Record<Severity, number>; // high 0 ... info 3

export interface QueryFile {
  name: string;        // header `name`, equals file name
  title: string;
  why: string;
  severity: string;    // header `severity` ('none' for non-smell queries)
  params: string;      // header `params`, free text
  text: string;        // the statement, header lines removed, trailing `;` removed
}
export function parseQueryFile(fileName: string, source: string): QueryFile;
```

`parseQueryFile` throws if a header field is missing or `name` differs from `fileName`. `loadQueryFiles(dir)` in `src/cli/query-files.ts` reads every `.cypher` file in `queries/<dir>/` with `fs` and calls `parseQueryFile`. A smell file holds one statement (a `UNION` of its DOWN and RIGHT versions counts as one statement).

### Smell runner

```ts
// src/core/smells.ts
export interface Finding {
  smell: string; cell: string; severity: Severity;
  evidence: Record<string, unknown>;
}
export interface SmellOptions { only?: string[]; minSeverity?: Severity }
export async function runSmells(runner: Runner, files: QueryFile[], opts?: SmellOptions): Promise<Finding[]>;
```

It filters `files` by `only` (unknown names throw `UnknownSmellError` with the known names), runs each statement with `params` taken from a small table in `smells.ts` (`{ 'repeated-constant': { min_uses: 3 } }`, `{}` for the others), checks that the returned columns are exactly `smell, cell, severity, evidence`, drops findings below `minSeverity`, and sorts by `SEVERITY_ORDER`, then `cell`, then `smell` (plain string comparison, as `trace` does).

### Smell queries

All six files return `smell`, `cell`, `severity`, `evidence`. The Cypher below is the shape to start from. Each query is proven on Smells_Golden before it is trusted, and the Cypher in the files is the proven version, not this text.

| File | Severity | `cell` is | `evidence` keys | Params |
|---|---|---|---|---|
| `inconsistent-formula` | high | the odd formula | `axis`, `formula`, `neighbour`, `neighbour_formula` | none |
| `hardcoded-in-formula-run` | high | the typed number | `axis`, `value`, `neighbour_formula` | none |
| `range-stops-short` | high | the aggregate formula | `variant`, `range`, `first_left_out` | none |
| `repeated-constant` | medium | first user in id order | `value`, `used_in`, `cells` (first 10) | `$min_uses` |
| `reads-blank-or-text` | medium | the formula | `target`, `target_kind` | none |
| `circular-reference` | high | first member in id order | `cells` | none |

```cypher
// inconsistent-formula: DOWN version; the RIGHT version swaps DOWN for RIGHT and sets axis 'row'
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1 AND c.r1c1 <> up.r1c1
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {axis: 'col', formula: c.formula, neighbour: up.id, neighbour_formula: up.formula} AS evidence
UNION
MATCH (lf:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(c:Cell {kind: 'formula'})-[:RIGHT {gap: 0}]->(rt:Cell {kind: 'formula'})
WHERE lf.r1c1 = rt.r1c1 AND c.r1c1 <> lf.r1c1
RETURN 'inconsistent-formula' AS smell, c.id AS cell, 'high' AS severity,
       {axis: 'row', formula: c.formula, neighbour: lf.id, neighbour_formula: lf.formula} AS evidence;

// hardcoded-in-formula-run: DOWN version, RIGHT version the same with axis 'row'
MATCH (up:Cell {kind: 'formula'})-[:DOWN {gap: 0}]->(c:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(dn:Cell {kind: 'formula'})
WHERE up.r1c1 = dn.r1c1
RETURN 'hardcoded-in-formula-run' AS smell, c.id AS cell, 'high' AS severity,
       {axis: 'col', value: c.value, neighbour_formula: up.formula} AS evidence
UNION ...;

// range-stops-short: stops-short variant, then UNION the starts-late variant
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(last:Cell {row: r.r1})-[:DOWN {gap: 0}]->(nxt:Cell)
WHERE nxt.vtype = 'n' AND nxt.kind = last.kind AND nxt.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(nxt) }
  AND NOT EXISTS { (nxt)-[:READS]->(r) }                                              // AVERAGE under SUM
  AND NOT EXISTS { (f)-[:RIGHT|DOWN {gap: 0}]-(:Cell {kind: 'formula'})-[:READS]->(:Range)-[:COVERS]->(nxt) } // sibling total
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {variant: 'stops-short', range: r.id, first_left_out: nxt.id} AS evidence
UNION
MATCH (f:Cell {kind: 'formula'})-[:READS]->(r:Range)
WHERE r.c0 = r.c1 AND r.rows >= 3
MATCH (r)-[:COVERS]->(first:Cell {row: r.r0})
MATCH (prv:Cell)-[:DOWN {gap: 0}]->(first)
WHERE prv.vtype = 'n' AND prv.kind = first.kind AND prv.id <> f.id
  AND NOT EXISTS { (f)-[:READS]->(:Range)-[:COVERS]->(prv) }
  AND NOT EXISTS { (prv)-[:READS]->(r) }
  AND NOT EXISTS { (f)-[:RIGHT|DOWN {gap: 0}]-(:Cell {kind: 'formula'})-[:READS]->(:Range)-[:COVERS]->(prv) }
RETURN 'range-stops-short' AS smell, f.id AS cell, 'high' AS severity,
       {variant: 'starts-late', range: r.id, first_left_out: prv.id} AS evidence;

// repeated-constant
MATCH (k:Const)<-[:USES_CONST]-(c:Cell)
WITH k, c ORDER BY c.id
WITH k, collect(c.id) AS cells
WHERE size(cells) >= $min_uses
RETURN 'repeated-constant' AS smell, cells[0] AS cell, 'medium' AS severity,
       {value: k.value, used_in: size(cells), cells: cells[0..10]} AS evidence;

// reads-blank-or-text: arith is required for both target kinds (guide prose, not the sketch)
MATCH (f:Cell {kind: 'formula', arith: true})-[:READS {via: 'direct'}]->(x:Cell)
WHERE x.kind IN ['empty', 'label']
RETURN 'reads-blank-or-text' AS smell, f.id AS cell, 'medium' AS severity,
       {target: x.id, target_kind: x.kind} AS evidence;

// circular-reference
MATCH (c:Cell) WHERE c.scc IS NOT NULL
WITH c.scc AS cycle, c ORDER BY c.id
WITH cycle, collect(c.id) AS cells
RETURN 'circular-reference' AS smell, cells[0] AS cell, 'high' AS severity, {cells: cells} AS evidence;
```

**Why `range-stops-short` has two extra exclusions.** Measured against the guide's sketch, a workbook with a monthly block aggregated by year has `SUM(F5:F16)` followed directly by F17, which is a number of the same kind. The sketch flags every yearly total. The sibling exclusion removes the finding when a formula directly beside the aggregate (gap 0, any of four sides) reads a range covering the left-out cell. The `AVERAGE`-under-`SUM` exclusion removes a stacked pair of aggregates over one formula block. Both have Near_Misses in Smells_Golden. The Reinhart-Rogoff pattern is unaffected: the left-out cells (rows 45 to 49) are read by no neighbour of the `AVERAGE` cells, which read other columns.

**Open points to prove in the golden task, not to assume.** Relate must accept `UNION` of two statements with a map column, an undirected relationship pattern with a type alternation and a property filter (`-[:RIGHT|DOWN {gap: 0}]-`), `ORDER BY` before `collect`, and `NOT EXISTS { pattern }` with a bound variable. Relate ran map returns and `UNION` in a probe on 2026-12-10. If a form is refused, rewrite it and record the change in `docs/spike-notes.md`; if `UNION` is refused, the file holds two statements and `splitStatements` runs both.

### CLI: `cellar smells`

```text
cellar smells <store> [--only a,b] [--json]
```

- Table columns: `severity`, `smell`, `cell`, `evidence`. `evidence` is compact JSON on one line.
- `--only` accepts a comma list and may repeat. Unknown name: print `unknown smell "x"; known: ...` to stderr, exit 1.
- `--json`: `JSON.stringify(findings, null, 2)`, nothing else on stdout.
- No findings: `No smells found.` or `[]`.
- Missing store: `Error: store not found: <path>`, exit 1, nothing created (a read-only open never creates a store).

## Preflight pipeline

### Inputs and outputs

```ts
// src/core/preflight.ts
export type Edit =
  | { cell: string; formula: string; value?: undefined }
  | { cell: string; value: number | string | boolean; formula?: undefined };

export interface Warning {
  code: WarningCode; severity: Severity; cell: string; message: string;
  // code-specific, all optional:
  run?: string; plug?: string; value?: unknown; beside?: string;
  cells?: string[]; range?: string; target?: string; reason?: string;
}
export interface Suggestion { code: 'apply-to-run'; cells: string[] }
export interface PreflightReport {
  verdict: 'ok' | 'review' | 'block';
  changes: { cells: number; outputs: string[]; max_steps: number };
  warnings: Warning[];
  suggestions: Suggestion[];
  truncated?: boolean;
}
export async function preflight(runner: Runner, files: QueryFile[], edits: Edit[]): Promise<PreflightReport>;
```

`edit.formula` may start with `=`; the pipeline strips one leading `=` before tokenizing. Cell ids are `Sheet!A1`, split at the last `!`.

### Warning codes

| Code | Check | Severity | Blocks | Fields |
|---|---|---|---|---|
| `unknown-sheet` | 1 | high | yes | `cell`, `target` (the sheet) |
| `unknown-name` | 1 | high | yes | `cell`, `target` (the name) |
| `broken-reference` | 1 | high | yes | `cell` |
| `unknown-cell` | 1 | high | no | `cell` |
| `untraceable-reference` | 1 | medium | no | `cell`, `reason` |
| `formula-to-value` | 3 | high | no | `cell` |
| `plug-will-not-update` | 4 | high | no | `cell` (the plug), `value`, `beside` |
| `breaks-run` | 5 | high | no | `cell`, `run`, `cells` |
| `fixes-run` | 5 | info | no | `cell`, `run`, `cells` |
| `creates-cycle` | 6 | high | yes | `cell`, `cells` (the loop) |
| `range-shrinks` | 7 | high | no | `cell`, `range`, `cells` (stop being counted) |
| `range-grows` | 7 | medium | no | `cell`, `range`, `cells` (start being counted) |
| `reads-blank-or-text` | 8 | medium | no | `cell`, `target` |

`unknown-cell`, `untraceable-reference`, `fixes-run`, `range-shrinks` and `range-grows` are not in the guide's text; the severities are this spec's choice (open points 3 and 4 in the requirements).

### Steps

**0. Normalise.** Reject an Edit with both or neither of `formula` and `value`, more than 50 Edits, or an unparsable cell id (throws `PreflightInputError`; the CLI and MCP turn it into a message).

**World.** Two parameter-free reads build the Resolver's workbook description: `queries/preflight/world-sheets.cypher` returns `name`, `used_range` per Sheet (text `A1:D40`, parsed with the existing address helpers into `Bounds`), and `world-names.cypher` returns `name`, `scope`, `refers_to` per Name. They give `ResolverWorkbook = { sheets, names }`, and `createResolver` is used unchanged. A sheet whose `used_range` is null gets `usedRange: null`.

**1. Validate.** Per Edit:
1. Sheet not in the world: `unknown-sheet`, stop this Edit.
2. `cells-info.cypher` (`UNWIND $ids AS id MATCH (c:Cell {id: id}) RETURN c.id AS cell, c.kind AS kind, c.vtype AS vtype, c.value AS value, c.formula AS formula, c.r1c1 AS r1c1, c.arith AS arith`) for all Edit cells in one call. Cell missing and outside the sheet's used range: `unknown-cell`, stop this Edit. Missing but inside the used range: a blank cell, allowed.
3. For a formula Edit, tokenize and resolve with `resolver.resolveFormula(formula, sheet)`. The Resolver reports an undefined name, an unknown sheet and `#REF!` all as `broken-ref` and does not say which. The pipeline classifies each by looking at the tokens: an `operand-error` token starting `#REF!` gives `broken-reference`; an `operand-ref` token with a sheet qualifier that is not in the world gives `unknown-sheet`; any other `operand-ref` for which `resolveOperand` returns `broken-ref` gives `unknown-name` (the text is a name token, since it matched no address). Each such Edit stops here. Other Resolver reasons (`dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `name-expr`) give one `untraceable-reference` per reason and the Edit continues.

Edits that stop here are called *invalid*. They contribute no new reads and are left out of checks 4 to 8, but their cells still go into the blast radius.

**2. Blast radius.** `impactBfs(runner, editCells)` (multi-source). `D` is its set of dependents, `changed = D ∪ editCells`. `changes.cells = |changed|`, `changes.max_steps` is the largest step in `D` (0 when `D` is empty), and `changes.outputs` is the cells of `changed` with `is_output` true, sorted, first 50 (`impactBfs` already returns the flag for dependents; one `cells-readers` lookup, `UNWIND $ids ... RETURN id, NOT EXISTS {...} AS is_output`, covers Edit cells that are not dependents). Per-Edit dependent sets `D_e` for check 6 come from `impactBfs(runner, [e])`, run only for formula Edits.

**3. Formula to value.** A `value` Edit whose cell has `kind = 'formula'` gives `formula-to-value`.

**4. Plugs.** `queries/preflight/plugs.cypher` takes `$changed` and `$edited` (both id lists, chunked 2,000 per call) and returns `plug`, `value`, `beside`, `axis`:

```cypher
UNWIND $changed AS id
MATCH (d:Cell {id: id})-[:DOWN {gap: 0}]->(p:Cell {kind: 'input', vtype: 'n'})-[:DOWN {gap: 0}]->(q:Cell {kind: 'formula'})
WHERE q.r1c1 = d.r1c1 AND NOT p.id IN $edited
RETURN DISTINCT p.id AS plug, p.value AS value, d.id AS beside, 'col' AS axis
UNION ... // mirror: (q)-[:DOWN]->(p)-[:DOWN]->(d), then the two RIGHT versions with axis 'row'
```

`d` ranges over `changed` formula cells. A plug found from several `d` is reported once, with the alphabetically first `beside`. One `plug-will-not-update` per plug.

**5. Runs.** For each valid formula Edit on a cell that exists, with new form `n = toR1C1(formula, row, col)` and old form `o = stored r1c1`:
1. For each axis, `run-neighbours.cypher` (`UNWIND $frontier AS id MATCH (a:Cell {id: id})-[:DOWN|RIGHT {gap: 0}]-(b:Cell {kind: 'formula'}) RETURN a.id AS from, b.id AS cell, b.r1c1 AS r1c1, type(...) AS axis`) is called iteratively, one hop per call, to walk each side of the edited cell while `r1c1` equals the reference form. This is an iterative loop, not recursion. The walk gives the Run on that axis and its two end neighbours.
2. **Breaks:** `o` equals the Run form, the Run has 3 or more cells including the Edit cell, and `n ≠ o`. If every other Run member is also a formula Edit whose new form equals `n`, no warning (the whole run is being changed together). Otherwise `breaks-run` with `run` = `Sheet!first:last`, and `apply-to-run` listing the Run members that are not Edit cells.
3. **Fixes:** `o` differs from both neighbours on the axis, the two neighbours agree, and `n` equals their form. `fixes-run` with the same `run`.
4. The check runs on both axes; an axis where the cell is in no run gives nothing.

**6. Cycle.** For each valid formula Edit `e`, the new precedents `P_e` are the resolved cell refs plus the cells inside resolved ranges (as candidate ids built in TypeScript from `r0..r1`, `c0..c1`, filtered by `cells-info.cypher` so only existing cells remain; a name read contributes its target). Define a small graph `H` whose nodes are the formula Edit cells: there is an edge `e1 ⇒ e2` when some `p ∈ P_e2` satisfies `p = e1` or `p ∈ D_e1`. That says: after the batch, `e2` reads `e1` or something that depends on `e1`. A cycle in `H`, including a self-edge, gives one `creates-cycle` per cycle with the loop's cells (detected with an iterative strongly-connected-components pass; the Core's Tarjan helper is reused if it is reachable from `src/core`, otherwise a small iterative DFS). The check uses the stored graph for `D_e1` and the new formulas for the Edit cells' own reads, so a loop through two Edits in one batch is found. It does not remove the old reads of an Edit cell from `D`; that can only add a false cycle in the rare case that the new formula drops the read that created the dependency.

**7. Range bounds.** For each valid formula Edit on a cell with a stored formula, `stored-ranges.cypher` (`MATCH (c:Cell {id: $id})-[:READS]->(r:Range) RETURN r.id AS id, r.sheet AS sheet, r.r0 AS r0, r.c0 AS c0, r.r1 AS r1, r.c1 AS c1`) gives the old ranges. Each old range `S` is paired with the new range `N` on the same sheet that overlaps it and shares its columns (a column range) or its rows (a row range); with no such `N`, `S` is skipped. The cells in `S \ N` and `N \ S` are expanded to candidate ids, looked up with `cells-info.cypher`, and kept if `kind` is `input` or `formula`. `S \ N` non-empty gives `range-shrinks`; `N \ S` non-empty gives `range-grows`. Each list holds at most 50 ids; the Warning's message says how many more, and the report sets `truncated`. A range larger than 100,000 addresses is not expanded; the warning then carries `range` only.

**8. Blank or text reads.** For each valid formula Edit whose tokens satisfy `usesArithmetic`: each direct cell ref (not inside a range, not through a name) that is `empty` or `label` in `cells-info`, or missing from the Store, and not an Edit cell with a value or formula in this call, gives `reads-blank-or-text` with `target`.

**Verdict.** If any Warning code is in `{creates-cycle, broken-reference, unknown-name, unknown-sheet}`, `block`. Else if any Warning has severity `high`, `review`. Else `ok`. Warnings are sorted by severity, code, then cell and capped at 100 (`truncated: true` if cut). Suggestions are deduplicated by `code` and the sorted cell list.

**What preflight does not do.** It does not recalculate, does not write, and does not run `impact.cypher`. It does not evaluate whether the new value is sensible.

### CLI: `cellar preflight`

```text
cellar preflight <store> --cell <id> (--formula "=..." | --value <n>) [--json]
cellar preflight <store> --edits <path|-> [--json]
```

`--value` is parsed as a number; a non-number is an error. Default output is a readable summary: verdict on the first line, the `changes` line, one line per warning (`severity code cell message`), one line per suggestion. `--json` prints the report. Exit 0 for any produced report; exit 1 with a message to stderr for bad input or a missing store.

## MCP server

`src/mcp/server.ts` exports `createServer(runner: Runner, smellFiles: QueryFile[], preflightFiles: QueryFile[])` so the tool code is separate from the transport. `src/cli/mcp.ts` checks that the store path exists, builds a read-only `NodeRunner`, loads the query files, connects the server to `StdioServerTransport` and writes only protocol messages to stdout (logging uses `console.error`). The exact registration call follows the installed SDK version (`registerTool` with a zod shape, or `tool`); the task checks the version and reads its types.

### Tool schemas

```ts
// explain_cell
input:  { cell: z.string().describe('Cell id such as "P&L!C5"'),
          max_steps: z.number().int().min(1).max(50).default(6) }
output: { cell: string, kind: string, formula: string | null, value: unknown,
          row_label: string | null, col_label: string | null,
          derivation: string,
          precedents: { cell, kind, formula, value, steps, row_label, col_label }[],   // <= 100
          truncated: boolean }

// blast_radius
input:  { cells: z.array(z.string()).min(1).max(50) }
output: { dependents_count: number, outputs_count: number,
          outputs: string[],                                                              // <= 50
          dependents: { cell, formula, steps, is_output }[],                               // <= 50, nearest first
          truncated: boolean }

// find_smells
input:  { only: z.array(z.string()).optional(),
          min_severity: z.enum(['high','medium','low','info']).default('info') }
output: { findings: { smell, cell, severity, evidence }[],                                 // <= 100
          total: number, truncated: boolean }

// preflight_edit
input:  { edits: z.array(z.union([
            z.object({ cell: z.string(), formula: z.string() }),
            z.object({ cell: z.string(), value: z.union([z.number(), z.string(), z.boolean()]) }) ])).min(1).max(50) }
output: PreflightReport
```

Each handler returns the object as JSON text in `content` (and as `structuredContent` if the SDK version supports it). A thrown error becomes `{ isError: true, content: [{ type: 'text', text: message }] }`.

`explain_cell` calls `traceBfs(runner, cell, { maxSteps: max_steps + 1 })`; rows with `steps = max_steps + 1` are dropped and only set `truncated`. Its own fields come from the `cells-info` lookup plus `LABELLED_BY`. The `derivation` is built in TypeScript from stored values:
`<cell> [<row_label>, <col_label>] = <value>, from <formula>, where <label of p1> (<p1>) = <value>, ... and N more` over the step-1 precedents, at most 5 listed. Labels fall back to the cell id. Nothing is calculated.

### Tool descriptions (written to the agent)

- `explain_cell`: "Call this when the user asks why a cell has its value, or where a number comes from. Returns the cells it depends on, nearest first, with formulas, cached values and row and column labels. Cite the chain in your answer. Values are the ones Excel saved; Cellar does not recalculate."
- `blast_radius`: "Call this to find out what depends on a cell or a set of cells before you change them or when the user asks what an input affects. Returns how many cells depend on them, which of those are outputs that nothing else reads, and the nearest 50 dependents."
- `find_smells`: "Call this when asked to audit, review or check the workbook, and again after every edit you write. Returns formula smells with a cell and evidence. An empty result means Cellar found none of its six smell types; it does not mean the workbook is correct. Report anything new after an edit."
- `preflight_edit`: "Call this before every edit to this workbook, with every cell you intend to change. Verdict `block`: do not write the edit; explain why. Verdict `review`: show the warnings to the user, offer the apply-to-run suggestion if there is one, and ask before writing. Verdict `ok`: you may write. After you write the edit, re-import the workbook and call `find_smells`; report anything that is new. Cellar never writes to the workbook; you apply the edit yourself."

## `.mcp.json` and skill

```json
{
  "mcpServers": {
    "cellar": { "command": "node", "args": ["./dist/cli/index.js", "mcp", "./stores/lemonade.rl"] },
    "relate": { "command": "relate", "args": ["serve", "--mcp", "stdio", "--database", "./stores/lemonade.rl", "--read-only"] }
  }
}
```

The paths are relative to the repo root, where Claude Code starts project-scoped servers. `dist/` is built by `npm run build` and is not committed. The skill is the guide's template with `npx cellar import` replaced by `node dist/cli/index.js import`, and the contract spelled out once.

## Data models

### Smells_Golden layout (`samples/golden/smells.xlsx`)

One sheet per smell, so a finding's cell id says which smell is being tested. Cached values are written with each formula, as in the other golden workbooks. The exact cells are fixed in task 4 and the `expected.json` is written by hand from the list below. Each item is a Planted_Example (P) or a Near_Miss (N).

| Sheet | Contents |
|---|---|
| `Inconsistent` | Column: a run of 5 formulas `=A{r}*2`-style with the middle one pointing at the wrong row (P, DOWN). Row: a run of 5 formulas with the middle one different (P, RIGHT). Column whose last formula differs from the four above (N). Column of 3 where the middle differs from both neighbours and they differ from each other (N). |
| `Hardcoded` | Column of formulas with a typed number in the middle (P, DOWN). Row of formulas with a typed number in the middle (P, RIGHT). Opening balance: typed number above a run of formulas (N). Typed number between two formulas with different R1C1 forms (N). |
| `Ranges` | `SUM(A1:A5)` over A1:A7 data (P, stops-short). `SUM(B3:B7)` over B1:B7 data (P, starts-late). `SUM(C1:C5)` over exactly C1:C5 (N). `SUM(D1:D2)`, 2 rows, with D3 data (N). `SUM(E1:E5)` with E6 blank and E7 data (N). A `SUM` directly under its own range (N). Monthly block F1:F24 with yearly totals `SUM(F1:F12)` and `SUM(F13:F24)` in adjacent cells (N). A formula block G1:G5 with a `SUM` and an `AVERAGE` stacked under it (N). |
| `Constants` | `0.35` typed in three formulas (P). `0.5` typed in two formulas (N). `ROUND(x, 2)` in three formulas (N). |
| `BlankText` | `=A1*B1` with B1 blank (P, empty). `=A2+C2` with C2 a text label (P, label). `=SUM(B3)` with B3 blank (N). `=A4*B4` with both numbers (N). `=SUM(A1:B1)` over a blank (N, range). |
| `Cycles` | `A1 = B1 + 1`, `B1 = A1 + 1` (P). A column of 20 running totals `A{r} = A{r-1} + B{r}` (N). |

`smells.expected.json` has the usual graph counts, written by hand from this layout, and two new lists: `findings: [{smell, cell}]` for every P and `absentFindings: [{smell, cell}]` for every N. The golden Store test loads the workbook into an in-memory Store, runs `runSmells` with the real files, and compares the sorted `(smell, cell)` pairs with `findings` for equality and checks that no pair of `absentFindings` appears.

### Lemonade layout (for the manual task)

The manual task in `tasks.md` gives every cell. In short:

| Sheet | Layout |
|---|---|
| `Assumptions` | A1 title; rows 2 to 15: label in A, value in B. B2 growth, B3 price, B4 unit cost, B5 tax rate, B6 to B8 opening cups, B9 to B11 wages, rent, marketing, B12 delivery cost per cup, B13 to B15 utilities, insurance, other. |
| `Revenue` | Row 4 headers; rows 5 to 40 are 36 months. B to D units by product, E total units, F to H revenue by product, I total revenue. 288 formulas. |
| `Costs` | Rows 5 to 40. B cost of cups, C to H fixed costs, I total. 288 formulas. |
| `P&L` | Columns B to D are FY2025 to FY2027. Revenue lines 5 to 7, total 8, cost lines 13 to 19, total 20, profit before tax 22, tax 23, net profit 24. |
| `Summary` | Rows 4 to 8 and 10, columns B to D. |

About 640 formula cells. Five planted errors in `lemonade.xlsx`, none in `lemonade-clean.xlsx`.

## Error handling

- `UnknownSmellError`, `PreflightInputError`, `StoreNotFoundError` carry plain messages. CLI commands print `Error: <message>` to stderr and exit 1. MCP handlers turn them into tool errors.
- A `CellarRunnerError` from a query is printed with its `code`; the MCP server returns it as a tool error and keeps running.
- A query file that fails its header or column check stops the command with a message naming the file. This is a developer error and is caught by the golden test.
- Preflight never throws for a bad formula; it returns warnings. It throws only for malformed input.

## Testing

Per the brief, tests are limited to:

1. **Smells golden** (Requirement 11): `smells` is added to the lists in `test/golden/golden.test.ts` (graph comparison) and `test/golden/store.test.ts` (in-memory Store), and the Store test gains a findings comparison for workbooks whose `expected.json` has `findings`.
2. **Preflight** (Requirement 17): `test/preflight.test.ts`, one test per Warning code (13) and one per Verdict (3). Each builds a small workbook with SheetJS in the test, runs it through the Core pipeline into an in-memory Store, and calls `preflight` with the real preflight query files. The `ok` test uses an edit with no warnings; the `review` test uses a `formula-to-value` or a plug; the `block` test uses a cycle.

Everything else is checked by running the commands, as Cellar Core did for the gate: the demo-store check (Requirement 13), the MCP smoke run with an ad-hoc script that is deleted afterwards (initialize, list tools, one call per tool, run beside `relate serve --mcp`), and the manual agent check. The smoke result is recorded in `docs/spike-notes.md`.

## Correctness notes

These are design invariants, checked by the golden test, `tsc` or the manual runs, not by new tests.

1. Every smell returns exactly `smell, cell, severity, evidence`, checked by `runSmells` at run time.
2. Smells and preflight never write: the runner is opened read-only, and read-only opens cannot write.
3. A smell is silent on its Near_Misses (Smells_Golden) and on `lemonade-clean` (Requirement 13).
4. Preflight reports a plug only for a typed number beside a formula in the Changed_Set, never for the plug the user is editing.
5. Verdict depends only on the warning list: `block` iff a Blocking_Code is present, else `review` iff a high warning is present, else `ok`.
6. No tool in the MCP server writes, and none duplicates query logic from the CLI.
