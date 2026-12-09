---
inclusion: always
---

# Product rules

These rules do not change between specs.

- Never guess a reference. If a construct cannot be traced (INDIRECT, OFFSET targets, 3D, external, table, spill), record it as `untraceable` with a reason code.
- Never recalculate formulas. `value` is the cached result Excel saved.
- Cellar is read-only. It never writes edits back to a workbook.
- `src/core/` imports no Node built-ins, so it runs in Node and in the browser.
- Cypher is always parameterised (`$id`, `$rows`). Never build queries by string concatenation with values.
- Always match nodes by label and id (`MATCH (b:Range {id: ...})`) so the constraint index is used.
- Every smell query returns the same columns: `smell`, `cell`, `severity`, `evidence`.
- Every `.cypher` file starts with the header (`name`, `title`, `why`, `severity`, `params`).
- Cell ids are readable strings such as `P&L!C5`.
- Tarjan's algorithm is iterative, never recursive.
- No GPL dependencies (for example HyperFormula's parser).
- No API keys. The project must run from a clean clone with no secrets.
- When this file and the build guide disagree, stop and ask.
