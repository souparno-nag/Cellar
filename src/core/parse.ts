// Workbook parser: bytes -> WorkbookModel. No Node built-ins; takes bytes, never a path.
import * as XLSX from 'xlsx';
import type {
  Bounds,
  CellValue,
  DefinedName,
  ParsedCell,
  SheetjsType,
  SheetModel,
  WorkbookModel,
} from './types.js';

function toBounds(r: XLSX.Range): Bounds {
  return { r0: r.s.r, c0: r.s.c, r1: r.e.r, c1: r.e.c };
}

function cachedValue(cell: XLSX.CellObject): CellValue {
  const v = cell.v;
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
  // Date objects only appear with cellDates, which is off; keep verbatim text otherwise.
  return cell.w ?? null;
}

function parseSheet(ws: XLSX.WorkSheet, name: string, idx: number): SheetModel {
  const cells: ParsedCell[] = [];
  let min: { r: number; c: number } | null = null;
  let max: { r: number; c: number } | null = null;

  for (const key of Object.keys(ws)) {
    if (key.startsWith('!')) continue;
    const cell = ws[key] as XLSX.CellObject;
    const { r, c } = XLSX.utils.decode_cell(key);
    const formula = typeof cell.f === 'string' && cell.f.length > 0 ? cell.f : null;
    const arrF = (cell as { F?: string }).F;
    let arrayRange: Bounds | null = null;
    let arrayAnchor: { row: number; col: number } | null = null;
    if (typeof arrF === 'string') {
      const b = toBounds(XLSX.utils.decode_range(arrF));
      if (formula !== null) {
        arrayRange = b;
      } else {
        arrayAnchor = { row: b.r0, col: b.c0 };
      }
    }
    cells.push({
      row: r,
      col: c,
      a1: key,
      sheetjsType: cell.t as SheetjsType,
      value: cachedValue(cell),
      formula,
      arrayRange,
      arrayAnchor,
    });
    if (!min) min = { r, c };
    if (!max) max = { r, c };
    min = { r: Math.min(min.r, r), c: Math.min(min.c, c) };
    max = { r: Math.max(max.r, r), c: Math.max(max.c, c) };
  }

  cells.sort((a, b) => a.row - b.row || a.col - b.col);
  const usedRange: Bounds | null = min && max ? { r0: min.r, c0: min.c, r1: max.r, c1: max.c } : null;
  return { name, idx, usedRange, cells };
}

/**
 * Parse workbook bytes. `fileName` is used only for the model and for error messages.
 * Cached values are kept verbatim; nothing is recalculated.
 */
export function parseWorkbook(bytes: Uint8Array | ArrayBuffer, fileName: string): WorkbookModel {
  let wb: XLSX.WorkBook;
  try {
    const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    // SheetJS silently falls back to CSV for unknown bytes; only accept xlsx (ZIP) or xls (OLE2).
    const zip = input[0] === 0x50 && input[1] === 0x4b;
    const ole = input[0] === 0xd0 && input[1] === 0xcf && input[2] === 0x11 && input[3] === 0xe0;
    if (!zip && !ole) throw new Error('not an .xlsx or .xls file (unrecognized signature)');
    wb = XLSX.read(input, { type: 'array', cellFormula: true, cellDates: false });
  } catch (err) {
    const cause = err instanceof Error ? err.message : String(err);
    throw new Error(`Cannot parse workbook "${fileName}": ${cause}`);
  }

  const sheets: SheetModel[] = wb.SheetNames.map((name, idx) =>
    parseSheet(wb.Sheets[name] as XLSX.WorkSheet, name, idx),
  );

  const names: DefinedName[] = (wb.Workbook?.Names ?? []).map((n) => ({
    name: n.Name,
    scope: typeof n.Sheet === 'number' ? (wb.SheetNames[n.Sheet] ?? null) : null,
    // .xls files can store a name's value as a number (e.g. hidden _Order1 = 255).
    refersTo: String(n.Ref),
  }));

  return { fileName, sheets, names };
}
