import {
  maxAccessLevel,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { resolverFromLister } from './base';
import type { GcpProjectAccessResolver } from './types';

/** A project of the simulated fixture and who holds which level on it (users or groups, lowercased e-mails). */
export interface SimulatedProject extends Omit<ScopedGcpProject, 'accessLevel' | 'accessSource'> {
  grants: Array<{ principal: string; level: ProjectAccessLevel }>;
}

/** Seed projects and principals of the simulated resolver. */
export interface SimulatedResolverOptions {
  projects?: SimulatedProject[];
  /** Principals (users or groups) with `admin` on every project. */
  adminPrincipals?: string[];
  /** When true (default), every user has `read` on every project, like a public demo. */
  everyoneReads?: boolean;
}

/** Deterministic default fixture: six projects across three environments, `example.com` principals. */
export const DEFAULT_SIMULATED_PROJECTS: SimulatedProject[] = [
  ['demo-payments-dev', 'Payments (dev)', 'dev', 'folders/1001', 'team-payments'],
  ['demo-payments-prd', 'Payments (prod)', 'prod', 'folders/1002', 'team-payments'],
  ['demo-search-dev', 'Search (dev)', 'dev', 'folders/1001', 'team-search'],
  ['demo-search-stg', 'Search (staging)', 'staging', 'folders/1003', 'team-search'],
  ['demo-search-prd', 'Search (prod)', 'prod', 'folders/1002', 'team-search'],
  ['demo-shared-prd', 'Shared services (prod)', 'prod', 'folders/1002', 'team-platform'],
].map(([projectId, displayName, environment, folderId, team], i) => ({
  projectId,
  projectNumber: String(100000000001 + i),
  displayName,
  environment,
  folderId,
  ancestorFolderIds: [folderId, 'folders/1000'],
  billingAccountId: '000000-000000-000000',
  labels: { env: environment, team },
  owners: [`${team}-leads@example.com`],
  grants: [
    { principal: `${team}@example.com`, level: 'configure' as const },
    { principal: `${team}-viewers@example.com`, level: 'read' as const },
  ],
}));

/** In-memory resolver for local development and CI: no network, same answer every time (spec §3.1 `simulated`). */
export function createSimulatedProjectAccessResolver(
  options: SimulatedResolverOptions = {},
): GcpProjectAccessResolver {
  const projects = options.projects ?? DEFAULT_SIMULATED_PROJECTS;
  const admins = new Set((options.adminPrincipals ?? ['platform-admins@example.com']).map(a => a.toLowerCase()));
  const everyoneReads = options.everyoneReads ?? true;
  return resolverFromLister('simulated', async (email, groups) => {
    const principals = new Set([email, ...groups]);
    const isAdmin = [...principals].some(p => admins.has(p));
    const out: ScopedGcpProject[] = [];
    for (const { grants, ...project } of projects) {
      const levels: ProjectAccessLevel[] = grants
        .filter(g => principals.has(g.principal.toLowerCase()))
        .map(g => g.level);
      if (isAdmin) levels.push('admin');
      if (everyoneReads) levels.push('read');
      const level = maxAccessLevel(levels);
      if (level) out.push({ ...project, accessLevel: level, accessSource: 'simulated' });
    }
    return out.sort((a, b) => a.projectId.localeCompare(b.projectId));
  });
}
