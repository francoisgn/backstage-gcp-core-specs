# 0005 — Project access resolution: derived filters, composite merge, TTL cache, scope guard, explicit modes in production

**Status:** Accepted — 2026-12-06 (spec §3.1, §3.4; SUITE.md §5)

## Context

Every suite plugin asks "which GCP projects can the signed-in user view or configure, and with what level?" (spec
§1). Several sources can grant access (IAM, Cloud Identity groups, catalog ownership); the answer must be cached
(default 5 min) and never include a project outside the configured perimeter.

## Decision

1. **One behaviour for every resolver.** A resolver lists every project the user can access at any level;
   `minLevel` filtering and `checkProjectAccess` are derived from that list (`resolverFromLister`), so a custom
   resolver cannot answer the two methods inconsistently. E-mails and groups are lowercased first.
2. **Composite** (`mode: composite`, `compositeOf: [...]`): a project granted by several resolvers appears once, with
   the strongest level; on equal levels the sources are joined (`gcp-iam+backstage-catalog`); owners are merged. A
   failing member fails the whole answer (no silently partial access list).
3. **Cache**: in memory, per user e-mail and sorted groups, TTL `cacheTtlSeconds` (default 300, 0 disables), shared by
   every plugin of the backend (ADR 0003); concurrent misses share one call; failures are not cached;
   `invalidate(email?)`. A PostgreSQL cache (spec §3.4 "in-memory / PostgreSQL") is not needed while one instance
   serves the backend; it is revisited if multi-replica load shows quota pressure.
4. **Scope guard**: `scopeProjects` and `scopeFolders` (`123` or `folders/123`); a project is in scope when listed, or
   when its folder or an ancestor folder is listed; both empty = no restriction. The guard wraps every resolver,
   including an adopter's override; `assertInScope` gives `PROJECT_OUT_OF_SCOPE` (403).
5. **Group membership** (review of LOT-001/002, 2026-12-06): only Cloud Identity proves that a user is in a Google
   group; catalog Group e-mails count only with `accessResolver.trustCatalogGroups: true`. `expandGroups` stays true by
   default, because it is then the only source of groups: Google documents `searchTransitiveGroups` as available only
   to Google Workspace Enterprise and Cloud Identity Premium
   (https://docs.cloud.google.com/identity/docs/reference/rest/v1/groups.memberships/searchTransitiveGroups), so on
   other editions the call fails with `CONFIG_INVALID` naming `expandGroups: false` (no group-based access then,
   unless the adopter trusts the catalog). Failing loudly is preferred to silently dropping group grants.
6. **Explicit modes in production**: with no configuration every mode is simulated; with `NODE_ENV=production` a mode
   left unset fails start-up (`CONFIG_INVALID`), an explicit `simulated` is accepted (demo instances). An adopter
   never runs on fixture data by omission.

## Consequences

- The level semantics of the real resolvers (role lists, group patterns, catalog ownership) are configuration
  (`gcpCore.accessResolver.*`), implemented in LOT-002 against the cited Cloud Asset Inventory and Cloud Identity
  references.
