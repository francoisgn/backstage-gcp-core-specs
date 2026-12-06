import {
  meetsAccessLevel,
  normalizeEmail,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@belayline/backstage-plugin-gcp-core-common';
import type { GcpProjectAccessResolver } from './types';

/**
 * Builds a full resolver from one function that lists every project the user can access at any level. The
 * minimum-level filter and `checkProjectAccess` are derived, so all resolvers behave the same way.
 */
export function resolverFromLister(
  id: string,
  listAll: (userEmail: string, userGroups: string[]) => Promise<ScopedGcpProject[]>,
  extra: Pick<GcpProjectAccessResolver, 'invalidate'> = {},
): GcpProjectAccessResolver {
  const list = async (email: string, groups: string[], minLevel: ProjectAccessLevel = 'read') =>
    (await listAll(normalizeEmail(email), groups.map(normalizeEmail))).filter(p =>
      meetsAccessLevel(p.accessLevel, minLevel),
    );
  return {
    id,
    listUserProjects: list,
    async checkProjectAccess(email, groups, projectId, requiredLevel) {
      return (await list(email, groups, requiredLevel)).some(p => p.projectId === projectId);
    },
    ...extra,
  };
}
