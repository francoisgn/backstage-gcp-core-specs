import { coreServices, createServiceFactory, createServiceRef } from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { createCatalogServiceProjectSource } from '../projects/catalogSource';
import { catalogAttachers, createGcpCoreService } from './createGcpCoreService';
import type { GcpCoreService } from './types';

const pluginDeps = {
  config: coreServices.rootConfig,
  rootLogger: coreServices.rootLogger,
  catalog: catalogServiceRef,
  auth: coreServices.auth,
};

/** Per plugin: hands the first plugin's catalog client to the shared service (for the `backstage-catalog` resolver). */
function attachCatalog(deps: { catalog: typeof catalogServiceRef.T; auth: typeof coreServices.auth.T }, core: GcpCoreService) {
  catalogAttachers.get(core)?.(createCatalogServiceProjectSource(deps));
  return core;
}

/**
 * The gcp-core service (ADR 0003: a service, not a plugin). Inject it in any backend plugin or module:
 *
 * ```ts
 * deps: { gcpCore: gcpCoreServiceRef }
 * ```
 *
 * The default factory builds it from `gcpCore` configuration once per backend (root context), so caches are
 * shared. Replace it with `gcpCoreServiceFactory({ overrides })` or your own `createServiceFactory` for
 * `gcpCoreServiceRef` (https://backstage.io/docs/backend-system/architecture/services).
 */
export const gcpCoreServiceRef = createServiceRef<GcpCoreService>({
  id: 'belayline.gcp-core',
  scope: 'plugin',
  defaultFactory: async service =>
    createServiceFactory({
      service,
      deps: pluginDeps,
      createRootContext({ config, rootLogger }) {
        return createGcpCoreService({ config, logger: rootLogger.child({ service: 'gcp-core' }) });
      },
      factory: attachCatalog,
    }),
});

/** A factory with overrides, to register in the backend: `backend.add(gcpCoreServiceFactory({ overrides }))`. */
export function gcpCoreServiceFactory(options: Pick<Parameters<typeof createGcpCoreService>[0], 'overrides'> = {}) {
  return createServiceFactory({
    service: gcpCoreServiceRef,
    deps: pluginDeps,
    createRootContext({ config, rootLogger }) {
      return createGcpCoreService({
        config,
        logger: rootLogger.child({ service: 'gcp-core' }),
        overrides: options.overrides,
      });
    },
    factory: attachCatalog,
  });
}
