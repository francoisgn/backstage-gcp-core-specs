import { createAdcAuth, createSimulatedAuth } from './adc';

describe('createAdcAuth', () => {
  it('adds the bearer token and the quota project header', async () => {
    const auth = createAdcAuth({
      quotaProject: 'QUOTA_PROJECT',
      googleAuth: { getAccessToken: async () => 'tok' } as any,
    });
    expect(await auth.getRequestHeaders()).toEqual({
      authorization: 'Bearer tok',
      'x-goog-user-project': 'QUOTA_PROJECT',
    });
  });

  it('omits the quota header when no quota project is set', async () => {
    const auth = createAdcAuth({ googleAuth: { getAccessToken: async () => 'tok' } as any });
    expect(await auth.getRequestHeaders()).toEqual({ authorization: 'Bearer tok' });
  });

  it('fails clearly when ADC yields no token', async () => {
    const auth = createAdcAuth({ googleAuth: { getAccessToken: async () => null } as any });
    await expect(auth.getAccessToken()).rejects.toThrow(/no access token/);
  });

  it('simulated auth never touches the network', async () => {
    const auth = createSimulatedAuth({ quotaProject: 'q' });
    expect(auth.mode).toBe('simulated');
    expect(await auth.getRequestHeaders()).toEqual({
      authorization: 'Bearer simulated-token',
      'x-goog-user-project': 'q',
    });
  });
});
