import { GoogleAuth } from 'google-auth-library';
import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { CLOUD_PLATFORM_SCOPE, GcpAuth } from './types';

/** ADC settings; `googleAuth` is injectable so tests never touch real credentials. */
export interface AdcAuthOptions {
  quotaProject?: string;
  scopes?: string[];
  /** Injected for tests; defaults to a `GoogleAuth` from google-auth-library (ADC lookup). */
  googleAuth?: Pick<GoogleAuth, 'getAccessToken'>;
}

/**
 * ADC-backed credentials. google-auth-library resolves ADC in the documented order (GOOGLE_APPLICATION_CREDENTIALS,
 * gcloud user credentials, metadata server): https://github.com/googleapis/google-auth-library-nodejs#application-default-credentials
 * Tokens are cached and refreshed by the library.
 */
export function createAdcAuth(options: AdcAuthOptions = {}): GcpAuth {
  const googleAuth =
    options.googleAuth ?? new GoogleAuth({ scopes: options.scopes ?? [CLOUD_PLATFORM_SCOPE] });
  const quotaProject = options.quotaProject || undefined;
  const getAccessToken = async () => {
    let token: string | null | undefined;
    try {
      token = await googleAuth.getAccessToken();
    } catch (err) {
      // The library's message when no ADC source exists: NO_ADC_FOUND, google-auth-library 11.3.4 build/src/auth/googleauth.js:44 (unchanged since 9.15.1; pinned by the contract test in adc.test.ts).
      if (/could not load the default credentials/i.test(String((err as Error)?.message))) {
        throw new GcpCoreError(
          'CONFIG_INVALID',
          'No Application Default Credentials found: attach a service account or configure workload identity ' +
            '(https://docs.cloud.google.com/docs/authentication/application-default-credentials)',
        );
      }
      throw new GcpCoreError('UPSTREAM_UNAVAILABLE', 'Could not obtain a Google access token');
    }
    if (!token) throw new Error('Application Default Credentials returned no access token');
    return token;
  };
  return {
    mode: 'adc',
    quotaProject,
    getAccessToken,
    async getRequestHeaders() {
      const headers: Record<string, string> = { authorization: `Bearer ${await getAccessToken()}` };
      if (quotaProject) headers['x-goog-user-project'] = quotaProject;
      return headers;
    },
  };
}

/** Deterministic credentials for simulators and tests: no network, a fixed fake token. */
/** Credentials of the simulated mode: a fixed fake token, never sent anywhere real. */
export function createSimulatedAuth(options: { quotaProject?: string } = {}): GcpAuth {
  const quotaProject = options.quotaProject || undefined;
  return {
    mode: 'simulated',
    quotaProject,
    async getAccessToken() {
      return 'simulated-token';
    },
    async getRequestHeaders() {
      const headers: Record<string, string> = { authorization: 'Bearer simulated-token' };
      if (quotaProject) headers['x-goog-user-project'] = quotaProject;
      return headers;
    },
  };
}
