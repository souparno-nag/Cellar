---
inclusion: fileMatch
fileMatchPattern: '{samples,eval,data,stores}/**'
---

# Demo and corpus data

- Do not commit Enron files. `data/enron/` is in `.gitignore`.
- Commit the fetch script, the list of file hashes, and the aggregate statistics (`eval/results/*.json`).
- The Enron data contained personal information. Do not show cell contents in the README, video or docs beyond formulas and labels that have been checked.
- Workbooks in `samples/` are authored by the project and licensed CC0.
- Commit the `.rl` store for each sample workbook in `stores/`.
- Demo workbooks need cached values. If cells show blank, open and save the file once in a spreadsheet app.
- Do not compare corpus finding rates with the published 24% Excel-error figure. They measure different things.
- Old `.xls` files that yield no formulas: convert with `soffice --headless --convert-to xlsx`, or drop the file and say so.
