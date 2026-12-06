import type { LoggerService } from '@backstage/backend-plugin-api';
import { safeErrorSummary } from '@belayline/backstage-plugin-gcp-core-common';
import type { AuditLog } from './audit';

/**
 * The write boundary of the suite (SUITE §5 "Writes"): every external write goes through `shadowWrite()`. In shadow
 * mode the write is not executed; it is logged and audited with `dry_run = true` and `details.outcome =
 * "shadow_skip"`. Executed writes are audited with `dry_run = false` and `details.outcome = "executed"` (or
 * `"failed"` with `details.error` = the suite code and `details.errorMessage` = a redacted message, then the error is
 * rethrown).
 */
export interface ShadowWriteOptions<T> {
  shadowMode: boolean;
  logger: LoggerService;
  /** e.g. `gca.license.assign`. */
  action: string;
  /** e.g. the user e-mail or the project id the write targets. */
  target: string;
  /** Lowercased e-mail of the requester, or `system:<job>`. */
  actor: string;
  audit?: AuditLog;
  reason?: string;
  ticketRef?: string;
  /** Extra audit details (never a token or a directory payload). */
  details?: Record<string, unknown>;
  write: () => Promise<T>;
}

/** Whether the write ran; `shadow_skip` when shadow mode held it back. */
export type ShadowWriteResult<T> = { executed: true; result: T } | { executed: false; outcome: 'shadow_skip' };

/** Runs an external write unless shadow mode is on, and audits both cases (SUITE.md §5). */
export async function shadowWrite<T>(options: ShadowWriteOptions<T>): Promise<ShadowWriteResult<T>> {
  const base = {
    actor: options.actor,
    action: options.action,
    target: options.target,
    reason: options.reason,
    ticketRef: options.ticketRef,
  };
  if (options.shadowMode) {
    options.logger.info('Write skipped (shadow mode)', { action: options.action, target: options.target });
    await options.audit?.append({ ...base, dryRun: true, details: { ...options.details, outcome: 'shadow_skip' } });
    return { executed: false, outcome: 'shadow_skip' };
  }
  try {
    const result = await options.write();
    await options.audit?.append({ ...base, dryRun: false, details: { ...options.details, outcome: 'executed' } });
    return { executed: true, result };
  } catch (error) {
    const safe = safeErrorSummary(error);
    options.logger.warn('Write failed', { action: options.action, target: options.target, error: safe.code });
    await options.audit
      ?.append({
        ...base,
        dryRun: false,
        // Only the suite code and a redacted message: raw provider text may quote credentialed URLs or tokens.
        details: { ...options.details, outcome: 'failed', error: safe.code, errorMessage: safe.message },
      })
      .catch(() => undefined);
    throw error;
  }
}
