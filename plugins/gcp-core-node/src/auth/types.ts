/**
 * Google credentials of the suite: Application Default Credentials only (Workload Identity Federation, attached
 * service account, or `gcloud auth application-default login` on a workstation), never a JSON key (spec §3.4).
 * ADC: https://docs.cloud.google.com/docs/authentication/application-default-credentials
 */
export interface GcpAuth {
  /** `adc` or `simulated`. */
  readonly mode: string;
  /** Project billed for quota, sent as `x-goog-user-project` (https://docs.cloud.google.com/docs/quotas/set-quota-project). */
  readonly quotaProject?: string;
  getAccessToken(): Promise<string>;
  /** `Authorization: Bearer …` plus `x-goog-user-project` when a quota project is set. */
  getRequestHeaders(): Promise<Record<string, string>>;
}

/** OAuth scope for Google Cloud APIs (https://developers.google.com/identity/protocols/oauth2/scopes). */
export const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
