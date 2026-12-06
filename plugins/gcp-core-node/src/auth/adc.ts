import { GoogleAuth } from 'google-auth-library';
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
    const token = await googleAuth.getAccessToken();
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
