/**
 * redactText as it was at commit f2e5d2c of this branch, kept for the old-versus-new tests (redactRegression.test.ts):
 * the file of that commit, verbatim, but for three changes: this comment; the resource-name check, which is the
 * current one (the pattern of that commit backtracks exponentially, and it kept a few more words readable, so the
 * copy hides at least what the commit hid); and the output cap, a parameter (300 by default) so that the tests can
 * tell a value hidden by a rule from one only cut off by the cap. Not part of the package.
 */
import { isResourceName } from './resourceName';
import { redactUserinfo } from './userinfo';

const INPUT_MAX = 4096;
/**
 * Names of credential keys, the one list `redactValue` (object keys) and `redactText` (`key=value` and `key: value`
 * pairs) share. A key counts when it ends with one of them, any case, so header names, camelCase and environment-style
 * names count too (`PRIVATE-TOKEN`, `x-api-key`, `X-Auth-Token`, `privateToken`, `apiKey`, `DB_PASSWORD`,
 * `PGPASSWORD`, `dbPwd`, `x-goog-iap-jwt-assertion`); `tokenUrl`, `ticketKey` or `projectKey` do not.
 */
const CREDENTIAL_KEY_NAMES = [
  'token', 'secret', 'password', 'passwd', 'passphrase', 'pass', 'pwd', 'api[_-]?key', 'access[_-]?key', 'account[_-]?key',
  'private[_-]?key', 'authorization', 'auth', 'bearer', 'cookie', 'session(?:[_-]?id)?', 'jwt', 'assertion', 'signature',
  'sig', 'sas', 'credentials?',
].join('|');
const CREDENTIAL_KEY = new RegExp(`(?:${CREDENTIAL_KEY_NAMES})$`, 'i');
const isCredentialKey = (key: string) => CREDENTIAL_KEY.test(key);
/**
 * A `key=value` or `key: value` pair whose key (letters, digits, `_`, `-`) ends with a credential key name. The match
 * starts only at the start of a key, so a long run costs linear time.
 */
const CREDENTIAL_PAIR = new RegExp(`(?<![A-Za-z0-9_-])([A-Za-z0-9_-]*?(?:${CREDENTIAL_KEY_NAMES}))(["']?\\s*[=:]\\s*["']?)[^\\s"',;&]+`, 'gi');

/** The first INPUT_MAX characters, without the word the cut falls in (it may be part of a secret). */
function head(text: string): { text: string; cut: boolean } {
  if (text.length <= INPUT_MAX) return { text, cut: false };
  let end = INPUT_MAX;
  while (end > 0 && !/\s/.test(text[end])) end--;
  return { text: text.slice(0, end), cut: true };
}

export function redactText(text: string, outputMax = 300): string {
  const R = '<redacted>';
  const input = head(String(text));
  let out = input.text;
  // The scheme is bounded (32 characters) so that a long run without `://` costs linear time.
  out = out.replace(/\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s"'<>]+/gi, raw => {
    try {
      const u = new URL(raw);
      return `${u.protocol}//${u.host}${u.pathname === '/' && !raw.endsWith('/') ? '' : u.pathname}`;
    } catch {
      return '<url>';
    }
  });
  // Credential headers: everything up to the end of the value (any scheme: Bearer, Token, Negotiate, Digest…).
  out = out.replace(/\b((?:proxy-)?authorization|(?:set-)?cookie)(["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\r\n]*)/gi, `$1$2${R}`);
  out = out.replace(/\b(Bearer|Basic|Token|Negotiate|Digest|NTLM)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${R}`);
  out = out.replace(CREDENTIAL_PAIR, `$1$2${R}`);
  // userinfo without a scheme: `user:password@host` or `//user:password@host` (userinfo.ts).
  out = redactUserinfo(out);
  out = out.replace(/\bya29\.[A-Za-z0-9._-]+/g, R);
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, R);
  out = out.replace(/\bglpat-[A-Za-z0-9_-]{10,}/g, R);
  out = out.replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, R);
  out = out.replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, R);
  // Opaque runs of 32+ characters, except Google resource names (`folders/<id>/projects/<project-id>`).
  out = out.replace(/(?<![<\w])[A-Za-z0-9_+/=-]{32,}/g, run => (isResourceName(run) ? run : R));
  out = out.replace(/(<redacted>)(\s*<redacted>)+/g, '$1');
  return out.length > outputMax || input.cut ? `${out.slice(0, outputMax)}…` : out;
}

/**
 * Redacts every string inside a JSON-like value (objects and arrays walked, depth 5). A string under a credential key
 * (`password`, `token`, `authorization`…) is replaced whole; anything deeper than the limit is replaced, never
 * returned raw.
 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 5) return '<redacted>';
  if (Array.isArray(value)) return value.map(v => redactValue(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      isCredentialKey(k) && v !== null && v !== undefined ? '<redacted>' : redactValue(v, depth + 1),
    ]),
  );
}
