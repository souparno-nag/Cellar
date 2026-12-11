import type { QueryRow, Runner } from '../../src/core/runner.js';

/** The engine returned an error envelope. */
export class EngineError extends Error {}

/** The slice of `RelateDb` that the runner uses. */
export interface ExecDb {
  execute(query: string, paramsJson?: string | null): string;
}

/** Runs Cypher on a Relate WASM database. Engine errors arrive as envelopes, not exceptions. */
export class WasmRunner implements Runner {
  constructor(private readonly db: ExecDb) {}

  async run(cypher: string, params?: Record<string, unknown>): Promise<QueryRow[]> {
    const env = JSON.parse(this.db.execute(cypher, params ? JSON.stringify(params) : null)) as {
      error?: string | null;
      rows?: QueryRow[];
    };
    if (env.error) throw new EngineError(env.error);
    return env.rows ?? [];
  }
}

export interface Snapshot {
  queries: number;
  ms: number;
  statements: string[];
}

/** Wraps a Runner: counts statements, sums elapsed time, records distinct statement texts. */
export class Meter implements Runner {
  private queries = 0;
  private ms = 0;
  private seen = new Set<string>();

  constructor(private readonly inner: Runner) {}

  async run(cypher: string, params?: Record<string, unknown>): Promise<QueryRow[]> {
    const start = performance.now();
    try {
      return await this.inner.run(cypher, params);
    } finally {
      this.ms += performance.now() - start;
      this.queries += 1;
      this.seen.add(cypher);
    }
  }

  reset(): void {
    this.queries = 0;
    this.ms = 0;
    this.seen = new Set();
  }

  snapshot(): Snapshot {
    return { queries: this.queries, ms: Math.round(this.ms), statements: [...this.seen] };
  }
}
