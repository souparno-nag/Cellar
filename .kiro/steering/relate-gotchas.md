---
inclusion: always
---

# Relate gotchas

- One writer per `.rl` store. A store cannot be opened, even read-only, while a writer holds it.
- Import runs in its own process and exits. Every later command opens with `Database.open(path, { readOnly: true })`.
- Read-only opens never create a store.
- Evaluation and corpus statistics use `Database.open(':memory:')`.
- The Node client has no close method. Do not rely on one.
- The browser build cannot open `.rl` files. It uses an in-memory store, has no explicit transactions (`BEGIN` is a syntax error), and was tested only in Chrome.
- In the browser, if a statement returns an error envelope, discard the instance and create a fresh `new RelateDb()`. If `isWasmTrap(err)` is true, the instance is dead.
- Write variable-length traversals as unbounded `+` under `ANY SHORTEST`. An explicit bound above 500 hops is refused.
- There is no graph-algorithm library. Compute cycles (SCC) and chain levels in TypeScript at import and store them as properties.
- Strip `null` properties in TypeScript before sending. Property values are strings, numbers, booleans, or lists of those.
- Load in `UNWIND $rows` batches of about 2,000, committing per batch. One commit's write-ahead-log record is capped at 64 MiB.
- Delete the partial `.rl` file if an import fails, so a store on disk is always complete.
- Errors are typed: `RelateError` carries `gqlStatus`, `code` and `retryable`.
- The whole graph is held in memory. Sample large corpora; do not load them into one store.
- Docs: https://relatedb.ai/docs/

## Local references

Read these before writing code that touches Relate. Once they exist, they take precedence over memory or guesses about the API.

- `docs/relate-agent-context.txt`: CLI command reference for the installed version
- `docs/relate/client-javascript.md`: Node binding (`@relate/relate`), for the runner, loader and Node spike
- `docs/relate/client-wasm.md`: browser build (`@relate/relate-wasm`), for the WASM spike
- `docs/relate/agent-safety.md`: read-only opens and safe mode
