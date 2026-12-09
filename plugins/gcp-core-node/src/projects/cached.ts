import { normalizeEmail, ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { resolverFromLister } from './base';
import type { GcpProjectAccessResolver } from './types';

/** TTL and size bound of the resolver cache. */
export interface CachedResolverOptions {
  /** Default 300 s (spec §3.4); 0 disables the cache. */
  ttlSeconds?: number;
  now?: () => number;
  /** Bound on cached users (default 5000); the oldest entry is evicted first. */
  maxEntries?: number;
}

/**
 * In-memory TTL cache in front of a resolver (spec §3.4: protects Google quotas). Key: user e-mail plus sorted
 * groups. Concurrent misses for the same key share one call. `invalidate(email)` drops a user, `invalidate()` all.
 */
export function createCachedProjectAccessResolver(
  inner: GcpProjectAccessResolver,
  options: CachedResolverOptions = {},
): GcpProjectAccessResolver {
  const ttlMs = (options.ttlSeconds ?? 300) * 1000;
  const now = options.now ?? Date.now;
  const maxEntries = options.maxEntries ?? 5000;
  const cache = new Map<string, { email: string; expires: number; value: Promise<ScopedGcpProject[]> }>();

  return resolverFromLister(
    inner.id,
    async (email, groups) => {
      if (ttlMs <= 0) return inner.listUserProjects(email, groups, 'read');
      const key = `${email}\u0000${[...groups].sort().join('\u0000')}`;
      const hit = cache.get(key);
      // Answers are shared by every plugin of the backend: hand out copies, never the cached objects.
      if (hit && hit.expires > now()) return structuredClone(await hit.value);
      const value = inner.listUserProjects(email, groups, 'read');
      cache.delete(key);
      cache.set(key, { email, expires: now() + ttlMs, value });
      while (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
      // A failed lookup is not cached.
      value.catch(() => {
        if (cache.get(key)?.value === value) cache.delete(key);
      });
      return structuredClone(await value);
    },
    {
      invalidate(userEmail) {
        if (userEmail === undefined) cache.clear();
        else {
          const email = normalizeEmail(userEmail);
          for (const [k, v] of cache) if (v.email === email) cache.delete(k);
        }
        inner.invalidate?.(userEmail);
      },
    },
  );
}
