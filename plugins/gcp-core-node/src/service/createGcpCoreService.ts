import type { LoggerService } from '@backstage/backend-plugin-api';
import type { Config } from '@backstage/config';
import { GcpCoreError } from '@belayline/backstage-plugin-gcp-core-common';
import { createAdcAuth, createSimulatedAuth } from '../auth/adc';
import { createGcpHttpClient } from '../auth/http';
import {
  createSimulatedBigQueryReader,
  createSimulatedCloudAssetClient,
  createSimulatedCloudIdentityGroupsClient,
  createSimulatedServiceUsageClient,
} from '../clients';
import { createSimulatedDirectoryProvider } from '../directory';
import { createSimulatedGitOpsProvider } from '../gitops';
import { createLogItsmHook, createSimulatedItsmHook, GcpItsmHook } from '../itsm';
import { createLogNotificationProvider, createSimulatedNotificationProvider, NotificationProvider } from '../notify';
import {
  createCachedProjectAccessResolver,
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
    `${what} is not available in this version of gcp-core yet (LOT-002); use "simulated" or provide an override`,
  );
};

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
      (simulatedClients ? createSimulatedCloudIdentityGroupsClient() : notYet('clients.mode "google"')),
    serviceUsage: o.clients?.serviceUsage ?? (simulatedClients ? createSimulatedServiceUsageClient() : notYet('clients.mode "google"')),
    cloudAsset: o.clients?.cloudAsset ?? (simulatedClients ? createSimulatedCloudAssetClient() : notYet('clients.mode "google"')),
    bigQuery: o.clients?.bigQuery ?? (simulatedClients ? createSimulatedBigQueryReader() : notYet('clients.mode "google"')),
  };

  const resolverFor = (mode: string): GcpProjectAccessResolver => {
    if (mode === 'simulated') {
      return createSimulatedProjectAccessResolver({
        adminPrincipals: config.getOptionalStringArray('gcpCore.accessResolver.simulated.adminPrincipals'),
        everyoneReads: config.getOptionalBoolean('gcpCore.accessResolver.simulated.everyoneReads'),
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
  });
  return { settings, auth, http, projects, scope, itsm, gitops, directory, notifications, clients };
}
