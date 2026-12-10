---
name: cellar
description: Use when reading, auditing or editing Excel workbooks (.xlsx, .xls). Cellar turns a workbook into a dependency graph so you can explain why a cell has its value, check an edit before making it, and find structural problems.
---

# Cellar

Cellar reads a workbook into a graph of cells, ranges and names. It never recalculates formulas and never writes to a workbook.

Every Cellar command is written as `node dist/cli/index.js <command>`. Do not use `npx cellar`: it resolves to an unrelated package on the npm registry.

## 1. Import the workbook

```
node dist/cli/index.js import <file> -o stores/<name>.rl
```

Re-run the import after any change to the workbook. The store is a snapshot and does not follow the file.

## 2. Explain a value

To answer why a cell has its value, call the `explain_cell` tool with the cell id (for example `P&L!C5`). It returns the formula, the cached value and the cells it reads.

## 3. Check every edit first

Before any edit, call `preflight_edit` once with every cell you plan to change. Act on the verdict:

- `block`: do not write the edit. Tell the user what blocked it.
- `review`: show the user the Warnings, offer the `apply-to-run` suggestion, and ask before writing.
- Otherwise the edit may go ahead.

## 4. After writing

Cellar is read-only. You apply edits with your own tools. Then re-import the workbook and call `find_smells` to see whether the edit introduced a structural problem.

## Limits

Cellar checks structure, not business logic. No Findings does not mean the workbook is correct.
