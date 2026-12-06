import { randomUUID } from 'node:crypto';
import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { GcpHttpClient } from '../../auth/http';
import type { BigQueryParam, BigQueryQuery, BigQueryReader } from '../bigQuery';
import { pathSegment } from './util';

const BASE = 'https://bigquery.googleapis.com/bigquery/v2';
const TARGET = 'bigquery';

interface FieldSchema {
  name: string;
  type: string;
  mode?: string;
  fields?: FieldSchema[];
}
interface Cell {
  v: unknown;
}
interface QueryPage {
  jobComplete?: boolean;
  jobReference?: { projectId?: string; jobId?: string; location?: string };
  schema?: { fields?: FieldSchema[] };
  rows?: Array<{ f: Cell[] }>;
  pageToken?: string;
}

/** Named parameter of a `QueryRequest` (https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/QueryParameter). */
function toParameter(name: string, value: BigQueryParam) {
  if (value === null) return { name, parameterType: { type: 'STRING' }, parameterValue: {} };
  if (value instanceof Date) return { name, parameterType: { type: 'TIMESTAMP' }, parameterValue: { value: value.toISOString() } };
  if (typeof value === 'boolean') return { name, parameterType: { type: 'BOOL' }, parameterValue: { value: String(value) } };
  if (typeof value === 'number') {
    const type = Number.isSafeInteger(value) ? 'INT64' : 'FLOAT64';
    return { name, parameterType: { type }, parameterValue: { value: String(value) } };
  }
  return { name, parameterType: { type: 'STRING' }, parameterValue: { value } };
}

/**
 * Decodes one cell of the REST row format (`{ f: [{ v }] }`, https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/tabledata/list).
 * INT64 becomes a number only when it is a safe integer, otherwise it keeps its decimal text; NUMERIC and BIGNUMERIC
 * keep their text (no float rounding); TIMESTAMP is requested as int64 microseconds (`useInt64Timestamp`) and
 * becomes a Date; other scalars stay strings.
 */
function decode(field: FieldSchema, v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (field.mode === 'REPEATED') {
    return (v as Cell[]).map(c => decode({ ...field, mode: 'NULLABLE' }, c.v));
  }
  switch (field.type) {
    case 'RECORD':
    case 'STRUCT':
      return decodeRow(field.fields ?? [], (v as { f: Cell[] }).f);
    case 'INTEGER':
    case 'INT64': {
      const n = Number(v);
      return Number.isSafeInteger(n) ? n : String(v);
    }
    case 'FLOAT':
    case 'FLOAT64':
      return Number(v);
    case 'BOOLEAN':
    case 'BOOL':
      return v === 'true' || v === true;
    case 'TIMESTAMP':
      return new Date(Math.floor(Number(v) / 1000));
    default:
      return String(v);
  }
}

function decodeRow(fields: FieldSchema[], cells: Cell[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  fields.forEach((field, i) => {
    out[field.name] = decode(field, cells[i]?.v);
  });
  return out;
}

/**
 * Read-only BigQuery over the shared HTTP client: `jobs.query` (https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/jobs/query)
 * with named parameters only (https://docs.cloud.google.com/bigquery/docs/parameterized-queries), then
 * `jobs.getQueryResults` (https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/jobs/getQueryResults) until the
 * job is complete (at most `maxPolls` waits of `waitMs`) and every page is read. More than `maxRows` rows is an
 * error, never a silent truncation. The job runs in `query.projectId`, else `defaultProjectId` (the quota project).
 */
export function createGoogleBigQueryReader(options: {
  http: GcpHttpClient;
  defaultProjectId?: string;
  /** `maximumBytesBilled` of every query that sets none (e.g. from `gcpCore.clients.bigQuery.maximumBytesBilled`). */
  defaultMaximumBytesBilled?: string;
  /** Server-side wait per call, ms (default 10 000). */
  waitMs?: number;
  maxPolls?: number;
}): BigQueryReader {
  const { http } = options;
  const waitMs = options.waitMs ?? 10_000;
  const maxPolls = options.maxPolls ?? 30;
  return {
    async query<T extends Record<string, unknown>>(q: BigQueryQuery): Promise<T[]> {
      const projectId = q.projectId ?? options.defaultProjectId;
      if (!projectId) {
        throw new GcpCoreError('CONFIG_INVALID', 'BigQuery needs a project to run the job: set gcpCore.quotaProject or pass projectId');
      }
      const maximumBytesBilled = q.maximumBytesBilled ?? options.defaultMaximumBytesBilled;
      if (maximumBytesBilled !== undefined && !/^[1-9][0-9]{0,18}$/.test(maximumBytesBilled)) {
        throw new GcpCoreError('INVALID_REQUEST', 'maximumBytesBilled must be a positive integer in a decimal string');
      }
      const maxRows = q.maxRows ?? 100_000;
      const pageRows = Math.min(10_000, maxRows + 1);
      let page = await http.request<QueryPage>({
        method: 'POST',
        url: `${BASE}/projects/${pathSegment(projectId, 'projectId')}/queries`,
        // A read-only query with a requestId is idempotent (QueryRequest.requestId,
        // https://docs.cloud.google.com/bigquery/docs/reference/rest/v2/jobs/query#QueryRequest), so it may be retried.
        retry: true,
        body: {
          requestId: randomUUID(),
          query: q.sql,
          useLegacySql: false,
          parameterMode: 'NAMED',
          queryParameters: Object.entries(q.params ?? {}).map(([name, value]) => toParameter(name, value)),
          ...(q.location ? { location: q.location } : {}),
          ...(maximumBytesBilled ? { maximumBytesBilled } : {}),
          maxResults: pageRows,
          timeoutMs: waitMs,
          formatOptions: { useInt64Timestamp: true },
        },
        target: TARGET,
        operation: 'jobs.query',
      });
      const ref = page.jobReference ?? {};
      const location = ref.location ?? q.location;
      const results = (pageToken?: string) =>
        http.request<QueryPage>({
          url: `${BASE}/projects/${pathSegment(ref.projectId ?? projectId, 'projectId')}/queries/${pathSegment(ref.jobId ?? '', 'jobId')}`,
          query: { location, pageToken, maxResults: pageRows, timeoutMs: waitMs, 'formatOptions.useInt64Timestamp': true },
          target: TARGET,
          operation: 'jobs.getQueryResults',
        });
      for (let polls = 0; !page.jobComplete; polls++) {
        if (polls >= maxPolls) {
          throw new GcpCoreError('UPSTREAM_UNAVAILABLE', 'BigQuery job did not complete in time', { jobId: ref.jobId });
        }
        page = await results();
      }
      const fields = page.schema?.fields ?? [];
      const out: T[] = [];
      for (;;) {
        for (const r of page.rows ?? []) out.push(decodeRow(fields, r.f) as T);
        if (out.length > maxRows) {
          throw new GcpCoreError('INVALID_REQUEST', `The query returned more than maxRows (${maxRows}) rows; narrow it or raise maxRows`, {
            maxRows,
          });
        }
        if (!page.pageToken) return out;
        page = await results(page.pageToken);
      }
    },
  };
}
