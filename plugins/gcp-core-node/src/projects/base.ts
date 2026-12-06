import {
  GcpCoreError,
  isProjectAccessLevel,
  meetsAccessLevel,
  normalizeEmail,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { GcpProjectAccessResolver } from './types';

/** E-mails are normalised (prefix dropped, lowercased); catalog entity refs (`group:default/x`) are only lowercased. */
function normalizeGroup(value: string): string {
  const v = value.trim();
  return v.includes('/') ? v.toLowerCase() : normalizeEmail(v);
}

/**
 * Builds a full resolver from one function that lists every project the user can access at any level. The
 * minimum-level filter and `checkProjectAccess` are derived, so all resolvers behave the same way.
 */
export function resolverFromLister(
  id: string,
  listAll: (userEmail: string, userGroups: string[]) => Promise<ScopedGcpProject[]>,
  extra: Pick<GcpProjectAccessResolver, 'invalidate'> = {},
): GcpProjectAccessResolver {
  const list = async (email: string, groups: string[], minLevel: ProjectAccessLevel = 'read') => {
    if (!isProjectAccessLevel(minLevel)) throw new GcpCoreError('INVALID_REQUEST', `unknown access level "${String(minLevel)}"`);
    return (await listAll(normalizeEmail(email), groups.map(normalizeGroup))).filter(p =>
      meetsAccessLevel(p.accessLevel, minLevel),
    );
  };
  return {
    id,
    listUserProjects: list,
    async checkProjectAccess(email, groups, projectId, requiredLevel) {
      if (!isProjectAccessLevel(requiredLevel)) {
        throw new GcpCoreError('INVALID_REQUEST', `checkProjectAccess needs a level (read, configure or admin), got "${String(requiredLevel)}"`);
      }
      return (await list(email, groups, requiredLevel)).some(p => p.projectId === projectId);
    },
    ...extra,
  };
}
