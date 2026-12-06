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

// ...the suite plugins that use gcp-core, e.g.:
// backend.add(import('@gcp-backstage/backstage-plugin-gcp-spend-protection-backend'));

backend.start();
