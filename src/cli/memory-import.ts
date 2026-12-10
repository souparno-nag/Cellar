import { buildGraphBatch, deriveAll } from '../core/graph.js';
import { parseWorkbook } from '../core/parse.js';
import type { GraphBatch, ImportMetadata, WorkbookModel } from '../core/types.js';
import { loadBatch } from './loader.js';
import { NodeRunner } from './node-runner.js';

export interface MemoryImport {
  /** A fresh `:memory:` store, opened writable. */
  runner: NodeRunner;
  batch: GraphBatch;
  model: WorkbookModel;
  /** Parse, derive, build and load, in milliseconds. */
  importMs: number;
}

/** Imports workbook bytes into a new in-memory store. Opens nothing on disk. */
export async function importBytesToMemory(
  bytes: Uint8Array,
  fileName: string,
  meta: ImportMetadata,
): Promise<MemoryImport> {
  const start = performance.now();
  const model = parseWorkbook(bytes, fileName);
  const batch = buildGraphBatch(model, deriveAll(model), meta);
  const runner = new NodeRunner(':memory:', { readOnly: false });
  await loadBatch(runner, batch);
  return { runner, batch, model, importMs: performance.now() - start };
}
