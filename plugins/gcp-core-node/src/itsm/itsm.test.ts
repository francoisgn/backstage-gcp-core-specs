import { mockServices } from '@backstage/backend-test-utils';
import { createLogItsmHook, createSimulatedItsmHook } from './index';

const input = {
  plugin: 'gcp-api-allowlist',
  action: 'api.toggle',
  actorEmail: 'a@example.com',
  projectId: 'demo-search-dev',
  summary: 'Enable an API',
  details: { service: 'x.googleapis.com' },
};

describe('ITSM hooks', () => {
  it('log mode skips and logs no details payload', async () => {
    const logger = mockServices.logger.mock();
    expect(await createLogItsmHook(logger).recordEvent(input)).toEqual({ status: 'skipped' });
    expect(logger.info).toHaveBeenCalledWith(expect.any(String), {
      plugin: 'gcp-api-allowlist',
      action: 'api.toggle',
      actor: 'a@example.com',
      projectId: 'demo-search-dev',
    });
  });

  it('simulated mode numbers tickets deterministically', async () => {
    const hook = createSimulatedItsmHook();
    expect(await hook.recordEvent(input)).toEqual({
      status: 'recorded',
      ticketKey: 'SIM-1',
      ticketUrl: 'https://itsm.example.com/browse/SIM-1',
    });
    expect((await hook.recordEvent(input)).ticketKey).toBe('SIM-2');
    expect(hook.events).toHaveLength(2);
  });
});
