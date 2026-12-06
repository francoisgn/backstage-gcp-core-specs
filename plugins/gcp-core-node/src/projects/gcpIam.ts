import {
  GcpCoreError,
  maxAccessLevel,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@belayline/backstage-plugin-gcp-core-common';
import type {
  CloudAssetClient,
  CloudIdentityGroupsClient,
  IamPolicySearchResult,
} from '../clients';
import type { ProjectInventory } from '../inventory';
import { resolverFromLister } from './base';
import type { GcpProjectAccessResolver } from './types';

/** Default role lists (spec §3.1); adopters replace them with `gcpCore.accessResolver.gcpIam.readRoles|configureRoles`. */
export const DEFAULT_IAM_READ_ROLES = ['roles/viewer', 'roles/browser'];
/** Default roles that give `configure`. */
export const DEFAULT_IAM_CONFIGURE_ROLES = ['roles/editor', 'roles/owner'];

const CRM_TYPES: Record<string, 'projects' | 'folders' | 'organizations'> = {
  'cloudresourcemanager.googleapis.com/Project': 'projects',
  'cloudresourcemanager.googleapis.com/Folder': 'folders',
  'cloudresourcemanager.googleapis.com/Organization': 'organizations',
};

/** Options of the `gcp-iam` resolver. */
export interface GcpIamResolverOptions {
  cloudAsset: CloudAssetClient;
  inventory: ProjectInventory;
  /** When given, the user's groups are expanded transitively through Cloud Identity. */
  groups?: CloudIdentityGroupsClient;
  /**
   * Also accept the group e-mails passed by the caller (from catalog Group entities) as proven membership. Default
   * false: anyone able to edit a catalog Group could otherwise claim any Google group.
   */
  trustCallerGroups?: boolean;
  /** Cloud Asset Inventory scope: `organizations/<n>` or `folders/<n>`. */
  searchScope: string;
  readRoles?: string[];
  configureRoles?: string[];
  /** Members of these groups get `admin` on every project of the inventory. */
  platformAdminGroups?: string[];
  /** Parallel policy searches (default 4). */
  concurrency?: number;
}

async function mapLimited<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return out;
}

/** `projects/<n>`, `folders/<n>` or `organizations/<n>` a policy is attached to, or undefined for other resources. */
function policyKey(result: IamPolicySearchResult): string | undefined {
  const kind = result.assetType ? CRM_TYPES[result.assetType] : undefined;
  if (!kind) return undefined;
  if (kind === 'projects' && result.project) return result.project;
  const m =
    /\/\/cloudresourcemanager\.googleapis\.com\/(projects|folders|organizations)\/([^/]+)$/.exec(
      result.resource,
    );
  return m && m[1] === kind ? `${kind}/${m[2]}` : undefined;
}

/**
 * `gcp-iam` (spec §3.1): levels from real IAM bindings. For the user and each of their groups, Cloud Asset
 * Inventory `searchAllIamPolicies` is queried with `policy:"<e-mail>"` (free-text match,
 * https://docs.cloud.google.com/asset-inventory/docs/searching-iam-policies), then only bindings whose member is
 * exactly `user:<e-mail>` or `group:<e-mail>` count. Bindings on a project, on any ancestor folder or on its
 * organization apply (IAM inheritance, https://docs.cloud.google.com/iam/docs/resource-hierarchy-access-control).
 * Bindings with an IAM condition are ignored (least privilege: the condition is not evaluated). One failed search
 * fails the whole answer: never a partial list.
 */
export function createGcpIamResolver(
  options: GcpIamResolverOptions,
): GcpProjectAccessResolver {
  for (const r of [
    ...(options.readRoles ?? []),
    ...(options.configureRoles ?? []),
  ]) {
    if (r.includes('*')) {
      throw new GcpCoreError(
        'CONFIG_INVALID',
        `gcpCore.accessResolver.gcpIam: role "${r}" has a wildcard; list the exact role names`,
      );
    }
  }
  const levelOf = new Map<string, ProjectAccessLevel>();
  for (const r of options.readRoles ?? DEFAULT_IAM_READ_ROLES)
    levelOf.set(r, 'read');
  for (const r of options.configureRoles ?? DEFAULT_IAM_CONFIGURE_ROLES)
    levelOf.set(r, 'configure');
  const admins = new Set(
    (options.platformAdminGroups ?? []).map(g => g.trim().toLowerCase()),
  );
  const concurrency = options.concurrency ?? 4;

  return resolverFromLister('gcp-iam', async (email, userGroups) => {
    // Group membership is proven by Cloud Identity only; e-mails supplied by the caller (catalog Group entities) count
    // only when the adopter declares that source trusted (`trustCallerGroups`).
    const groups = new Set(
      options.trustCallerGroups
        ? userGroups.filter(g => g.includes('@') && !g.includes('/'))
        : [],
    );
    if (options.groups)
      for (const g of await options.groups.listUserGroups(email)) groups.add(g);
    const projects = await options.inventory.listProjects();
    const project = (
      p: (typeof projects)[number],
      accessLevel: ProjectAccessLevel,
    ): ScopedGcpProject => {
      const { organizationId: _org, ...rest } = p;
      return { ...rest, accessLevel, accessSource: 'gcp-iam' };
    };
    if ([...groups].some(g => admins.has(g)))
      return projects.map(p => project(p, 'admin'));

    const principals = [
      `user:${email}`,
      ...[...groups].sort().map(g => `group:${g}`),
    ];
    const results = await mapLimited(principals, concurrency, principal =>
      options.cloudAsset.searchAllIamPolicies(
        options.searchScope,
        `policy:"${principal.slice(principal.indexOf(':') + 1)}"`,
      ),
    );
    const wanted = new Set(principals);
    const grants = new Map<string, ProjectAccessLevel>();
    for (const result of results.flat()) {
      const key = policyKey(result);
      if (!key) continue;
      for (const b of result.bindings) {
        const level = levelOf.get(b.role);
        if (
          !level ||
          b.condition ||
          !b.members.some(m => wanted.has(m.toLowerCase()))
        )
          continue;
        const prev = grants.get(key);
        grants.set(key, prev ? maxAccessLevel([prev, level])! : level);
      }
    }
    const out: ScopedGcpProject[] = [];
    for (const p of projects) {
      const keys = [
        `projects/${p.projectNumber}`,
        `projects/${p.projectId}`,
        ...(p.ancestorFolderIds ?? []),
        ...(p.organizationId ? [p.organizationId] : []),
      ];
      const levels = keys
        .map(k => grants.get(k))
        .filter((l): l is ProjectAccessLevel => !!l);
      if (levels.length) out.push(project(p, maxAccessLevel(levels)!));
    }
    return out;
  });
}
