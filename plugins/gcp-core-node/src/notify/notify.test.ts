import { mockServices } from '@backstage/backend-test-utils';
import { createLogNotificationProvider, createSimulatedNotificationProvider } from './index';

const msg = { to: ['a@example.com'], subject: 'Seat reclaimed', text: 'secret body', topic: 'gca.reclaim' };

describe('notification providers', () => {
  it('log mode never logs the body or addresses', async () => {
    const logger = mockServices.logger.mock();
    expect(await createLogNotificationProvider(logger).send(msg)).toEqual({ status: 'skipped', provider: 'log' });
    expect(JSON.stringify((logger.info as jest.Mock).mock.calls)).not.toMatch(/secret body|a@example\.com/);
  });

  it('simulated mode keeps an outbox and skips empty recipient lists', async () => {
    const p = createSimulatedNotificationProvider();
    expect(await p.send(msg)).toEqual({ status: 'sent', provider: 'simulated' });
    expect(await p.send({ ...msg, to: [] })).toEqual({ status: 'skipped', provider: 'simulated' });
    expect(p.outbox).toHaveLength(1);
  });
});
