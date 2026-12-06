import { createApiRef, DiscoveryApi, FetchApi } from '@backstage/core-plugin-api';
import {
  GCP_CORE_PLUGIN_ID,
  myProjectsResponseSchema,
  ProjectAccessLevel,
  ScopedGcpProject,
} from '@belayline/backstage-plugin-gcp-core-common';

/** Client of the optional gcp-core backend (`/api/gcp-core/v1`). */
export interface GcpCoreApi {
  getMyProjects(minLevel?: ProjectAccessLevel): Promise<ScopedGcpProject[]>;
}

export const gcpCoreApiRef = createApiRef<GcpCoreApi>({ id: 'plugin.gcp-core.api' });

export class GcpCoreClient implements GcpCoreApi {
  constructor(private readonly deps: { discoveryApi: DiscoveryApi; fetchApi: FetchApi }) {}

  async getMyProjects(minLevel: ProjectAccessLevel = 'read'): Promise<ScopedGcpProject[]> {
    const base = await this.deps.discoveryApi.getBaseUrl(GCP_CORE_PLUGIN_ID);
    const res = await this.deps.fetchApi.fetch(`${base}/v1/projects/mine?minLevel=${encodeURIComponent(minLevel)}`);
    if (!res.ok) throw new Error(`gcp-core: HTTP ${res.status}`);
    return myProjectsResponseSchema.parse(await res.json()).items;
  }
}
