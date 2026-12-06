import { ConfigReader } from '@backstage/config';
import { createBackendPlugin, createServiceFactory } from '@backstage/backend-plugin-api';
import { mockServices, startTestBackend } from '@backstage/backend-test-utils';
import { catalogServiceMock } from '@backstage/plugin-catalog-node/testUtils';
import { notificationService } from '@backstage/plugin-notifications-node';
import * as nodemailer from 'nodemailer';
import { createGcpCoreService, gcpCoreServiceRef, GcpCoreService } from './index';

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));
const createTransport = nodemailer.createTransport as unknown as jest.Mock;

const build = (gcpCore: object, overrides?: object) =>
  createGcpCoreService({ config: new ConfigReader({ gcpCore }), logger: mockServices.logger.mock(), overrides });
const smtp = { host: 'smtp.example.com', port: 587, from: 'noreply@example.com', username: 'mailer', password: 'pw' };
const msg = { to: ['a@example.com'], subject: 's', text: 't' };

describe('smtp from configuration (#29)', () => {
  beforeEach(() => createTransport.mockReset());

  it('builds a nodemailer transport from gcpCore.notifications.smtp, STARTTLS required by default', async () => {
    const sendMail = jest.fn(async () => ({}));
    createTransport.mockReturnValue({ sendMail });
    const core = build({ shadowMode: false, notifications: { mode: 'smtp', smtp } });
    expect(createTransport).toHaveBeenCalledWith({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'mailer', pass: 'pw' },
    });
    expect((await core.notifications.send(msg)).status).toBe('sent');
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it('implicit TLS and no authentication when configured so', () => {
    createTransport.mockReturnValue({ sendMail: jest.fn() });
    build({ notifications: { mode: 'smtp', smtp: { host: 'smtp.example.com', port: 465, secure: true, from: 'noreply@example.com' } } });
    expect(createTransport).toHaveBeenCalledWith({ host: 'smtp.example.com', port: 465, secure: true });
  });

  it('a plain relay must say so explicitly', () => {
    createTransport.mockReturnValue({ sendMail: jest.fn() });
    build({ notifications: { mode: 'smtp', smtp: { host: 'relay.example.com', port: 25, requireTls: false, from: 'noreply@example.com' } } });
    expect(createTransport).toHaveBeenCalledWith({ host: 'relay.example.com', port: 25, secure: false, requireTLS: false });
  });

  it('refuses a password without a username, and a missing host', () => {
    expect(() => build({ notifications: { mode: 'smtp', smtp: { from: 'noreply@example.com' } } })).toThrow(/gcpCore.notifications.smtp.host/);
    expect(() => build({ notifications: { mode: 'smtp', smtp: { host: 'smtp.example.com', from: 'noreply@example.com', password: 'pw' } } })).toThrow(/username/);
    expect(createTransport).not.toHaveBeenCalled();
  });

  it('an injected transport still wins', async () => {
    const sendMail = jest.fn(async () => ({}));
    const core = build({ shadowMode: false, notifications: { mode: 'smtp', smtp } }, { smtpTransport: { sendMail } });
    expect(createTransport).not.toHaveBeenCalled();
    await core.notifications.send(msg);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});

describe('backstage-notifications from configuration (#29)', () => {
  it("the default factory hands Backstage's notification service to gcp-core, no adopter module needed", async () => {
    const sent: any[] = [];
    const seen: GcpCoreService[] = [];
    await startTestBackend({
      features: [
        mockServices.rootConfig.factory({ data: { gcpCore: { shadowMode: false, notifications: { mode: 'backstage-notifications' } } } }),
        catalogServiceMock.factory({
          entities: [{ apiVersion: 'backstage.io/v1alpha1', kind: 'User', metadata: { name: 'alice' }, spec: { profile: { email: 'a@example.com' } } }],
        }),
        createServiceFactory({ service: notificationService, deps: {}, factory: () => ({ send: async (o: unknown) => void sent.push(o) }) }),
        createBackendPlugin({
          pluginId: 'one',
          register(env) {
            env.registerInit({ deps: { gcpCore: gcpCoreServiceRef }, async init({ gcpCore }) { seen.push(gcpCore); } });
          },
        }),
      ],
    });
    expect(await seen[0].notifications.send(msg)).toEqual({ status: 'sent', provider: 'backstage-notifications' });
    expect(sent[0].recipients).toEqual({ type: 'entity', entityRef: ['user:default/alice'] });
  });
});
