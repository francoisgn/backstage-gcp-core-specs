/**
 * Cloud Asset Inventory search API v1 (https://docs.cloud.google.com/asset-inventory/docs/reference/rest/v1/TopLevel).
 * `scope` is `projects/{id}`, `folders/{n}` or `organizations/{n}`.
 */
export interface IamPolicySearchResult {
  /** Full resource name, e.g. `//cloudresourcemanager.googleapis.com/projects/<project-id>`. */
  resource: string;
  /** e.g. `cloudresourcemanager.googleapis.com/Project`, `.../Folder`, `.../Organization`. */
  assetType?: string;
  /** `projects/{number}` of the resource. */
  project?: string;
  /** Ancestor folders of the resource, `folders/{number}`. */
  folders?: string[];
  /** `organizations/{number}` of the resource. */
  organization?: string;
  /** A binding with a `condition` applies only when the condition holds (IAM Conditions). */
  bindings: Array<{ role: string; members: string[]; condition?: { expression?: string; title?: string } }>;
}

/** One resource found by Cloud Asset Inventory, reduced to the fields the suite uses. */
export interface ResourceSearchResult {
  name: string;
  assetType: string;
  project?: string;
  displayName?: string;
  labels?: Record<string, string>;
  folders?: string[];
  parentFullResourceName?: string;
  state?: string;
}

/** Read-only Cloud Asset Inventory searches across a scope (organization, folder or project). */
export interface CloudAssetClient {
  /** `searchAllIamPolicies` (query syntax: https://docs.cloud.google.com/asset-inventory/docs/searching-iam-policies). */
  searchAllIamPolicies(scope: string, query: string): Promise<IamPolicySearchResult[]>;
  /** `searchAllResources` (query syntax: https://docs.cloud.google.com/asset-inventory/docs/searching-resources). */
  searchAllResources(scope: string, options: { assetTypes?: string[]; query?: string }): Promise<ResourceSearchResult[]>;
}

/**
 * In-memory twin. The query is NOT interpreted except `policy:<text>` (IAM: bindings with a member containing the text, like the
 * real free-text match) and `name:<text>` (resources), the
 * two forms gcp-core uses; other queries return everything in the fixture.
 */
export function createSimulatedCloudAssetClient(fixture: {
  policies?: IamPolicySearchResult[];
  resources?: ResourceSearchResult[];
} = {}): CloudAssetClient {
  const policies = fixture.policies ?? [];
  const resources = fixture.resources ?? [];
  return {
    async searchAllIamPolicies(_scope, query) {
      const m = /^policy:"?([^"\s]+)"?$/.exec(query.trim());
      if (!m) return policies;
      return policies.filter(p => p.bindings.some(b => b.members.some(member => member.includes(m[1]))));
    },
    async searchAllResources(_scope, options) {
      const m = /^name:"?([^"\s]+)"?$/.exec((options.query ?? '').trim());
      return resources.filter(
        r =>
          (!options.assetTypes?.length || options.assetTypes.includes(r.assetType)) &&
          (!m || r.name.includes(m[1])),
      );
    },
  };
}
