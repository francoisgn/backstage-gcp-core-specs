/**
 * Redaction of free text before it reaches an audit row, a log line or an error body (SUITE.md §5 "Logs"; OWASP
 * Logging Cheat Sheet, data to exclude: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
 * It removes: URL userinfo (with or without a scheme, `//user:pw@host` included), query and fragment; the whole value of `Authorization`,
 * `Proxy-Authorization`, `Cookie` and `Set-Cookie`; credentials after an auth scheme word; values of `token`, `secret`,
 * `password`, `api_key`… pairs (any key shape, any `=` or `:` form, quoted values whole); known token shapes (Google OAuth `ya29.`, GitHub `gh*_`, GitLab `glpat-`, Slack
 * `xox*-`, JWT) and any opaque run of 32+ characters. The result is capped at 300 characters, never inside a surrogate pair.
 *
 * The input is cut to 4096 characters before any rule runs (every rule is linear, and the cut bounds what a caller can
 * make it read); the word the cut falls in is dropped whole, so no part of a secret cut there is left, and the result
 * then ends with `…`.
 */
import { redactUserinfo } from './userinfo';

const INPUT_MAX = 4096;
const OUTPUT_MAX = 300;
const R = '<redacted>';
const RESOURCE_NAME = /^(?:[a-z][a-zA-Z]+\/[A-Za-z0-9_-]{1,63}\/?)+$/;

/**
 * Credential key names that are unambiguous as the end of a key, whatever comes before them (`PGPASSWORD`,
 * `privateToken`, `x-goog-iap-jwt-assertion`, `AWS_SECRET_ACCESS_KEY`, `JSESSIONID`). Matched against the key
 * lowercased, with its separators (`_`, `-`, `.`, space) removed.
 */
const LONG_NAME = new RegExp(
  `(?:${[
    'token', 'secret', 'password', 'passwd', 'passphrase', 'passcode', 'credentials?', 'authorization', 'cookie',
    'assertion', 'signature', 'connectionstring', 'connstr', 'session(?:id|key)', 'sessid',
    '(?:api|access|account|private|secret|signing|encryption|master|client|shared|storage|subscription|auth)key',
  ].join('|')})$`,
);
/**
 * Short names that are credentials only as a whole word of the key (its last word, or the word before a last
 * `code`, `key`, `value` or `id`): `pass`, `dbPwd`, `userPin`, `pin_code`, `sid`, but not `compass`, `bypass`, `spin`
 * or `kansas`. The authentication scheme words are here too, so that `token = x` or `basic: x` is a pair.
 */
const SHORT_NAME = /^(?:pass|pwd|pin|otp|totp|hotp|mfa|sid|sig|sas|o?auth|jwt|dsn|psk|session|bearer|basic|digest|negotiate|ntlm)$/;
const SHORT_NAME_SUFFIX = /^(?:code|key|value|id)$/;

/**
 * Whether a key names a credential, the one rule `redactValue` (object keys) and `redactText` (`key=value` and
 * `key: value` pairs) share. The key is brought to NFKC (fullwidth letters count), split into words at `_`, `-`, `.`,
 * white space and camelCase boundaries, then checked against LONG_NAME (end of the key) and SHORT_NAME (whole word).
 * `tokenUrl`, `ticketKey`, `projectKey` or `sessionCount` do not count.
 */
function isCredentialKey(key: string): boolean {
  const nfkc = key.normalize('NFKC');
  const words = nfkc.split(/[_.\s-]+|(?<=[a-z0-9])(?=[A-Z])/u).filter(w => w).map(w => w.toLowerCase());
  if (!words.length) return false;
  if (LONG_NAME.test(words.join(''))) return true;
  const last = words[words.length - 1];
  return SHORT_NAME.test(last) || (words.length > 1 && SHORT_NAME_SUFFIX.test(last) && SHORT_NAME.test(words[words.length - 2]));
}

/**
 * A key (letters of any script, digits, `_`, `.`, `-`; optionally quoted) and a separator: `=` or `:`, their fullwidth,
 * small and look-alike forms, optionally followed by `=` or `>` (`:=`, `=>`), white space around. The match starts only
 * at the start of a key (look-behind), so each key is read once: linear time.
 */
const KEY_CHAR = '[\\p{L}\\p{N}_.-]';
const PAIR_HEAD = new RegExp(
  `(?<!${KEY_CHAR})(${KEY_CHAR}+)(["']?\\s*[:=\\uFF1A\\uFF1D\\uFE13\\uFE55\\uFE66\\u2236\\uA789\\u02D0\\u207C\\u208C][=>]?\\s*)`,
  'gu',
);
/** The value of a pair: a quoted string up to its closing quote (or the line end), else a run up to a delimiter. */
const PAIR_VALUE = /"[^"\r\n]*"?|'[^'\r\n]*'?|[^\s"',;&]+/y;

/** Every `key=value` / `key: value` pair whose key names a credential, with its value replaced. */
function redactPairs(text: string): string {
  let out = '';
  let last = 0;
  PAIR_HEAD.lastIndex = 0;
  for (let m = PAIR_HEAD.exec(text); m; m = PAIR_HEAD.exec(text)) {
    if (!isCredentialKey(m[1])) continue; // the scan goes on right after the separator: a later key is still seen
    PAIR_VALUE.lastIndex = PAIR_HEAD.lastIndex;
    const value = PAIR_VALUE.exec(text);
    if (!value) continue;
    out += text.slice(last, PAIR_HEAD.lastIndex) + R;
    last = PAIR_HEAD.lastIndex = PAIR_VALUE.lastIndex;
  }
  return out + text.slice(last);
}

/** The first INPUT_MAX characters, without the word the cut falls in (it may be part of a secret). */
function head(text: string): { text: string; cut: boolean } {
  if (text.length <= INPUT_MAX) return { text, cut: false };
  let end = INPUT_MAX;
  while (end > 0 && !/\s/.test(text[end])) end--;
  return { text: text.slice(0, end), cut: true };
}

/** The first `max` UTF-16 code units, one fewer when the cut would leave half of a surrogate pair. */
function cutWhole(text: string, max: number): string {
  const end = max > 0 && /[\uD800-\uDBFF]/.test(text[max - 1] ?? '') ? max - 1 : max;
  return text.slice(0, end);
}

export function redactText(text: string): string {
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
  // Pairs first: a scheme word used as a key (`token = x`) is a pair, its value whole.
  out = redactPairs(out);
  // Credentials after an auth scheme word (`Bearer abc`); a separator after the word was a pair, handled above.
  out = out.replace(/\b(Bearer|Basic|Token|Negotiate|Digest|NTLM)\s+(?![=:])[A-Za-z0-9._~+/=-]+/gi, `$1 ${R}`);
  // userinfo without a scheme: `user:password@host` or `//user:password@host` (userinfo.ts).
  out = redactUserinfo(out);
  out = out.replace(/\bya29\.[A-Za-z0-9._-]+/g, R);
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, R);
  out = out.replace(/\bglpat-[A-Za-z0-9_-]{10,}/g, R);
  out = out.replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, R);
  out = out.replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, R);
  // Opaque runs of 32+ characters, except Google resource names (`folders/<id>/projects/<project-id>`).
  out = out.replace(/(?<![<\w])[A-Za-z0-9_+/=-]{32,}/g, run => (RESOURCE_NAME.test(run) ? run : R));
  out = out.replace(/(<redacted>)(\s*<redacted>)+/g, '$1');
  return out.length > OUTPUT_MAX || input.cut ? `${cutWhole(out, OUTPUT_MAX)}…` : out;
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
