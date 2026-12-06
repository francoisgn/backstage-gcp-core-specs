/** Table names are built from configuration by plugins: only `<lowercase_prefix><suffix>` passes (no SQL injection). */
export function assertTableName(table: string, suffix: string): void {
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(table) || !table.endsWith(suffix)) {
    throw new Error(`Invalid table name "${table}": expected <prefix>${suffix} in lowercase letters, digits and _`);
  }
}
