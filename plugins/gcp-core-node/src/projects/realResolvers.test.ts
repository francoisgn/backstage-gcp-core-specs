import { createSimulatedCloudAssetClient, createSimulatedCloudIdentityGroupsClient, IamPolicySearchResult } from '../clients';
import { createSimulatedInventory } from '../inventory';
import { createBackstageCatalogResolver, createCloudIdentityGroupResolver, createGcpIamResolver, resolverFromLister } from './index';

const CRM = '//cloudresourcemanager.googleapis.com';
const policy = (kind: 'projects' | 'folders' | 'organizations', id: string, role: string, members: string[], extra: Partial<IamPolicySearchResult> = {}): IamPolicySearchResult => ({
  resource: `${CRM}/${kind}/${id}`,
  assetType: `cloudresourcemanager.googleapis.com/${{ projects: 'Project', folders: 'Folder', organizations: 'Organization' }[kind]}`,
  ...(kind === 'projects' ? { project: `projects/${id}` } : {}),
  bindings: [{ role, members }],
  ...extra,
});
// Simulated inventory numbers: demo-payments-dev = 100000000001 … demo-shared-prd = 100000000006.
const inventory = createSimulatedInventory();

describe('resolverFromLister', () => {
  it('normalises e-mails but keeps catalog entity refs intact (lowercased)', async () => {
    let seen: string[] = [];
    const r = resolverFromLister('x', async (_e, groups) => {
      seen = groups;
      return [];
    });
    await r.listUserProjects('a@example.com', ['Group:Default/Team-A', 'user:Bob@Example.com', 'group:G@example.com']);
    expect(seen).toEqual(['group:default/team-a', 'bob@example.com', 'g@example.com']);
  });
});

describe('gcp-iam resolver', () => {
  const make = (policies: IamPolicySearchResult[], groups: Record<string, string[]> = {}, extra = {}) => {
    const cloudAsset = createSimulatedCloudAssetClient({ policies });
    const queries: string[] = [];
    const spy = {
      ...cloudAsset,
      searchAllIamPolicies: (s: string, q: string) => {
        queries.push(q);
        return cloudAsset.searchAllIamPolicies(s, q);
      },
    };
    const r = createGcpIamResolver({
      cloudAsset: spy,
      inventory,
      groups: createSimulatedCloudIdentityGroupsClient(groups),
      searchScope: 'organizations/ORG_ID',
      ...extra,
    });
    return { r, queries };
  };

  it('maps a direct project binding to its level', async () => {
    const { r } = make([policy('projects', '100000000001', 'roles/editor', ['user:dev@example.com'])]);
    expect(await r.listUserProjects('dev@example.com', [])).toEqual([
      expect.objectContaining({ projectId: 'demo-payments-dev', accessLevel: 'configure', accessSource: 'gcp-iam' }),
    ]);
  });

  it('inherits folder bindings through ancestors, takes the highest level, follows Cloud Identity groups', async () => {
    const { r, queries } = make(
      [
        policy('folders', '1000', 'roles/viewer', ['group:all-devs@example.com']),
        policy('folders', '1002', 'roles/editor', ['group:prod-ops@example.com']),
      ],
      { 'all-devs@example.com': ['prod-ops@example.com'], 'prod-ops@example.com': ['ops@example.com'] },
    );
    const out = await r.listUserProjects('ops@example.com', []);
    expect(out).toHaveLength(6);
    expect(out.filter(p => p.accessLevel === 'configure').map(p => p.projectId).sort()).toEqual([
      'demo-payments-prd',
      'demo-search-prd',
      'demo-shared-prd',
    ]);
    expect(queries.sort()).toEqual(['policy:"all-devs@example.com"', 'policy:"ops@example.com"', 'policy:"prod-ops@example.com"']);
  });

  it('matches members exactly: another user, a deleted principal or a conditional binding grants nothing', async () => {
    const { r } = make([
      policy('projects', '100000000001', 'roles/owner', ['user:dev@example.com.evil.test', 'deleted:user:dev@example.com?uid=1']),
      policy('projects', '100000000002', 'roles/owner', ['user:dev@example.com'], {
        bindings: [{ role: 'roles/owner', members: ['user:dev@example.com'], condition: { expression: 'request.time < timestamp("2000-01-01T00:00:00Z")' } }],
      }),
    ]);
    expect(await r.listUserProjects('dev@example.com', [])).toEqual([]);
  });

  it('applies an organization binding only to projects of that organization; unknown roles grant nothing', async () => {
    const { r } = make([
      policy('organizations', 'ORG_ID', 'roles/viewer', ['user:a@example.com']),
      policy('projects', '100000000003', 'roles/storage.admin', ['user:a@example.com']),
    ]);
    // The simulated inventory has no organization: nothing is inherited.
    expect(await r.listUserProjects('a@example.com', [])).toEqual([]);
  });

  it('gives admin on every project to platform admin groups, with configurable role lists', async () => {
    const { r } = make([policy('projects', '100000000003', 'roles/custom.projectAdmin', ['user:a@example.com'])], { 'FinOps@example.com': ['boss@example.com'] }, {
      platformAdminGroups: ['FinOps@example.com'],
      configureRoles: ['roles/custom.projectAdmin'],
    });
    expect((await r.listUserProjects('a@example.com', [])).map(p => [p.projectId, p.accessLevel])).toEqual([['demo-search-dev', 'configure']]);
    const admin = await r.listUserProjects('boss@example.com', []);
    expect(admin).toHaveLength(6);
    expect(admin.every(p => p.accessLevel === 'admin')).toBe(true);
  });

  it('a group e-mail supplied by the caller (catalog) is not proof of membership', async () => {
    const binding = [policy('projects', '100000000001', 'roles/editor', ['group:team@example.com'])];
    const { r } = make(binding, {}, { platformAdminGroups: ['gcp-platform-admins@example.com'] });
    expect(await r.listUserProjects('dev@example.com', ['gcp-platform-admins@example.com', 'team@example.com'])).toEqual([]);
    const noCi = createGcpIamResolver({ cloudAsset: createSimulatedCloudAssetClient({ policies: binding }), inventory, searchScope: 'organizations/ORG_ID', platformAdminGroups: ['gcp-platform-admins@example.com'] });
    expect(await noCi.listUserProjects('dev@example.com', ['gcp-platform-admins@example.com', 'team@example.com'])).toEqual([]);
    const trusted = createGcpIamResolver({
      cloudAsset: createSimulatedCloudAssetClient({ policies: binding }),
      inventory,
      searchScope: 'organizations/ORG_ID',
      trustCallerGroups: true,
    });
    expect((await trusted.listUserProjects('dev@example.com', ['team@example.com'])).map(p => p.projectId)).toEqual(['demo-payments-dev']);
  });

  it('fails whole when one policy search fails (no partial list)', async () => {
    const r = createGcpIamResolver({
      cloudAsset: { searchAllIamPolicies: async () => Promise.reject(Object.assign(new Error('x'), { code: 'FORBIDDEN' })), searchAllResources: async () => [] },
      inventory,
      searchScope: 'organizations/ORG_ID',
    });
    await expect(r.listUserProjects('a@example.com', [])).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('cloud-identity-group resolver', () => {
  it('reads levels from naming patterns and explicit mappings, with groups from Cloud Identity', async () => {
    const r = createCloudIdentityGroupResolver({
      inventory,
      groups: createSimulatedCloudIdentityGroupsClient({
        'gcp-demo-search-dev-admins@example.com': ['dev@example.com'],
        'gcp-demo-search-prd-viewers@example.com': ['dev@example.com'],
        'gcp-unknown-proj-admins@example.com': ['dev@example.com'],
        'payments-leads@example.com': ['dev@example.com'],
      }),
      configurePattern: 'gcp-{project}-admins@example.com',
      readPattern: 'gcp-{project}-viewers@example.com',
      mappings: [{ group: 'Payments-Leads@example.com', level: 'configure', folders: ['folders/1002'] }],
    });
    const out = await r.listUserProjects('dev@example.com', []);
    expect(out.map(p => [p.projectId, p.accessLevel, p.accessSource])).toEqual([
      ['demo-payments-prd', 'configure', 'cloud-identity-group'],
      ['demo-search-dev', 'configure', 'cloud-identity-group'],
      ['demo-search-prd', 'configure', 'cloud-identity-group'],
      ['demo-shared-prd', 'configure', 'cloud-identity-group'],
    ]);
  });

  it('a pattern does not match across the domain or with extra text', async () => {
    const r = createCloudIdentityGroupResolver({
      inventory,
      configurePattern: 'gcp-{project}-admins@example.com',
      trustCallerGroups: true,
    });
    expect(await r.listUserProjects('x@example.com', ['gcp-demo-search-dev-admins@example.com.evil.test', 'xgcp-demo-search-dev-admins@example.com'])).toEqual([]);
  });

  it('a group e-mail supplied by the caller (catalog) is not proof of membership', async () => {
    const opts = { inventory, configurePattern: 'gcp-{project}-admins@example.com', mappings: [{ group: 'leads@example.com', level: 'configure' as const, projects: ['demo-payments-prd'] }] };
    const caller = ['gcp-demo-search-dev-admins@example.com', 'leads@example.com'];
    expect(await createCloudIdentityGroupResolver({ ...opts, groups: createSimulatedCloudIdentityGroupsClient({}) }).listUserProjects('dev@example.com', caller)).toEqual([]);
    expect(await createCloudIdentityGroupResolver(opts).listUserProjects('dev@example.com', caller)).toEqual([]);
    expect((await createCloudIdentityGroupResolver({ ...opts, trustCallerGroups: true }).listUserProjects('dev@example.com', caller)).map(p => p.projectId)).toEqual([
      'demo-payments-prd',
      'demo-search-dev',
    ]);
  });

  it('refuses a pattern without the {project} placeholder', () => {
    expect(() => createCloudIdentityGroupResolver({ inventory, configurePattern: 'admins@example.com' })).toThrow(/\{project\}/);
  });
});

describe('backstage-catalog resolver', () => {
  const entities = [
    { kind: 'Component', metadata: { name: 'pay', namespace: 'default', title: 'Payments', annotations: { 'gcp.cloud.google.com/project-id': 'demo-payments-dev, demo-payments-prd' } }, spec: { owner: 'team-payments' } },
    { kind: 'Resource', metadata: { name: 'ext', namespace: 'ops', annotations: { 'gcp.cloud.google.com/project-id': 'demo-project-1' } }, spec: { owner: 'user:default/Alice' } },
  ];
  const catalog = { listAnnotated: async (annotation: string) => entities.filter(e => (e.metadata.annotations as any)[annotation]) };

  it('gives the owner level to members of the owner group and to the owning user', async () => {
    const r = createBackstageCatalogResolver({ catalog, inventory });
    const team = await r.listUserProjects('dev@example.com', ['group:default/team-payments']);
    expect(team.map(p => [p.projectId, p.accessLevel, p.displayName])).toEqual([
      ['demo-payments-dev', 'configure', 'Payments (dev)'],
      ['demo-payments-prd', 'configure', 'Payments (prod)'],
    ]);
    const alice = await r.listUserProjects('alice@example.com', ['user:default/alice']);
    expect(alice).toEqual([expect.objectContaining({ projectId: 'demo-project-1', displayName: 'demo-project-1', accessSource: 'backstage-catalog' })]);
    expect(await r.listUserProjects('stranger@example.com', ['group:default/other'])).toEqual([]);
  });

  it('can give read to everyone else and another owner level', async () => {
    const r = createBackstageCatalogResolver({ catalog, inventory, ownerLevel: 'admin', othersLevel: 'read' });
    const out = await r.listUserProjects('x@example.com', ['group:default/team-payments']);
    expect(out.map(p => [p.projectId, p.accessLevel])).toEqual([
      ['demo-payments-dev', 'admin'],
      ['demo-payments-prd', 'admin'],
      ['demo-project-1', 'read'],
    ]);
  });
});
