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
