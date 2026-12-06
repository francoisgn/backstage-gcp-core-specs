import { parseEntityRef, stringifyEntityRef } from '@backstage/catalog-model';
import {
  GCP_PROJECT_ID_ANNOTATION,
  maxAccessLevel,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { ProjectInventory } from '../inventory';
import { resolverFromLister } from './base';
import type { GcpProjectAccessResolver } from './types';

/** The minimum of a catalog entity the resolver reads. */
export interface AnnotatedEntity {
  kind: string;
  metadata: { name: string; namespace?: string; title?: string; annotations?: Record<string, string> };
  spec?: { owner?: unknown };
}

/** Reads the catalog entities that carry an annotation. */
export interface CatalogProjectSource {
  listAnnotated(annotation: string): Promise<AnnotatedEntity[]>;
}

/** Options of the `backstage-catalog` resolver. */
export interface BackstageCatalogResolverOptions {
  catalog: CatalogProjectSource;
  /** Only project ids present in the inventory are returned (an annotation cannot point outside it). */
  inventory: ProjectInventory;
  /** Entity kinds read (case-insensitive); default `['Resource']`. */
  kinds?: string[];
  /** Default `gcp.cloud.google.com/project-id`; the value may list several ids separated by commas. */
  annotation?: string;
  /** Level of the owner (user, or members of the owner group); default `read`: `configure` and `admin` must be set explicitly. */
  ownerLevel?: ProjectAccessLevel;
  /** Level of everyone else; default `none`. */
  othersLevel?: ProjectAccessLevel | 'none';
}

function ownerRef(entity: AnnotatedEntity): string | undefined {
  const owner = entity.spec?.owner;
  if (typeof owner !== 'string' || !owner.trim()) return undefined;
  try {
    const ref = parseEntityRef(owner.trim(), { defaultKind: 'group', defaultNamespace: entity.metadata.namespace ?? 'default' });
    return stringifyEntityRef(ref).toLowerCase();
  } catch {
    return undefined;
  }
}

/**
 * `backstage-catalog` (spec §3.1): entities of the configured kinds annotated with the project id give `ownerLevel`
 * (default `read`) to their `spec.owner`; ids absent from the inventory are ignored. Trust model: whoever can register
 * an entity of these kinds can claim a project, so restrict the kinds to what only trusted locations provide.
 * Owner: `spec.owner`
 * (https://backstage.io/docs/features/software-catalog/descriptor-format#specowner-required): the user when the owner
 * is the user, or any member of the owner group, matched against the user's ownership refs (`userGroups`).
 */
export function createBackstageCatalogResolver(options: BackstageCatalogResolverOptions): GcpProjectAccessResolver {
  const annotation = options.annotation ?? GCP_PROJECT_ID_ANNOTATION;
  const ownerLevel = options.ownerLevel ?? 'read';
  const kinds = new Set((options.kinds ?? ['Resource']).map(k => k.toLowerCase()));
  const othersLevel = options.othersLevel ?? 'none';

  return resolverFromLister('backstage-catalog', async (_email, userGroups) => {
    const refs = new Set(userGroups.filter(g => g.includes('/')));
    const levels = new Map<string, { level: ProjectAccessLevel; title?: string }>();
    for (const entity of await options.catalog.listAnnotated(annotation)) {
      if (!kinds.has(String(entity.kind).toLowerCase())) continue;
      const owner = ownerRef(entity);
      const level = owner && refs.has(owner) ? ownerLevel : othersLevel;
      if (level === 'none') continue;
      const ids = (entity.metadata.annotations?.[annotation] ?? '').split(',').map(s => s.trim()).filter(Boolean);
      for (const id of ids) {
        const prev = levels.get(id);
        levels.set(id, { level: prev ? maxAccessLevel([prev.level, level])! : level, title: prev?.title ?? entity.metadata.title });
      }
    }
    if (!levels.size) return [];
    const known = new Map((await options.inventory.listProjects()).map(p => [p.projectId, p]));
    const out: ScopedGcpProject[] = [];
    for (const [projectId, { level }] of [...levels.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const inv = known.get(projectId);
      if (!inv) continue;
      const { organizationId: _org, ...p } = inv;
      out.push({ ...p, accessLevel: level, accessSource: 'backstage-catalog' });
    }
    return out;
  });
}
