// Shared reference types for the resolver and graph builder.
// No Node built-ins and no @relate/* imports allowed here.

import type { UntraceableReason } from '../types.js';

export type { UntraceableReason };

/** Zero-based row and column; `absolute` is true where the address had a `$`. */
export interface CellRef {
  kind: 'cell';
  sheet: string;
  row: number;
  col: number;
  absolute: { row: boolean; col: boolean };
  cross_sheet: boolean;
}

export interface RangeRef {
  kind: 'range';
  sheet: string;
  r0: number;
  c0: number;
  r1: number;
  c1: number;
  rows: number;
  cols: number;
  size: number;
  /** True for whole-column / whole-row references clipped to the used range. */
  whole_axis: boolean;
  /** True only when every part of the address (both corners) had a `$`. */
  absolute: boolean;
  cross_sheet: boolean;
}

/** A defined-name use. `target` is null for constant and expression names. */
export interface NameRef {
  kind: 'name';
  name: string;
  /** Sheet the name is scoped to, or null for a workbook-scoped name. */
  scope: string | null;
  target: CellRef | RangeRef | null;
  /** True when the name is bound to a numeric, text or boolean constant. */
  constant?: boolean;
}

export interface Untraceable {
  reason: UntraceableReason;
}
