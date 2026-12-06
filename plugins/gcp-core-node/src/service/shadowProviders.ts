import type { LoggerService } from '@backstage/backend-plugin-api';
import type { GcpGitOpsProvider } from '../gitops';
import { planMutations } from '../gitops/mutations';
import type { AuditLog } from '../helpers/audit';
import { shadowWrite } from '../helpers/shadowWrite';
import type { GcpItsmHook } from '../itsm';
import type { NotificationProvider } from '../notify';

/** What the shadow wrappers need: the switch, a logger and, when the adopter gives one, an audit log. */
export interface ShadowContext {
  shadowMode: boolean;
  logger: LoggerService;
  audit?: AuditLog;
}

/** Providers that never write outside the process: they need no wrapper. */
const LOCAL = new Set(['log', 'simulated']);

/**
 * Routes the ticket creation of any ITSM hook, built-in or override, through `shadowWrite()` (SUITE.md §5): in
 * shadow mode nothing is recorded, the skip is logged and audited, and the result is `skipped`.
 */
export function shadowItsmHook(hook: GcpItsmHook, ctx: ShadowContext): GcpItsmHook {
  if (LOCAL.has(hook.id)) return hook;
  return {
    id: hook.id,
    async recordEvent(input) {
      const r = await shadowWrite({
        ...ctx,
        action: 'gcpcore.itsm.record',
        target: input.projectId ?? input.plugin,
        actor: input.actorEmail,
        details: { hook: hook.id, plugin: input.plugin, event: input.action },
        write: () => hook.recordEvent(input),
      });
      return r.executed ? r.result : { status: 'skipped' };
    },
  };
}

/** Same boundary for notifications: in shadow mode no message leaves (returns `skipped`). */
export function shadowNotificationProvider(provider: NotificationProvider, ctx: ShadowContext): NotificationProvider {
  if (LOCAL.has(provider.id)) return provider;
  return {
    id: provider.id,
    async send(message) {
      const r = await shadowWrite({
        ...ctx,
        action: 'gcpcore.notification.send',
        target: message.topic ?? 'notification',
        actor: 'system:gcp-core',
        // A count, never the addresses or the body (SUITE.md §5 "Logs").
        details: { provider: provider.id, recipients: message.to.length + (message.cc?.length ?? 0) },
        write: () => provider.send(message),
      });
      return r.executed ? r.result : { status: 'skipped', provider: provider.id };
    },
  };
}

/**
 * Same boundary for GitOps: in shadow mode the change is planned from the provider's reads (the preview stays
 * available) and the provider is never asked to write, built-in or override alike.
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
