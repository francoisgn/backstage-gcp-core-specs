import type { ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { GcpHttpClient } from '../auth/http';
import { collect, paginateTokens } from '../helpers/paginate';
import { DEFAULT_SIMULATED_PROJECTS, SimulatedProject } from '../projects/simulated';

/** A project known to the inventory, before any access level is attached. */
export interface InventoryProject extends Omit<ScopedGcpProject, 'accessLevel' | 'accessSource'> {
  /** `organizations/<n>` when the project sits under an organization. */
  organizationId?: string;
}

/** Every project gcp-core may talk about, with its folder ancestry; the resolvers attach access levels to it. */
export interface ProjectInventory {
  readonly id: string;
  listProjects(): Promise<InventoryProject[]>;
}

/** Inventory from a fixed list (simulated mode, tests). */
export function createSimulatedInventory(projects: SimulatedProject[] = DEFAULT_SIMULATED_PROJECTS): ProjectInventory {
  const list = projects.map(({ grants: _grants, ...p }) => ({ ...p }));
  return { id: 'simulated', listProjects: async () => list.map(p => ({ ...p })) };
}

const RM = 'https://cloudresourcemanager.googleapis.com/v3';

interface RmProject {
  name?: string;
  parent?: string;
  projectId?: string;
  displayName?: string;
  labels?: Record<string, string>;
}
interface RmFolder {
  name?: string;
  parent?: string;
}

/**
 * Inventory from Resource Manager v3, read-only: `projects.search`
 * (https://docs.cloud.google.com/resource-manager/reference/rest/v3/projects/search) and `folders.search`
 * (https://docs.cloud.google.com/resource-manager/reference/rest/v3/folders/search) return what the identity may see
 * (`resourcemanager.projects.get` / `folders.get`, e.g. `roles/browser` on the organization). Ancestors are computed
 * from the folder parents; a folder the identity cannot see ends the chain. Cached for `ttlSeconds` (default 900);
 * a failed load is not cached.
 */
export function createResourceManagerInventory(options: {
  http: GcpHttpClient;
  /** `projects.search` query (default `state:ACTIVE`). */
  projectQuery?: string;
  /** Label read as the environment (default `env`). */
  environmentLabel?: string;
  ttlSeconds?: number;
  now?: () => number;
}): ProjectInventory {
  const { http } = options;
  const projectQuery = options.projectQuery ?? 'state:ACTIVE';
  const envLabel = options.environmentLabel ?? 'env';
  const ttl = (options.ttlSeconds ?? 900) * 1000;
  const now = options.now ?? Date.now;
  let cached: { expires: number; value: Promise<InventoryProject[]> } | undefined;

  const search = <T>(path: string, key: string, query: string, operation: string) =>
    collect(
      paginateTokens<T>(async pageToken => {
        const r = await http.request<Record<string, unknown> & { nextPageToken?: string }>({
          url: `${RM}/${path}`,
          query: { query, pageSize: 500, pageToken },
          target: 'cloudresourcemanager',
          operation,
        });
        return { items: r[key] as T[] | undefined, nextPageToken: r.nextPageToken };
      }),
    );

  const load = async (): Promise<InventoryProject[]> => {
    const [projects, folders] = await Promise.all([
      search<RmProject>('projects:search', 'projects', projectQuery, 'projects.search'),
      search<RmFolder>('folders:search', 'folders', 'state:ACTIVE', 'folders.search'),
    ]);
    const parentOf = new Map(folders.filter(f => f.name).map(f => [f.name!, f.parent]));
    const ancestry = (parent?: string) => {
      const chain: string[] = [];
      let organizationId: string | undefined;
      let cur = parent;
      while (cur && !chain.includes(cur)) {
        if (cur.startsWith('organizations/')) {
          organizationId = cur;
          break;
        }
        if (!cur.startsWith('folders/')) break;
        chain.push(cur);
        cur = parentOf.get(cur);
      }
      return { chain, organizationId };
    };
    return projects
      .filter(p => p.projectId)
      .map(p => {
        const { chain, organizationId } = ancestry(p.parent);
        const labels = p.labels ?? {};
        const out: InventoryProject = {
          projectId: p.projectId!,
          projectNumber: p.name?.split('/')[1],
          displayName: p.displayName || p.projectId!,
          ...(labels[envLabel] ? { environment: labels[envLabel] } : {}),
          ...(p.parent?.startsWith('folders/') ? { folderId: p.parent } : {}),
          ancestorFolderIds: chain,
          ...(organizationId ? { organizationId } : {}),
          labels,
        };
        return out;
      });
  };

  return {
    id: 'resource-manager',
    // Copies: the cached list is shared by every plugin of the backend.
    async listProjects() {
      if (cached && cached.expires > now()) return structuredClone(await cached.value);
      const value = load();
      const entry = { expires: now() + ttl, value };
      cached = entry;
      value.catch(() => {
        if (cached === entry) cached = undefined;
      });
      return structuredClone(await value);
    },
  };
}
