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
