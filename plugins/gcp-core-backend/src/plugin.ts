import { coreServices, createBackendPlugin } from '@backstage/backend-plugin-api';
import { catalogServiceRef } from '@backstage/plugin-catalog-node';
import { gcpCorePermissions } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { createUserIdentityResolver, gcpCoreServiceRef } from '@gcp-backstage/backstage-plugin-gcp-core-node';
import { createRouter } from './router';

/**
 * Optional `gcp-core` backend plugin (SUITE §4): REST for the shared project picker. Other suite plugins do not
 * need it server-side; they inject `gcpCoreServiceRef` directly.
 */
export const gcpCorePlugin = createBackendPlugin({
  pluginId: 'gcp-core',
  register(env) {
    env.registerInit({
      deps: {
        gcpCore: gcpCoreServiceRef,
        catalog: catalogServiceRef,
        userInfo: coreServices.userInfo,
        auth: coreServices.auth,
        httpAuth: coreServices.httpAuth,
        httpRouter: coreServices.httpRouter,
        permissions: coreServices.permissions,
        permissionsRegistry: coreServices.permissionsRegistry,
        logger: coreServices.logger,
      },
      async init({ gcpCore, catalog, userInfo, auth, httpAuth, httpRouter, permissions, permissionsRegistry, logger }) {
        permissionsRegistry.addPermissions(gcpCorePermissions);
        const identity = createUserIdentityResolver({ userInfo, catalog, auth, logger });
        httpRouter.use(await createRouter({ gcpCore, identity, httpAuth, permissions, logger }));
        httpRouter.addAuthPolicy({ path: '/v1/health', allow: 'unauthenticated' });
      },
    });
  },
});
