import { redactText } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * Invisible and bidirectional format characters: zero-width space, non-joiner and joiner, LRM and RLM, the
 * bidirectional embeddings, overrides and isolates (Unicode UAX #9), word joiner and invisible operators, ALM, BOM.
 */
const FORMAT = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\u061C\uFEFF]/;

/**
 * A caller-supplied value written into a structured log field: redacted (`redactText`, SUITE.md §5 "Logs"), control
 * characters (C0, DEL and C1, NEL included) and line separators (newlines included) turned into spaces so it cannot
 * forge a line, invisible and bidirectional format characters turned into spaces so it reads as what it holds, capped
 * at `max`.
 */
export function logField(value: unknown, max = 200): string {
  let flat = '';
  for (const ch of redactText(String(value ?? ''))) {
    const c = ch.charCodeAt(0);
    flat += c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 || FORMAT.test(ch) ? ' ' : ch;
  }
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
