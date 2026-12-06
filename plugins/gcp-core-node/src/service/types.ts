import type { AuditLog } from '../helpers/audit';
import type { TelemetryRecorder } from '../helpers/telemetry';
import type { GcpAuth } from '../auth/types';
import type { GcpHttpClient } from '../auth/http';
import type { CloudAssetClient, CloudIdentityGroupsClient, BigQueryReader, ServiceUsageClient } from '../clients';
import type { DirectoryProvider } from '../directory';
import type { GcpGitOpsProvider } from '../gitops';
import type { GcpItsmHook } from '../itsm';
import type { NotificationProvider, SmtpTransport } from '../notify';
import type { ProjectInventory } from '../inventory';
import type { CatalogProjectSource, CatalogUserSource, GcpProjectAccessResolver, ScopeGuard } from '../projects';
import type { GcpCoreSettings } from './config';

/**
 * The shared foundation every suite plugin injects through `gcpCoreServiceRef` (SUITE §4, ADR 0003). One instance
 * per backend (root context): caches are shared by every plugin.
 */
export interface GcpCoreService {
  readonly settings: GcpCoreSettings;
  readonly auth: GcpAuth;
  /** Authenticated JSON client for Google REST APIs (quota header, retries, telemetry); https `*.googleapis.com` only. */
  readonly http: GcpHttpClient;
  /** Records every outbound call of gcp-core's clients (target, operation, origin, duration, outcome; SUITE §5). */
  readonly telemetry: TelemetryRecorder;
  /** Cached, scope-guarded project access resolver. */
  readonly projects: GcpProjectAccessResolver;
  readonly scope: ScopeGuard;
  /** Every project gcp-core can see (Resource Manager in `google` mode), with folder ancestry; not access-filtered. */
  readonly inventory: ProjectInventory;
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
  Pick<GcpCoreService, 'auth' | 'itsm' | 'gitops' | 'directory' | 'notifications' | 'projects' | 'inventory'> & {
    clients: Partial<GcpCoreService['clients']>;
    /** Source of annotated entities for the `backstage-catalog` resolver (default: the catalog service). */
    catalog: CatalogProjectSource;
    /** Source of catalog users for the `catalog` directory and Backstage notifications (default: the catalog service). */
    catalogUsers: CatalogUserSource;
    /** nodemailer-compatible transport for `notifications.mode: smtp` (default: built from `gcpCore.notifications.smtp`). */
    smtpTransport: SmtpTransport;
    /** Telemetry recorder of every outbound call (default: in memory, 10-day retention purged every 6 hours). */
    telemetry: TelemetryRecorder;
    /**
     * Audit log of the providers' writes and shadow skips (`shadowWrite`, SUITE.md §5). Without it they are logged
     * only and the service warns at start; e.g. `createDatabaseAuditLog({ knex, table: 'gcp_core_audit_log' })`.
     */
    audit: AuditLog;
  }
>;
