/**
 * Redaction of free text before it reaches an audit row, a log line or an error body (SUITE.md §5 "Logs"; OWASP
 * Logging Cheat Sheet, data to exclude: https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
 * It removes: URL userinfo, query and fragment; `Bearer`/`Basic` credentials; values of `token`, `secret`,
 * `password`, `api_key`… pairs; known token shapes (Google OAuth `ya29.`, GitHub `gh*_`, GitLab `glpat-`, Slack
 * `xox*-`, JWT) and any opaque run of 32+ characters. The result is capped at 300 characters.
 */
export function redactText(text: string): string {
  const R = '<redacted>';
  let out = String(text);
  out = out.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, raw => {
    try {
      const u = new URL(raw);
      return `${u.protocol}//${u.host}${u.pathname === '/' && !raw.endsWith('/') ? '' : u.pathname}`;
    } catch {
      return '<url>';
    }
  });
  out = out.replace(/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]+/g, `$1 ${R}`);
  out = out.replace(
    /\b((?:access_|refresh_|id_|private_|client_)?token|secret|client_secret|password|passwd|pwd|api[_-]?key|apikey|authorization|cookie|signature)(["']?\s*[=:]\s*["']?)[^\s"',;&]+/gi,
    `$1$2${R}`,
  );
  out = out.replace(/\bya29\.[A-Za-z0-9._-]+/g, R);
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}/g, R);
  out = out.replace(/\bglpat-[A-Za-z0-9_-]{10,}/g, R);
  out = out.replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, R);
  out = out.replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, R);
  out = out.replace(/(?<![<\w])[A-Za-z0-9_+/=-]{32,}/g, R);
  out = out.replace(/(<redacted>)(\s*<redacted>)+/g, '$1');
  return out.length > 300 ? `${out.slice(0, 300)}…` : out;
}

/** Redacts every string inside a JSON-like value (objects and arrays walked, depth 5). */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (depth >= 5 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(v => redactValue(v, depth + 1));
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, redactValue(v, depth + 1)]));
}
