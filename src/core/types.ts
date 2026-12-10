// Shared core types. No Node built-ins and no @relate/* imports allowed here.

// ---------- Workbook model (parser output) ----------

export type CellValue = string | number | boolean | null;
export type SheetjsType = 'n' | 's' | 'b' | 'e' | 'd';

/** Zero-based inclusive bounds. */
export interface Bounds {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

export interface ParsedCell {
  row: number;
  col: number;
  a1: string;
  sheetjsType: SheetjsType;
  /** Cached value, verbatim from the file; null if absent. */
  value: CellValue;
  /** Formula text without the leading '=', or null. */
  formula: string | null;
  /** Set on the array formula anchor cell only. */
  arrayRange: Bounds | null;
  /** Set on non-anchor cells inside an array range: zero-based position of the anchor. */
  arrayAnchor: { row: number; col: number } | null;
}

export interface SheetModel {
  name: string;
  idx: number;
  usedRange: Bounds | null;
  /** Populated cells only. */
  cells: ParsedCell[];
}

export interface DefinedName {
  name: string;
  scope: string | null;
  refersTo: string;
}

export interface WorkbookModel {
  fileName: string;
  sheets: SheetModel[];
  names: DefinedName[];
}

/** Supplied by the caller; core never hashes, reads the clock or the package version. */
export interface ImportMetadata {
  sha256: string;
  importedAt: string;
  cellarVersion: string;
}

// ---------- Untraceable reasons ----------

export type UntraceableReason =
  | 'dynamic'
  | '3d-ref'
  | 'external'
  | 'table-ref'
  | 'spill'
  | 'broken-ref'
  | 'name-expr';

// ---------- Node rows ----------

export type CellKind = 'formula' | 'input' | 'label' | 'empty';

export interface WorkbookNodeRow {
  id: string;
  name: string;
  sha256: string;
  sheets: number;
  imported_at: string;
  cellar_version: string;
  cells: number;
  formulas: number;
  untraceable: number;
}

export interface SheetNodeRow {
  id: string;
  name: string;
  idx: number;
  /** A1-style used range, e.g. "A1:C40"; null for an empty sheet. */
  used_range: string | null;
}

export interface CellNodeRow {
  id: string;
  sheet: string;
  a1: string;
  row: number;
  col: number;
  kind: CellKind;
  vtype: SheetjsType | null;
  value: string | number | boolean | null;
  text: string | null;
  formula: string | null;
  r1c1: string | null;
  fns: string[];
  consts: number[];
  level: number | null;
  scc: number | null;
  untraceable: boolean;
  reasons: UntraceableReason[];
  /** True when a formula has infix arithmetic; null on every non-formula Cell. */
  arith: boolean | null;
}

export interface RangeNodeRow {
  id: string;
  sheet: string;
  a1: string;
  r0: number;
  c0: number;
  r1: number;
  c1: number;
  rows: number;
  cols: number;
  size: number;
  whole_axis: boolean;
}

export interface NameNodeRow {
  id: string;
  name: string;
  scope: string | null;
  refers_to: string;
}

export interface ConstNodeRow {
  id: string;
  value: number;
  uses: number;
}

// ---------- Relationship rows (from/to are Stable_Ids) ----------

export interface HasSheetRow {
  from: string; // Workbook id
  to: string; // Sheet id
}

export interface HasCellRow {
  from: string; // Sheet id
  to: string; // Cell id
}

export type ReadsVia = 'direct' | 'range' | 'name';

export interface ReadsRow {
  from: string; // Cell id
  to: string; // Cell or Range id, depending on the array it sits in
  via: ReadsVia;
  absolute: boolean;
  cross_sheet: boolean;
}

export interface CoversRow {
  from: string; // Range id
  to: string; // Cell id
}

export interface UsesNameRow {
  from: string; // Cell id
  to: string; // Name id
}

export interface RefersToRow {
  from: string; // Name id
  to: string; // Cell or Range id, depending on the array it sits in
}

export interface NeighbourRow {
  from: string; // Cell id
  to: string; // Cell id
  gap: number;
}

export interface LabelledByRow {
  from: string; // Cell id
  to: string; // label Cell id
  axis: 'row' | 'col';
  distance: number;
}

export interface UsesConstRow {
  from: string; // Cell id
  to: string; // Const id
  count: number;
}

export interface GraphBatch {
  workbook: WorkbookNodeRow;
  sheets: SheetNodeRow[];
  cells: CellNodeRow[];
  ranges: RangeNodeRow[];
  names: NameNodeRow[];
  consts: ConstNodeRow[];

  hasSheet: HasSheetRow[];
  hasCell: HasCellRow[];
  /** Target label Cell; includes via 'direct' and via 'name'. */
  readsCell: ReadsRow[];
  /** Target label Range; includes via 'range' and via 'name'. */
  readsRange: ReadsRow[];
  coversCell: CoversRow[];
  /** Cell -> Name */
  usesName: UsesNameRow[];
  /** Name -> Cell */
  refersToCell: RefersToRow[];
  /** Name -> Range */
  refersToRange: RefersToRow[];
  down: NeighbourRow[];
  right: NeighbourRow[];
  labelledBy: LabelledByRow[];
  usesConst: UsesConstRow[];
}

// ---------- Stable_Id helpers ----------

/** Zero-based column index to letters: 0 -> A, 26 -> AA. */
export function colToLetters(col: number): string {
  let n = col + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Zero-based (row, col) to A1 text, e.g. (0, 0) -> "A1". */
export function a1Address(row: number, col: number): string {
  return `${colToLetters(col)}${row + 1}`;
}

export function workbookId(fileBaseName: string): string {
  return fileBaseName;
}

export function sheetId(sheetName: string): string {
  return sheetName;
}

export function cellId(sheet: string, row: number, col: number): string {
  return `${sheet}!${a1Address(row, col)}`;
}

export function rangeId(sheet: string, r0: number, c0: number, r1: number, c1: number): string {
  return `${sheet}!${a1Address(r0, c0)}:${a1Address(r1, c1)}`;
}

/** Workbook-scoped names are `name:Name`; sheet-scoped names are `name:Sheet!Name`. */
export function nameId(name: string, scope: string | null = null): string {
  if (scope !== null) return `name:${scope}!${name}`;
  return `name:${name}`;
}

export function constId(value: number): string {
  return `const:${value}`;
}
