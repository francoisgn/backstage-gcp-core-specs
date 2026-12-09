import type { AuthService, BackstageCredentials, UserInfoService } from '@backstage/backend-plugin-api';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import { GcpCoreError, isValidEmail, normalizeEmail } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/** Who is calling, as the suite's resolvers need it (SUITE §5 "Identity": the lowercased e-mail is the key). */
export interface SuiteUserIdentity {
  /** Lowercased e-mail from the user entity `spec.profile.email`. */
  email: string;
  userEntityRef: string;
  /** Catalog refs the user owns through (user + groups), lowercased. */
  ownershipEntityRefs: string[];
  /** Lowercased e-mails of the group entities among `ownershipEntityRefs` that have `spec.profile.email`. */
  groupEmails: string[];
  /** What to pass as `userGroups` to a `GcpProjectAccessResolver`: group e-mails then ownership refs. */
  userGroups: string[];
}

/** Turns request credentials into the e-mail and groups the access resolvers need. */
export interface UserIdentityResolver {
  resolve(credentials: BackstageCredentials): Promise<SuiteUserIdentity>;
}

/**
 * Resolves the signed-in user with `coreServices.userInfo` (https://backstage.io/docs/backend-system/core-services/user-info)
 * and the catalog (`catalogServiceRef`, https://backstage.io/docs/features/software-catalog/) for the e-mails of
 * the user and group entities (`spec.profile.email`, https://backstage.io/docs/features/software-catalog/descriptor-format#kind-user).
 * Answers are cached for `ttlSeconds` (default 60).
 */
export function createUserIdentityResolver(options: {
  userInfo: UserInfoService;
  catalog: Pick<CatalogService, 'getEntitiesByRefs'>;
  auth: Pick<AuthService, 'getOwnServiceCredentials'>;
  ttlSeconds?: number;
  now?: () => number;
}): UserIdentityResolver {
  const ttl = (options.ttlSeconds ?? 60) * 1000;
  const now = options.now ?? Date.now;
  const cache = new Map<string, { expires: number; value: Promise<SuiteUserIdentity> }>();

  const load = async (credentials: BackstageCredentials): Promise<SuiteUserIdentity> => {
    const info = await options.userInfo.getUserInfo(credentials);
    const userRef = info.userEntityRef.toLowerCase();
    const ownership = [...new Set(info.ownershipEntityRefs.map(r => r.toLowerCase()))];
    const refs = [...new Set([userRef, ...ownership.filter(r => r.startsWith('group:'))])];
    const { items } = await options.catalog.getEntitiesByRefs(
      { entityRefs: refs, fields: ['kind', 'metadata.name', 'metadata.namespace', 'spec.profile.email'] },
      { credentials: await options.auth.getOwnServiceCredentials() },
    );
    const emailOf = (i: number) => {
      const raw = (items[i]?.spec as any)?.profile?.email;
      return typeof raw === 'string' && isValidEmail(raw.trim()) ? normalizeEmail(raw) : undefined;
    };
    const email = emailOf(0);
    if (!email) {
      throw new GcpCoreError('UNAUTHENTICATED', 'The signed-in user has no e-mail in the catalog (spec.profile.email)', {
        userEntityRef: userRef,
      });
    }
    const groupEmails = [...new Set(refs.slice(1).map((_, i) => emailOf(i + 1)).filter((e): e is string => !!e))].sort();
    return {
      email,
      userEntityRef: userRef,
      ownershipEntityRefs: ownership,
      groupEmails,
      userGroups: [...groupEmails, ...ownership],
    };
  };

  return {
    resolve(credentials) {
      const principal = (credentials.principal as { userEntityRef?: string }).userEntityRef;
      if (!principal) {
        return Promise.reject(new GcpCoreError('UNAUTHENTICATED', 'A signed-in user is required'));
      }
      const key = principal.toLowerCase();
      const hit = cache.get(key);
      if (hit && hit.expires > now()) return hit.value;
      const value = load(credentials);
      cache.set(key, { expires: now() + ttl, value });
      value.catch(() => cache.delete(key));
      return value;
    },
  };
}
