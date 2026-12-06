import { GcpCoreError, ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { resolverFromLister } from './base';
import type { GcpProjectAccessResolver } from './types';

/**
 * Perimeter of the suite (spec §3.4 "Scope Guard"): with `scopeProjects` and/or `scopeFolders` set, a project is in
 * scope when its id is listed, or its folder or one of its ancestor folders is listed. Both empty = no restriction.
 * Folder ids are accepted as `123` or `folders/123`.
 */
export interface ScopeGuard {
  readonly restricted: boolean;
  isInScope(project: Pick<ScopedGcpProject, 'projectId' | 'folderId' | 'ancestorFolderIds'>): boolean;
  /** Throws PROJECT_OUT_OF_SCOPE when the project is not in scope. */
  assertInScope(project: Pick<ScopedGcpProject, 'projectId' | 'folderId' | 'ancestorFolderIds'>): void;
}

const folderKey = (f: string) => f.replace(/^folders\//, '');

/** Limits every resolver answer to the configured projects and folders; empty scope = everything. */
export function createScopeGuard(options: { scopeProjects?: string[]; scopeFolders?: string[] } = {}): ScopeGuard {
  const projects = new Set(options.scopeProjects ?? []);
  const folders = new Set((options.scopeFolders ?? []).map(folderKey));
  const restricted = projects.size > 0 || folders.size > 0;
  const isInScope: ScopeGuard['isInScope'] = p => {
    if (!restricted) return true;
    if (projects.has(p.projectId)) return true;
    const chain = [p.folderId, ...(p.ancestorFolderIds ?? [])].filter((f): f is string => !!f);
    return chain.some(f => folders.has(folderKey(f)));
  };
  return {
    restricted,
    isInScope,
    assertInScope(p) {
      if (!isInScope(p)) {
        throw new GcpCoreError('PROJECT_OUT_OF_SCOPE', `Project ${p.projectId} is outside the configured scope`, {
          projectId: p.projectId,
        });
      }
    },
  };
}

/** Drops every out-of-scope project from a resolver's answers; `checkProjectAccess` is false for them. */
export function createScopedProjectAccessResolver(
  inner: GcpProjectAccessResolver,
  guard: ScopeGuard,
): GcpProjectAccessResolver {
  if (!guard.restricted) return inner;
  return resolverFromLister(
    inner.id,
    async (email, groups) => (await inner.listUserProjects(email, groups, 'read')).filter(guard.isInScope),
    { invalidate: e => inner.invalidate?.(e) },
  );
}
