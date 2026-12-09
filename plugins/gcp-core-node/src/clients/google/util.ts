import { GcpCoreError, isValidEmail, normalizeEmail } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * A value placed in a URL path (project id or number, service name, folder number): letters, digits, `.`, `:`
 * (legacy domain-scoped project ids) and `-` only, so it can never add a path segment or a query.
 */
export function pathSegment(value: string, what: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9.:_-]{0,127}$/.test(value)) {
    throw new GcpCoreError('INVALID_REQUEST', `${what} is not a valid identifier`);
  }
  return value;
}

/**
 * A resource scope of the form `organizations/<n>`, `folders/<n>` or `projects/<id>` (Cloud Asset Inventory
 * `scope`, https://docs.cloud.google.com/asset-inventory/docs/reference/rest/v1/TopLevel/searchAllResources).
 */
export function resourceScope(value: string): string {
  const m = /^(organizations|folders|projects)\/([A-Za-z0-9.:_-]+)$/.exec(value);
  if (!m) throw new GcpCoreError('INVALID_REQUEST', 'scope must be organizations/<n>, folders/<n> or projects/<id>');
  return value;
}

/** A lowercased e-mail safe to embed between single quotes in a CEL query (no quote, no backslash). */
export function celEmail(value: string): string {
  const email = normalizeEmail(value);
  if (!isValidEmail(email) || /['"\\]/.test(email)) {
    throw new GcpCoreError('INVALID_REQUEST', 'not a valid e-mail address');
  }
  return email;
}
