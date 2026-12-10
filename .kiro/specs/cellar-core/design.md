# Design Document

## Overview

Cellar Core turns an `.xlsx`/`.xls` workbook into a `GraphBatch` (nodes + relationships with stable ids), loads that batch into one Relate `.rl` file, and answers `trace` and `impact` questions by running named `.cypher` files against the store. This spec covers milestones M0–M2 only: scaffold and spikes, parser/formula/derive/graph-builder core, the Relate loader, and the `import`, `trace`, `impact`, `query` CLI commands.

The design follows the master build guide's Architecture, Graph model, Parsing workbooks, Loading into Relate, and Trace/impact sections directly; this document does not re-derive those decisions, it implements them. Where the guide gives a Cypher sketch or an algorithm, this design cites the guide section and states only what is specific to M0–M2 (interfaces, module boundaries, error handling, and the properties that must hold).

Everything downstream of this spec — smells, preflight, MCP, the browser app, evaluation — is out of scope, per `scope-guard` steering and the requirements' Introduction. `src/core` exposes only the extension points the requirements name (`GraphBatch`, `Runner`, the `queries/` files); nothing else is built ahead of need.

## Architecture

```mermaid
graph TD
  subgraph core["src/core (no Node built-ins)"]
    parse["parse.ts<br/>bytes -> Workbook_Model"]
    formula["formula.ts (tokenizer, resolver, r1c1.ts, refs.ts)"]
    derive["derive.ts<br/>neighbours, labels, SCC, level"]
    graph["graph.ts<br/>Workbook_Model + derived props -> GraphBatch"]
    runner["runner.ts<br/>Runner interface"]
  end
  subgraph cli["src/cli (Node 18+)"]
    noderunner["node-runner.ts<br/>Runner over @relate/relate"]
    loader["loader.ts<br/>GraphBatch -> .rl Store"]
    cmdimport["import.ts"]
    cmdtrace["trace.ts"]
    cmdimpact["impact.ts"]
    cmdquery["query.ts"]
    idx["index.ts (commander)"]
  end
  queries["queries/*.cypher<br/>schema, trace, impact"]
  store[(".rl Store<br/>one per workbook")]

  bytes["Workbook_File bytes"] --> parse --> formula --> derive --> graph --> batch["GraphBatch"]
  batch --> loader
  queries --> loader
  loader --> store
  noderunner --> store
  idx --> cmdimport --> loader
  idx --> cmdtrace --> noderunner
  idx --> cmdimpact --> noderunner
  idx --> cmdquery --> noderunner
  cmdtrace --> queries
  cmdimpact --> queries
```

**Boundary rule (Requirement 19, `product-rules` steering):** every file under `src/core` imports no Node built-in (`fs`, `path`, `node:*`, etc.) and no `@relate/*` package. `src/core` accepts bytes (`Uint8Array`/`ArrayBuffer`), never a file path. All file I/O and all Relate access live in `src/cli`. This is what lets the same `src/core` be reused by a future browser worker without modification (Requirement 19.3–19.4) — that reuse itself is not built in this spec.

**Process model (Requirement 13.6, `relate-gotchas` steering):** a `.rl` store cannot be opened at all, even read-only, while a writer holds it. `cellar import` therefore runs the whole parse → build → load pipeline in one process and exits; the Node Relate client has no close method, so process exit is how the writer lease is released. `trace`, `impact`, and `query` each open the store with `Database.open(path, { readOnly: true })` in their own process invocation and never write.

## Components and Interfaces

### Module layout

```text
cellar/
  src/
    core/
      parse.ts        # SheetJS read -> Workbook_Model
      formula/
        tokenizer.ts   # Requirement 5
        resolver.ts    # Requirement 6
        r1c1.ts        # Requirement 7 (R1C1 form)
        consts.ts      # Requirement 7 (constant ignore list)
        refs.ts         # shared reference types (CellRef, RangeRef, NameRef, Untraceable)
      derive.ts        # Requirement 8 (neighbours, labels, SCC, level)
      graph.ts         # Requirement 9 (GraphBatch builder)
      runner.ts        # Requirement 10 (Runner interface, shared types)
      types.ts         # Workbook_Model, GraphBatch, Stable_Id helpers shared across core
    cli/
      node-runner.ts   # Requirement 10 (Runner impl over @relate/relate)
      loader.ts        # Requirement 12 (GraphBatch -> .rl Store)
      import.ts         # Requirement 13
      trace.ts          # Requirement 14
      impact.ts         # Requirement 15
      query.ts          # Requirement 16
      bfs-fallback.ts   # Requirement 14.5 / 15.5 (only if the Timing_Check fails)
      index.ts          # commander wiring
  queries/
    schema.cypher       # Requirement 11.3
    trace.cypher         # Requirement 11.4
    impact.cypher         # Requirement 11.5
  scripts/
    make-golden.ts       # Requirement 17.1 (writes the 9 golden workbooks)
    spike-node.ts         # Requirement 2 (Node spike)
    time-check.ts         # Requirements 13.9, 14.4, 15.4 (Timing_Check)
    sample-formulas.ts    # Requirement 21 (formula sample for the manual gate)
    fetch-enron-gate.sh   # Requirement 22 (10 Enron files into data/enron/, not committed)
  web/
    spike.ts              # Requirement 3 (WASM spike page, out of scope beyond the spike)
  test/
    core/                 # tokenizer, resolver, r1c1, scc unit + property tests (Req 18)
    golden/                # golden-workbook comparison tests (Req 17)
    no-node-imports.test.ts  # Requirement 19.2 static check
  samples/                 # golden workbook .xlsx output (generated, not hand-edited)
  stores/                  # .rl stores for samples (M2 does not require committing demo workbooks)
  docs/
    spike-notes.md         # Requirement 2.5, 3.2, 14.5
    build-guide.md         # Requirement 1.6 (copy of the master build guide)
    ai-use.md              # Requirement 1.7 (AI-use log, one entry per checkpoint)
    relate-agent-context.txt  # Requirement 2.6 (output of `relate agent-context`)
    relate/                # Requirement 2.7 (Relate skill references: client-javascript, client-wasm, agent-safety)
  CLAUDE.md                # Requirement 1.3 (guide's template plus the commit rule)
```

This matches the guide's Repo layout, scoped down to M0–M2: no `web/` Vite app beyond the WASM spike, no `eval/`, no `.claude/skills/`.

### `Runner` interface (`src/core/runner.ts`)

```ts
export interface QueryRow {
  [column: string]: string | number | boolean | null | QueryRow[] | (string | number | boolean | null)[];
}

export interface Runner {
  run(cypher: string, params?: Record<string, unknown>): Promise<QueryRow[]>;
}
```

- Defined in `src/core` (Requirement 10.1) so that query-issuing code (future smells/preflight, and this spec's trace/impact commands) can be written against the interface without depending on `src/cli` or `@relate/relate`.
- The Node implementation, `NodeRunner` (`src/cli/node-runner.ts`), wraps `@relate/relate`: `Database.open(path, opts).connect()`, exposing `run(cypher, params)` as `conn.query(cypher, params)` wrapped in a `Promise`. It takes the `readOnly` flag in its constructor, defaulting to `true`; `import.ts` is the only caller that constructs it with `readOnly: false` (Requirement 10.3).
- `NodeRunner.run` never interpolates `params` into `cypher` text (Requirement 10.4) — it passes both straight to `conn.query`, and this is enforced by construction (the only call is `conn.query(cypher, params)`), by the `CLAUDE.md` rule that all Cypher values are parameters, and by code review. No dedicated test is added.
- On a thrown `RelateError`, `NodeRunner.run` catches it and rethrows a `CellarRunnerError` carrying `gqlStatus`, `code`, and `retryable` read off the original error (Requirement 10.5).

### `GraphBatch` type (`src/core/types.ts`)

```ts
export interface GraphBatch {
  workbook: WorkbookNodeRow;
  sheets: SheetNodeRow[];
  cells: CellNodeRow[];
  ranges: RangeNodeRow[];
  names: NameNodeRow[];
  consts: ConstNodeRow[];

  hasSheet: HasSheetRow[];
  hasCell: HasCellRow[];
  readsCell: ReadsRow[];       // target label Cell; includes via: 'direct' and via: 'name'
  readsRange: ReadsRow[];      // target label Range; includes via: 'range' and via: 'name'
  coversCell: CoversRow[];
  usesName: UsesNameRow[];     // Cell -> Name
  refersToCell: RefersToRow[]; // Name -> Cell
  refersToRange: RefersToRow[];// Name -> Range
  down: NeighbourRow[];
  right: NeighbourRow[];
  labelledBy: LabelledByRow[];
  usesConst: UsesConstRow[];
}
```

Every row type carries at minimum the `Stable_Id` fields needed by the loader to `MATCH ... {id: ...}` with the correct label (Requirement 12.4); relationship rows are **pre-split by target label** (`readsCell` vs `readsRange`, `refersToCell` vs `refersToRange`) rather than a single polymorphic array, because the loader must issue a separately-labelled `MATCH` per target type to use the id index (guide, "Loading into Relate" → Node loader; Requirement 9.2, 12.4).

**READS never targets a Name node.** A formula that reads a defined name gets a `USES_NAME` edge to the Name node, and a `READS {via: 'name'}` edge straight to the name's target, which lands in `readsCell` or `readsRange` (Requirement 9.6). This keeps trace and impact on `READS|COVERS` only, as the guide's Graph model requires. If `READS` pointed at the Name node, traversals would stop there and never reach the input cells.

**Import_Metadata is an input.** `buildGraphBatch` takes `{ sha256, importedAt, cellarVersion }` from its caller (Requirement 9.11). `src/cli/import.ts` computes `sha256` with `node:crypto`, reads the clock, and reads the version from `package.json`. Core can't do this itself: it may not import `node:crypto`, and Node 18 does not enable the global Web Crypto API by default. Keeping these values out of core also keeps the builder deterministic (Requirement 9.8). Golden tests pass fixed metadata and exclude these three properties from comparison (Requirement 17.10).

**Stable_Id formats** (Requirement 9.3, matches the guide's Graph model table exactly):

| Label | Stable_Id format | Example |
|---|---|---|
| `Workbook` | file base name | `lemonade.xlsx` |
| `Sheet` | sheet name | `P&L` |
| `Cell` | `Sheet!A1` | `P&L!C5` |
| `Range` | `Sheet!TopLeft:BottomRight` | `P&L!C2:C40` |
| `Name` | `name:Name`, or `name:Sheet!Name` when sheet-scoped | `name:TaxRate`, `name:Calc!Local` |
| `Const` | `const:Value` | `const:0.35` |

### Reference form → graph output mapping

This is the core of the Resolver (Requirement 6) and how it feeds the Graph_Builder (Requirement 9). Every row is a universal rule applied uniformly regardless of the specific formula.

| Reference form (Req) | Resolver output | Graph_Builder output | Untraceable reason |
|---|---|---|---|
| Cell, any `$` combination (6.1) | `CellRef { sheet, row, col, absolute: {row, col} }` | One `READS {via:'direct', absolute, cross_sheet}` edge Cell→Cell; creates `empty` Cell if target unpopulated (6.14) | — |
| Range `C2:C40` (6.2) | `RangeRef { sheet, r0,c0,r1,c1, rows, cols, size }` | One shared `Range` node (dedup by Stable_Id) + `READS {via:'range'}` Cell→Range + `COVERS` Range→each populated Cell inside (9.7) | — |
| Whole column/row `C:C`, `3:3` (6.3) | `RangeRef` clipped to sheet's used range, `whole_axis: true` | Same as Range, with `whole_axis: true` property on the Range node | — |
| Cross-sheet `Inputs!B2`, `'P&L 2001'!C2:C9` (6.4) | Cell/RangeRef resolved against the named sheet's own grid; `cross_sheet: true` | Same as Cell/Range above, `cross_sheet: true` on the `READS` edge | — |
| Defined name `TaxRate` → cell or range (6.5) | `NameRef { name, target: CellRef \| RangeRef }` resolved to the name's `refers_to` target | `USES_NAME` Cell→Name, `REFERS_TO` Name→target, plus `READS {via:'name'}` Cell→target Cell or Range, never Cell→Name (9.6) | — |
| Defined name → constant, e.g. `=0.18` (6.16) | `NameRef { name, target: null, constant: true }` | `USES_NAME` Cell→Name only. No `REFERS_TO`, no `READS` | — |
| Defined name → any other expression, e.g. `=Sheet1!$A$1*2` (6.17) | `NameRef { name, target: null }` | `USES_NAME` Cell→Name only. No `REFERS_TO`, no `READS` | `name-expr` |
| Union `SUM(A1:A5, C1:C5)` (6.6) | List of N independent Ref results, one per comma-separated part | One `READS`/`COVERS` set per part, exactly as if each part were its own single reference (9.5 dedup still applies across parts) | — |
| `INDIRECT(...)`, `OFFSET(...)` (6.7) | Static arguments recorded, no target resolved | No `READS` edge created for the dynamic part | `dynamic` |
| 3D reference `Jan:Dec!B2` (6.8) | No target resolved | No `READS` edge | `3d-ref` |
| External workbook `[1]Sheet1!A1` (6.9) | No target resolved | No `READS` edge | `external` |
| Structured table `Sales[Amount]` (6.10) | No target resolved | No `READS` edge | `table-ref` |
| Spill `A1#` (6.11) | No target resolved | No `READS` edge | `spill` |
| `#REF!` in place of a reference (6.12) | No target resolved | No `READS` edge | `broken-ref` |
| Any other unresolvable construct (6.13) | No target resolved | No `READS` edge, never a guessed target | reason recorded, never `null`/omitted |

Every untraceable row ends up in `Cell.reasons` (a list, since one formula can hit more than one construct) and increments the Workbook's untraceable-formula count (9.9) and the CLI's per-reason breakdown (13.4).

### `core/formula` internals

- **`tokenizer.ts`** (Requirement 5): a hand-written tokenizer (~200 lines per the guide), ported from the classic Excel tokenizer algorithm (MIT-licensed reference in openpyxl; no GPL dependency, Requirement 5.7). Produces a flat token list: `{ type: 'operand-ref'|'operand-number'|'operand-text'|'operand-bool'|'operand-error'|'function'|'operator'|'separator'|'paren', text, start, end }`. Quoted strings consume `""` as an escaped quote without ending the token (5.2); quoted sheet names consume `''` as an escaped apostrophe (5.3); bracketed text (`[1]Sheet1`, `Sales[Amount]`) is kept inside the enclosing operand token rather than split (5.5); commas/ampersands inside a string or quoted name are not separators/operators (5.6).
- **`refs.ts`**: shared `CellRef`/`RangeRef`/`NameRef`/`UntraceableReason` types used by resolver and graph builder.
- **`resolver.ts`** (Requirement 6): walks the token list, classifying each operand-ref token into one of the forms in the mapping table above. It needs the Workbook_Model's per-sheet used-range (for whole-column/row clipping, 6.3) and the defined-names table (for 6.5). Returns `{ reads: Ref[], untraceable: {reason: UntraceableReason}[] }` per formula.
- **`r1c1.ts`** (Requirement 7.1–7.3): given a formula's token list and its own cell address, rewrites every resolved cell/range reference as `R[dr]C[dc]` (relative, offset from own cell) or `R{row}C{col}` (absolute parts fixed), uppercases function names, and strips whitespace, producing one string. Two formulas that are structural copies (same relative shape, shifted by the same offset) always produce identical strings (7.2); structurally different formulas always differ (7.3).
- **`consts.ts`** (Requirement 7.4–7.6): the single ignore-list file — `{0, 1}` plus `{ROUND: [1], VLOOKUP: [2,3], INDEX: [1,2], MATCH: [2,3], LEFT: [1], MID: [1,2], RIGHT: [1], CHOOSE: [0]}` (argument positions, 0-indexed, that are counts/positions rather than data). `recordConstants(formula, tokens)` returns the filtered literal list for `Cell.consts`; `fns` is simply the uppercased, deduplicated function-token text (7.7).

### `core/derive.ts` (Requirement 8)

- **Neighbours** (8.1): for every populated cell, scan down/right in the sheet's populated-cell index (not a dense grid) to the next populated cell, recording `gap` (cells skipped) on the `DOWN` or `RIGHT` relationship. A cell with no populated cell in a direction gets no relationship in that direction. The gap is a relationship property only; Cell nodes carry no gap properties.
- **Labels** (8.2–8.3): for each number/formula cell, scan left (row label) and up (column label) through populated cells only, stopping at the first text (`label`-kind) cell, capped at 20 cells; no match within 20 means no label recorded for that direction.
- **SCC** (8.4–8.6): iterative Tarjan over the precedent graph (ranges expanded to covered cells), using an explicit stack of frames instead of recursion, so a 100,000-cell running-total column does not overflow the JS call stack (8.6). Components with size > 1, or a self-loop, get a shared `scc` id written onto every member cell (8.5).
- **Level** (8.7): topological order over the SCC-condensed graph (acyclic once cycles are condensed to one node each), `level[component] = 1 + max(level[precedent component])`, `0` for components with no formula precedents. Every cell in a component gets the component's level.

### `core/graph.ts` (Requirement 9)

Pure function `buildGraphBatch(model: WorkbookModel, derived: DerivedProps, meta: ImportMetadata): GraphBatch`, where `ImportMetadata = { sha256: string; importedAt: string; cellarVersion: string }`. Responsibilities:

- Assigns every node its Stable_Id (9.3).
- Classifies each `Cell.kind` as `formula` (has formula text), `input` (typed number/bool/date, no formula), `label` (typed text, no formula), or `empty` — and `empty` cells are created **only** as the target of a direct `READS`/`COVERS` from some formula, never pre-created for every blank cell in the used range (9.4).
- Dedupes `Range` nodes by Stable_Id: two formulas reading the literal same range text produce one `Range` node and two `READS` edges into it (9.7).
- Dedupes `READS` edges: a formula that references the same target more than once (`A1+A1`, or a union part that overlaps another part) produces exactly one `READS` edge per distinct target (9.5).
- Is a pure function of its inputs: calling it twice on model/derived data built from identical bytes, with the same `meta`, produces deep-equal output (9.8, 9.11) — no `Date.now()`, no random ids, no `Map`/`Set` iteration order leaking into array order (rows are sorted by Stable_Id before being returned).
- Sets `Workbook.cells`, `Workbook.formulas`, `Workbook.untraceable` from actual counted totals over the batch it just built, never from a separately tracked counter that could drift (9.9).

## Data Models

### Workbook_Model (`src/core/parse.ts` output)

```ts
interface WorkbookModel {
  fileName: string;
  sheets: SheetModel[];
  names: { name: string; scope: string | null; refersTo: string }[];
}
interface SheetModel {
  name: string;
  idx: number;
  usedRange: { r0: number; c0: number; r1: number; c1: number } | null;
  cells: ParsedCell[];   // populated cells only
}
interface ParsedCell {
  row: number; col: number; a1: string;
  sheetjsType: 'n' | 's' | 'b' | 'e' | 'd';
  value: string | number | boolean | null;   // cached value, verbatim; null if absent (4.7)
  formula: string | null;                     // formula text without leading '=', or null
  arrayRange: { r0: number; c0: number; r1: number; c1: number } | null; // array formula anchor's F range
}
```

`value` is copied verbatim from SheetJS's cached `v`/`w`, never computed (4.6). If a formula cell has no cached value, `value` is `null` and parsing continues (4.7) rather than throwing.

### GraphBatch node/relationship row shapes

Row shapes mirror the guide's Graph model table exactly (Cell: `sheet, a1, row, col, kind, vtype, value, text, formula, r1c1, fns, consts, level, scc, untraceable, reasons`; Range: `sheet, a1, r0, c0, r1, c1, rows, cols, size, whole_axis`; etc.) — see `src/core/types.ts` for the literal TypeScript interfaces, one per node/relationship listed in Requirement 9.1–9.2. Property values are restricted to string, number, boolean, or arrays of those (matches `relate-gotchas`); `null` properties are stripped by the loader, not by the builder, so the builder's output stays a faithful, inspectable model (Requirement 12.5 assigns null-stripping to the Loader, not the Graph_Builder).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The prework above found many testable acceptance criteria clustering around a smaller set of underlying guarantees (e.g. "resolver never guesses" applies identically to six different untraceable reason codes). The properties below consolidate those clusters per the Property Reflection step, so each property validates a distinct guarantee rather than repeating the same assertion per construct.

Test scope is restricted to golden tests (Req 17), unit tests for the Tokenizer, Resolver, R1C1 form and SCC (Req 18), and the static no-Node-imports check (Req 19.2). Each property therefore carries a **Verified by** line, and falls into one of two groups:

- **Tested properties** (fast-check, in `test/core/`): Properties 2, 3, 4, 5, 6 (resolver half), 7, 8, 10 and 15.
- **Design invariants** (no new test): Properties 1, 6 (graph half), 9, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21 and 22. These still bind the implementation. They are checked by the golden tests, by `tsc` type-checking, or by manual/scripted timing checks, as stated on each property.

### Property 1: Cached value is never recomputed

For any parsed cell with any SheetJS-reported type and any cached value (including absent), the Workbook_Model's `value` for that cell is byte-identical to the cached value SheetJS reported, and no arithmetic is ever performed on it.

**Validates: Requirements 4.6, 4.7**

**Verified by:** Design invariant. Verified by golden tests (cached values in `expected.json` for `basic` and `arrays`; a formula cell with no cached value is covered by a golden workbook cell written without a cached value). No new test.

### Property 2: Tokenizer round-trip and string-literal integrity

For any formula string composed of valid tokens (operands, operators, functions, quoted strings possibly containing `""` and embedded commas/ampersands, quoted sheet names possibly containing `''`, error literals, bracketed table/external references), concatenating the source text of the tokens the Tokenizer produces reconstructs the original formula exactly, and every generated string-literal or quoted-sheet-name span is emitted as a single operand token, never split at an internal comma, ampersand, or unescaped-looking character.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6**

**Verified by:** Tested property: `test/core/tokenizer.test.ts` (fast-check, 100 runs), plus the Req 18.1 examples. Also exercised by the `strings` golden workbook.

### Property 3: Cell reference resolution matches decoded address and anchors

For any generated cell address string with any combination of `$` on row and column, the Resolver's target `(row, col)` equals the address decoded independently (e.g. via SheetJS's own `decode_cell`), and the resolver's recorded `absolute.row`/`absolute.col` flags are true exactly where that address had a `$` on that part.

**Validates: Requirements 6.1**

**Verified by:** Tested property: `test/core/resolver.test.ts` (fast-check, 100 runs).

### Property 4: Range bounds, size and clipping are arithmetically correct

For any generated range address `(r0, c0, r1, c1)`, the Resolver's range target has `rows = r1 - r0 + 1`, `cols = c1 - c0 + 1`, `size = rows * cols`, and bounds matching the decoded address; for any generated whole-column/whole-row reference and a generated sheet used-range, the resolved range is clipped to the used range on the open axis and `whole_axis` is `true`.

**Validates: Requirements 6.2, 6.3**

**Verified by:** Tested property: `test/core/resolver.test.ts`. Also exercised by the `whole-column` golden workbook.

### Property 5: Cross-sheet references resolve on the named sheet regardless of name shape

For any generated sheet name (including names containing spaces, `&`, or an apostrophe) and any cell or range reference qualified with that sheet name, the Resolver targets that sheet and sets `cross_sheet` to true, independent of the sheet name's content.

**Validates: Requirements 6.4**

**Verified by:** Tested property: `test/core/resolver.test.ts`. Also exercised by the `cross-sheet` golden workbook.

### Property 6: Defined-name reads are equivalent to reading the name's target

For any generated defined name bound to a cell or range target, and any formula that references that name, the Resolver/Graph_Builder together produce a `USES_NAME` edge to the Name node, a `REFERS_TO` edge from the Name to its target, and exactly one `READS {via: 'name'}` edge from the formula's cell straight to that same target, never to the Name node. For a name bound to a constant, the only edge is `USES_NAME`, and the cell is not untraceable.

**Validates: Requirements 6.5, 6.16, 9.6**

**Verified by:** Resolver half (name resolves to its target) is a tested property in `test/core/resolver.test.ts`. The Graph_Builder half (`USES_NAME`, `REFERS_TO`, `READS {via:'name'}` edges) is a design invariant verified by the `names` golden workbook.

### Property 7: Union arguments resolve independently, one read per part

For any generated function call whose argument list is a comma-separated union of N independent reference parts, the Resolver produces N reference resolutions, each identical to resolving that part alone outside the union, and the Graph_Builder emits one `READS`/`COVERS` outcome per part.

**Validates: Requirements 6.6**

**Verified by:** Tested property: `test/core/resolver.test.ts`. Graph outcome per part is also checked by the `basic` golden workbook union case.

### Property 8: Untraceable constructs are classified correctly and never guessed

For any generated formula containing exactly one instance of a construct from `{INDIRECT, OFFSET} -> dynamic`, `3D-range -> 3d-ref`, `external-workbook-ref -> external`, `structured-table-ref -> table-ref`, `spill-ref -> spill`, `#REF! -> broken-ref`, `defined name bound to an expression -> name-expr`, the Resolver flags the cell untraceable with precisely that reason code, the `reasons` list contains that code, and no `READS` edge is created pointing at any target for that construct (no guessed cell or range is ever produced in its place).

**Validates: Requirements 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.17**

**Verified by:** Tested property: `test/core/resolver.test.ts`. Also exercised by the `untraceable` golden workbook (no guessed `READS` edges).

### Property 9: Formula pointing at a blank cell creates an `empty` Cell node

For any generated formula that directly references an address with no populated cell in the model, the resulting GraphBatch contains exactly one `Cell` node with `kind: 'empty'` at that Stable_Id, with a `READS` edge from the formula's cell to it.

**Validates: Requirements 6.14, 9.4**

**Verified by:** Design invariant. Verified by the `basic` golden workbook (a formula pointing at a blank cell yields one `empty` Cell and its `READS` edge). No new test.

### Property 10: R1C1 form is invariant under same-shape copying and distinguishes different shapes

For any formula and any row/column offset `(dr, dc)`, rewriting the formula as if copied by `(dr, dc)` to a new anchor cell (shifting every relative reference part by the same offset, leaving absolute parts fixed) produces an R1C1 form identical to the original formula's R1C1 form; and for any two formulas whose relative reference structure differs (different relative offsets to their own cell, or a different mix of absolute/relative parts), their R1C1 forms differ.

**Validates: Requirements 7.1, 7.2, 7.3**

**Verified by:** Tested property: `test/core/r1c1.test.ts` (fast-check, 100 runs), plus the Req 18.3 examples. Also exercised by the `anchors` golden workbook.

### Property 11: Constant recording matches the ignore list exactly

For any generated formula containing a numeric literal at a given function-argument position (or no function context at all), that literal appears in the cell's `consts` list if and only if its value is not `0` or `1` and its position is not listed as an excluded count/position argument for its enclosing function in the Constant_Ignore_List.

**Validates: Requirements 7.4, 7.5, 7.6**

**Verified by:** Design invariant. Verified by golden `expected.json` entries for `consts`/`USES_CONST` on the `basic` workbook, and by the single-file ignore list being the only source of exclusions (code review). No new test.

### Property 12: Function names are recorded uppercased and deduplicated

For any generated formula calling a set of functions in any mixed case, the cell's `fns` list equals the set of those function names uppercased, with no duplicates regardless of how many times a function is called.

**Validates: Requirements 7.7**

**Verified by:** Design invariant. Verified by golden `expected.json` entries for `fns` on the `basic` workbook. No new test.

### Property 13: DOWN/RIGHT neighbours and gaps match a reference linear scan

For any generated sheet layout of populated and empty addresses, the Deriver's `DOWN`/`RIGHT` relationships and their `gap` values for every populated cell equal those produced by a straightforward reference scan (walk forward one address at a time until a populated cell is found, counting skipped cells). A cell with no populated neighbour in a direction has no relationship in that direction.

**Validates: Requirements 8.1**

**Verified by:** Design invariant. Verified by golden `expected.json` `DOWN`/`RIGHT` edges and `gap` values in the `basic` workbook. No new test.

### Property 14: Row/column labels match a capped reference scan

For any generated sheet layout with a text cell placed at a random distance from a target number/formula cell, the Deriver finds that text cell as the row or column label if and only if the distance is at most 20 cells in that direction, matching a reference linear scan capped at 20.

**Validates: Requirements 8.2, 8.3**

**Verified by:** Design invariant. Verified by golden `expected.json` `LABELLED_BY` edges in the `basic` workbook. No new test.

### Property 15: Iterative SCC matches a reference SCC algorithm and never overflows

For any generated directed graph of cell-reads-cell edges (including self-loops, multi-node cycles, and acyclic graphs), the Deriver's iterative Tarjan implementation assigns the same grouping into strongly-connected components as a trusted reference SCC computation (implemented independently, e.g. by repeated reachability checks), and completes without throwing on a generated chain of at least 100,000 cells.

**Validates: Requirements 8.4, 8.5, 8.6**

**Verified by:** Tested property: `test/core/scc.test.ts` (fast-check, 100 runs, compared against an independent reference SCC), plus the Req 18.4 examples including the fixed 100,000-cell chain. Also exercised by the `cycle` golden workbook.

### Property 16: Level equals longest-path length from an input

For any generated DAG of cell dependencies (cycles pre-condensed to single nodes), the Deriver's `level` for each cell equals the length of the longest path from any cell with no formula precedents, computed by an independent reference longest-path algorithm over the same expanded (range-covered) precedent graph.

**Validates: Requirements 8.7**

**Verified by:** Design invariant. Verified by golden `expected.json` `level` values in the `basic` and `cycle` workbooks. No new test.

### Property 17: Every GraphBatch id matches its label's Stable_Id format

For any parsed workbook, every node row in the produced GraphBatch has an `id` matching its label's Stable_Id pattern (`Sheet!A1` for Cell, `Sheet!TopLeft:BottomRight` for Range, `name:Name` or `name:Sheet!Name` for Name, `const:Value` for Const, sheet name for Sheet, file base name for Workbook).

**Validates: Requirements 9.3**

**Verified by:** Design invariant. Verified by the id values in every golden `expected.json`, and by `tsc` through the typed id helpers in `types.ts`. No new test.

### Property 18: READS and Range nodes are deduplicated by target

For any formula that references the same cell/range target more than once (directly, or across parts of a union), the GraphBatch contains exactly one `READS` edge from that formula's cell to that target; for any two formulas that reference the literal same range text, the GraphBatch contains exactly one `Range` node for that range, shared by both formulas' `READS` edges.

**Validates: Requirements 9.5, 9.7**

**Verified by:** Design invariant. Verified by golden `expected.json` relationship and node counts (`basic`, `whole-column`). No new test.

### Property 19: GraphBatch construction is deterministic

For any workbook bytes and any Import_Metadata, building the GraphBatch twice from byte-identical input with the same metadata produces deep-equal output, including row order.

**Validates: Requirements 9.8, 9.11**

**Verified by:** Design invariant. Held by construction (no clock, random ids, or unsorted `Map`/`Set` iteration; rows sorted by Stable_Id). Golden comparisons are exact, so any nondeterminism surfaces as a golden failure. No new test.

### Property 20: Workbook counts reflect the batch's actual contents

For any built GraphBatch, the `Workbook` node's `cells`, `formulas`, and `untraceable` counts equal the number of `Cell` rows, the number of `Cell` rows with `kind: 'formula'`, and the number of `Cell` rows with a non-empty `reasons` list, respectively, counted directly from the batch's own `cells` array.

**Validates: Requirements 9.9**

**Verified by:** Design invariant. Verified by the `Workbook` node counts in each golden `expected.json`. No new test.

### Property 21: Null properties are stripped and types are restricted before load

For any generated property bag containing a mix of `null`, `undefined`-equivalent, string, number, boolean, and array-of-those values, the Loader's row-sanitizing step removes every key whose value is `null`, and passes through every key whose value is a string, number, boolean, or array of those unchanged.

**Validates: Requirements 12.5**

**Verified by:** Design invariant. Verified by `tsc` (row property types are restricted to string, number, boolean, and arrays of those) and by every golden workbook loading into an in-memory Store without a null-value error. No new test.

### Property 22: Row batching covers all rows, in order, within the size cap

For any generated array of rows and any array of length N, chunking it for `UNWIND $rows` loading produces chunks of at most 2,000 rows each, whose concatenation (in chunk order) equals the original array exactly.

**Validates: Requirements 12.3**

**Verified by:** Design invariant. Verified by golden workbooks loading completely (row counts in `expected.json` match the Store). Batch size is a constant in `loader.ts`. No new test.

## Error Handling

| Stage | Failure | Behavior |
|---|---|---|
| Parse | Workbook bytes unreadable (corrupt, wrong format) | `Parser` throws an error naming the file and the underlying cause (Req 4.8); `import.ts` catches it, prints `parse` as the failed stage, does not print counts, exits non-zero, writes no `.rl` file (Req 13.5, 13.8) |
| Parse/Build | Any construct the Resolver cannot resolve | Never thrown as an error — recorded as `untraceable` with a reason on that cell (Req 6.13); import succeeds, the reason shows up in the printed breakdown |
| Build | Unexpected internal error (e.g. a defect) | `import.ts` catches it, reports `build` as the failed stage, same non-zero/no-partial-file behavior |
| Load | Any Relate statement fails mid-batch (schema, node batch, or relationship batch) | `Loader` deletes the entire partial `.rl` output file (all previously committed batches included), reports `load` as the failed stage (Req 12.7, 13.5, 13.8); no rollback of individual committed batches is attempted — deleting the file is the recovery |
| Load | Output path already has a file before import starts | `Loader` deletes it first, then writes fresh (Req 12.6) |
| CLI | Input file missing/unreadable at invocation | `import.ts` prints an error naming the file, exits non-zero, creates no `.rl` (Req 13.7) — this is checked before the Parser is even invoked |
| CLI | `trace`/`impact` given a cell id not present in the store | Query returns zero rows for a nonexistent id; the command explicitly checks existence first (`MATCH (c:Cell {id:$id}) RETURN c.id` in `trace.cypher`/`impact.cypher`'s own precondition) and prints an error naming the id, non-zero exit (Req 14.3, 15.3) |
| CLI | `query` given a write statement | Relate itself rejects the write against a read-only connection; `query.ts` surfaces Relate's error text unchanged and exits non-zero, store is unchanged (Req 16.2) |
| CLI | `query`/`trace`/`impact` given a store path that does not exist | `Database.open` fails; the command prints an error naming the path, exits non-zero, creates no file (Req 16.3) |
| Runner | `@relate/relate` throws a `RelateError` | `NodeRunner` rethrows a `CellarRunnerError` with `gqlStatus`, `code`, `retryable` copied from the original (Req 10.5); callers (commands) catch this type specifically to format CLI error output |
| Trace/Impact perf | The Timing_Check shows `ANY SHORTEST` over 1 s or refused on the ~10k-cell workbook | Decided once, not at run time. `trace` and `impact` switch to the TypeScript BFS implementation (`bfs-fallback.ts`): one hop per query, `UNWIND $frontier AS id MATCH (:Cell {id:id})<-[:READS|COVERS]-(n) RETURN DISTINCT n.id, labels(n)` (reversed direction for trace), accumulating visited ids and step counts until the frontier is empty. The measurement and choice go in `docs/spike-notes.md`. If the Timing_Check passes, `bfs-fallback.ts` is not written (Req 14.5, 15.5) |
| Parse | A defined name refers to an expression rather than a cell, range or constant | Not an error. The cell gets reason `name-expr` and only a `USES_NAME` edge (Req 6.17) |

## Testing Strategy

Per `testing` steering, the only tests in this spec are: golden-workbook tests (Req 17), unit tests for the Tokenizer, Resolver, R1C1 form and SCC (Req 18), and the static no-Node-imports check (Req 19.2). Nothing else gets a new test: no CLI/loader integration tests, no Graph_Builder or Deriver (neighbours, labels, level) tests, no Loader sanitizing tests, no Runner tests, no Parser tests.

**Unit and property tests** (`test/core/`), using **fast-check** (property-based testing library for TypeScript/JavaScript) at a minimum of 100 runs per property. Each tested property is implemented as a single property-based test:

- `tokenizer.test.ts`: Property 2, plus the explicit Requirement 18.1 examples (one quoted string with `""`, one quoted sheet name with `''`, one error literal, one bracketed external/table reference).
- `resolver.test.ts`: Properties 3, 4, 5, 6 (resolver half), 7 and 8, plus one explicit example per reference form named in Requirement 18.2.
- `r1c1.test.ts`: Property 10, plus the explicit Requirement 18.3 examples (two copied formulas, one differing formula).
- `scc.test.ts`: Property 15, plus the explicit Requirement 18.4 examples (self-read, two-cell cycle, acyclic chain, and a generated chain of at least 100,000 cells for the stack-safety example, run once rather than under the generic property loop since it is an expensive fixed scenario).

Each property test is tagged with a comment referencing its design property, e.g.:

```ts
// Feature: cellar-core, Property 10: R1C1 form is invariant under same-shape copying
// and distinguishes different shapes
test.prop([arbFormulaWithOffset()], { numRuns: 100 })('r1c1 invariant under copy', ...)
```

**Golden-workbook tests** (`test/golden/`): `scripts/make-golden.ts` writes the nine workbooks (`basic`, `cross-sheet`, `names`, `anchors`, `whole-column`, `strings`, `untraceable`, `arrays`, `cycle`) plus their `expected.json` (Req 17.1-17.2). `test/golden/golden.test.ts` builds each into an in-memory `GraphBatch`, loads it into a `Database.open(':memory:')` store, and compares node counts, relationship counts, and the specific edges and properties Requirements 17.4-17.7 call out. This is also where `trace.cypher` and `impact.cypher` are proven correct (Req 11.8) before the CLI trusts them. The golden `expected.json` files are the verification vehicle for the design invariants listed in the Correctness Properties section (parse values, empty cells, consts/fns, neighbours, labels, level, Stable_Ids, dedup, determinism, counts, and loader sanitizing/batching); they therefore include those properties on the `basic` workbook in addition to what Requirements 17.4-17.7 name. The `names` workbook covers a name bound to a cell, one bound to a range and one bound to a constant (Req 17.9). Golden tests pass fixed Import_Metadata and exclude `sha256`, `imported_at` and `cellar_version` from comparison (Req 17.10).

**Order:** `scripts/make-golden.ts` and every `expected.json` are written right after the core types and before the Parser (Req 17.11). The expected counts and edges are worked out by hand from this design, so the parser is built against fixed targets rather than having its output copied into the expectations.

**Known gap:** SheetJS writes each formula separately and does not produce shared formulas, so the golden workbooks do not exercise Requirement 4.4. Shared formulas are checked only by the real workbooks in the Requirement 20 gate.

**Static check:**

- `test/no-node-imports.test.ts`: walks `src/core` and fails if any file imports a Node built-in or `@relate/*` (Req 19.1-19.2). Requirement 19.5: extension points are verified by `tsc`, not by a separate test.

**Verified without new tests:**

- *CLI timing targets* (Req 13.9, 14.4, 15.4): checked by `scripts/time-check.ts` (the Timing_Check) on a generated ~10k-cell workbook, run as soon as `import`, `trace` and `impact` exist, and again during Requirement 20's manual gate. They are not automated assertions, since CI timing thresholds are flaky. The BFS fallback (Req 14.5, 15.5) is built only if the Timing_Check fails.
- *Formula sample* (Req 21): `scripts/sample-formulas.ts` is a manual aid for the gate and has no test.
- *CLI behaviours* (import stages and exit codes, trace/impact missing-id errors, read-only `query`, missing store path, loader ordering and delete-on-failure): verified by running the commands by hand during the Req 20 gate and by the golden tests' use of the Loader. No integration test files are written.
- *Runner behaviours* (Req 10.3-10.5): verified by `tsc` against the `Runner` interface and by code structure (`readOnly` defaults to `true`; parameters are passed straight to `conn.query`).
- *Spikes* (Req 2, 3): one-off scripts whose outcome is recorded in `docs/spike-notes.md`, not wrapped in Vitest.

**Not tested by this spec** (per scope guard): smells, preflight, MCP tools, the browser worker/page beyond the WASM spike script itself, evaluation/injection, Enron corpus stats, README/video. Requirement 20's manual gate on five real workbooks is explicitly a user task; the agent does not mark it complete and does not attempt to automate it.
