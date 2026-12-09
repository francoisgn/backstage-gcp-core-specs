/**
 * Redaction of free text before it reaches an audit row, a log line or an error body (SUITE.md §5 "Logs"; OWASP
 * Logging Cheat Sheet, data to exclude: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
 * It removes: URL userinfo (with or without a scheme, `//user:pw@host` included), query and fragment; the whole value of `Authorization`,
 * `Proxy-Authorization`, `Cookie` and `Set-Cookie`; credentials after an auth scheme word; values of `token`, `secret`,
 * `password`, `api_key`… pairs (credentialPairs.ts: any key shape, any `=` or `:` form and look-alike, quoted and
 * escaped values whole, bracketed keys, XML elements, named fields, flags and prose); known token shapes (Google OAuth `ya29.`, GitHub `gh*_`, GitLab `glpat-`, Slack
 * `xox*-`, JWT) and any opaque run of 32+ characters. The result is capped at 300 characters, never inside a surrogate pair.
 *
 * The input is cut to 4096 characters before any rule runs; the word the cut falls in is dropped whole, so no part of
 * a secret cut there is left, and the result then ends with `…`. No pattern has a nested or ambiguous quantifier, so
 * none backtracks on a text that fails to match: each rule costs linear time (the credential pairs, see
 * credentialPairs.ts), except two whose search may read the same part again, at most quadratic time in the cut input:
 * the token shapes, whose search may start again inside a run (`eyJ-eyJ-…`), and the credential headers, whose
 * unclosed quoted value is read to the end of the text before the value is taken to the end of its line (`cookie: "`
 * on every line): a few milliseconds at 4096 characters.
 * redactValue reads an object key of at most KEY_MAX characters with the key check, in linear time; the value under a
 * longer key is replaced unread (fails closed).
 * redactTime.test.ts holds a failing shape per rule, at 300 and 4096 characters, under a time bound.
 */
import { isCount, isCredentialKey, redactCredentialPairs, redactSchemes } from './credentialPairs';
import { isResourceName } from './resourceName';
import { redactUserinfo } from './userinfo';

const INPUT_MAX = 4096;
const OUTPUT_MAX = 300;
const R = '<redacted>';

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
  // Pairs first (credentialPairs.ts): a scheme word used as a key (`token = x`) is a pair, its value whole.
  out = redactCredentialPairs(out);
  // Credentials after an auth scheme word (`Bearer abc`); a separator after the word was a pair, handled above.
  out = redactSchemes(out);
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
  return out.length > OUTPUT_MAX || input.cut ? `${cutWhole(out, OUTPUT_MAX)}…` : out;
}

/** Longest object key read by the key check; a longer key is not read, its value is replaced (fails closed). */
const KEY_MAX = 256;

/** Whether the value under `key` is replaced whole: the key names a credential and the value is not a count. */
function hiddenUnder(key: string, value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (key.length > KEY_MAX) return true;
  if (!isCredentialKey(key)) return false;
  return !((typeof value === 'number' || typeof value === 'string') && isCount(key, String(value)));
}

/**
 * Redacts every string inside a JSON-like value (objects and arrays walked, depth 5). A string under a credential key
 * (`password`, `token`, `authorization`…) is replaced whole, except a count under a plural key (`prompt_tokens: 12`);
 * so is any value under a key longer than KEY_MAX characters, which the key check does not read. Anything deeper than
 * the limit is replaced, never returned raw.
 */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 5) return '<redacted>';
  if (Array.isArray(value)) return value.map(v => redactValue(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      k,
      hiddenUnder(k, v) ? '<redacted>' : redactValue(v, depth + 1),
    ]),
  );
}
