import { createHash } from 'node:crypto';
import type { Knex } from 'knex';

/** Two signed 32-bit keys from a SHA-256 of the lock name (stable across processes and releases). */
export function advisoryLockKeys(name: string): [number, number] {
  const digest = createHash('sha256').update(name).digest();
  return [digest.readInt32BE(0), digest.readInt32BE(4)];
}

/** Whether this replica got the lock; a busy lock is not an error. */
export type AdvisoryLockResult<T> = { acquired: true; result: T } | { acquired: false };

/**
 * Runs `fn` only if no other process holds the PostgreSQL advisory lock `name` (SUITE §5 "Jobs"): one runner per
 * job across replicas. Uses a transaction-level lock (`pg_try_advisory_xact_lock(int, int)`,
 * https://www.postgresql.org/docs/16/functions-admin.html#FUNCTIONS-ADVISORY-LOCKS) held on a dedicated connection
 * for the duration of `fn`, released when the transaction ends, even if the process dies. Does not wait: returns
 * `{ acquired: false }` when the lock is busy. `fn` runs outside that transaction (use your own `knex`).
 */
export async function withAdvisoryLock<T>(
  knex: Knex,
  name: string,
  fn: () => Promise<T>,
): Promise<AdvisoryLockResult<T>> {
  const client = knex.client.config.client;
  if (client !== 'pg' && client !== 'postgres' && client !== 'postgresql') {
    throw new Error(`withAdvisoryLock needs PostgreSQL, got "${String(client)}"`);
  }
  const [k1, k2] = advisoryLockKeys(name);
  return knex.transaction(async trx => {
    const { rows } = await trx.raw('select pg_try_advisory_xact_lock(?, ?) as locked', [k1, k2]);
    if (!rows[0]?.locked) return { acquired: false } as const;
    return { acquired: true, result: await fn() } as const;
  });
}
