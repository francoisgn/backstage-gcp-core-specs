import { coreServices, createServiceFactory } from '@backstage/backend-plugin-api';
import { mockServices, startTestBackend } from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import request from 'supertest';
import gcpCorePlugin from './index';

async function start() {
  const { server } = await startTestBackend({
    features: [
      gcpCorePlugin,
      catalogServiceMock.factory({
        entities: [
          {
            apiVersion: 'backstage.io/v1alpha1',
            kind: 'User',
            metadata: { name: 'mock', namespace: 'default' },
            spec: { profile: { email: 'Dev@example.com' }, memberOf: [] },
          },
          {
            apiVersion: 'backstage.io/v1alpha1',
            kind: 'Group',
            metadata: { name: 'team-search', namespace: 'default' },
            spec: { type: 'team', profile: { email: 'team-search@example.com' }, children: [] },
          },
        ],
      }),
      createServiceFactory({
        service: coreServices.userInfo,
        deps: {},
        factory: () =>
          mockServices.userInfo({
            userEntityRef: 'user:default/mock',
            ownershipEntityRefs: ['user:default/mock', 'group:default/team-search'],
          }),
      }),
    ],
  });
  return server;
}

describe('gcp-core backend plugin', () => {
  it('serves a public health endpoint with the active modes', async () => {
    const server = await start();
    const res = await request(server).get('/api/gcp-core/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', shadowMode: true, modes: { auth: 'simulated' } });
  });

  it('lists the projects of the signed-in user at the requested level', async () => {
    const server = await start();
    const res = await request(server).get('/api/gcp-core/v1/projects/mine?minLevel=configure');
    expect(res.status).toBe(200);
    expect(res.body.items.map((p: any) => p.projectId)).toEqual(['demo-search-dev', 'demo-search-prd', 'demo-search-stg']);
  });

  it('rejects an invalid minLevel with the suite error envelope', async () => {
    const server = await start();
    const res = await request(server).get('/api/gcp-core/v1/projects/mine?minLevel=owner');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: { code: 'INVALID_REQUEST', message: expect.any(String) } });
  });

  it('refuses a service principal (user only)', async () => {
    const server = await start();
    const res = await request(server)
      .get('/api/gcp-core/v1/projects/mine')
      .set('authorization', 'Bearer mock-service-token');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
