import { stringifyEntityRef } from '@backstage/catalog-model';
import type { Config } from '@backstage/config';
import { createTransport } from 'nodemailer';
import type { LoggerService } from '@backstage/backend-plugin-api';
import { GcpCoreError, isValidEmail, normalizeEmail, NotificationMessage, NotificationResult } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { CatalogUser } from '../directory/real';
import { createRefusedEmailLog } from '../helpers/refusedEmails';
import { safeLink } from '../helpers/safeLink';
import type { TelemetryRecorder } from '../helpers/telemetry';
import type { NotificationProvider } from './index';

/** The part of a nodemailer transport gcp-core uses (`transporter.sendMail`, https://nodemailer.com/usage/). */
export interface SmtpTransport {
  sendMail(mail: { from: string; to: string[]; cc?: string[]; subject: string; text: string; html?: string }): Promise<unknown>;
}

/** The message link, only when it is an https URL (NotificationMessage.link); anything else is dropped. */
const linkOf = (m: NotificationMessage) => safeLink(m.link);
const withLink = (m: NotificationMessage) => (linkOf(m) ? `${m.text}\n\n${linkOf(m)}` : m.text);

/**
 * Trimmed, lowercased, deduplicated, valid e-mails only; an address outside the suite's format is dropped and logged
 * once through `logger` (createRefusedEmailLog).
 */
const recipientsWith = (logger?: Pick<LoggerService, 'warn'>) => {
  const refused = createRefusedEmailLog('notifications', logger);
  return (list: string[]) =>
    [
      ...new Set(
        list.flatMap(raw => {
          const e = normalizeEmail(String(raw));
          if (isValidEmail(e)) return [e];
          refused(raw);
          return [];
        }),
      ),
    ];
};

/**
 * Builds the nodemailer SMTP transport from `gcpCore.notifications.smtp` (decision #29). Option names from
 * nodemailer 10 `dist/cjs/smtp-connection/index.d.ts` (`host`, `port`, `secure`, `requireTLS`) and
 * `smtp-transport/index.d.ts` (`auth: { user, pass }`); https://nodemailer.com/smtp/. STARTTLS is required unless
 * `secure` (implicit TLS) or `requireTls: false` (a plain internal relay, stated explicitly), so a password never
 * travels in clear by default.
 */
export function createSmtpTransportFromConfig(smtp: Config | undefined): SmtpTransport {
  const host = smtp?.getOptionalString('host');
  if (!host) {
    throw new GcpCoreError('CONFIG_INVALID', 'gcpCore.notifications.smtp.host is required in smtp mode (or pass overrides.smtpTransport)');
  }
  const secure = smtp?.getOptionalBoolean('secure') ?? false;
  const user = smtp?.getOptionalString('username');
  const pass = smtp?.getOptionalString('password');
  if (pass && !user) throw new GcpCoreError('CONFIG_INVALID', 'gcpCore.notifications.smtp.password needs gcpCore.notifications.smtp.username');
  return createTransport({
    host,
    port: smtp?.getOptionalNumber('port') ?? (secure ? 465 : 587),
    secure,
    ...(secure ? {} : { requireTLS: smtp?.getOptionalBoolean('requireTls') ?? true }),
    ...(user ? { auth: { user, pass } } : {}),
  });
}

/**
 * `smtp`: sends through nodemailer, built from configuration or injected (`overrides.smtpTransport`). Never throws:
 * a delivery failure is `failed` with a fixed reason (the SMTP server's text may quote addresses).
 */
export function createSmtpNotificationProvider(options: {
  transport: SmtpTransport;
  from: string;
  telemetry?: TelemetryRecorder;
  /** Where a recipient outside the suite's e-mail format is reported (once per address); optional. */
  logger?: Pick<LoggerService, 'warn'>;
}): NotificationProvider {
  const recipients = recipientsWith(options.logger);
  if (!options.from) throw new GcpCoreError('CONFIG_INVALID', 'gcpCore.notifications.smtp.from is required');
  return {
    id: 'smtp',
    async send(message) {
      const to = recipients(message.to);
      const cc = recipients(message.cc ?? []).filter(e => !to.includes(e));
      if (to.length === 0) return { status: 'skipped', provider: 'smtp', reason: 'no-recipient' };
      try {
        const send = () =>
          options.transport.sendMail({
            from: options.from,
            to,
            ...(cc.length ? { cc } : {}),
            subject: message.subject,
            text: withLink(message),
            ...(message.html ? { html: message.html } : {}),
          });
        await (options.telemetry ? options.telemetry.track({ target: 'smtp', operation: 'mail.send', origin: 'JOB' }, send) : send());
        return { status: 'sent', provider: 'smtp' };
      } catch {
        return { status: 'failed', provider: 'smtp', error: 'SMTP send failed' };
      }
    },
  };
}

/**
 * The part of Backstage's `NotificationService` (`@backstage/plugin-notifications-node`) gcp-core uses (`send` with
 * entity recipients, https://backstage.io/docs/notifications/). Kept structural so a test or an adopter can pass a stub.
 */
export interface BackstageNotificationSink {
  send(options: {
    recipients: { type: 'entity'; entityRef: string | string[] };
    payload: { title: string; description?: string; link?: string; severity?: 'critical' | 'high' | 'normal' | 'low'; topic?: string };
  }): Promise<void>;
}

/**
 * `backstage-notifications`: recipients (e-mails) become user entities through the catalog, then one notification is
 * sent to all of them. The default service factory attaches Backstage's `notificationService`
 * (an adopter module can still attach its own with `attachGcpCoreNotificationService`); before that, a send is `failed`. E-mails without a catalog user are dropped and counted in `unmatchedRecipients` (never logged).
 */
export function createBackstageNotificationProvider(options: {
  sink: () => BackstageNotificationSink | undefined;
  users: { findUsersByEmail(emails: string[]): Promise<CatalogUser[]> };
  /** Where a recipient outside the suite's e-mail format is reported (once per address); optional. */
  logger?: Pick<LoggerService, 'warn'>;
}): NotificationProvider {
  const recipients = recipientsWith(options.logger);
  return {
    id: 'backstage-notifications',
    async send(message): Promise<NotificationResult> {
      const sink = options.sink();
      if (!sink) return { status: 'failed', provider: 'backstage-notifications', error: 'notification service not attached' };
      const emails = recipients([...message.to, ...(message.cc ?? [])]);
      if (emails.length === 0) return { status: 'skipped', provider: 'backstage-notifications', reason: 'no-recipient' };
      try {
        // Trust boundary: whoever can register a User entity with someone's e-mail would receive that person's
        // notifications (HOW_TO_INTEGRATE.md). An e-mail claimed by several entities therefore reaches none of them,
        // and only entities whose e-mail was asked for are kept.
        const claims = new Map<string, CatalogUser[]>();
        for (const u of await options.users.findUsersByEmail(emails)) {
          const e = normalizeEmail(u.spec?.profile?.email ?? '');
          if (emails.includes(e)) claims.set(e, [...(claims.get(e) ?? []), u]);
        }
        const users = [...claims.values()].filter(list => list.length === 1).map(([u]) => u);
        const refs = [...new Set(users.map(u => stringifyEntityRef({ kind: 'user', namespace: u.metadata.namespace ?? 'default', name: u.metadata.name })))].sort();
        if (refs.length === 0) return { status: 'skipped', provider: 'backstage-notifications', reason: 'no-recipient' };
        await sink.send({
          recipients: { type: 'entity', entityRef: refs },
          payload: {
            title: message.subject,
            description: message.text,
            ...(linkOf(message) ? { link: linkOf(message) } : {}),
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
