import { createRequire } from 'node:module';
import type { QueryRow, Runner } from '../core/runner.js';

interface RelateConnection {
  query(cypher: string, params?: Record<string, unknown>): { rows: unknown[] };
}
interface RelateDatabase {
  connect(): RelateConnection;
  checkpoint(): void;
}
interface RelateModule {
  Database: {
    open(path: string, opts?: { readOnly?: boolean }): RelateDatabase;
  };
  RelateError?: new (...args: never[]) => Error;
}

const require = createRequire(import.meta.url);
const relate = require('@relate/relate') as RelateModule;

/** A Relate failure with the engine's classification fields preserved. */
export class CellarRunnerError extends Error {
  readonly gqlStatus: string | undefined;
  readonly code: string | undefined;
  readonly retryable: boolean;

  constructor(message: string, gqlStatus: string | undefined, code: string | undefined, retryable: boolean, cause?: unknown) {
    super(message, { cause });
    this.name = 'CellarRunnerError';
    this.gqlStatus = gqlStatus;
    this.code = code;
    this.retryable = retryable;
  }
}

function isRelateError(e: unknown): e is Error & { gqlStatus?: string; code?: string; retryable?: boolean } {
  if (!(e instanceof Error)) return false;
  if (relate.RelateError && e instanceof relate.RelateError) return true;
  return e.name === 'RelateError';
}

/**
 * Runner over @relate/relate. Opens read-only by default; only import passes
 * `readOnly: false`. Params go straight to `conn.query`, never into the text.
 * The Node client has no close method; process exit releases the store.
 */
export class NodeRunner implements Runner {
  private readonly db: RelateDatabase;
  private readonly conn: RelateConnection;

  constructor(path: string, options: { readOnly?: boolean } = {}) {
    const readOnly = options.readOnly ?? true;
    try {
      this.db = relate.Database.open(path, { readOnly });
      this.conn = this.db.connect();
    } catch (e) {
      throw NodeRunner.wrap(e);
    }
  }

  async run(cypher: string, params?: Record<string, unknown>): Promise<QueryRow[]> {
    try {
      const result = params === undefined ? this.conn.query(cypher) : this.conn.query(cypher, params);
      return result.rows as QueryRow[];
    } catch (e) {
      throw NodeRunner.wrap(e);
    }
  }

  /**
   * Write a snapshot of the store to disk. Without one, every later open replays
   * the whole write-ahead log. Refused on a read-only open.
   */
  checkpoint(): void {
    try {
      this.db.checkpoint();
    } catch (e) {
      throw NodeRunner.wrap(e);
    }
  }

  private static wrap(e: unknown): unknown {
    if (isRelateError(e)) {
      return new CellarRunnerError(e.message, e.gqlStatus, e.code, e.retryable === true, e);
    }
    return e;
  }
}
