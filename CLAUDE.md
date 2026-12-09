# Cellar
Spreadsheet formula graph on Relate, Neo4j's embedded graph database. Hackathon build; submit Fri 22:00 IST.
The full design is in docs/build-guide.md. Relate CLI reference: docs/relate-agent-context.txt.

## Rules
- TypeScript strict. src/core must not import Node APIs: it also runs in the browser worker.
- Every query lives in queries/ as a .cypher file with the header (name, title, why, severity, params).
- Smells return exactly four columns: smell, cell, severity, evidence.
- Always pass values as parameters; never build Cypher by string concatenation of values.
- npm test must pass before every commit.
- Commit after every meaningful change, with an imperative subject.
- Relate: one writer per store; a .rl cannot be opened while a writer holds it; open with
  Database.open(path, { readOnly: true }) for every read; WASM cannot open .rl and has no BEGIN;
  reachability = ANY SHORTEST with an unbounded + quantifier.
- Never commit API keys or anything under data/ (Enron files).
- Cellar never guesses a reference: if a reference cannot be resolved, flag the cell untraceable
  with a reason and create no READS to a guessed target.
- Cellar never recalculates formulas: keep the cached value saved in the workbook.
- Append to docs/ai-use.md after each milestone.

## Commands
npm test | npx cellar import samples/lemonade.xlsx -o stores/lemonade.rl | npx cellar smells stores/lemonade.rl
npm run eval -- --seed 42 | cd web && npx vite
