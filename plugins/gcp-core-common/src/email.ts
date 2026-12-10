/**
 * The suite's identity key is the lowercased e-mail of the signed-in user (SUITE §5 "Identity"). IAM principals
 * carry a type prefix (`user:`, `group:`, `serviceAccount:`, `domain:`), documented at
 * https://docs.cloud.google.com/iam/docs/principal-identifiers ; it is stripped here.
 */
const PRINCIPAL_PREFIX = /^(user|group|serviceAccount|domain|deleted:user|deleted:group):/i;

/** Canonical identity key (SUITE.md §5): trims, drops an IAM member prefix, lowercases. */
export function normalizeEmail(value: string): string {
  return value.trim().replace(PRINCIPAL_PREFIX, '').toLowerCase();
}

const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
/**
 * The suite's e-mail format, the one definition every package uses (identity resolver, directory, notifications, and
 * the trusted fields gcp-core writes into tickets and change requests, intact unless they read as a reference).
 * Local part: up to 64 letters, digits and `.` `_` `%` `+` `'` `-`, starting and ending with a letter, digit or `_`
 * (so the `@` always follows a word character and cannot open a forge mention, and no leading sign reads as Markdown or
 * a forge sigil; RFC 5322 §3.2.3 `atext` allows `'` `+` `-` `%` there, the suite does not, issue #39); domain: DNS labels (letters, digits,
 * inner `-`); top-level domain: letters, or an internationalised one in its ASCII form `xn--…` (RFC 5890 A-label). At
 * most 254 characters. Quoted local parts, IP-literal domains and the other RFC 5322 characters (`!`, `#`, `$`, `&`,
 * `*`, `/`, `=`, `?`, `^`, backquote, braces, `|`, `~`) are refused: they are forge and Markdown markup.
 */
const EMAIL = new RegExp(`^[a-z0-9_](?:[a-z0-9._%+'-]{0,62}[a-z0-9_])?@${LABEL}(?:\\.${LABEL})*\\.(?:[a-z]{2,63}|xn--${LABEL})$`);

/**
 * Whether the value, once normalised (`normalizeEmail`: trimmed, IAM prefix dropped, lowercased), has the suite's
 * e-mail format; deliverability is the directory's business. "Valid once normalised": `' A@Example.com'` and
 * `user:a@example.com` pass, so a caller that keeps the value uses `normalizeEmail(value)`, never the raw value (or
 * checks with `isCanonicalEmail`).
 */
export function isValidEmail(value: string): boolean {
  if (typeof value !== 'string') return false;
  const email = normalizeEmail(value);
  return email.length <= 254 && EMAIL.test(email);
}

/**
 * Whether the value can be used as it is: it has the suite's e-mail format and is already its normalised form (the
 * identity key of SUITE.md §5: no surrounding blank, no IAM prefix, lowercase).
 */
export function isCanonicalEmail(value: string): boolean {
  return typeof value === 'string' && value === normalizeEmail(value) && isValidEmail(value);
}
