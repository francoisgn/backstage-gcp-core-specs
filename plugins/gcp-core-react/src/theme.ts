import { SUITE_THEME } from '@gcp-backstage/backstage-plugin-gcp-core-common';

/**
 * Theme tokens of the suite (SUITE §8). Components use them as CSS custom properties with these values as
 * fallbacks, so an adopter's Backstage theme can override `--gcp-suite-*` without forking.
 */
export const gcpSuiteTokens = {
  ...SUITE_THEME,
  fontFamily: 'Roboto, "Helvetica Neue", Arial, sans-serif',
  monoFontFamily: '"Roboto Mono", monospace',
  radius: '8px',
} as const;

/** Red/amber/green status plus grey for unknown. */
export type RagStatus = 'red' | 'amber' | 'green' | 'grey';

/** Reads a suite CSS variable with a fallback, so hosts can re-theme. */
export const cssVar = (name: string, fallback: string) => `var(--gcp-suite-${name}, ${fallback})`;
