# AI use log

What the AI agent wrote and what the user changed, one entry per milestone checkpoint. This file becomes the Devpost AI-use statement.

## M0: Scaffold

**Agent wrote:**
- The TypeScript project: `package.json` (Node 18+, `build` and `test` scripts; commander, `@relate/relate`, SheetJS from the CDN tarball, Vitest, fast-check), a strict `tsconfig.json` and the Vitest config.
- The directory layout `src/core`, `src/cli`, `queries`, `samples`, `stores`, `test`, `docs`.
- `CLAUDE.md` from the build guide's template, with three added rules: commit after every meaningful change, never guess a reference, never recalculate formulas.
- `.gitignore` additions for `data/` and `spike.rl`, and the copy of the build guide at `docs/build-guide.md`.

**User changed:**
- Wrote the requirements, design and task plan the agent worked from, and chose the scope (M0 to M2).
- _Add any edits made to the scaffold here._

## M1: Parser, formula analysis, graph builder and golden tests

**Agent wrote:**
- The workbook parser (`src/core/parse.ts`): SheetJS read from bytes, cached values kept verbatim, shared and array formulas, defined names.
- The formula tokenizer and the reference resolver (`src/core/formula/tokenizer.ts`, `refs.ts`, `resolver.ts`): anchors, ranges, whole-column clipping, cross-sheet references, defined names, union arguments, and untraceable constructs with reason codes.
- The R1C1 normaliser and the constant ignore list (`src/core/formula/r1c1.ts`, `consts.ts`).
- Derived properties (`src/core/derive.ts`): DOWN/RIGHT neighbours, row and column labels, iterative Tarjan SCC and chain levels.
- The pure graph builder (`src/core/graph.ts`) and the shared types (`src/core/types.ts`).
- Nine golden workbooks with hand-written `expected.json` files (`scripts/make-golden.ts`, `samples/golden/`).
- Tests: the golden tests, Tokenizer, Resolver, R1C1 and SCC unit tests, and the fast-check property tests for Properties 2 to 8, 10 and 15.

**User changed:**
- _Add any edits made during M1 here._
