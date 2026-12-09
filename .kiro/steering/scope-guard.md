---
inclusion: always
---

# Scope guard

- Build only what the current spec lists. Leave clean extension points for later specs, but do not implement them.
- The planned specs are: Core (parser, store, trace, impact), Analysis (smells, preflight, MCP), Surfaces (evaluation, browser, docs).
- Out of scope for the whole project: calculating formulas, writing edits back, macros, pivot tables, charts, conditional formatting, data validation, structured table references, 3D references, external links, INDIRECT and OFFSET targets, Google Sheets.
- When time is short, cut in this order and never cut the last item:
  1. Stretch items (`search_labels`, `cellar diff`, extension packaging, agent A/B)
  2. Smells v2
  3. The graph panel in the browser (keep grid highlighting)
  4. Hand-checked findings from 40 to 20, corpus from 50 to 15 workbooks
  5. The browser page entirely
  6. Never cut: parser correctness, trace and impact, six v1 smells, preflight, MCP, README, video
- Do not add tests beyond those the spec lists.
- Do not start unrequested refactors or extra features. Suggest them instead.
