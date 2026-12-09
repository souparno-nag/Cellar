/** A single scalar value returned by a query. */
export type QueryScalar = string | number | boolean | null;

/** One result row, keyed by column name. */
export interface QueryRow {
  [column: string]: QueryScalar | QueryRow[] | QueryScalar[];
}

/**
 * Runs a Cypher statement and returns its rows.
 * Values are always passed in `params`, never interpolated into `cypher`.
 */
export interface Runner {
  run(cypher: string, params?: Record<string, unknown>): Promise<QueryRow[]>;
}
