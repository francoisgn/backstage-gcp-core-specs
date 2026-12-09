import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/** Two signed 32-bit keys from a SHA-256 of the lock name (stable across processes and releases). */
export function advisoryLockKeys(name: string): [number, number] {
  const digest = createHash('sha256').update(name).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

/** Whether this replica got the lock; a busy lock is not an error. */
export type AdvisoryLockResult<T> = { acquired: true; result: T } | { acquired: false };

const lockLost = (name: string) =>
  new GcpCoreError('UPSTREAM_UNAVAILABLE', `advisory lock "${name}" was lost while the job ran (database connection lost)`);

/** The part of a node-postgres client used here. */
interface PgConnection {
  query(sql: string, params: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  on(event: 'error' | 'end', listener: () => void): void;
  removeListener(event: 'error' | 'end', listener: () => void): void;
}

/** Options of `withAdvisoryLock`. */
export interface AdvisoryLockOptions {
  /**
   * Plugin id prefixed to the name (`<pluginId>:<name>`): lock keys are database-wide, so two plugins with the same job
   * name must not exclude each other. Without it, `name` must already carry a `<prefix>:`.
   */
  pluginId?: string;
}

/**
 * Runs `fn` only if no other process holds the PostgreSQL advisory lock `<pluginId>:<name>` (SUITE §5 "Jobs"): one
 * runner per job across replicas. Session-level lock (`pg_try_advisory_lock(int, int)` / `pg_advisory_unlock`,
 * https://www.postgresql.org/docs/16/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS) on a dedicated pool connection
 * kept idle (no open transaction, so `idle_in_transaction_session_timeout` cannot drop it); unlocked in `finally`, and
 * released by the server if the process dies; if the unlock fails, the connection is closed instead of being pooled. Does not wait: `{ acquired: false }` when busy.
 *
 * `fn` receives an `AbortSignal` that aborts if the holder connection is lost (killed backend, proxy timeout); the
 * call then rejects with `UPSTREAM_UNAVAILABLE` once `fn` settles, because another replica may have started. Cost:
 * one pool connection per running job on top of what `fn` uses: size `pool.max` accordingly.
 */
export async function withAdvisoryLock<T>(
  knex: Knex,
  name: string,
  fn: (signal: AbortSignal) => Promise<T>,
  options: AdvisoryLockOptions = {},
): Promise<AdvisoryLockResult<T>> {
  const client = knex.client.config.client;
  if (client !== 'pg' && client !== 'postgres' && client !== 'postgresql') {
    throw new Error(`withAdvisoryLock needs PostgreSQL, got "${String(client)}"`);
  }
  const fullName = options.pluginId ? `${options.pluginId}:${name}` : name;
  if (!/^[^:\s]+:./.test(fullName)) {
    throw new GcpCoreError('INVALID_REQUEST', `advisory lock "${name}": pass options.pluginId or a "<plugin>:<job>" name`);
  }
  const [k1, k2] = advisoryLockKeys(fullName);
  const conn: PgConnection = await knex.client.acquireConnection();
  const lost = new AbortController();
  const onLost = () => lost.abort();
  let dispose = false;
  conn.on('error', onLost);
  conn.on('end', onLost);
  try {
    const { rows } = await conn.query('select pg_try_advisory_lock($1, $2) as locked', [k1, k2]);
    if (!rows[0]?.locked) return { acquired: false };
    try {
      const result = await fn(lost.signal);
      if (lost.signal.aborted) throw lockLost(fullName);
      return { acquired: true, result };
    } finally {
      if (!lost.signal.aborted) {
        await conn.query('select pg_advisory_unlock($1, $2)', [k1, k2]).catch(() => {
          // The session may still hold the lock: never return it to the pool alive (closing it releases the lock).
          dispose = true;
        });
      }
    }
  } catch (err) {
    if (lost.signal.aborted && !(err instanceof GcpCoreError)) throw lockLost(fullName);
    throw err;
  } finally {
    conn.removeListener('error', onLost);
    conn.removeListener('end', onLost);
    if (dispose || lost.signal.aborted) {
      // knex's pool validation discards a connection marked `__knex__disposed` (knex 3 lib/client.js).
      (conn as PgConnection & { __knex__disposed?: unknown }).__knex__disposed ??= 'advisory lock connection discarded';
      await Promise.race([
        Promise.resolve(knex.client.destroyRawConnection(conn)).catch(() => undefined),
        new Promise(r => setTimeout(r, 5_000).unref()),
      ]);
    }
    await knex.client.releaseConnection(conn);
  }
}
