import { GcpCoreError, isValidEmail, normalizeEmail } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * Fields a plugin sets itself (plugin id, action, project id, actor e-mail, dates) are written into tickets, merge
 * request titles and commit messages as they are, so that they can be copied and searched. They are not neutralised
 * like user text (helpers/inertText): they are checked against a strict format instead, and a value outside it is
 * refused (INVALID_REQUEST), never rewritten. The formats hold no forge or Markdown markup: no `#`, `!`, `&`, `$`, `/`,
 * `:`, `[`, `(`, `<`, `|`, `{`, space, no `@` after a non-word character, no `www.` host.
 */
const FORMATS = {
  /** Backstage plugin id, kebab case (e.g. `gcp-api-allowlist`). */
  plugin: /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,
  /** Dotted action name (e.g. `api.toggle`, `threshold_request.create`); a `www` segment is refused (autolink). */
  action: /^(?!(?:.*\.)?www(?:\.|$))[a-z][a-z0-9_]*(?:[.-][a-z0-9_]+)*$/,
  /** Project id syntax (https://docs.cloud.google.com/resource-manager/docs/creating-managing-projects#before_you_begin). */
  projectId: /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
  /**
   * Normalised e-mail (SUITE.md §5 "Identity"): the suite's one e-mail format (`isValidEmail` of gcp-core-common, which
   * the identity resolver applies too, so a signed-in user is never refused here), already normalised.
   */
  actorEmail: { test: (v: string) => v === normalizeEmail(v) && isValidEmail(v) },
  /** ISO 8601 date, or date and time with an optional fraction and offset. */
  date: /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/,
} as const satisfies Record<string, { test(value: string): boolean }>;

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

/**
 * A project id that is itself an issue reference shape (`gh-12`, `gl-12`, a tracker key `proj-12`): a forge or tracker
 * that matches references without regard to case could read it as one. Such an id is not kept as it is inside user
 * text, and is written with a zero-width space before its digits (helpers/inertText's reference rule).
 */
const REFERENCE_SHAPED = /^[a-z]+-\d+$/;

/** The project id as written into a ticket or change request (see REFERENCE_SHAPED). */
export function writtenProjectId(projectId: string): string {
  return REFERENCE_SHAPED.test(projectId) ? projectId.replace('-', '-\u200B') : projectId;
}

/** Trusted values that may be kept as they are inside user text: a reference-shaped project id is left out. */
export function keepable(values: readonly string[]): string[] {
  return values.filter(v => !REFERENCE_SHAPED.test(v));
}
