import { redactText } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * A caller-supplied value written into a structured log field: redacted (`redactText`, SUITE.md §5 "Logs"), control
 * characters (C0, DEL and C1, NEL included) and line separators (newlines included) turned into spaces so it cannot forge a line, capped at `max`.
 */
export function logField(value: unknown, max = 200): string {
  let flat = '';
  for (const ch of redactText(String(value ?? ''))) {
    const c = ch.charCodeAt(0);
    flat += c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029 ? ' ' : ch;
  }
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
