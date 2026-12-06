import { coreServices, createServiceFactory, createServiceRef } from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { notificationService } from '@backstage/plugin-notifications-node';
import { createCatalogServiceProjectSource } from '../projects/catalogSource';
import { attachGcpCoreNotificationService, catalogAttachers, createGcpCoreService } from './createGcpCoreService';
import type { GcpCoreService } from './types';

const pluginDeps = {
  config: coreServices.rootConfig,
  rootLogger: coreServices.rootLogger,
  catalog: catalogServiceRef,
  auth: coreServices.auth,
  notifications: notificationService,
};

/**
 * Per plugin: hands the first plugin's catalog client (for the `backstage-catalog` resolver and the `catalog`
 * directory) and Backstage notification service (for `notifications.mode: backstage-notifications`) to the shared
 * service. Notifications are therefore sent with the credentials of the first plugin that injected gcp-core.
 */
function attachPluginServices(
  deps: { catalog: typeof catalogServiceRef.T; auth: typeof coreServices.auth.T; notifications: typeof notificationService.T },
  core: GcpCoreService,
) {
  catalogAttachers.get(core)?.(createCatalogServiceProjectSource(deps));
  attachGcpCoreNotificationService(core, deps.notifications);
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
  id: 'gcp-backstage.gcp-core',
  scope: 'plugin',
  defaultFactory: async service =>
    createServiceFactory({
      service,
      deps: pluginDeps,
      createRootContext({ config, rootLogger }) {
        return createGcpCoreService({ config, logger: rootLogger.child({ service: 'gcp-core' }) });
      },
      factory: attachPluginServices,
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
    factory: attachPluginServices,
  });
}
