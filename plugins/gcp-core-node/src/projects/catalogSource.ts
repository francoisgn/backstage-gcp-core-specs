import type { AuthService } from '@backstage/backend-plugin-api';
import { CATALOG_FILTER_EXISTS } from '@backstage/catalog-client';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import { GcpCoreError } from '@belayline/backstage-plugin-gcp-core-common';
import type { AnnotatedEntity, CatalogProjectSource } from './catalog';

/** Reads annotated entities through `catalogServiceRef` with the plugin's own service credentials. */
export function createCatalogServiceProjectSource(deps: {
  catalog: Pick<CatalogService, 'getEntities'>;
  auth: Pick<AuthService, 'getOwnServiceCredentials'>;
}): CatalogProjectSource {
  return {
    async listAnnotated(annotation) {
      const { items } = await deps.catalog.getEntities(
        {
          filter: { [`metadata.annotations.${annotation}`]: CATALOG_FILTER_EXISTS },
          fields: ['kind', 'metadata.name', 'metadata.namespace', 'metadata.title', 'metadata.annotations', 'spec.owner'],
        },
        { credentials: await deps.auth.getOwnServiceCredentials() },
      );
      return items as unknown as AnnotatedEntity[];
    },
  };
}

/**
 * The catalog is a plugin-scoped service, while gcp-core lives in the root context: the first plugin that receives
 * gcp-core attaches its catalog client here (`gcpCoreServiceRef` factory). Until then a read is UPSTREAM_UNAVAILABLE.
 */
export function createDeferredCatalogSource(): CatalogProjectSource & { attach(source: CatalogProjectSource): void } {
  let source: CatalogProjectSource | undefined;
  return {
    attach(s) {
      source ??= s;
    },
    listAnnotated(annotation) {
      if (!source) {
        return Promise.reject(new GcpCoreError('UPSTREAM_UNAVAILABLE', 'The Backstage catalog is not available to gcp-core yet'));
      }
      return source.listAnnotated(annotation);
    },
  };
}
