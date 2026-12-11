# Cellar

**Every number traced. Every edit checked.**

Cellar turns an Excel workbook into a formula graph in Relate. Trace any number to its inputs, see what an edit will break, and catch silent errors.

- Live demo: https://souparno-nag.github.io/Cellar/ (Chrome)
- Video: https://youtu.be/fIKOu4QhORM

## Use case

A spreadsheet error can sit unseen for years. The Reinhart-Rogoff austerity paper had an average that stopped short of the last rows. Cellar reads a workbook and offers four verbs: `trace` (what feeds this cell), `impact` (what depends on it), `smells` (six kinds of silent formula error) and `preflight` (what a proposed edit would change, before anyone makes it). It is read-only. It never recalculates and never writes to a workbook.

## How it uses Relate

`Mode: single file`. Each workbook becomes one `.rl` store that travels with it and opens with one flag. Import writes and checkpoints it once; every other command opens it read-only.

Graph model. Nodes: Cell, Range, Sheet, Name, Const. Relationships: READS, COVERS, DOWN, RIGHT, LABELLED_BY, USES_CONST.

Relate features used:

- Node binding `@relate/relate` for the CLI and MCP server, WASM build `@relate/relate-wasm` for the browser.
- Unique-id constraints and indexes, so every query matches by label and id.
- `EXISTS` subqueries and `UNION ALL` in the smell queries.
- `relate serve --mcp stdio --read-only` (see `.mcp.json`) and `relate query`.

`trace`, `impact`, preflight and the MCP tools use a TypeScript breadth-first search over one-hop queries. We benchmarked Relate's `ANY SHORTEST` first. On a 2,500-step chain it took 24 s, against 0.76 s for the search, so we rejected it and do not rely on it.

## Setup and run

Needs Node 18 or later. No API key is needed.

```
npm install
npm run build
node dist/cli/index.js import samples/lemonade.xlsx -o stores/lemonade.rl
node dist/cli/index.js smells stores/lemonade.rl
node dist/cli/index.js trace stores/lemonade.rl 'Summary!B2'
node dist/cli/index.js preflight stores/lemonade.rl --cell Assumptions!B3 --value 5
relate query stores/lemonade.rl 'MATCH (c:Cell) RETURN count(c)'
```

`import` writes and checkpoints the store. Every other command opens it read-only. `node dist/cli/index.js mcp stores/lemonade.rl` starts the MCP server. The browser page (Chrome only) is at the demo link above. To run it locally, use `npm run web:copy-engine` then `npm run web:dev`. GitHub Actions publishes it to GitHub Pages on every push to `main`. `bash scripts/smoke.sh` checks a clean clone end to end.

## Where the data lives

| Path | Holds |
|---|---|
| `samples/` | Demo and golden workbooks, and `lemonade.errors.md` (the answer key) |
| `stores/` | Five committed `.rl` stores |
| `eval/results/` | `injection.json`, `injection.md`, `corpus.json` |
| `docs/enron-corpus-files.txt` | Hashes of the Enron sample |
| `scripts/fetch-enron-corpus.sh` | Fetches that sample into `data/` (not committed) |

## Results

Smells on `lemonade.xlsx`: all six planted errors found, with no finding on the clean copy.

Error injection (seed 42, 14 base workbooks, 998 mutants). Each mutant is a clean workbook with one planted error. Recall is the share Cellar detects; precision is the share of new findings that sit on the planted error.

| Error type | Mutants | Detected | Recall | Precision of new findings |
| --- | --- | --- | --- | --- |
| Range stops short | 142 | 47 | 33.1% | 68.6% |
| Hard-coded value in a formula run | 226 | 226 | 100.0% | 93.4% |
| Inconsistent formula | 186 | 175 | 94.1% | 100.0% |
| Repeated constant | 70 | 70 | 100.0% | 63.2% |
| Reads blank or text | 162 | 162 | 100.0% | 100.0% |
| Circular reference | 212 | 212 | 100.0% | 100.0% |

The low recall for range stops short is a real result and was not tuned away.

Enron corpus: 49 workbooks imported, 1 failed. Parse_Coverage is 99.17%. Share of workbooks with at least one finding: repeated constant 59.2%, range stops short 28.6%, reads blank or text 22.4%, inconsistent formula 18.4%, hard-coded value 10.2%, circular reference 0%. Nine of the 49 have no formulas.

Hand-checked: 40 random findings on 7 Enron workbooks: 1 real problem, 31 deliberate, 8 Cellar mistakes. Labelled by the AI agent, not by hand. Most findings are blank reads in filled-down templates; the mistakes were numbers stored as text and a `*-1` sign flip, both since fixed, which removes 7 of the 8.

Speed: `import` takes 0.39 s on a small workbook and 2.49 s on a 7,202-cell one. On that workbook `trace` takes 237 ms and `impact` 190 ms. Across the corpus, median import is 118 ms and the slowest is 1,950 ms.

## Limitations

- No recalculation. `value` is the result Excel saved.
- Untraceable constructs are recorded with a reason code, never guessed: `dynamic`, `3d-ref`, `external`, `table-ref`, `spill`, `broken-ref`, `name-expr`.
- Links to other workbooks in `.xls` files are tagged `broken-ref`, not `external`.
- The browser page is tested in Chrome only and refuses workbooks above 50,000 formula cells.

## Tools, data and AI use

Tools: [Relate](https://relatedb.ai/docs/), [SheetJS](https://sheetjs.com/), the [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Vite](https://vite.dev/), [Cytoscape.js](https://js.cytoscape.org/).

Data and prior work: the Enron spreadsheets by Hermans and Murphy-Hill ([corpus](https://github.com/SheetJS/enron_xls)); the smell catalogue of Hermans, Pinzger and van Deursen; [ExceLint](https://github.com/excelint/excelint). Enron data appears here only as aggregate numbers.

AI use: an AI coding agent wrote the parser, loader, CLI, queries, evaluation and this README from specs the author wrote. The author built the demo workbooks by hand, chose scope, accepted the checks, and owns the hand-check labels. Every milestone is logged in `docs/ai-use.md`, with what the agent wrote and what the author changed.

## License

MIT
