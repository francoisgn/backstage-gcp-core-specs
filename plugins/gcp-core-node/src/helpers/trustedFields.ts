import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * Fields a plugin sets itself (plugin id, action, project id, actor e-mail, dates) are written into tickets, merge
 * request titles and commit messages as they are, so that they can be copied and searched. They are not neutralised
 * like user text (helpers/inertText): they are checked against a strict format instead, and a value outside it is
 * refused (INVALID_REQUEST), never rewritten. The formats hold no forge or Markdown markup: no `#`, `!`, `&`, `$`, `/`,
 * `:`, `[`, `(`, `<`, `|`, `{`, space, no `@` after a non-word character, no `www.` host.
 */
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const FORMATS = {
  /** Backstage plugin id, kebab case (e.g. `gcp-api-allowlist`). */
  plugin: /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,
  /** Dotted action name (e.g. `api.toggle`, `threshold_request.create`); a `www` segment is refused (autolink). */
  action: /^(?!(?:.*\.)?www(?:\.|$))[a-z][a-z0-9_]*(?:[.-][a-z0-9_]+)*$/,
  /** Project id syntax (https://docs.cloud.google.com/resource-manager/docs/creating-managing-projects#before_you_begin). */
  projectId: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
  /**
   * Lowercased e-mail (SUITE.md §5 "Identity"), common address characters only; the local part ends with a letter,
   * digit or `_`, so the `@` always follows a word character and cannot open a mention.
   */
  actorEmail: new RegExp(`^[a-z0-9_](?:[a-z0-9._%+'-]{0,62}[a-z0-9_])?@${LABEL}(?:\\.${LABEL})*\\.[a-z]{2,63}$`),
  /** ISO 8601 date, or date and time with an optional fraction and offset. */
  date: /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/,
} as const;

const MAX_LENGTH: Record<TrustedFieldKind, number> = { plugin: 64, action: 100, projectId: 30, actorEmail: 254, date: 40 };

export type TrustedFieldKind = keyof typeof FORMATS;

/** The value, unchanged, when it has the strict format of `kind`; otherwise INVALID_REQUEST (the value is not echoed). */
export function trustedField(kind: TrustedFieldKind, value: string): string {
  if (typeof value !== 'string' || value.length > MAX_LENGTH[kind] || !FORMATS[kind].test(value)) {
    throw new GcpCoreError('INVALID_REQUEST', `${kind} does not have the expected format`);
  }
  return value;
}

/** Pattern of an ISO date or timestamp inside free text (kept as it is by helpers/inertText). */
export const ISO_DATE_SOURCE = FORMATS.date.source.slice(1, -1);
