import { Readable } from 'node:stream';
import { CsvColumn, CsvOptions, toCsvLines } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * Streams a CSV export of every row (SUITE §5 "CSV"), formula-injection safe (see `sanitizeCsvCell`). Accepts a
 * sync or async iterable, e.g. `auditLog.iterate()`. Pipe it to an Express response with
 * `content-type: text/csv; charset=utf-8`.
 */
export function toCsvStream<T>(
  rows: Iterable<T> | AsyncIterable<T>,
  columns: CsvColumn<T>[],
  options: CsvOptions = {},
): Readable {
  async function* lines() {
    const header = toCsvLines<T>([], columns, options);
    yield* header;
    for await (const row of rows as AsyncIterable<T>) {
      const it = toCsvLines([row], columns, options);
      it.next(); // skip the header of the one-row document
      yield* it;
    }
  }
  return Readable.from(lines());
}
