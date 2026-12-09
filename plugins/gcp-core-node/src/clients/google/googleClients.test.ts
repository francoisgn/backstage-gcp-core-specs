import { fakeGoogle } from '../../__testUtils__/fakeGoogle';
import { createGoogleCloudIdentityGroupsClient } from './cloudIdentityGroups';
import { createGoogleServiceUsageClient } from './serviceUsage';
import { createGoogleCloudAssetClient } from './cloudAsset';
import { createGoogleBigQueryReader } from './bigQuery';


describe('Google Cloud Identity groups client', () => {
  const lookup = (url: URL) =>
    url.pathname === '/v1/groups:lookup' && url.searchParams.get('groupKey.id') === 'team@example.com'
      ? { json: { name: 'groups/g1' } }
      : undefined;

  it('looks the group up once, then pages through its memberships', async () => {
    const { http, seen } = fakeGoogle(({ url }) => {
      if (url.pathname === '/v1/groups:lookup') return lookup(url);
      if (url.pathname === '/v1/groups/g1/memberships') {
        return url.searchParams.get('pageToken') === 'p2'
          ? { json: { memberships: [{ preferredMemberKey: { id: 'Sub@Example.com' }, roles: [{ name: 'MEMBER' }], type: 'GROUP' }] } }
          : {
              json: {
                memberships: [{ preferredMemberKey: { id: 'alice@example.com' }, roles: [{ name: 'OWNER' }, { name: 'MEMBER' }], type: 'USER' }],
                nextPageToken: 'p2',
              },
            };
      }
      return undefined;
    });
    const c = createGoogleCloudIdentityGroupsClient({ http });
    expect(await c.listMembers('Team@example.com')).toEqual([
      { email: 'alice@example.com', roles: ['OWNER', 'MEMBER'], type: 'USER' },
      { email: 'sub@example.com', roles: ['MEMBER'], type: 'GROUP' },
    ]);
    await c.listMembers('team@example.com');
    expect(seen.filter(r => r.url.pathname === '/v1/groups:lookup')).toHaveLength(1);
    expect(seen.filter(r => r.url.pathname === '/v1/groups/g1/memberships').every(r => r.url.searchParams.get('view') === 'FULL')).toBe(true);
  });

  it('lists transitive groups with the documented CEL query (member and label)', async () => {
    const { http, seen } = fakeGoogle(({ url }) =>
      url.pathname === '/v1/groups/-/memberships:searchTransitiveGroups'
        ? { json: { memberships: [{ groupKey: { id: 'B@example.com' } }, { groupKey: { id: 'a@example.com' } }] } }
        : undefined,
    );
    const c = createGoogleCloudIdentityGroupsClient({ http });
    expect(await c.listUserGroups('Alice@example.com')).toEqual(['a@example.com', 'b@example.com']);
    expect(seen[0].url.searchParams.get('query')).toBe(
      "member_key_id == 'alice@example.com' && 'cloudidentity.googleapis.com/groups.discussion_forum' in labels",
    );
  });

  it('a refused group search is CONFIG_INVALID with the edition and expandGroups hint', async () => {
    const { http } = fakeGoogle(() => ({ status: 403 }));
    const err = await createGoogleCloudIdentityGroupsClient({ http }).listUserGroups('a@example.com').catch(e => e);
    expect(err.code).toBe('CONFIG_INVALID');
    expect(err.message).toMatch(/Cloud Identity Premium/);
    expect(err.message).toMatch(/expandGroups: false/);
  });

  it('refuses an e-mail that would break out of the CEL string', async () => {
    const { http, seen } = fakeGoogle(() => ({ json: {} }));
    const c = createGoogleCloudIdentityGroupsClient({ http });
    await expect(c.listUserGroups("x'||true@example.com")).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(seen).toHaveLength(0);
  });

  it('checks transitive membership', async () => {
    const { http, seen } = fakeGoogle(({ url }) => {
      if (url.pathname === '/v1/groups:lookup') return lookup(url);
      if (url.pathname === '/v1/groups/g1/memberships:checkTransitiveMembership') return { json: { hasMembership: true } };
      return undefined;
    });
    const c = createGoogleCloudIdentityGroupsClient({ http });
    expect(await c.isMember('team@example.com', 'alice@example.com')).toBe(true);
    expect(seen[1].url.searchParams.get('query')).toBe("member_key_id == 'alice@example.com'");
  });

  it('adds a MEMBER; an existing membership (409) is a no-op', async () => {
    let status = 200;
    const { http, seen } = fakeGoogle(({ url, method }) => {
      if (url.pathname === '/v1/groups:lookup') return lookup(url);
      if (method === 'POST' && url.pathname === '/v1/groups/g1/memberships') return { status, json: { done: true } };
      return undefined;
    });
    const c = createGoogleCloudIdentityGroupsClient({ http });
    await c.addMember('team@example.com', 'Bob@example.com');
    expect(seen[1].body).toEqual({ preferredMemberKey: { id: 'bob@example.com' }, roles: [{ name: 'MEMBER' }] });
    status = 409;
    await expect(c.addMember('team@example.com', 'bob@example.com')).resolves.toBeUndefined();
  });

  it('removes through lookup + delete; not a member is a no-op', async () => {
    const { http, seen } = fakeGoogle(({ url, method }) => {
      if (url.pathname === '/v1/groups:lookup') return lookup(url);
      if (url.pathname === '/v1/groups/g1/memberships:lookup') {
        return url.searchParams.get('memberKey.id') === 'bob@example.com' ? { json: { name: 'groups/g1/memberships/m1' } } : undefined;
      }
      if (method === 'DELETE' && url.pathname === '/v1/groups/g1/memberships/m1') return { json: {} };
      return undefined;
    });
    const c = createGoogleCloudIdentityGroupsClient({ http });
    await c.removeMember('team@example.com', 'bob@example.com');
    expect(seen.map(r => `${r.method} ${r.url.pathname}`)).toContain('DELETE /v1/groups/g1/memberships/m1');
    await expect(c.removeMember('team@example.com', 'carol@example.com')).resolves.toBeUndefined();
  });

  it('an unknown group is NOT_FOUND', async () => {
    const { http } = fakeGoogle(() => undefined);
    await expect(createGoogleCloudIdentityGroupsClient({ http }).listMembers('nope@example.com')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Google Service Usage client', () => {
  it('lists enabled services across pages with the state filter', async () => {
    const { http, seen } = fakeGoogle(({ url }) => {
      if (url.pathname !== '/v1/projects/p1/services') return undefined;
      if (url.searchParams.get('pageToken')) {
        return { json: { services: [{ name: 'projects/PROJECT_NUMBER/services/b.googleapis.com', config: { name: 'b.googleapis.com' }, state: 'ENABLED' }] } };
      }
      return { json: { services: [{ name: 'projects/PROJECT_NUMBER/services/a.googleapis.com', config: { name: 'a.googleapis.com' }, state: 'ENABLED' }], nextPageToken: 't' } };
    });
    const c = createGoogleServiceUsageClient({ http });
    expect(await c.listEnabledServices('p1')).toEqual(['a.googleapis.com', 'b.googleapis.com']);
    expect(seen[0].url.searchParams.get('filter')).toBe('state:ENABLED');
  });

  it('reads one service state', async () => {
    const { http } = fakeGoogle(({ url }) =>
      url.pathname === '/v1/projects/p1/services/a.googleapis.com' ? { json: { state: 'DISABLED' } } : undefined,
    );
    expect(await createGoogleServiceUsageClient({ http }).getServiceState('p1', 'a.googleapis.com')).toBe('DISABLED');
  });

  it('enables and polls the operation until done', async () => {
    let polls = 0;
    const { http, seen } = fakeGoogle(({ url, method }) => {
      if (method === 'POST' && url.pathname === '/v1/projects/p1/services/a.googleapis.com:enable') return { json: { name: 'operations/op1', done: false } };
      if (url.pathname === '/v1/operations/op1') return { json: { name: 'operations/op1', done: ++polls >= 2 } };
      return undefined;
    });
    const c = createGoogleServiceUsageClient({ http, sleep: async () => {} });
    expect(await c.enableService('p1', 'a.googleapis.com')).toEqual({ name: 'operations/op1', done: true });
    expect(seen[0].body).toEqual({});
    expect(polls).toBe(2);
  });

  it('disables with the documented flags; an operation error is UPSTREAM_ERROR', async () => {
    const { http, seen } = fakeGoogle(({ url, method }) =>
      method === 'POST' && url.pathname === '/v1/projects/p1/services/a.googleapis.com:disable'
        ? { json: { name: 'operations/op2', done: true, error: { code: 9, message: 'has dependents' } } }
        : undefined,
    );
    const c = createGoogleServiceUsageClient({ http });
    await expect(
      c.disableService('p1', 'a.googleapis.com', { disableDependentServices: false, checkIfServiceHasUsage: 'CHECK' }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_ERROR', details: { operation: 'operations/op2' } });
    expect(seen[0].body).toEqual({ disableDependentServices: false, checkIfServiceHasUsage: 'CHECK' });
  });

  it('an operation error message is redacted before it reaches the error', async () => {
    const { http } = fakeGoogle(({ method }) =>
      method === 'POST' ? { json: { name: 'operations/op9', done: true, error: { code: 7, message: 'denied for https://bot:hunter2@h.example.com/x?token=t0k' } } } : undefined,
    );
    const err = await createGoogleServiceUsageClient({ http }).enableService('p1', 'a.googleapis.com').catch(e => e);
    expect(err.code).toBe('UPSTREAM_ERROR');
    expect(err.message).not.toMatch(/hunter2|t0k/);
  });

  it('gives up polling after maxPolls with the operation still running', async () => {
    const { http } = fakeGoogle(({ url, method }) => {
      if (method === 'POST') return { json: { name: 'operations/op3', done: false } };
      if (url.pathname === '/v1/operations/op3') return { json: { name: 'operations/op3', done: false } };
      return undefined;
    });
    const c = createGoogleServiceUsageClient({ http, sleep: async () => {}, maxPolls: 3 });
    expect(await c.enableService('p1', 'a.googleapis.com')).toEqual({ name: 'operations/op3', done: false });
  });

  it('refuses a project or service name that is not a plain identifier', async () => {
    const { http, seen } = fakeGoogle(() => ({ json: {} }));
    const c = createGoogleServiceUsageClient({ http });
    await expect(c.getServiceState('p1/../x', 'a.googleapis.com')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(c.enableService('p1', 'a/b')).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(seen).toHaveLength(0);
  });
});

describe('Google Cloud Asset client', () => {
  it('pages IAM policy search and flattens the policy bindings', async () => {
    const { http, seen } = fakeGoogle(({ url }) => {
      if (url.pathname !== '/v1/organizations/ORG_ID:searchAllIamPolicies') return undefined;
      return url.searchParams.get('pageToken')
        ? { json: { results: [{ resource: '//cloudresourcemanager.googleapis.com/folders/7', assetType: 'cloudresourcemanager.googleapis.com/Folder', policy: { bindings: [{ role: 'roles/viewer', members: ['group:g@example.com'] }] } }] } }
        : {
            json: {
              results: [
                {
                  resource: '//cloudresourcemanager.googleapis.com/projects/p1',
                  assetType: 'cloudresourcemanager.googleapis.com/Project',
                  project: 'projects/PROJECT_NUMBER',
                  folders: ['folders/7'],
                  organization: 'organizations/ORG_ID',
                  policy: { bindings: [{ role: 'roles/editor', members: ['user:a@example.com'], condition: { expression: 'true' } }] },
                },
              ],
              nextPageToken: 'n',
            },
          };
    });
    const c = createGoogleCloudAssetClient({ http });
    const out = await c.searchAllIamPolicies('organizations/ORG_ID', 'policy:"a@example.com"');
    expect(out).toEqual([
      {
        resource: '//cloudresourcemanager.googleapis.com/projects/p1',
        assetType: 'cloudresourcemanager.googleapis.com/Project',
        project: 'projects/PROJECT_NUMBER',
        folders: ['folders/7'],
        organization: 'organizations/ORG_ID',
        bindings: [{ role: 'roles/editor', members: ['user:a@example.com'], condition: { expression: 'true' } }],
      },
      {
        resource: '//cloudresourcemanager.googleapis.com/folders/7',
        assetType: 'cloudresourcemanager.googleapis.com/Folder',
        bindings: [{ role: 'roles/viewer', members: ['group:g@example.com'] }],
      },
    ]);
    expect(seen[0].url.searchParams.get('query')).toBe('policy:"a@example.com"');
  });

  it('searches resources with repeated assetTypes', async () => {
    const { http, seen } = fakeGoogle(({ url }) =>
      url.pathname === '/v1/folders/7:searchAllResources'
        ? { json: { results: [{ name: '//storage.googleapis.com/b', assetType: 'storage.googleapis.com/Bucket', labels: { a: 'b' } }] } }
        : undefined,
    );
    const out = await createGoogleCloudAssetClient({ http }).searchAllResources('folders/7', {
      assetTypes: ['storage.googleapis.com/Bucket', 'compute.googleapis.com/Instance'],
      query: 'name:b',
    });
    expect(out).toEqual([{ name: '//storage.googleapis.com/b', assetType: 'storage.googleapis.com/Bucket', labels: { a: 'b' } }]);
    expect(seen[0].url.searchParams.getAll('assetTypes')).toEqual(['storage.googleapis.com/Bucket', 'compute.googleapis.com/Instance']);
  });

  it('refuses a malformed scope before any call', async () => {
    const { http, seen } = fakeGoogle(() => ({ json: {} }));
    await expect(createGoogleCloudAssetClient({ http }).searchAllIamPolicies('organizations/ORG_ID/../x', 'q')).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    expect(seen).toHaveLength(0);
  });
});

describe('Google BigQuery reader', () => {
  const schema = {
    fields: [
      { name: 's', type: 'STRING' },
      { name: 'i', type: 'INTEGER' },
      { name: 'big', type: 'INT64' },
      { name: 'f', type: 'FLOAT' },
      { name: 'b', type: 'BOOLEAN' },
      { name: 't', type: 'TIMESTAMP' },
      { name: 'n', type: 'NUMERIC' },
      { name: 'r', type: 'STRING', mode: 'REPEATED' },
      { name: 'rec', type: 'RECORD', fields: [{ name: 'x', type: 'INT64' }] },
      { name: 'z', type: 'STRING' },
    ],
  };
  const row = {
    f: [
      { v: 'hello' },
      { v: '42' },
      { v: '9007199254740993' },
      { v: '1.5' },
      { v: 'true' },
      { v: '1700000000123456' },
      { v: '0.10' },
      { v: [{ v: 'a' }, { v: 'b' }] },
      { v: { f: [{ v: '7' }] } },
      { v: null },
    ],
  };

  it('sends named parameters, decodes every type and follows getQueryResults pages', async () => {
    const { http, seen } = fakeGoogle(({ url, method }) => {
      if (method === 'POST' && url.pathname === '/bigquery/v2/projects/QUOTA_PROJECT/queries') {
        return { json: { jobComplete: false, jobReference: { projectId: 'QUOTA_PROJECT', jobId: 'j1', location: 'EU' } } };
      }
      if (url.pathname === '/bigquery/v2/projects/QUOTA_PROJECT/queries/j1') {
        return url.searchParams.get('pageToken')
          ? { json: { jobComplete: true, schema, rows: [row] } }
          : { json: { jobComplete: true, schema, rows: [row], pageToken: 'p2' } };
      }
      return undefined;
    });
    const bq = createGoogleBigQueryReader({ http, defaultProjectId: 'QUOTA_PROJECT' });
    const rows = await bq.query({
      sql: 'SELECT * FROM t WHERE a = @a AND b = @b AND c = @c AND d = @d AND e = @e AND f = @f',
      params: { a: 'x', b: 3, c: 1.25, d: true, e: new Date('2026-01-02T03:04:05.000Z'), f: null },
      location: 'EU',
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      s: 'hello',
      i: 42,
      big: '9007199254740993',
      f: 1.5,
      b: true,
      t: new Date(1700000000123),
      n: '0.10',
      r: ['a', 'b'],
      rec: { x: 7 },
      z: null,
    });
    expect(seen[0].body).toEqual({
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      query: 'SELECT * FROM t WHERE a = @a AND b = @b AND c = @c AND d = @d AND e = @e AND f = @f',
      useLegacySql: false,
      parameterMode: 'NAMED',
      queryParameters: [
        { name: 'a', parameterType: { type: 'STRING' }, parameterValue: { value: 'x' } },
        { name: 'b', parameterType: { type: 'INT64' }, parameterValue: { value: '3' } },
        { name: 'c', parameterType: { type: 'FLOAT64' }, parameterValue: { value: '1.25' } },
        { name: 'd', parameterType: { type: 'BOOL' }, parameterValue: { value: 'true' } },
        { name: 'e', parameterType: { type: 'TIMESTAMP' }, parameterValue: { value: '2026-01-02T03:04:05.000Z' } },
        { name: 'f', parameterType: { type: 'STRING' }, parameterValue: {} },
      ],
      location: 'EU',
      maxResults: 10000,
      timeoutMs: 10000,
      formatOptions: { useInt64Timestamp: true },
    });
    expect(seen[1].url.searchParams.get('location')).toBe('EU');
    expect(seen[1].url.searchParams.get('formatOptions.useInt64Timestamp')).toBe('true');
  });

  it('fails instead of truncating silently when maxRows is exceeded', async () => {
    const { http } = fakeGoogle(({ method }) =>
      method === 'POST'
        ? { json: { jobComplete: true, jobReference: { projectId: 'p', jobId: 'j' }, schema, rows: [row, row], pageToken: 'more' } }
        : undefined,
    );
    await expect(
      createGoogleBigQueryReader({ http, defaultProjectId: 'p' }).query({ sql: 'SELECT 1', maxRows: 1 }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST', details: { maxRows: 1 } });
  });

  it('needs a project to run the job', async () => {
    const { http } = fakeGoogle(() => undefined);
    await expect(createGoogleBigQueryReader({ http }).query({ sql: 'SELECT 1' })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
  });

  it('stops waiting for an unfinished job after maxPolls', async () => {
    const { http } = fakeGoogle(({ method }) =>
      method === 'POST'
        ? { json: { jobComplete: false, jobReference: { projectId: 'p', jobId: 'j' } } }
        : { json: { jobComplete: false } },
    );
    await expect(
      createGoogleBigQueryReader({ http, defaultProjectId: 'p', maxPolls: 2 }).query({ sql: 'SELECT 1' }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });
});

describe('Google BigQuery reader byte cap', () => {
  it('passes maximumBytesBilled (query value over the default) and refuses a malformed one', async () => {
    const { http, seen } = fakeGoogle(({ method }) =>
      method === 'POST' ? { json: { jobComplete: true, jobReference: { projectId: 'p', jobId: 'j' }, schema: { fields: [] }, rows: [] } } : undefined,
    );
    const bq = createGoogleBigQueryReader({ http, defaultProjectId: 'p', defaultMaximumBytesBilled: '1000' });
    await bq.query({ sql: 'SELECT 1' });
    await bq.query({ sql: 'SELECT 1', maximumBytesBilled: '5000000000' });
    expect(seen.map(r => r.body.maximumBytesBilled)).toEqual(['1000', '5000000000']);
    await expect(bq.query({ sql: 'SELECT 1', maximumBytesBilled: '1e9' })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(seen).toHaveLength(2);
  });
});
