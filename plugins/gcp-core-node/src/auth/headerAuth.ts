import type { GcpAuth } from './types';

/**
 * Credentials of a third-party API (Jira, GitLab, GitHub, an HR directory) for the shared HTTP client: fixed headers,
 * or headers computed per request (an OAuth2 token). The values never reach a log.
 */
export function createHeaderAuth(
  headers: Record<string, string> | (() => Promise<Record<string, string>>),
  mode = 'header',
): GcpAuth {
  const get = typeof headers === 'function' ? headers : async () => headers;
  return {
    mode,
    async getAccessToken() {
      return '';
    },
    async getRequestHeaders() {
      return { ...(await get()) };
    },
  };
}
