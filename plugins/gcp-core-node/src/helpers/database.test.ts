import { TestDatabases } from '@backstage/backend-test-utils';
import {
  createDatabaseAuditLog,
  createDatabaseTelemetryRecorder,
  ensureAuditLogTable,
  ensureTelemetryTable,
  withAdvisoryLock,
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
});

if (!ids.length && process.env.GCP_CORE_REQUIRE_PG === '1') {
  throw new Error('GCP_CORE_REQUIRE_PG=1 but BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING is not set');
}
if (!ids.length) {
  // eslint-disable-next-line no-console
  console.warn('PostgreSQL 16 integration tests SKIPPED: BACKSTAGE_TEST_DATABASE_POSTGRES16_CONNECTION_STRING is not set');
}
