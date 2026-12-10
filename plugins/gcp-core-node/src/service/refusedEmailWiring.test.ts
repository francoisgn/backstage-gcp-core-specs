import { ConfigReader } from '@backstage/config';
import { mockServices } from '@backstage/backend-test-utils';
import type { FetchLike } from '../auth/http';
import { createSimulatedAuth } from '../auth/adc';
import { REFUSED_EMAIL_MESSAGE } from '../helpers/refusedEmails';
import { attachGcpCoreNotificationService, createGcpCoreService } from './index';

// #55 review: the service passes its logger to every part that ignores an e-mail outside the suite format.
const refused = (source: string, email: string) => [REFUSED_EMAIL_MESSAGE, { source, email }];
const catalogUsers = { findUsersByEmail: async () => [{ metadata: { name: 'x' }, spec: { profile: { email: 'x-@example.com' } } }] };

function build(gcpCore: object, overrides: object = {}, fetch?: FetchLike) {
  const logger = mockServices.logger.mock();
  const core = createGcpCoreService({
    config: new ConfigReader({ gcpCore: { shadowMode: false, ...gcpCore } }),
    logger,
    overrides: { auth: createSimulatedAuth(), ...overrides },
    ...(fetch ? { fetch } : {}),
  });
  return { core, logger };
}

describe('refused e-mails reach the service logger', () => {
  it('catalog directory', async () => {
    const { core, logger } = build({ directory: { mode: 'catalog' } }, { catalogUsers });
    await core.directory.getAccount('x-@example.com');
    expect(logger.warn.mock.calls).toContainEqual(refused('directory', 'x-@example.com'));
  });

  it('http directory (manager)', async () => {
    const fetch: FetchLike = async () => ({ status: 200, ok: true, text: async () => JSON.stringify({ mgr: 'm-@example.com' }) });
    const { core, logger } = build(
      { directory: { mode: 'http', http: { url: 'https://hr.example.com/people/{email}', token: 't', fields: { managerEmail: 'mgr' } } } },
      {},
      fetch,
    );
    await core.directory.getAccount('alice@example.com');
    expect(logger.warn.mock.calls).toContainEqual(refused('directory', 'm-@example.com'));
  });

  it('smtp notifications', async () => {
    const { core, logger } = build({ notifications: { mode: 'smtp', smtp: { from: 'b@example.com' } } }, { smtpTransport: { sendMail: async () => undefined } });
    await core.notifications.send({ to: ['a@example.com', 'x-@example.com'], subject: 's', text: 't' });
    expect(logger.warn.mock.calls).toContainEqual(refused('notifications', 'x-@example.com'));
  });

  it('backstage-notifications', async () => {
    const { core, logger } = build({ notifications: { mode: 'backstage-notifications' } }, { catalogUsers });
    attachGcpCoreNotificationService(core, { send: async () => undefined });
    await core.notifications.send({ to: ['a@example.com', 'x-@example.com'], subject: 's', text: 't' });
    expect(logger.warn.mock.calls).toContainEqual(refused('notifications', 'x-@example.com'));
  });
});
