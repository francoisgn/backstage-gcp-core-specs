import { TestDatabases } from '@backstage/backend-test-utils';
import {
  createDatabaseAuditLog,
  createDatabaseTelemetryRecorder,
  ensureAuditLogTable,
  ensureTelemetryTable,
  withAdvisoryLock,
  advisoryLockKeys,
} from './index';
import { collect } from './paginate';

/**
 * Integration tests against a real PostgreSQL 16 (SUITE §3): set BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING
 * (CI service container; `scripts/local-check.sh` starts a throwaway cluster). Without it the suite is reported as
 * skipped, never as passed.
 */
const databases = TestDatabases.create({ ids: ['POSTGRES_16'], disableDocker: true });
const ids = databases.eachSupportedId();
const describeDb = ids.length ? describe : describe.skip;
// Creating a database on a shared cluster can take more than Jest's 5 s default under concurrent load.
jest.setTimeout(30_000);

describeDb('PostgreSQL helpers', () => {
  const [[id]] = ids.length ? ids : [['POSTGRES_16' as const]];

  it('audit log: append-only rows, filters, pagination and full iteration', async () => {
    const knex = await databases.init(id);
    await ensureAuditLogTable(knex, 'test_audit_log');
    await ensureAuditLogTable(knex, 'test_audit_log'); // idempotent
    const audit = createDatabaseAuditLog({ knex, table: 'test_audit_log' });
    for (let i = 0; i < 3; i++) {
      await audit.append({
        actor: i === 1 ? 'b@example.com' : 'a@example.com',
        action: 'x.do',
        target: `t${i}`,
        dryRun: i === 2,
        details: { i },
        occurredAt: new Date(Date.UTC(2026, 11, 6, 10, i)),
      });
    }
    const page = await audit.list({ actor: 'a@example.com', limit: 1 });
    expect(page.total).toBe(2);
    expect(page.items[0]).toMatchObject({ target: 't2', dryRun: true, details: { i: 2 } });
    expect((await collect(audit.iterate())).map(e => e.target)).toEqual(['t2', 't1', 't0']);
  });

  it('two replicas creating the tables at the same time both succeed', async () => {
    const knex = await databases.init(id);
    await Promise.all([ensureAuditLogTable(knex, 'race_audit_log'), ensureAuditLogTable(knex, 'race_audit_log')]);
    await Promise.all([ensureTelemetryTable(knex, 'race_call_telemetry'), ensureTelemetryTable(knex, 'race_call_telemetry')]);
    expect(await knex.schema.hasTable('race_audit_log')).toBe(true);
  });

  it('telemetry: records and purges after the retention', async () => {
    const knex = await databases.init(id);
    await ensureTelemetryTable(knex, 'test_call_telemetry');
    let now = new Date('2026-12-01T00:00:00Z');
    const rec = createDatabaseTelemetryRecorder({ knex, table: 'test_call_telemetry', now: () => now });
    await rec.record({ target: 'serviceusage', operation: 'list', origin: 'JOB', durationMs: 12.4, outcome: 'ok' });
    now = new Date('2026-12-12T00:00:00Z');
    await rec.record({ target: 'serviceusage', operation: 'list', origin: 'UX', durationMs: 3, outcome: 'error' });
    expect(await rec.purge()).toBe(1);
    expect(await knex('test_call_telemetry').count({ n: '*' })).toEqual([{ n: '1' }]);
  });

  it('advisory lock: a second runner does not get the lock while the first holds it', async () => {
    const knex = await databases.init(id);
    let release!: () => void;
    const held = new Promise<void>(r => (release = r));
    const first = withAdvisoryLock(knex, 'job:sync', async () => {
      const second = await withAdvisoryLock(knex, 'job:sync', async () => 'second');
      release();
      return second;
    });
    await held;
    expect(await first).toEqual({ acquired: true, result: { acquired: false } });
    expect(await withAdvisoryLock(knex, 'job:sync', async () => 'again')).toEqual({ acquired: true, result: 'again' });
  });

  it('advisory lock: the session lock is gone once the call returns (no pooled connection keeps it)', async () => {
    const knex = await databases.init(id);
    const [k1, k2] = advisoryLockKeys('plugin-a:held');
    const held = () =>
      knex.raw("select count(*)::int as n from pg_locks where locktype = 'advisory' and classid::bigint = ? and objid::bigint = ? and granted", [
        k1 >>> 0,
        k2 >>> 0,
      ]);
    const during = await withAdvisoryLock(knex, 'held', async () => (await held()).rows[0].n, { pluginId: 'plugin-a' });
    expect(during).toEqual({ acquired: true, result: 1 });
    expect((await held()).rows[0].n).toBe(0);
    await expect(withAdvisoryLock(knex, 'held', async () => Promise.reject(new Error('x')), { pluginId: 'plugin-a' })).rejects.toThrow('x');
    expect((await held()).rows[0].n).toBe(0);
  });

  it('advisory lock: released when the job throws; holds no transaction while the job runs', async () => {
    const knex = await databases.init(id);
    await expect(
      withAdvisoryLock(knex, 'job:boom', async () => {
        const { rows } = await knex.raw("select count(*)::int as n from pg_stat_activity where state = 'idle in transaction' and datname = current_database()");
        expect(rows[0].n).toBe(0);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await withAdvisoryLock(knex, 'job:boom', async () => 'next')).toEqual({ acquired: true, result: 'next' });
  });

  it('advisory lock: keys are per plugin; different names do not exclude each other', async () => {
    const knex = await databases.init(id);
    const out = await withAdvisoryLock(knex, 'sync', async () => ({
      otherPlugin: await withAdvisoryLock(knex, 'sync', async () => 'b', { pluginId: 'plugin-b' }),
      otherName: await withAdvisoryLock(knex, 'other', async () => 'c', { pluginId: 'plugin-a' }),
      same: await withAdvisoryLock(knex, 'sync', async () => 'd', { pluginId: 'plugin-a' }),
    }), { pluginId: 'plugin-a' });
    expect(out).toEqual({ acquired: true, result: { otherPlugin: { acquired: true, result: 'b' }, otherName: { acquired: true, result: 'c' }, same: { acquired: false } } });
    await expect(withAdvisoryLock(knex, 'unprefixed', async () => 1)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('advisory lock: losing the holder connection aborts the job signal and is reported', async () => {
    const knex = await databases.init(id);
    const [k1, k2] = advisoryLockKeys('plugin-a:lost');
    const result = withAdvisoryLock(
      knex,
      'lost',
      async signal => {
        await knex.raw(
          "select pg_terminate_backend(pid) from pg_locks where locktype = 'advisory' and classid::bigint = ? and objid::bigint = ? and granted",
          [k1 >>> 0, k2 >>> 0],
        );
        for (let i = 0; i < 50 && !signal.aborted; i++) await new Promise(r => setTimeout(r, 20));
        return signal.aborted;
      },
      { pluginId: 'plugin-a' },
    );
    await expect(result).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    expect(await withAdvisoryLock(knex, 'lost', async () => 'again', { pluginId: 'plugin-a' })).toEqual({ acquired: true, result: 'again' });
  });
});

if (!ids.length && process.env.GCP_CORE_REQUIRE_PG === '1') {
  throw new Error('GCP_CORE_REQUIRE_PG=1 but BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING is not set');
}
if (!ids.length) {
  // eslint-disable-next-line no-console
  console.warn('PostgreSQL 16 integration tests SKIPPED: BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING is not set');
}
