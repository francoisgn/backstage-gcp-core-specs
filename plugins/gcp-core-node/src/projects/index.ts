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
export {
  createGcpIamResolver,
  DEFAULT_IAM_CONFIGURE_ROLES,
  DEFAULT_IAM_READ_ROLES,
  type GcpIamResolverOptions,
} from './gcpIam';
export { createCloudIdentityGroupResolver, type CloudIdentityGroupResolverOptions, type GroupMapping } from './cloudIdentityGroup';
export {
  createBackstageCatalogResolver,
  type AnnotatedEntity,
  type BackstageCatalogResolverOptions,
  type CatalogProjectSource,
} from './catalog';
export { createCatalogServiceProjectSource, createDeferredCatalogSource, type CatalogUserSource } from './catalogSource';
