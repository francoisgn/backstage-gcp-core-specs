import type { GcpHttpClient } from '../../auth/http';
import { collect, paginateTokens } from '../../helpers/paginate';
import type { CloudAssetClient, IamPolicySearchResult, ResourceSearchResult } from '../cloudAsset';
import { resourceScope } from './util';

const BASE = 'https://cloudasset.googleapis.com/v1';
const TARGET = 'cloudasset';

interface RawPolicyResult extends Omit<IamPolicySearchResult, 'bindings'> {
  policy?: { bindings?: IamPolicySearchResult['bindings'] };
}

/**
 * Cloud Asset Inventory search API v1 over the shared HTTP client, read-only:
 * `searchAllIamPolicies` (https://docs.cloud.google.com/asset-inventory/docs/reference/rest/v1/TopLevel/searchAllIamPolicies)
 * and `searchAllResources` (https://docs.cloud.google.com/asset-inventory/docs/reference/rest/v1/TopLevel/searchAllResources),
 * every page followed. The identity needs `cloudasset.assets.searchAllIamPolicies` / `searchAllResources` on the scope.
 */
export function createGoogleCloudAssetClient(options: { http: GcpHttpClient; pageSize?: number }): CloudAssetClient {
  const { http } = options;
  const pageSize = options.pageSize ?? 500;
  return {
    async searchAllIamPolicies(scope, query) {
      const url = `${BASE}/${resourceScope(scope)}:searchAllIamPolicies`;
      const raw = await collect(
        paginateTokens<RawPolicyResult>(async pageToken => {
          const r = await http.request<{ results?: RawPolicyResult[]; nextPageToken?: string }>({
            url,
            query: { query, pageSize, pageToken },
            target: TARGET,
            operation: 'searchAllIamPolicies',
          });
          return { items: r.results, nextPageToken: r.nextPageToken };
        }),
      );
      return raw.map(({ policy, ...rest }) => ({ ...rest, bindings: policy?.bindings ?? [] }));
    },
    async searchAllResources(scope, { assetTypes, query }) {
      const url = `${BASE}/${resourceScope(scope)}:searchAllResources`;
      return collect(
        paginateTokens<ResourceSearchResult>(async pageToken => {
          const r = await http.request<{ results?: ResourceSearchResult[]; nextPageToken?: string }>({
            url,
            query: { query, assetTypes: assetTypes?.length ? assetTypes : undefined, pageSize, pageToken },
            target: TARGET,
            operation: 'searchAllResources',
          });
          return { items: r.results, nextPageToken: r.nextPageToken };
        }),
      );
    },
  };
}
