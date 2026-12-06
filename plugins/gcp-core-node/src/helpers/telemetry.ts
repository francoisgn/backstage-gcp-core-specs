import type { Knex } from 'knex';
import {
  GcpCoreError,
  TELEMETRY_RETENTION_DAYS,
  TelemetryEvent,
  TelemetryOrigin,
  TelemetryOutcome,
} from '@belayline/backstage-plugin-gcp-core-common';
import { assertTableName } from './tableName';

/**
 * Outbound call telemetry (SUITE §5): target, operation, origin UX/JOB/ADMIN, duration_ms, outcome; 10-day
 * retention. Never records a payload, a token or a user identity.
 */
export interface TelemetryRecorder {
  record(event: TelemetryEvent): Promise<void>;
  /** Times `fn`, records `ok` or `error`, and rethrows. */
  track<T>(
    call: { target: string; operation: string; origin: TelemetryOrigin },
    fn: () => Promise<T>,
  ): Promise<T>;
  /** Deletes the events older than the retention (default 10 days); returns the count deleted. */
  purge(retentionDays?: number): Promise<number>;
}

/** Retention must be a finite number of days ≥ 1 (NaN or a negative value would delete everything or nothing). */
function checkRetention(days: number): void {
  if (!Number.isFinite(days) || days < 1)
    throw new GcpCoreError(
      'INVALID_REQUEST',
      'telemetry retention must be at least 1 day',
    );
}

function makeTrack(
  record: (e: TelemetryEvent) => Promise<void>,
  now: () => number,
) {
  return async <T>(
    call: { target: string; operation: string; origin: TelemetryOrigin },
    fn: () => Promise<T>,
  ): Promise<T> => {
    const start = now();
    let outcome: TelemetryOutcome = 'ok';
    try {
      return await fn();
    } catch (e) {
      outcome = 'error';
      throw e;
    } finally {
      // Telemetry must never break the call it measures.
      await record({
        ...call,
        durationMs: Math.max(0, now() - start),
        outcome,
      }).catch(() => undefined);
    }
  };
}

/** In-memory recorder for tests and simulated mode; `events` is inspectable. */
export function createInMemoryTelemetryRecorder(
  options: { now?: () => Date; maxEvents?: number } = {},
) {
  const now = options.now ?? (() => new Date());
  const events: Required<TelemetryEvent>[] = [];
  const record = async (event: TelemetryEvent) => {
    events.push({ ...event, occurredAt: event.occurredAt ?? now() });
    if (options.maxEvents !== undefined && events.length > options.maxEvents)
      events.splice(0, events.length - options.maxEvents);
  };
  const recorder: TelemetryRecorder & { events: Required<TelemetryEvent>[] } = {
    events,
    record,
    track: makeTrack(record, () => now().getTime()),
    async purge(retentionDays = TELEMETRY_RETENTION_DAYS) {
      checkRetention(retentionDays);
      const limit = now().getTime() - retentionDays * 86_400_000;
      const before = events.length;
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].occurredAt.getTime() < limit) events.splice(i, 1);
      }
      return before - events.length;
    },
  };
  return recorder;
}

/** Creates the telemetry table if missing (idempotent; call it from the plugin's start-up or a migration). */
export async function ensureTelemetryTable(
  knex: Knex,
  table: string,
): Promise<void> {
  assertTableName(table, '_call_telemetry');
  if (await knex.schema.hasTable(table)) return;
  try {
    await knex.schema.createTable(table, t => {
      t.bigIncrements('id').primary();
      t.timestamp('occurred_at', { useTz: true })
        .notNullable()
        .defaultTo(knex.fn.now());
      t.string('target', 255).notNullable();
      t.string('operation', 255).notNullable();
      t.string('origin', 16).notNullable();
      t.integer('duration_ms').notNullable();
      t.string('outcome', 32).notNullable();
      t.index(['occurred_at']);
    });
  } catch (err) {
    // Another replica created it between the check and the create (start-up race): fine.
    if (!(await knex.schema.hasTable(table))) throw err;
  }
}

/** PostgreSQL recorder on `<prefix>_call_telemetry` (create it with `ensureTelemetryTable`). */
export function createDatabaseTelemetryRecorder(options: {
  knex: Knex;
  table: string;
  now?: () => Date;
}): TelemetryRecorder {
  const { knex, table } = options;
  assertTableName(table, '_call_telemetry');
  const now = options.now ?? (() => new Date());
  const record = async (event: TelemetryEvent) => {
    await knex(table).insert({
      occurred_at: event.occurredAt ?? now(),
      target: event.target,
      operation: event.operation,
      origin: event.origin,
      duration_ms: Math.round(event.durationMs),
      outcome: event.outcome,
    });
  };
  return {
    record,
    track: makeTrack(record, () => now().getTime()),
    async purge(retentionDays = TELEMETRY_RETENTION_DAYS) {
      checkRetention(retentionDays);
      const limit = new Date(now().getTime() - retentionDays * 86_400_000);
      return knex(table).where('occurred_at', '<', limit).delete();
    },
  };
}
