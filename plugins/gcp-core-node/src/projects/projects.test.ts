import { ScopedGcpProject } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import {
  createCachedProjectAccessResolver,
  createCompositeProjectAccessResolver,
  createScopedProjectAccessResolver,
  createScopeGuard,
  createSimulatedProjectAccessResolver,
  GcpProjectAccessResolver,
  resolverFromLister,
} from './index';

const p = (projectId: string, accessLevel: ScopedGcpProject['accessLevel'], accessSource: string, extra = {}) =>
  ({ projectId, displayName: projectId, labels: {}, accessLevel, accessSource, ...extra }) as ScopedGcpProject;

describe('simulated resolver', () => {
  const r = createSimulatedProjectAccessResolver();

  it('gives read on everything, configure through the team group, admin to platform admins', async () => {
    const all = await r.listUserProjects('Someone@Example.com', []);
    expect(all).toHaveLength(6);
    expect(all.every(x => x.accessLevel === 'read' && x.accessSource === 'simulated')).toBe(true);

    const team = await r.listUserProjects('dev@example.com', ['team-search@example.com'], 'configure');
    expect(team.map(x => x.projectId)).toEqual(['demo-search-dev', 'demo-search-prd', 'demo-search-stg']);

    expect(await r.checkProjectAccess('boss@example.com', ['platform-admins@example.com'], 'demo-shared-prd', 'admin')).toBe(true);
    expect(await r.checkProjectAccess('dev@example.com', [], 'demo-shared-prd', 'configure')).toBe(false);
  });

  it('is deterministic', async () => {
    expect(await r.listUserProjects('a@example.com', [])).toEqual(await r.listUserProjects('a@example.com', []));
  });

  it('with everyoneReads false, a stranger sees nothing', async () => {
    const strict = createSimulatedProjectAccessResolver({ everyoneReads: false });
    expect(await strict.listUserProjects('stranger@example.com', [])).toEqual([]);
  });
});

describe('composite resolver', () => {
  it('keeps the strongest level per project, merges owners and sources of equal level', async () => {
    const a = resolverFromLister('a', async () => [p('x', 'read', 'gcp-iam', { owners: ['o1@example.com'] }), p('y', 'configure', 'gcp-iam')]);
    const b = resolverFromLister('b', async () => [p('x', 'configure', 'backstage-catalog', { owners: ['o2@example.com'] }), p('y', 'configure', 'backstage-catalog')]);
    const c = createCompositeProjectAccessResolver([a, b]);
    expect(c.id).toBe('composite(a,b)');
    const out = await c.listUserProjects('u@example.com', []);
    expect(out).toEqual([
      p('x', 'configure', 'backstage-catalog', { owners: ['o1@example.com', 'o2@example.com'] }),
      p('y', 'configure', 'gcp-iam+backstage-catalog'),
    ]);
  });

  it('fails when a member resolver fails', async () => {
    const bad = resolverFromLister('bad', async () => {
      throw new Error('down');
    });
    const c = createCompositeProjectAccessResolver([createSimulatedProjectAccessResolver(), bad]);
    await expect(c.listUserProjects('u@example.com', [])).rejects.toThrow('down');
  });

  it('refuses an empty list', () => {
    expect(() => createCompositeProjectAccessResolver([])).toThrow();
  });
});

describe('cached resolver', () => {
  function counting(): GcpProjectAccessResolver & { calls: number } {
    const r: any = resolverFromLister('count', async () => {
      r.calls++;
      return [p('x', 'configure', 's')];
    });
    r.calls = 0;
    return r;
  }

  it('serves from cache within the TTL and calls again after it', async () => {
    let t = 0;
    const inner = counting();
    const c = createCachedProjectAccessResolver(inner, { ttlSeconds: 300, now: () => t });
    await c.listUserProjects('u@example.com', ['g2', 'g1']);
    await c.checkProjectAccess('U@example.com', ['g1', 'g2'], 'x', 'configure');
    expect(inner.calls).toBe(1);
    t = 300_001;
    await c.listUserProjects('u@example.com', ['g1', 'g2']);
    expect(inner.calls).toBe(2);
  });

  it('keys the cache by e-mail and group set: another group set is another answer', async () => {
    const inner = resolverFromLister('g', async (_e, groups) => (groups.includes('g1') ? [p('x', 'configure', 's')] : []));
    const c = createCachedProjectAccessResolver(inner);
    expect(await c.listUserProjects('u@example.com', ['g1'])).toHaveLength(1);
    expect(await c.listUserProjects('u@example.com', [])).toHaveLength(0);
    expect(await c.listUserProjects('u@example.com', ['g2'])).toHaveLength(0);
  });

  it('hands out copies: a caller changing an answer does not change the next one', async () => {
    const c = createCachedProjectAccessResolver(resolverFromLister('x', async () => [p('x', 'read', 's', { labels: { a: '1' } })]));
    const first = await c.listUserProjects('u@example.com', []);
    first[0].accessLevel = 'admin';
    first[0].labels.a = 'changed';
    expect(await c.checkProjectAccess('u@example.com', [], 'x', 'admin')).toBe(false);
    expect((await c.listUserProjects('u@example.com', []))[0].labels).toEqual({ a: '1' });
  });

  it('refuses an unknown or missing required level', async () => {
    const c = createCachedProjectAccessResolver(resolverFromLister('x', async () => [p('x', 'read', 's')]));
    await expect(c.checkProjectAccess('u@example.com', [], 'x', 'ADMIN' as any)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(c.checkProjectAccess('u@example.com', [], 'x', undefined as any)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await expect(c.listUserProjects('u@example.com', [], 'owner' as any)).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
  });

  it('invalidates one user or everyone', async () => {
    const inner = counting();
    const c = createCachedProjectAccessResolver(inner);
    await c.listUserProjects('u@example.com', []);
    await c.listUserProjects('v@example.com', []);
    c.invalidate!('U@example.com');
    await c.listUserProjects('u@example.com', []);
    await c.listUserProjects('v@example.com', []);
    expect(inner.calls).toBe(3);
    c.invalidate!();
    await c.listUserProjects('v@example.com', []);
    expect(inner.calls).toBe(4);
  });

  it('does not cache failures', async () => {
    let fail = true;
    const inner = resolverFromLister('f', async () => {
      if (fail) throw new Error('boom');
      return [];
    });
    const c = createCachedProjectAccessResolver(inner);
    await expect(c.listUserProjects('u@example.com', [])).rejects.toThrow('boom');
    fail = false;
    await expect(c.listUserProjects('u@example.com', [])).resolves.toEqual([]);
  });
});

describe('scope guard', () => {
  it('with no scope, lets everything through', () => {
    const g = createScopeGuard();
    expect(g.restricted).toBe(false);
    expect(g.isInScope({ projectId: 'any' })).toBe(true);
  });

  it('accepts listed projects and projects under a listed folder or ancestor', () => {
    const g = createScopeGuard({ scopeProjects: ['p1'], scopeFolders: ['1000'] });
    expect(g.isInScope({ projectId: 'p1' })).toBe(true);
    expect(g.isInScope({ projectId: 'p2', folderId: 'folders/1000' })).toBe(true);
    expect(g.isInScope({ projectId: 'p3', folderId: 'folders/7', ancestorFolderIds: ['folders/7', 'folders/1000'] })).toBe(true);
    expect(g.isInScope({ projectId: 'p4', folderId: 'folders/7' })).toBe(false);
    expect(() => g.assertInScope({ projectId: 'p4' })).toThrow(expect.objectContaining({ code: 'PROJECT_OUT_OF_SCOPE' }));
  });

  it('filters a resolver', async () => {
    const r = createScopedProjectAccessResolver(
      createSimulatedProjectAccessResolver(),
      createScopeGuard({ scopeFolders: ['folders/1001'] }),
    );
    expect((await r.listUserProjects('u@example.com', [])).map(x => x.projectId)).toEqual([
      'demo-payments-dev',
      'demo-search-dev',
    ]);
    expect(await r.checkProjectAccess('u@example.com', [], 'demo-shared-prd', 'read')).toBe(false);
  });
});
