# Submission checklist

Built from the Final checklist in `docs/build-guide.md`. Markers: `[x]` checked by the agent, `[ ] failed`, `[ ] manual` (owner only). Checked at commit `2f93c62` plus this file. The browser page shipped, so Requirement 12 and Manual task D apply.

Result: no item failed. Open items are manual.

## Repository

- [ ] manual: Repo public with topics `relate` and `relate-neo4j-hackathon`
  - Public: `curl -s https://api.github.com/repos/souparno-nag/Cellar` reports `"private": false`, `"visibility": "public"`.
  - Topics: `GET /repos/souparno-nag/Cellar/topics` returned an empty `names` list. Topics are Manual task C, so the item stays open.
- [x] checked: Licence file is MIT and `package.json` agrees
  - `test -f LICENSE` succeeded. First line: `MIT License`. `node -p "require('./package.json').license"` printed `MIT`.
- [x] checked: Stores committed; README says where they are and which mode
  - `git ls-files stores/` lists `stores/.gitkeep`, `budget.rl`, `edge-cases.rl`, `lemonade-clean.rl`, `lemonade.rl`, `rr-style.rl`.
  - `grep -c 'stores/' README.md` printed 7. `grep -c 'Mode: single file' README.md` printed 1. `grep -c 'npx cellar' README.md` printed 0.
- [x] checked: `scripts/smoke.sh` passes in a fresh clone
  - `git clone . "$(mktemp -d)/c"` then `bash scripts/smoke.sh` inside it exited 0. Last lines: `answer key matches: 6 findings`, `smoke test passed`. The clone holds committed files only.
- [x] checked: No Enron files or `data/` in git history
  - `git log --all --name-only --pretty=format: | sort -u | grep -E '^data/|\.xls$'` printed nothing (grep exit 1).
- [x] checked: No keys in the working tree or git history
  - Command (value-shaped patterns from the design): `git grep -InE '(sk-[A-Za-z0-9_-]{20,}|Bearer [A-Za-z0-9._-]{20,}|API_KEY[[:space:]]*[=:][[:space:]]*[^[:space:]]{8,})' -- . ':!package-lock.json'` for the working tree, and the same with `$(git rev-list --all)` for history (142 commits). Both printed nothing. A `grep -rInE` over untracked files, excluding `node_modules`, `.git` and `data`, also printed nothing.
  - Deviation from a bare string match: the specs, the build guide and `scripts/smoke.sh` name `API_KEY` as text, so a bare match would flag documentation. The patterns require a value-shaped string after the name.
- [x] checked: Every README link resolves
  - `curl -sIL -o /dev/null -w '%{http_code}'` returned 200 for `https://github.com/excelint/excelint`, `https://github.com/modelcontextprotocol/typescript-sdk`, `https://github.com/SheetJS/enron_xls`, `https://js.cytoscape.org/`, `https://relatedb.ai/docs/`, `https://sheetjs.com/`, `https://vite.dev/`.
  - Skipped: the owner placeholders `<!-- DEMO LINK -->` (README line 7) and `<!-- VIDEO LINK -->` (line 8).
- [x] checked: Relate logo and mascot unmodified; nothing implies Neo4j endorsement
  - `git ls-files | grep -iE 'logo|mascot|relate.*\.(png|svg|jpg)'` printed nothing, so the repo holds no logo or mascot file.
  - `grep -niE 'neo4j|endorse|official|partner' README.md` printed nothing.

## Owner items

- [ ] manual: Video under 2:00, own footage, plays logged out (Manual task B)
- [ ] manual: Demo link works in a fresh Chrome profile (Manual task D; needs Manual task C first)
- [ ] manual: Statement of Relate features, third-party tools and AI tools in the Devpost form (Manual task E). The README side exists (sections "How it uses Relate" and "Tools, data and AI use"), but the form is the owner's.
- [ ] manual: Submitted by Fri 22:00 IST; repo stays public until after 17 Dec (Manual task E)

## Manual tasks

Left unmarked on purpose. The agent does not tick these.

- [ ] Manual task A: label the hand-check sheet and report the three counts and the workbook count.
- [ ] Manual task B: record the video and the live Claude Code preflight demo; replace `<!-- VIDEO LINK -->`.
- [ ] Manual task C: add topics `relate` and `relate-neo4j-hackathon`, enable GitHub Pages with the Actions source; replace `<!-- DEMO LINK -->`.
- [ ] Manual task D: open the deployed page in a fresh Chrome profile, press "Try the demo workbook", confirm precedents highlight across sheets.
- [ ] Manual task E: fill in and submit the Devpost form by Friday 22:00 IST.
