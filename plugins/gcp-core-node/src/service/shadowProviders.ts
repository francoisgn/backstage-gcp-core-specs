import type { LoggerService } from '@backstage/backend-plugin-api';
import { safeErrorSummary } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { GcpGitOpsProvider } from '../gitops';
import { planMutations } from '../gitops/mutations';
import type { AuditLog } from '../helpers/audit';
import { isAuditAfterWriteError, shadowWrite } from '../helpers/shadowWrite';
import type { GcpItsmHook } from '../itsm';
import type { NotificationProvider } from '../notify';

/** What the shadow wrappers need: the switch, a logger and, when the adopter gives one, an audit log. */
export interface ShadowContext {
  shadowMode: boolean;
  logger: LoggerService;
  audit?: AuditLog;
}

/**
 * Built-in modes that never write outside the process (`log`, `simulated`): the service leaves them unwrapped. The
 * decision is made by the service on the mode it built, never on a provider's `id`, so an override cannot skip the
 * boundary by calling itself `log`.
 */
export const LOCAL_MODES: ReadonlySet<string> = new Set(['log', 'simulated']);

const AUDIT_WARNING = 'audit row not stored';

/** Audit outcome of a `recorded | sent / skipped / failed` result: what the provider did, with its error code. */
function statusOutcome(done: string) {
  return (r: { status: string; error?: string }) =>
    r.status === done ? { outcome: 'executed' } : { outcome: r.status, ...(r.error ? { error: r.error } : {}) };
}

/**
 * Routes the ticket creation of any ITSM hook through `shadowWrite()` (SUITE.md §5): in shadow mode nothing is
 * recorded, the skip is logged and audited, and the result is `skipped`. The audit row carries the hook's own outcome
 * (`executed`, `failed` with its code, `skipped`). Like every hook it never throws: an audit failure becomes a warning,
 * a hook that throws becomes `failed`.
 */
export function shadowItsmHook(hook: GcpItsmHook, ctx: ShadowContext): GcpItsmHook {
  return {
    id: hook.id,
    async recordEvent(input) {
      try {
        const r = await shadowWrite({
          ...ctx,
          action: 'gcpcore.itsm.record',
          target: input.projectId ?? input.plugin,
          actor: input.actorEmail,
          details: { hook: hook.id, plugin: input.plugin, event: input.action },
          write: () => hook.recordEvent(input),
          outcomeOf: statusOutcome('recorded'),
        });
        return r.executed ? r.result : { status: 'skipped' };
      } catch (err) {
        if (isAuditAfterWriteError(err)) {
          const done = err.result as Awaited<ReturnType<GcpItsmHook['recordEvent']>>;
          return { ...done, warnings: [...(done.warnings ?? []), AUDIT_WARNING] };
        }
        if (ctx.shadowMode) return { status: 'skipped', warnings: [AUDIT_WARNING] };
        return { status: 'failed', error: safeErrorSummary(err).code };
      }
    },
  };
}

/**
 * Same boundary for notifications: in shadow mode no message leaves (returns `skipped` with reason `shadow`); out of
 * shadow mode the provider's own result, reason included, is returned as is. Never throws either.
 */
export function shadowNotificationProvider(provider: NotificationProvider, ctx: ShadowContext): NotificationProvider {
  return {
    id: provider.id,
    async send(message) {
      try {
        const r = await shadowWrite({
          ...ctx,
          action: 'gcpcore.notification.send',
          target: message.topic ?? 'notification',
          actor: 'system:gcp-core',
          // A count, never the addresses or the body (SUITE.md §5 "Logs").
          details: { provider: provider.id, recipients: message.to.length + (message.cc?.length ?? 0) },
          write: () => provider.send(message),
          outcomeOf: statusOutcome('sent'),
        });
        return r.executed ? r.result : { status: 'skipped', provider: provider.id, reason: 'shadow' };
      } catch (err) {
        if (isAuditAfterWriteError(err)) {
          const done = err.result as Awaited<ReturnType<NotificationProvider['send']>>;
          return { ...done, warnings: [...(done.warnings ?? []), AUDIT_WARNING] };
        }
        if (ctx.shadowMode) return { status: 'skipped', provider: provider.id, reason: 'shadow', warnings: [AUDIT_WARNING] };
        return { status: 'failed', provider: provider.id, error: safeErrorSummary(err).code };
      }
    },
  };
}

/**
 * Same boundary for GitOps: in shadow mode the change is planned from the provider's reads (the preview stays
 * available) and the provider is never asked to write, built-in or override alike. Out of shadow mode the audit row
 * says `executed` for an opened change request, `no_change` when there was nothing to write.
 */
export function shadowGitOpsProvider(provider: GcpGitOpsProvider, ctx: ShadowContext): GcpGitOpsProvider {
  return {
    id: provider.id,
    readFile: (...a) => provider.readFile(...a),
    readFileVersion: (...a) => provider.readFileVersion(...a),
    getChangeRequestState: ref => provider.getChangeRequestState(ref),
    getPipelineStatus: ref => provider.getPipelineStatus(ref),
    async openChangeRequest(input) {
      if (!ctx.shadowMode) {
        const r = await shadowWrite({
          ...ctx,
          action: 'gcpcore.gitops.change_request.open',
          target: input.repository,
          actor: input.actorEmail,
          details: { provider: provider.id, branch: input.branch },
          write: () => provider.openChangeRequest(input),
          outcomeOf: res => ({ outcome: res.status === 'opened' ? 'executed' : res.status }),
        });
        return r.executed ? r.result : { status: 'shadow_skip', files: [] };
      }
      const files = await planMutations(input.mutations, p => provider.readFile(input.repository, p, input.baseBranch));
      if (files.length === 0) return { status: 'no_change', files };
      await shadowWrite({
        ...ctx,
        action: 'gcpcore.gitops.change_request.open',
        target: input.repository,
        actor: input.actorEmail,
        details: { provider: provider.id, branch: input.branch, files: files.map(f => f.path) },
        write: async () => undefined,
      });
      return { status: 'shadow_skip', files };
    },
  };
}
