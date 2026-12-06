/**
 * Backend library of gcp-core (SUITE §4): the `GcpCoreService` and its parts, Google clients with simulated twins,
 * and the shared helpers (shadow writes, advisory locks, audit, CSV, pagination, telemetry).
 *
 * @packageDocumentation
 */
export * from './auth/types';
export { createAdcAuth, createSimulatedAuth, type AdcAuthOptions } from './auth/adc';
export {
  createGcpHttpClient,
  isGoogleApiHost,
  type FetchLike,
  type GcpHttpClient,
  type GcpHttpClientOptions,
  type GcpRequest,
} from './auth/http';
export * from './projects';
export * from './itsm';
export * from './gitops';
export * from './directory';
export * from './notify';
export * from './clients';
export * from './helpers';
export * from './identity';
export * from './service';
export * from './inventory';
