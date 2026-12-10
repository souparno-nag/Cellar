# Answer_Key: demo workbooks

This file holds the build instructions for the three demo workbooks and the list of planted errors with the Finding each must produce.

The agent writes only this text. You build `lemonade-clean.xlsx`, `lemonade.xlsx` and `rr-style.xlsx` by hand in a spreadsheet application (Excel, LibreOffice Calc). The agent never creates, edits or generates these three files.

**If you deviate from any layout below, update this file to match your workbooks before the smell check in task 8 is run.**

General rules for every workbook:

- Save as `.xlsx` from the spreadsheet application, so that cached values exist. Cellar reads the cached result and never recalculates.
- "Filled down" means: type the formula in the first row given, then fill down so each row's references shift by relative addressing. `$` anchors stay as written.
- Formulas contain no numeric literal other than 0 and 1 in `lemonade-clean.xlsx`.

---

## 1. `samples/lemonade-clean.xlsx`

Five sheets, in this order, named exactly: `Assumptions`, `Revenue`, `Costs`, `P&L`, `Summary`.

### 1.1 Sheet `Assumptions` (typed values, no formulas)

| Cell | Value | Cell | Value |
|---|---|---|---|
| A1 | `Assumption` | B1 | `Value` |
| A2 | `Growth` | B2 | 0.05 |
| A3 | `Price` | B3 | 4.5 |
| A4 | `Unit cost` | B4 | 1.8 |
| A5 | `Tax rate` | B5 | 0.25 |
| A6 | `Opening units` | B6 | 1000 |
| A7 | `Iced tea share` | B7 | 0.5 |
| A8 | `Iced tea price` | B8 | 3.5 |

`Assumptions!B9` stays **blank**. Do not type anything in it, not even a space. Planted error 5 depends on this.

### 1.2 Sheet `Revenue` (36 months, rows 2 to 37)

Row 1 headers, columns A to F: `Month`, `Lemonade units`, `Lemonade revenue`, `Iced tea units`, `Iced tea revenue`, `Total revenue`.

Column A, rows 2 to 37: text labels `M01` to `M36` (`A2` = `M01`, `A37` = `M36`).

| Column | Row 2 | Rows 3 to 37 |
|---|---|---|
| B | `=Assumptions!$B$6` | `=B2*(1+Assumptions!$B$2)` in `B3`, filled down to `B37` (each row refers to the row above) |
| C | `=B2*Assumptions!$B$3` | filled down to `C37` |
| D | `=B2*Assumptions!$B$7` | filled down to `D37` |
| E | `=D2*Assumptions!$B$8` | filled down to `E37` |
| F | `=C2+E2` | filled down to `F37` |

Every formula in B to F runs from row 2 to row 37. That is 5 columns x 36 rows = 180 formula cells.

### 1.3 Sheet `Costs` (36 months, rows 2 to 37)

Row 1 headers, columns A to E: `Month`, `Cost of goods`, `Labour`, `Total costs`, `Tax provision`.

Column A, rows 2 to 37: text labels `M01` to `M36`.

| Column | Row 2 | Rows 3 to 37 |
|---|---|---|
| B | `=(Revenue!B2+Revenue!D2)*Assumptions!$B$4` | filled down to `B37` |
| C | typed number `1800` | typed number `1800` in every row (no formula) |
| D | `=B2+C2` | filled down to `D37` |
| E | `=(Revenue!F2-D2)*Assumptions!$B$5` | filled down to `E37` |

Formula columns B, D and E: 3 columns x 36 rows = 108 formula cells. Column C is typed values only.

### 1.4 Sheet `P&L`

Column A labels: `A1` = `Line`, `A2` = `Revenue`, `A3` = `Costs`, `A4` = `Operating profit`, `A5` blank, `A6` = `Tax`, `A7` = `Net profit`.

Row 1, columns B to D: the labels `2025`, `2026`, `2027` entered as **text** (format the cells as Text first, or prefix with an apostrophe).

| Cell | Formula |
|---|---|
| B2 | `=SUM(Revenue!F2:F13)` |
| C2 | `=SUM(Revenue!F14:F25)` |
| D2 | `=SUM(Revenue!F26:F37)` |
| B3 | `=SUM(Costs!D2:D13)` |
| C3 | `=SUM(Costs!D14:D25)` |
| D3 | `=SUM(Costs!D26:D37)` |
| B4 | `=B2-B3`, filled across to `D4` |
| B6 | `=B4*Assumptions!$B$5`, filled across to `D6` |
| B7 | `=B4-B6`, filled across to `D7` |

Row 5 stays blank. Formula cells: 3 + 3 + 3 + 3 + 3 = 15.

### 1.5 Sheet `Summary`

| Cell | Content |
|---|---|
| A1 | `Metric` |
| B1 | `Value` |
| A2 | `Total revenue` |
| B2 | `=SUM('P&L'!B2:D2)` |
| A3 | `Total net profit` |
| B3 | `=SUM('P&L'!B7:D7)` |
| A4 | `Net margin` |
| B4 | `=B3/B2` |
| A5 | `Average monthly revenue` |
| B5 | `=AVERAGE(Revenue!F2:F37)` |
| A6 | `Peak month revenue` |
| B6 | `=MAX(Revenue!F2:F37)` |

### 1.6 Check before saving

- Formula cell total is exactly **308**: 180 (`Revenue`) + 108 (`Costs`) + 15 (`P&L`) + 5 (`Summary`).
- No numeric literal inside any formula other than 0 and 1.
- `Assumptions!B9` is blank.
- Saved as `samples/lemonade-clean.xlsx` from the spreadsheet application (cached values present).

### 1.7 Expected result

**No Finding of any smell is expected on `lemonade-clean.xlsx`.**

---

## 2. `samples/lemonade.xlsx` (five planted errors)

1. Open `lemonade-clean.xlsx` and **save a copy** as `samples/lemonade.xlsx`. Never apply the errors to the clean file.
2. Apply the five errors below to `lemonade.xlsx` only.
3. Save as `.xlsx` from the spreadsheet application, so cached values exist.

| # | Edit in `lemonade.xlsx` | Expected Finding |
|---|---|---|
| 1 | `P&L!D2`: change `=SUM(Revenue!F26:F37)` to `=SUM(Revenue!F26:F34)` | `range-stops-short` on `P&L!D2`, with `Revenue!F35` left out |
| 2 | `Revenue!C20`: replace the formula with the typed number equal to its displayed value in `lemonade-clean.xlsx` | `hardcoded-in-formula-run` on `Revenue!C20` |
| 3 | `Revenue!E25`: change `=D25*Assumptions!$B$8` to `=D26*Assumptions!$B$8` | `inconsistent-formula` on `Revenue!E25` |
| 4 | `Costs!E2`, `Costs!E3`, `Costs!E4`, `P&L!B6`, `P&L!C6`, `P&L!D6`: replace `Assumptions!$B$5` with the typed number `0.25` | one `repeated-constant` Finding with `cell` `Costs!E2` and evidence listing all six cells |
| 5 | `Costs!B15`: change `...*Assumptions!$B$4` to `...*Assumptions!$B$9` | `reads-blank-or-text` on `Costs!B15` with target `Assumptions!B9`, and also `inconsistent-formula` on `Costs!B15` |

Exact formulas after each edit:

1. `P&L!D2` = `=SUM(Revenue!F26:F34)`
2. `Revenue!C20` = a typed number. Take it from the displayed value of `Revenue!C20` in the clean workbook (copy the cell and use paste-special values only, so the full-precision value is kept; the cell must no longer hold a formula).
3. `Revenue!E25` = `=D26*Assumptions!$B$8`
4. `Costs!E2` = `=(Revenue!F2-D2)*0.25`, `Costs!E3` = `=(Revenue!F3-D3)*0.25`, `Costs!E4` = `=(Revenue!F4-D4)*0.25`; `P&L!B6` = `=B4*0.25`, `P&L!C6` = `=C4*0.25`, `P&L!D6` = `=D4*0.25`
5. `Costs!B15` = `=(Revenue!B15+Revenue!D15)*Assumptions!$B$9`

Do not change any other cell. Keep `Costs!E5` onward and the other `P&L` cells as in the clean workbook.

### 2.1 Expected result

`cellar smells stores/lemonade.rl` reports every row of the table above:

- `range-stops-short` on `P&L!D2` (left out `Revenue!F35`)
- `hardcoded-in-formula-run` on `Revenue!C20`
- `inconsistent-formula` on `Revenue!E25`
- one `repeated-constant` on `Costs!E2`, evidence listing the six cells
- `reads-blank-or-text` on `Costs!B15` (target `Assumptions!B9`)
- `inconsistent-formula` on `Costs!B15`

---

## 3. `samples/rr-style.xlsx`

**This workbook is a synthetic reproduction of the published Reinhart-Rogoff averaging error pattern. It is not the authors' data.** Label it so on the sheet, for example with a note in `G1`: `Synthetic reproduction of the published error pattern; not the authors' data.`

One sheet named `Debt`. The numbers are typed values you invent; any plausible percentages work.

- Row 29 headers, columns A to E: `Country`, `Below 30%`, `30-60%`, `60-90%`, `Above 90%`.
- Rows 30 to 49: 20 country names in column A and typed numbers in columns B to E.
- The five countries `Australia`, `Austria`, `Belgium`, `Canada`, `Denmark` sit in rows 45 to 49 (in that order: `A45` = `Australia` ... `A49` = `Denmark`).
- Row 50 is **blank**.
- `A51` = `Average`.
- `B51` = `=AVERAGE(B30:B44)`, `C51` = `=AVERAGE(C30:C44)`, `D51` = `=AVERAGE(D30:D44)`, `E51` = `=AVERAGE(E30:E44)`.
- The label note (for example `G1`) is text only. The sheet contains no other formulas.

Save as `samples/rr-style.xlsx` from the spreadsheet application.

### 3.1 Expected result

`cellar smells stores/rr-style.rl` reports `range-stops-short` on `Debt!B51`, `Debt!C51`, `Debt!D51` and `Debt!E51`. Each Finding has `Debt!B45`, `Debt!C45`, `Debt!D45` and `Debt!E45` respectively as the first cell left out (row 45 is the first cell left out in each column).

---

## 4. Summary of expected results

| Workbook | Expected |
|---|---|
| `lemonade-clean.xlsx` | no Finding |
| `lemonade.xlsx` | the six Findings listed in 2.1 |
| `rr-style.xlsx` | `range-stops-short` on `Debt!B51`, `Debt!C51`, `Debt!D51`, `Debt!E51`, first cell left out in row 45 |
