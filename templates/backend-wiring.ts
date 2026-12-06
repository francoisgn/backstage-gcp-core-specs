// Backend wiring of gcp-core in the adopter's `packages/backend/src/index.ts` (New Backend System only).
// The service needs no registration: `gcpCoreServiceRef` has a default factory, built from `gcpCore` configuration.
import { createBackend } from '@backstage/backend-defaults';

const backend = createBackend();

// Optional: REST /api/gcp-core/v1 used by the shared ProjectPicker of the suite plugins.
backend.add(import('@gcp-backstage/backstage-plugin-gcp-core-backend'));

// Optional: replace a part with your own implementation, without forking (ADR 0003). Example: an internal CMDB
// resolver. A replaced resolver is still wrapped by the scope guard and the cache.
//
// import { gcpCoreServiceFactory, resolverFromLister } from '@gcp-backstage/backstage-plugin-gcp-core-node';
// backend.add(
//   gcpCoreServiceFactory({
//     overrides: {
//       projects: resolverFromLister('internal-cmdb', async (email, groups) => myCmdb.projectsFor(email, groups)),
//     },
//   }),
// );

// Recommended: audit gcp-core's own writes (ITSM tickets, notifications, GitOps change requests) and their shadow
// skips (SUITE.md §5). Without `overrides.audit` they are logged only, and the backend warns at start. `knex` is a
// Knex instance on your backend's PostgreSQL that you own (HOW_TO_INTEGRATE.md §5); any `AuditLog` works.
//
// import { createDatabaseAuditLog, ensureAuditLogTable, gcpCoreServiceFactory } from '@gcp-backstage/backstage-plugin-gcp-core-node';
// await ensureAuditLogTable(knex, 'gcp_core_audit_log');
// backend.add(
//   gcpCoreServiceFactory({
//     overrides: { audit: createDatabaseAuditLog({ knex, table: 'gcp_core_audit_log' }) },
//   }),
// );
// (One gcpCoreServiceFactory per backend: put `audit` and your other overrides in the same call.)

// ...the suite plugins that use gcp-core, e.g.:
// backend.add(import('@gcp-backstage/backstage-plugin-gcp-spend-protection-backend'));

backend.start();
