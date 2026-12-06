/**
 * Optional gcp-core backend plugin: REST `/api/gcp-core/v1` (my projects, health).
 *
 * @packageDocumentation
 */
export { gcpCorePlugin as default } from './plugin';
export { createRouter, type RouterOptions } from './router';
