import { stringifyEntityRef } from '@backstage/catalog-model';
import { GcpCoreError, isValidEmail, normalizeEmail, NotificationMessage, NotificationResult } from '@belayline/backstage-plugin-gcp-core-common';
import type { CatalogUser } from '../directory/real';
import type { NotificationProvider } from './index';

/** The part of a nodemailer transport gcp-core uses (`transporter.sendMail`, https://nodemailer.com/usage/). */
export interface SmtpTransport {
  sendMail(mail: { from: string; to: string[]; cc?: string[]; subject: string; text: string; html?: string }): Promise<unknown>;
}

const withLink = (m: NotificationMessage) => (m.link ? `${m.text}\n\n${m.link}` : m.text);

/**
 * `smtp`: sends through a nodemailer-compatible transport the adopter injects
 * (`overrides.smtpTransport = nodemailer.createTransport({...})`), until the dependency decision (#29). Never throws:
 * a delivery failure is `failed` with a fixed reason (the SMTP server's text may quote addresses).
 */
/** Trimmed, lowercased, deduplicated, valid e-mails only. */
const recipients = (list: string[]) => [...new Set(list.map(e => normalizeEmail(e)).filter(e => isValidEmail(e)))];

export function createSmtpNotificationProvider(options: { transport: SmtpTransport; from: string }): NotificationProvider {
  if (!options.from) throw new GcpCoreError('CONFIG_INVALID', 'gcpCore.notifications.smtp.from is required');
  return {
    id: 'smtp',
    async send(message) {
      const to = recipients(message.to);
      const cc = recipients(message.cc ?? []).filter(e => !to.includes(e));
      if (to.length === 0) return { status: 'skipped', provider: 'smtp' };
      try {
        await options.transport.sendMail({
          from: options.from,
          to,
          ...(cc.length ? { cc } : {}),
          subject: message.subject,
          text: withLink(message),
          ...(message.html ? { html: message.html } : {}),
        });
        return { status: 'sent', provider: 'smtp' };
      } catch {
        return { status: 'failed', provider: 'smtp', error: 'SMTP send failed' };
      }
    },
  };
}

/**
 * The part of Backstage's `NotificationService` gcp-core uses (`send` with entity recipients,
 * https://backstage.io/docs/notifications/). Declared structurally so `-node` does not depend on the notifications
 * packages until #29 is decided.
 */
export interface BackstageNotificationSink {
  send(options: {
    recipients: { type: 'entity'; entityRef: string | string[] };
    payload: { title: string; description?: string; link?: string; severity?: 'critical' | 'high' | 'normal' | 'low'; topic?: string };
  }): Promise<void>;
}

/**
 * `backstage-notifications`: recipients (e-mails) become user entities through the catalog, then one notification is
 * sent to all of them. The sink is attached at start by an adopter module (`attachGcpCoreNotificationService`);
 * before that, a send is `failed`. E-mails without a catalog user are dropped and counted in `unmatchedRecipients` (never logged).
 */
export function createBackstageNotificationProvider(options: {
  sink: () => BackstageNotificationSink | undefined;
  users: { findUsersByEmail(emails: string[]): Promise<CatalogUser[]> };
}): NotificationProvider {
  return {
    id: 'backstage-notifications',
    async send(message): Promise<NotificationResult> {
      const sink = options.sink();
      if (!sink) return { status: 'failed', provider: 'backstage-notifications', error: 'notification service not attached' };
      const emails = recipients([...message.to, ...(message.cc ?? [])]);
      if (emails.length === 0) return { status: 'skipped', provider: 'backstage-notifications' };
      try {
        const users = await options.users.findUsersByEmail(emails);
        const refs = [...new Set(users.map(u => stringifyEntityRef({ kind: 'user', namespace: u.metadata.namespace ?? 'default', name: u.metadata.name })))].sort();
        if (refs.length === 0) return { status: 'skipped', provider: 'backstage-notifications' };
        await sink.send({
          recipients: { type: 'entity', entityRef: refs },
          payload: {
            title: message.subject,
            description: message.text,
            ...(message.link ? { link: message.link } : {}),
            severity: message.severity ?? 'normal',
            ...(message.topic ? { topic: message.topic } : {}),
          },
        });
        const matched = new Set(users.map(u => normalizeEmail(u.spec?.profile?.email ?? '')));
        const unmatched = emails.filter(e => !matched.has(e)).length;
        return { status: 'sent', provider: 'backstage-notifications', ...(unmatched ? { unmatchedRecipients: unmatched } : {}) };
      } catch {
        return { status: 'failed', provider: 'backstage-notifications', error: 'notification send failed' };
      }
    },
  };
}
