// Graph builder: WorkbookModel + derived properties + import metadata -> GraphBatch.
// Pure and deterministic: rows are sorted by Stable_Id. No Node built-ins and no
// @relate/* imports allowed here.

import { deriveGraphProps, deriveNeighbours } from './derive.js';
import type { GraphProps, NeighbourDerived } from './derive.js';
import { hasInfixArithmetic } from './formula/arith.js';
import { recordConstants, recordFunctions } from './formula/consts.js';
import { toR1C1 } from './formula/r1c1.js';
import type { CellRef, RangeRef } from './formula/refs.js';
import { createResolver } from './formula/resolver.js';
import { tokenize } from './formula/tokenizer.js';
import type {
  CellKind,
  CellNodeRow,
  ConstNodeRow,
  CoversRow,
  GraphBatch,
  HasCellRow,
  HasSheetRow,
  ImportMetadata,
  NameNodeRow,
  ParsedCell,
  RangeNodeRow,
  ReadsRow,
  ReadsVia,
  RefersToRow,
  SheetNodeRow,
  UntraceableReason,
  UsesConstRow,
  UsesNameRow,
  WorkbookModel,
} from './types.js';
import { a1Address, cellId, constId, nameId, rangeId, sheetId, workbookId } from './types.js';

// ---------- Analysis (resolution of every formula) ----------

interface Target {
  ref: CellRef | RangeRef;
  via: ReadsVia;
}

interface FormulaAnalysis {
  cell: ParsedCell;
  sheet: string;
  id: string;
  /** Distinct targets, one per target id, in source order. */
  targets: Target[];
  /** Distinct Name ids used by the formula. */
  names: string[];
  reasons: UntraceableReason[];
  r1c1: string;
  fns: string[];
  consts: number[];
  arith: boolean;
}

interface Analysis {
  formulas: FormulaAnalysis[];
  /** Non-anchor array cells and the anchor they read. */
  arrayReads: { from: string; to: string; sheet: string; anchor: { row: number; col: number } }[];
  /** Blank addresses read directly by a formula. */
  empties: Map<string, { sheet: string; row: number; col: number }>;
  /** Name id -> resolved target of the name's `refers_to`, when it is a cell or range. */
  nameTargets: Map<string, CellRef | RangeRef>;
}

/** Derived data consumed by `buildGraphBatch`; compute it with `deriveAll`. */
export interface DerivedProps {
  neighbours: NeighbourDerived;
  /** Keyed by Cell id; covers populated cells and directly read empty cells. */
  graphProps: Map<string, GraphProps>;
  analysis: Analysis;
}

function targetId(ref: CellRef | RangeRef): string {
  return ref.kind === 'cell'
    ? cellId(ref.sheet, ref.row, ref.col)
    : rangeId(ref.sheet, ref.r0, ref.c0, ref.r1, ref.c1);
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function analyse(model: WorkbookModel): Analysis {
  const resolver = createResolver(model);
  const populated = new Set<string>();
  for (const sh of model.sheets) for (const c of sh.cells) populated.add(cellId(sh.name, c.row, c.col));

  const out: Analysis = { formulas: [], arrayReads: [], empties: new Map(), nameTargets: new Map() };
  const firstSheet = model.sheets[0]?.name ?? '';

  for (const sh of model.sheets) {
    for (const c of sh.cells) {
      const id = cellId(sh.name, c.row, c.col);
      if (c.formula === null) {
        if (c.arrayAnchor) {
          out.arrayReads.push({
            from: id,
            to: cellId(sh.name, c.arrayAnchor.row, c.arrayAnchor.col),
            sheet: sh.name,
            anchor: c.arrayAnchor,
          });
        }
        continue;
      }
      const tokens = tokenize(c.formula);
      const res = resolver.resolveFormula(c.formula, sh.name);
      const targets: Target[] = [];
      const seen = new Set<string>();
      const names: string[] = [];
      for (const r of res.reads) {
        if (r.kind === 'name') {
          const nid = nameId(r.name, r.scope);
          if (!names.includes(nid)) names.push(nid);
          if (r.target) {
            const tid = targetId(r.target);
            if (!seen.has(tid)) {
              seen.add(tid);
              targets.push({ ref: r.target, via: 'name' });
            }
          }
        } else {
          const tid = targetId(r);
          if (!seen.has(tid)) {
            seen.add(tid);
            targets.push({ ref: r, via: r.kind === 'cell' ? 'direct' : 'range' });
          }
        }
      }
      for (const t of targets) {
        if (t.ref.kind === 'cell') {
          const tid = targetId(t.ref);
          if (!populated.has(tid)) {
            out.empties.set(tid, { sheet: t.ref.sheet, row: t.ref.row, col: t.ref.col });
          }
        }
      }
      out.formulas.push({
        cell: c,
        sheet: sh.name,
        id,
        targets,
        names,
        reasons: res.untraceable.map((u) => u.reason),
        r1c1: toR1C1(c.formula, c.row, c.col, tokens),
        fns: recordFunctions(c.formula, tokens),
        consts: recordConstants(c.formula, tokens),
        arith: hasInfixArithmetic(tokens),
      });
    }
  }

  for (const n of model.names) {
    const id = nameId(n.name, n.scope);
    if (out.nameTargets.has(id)) continue;
    const text = n.refersTo.trim().replace(/^=/, '');
    const r = resolver.resolveOperand(text, n.scope ?? firstSheet).reads[0];
    if (r && r.kind !== 'name') out.nameTargets.set(id, r);
  }
  return out;
}

/** Cell ids covered (populated cells only) by a range, using the cheaper scan. */
function coveredCells(
  r: RangeRef,
  sheetCells: ReadonlyMap<string, readonly ParsedCell[]>,
  sheetIndex: ReadonlyMap<string, ReadonlySet<string>>,
): string[] {
  const out: string[] = [];
  const cells = sheetCells.get(r.sheet) ?? [];
  if (r.size <= cells.length) {
    const idx = sheetIndex.get(r.sheet);
    for (let row = r.r0; row <= r.r1; row++) {
      for (let col = r.c0; col <= r.c1; col++) {
        if (idx?.has(`${row},${col}`)) out.push(cellId(r.sheet, row, col));
      }
    }
  } else {
    for (const c of cells) {
      if (c.row >= r.r0 && c.row <= r.r1 && c.col >= r.c0 && c.col <= r.c1) {
        out.push(cellId(r.sheet, c.row, c.col));
      }
    }
  }
  return out;
}

function indexSheets(model: WorkbookModel): {
  sheetCells: Map<string, readonly ParsedCell[]>;
  sheetIndex: Map<string, Set<string>>;
} {
  const sheetCells = new Map<string, readonly ParsedCell[]>();
  const sheetIndex = new Map<string, Set<string>>();
  for (const sh of model.sheets) {
    sheetCells.set(sh.name, sh.cells);
    sheetIndex.set(sh.name, new Set(sh.cells.map((c) => `${c.row},${c.col}`)));
  }
  return { sheetCells, sheetIndex };
}

/**
 * Resolve every formula, then compute neighbours, labels, SCC ids and levels.
 * Pass the result to `buildGraphBatch`.
 */
export function deriveAll(model: WorkbookModel): DerivedProps {
  const analysis = analyse(model);
  const { sheetCells, sheetIndex } = indexSheets(model);

  const ids: string[] = [];
  for (const sh of model.sheets) for (const c of sh.cells) ids.push(cellId(sh.name, c.row, c.col));
  for (const id of analysis.empties.keys()) ids.push(id);

  const rangeCache = new Map<string, string[]>();
  const precedents = new Map<string, string[]>();
  for (const f of analysis.formulas) {
    const list: string[] = [];
    for (const t of f.targets) {
      if (t.ref.kind === 'cell') list.push(targetId(t.ref));
      else {
        const rid = targetId(t.ref);
        let cov = rangeCache.get(rid);
        if (!cov) rangeCache.set(rid, (cov = coveredCells(t.ref, sheetCells, sheetIndex)));
        for (const x of cov) list.push(x);
      }
    }
    precedents.set(f.id, list);
  }
  for (const a of analysis.arrayReads) precedents.set(a.from, [a.to]);

  return {
    neighbours: deriveNeighbours(model),
    graphProps: deriveGraphProps(ids, precedents),
    analysis,
  };
}

// ---------- Batch ----------

function classify(c: ParsedCell): CellKind {
  if (c.formula !== null) return 'formula';
  if (c.value === null) return 'empty';
  return c.sheetjsType === 's' ? 'label' : 'input';
}

function usedRangeText(b: { r0: number; c0: number; r1: number; c1: number } | null): string | null {
  return b ? `${a1Address(b.r0, b.c0)}:${a1Address(b.r1, b.c1)}` : null;
}

function rangeRow(r: RangeRef): RangeNodeRow {
  return {
    id: targetId(r),
    sheet: r.sheet,
    a1: `${a1Address(r.r0, r.c0)}:${a1Address(r.r1, r.c1)}`,
    r0: r.r0,
    c0: r.c0,
    r1: r.r1,
    c1: r.c1,
    rows: r.rows,
    cols: r.cols,
    size: r.size,
    whole_axis: r.whole_axis,
  };
}

function sortBy<T>(rows: T[], key: (r: T) => string): T[] {
  return rows.sort((a, b) => cmp(key(a), key(b)));
}

export function buildGraphBatch(
  model: WorkbookModel,
  derived: DerivedProps,
  meta: ImportMetadata,
): GraphBatch {
  const { analysis, graphProps, neighbours } = derived;
  const { sheetCells, sheetIndex } = indexSheets(model);
  const wbId = workbookId(model.fileName);

  const analysisById = new Map<string, FormulaAnalysis>();
  for (const f of analysis.formulas) analysisById.set(f.id, f);

  // Cells
  const cells: CellNodeRow[] = [];
  const hasCell: HasCellRow[] = [];
  for (const sh of model.sheets) {
    for (const c of sh.cells) {
      const id = cellId(sh.name, c.row, c.col);
      const f = analysisById.get(id);
      const gp = graphProps.get(id);
      const kind = classify(c);
      cells.push({
        id,
        sheet: sh.name,
        a1: c.a1 ?? a1Address(c.row, c.col),
        row: c.row,
        col: c.col,
        kind,
        vtype: kind === 'empty' ? null : c.sheetjsType,
        value: c.value,
        text: typeof c.value === 'string' ? c.value : null,
        formula: c.formula,
        r1c1: f ? f.r1c1 : null,
        fns: f ? f.fns : [],
        consts: f ? f.consts : [],
        level: gp ? gp.level : null,
        scc: gp ? gp.scc : null,
        untraceable: !!f && f.reasons.length > 0,
        reasons: f ? f.reasons : [],
        arith: f ? f.arith : null,
      });
      hasCell.push({ from: sheetId(sh.name), to: id });
    }
  }
  for (const [id, e] of analysis.empties) {
    const gp = graphProps.get(id);
    cells.push({
      id,
      sheet: e.sheet,
      a1: a1Address(e.row, e.col),
      row: e.row,
      col: e.col,
      kind: 'empty',
      vtype: null,
      value: null,
      text: null,
      formula: null,
      r1c1: null,
      fns: [],
      consts: [],
      level: gp ? gp.level : null,
      scc: gp ? gp.scc : null,
      untraceable: false,
      reasons: [],
      arith: null,
    });
    hasCell.push({ from: sheetId(e.sheet), to: id });
  }
  const cellIds = new Set(cells.map((c) => c.id));

  // Ranges, READS, COVERS, USES_NAME, USES_CONST
  const rangeMap = new Map<string, RangeNodeRow>();
  const coverMap = new Map<string, string[]>();
  const ensureRange = (r: RangeRef): void => {
    const id = targetId(r);
    if (rangeMap.has(id)) return;
    rangeMap.set(id, rangeRow(r));
    coverMap.set(id, coveredCells(r, sheetCells, sheetIndex));
  };

  const readsCell: ReadsRow[] = [];
  const readsRange: ReadsRow[] = [];
  const usesName: UsesNameRow[] = [];
  const constUses = new Map<number, string[]>();
  const usesConst: UsesConstRow[] = [];

  for (const f of analysis.formulas) {
    for (const t of f.targets) {
      const row: ReadsRow = {
        from: f.id,
        to: targetId(t.ref),
        via: t.via,
        absolute: t.ref.kind === 'cell' ? t.ref.absolute.row && t.ref.absolute.col : t.ref.absolute,
        cross_sheet: t.ref.cross_sheet,
      };
      if (t.ref.kind === 'range') {
        ensureRange(t.ref);
        readsRange.push(row);
      } else readsCell.push(row);
    }
    for (const n of f.names) usesName.push({ from: f.id, to: n });
    for (const v of f.consts) {
      let users = constUses.get(v);
      if (!users) constUses.set(v, (users = []));
      users.push(f.id);
      usesConst.push({ from: f.id, to: constId(v), count: 1 });
    }
  }
  for (const a of analysis.arrayReads) {
    readsCell.push({ from: a.from, to: a.to, via: 'direct', absolute: false, cross_sheet: false });
  }

  // Names
  const names: NameNodeRow[] = [];
  const seenNames = new Set<string>();
  const refersToCell: RefersToRow[] = [];
  const refersToRange: RefersToRow[] = [];
  for (const n of model.names) {
    const id = nameId(n.name, n.scope);
    if (seenNames.has(id)) continue;
    seenNames.add(id);
    names.push({ id, name: n.name, scope: n.scope, refers_to: n.refersTo });
    const target = analysis.nameTargets.get(id);
    if (!target) continue;
    if (target.kind === 'range') {
      ensureRange(target);
      refersToRange.push({ from: id, to: targetId(target) });
    } else if (cellIds.has(targetId(target))) {
      refersToCell.push({ from: id, to: targetId(target) });
    }
  }

  const coversCell: CoversRow[] = [];
  for (const [rid, cov] of coverMap) for (const c of cov) coversCell.push({ from: rid, to: c });

  const consts: ConstNodeRow[] = [...constUses].map(([value, users]) => ({
    id: constId(value),
    value,
    uses: users.length,
  }));

  const sheets: SheetNodeRow[] = model.sheets.map((s) => ({
    id: sheetId(s.name),
    name: s.name,
    idx: s.idx,
    used_range: usedRangeText(s.usedRange),
  }));
  const hasSheet: HasSheetRow[] = sheets.map((s) => ({ from: wbId, to: s.id }));

  const pair = (r: { from: string; to: string }): string => `${r.from}\u0000${r.to}`;

  sortBy(cells, (r) => r.id);
  const formulaCount = cells.filter((c) => c.kind === 'formula').length;
  const untraceableCount = cells.filter((c) => c.reasons.length > 0).length;

  return {
    workbook: {
      id: wbId,
      name: model.fileName,
      sha256: meta.sha256,
      sheets: model.sheets.length,
      imported_at: meta.importedAt,
      cellar_version: meta.cellarVersion,
      cells: cells.length,
      formulas: formulaCount,
      untraceable: untraceableCount,
    },
    sheets: sortBy(sheets, (r) => r.id),
    cells,
    ranges: sortBy([...rangeMap.values()], (r) => r.id),
    names: sortBy(names, (r) => r.id),
    consts: sortBy(consts, (r) => r.id),
    hasSheet: sortBy(hasSheet, pair),
    hasCell: sortBy(hasCell, pair),
    readsCell: sortBy(readsCell, pair),
    readsRange: sortBy(readsRange, pair),
    coversCell: sortBy(coversCell, pair),
    usesName: sortBy(usesName, pair),
    refersToCell: sortBy(refersToCell, pair),
    refersToRange: sortBy(refersToRange, pair),
    down: sortBy([...neighbours.down], pair),
    right: sortBy([...neighbours.right], pair),
    labelledBy: sortBy([...neighbours.labelledBy], (r) => `${pair(r)}\u0000${r.axis}`),
    usesConst: sortBy(usesConst, pair),
  };
}
