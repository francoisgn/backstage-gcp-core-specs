import type { GcpAuth } from '../auth/types';
import type { GcpHttpClient } from '../auth/http';
import type { CloudAssetClient, CloudIdentityGroupsClient, BigQueryReader, ServiceUsageClient } from '../clients';
import type { DirectoryProvider } from '../directory';
import type { GcpGitOpsProvider } from '../gitops';
import type { GcpItsmHook } from '../itsm';
import type { NotificationProvider } from '../notify';
import type { GcpProjectAccessResolver, ScopeGuard } from '../projects';
import type { GcpCoreSettings } from './config';

/**
 * The shared foundation every suite plugin injects through `gcpCoreServiceRef` (SUITE §4, ADR 0003). One instance
 * per backend (root context): caches are shared by every plugin.
 */
export interface GcpCoreService {
  readonly settings: GcpCoreSettings;
  readonly auth: GcpAuth;
  /** Authenticated JSON client for Google REST APIs (quota header, retries, telemetry when given). */
  readonly http: GcpHttpClient;
  /** Cached, scope-guarded project access resolver. */
  readonly projects: GcpProjectAccessResolver;
  readonly scope: ScopeGuard;
  readonly itsm: GcpItsmHook;
  readonly gitops: GcpGitOpsProvider;
  readonly directory: DirectoryProvider;
  readonly notifications: NotificationProvider;
  readonly clients: {
    readonly cloudIdentityGroups: CloudIdentityGroupsClient;
    readonly serviceUsage: ServiceUsageClient;
    readonly cloudAsset: CloudAssetClient;
    readonly bigQuery: BigQueryReader;
  };
}

/** Parts an adopter may replace (see `createGcpCoreService`); a replaced resolver is still cached and scoped. */
export type GcpCoreOverrides = Partial<
  Pick<GcpCoreService, 'auth' | 'itsm' | 'gitops' | 'directory' | 'notifications' | 'projects'> & {
    clients: Partial<GcpCoreService['clients']>;
  }
>;
