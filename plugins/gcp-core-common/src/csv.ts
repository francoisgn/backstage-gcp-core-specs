/**
 * CSV helpers shared by every admin table of the suite (SUITE §5 "CSV"): all matching rows, delimiter `;` or `,`,
 * and formula-injection protection. A cell that starts with `=`, `+`, `-`, `@` (also behind leading whitespace or line
 * breaks), a tab or a line break is prefixed with a single quote; a cell holding `,`, `;` or a tab is always quoted, as OWASP recommends: https://owasp.org/www-community/attacks/CSV_Injection
 * Line endings are CRLF and quoting follows RFC 4180: https://www.rfc-editor.org/rfc/rfc4180
 */
export type CsvDelimiter = ';' | ',';

/** One CSV column: header text and how to read the cell from a row. */
export interface CsvColumn<T> {
  /** Property of the row, or a function that extracts the value. */
  key: keyof T | string | ((row: T) => unknown);
  header: string;
}

/** CSV output options; `;` suits spreadsheet locales that use a decimal comma. */
export interface CsvOptions {
  /** Default `,`. */
  delimiter?: CsvDelimiter;
}

// A formula start, possibly behind whitespace or line breaks that a spreadsheet trims.
const FORMULA_PREFIX = /^[\s]*[=+\-@]|^[\t\r\n]/;

/** Formats one value as cell text, neutralising spreadsheet formulas. Quoting is done by the line writer. */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (value instanceof Date) text = value.toISOString();
  else if (typeof value === 'object') text = JSON.stringify(value);
  else text = String(value);
  // Numbers are data, not formulas: a negative number keeps its sign.
  if (typeof value === 'number') return text;
  return FORMULA_PREFIX.test(text) ? `'${text}` : text;
}

// Both delimiters and the tab are quoted whatever the chosen delimiter: a spreadsheet in another locale may split on
// them and evaluate the second half.
function quote(cell: string, _delimiter: CsvDelimiter): string {
  return /["\r\n,;\t]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
}

function checkDelimiter(delimiter: string): asserts delimiter is CsvDelimiter {
  if (delimiter !== ';' && delimiter !== ',') {
    throw new Error(`Unsupported CSV delimiter "${delimiter}": use ";" or ","`);
  }
}

function line(cells: unknown[], delimiter: CsvDelimiter, raw = false): string {
  return `${cells.map(c => quote(raw ? sanitizeCsvCell(String(c)) : sanitizeCsvCell(c), delimiter)).join(delimiter)}\r\n`;
}

function cellOf<T>(row: T, column: CsvColumn<T>): unknown {
  if (typeof column.key === 'function') return column.key(row);
  return (row as Record<string, unknown>)[column.key as string];
}

/** Lazily yields the header line then one line per row (use it to stream large exports). */
export function* toCsvLines<T>(
  rows: Iterable<T>,
  columns: CsvColumn<T>[],
  options: CsvOptions = {},
): Generator<string> {
  const delimiter = options.delimiter ?? ',';
  checkDelimiter(delimiter);
  yield line(columns.map(c => c.header), delimiter, true);
  for (const row of rows) yield line(columns.map(c => cellOf(row, c)), delimiter);
}

/** The whole CSV document as one string. */
export function toCsv<T>(rows: Iterable<T>, columns: CsvColumn<T>[], options: CsvOptions = {}): string {
  return [...toCsvLines(rows, columns, options)].join('');
}
