import { compareAccessLevels, ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { resolverFromLister } from './base';
import type { GcpProjectAccessResolver } from './types';

/**
 * Combines several resolvers (spec §3.1 "combinable"): a project granted by any of them is listed once, with the
 * strongest level; `accessSource` names every resolver that granted that level (`gcp-iam+backstage-catalog`), owners
 * are merged. A failing resolver fails the whole answer (no silent partial access list).
 */
export function createCompositeProjectAccessResolver(
  resolvers: GcpProjectAccessResolver[],
): GcpProjectAccessResolver {
  if (resolvers.length === 0) throw new Error('composite access resolver needs at least one resolver');
  return resolverFromLister(
    `composite(${resolvers.map(r => r.id).join(',')})`,
    async (email, groups) => {
      const answers = await Promise.all(resolvers.map(r => r.listUserProjects(email, groups, 'read')));
      const merged = new Map<string, ScopedGcpProject>();
      for (const list of answers) {
        for (const p of list) {
          const seen = merged.get(p.projectId);
          if (!seen) {
            merged.set(p.projectId, { ...p, labels: { ...p.labels } });
            continue;
          }
          const cmp = compareAccessLevels(p.accessLevel, seen.accessLevel);
          const owners = [...new Set([...(seen.owners ?? []), ...(p.owners ?? [])])];
          const base = cmp > 0 ? { ...seen, ...p } : { ...p, ...seen };
          base.labels = { ...p.labels, ...seen.labels };
          if (cmp === 0) base.accessSource = joinSources(seen.accessSource, p.accessSource);
          else base.accessSource = cmp > 0 ? p.accessSource : seen.accessSource;
          if (owners.length) base.owners = owners;
          merged.set(p.projectId, base);
        }
      }
      return [...merged.values()].sort((a, b) => a.projectId.localeCompare(b.projectId));
    },
    {
      invalidate(email) {
        for (const r of resolvers) r.invalidate?.(email);
      },
    },
  );
}

function joinSources(a: string, b: string): string {
  return [...new Set([...a.split('+'), ...b.split('+')])].join('+');
}
