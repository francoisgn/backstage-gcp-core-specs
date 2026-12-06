import type { LoggerService } from '@backstage/backend-plugin-api';
import type { ItsmRecordInput, ItsmRecordResult } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { logField } from '../helpers/logField';

/** Optional ticket recording of changes (spec §3.2). An implementation never throws: it returns `failed`. */
export interface GcpItsmHook {
  readonly id: string;
  recordEvent(input: ItsmRecordInput): Promise<ItsmRecordResult>;
}

/** `log` mode: writes one structured line (no details payload; fields redacted, one line) and records nothing externally. */
export function createLogItsmHook(logger: LoggerService): GcpItsmHook {
  return {
    id: 'log',
    async recordEvent(input) {
      logger.info('ITSM event (log mode, no ticket)', {
        plugin: logField(input.plugin),
        action: logField(input.action),
        actor: logField(input.actorEmail),
        projectId: logField(input.projectId),
      });
      return { status: 'skipped' };
    },
  };
}

/** Deterministic in-memory tracker: tickets `SIM-1`, `SIM-2`…; `events` is inspectable in tests. */
export function createSimulatedItsmHook(options: { baseUrl?: string } = {}) {
  const baseUrl = options.baseUrl ?? 'https://itsm.example.com/browse';
  const events: Array<ItsmRecordInput & { ticketKey: string }> = [];
  const hook: GcpItsmHook & { events: typeof events } = {
    id: 'simulated',
    events,
    async recordEvent(input) {
      const ticketKey = `SIM-${events.length + 1}`;
      events.push({ ...input, ticketKey });
      return { status: 'recorded', ticketKey, ticketUrl: `${baseUrl}/${ticketKey}` };
    },
  };
  return hook;
}

export { createJiraItsmHook, createGitlabIssueItsmHook, createGithubIssueItsmHook, createWebhookItsmHook } from './real';
