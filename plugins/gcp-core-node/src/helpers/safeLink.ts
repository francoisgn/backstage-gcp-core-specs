/**
 * A link a provider returned (ticket, merge request, pipeline), kept only when the UI can show it safely: an absolute
 * `https:` URL without credentials, or a URL on the origin of the configured base URL (e.g. `http://localhost` in
 * development, already checked by the service). Anything else (`javascript:`, `data:`, plain `http:` elsewhere, a
 * relative or malformed value) is dropped: `undefined`.
 */
export function safeLink(value: unknown, configuredBase?: string): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return undefined;
  }
  if (u.username || u.password) return undefined;
  if (u.protocol === 'https:') return u.toString();
  // Only an http(s) URL can share the base's origin: `javascript:`, `data:` or `about:` have the opaque origin
  // "null", which would equal another opaque origin.
  if (configuredBase && u.protocol === 'http:') {
    try {
      if (new URL(configuredBase).origin === u.origin) return u.toString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}
