import type { LoggerService } from '@backstage/backend-plugin-api';
import type { NotificationMessage, NotificationResult } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { logField } from '../helpers/logField';

/**
 * Sends a message to people (SUITE §4 notify): `smtp`, `log`, `backstage-notifications`, `simulated`. A provider
 * never throws for a delivery failure: it returns `failed` so the caller can audit it.
 */
export interface NotificationProvider {
  readonly id: string;
  send(message: NotificationMessage): Promise<NotificationResult>;
}

/** `log` mode: one line with the topic, subject (redacted, one line) and recipient count (no body, no addresses). */
export function createLogNotificationProvider(logger: LoggerService): NotificationProvider {
  return {
    id: 'log',
    async send(message) {
      logger.info('Notification (log mode, not sent)', {
        topic: logField(message.topic ?? ''),
        subject: logField(message.subject),
        recipients: message.to.length,
      });
      return { status: 'skipped', provider: 'log', reason: 'log-only' };
    },
  };
}

/** In-memory outbox for tests and the dev app. */
export function createSimulatedNotificationProvider() {
  const outbox: NotificationMessage[] = [];
  const provider: NotificationProvider & { outbox: NotificationMessage[] } = {
    id: 'simulated',
    outbox,
    async send(message) {
      if (message.to.length === 0) return { status: 'skipped', provider: 'simulated', reason: 'no-recipient' };
      outbox.push(message);
      return { status: 'sent', provider: 'simulated' };
    },
  };
  return provider;
}

export * from './real';
