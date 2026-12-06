import type { Knex } from 'knex';
import type { AuditEntry } from '@belayline/backstage-plugin-gcp-core-common';
import { assertTableName } from './tableName';

/**
 * Append-only audit log `<prefix>_audit_log` (SUITE §5 "Audit"): id, occurred_at, actor, action, target, reason,
 * ticket_ref, dry_run, details_json. There is no update nor delete in this API.
 */
export interface AuditQuery {
  actor?: string;
  action?: string;
  target?: string;
  from?: Date;
  to?: Date;
  /** Default 50, at most 1000. */
  limit?: number;
  offset?: number;
}

/** Append-only audit trail: no update, no delete. */
export interface AuditLog {
  append(entry: AuditEntry): Promise<void>;
  /** Newest first, with the total count of matching rows (for pagination). */
  list(
    query?: AuditQuery,
  ): Promise<{
    items: Required<Pick<AuditEntry, 'id' | 'occurredAt'>>[] & AuditEntry[];
    total: number;
  }>;
  /** Every matching row, newest first, in pages of 500: for full CSV exports. */
  iterate(
    query?: Omit<AuditQuery, 'limit' | 'offset'>,
  ): AsyncGenerator<AuditEntry>;
}

const clampLimit = (n?: number) => Math.min(Math.max(n ?? 50, 1), 1000);

/** Creates the audit table if missing (idempotent). */
export async function ensureAuditLogTable(
  knex: Knex,
  table: string,
): Promise<void> {
  assertTableName(table, '_audit_log');
  if (await knex.schema.hasTable(table)) return;
  try {
    await knex.schema.createTable(table, t => {
      t.bigIncrements('id').primary();
      t.timestamp('occurred_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());
      t.string('actor', 320).notNullable();
      t.string('action', 128).notNullable();
      t.string('target', 512).notNullable();
      t.text('reason');
      t.string('ticket_ref', 255);
      t.boolean('dry_run').notNullable().defaultTo(false);
      t.jsonb('details_json');
      t.index(['occurred_at']);
      t.index(['actor']);
      t.index(['target']);
    });
  } catch (err) {
    // Another replica created it between the check and the create (start-up race): fine.
    if (!(await knex.schema.hasTable(table))) throw err;
  }
}

/** Audit log stored in the plugin database table created by `ensureAuditLogTable`. */
export function createDatabaseAuditLog(options: {
  knex: Knex;
  table: string;
}): AuditLog {
  const { knex, table } = options;
  assertTableName(table, '_audit_log');
  const where = (q: Knex.QueryBuilder, f: AuditQuery) => {
    if (f.actor) q.where('actor', f.actor);
    if (f.action) q.where('action', f.action);
    if (f.target) q.where('target', f.target);
    if (f.from) q.where('occurred_at', '>=', f.from);
    if (f.to) q.where('occurred_at', '<', f.to);
    return q;
  };
  const toEntry = (r: any): AuditEntry => ({
    id: Number(r.id),
    occurredAt: new Date(r.occurred_at),
    actor: r.actor,
    action: r.action,
    target: r.target,
    ...(r.reason ? { reason: r.reason } : {}),
    ...(r.ticket_ref ? { ticketRef: r.ticket_ref } : {}),
    dryRun: !!r.dry_run,
    ...(r.details_json
      ? {
          details:
            typeof r.details_json === 'string'
              ? JSON.parse(r.details_json)
              : r.details_json,
        }
      : {}),
  });
  const log: AuditLog = {
    async append(e) {
      await knex(table).insert({
        ...(e.occurredAt ? { occurred_at: e.occurredAt } : {}),
        actor: e.actor,
        action: e.action,
        target: e.target,
        reason: e.reason ?? null,
        ticket_ref: e.ticketRef ?? null,
        dry_run: e.dryRun,
        details_json: e.details ? JSON.stringify(e.details) : null,
      });
    },
    async list(query = {}) {
      const [{ count }] = await where(knex(table), query).count({ count: '*' });
      const rows = await where(knex(table), query)
        .orderBy([
          { column: 'occurred_at', order: 'desc' },
          { column: 'id', order: 'desc' },
        ])
        .limit(clampLimit(query.limit))
        .offset(Math.max(query.offset ?? 0, 0));
      return { items: rows.map(toEntry) as any, total: Number(count) };
    },
    async *iterate(query = {}) {
      for (let offset = 0; ; offset += 500) {
        const { items } = await log.list({ ...query, limit: 500, offset });
        yield* items;
        if (items.length < 500) return;
      }
    },
  };
  return log;
}

/** In-memory audit log for tests and simulated mode; `entries` is inspectable. */
export function createInMemoryAuditLog(options: { now?: () => Date } = {}) {
  const now = options.now ?? (() => new Date());
  const entries: AuditEntry[] = [];
  const match = (e: AuditEntry, f: AuditQuery) =>
    (!f.actor || e.actor === f.actor) &&
    (!f.action || e.action === f.action) &&
    (!f.target || e.target === f.target) &&
    (!f.from || e.occurredAt! >= f.from) &&
    (!f.to || e.occurredAt! < f.to);
  const log: AuditLog & { entries: AuditEntry[] } = {
    entries,
    async append(e) {
      entries.push({
        ...e,
        id: entries.length + 1,
        occurredAt: e.occurredAt ?? now(),
      });
    },
    async list(query = {}) {
      const all = entries
        .filter(e => match(e, query))
        .sort(
          (a, b) =>
            b.occurredAt!.getTime() - a.occurredAt!.getTime() || b.id! - a.id!,
        );
      const offset = Math.max(query.offset ?? 0, 0);
      return {
        items: all.slice(offset, offset + clampLimit(query.limit)) as any,
        total: all.length,
      };
    },
    async *iterate(query = {}) {
      yield* (await log.list({ ...query, limit: 1000, offset: 0 })).items;
      for (let offset = 1000; ; offset += 1000) {
        const { items } = await log.list({ ...query, limit: 1000, offset });
        if (!items.length) return;
        yield* items;
      }
    },
  };
  return log;
}
