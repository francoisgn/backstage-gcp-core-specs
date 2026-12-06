import { parseEntityRef, stringifyEntityRef } from '@backstage/catalog-model';
import {
  GCP_PROJECT_ID_ANNOTATION,
  maxAccessLevel,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@belayline/backstage-plugin-gcp-core-common';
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
  /** Gives display names and folders to the projects it knows; others keep the entity's data. */
  inventory?: ProjectInventory;
  /** Default `gcp.cloud.google.com/project-id`; the value may list several ids separated by commas. */
  annotation?: string;
  /** Level of the owner (user, or members of the owner group); default `configure`. */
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
 * `backstage-catalog` (spec §3.1): entities annotated with the project id give `ownerLevel` to their `spec.owner`
 * (https://backstage.io/docs/features/software-catalog/descriptor-format#specowner-required): the user when the owner
 * is the user, or any member of the owner group, matched against the user's ownership refs (`userGroups`).
 */
export function createBackstageCatalogResolver(options: BackstageCatalogResolverOptions): GcpProjectAccessResolver {
  const annotation = options.annotation ?? GCP_PROJECT_ID_ANNOTATION;
  const ownerLevel = options.ownerLevel ?? 'configure';
  const othersLevel = options.othersLevel ?? 'none';

  return resolverFromLister('backstage-catalog', async (_email, userGroups) => {
    const refs = new Set(userGroups.filter(g => g.includes('/')));
    const levels = new Map<string, { level: ProjectAccessLevel; title?: string }>();
    for (const entity of await options.catalog.listAnnotated(annotation)) {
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
    const known = new Map((options.inventory ? await options.inventory.listProjects() : []).map(p => [p.projectId, p]));
    return [...levels.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([projectId, { level }]): ScopedGcpProject => {
        const inv = known.get(projectId);
        if (inv) {
          const { organizationId: _org, ...p } = inv;
          return { ...p, accessLevel: level, accessSource: 'backstage-catalog' };
        }
        return { projectId, displayName: projectId, labels: {}, accessLevel: level, accessSource: 'backstage-catalog' };
      });
  });
}
