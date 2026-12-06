/** Project access contract: see `./types`. */
export type { GcpProjectAccessResolver } from './types';
export { resolverFromLister } from './base';
export {
  createSimulatedProjectAccessResolver,
  DEFAULT_SIMULATED_PROJECTS,
  type SimulatedProject,
  type SimulatedResolverOptions,
} from './simulated';
export { createCompositeProjectAccessResolver } from './composite';
export { createCachedProjectAccessResolver, type CachedResolverOptions } from './cached';
export { createScopeGuard, createScopedProjectAccessResolver, type ScopeGuard } from './scopeGuard';
