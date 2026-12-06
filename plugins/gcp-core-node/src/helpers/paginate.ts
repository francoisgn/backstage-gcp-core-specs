/**
 * Follows Google list pagination (`pageToken` / `nextPageToken`, https://docs.cloud.google.com/apis/design/design_patterns#list_pagination)
 * and yields every item. `maxPages` (default 1000) bounds a runaway loop.
 */
export async function* paginateTokens<T>(
  fetchPage: (pageToken?: string) => Promise<{ items?: T[]; nextPageToken?: string }>,
  maxPages = 1000,
): AsyncGenerator<T> {
  let token: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const { items, nextPageToken } = await fetchPage(token);
    yield* items ?? [];
    if (!nextPageToken) return;
    token = nextPageToken;
  }
  throw new Error(`Pagination stopped after ${maxPages} pages`);
}

/** Drains an async iterable; for small result sets only (holds everything in memory). */
export async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of iterable) out.push(x);
  return out;
}

/** Offset pagination of admin tables: clamps `limit` to [1, max] (default 50, max 1000) and `offset` to ≥ 0. */
export function pageParams(input: { limit?: unknown; offset?: unknown }, max = 1000) {
  const limit = Number.parseInt(String(input.limit ?? ''), 10);
  const offset = Number.parseInt(String(input.offset ?? ''), 10);
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), max) : 50,
    offset: Number.isFinite(offset) ? Math.max(offset, 0) : 0,
  };
}
