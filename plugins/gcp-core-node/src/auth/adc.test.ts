import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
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

describe('createAdcAuth without credentials', () => {
  it('maps the library error "Could not load the default credentials" to CONFIG_INVALID', async () => {
    const auth = createAdcAuth({
      googleAuth: {
        getAccessToken: async () => {
          throw new Error('Could not load the default credentials. Browse to https://cloud.google.com/docs/authentication/getting-started for more information.');
        },
      } as any,
    });
    await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('maps any other token failure to UPSTREAM_UNAVAILABLE', async () => {
    const auth = createAdcAuth({
      googleAuth: { getAccessToken: async () => { throw new Error('metadata server timeout'); } } as any,
    });
    await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });
});

describe('createAdcAuth with the real google-auth-library and no ADC source', () => {
  const saved = { ...process.env };
  afterEach(() => {
    // Restore in place: replacing process.env would swap the object other code holds.
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) delete process.env[key];
    }
    Object.assign(process.env, saved);
  });

  // Contract test: the CONFIG_INVALID mapping matches the library's NO_ADC_FOUND message, so a library upgrade that
  // rewords it fails here instead of turning a configuration error into UPSTREAM_UNAVAILABLE in production.
  it('maps the real "no default credentials" failure to CONFIG_INVALID', async () => {
    const home = mkdtempSync(join(tmpdir(), 'adc-empty-'));
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    delete process.env.GOOGLE_CLOUD_QUOTA_PROJECT;
    process.env.HOME = home;
    process.env.APPDATA = home;
    process.env.CLOUDSDK_CONFIG = home;
    // The metadata-server probe must fail fast and never leave the machine.
    process.env.METADATA_SERVER_DETECTION = 'none';
    try {
      const auth = createAdcAuth();
      await expect(auth.getAccessToken()).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
