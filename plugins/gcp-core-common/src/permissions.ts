import { createPermission } from '@backstage/plugin-permission-common';

/**
 * Permissions of gcp-core. Suite rule (SUITE §5): `<prefix>.<resource>.<action>`, declared in `-common` and
 * registered by the backend with `coreServices.permissionsRegistry`
 * (https://backstage.io/docs/permissions/plugin-authors/01-setup).
 */
export const gcpCoreProjectsReadPermission = createPermission({
  name: 'gcp.core.projects.read',
  attributes: { action: 'read' },
});

/** Invalidate the project access cache, run jobs by hand: super admin only. */
export const gcpCoreAdminPermission = createPermission({
  name: 'gcp.core.admin.manage',
  attributes: { action: 'update' },
});

/** Every gcp-core permission, for registration with the permission framework. */
export const gcpCorePermissions = [gcpCoreProjectsReadPermission, gcpCoreAdminPermission];

/** Permission name prefixes of the suite plugins (SUITE §5). */
export const SUITE_PERMISSION_PREFIXES = [
  'gcp.core',
  'gca',
  'looker',
  'gcp.spend',
  'gcp.apiallowlist',
] as const;

/** True for `<suite prefix>.<resource>.<action>` (lowercase segments, resource may hold dots). */
export function isSuitePermissionName(name: string): boolean {
  return SUITE_PERMISSION_PREFIXES.some(prefix => {
    if (!name.startsWith(`${prefix}.`)) return false;
    const rest = name.slice(prefix.length + 1).split('.');
    return rest.length >= 2 && rest.every(s => /^[a-z][a-z0-9-]*$/.test(s));
  });
}
