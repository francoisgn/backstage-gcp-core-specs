import type { LoggerService } from '@backstage/backend-plugin-api';
import type { Config } from '@backstage/config';
import { GcpCoreError } from '@belayline/backstage-plugin-gcp-core-common';
import { createAdcAuth, createSimulatedAuth } from '../auth/adc';
import { createGcpHttpClient } from '../auth/http';
import {
  createGoogleBigQueryReader,
  createGoogleCloudAssetClient,
  createGoogleCloudIdentityGroupsClient,
  createGoogleServiceUsageClient,
  createSimulatedBigQueryReader,
  createSimulatedCloudAssetClient,
  createSimulatedCloudIdentityGroupsClient,
  createSimulatedServiceUsageClient,
} from '../clients';
import { createSimulatedDirectoryProvider } from '../directory';
import { createSimulatedGitOpsProvider } from '../gitops';
import { createLogItsmHook, createSimulatedItsmHook, GcpItsmHook } from '../itsm';
import { createLogNotificationProvider, createSimulatedNotificationProvider, NotificationProvider } from '../notify';
import { createResourceManagerInventory, createSimulatedInventory } from '../inventory';
import {
  CatalogProjectSource,
  createBackstageCatalogResolver,
  createCachedProjectAccessResolver,
  createCloudIdentityGroupResolver,
  createDeferredCatalogSource,
  createGcpIamResolver,
  createCompositeProjectAccessResolver,
  createScopedProjectAccessResolver,
  createScopeGuard,
  createSimulatedProjectAccessResolver,
  GcpProjectAccessResolver,
} from '../projects';
import { readGcpCoreSettings } from './config';
import type { GcpCoreOverrides, GcpCoreService } from './types';

/** Inputs to build a service outside the factory (tests, custom wiring). */
export interface CreateGcpCoreServiceOptions {
  config: Config;
  logger: LoggerService;
  /** Replace any part (an internal IAM/CMDB/ITSM integration) without forking. */
  overrides?: GcpCoreOverrides;
  /** Default `process.env.NODE_ENV`. */
  nodeEnv?: string;
}

const notYet = (what: string): never => {
  throw new GcpCoreError(
    'CONFIG_INVALID',
    `${what} is not available in this version of gcp-core yet (LOT-003); use "simulated" or provide an override`,
  );
};

/** Lets the plugin-scoped factory hand its catalog client to the root-context service (see `gcpCoreServiceRef`). */
export const catalogAttachers = new WeakMap<GcpCoreService, (source: CatalogProjectSource) => void>();

const levelKey = (c: Config, key: string) => c.getOptionalString(key) as 'read' | 'configure' | 'admin' | undefined;

/** Builds the service from `gcpCore` configuration (the default factory of `gcpCoreServiceRef` calls this). */
export function createGcpCoreService(options: CreateGcpCoreServiceOptions): GcpCoreService {
  const { config, logger } = options;
  const o = options.overrides ?? {};
  const settings = readGcpCoreSettings(config, { nodeEnv: options.nodeEnv ?? process.env.NODE_ENV });
  const simulatedClients = settings.clientsMode === 'simulated';

  const auth =
    o.auth ??
    (simulatedClients
      ? createSimulatedAuth({ quotaProject: settings.quotaProject })
      : createAdcAuth({ quotaProject: settings.quotaProject }));
  const http = createGcpHttpClient({ auth });

  const clients: GcpCoreService['clients'] = {
    cloudIdentityGroups:
      o.clients?.cloudIdentityGroups ??
      (simulatedClients ? createSimulatedCloudIdentityGroupsClient() : createGoogleCloudIdentityGroupsClient({ http })),
    serviceUsage: o.clients?.serviceUsage ?? (simulatedClients ? createSimulatedServiceUsageClient() : createGoogleServiceUsageClient({ http })),
    cloudAsset: o.clients?.cloudAsset ?? (simulatedClients ? createSimulatedCloudAssetClient() : createGoogleCloudAssetClient({ http })),
    bigQuery:
      o.clients?.bigQuery ??
      (simulatedClients
        ? createSimulatedBigQueryReader()
        : createGoogleBigQueryReader({
            http,
            defaultProjectId: settings.quotaProject,
            defaultMaximumBytesBilled: config.getOptionalString('gcpCore.clients.bigQuery.maximumBytesBilled'),
          })),
  };
  const inventory =
    o.inventory ??
    (simulatedClients
      ? createSimulatedInventory()
      : createResourceManagerInventory({
          http,
          projectQuery: config.getOptionalString('gcpCore.inventory.projectQuery'),
          environmentLabel: config.getOptionalString('gcpCore.inventory.environmentLabel'),
          ttlSeconds: config.getOptionalNumber('gcpCore.inventory.cacheTtlSeconds'),
        }));
  const deferredCatalog = createDeferredCatalogSource();
  const catalogSource = o.catalog ?? deferredCatalog;
  const ar = config.getOptionalConfig('gcpCore.accessResolver');

  const resolverFor = (mode: string): GcpProjectAccessResolver => {
    if (mode === 'simulated') {
      return createSimulatedProjectAccessResolver({
        adminPrincipals: config.getOptionalStringArray('gcpCore.accessResolver.simulated.adminPrincipals'),
        everyoneReads: config.getOptionalBoolean('gcpCore.accessResolver.simulated.everyoneReads'),
      });
    }
    if (mode === 'gcp-iam') {
      const searchScope = ar?.getOptionalString('gcpIam.searchScope');
      if (!searchScope) {
        throw new GcpCoreError('CONFIG_INVALID', 'gcpCore.accessResolver.gcpIam.searchScope is required (organizations/<n> or folders/<n>)');
      }
      return createGcpIamResolver({
        cloudAsset: clients.cloudAsset,
        inventory,
        groups: ar?.getOptionalBoolean('gcpIam.expandGroups') === false ? undefined : clients.cloudIdentityGroups,
        searchScope,
        readRoles: ar?.getOptionalStringArray('gcpIam.readRoles'),
        configureRoles: ar?.getOptionalStringArray('gcpIam.configureRoles'),
        platformAdminGroups: ar?.getOptionalStringArray('gcpIam.platformAdminGroups'),
      });
    }
    if (mode === 'cloud-identity-group') {
      const gp = ar?.getOptionalConfig('groupPattern');
      return createCloudIdentityGroupResolver({
        inventory,
        groups: gp?.getOptionalBoolean('expandGroups') === false ? undefined : clients.cloudIdentityGroups,
        // `enabled: false` switches the naming patterns off; explicit mappings still apply.
        configurePattern: gp?.getOptionalBoolean('enabled') === false ? undefined : gp?.getOptionalString('configurePattern'),
        readPattern: gp?.getOptionalBoolean('enabled') === false ? undefined : gp?.getOptionalString('readPattern'),
        mappings: (gp?.getOptionalConfigArray('mappings') ?? []).map(m => ({
          group: m.getString('group'),
          level: levelKey(m, 'level') ?? 'read',
          projects: m.getOptionalStringArray('projects'),
          folders: m.getOptionalStringArray('folders'),
        })),
      });
    }
    if (mode === 'backstage-catalog') {
      return createBackstageCatalogResolver({
        catalog: catalogSource,
        inventory,
        annotation: ar?.getOptionalString('catalog.annotation'),
        ownerLevel: levelKey(ar!, 'catalog.ownerLevel'),
        othersLevel: ar?.getOptionalString('catalog.othersLevel') as 'none' | 'read' | undefined,
      });
    }
    return notYet(`accessResolver mode "${mode}"`);
  };
  const scope = createScopeGuard({ scopeProjects: settings.scopeProjects, scopeFolders: settings.scopeFolders });
  const rawResolver =
    o.projects ??
    (settings.accessResolver.mode === 'composite'
      ? createCompositeProjectAccessResolver(settings.accessResolver.compositeOf.map(resolverFor))
      : resolverFor(settings.accessResolver.mode));
  const projects = createCachedProjectAccessResolver(createScopedProjectAccessResolver(rawResolver, scope), {
    ttlSeconds: settings.accessResolver.cacheTtlSeconds,
  });

  const itsmFor = (mode: string): GcpItsmHook => {
    if (mode === 'log') return createLogItsmHook(logger);
    if (mode === 'simulated') return createSimulatedItsmHook();
    return notYet(`itsm mode "${mode}"`);
  };
  const itsm = o.itsm ?? itsmFor(settings.itsmMode);
  const gitops =
    o.gitops ??
    (settings.gitopsProvider === 'simulated'
      ? createSimulatedGitOpsProvider({ shadowMode: settings.shadowMode })
      : notYet(`gitops provider "${settings.gitopsProvider}"`));
  const directory =
    o.directory ??
    (settings.directoryMode === 'simulated' ? createSimulatedDirectoryProvider() : notYet(`directory mode "${settings.directoryMode}"`));
  const notificationsFor = (mode: string): NotificationProvider => {
    if (mode === 'log') return createLogNotificationProvider(logger);
    if (mode === 'simulated') return createSimulatedNotificationProvider();
    return notYet(`notifications mode "${mode}"`);
  };
  const notifications = o.notifications ?? notificationsFor(settings.notificationsMode);

  if (settings.defaulted.length) {
    logger.warn(`gcp-core: simulated or no-op defaults in use for ${settings.defaulted.join(', ')}`);
  }
  logger.info('gcp-core ready', {
    shadowMode: settings.shadowMode,
    accessResolver: projects.id,
    itsm: itsm.id,
    gitops: gitops.id,
    directory: directory.id,
    notifications: notifications.id,
    auth: auth.mode,
    inventory: inventory.id,
  });
  const service: GcpCoreService = { settings, auth, http, projects, scope, inventory, itsm, gitops, directory, notifications, clients };
  if (!o.catalog) catalogAttachers.set(service, source => deferredCatalog.attach(source));
  return service;
}
