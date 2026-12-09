/** Plugin id of the foundation (SUITE §1). */
export const GCP_CORE_PLUGIN_ID = 'gcp-core';

/** REST base of the optional backend: `/api/gcp-core/v1` (SUITE §5). */
export const GCP_CORE_API_VERSION = 'v1';

/**
 * Catalog annotation naming the GCP project of an entity (spec §3.1, `backstage-catalog` resolver). Annotation
 * format: https://backstage.io/docs/features/software-catalog/well-known-annotations
 */
export const GCP_PROJECT_ID_ANNOTATION = 'gcp.cloud.google.com/project-id';

/** Retention of the outbound call telemetry (SUITE §5 "Telemetry"). */
export const TELEMETRY_RETENTION_DAYS = 10;

/** Visual identity of the suite (SUITE §8). */
export const SUITE_THEME = {
  background: '#121417',
  text: '#E6E6E6',
  suiteAccent: '#9BF0E1',
  accents: {
    'gcp-core': '#9AA0A6',
    'gca-license-manager': '#A142F4',
    'looker-core-admin': '#4285F4',
    'gcp-spend-protection': '#F29900',
    'gcp-api-allowlist': '#1E8E3E',
    'apigee-explorer': '#9BF0E1',
  },
  rag: { red: '#D93025', amber: '#F29900', green: '#1E8E3E', grey: '#9AA0A6' },
} as const;
