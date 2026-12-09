import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/** A named query parameter (https://docs.cloud.google.com/bigquery/docs/parameterized-queries). */
export type BigQueryParam = string | number | boolean | null | Date;

/** A read-only query with named parameters; user values never go into `sql`. */
export interface BigQueryQuery {
  /** Standard SQL with named `@param` parameters; never build SQL by string concatenation of user input. */
  sql: string;
  params?: Record<string, BigQueryParam>;
  /** Project that runs (and pays for) the job; default: the quota project. */
  projectId?: string;
  location?: string;
  /**
   * Cap on bytes billed for this query, a decimal string (`QueryRequest.maximumBytesBilled`,
   * https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/jobs/query): a query above it fails without charge.
   */
  maximumBytesBilled?: string;
  /** More rows than this (default 100 000) is an INVALID_REQUEST error, never a silent truncation. */
  maxRows?: number;
}

/** Read-only BigQuery access (`jobs.query` + `jobs.getQueryResults`, https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/jobs/query). */
export interface BigQueryReader {
  query<T extends Record<string, unknown>>(query: BigQueryQuery): Promise<T[]>;
}

/**
 * In-memory twin: rows are returned by a handler chosen with the first `match` regex that matches the SQL; no
 * match = no rows; more than `maxRows` rows fails like the real reader. Each call is recorded in `calls`.
 */
export function createSimulatedBigQueryReader(
  handlers: Array<{ match: RegExp; rows: (params: Record<string, BigQueryParam>) => Record<string, unknown>[] }> = [],
) {
  const calls: BigQueryQuery[] = [];
  const reader: BigQueryReader & { calls: BigQueryQuery[] } = {
    calls,
    async query<T extends Record<string, unknown>>(q: BigQueryQuery) {
      calls.push(q);
      const h = handlers.find(x => x.match.test(q.sql));
      const rows = h ? h.rows(q.params ?? {}) : [];
      const maxRows = q.maxRows ?? 100_000;
      if (rows.length > maxRows) {
        throw new GcpCoreError('INVALID_REQUEST', `The query returned more than maxRows (${maxRows}) rows; narrow it or raise maxRows`, {
          maxRows,
        });
      }
      return rows as T[];
    },
  };
  return reader;
}
