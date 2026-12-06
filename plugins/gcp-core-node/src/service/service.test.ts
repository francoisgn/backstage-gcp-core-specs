import { ConfigReader } from '@backstage/config';
import { createBackendPlugin, coreServices } from '@backstage/backend-plugin-api';
import { mockServices, startTestBackend } from '@backstage/backend-test-utils';
import {
  createGcpCoreService,
  gcpCoreServiceFactory,
  gcpCoreServiceRef,
  GcpCoreService,
  readGcpCoreSettings,
} from './index';
import { resolverFromLister } from '../projects';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';

describe('readGcpCoreSettings', () => {
  it('defaults to simulators, shadow mode on, 300 s cache', () => {
    const s = readGcpCoreSettings(new ConfigReader({}));
    expect(s).toMatchObject({
      shadowMode: true,
      clientsMode: 'simulated',
      accessResolver: { mode: 'simulated', cacheTtlSeconds: 300, compositeOf: [] },
      itsmMode: 'log',
      gitopsProvider: 'simulated',
      directoryMode: 'simulated',
      notificationsMode: 'log',
    });
    expect(s.defaulted).toHaveLength(6);
  });

  it('refuses defaulted modes in production but accepts explicit simulators', () => {
    expect(() => readGcpCoreSettings(new ConfigReader({}), { nodeEnv: 'production' })).toThrow(/explicitly in production/);
    const explicit = {
      gcpCore: {
        clients: { mode: 'simulated' },
        accessResolver: { mode: 'simulated' },
        itsm: { mode: 'log' },
        gitops: { provider: 'simulated' },
        directory: { mode: 'simulated' },
        notifications: { mode: 'log' },
      },
    };
    expect(readGcpCoreSettings(new ConfigReader(explicit), { nodeEnv: 'production' }).defaulted).toEqual([]);
  });

  it('rejects unknown modes and an empty composite', () => {
    expect(() => readGcpCoreSettings(new ConfigReader({ gcpCore: { itsm: { mode: 'jira' } } }))).toThrow(/itsm.mode/);
    expect(() => readGcpCoreSettings(new ConfigReader({ gcpCore: { accessResolver: { mode: 'composite' } } }))).toThrow(/compositeOf/);
    expect(() =>
      readGcpCoreSettings(new ConfigReader({ gcpCore: { accessResolver: { mode: 'composite', compositeOf: ['composite'] } } })),
    ).toThrow(/compositeOf/);
  });
});

describe('createGcpCoreService', () => {
  it('builds a fully simulated service, scope-guarded and cached', async () => {
    const core = createGcpCoreService({
      config: new ConfigReader({ gcpCore: { scopeFolders: ['folders/1002'], quotaProject: 'QUOTA_PROJECT' } }),
      logger: mockServices.logger.mock(),
    });
    expect(core.auth.mode).toBe('simulated');
    expect(core.auth.quotaProject).toBe('QUOTA_PROJECT');
    const projects = await core.projects.listUserProjects('u@example.com', []);
    expect(projects.map(p => p.projectId)).toEqual(['demo-payments-prd', 'demo-search-prd', 'demo-shared-prd']);
    expect(core.scope.isInScope({ projectId: 'demo-search-dev', folderId: 'folders/1001' })).toBe(false);
    expect((await core.itsm.recordEvent({ plugin: 'p', action: 'a', actorEmail: 'u@example.com', projectId: 'x', summary: 's', details: {} })).status).toBe('skipped');
  });

  it('accepts overrides and still applies scope and cache', async () => {
    let calls = 0;
    const custom = resolverFromLister('internal-cmdb', async () => {
      calls++;
      return [
        { projectId: 'in', folderId: 'folders/9', displayName: 'in', labels: {}, accessLevel: 'configure', accessSource: 'cmdb' },
        { projectId: 'out', folderId: 'folders/8', displayName: 'out', labels: {}, accessLevel: 'configure', accessSource: 'cmdb' },
      ];
    });
    const core = createGcpCoreService({
      config: new ConfigReader({ gcpCore: { scopeFolders: ['9'] } }),
      logger: mockServices.logger.mock(),
      overrides: { projects: custom },
    });
    expect((await core.projects.listUserProjects('u@example.com', [])).map(p => p.projectId)).toEqual(['in']);
    await core.projects.checkProjectAccess('u@example.com', [], 'in', 'configure');
    expect(calls).toBe(1);
  });

  it('says clearly that real modes are not shipped yet', () => {
    expect(() =>
      createGcpCoreService({
        config: new ConfigReader({ gcpCore: { itsm: { mode: 'jira-cloud' } } }),
        logger: mockServices.logger.mock(),
      }),
    ).toThrow(/not available in this version/);
  });
});

describe('gcpCoreServiceRef', () => {
  async function capture(features: any[] = []) {
    const seen: GcpCoreService[] = [];
    const plugin = (pluginId: string) =>
      createBackendPlugin({
        pluginId,
        register(env) {
          env.registerInit({
            deps: { gcpCore: gcpCoreServiceRef, logger: coreServices.logger },
            async init({ gcpCore }) {
              seen.push(gcpCore);
            },
          });
        },
      });
    await startTestBackend({ features: [plugin('one'), plugin('two'), ...features] });
    return seen;
  }

  it('is injectable through its default factory, one shared instance per backend', async () => {
    const seen = await capture();
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);
    expect(seen[0].settings.shadowMode).toBe(true);
  });

  it('can be replaced with gcpCoreServiceFactory({ overrides })', async () => {
    const itsm = { id: 'custom', recordEvent: async () => ({ status: 'recorded' as const, ticketKey: 'X-1' }) };
    const seen = await capture([gcpCoreServiceFactory({ overrides: { itsm } })]);
    expect(seen[0].itsm.id).toBe('custom');
  });
});

describe('real modes (LOT-002)', () => {
  const build = (gcpCore: object) => createGcpCoreService({ config: new ConfigReader({ gcpCore }), logger: mockServices.logger.mock() });

  it('google clients mode builds the REST clients and the Resource Manager inventory without any network call', () => {
    const core = build({ clients: { mode: 'google' }, quotaProject: 'QUOTA_PROJECT' });
    expect(core.auth.mode).toBe('adc');
    expect(core.inventory.id).toBe('resource-manager');
    expect(typeof core.clients.bigQuery.query).toBe('function');
  });

  it('gcp-iam needs a search scope', () => {
    expect(() => build({ accessResolver: { mode: 'gcp-iam' } })).toThrow(/searchScope is required/);
    expect(build({ accessResolver: { mode: 'gcp-iam', gcpIam: { searchScope: 'organizations/ORG_ID' } } }).projects.id).toContain('gcp-iam');
  });

  it('cloud-identity-group reads patterns and mappings from config', async () => {
    const core = build({
      accessResolver: {
        mode: 'cloud-identity-group',
        groupPattern: {
          configurePattern: 'gcp-{project}-admins@example.com',
          mappings: [{ group: 'readers@example.com', level: 'read', folders: ['folders/1000'] }],
        },
      },
    });
    const out = await core.projects.listUserProjects('u@example.com', ['gcp-demo-search-dev-admins@example.com', 'readers@example.com']);
    expect(out).toHaveLength(6);
    expect(out.find(p => p.projectId === 'demo-search-dev')!.accessLevel).toBe('configure');
  });

  it('groupPattern.enabled false switches the patterns off but keeps the mappings', async () => {
    const core = build({
      accessResolver: {
        mode: 'cloud-identity-group',
        groupPattern: {
          enabled: false,
          configurePattern: 'gcp-{project}-admins@example.com',
          mappings: [{ group: 'readers@example.com', level: 'read', projects: ['demo-search-dev'] }],
        },
      },
    });
    const out = await core.projects.listUserProjects('u@example.com', ['gcp-demo-search-dev-admins@example.com', 'readers@example.com']);
    expect(out.map(p => [p.projectId, p.accessLevel])).toEqual([['demo-search-dev', 'read']]);
  });

  it('a composite of real and simulated resolvers is built from config', () => {
    const core = build({ accessResolver: { mode: 'composite', compositeOf: ['backstage-catalog', 'simulated'] } });
    expect(core.projects.id).toContain('composite');
  });

  it('backstage-catalog reads the catalog attached by the first plugin', async () => {
    const seen: GcpCoreService[] = [];
    await startTestBackend({
      features: [
        mockServices.rootConfig.factory({ data: { gcpCore: { accessResolver: { mode: 'backstage-catalog' } } } }),
        catalogServiceMock.factory({
          entities: [
            {
              apiVersion: 'backstage.io/v1alpha1',
              kind: 'Component',
              metadata: { name: 'pay', annotations: { 'gcp.cloud.google.com/project-id': 'demo-payments-dev' } },
              spec: { owner: 'team-payments', type: 'service', lifecycle: 'production' },
            },
          ],
        }),
        createBackendPlugin({
          pluginId: 'one',
          register(env) {
            env.registerInit({ deps: { gcpCore: gcpCoreServiceRef }, async init({ gcpCore }) { seen.push(gcpCore); } });
          },
        }),
      ],
    });
    const out = await seen[0].projects.listUserProjects('dev@example.com', ['group:default/team-payments']);
    expect(out.map(p => [p.projectId, p.accessLevel, p.displayName])).toEqual([['demo-payments-dev', 'configure', 'Payments (dev)']]);
  });

  it('without an attached catalog the catalog resolver is UPSTREAM_UNAVAILABLE', async () => {
    const core = build({ accessResolver: { mode: 'backstage-catalog' } });
    await expect(core.projects.listUserProjects('u@example.com', ['group:default/x'])).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });
});
