import type { AuthService } from '@backstage/backend-plugin-api';
import { CATALOG_FILTER_EXISTS } from '@backstage/catalog-client';
import type { CatalogService } from '@backstage/plugin-catalog-node';
import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import type { CatalogUser } from '../directory/real';
import type { AnnotatedEntity, CatalogProjectSource } from './catalog';

/** Reads annotated entities through `catalogServiceRef` with the plugin's own service credentials. */
export function createCatalogServiceProjectSource(deps: {
  catalog: Pick<CatalogService, 'getEntities'>;
  auth: Pick<AuthService, 'getOwnServiceCredentials'>;
}): CatalogProjectSource & CatalogUserSource {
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
    async findUsersByEmail(emails) {
      if (emails.length === 0) return [];
      const { items } = await deps.catalog.getEntities(
        {
          filter: { kind: 'User', 'spec.profile.email': emails },
          fields: ['metadata.name', 'metadata.namespace', 'metadata.title', 'metadata.labels', 'spec.profile'],
        },
        { credentials: await deps.auth.getOwnServiceCredentials() },
      );
      return items as unknown as CatalogUser[];
    },
  };
}

/** Finds catalog User entities by `spec.profile.email` (the `catalog` directory, Backstage notifications). */
export interface CatalogUserSource {
  findUsersByEmail(emails: string[]): Promise<CatalogUser[]>;
}

/**
 * The catalog is a plugin-scoped service, while gcp-core lives in the root context: the first plugin that receives
 * gcp-core attaches its catalog client here (`gcpCoreServiceRef` factory). Until then a read is UPSTREAM_UNAVAILABLE.
 */
export function createDeferredCatalogSource(): CatalogProjectSource &
  CatalogUserSource & { attach(source: CatalogProjectSource & CatalogUserSource): void } {
  let source: (CatalogProjectSource & CatalogUserSource) | undefined;
  const missing = () => Promise.reject(new GcpCoreError('UPSTREAM_UNAVAILABLE', 'The Backstage catalog is not available to gcp-core yet'));
  return {
    attach(s) {
      source ??= s;
    },
    listAnnotated(annotation) {
      return source ? source.listAnnotated(annotation) : missing();
    },
    findUsersByEmail(emails) {
      return source ? source.findUsersByEmail(emails) : missing();
    },
  };
}
