import express from 'express';
import request from 'supertest';
import { mockServices } from '@backstage/backend-test-utils';
import { AuthorizeResult } from '@backstage/plugin-permission-common';
import { createRouter } from './router';

describe('router error handler', () => {
  it('logs and returns only a code for an unknown error, never its text', async () => {
    const logger = mockServices.logger.mock();
    const gcpCore = { projects: { listUserProjects: async () => Promise.reject(new Error('GET https://bot:hunter2@h.example.com/x?token=t0k failed')) } } as any;
    const router = await createRouter({
      gcpCore,
      identity: { resolve: async () => ({ email: 'dev@example.com', userGroups: [] }) } as any,
      httpAuth: { credentials: async () => ({}) } as any,
      permissions: { authorize: async () => [{ result: AuthorizeResult.ALLOW }] } as any,
      logger,
    });
    const res = await request(express().use(router)).get('/v1/projects/mine');
    expect(res.status).toBe(500);
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls);
    expect(logged).toContain('INTERNAL');
    for (const secret of ['hunter2', 't0k']) {
      expect(logged).not.toContain(secret);
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }
  });
});
