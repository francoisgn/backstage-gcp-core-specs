import { fakeGoogle } from '../__testUtils__/fakeGoogle';
import { createResourceManagerInventory, createSimulatedInventory } from './index';

const RM = '/v3';

function rm(calls: { n: number }) {
  return fakeGoogle(({ url }) => {
    if (url.pathname === `${RM}/projects:search`) {
      calls.n++;
      expect(url.searchParams.get('query')).toBe('state:ACTIVE');
      return url.searchParams.get('pageToken')
        ? { json: { projects: [{ name: 'projects/PROJECT_NUMBER_2', parent: 'organizations/ORG_ID', projectId: 'p-two', displayName: 'Two', state: 'ACTIVE' }] } }
        : {
            json: {
              projects: [
                { name: 'projects/PROJECT_NUMBER_1', parent: 'folders/20', projectId: 'p-one', displayName: 'One', state: 'ACTIVE', labels: { env: 'prod', team: 'x' } },
              ],
              nextPageToken: 't',
            },
          };
    }
    if (url.pathname === `${RM}/folders:search`) {
      return {
        json: {
          folders: [
            { name: 'folders/20', parent: 'folders/10', displayName: 'Prod' },
            { name: 'folders/10', parent: 'organizations/ORG_ID', displayName: 'Root' },
          ],
        },
      };
    }
    return undefined;
  });
}

describe('Resource Manager inventory', () => {
  it('lists active projects with their ancestor folders and environment label', async () => {
    const calls = { n: 0 };
    const { http } = rm(calls);
    const inv = createResourceManagerInventory({ http });
    expect(await inv.listProjects()).toEqual([
      {
        projectId: 'p-one',
        projectNumber: 'PROJECT_NUMBER_1',
        displayName: 'One',
        environment: 'prod',
        folderId: 'folders/20',
        ancestorFolderIds: ['folders/20', 'folders/10'],
        organizationId: 'organizations/ORG_ID',
        labels: { env: 'prod', team: 'x' },
      },
      { projectId: 'p-two', projectNumber: 'PROJECT_NUMBER_2', displayName: 'Two', ancestorFolderIds: [], organizationId: 'organizations/ORG_ID', labels: {} },
    ]);
  });

  it('caches for the TTL, shares a load in flight and does not cache a failure', async () => {
    let now = 0;
    const calls = { n: 0 };
    const { http } = rm(calls);
    const inv = createResourceManagerInventory({ http, ttlSeconds: 60, now: () => now });
    await Promise.all([inv.listProjects(), inv.listProjects()]);
    expect(calls.n).toBe(2); // two pages, one load
    now = 59_000;
    await inv.listProjects();
    expect(calls.n).toBe(2);
    now = 61_000;
    await inv.listProjects();
    expect(calls.n).toBe(4);

    let fail = true;
    const flaky = fakeGoogle(({ url }) => {
      if (fail) return { status: 403, json: {} };
      return url.pathname.endsWith('projects:search') ? { json: { projects: [] } } : { json: {} };
    });
    const inv2 = createResourceManagerInventory({ http: flaky.http });
    await expect(inv2.listProjects()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    fail = false;
    await expect(inv2.listProjects()).resolves.toEqual([]);
  });

  it('hands out copies of the cached list', async () => {
    const { http } = rm({ n: 0 });
    const inv = createResourceManagerInventory({ http, ttlSeconds: 60 });
    const first = await inv.listProjects();
    first[0].labels!.env = 'changed';
    first.pop();
    const again = await inv.listProjects();
    expect(again).toHaveLength(2);
    expect(again[0].labels!.env).toBe('prod');
  });

  it('stops at a folder it cannot see and survives a parent cycle', async () => {
    const { http } = fakeGoogle(({ url }) => {
      if (url.pathname.endsWith('projects:search')) return { json: { projects: [{ name: 'projects/PROJECT_NUMBER_1', parent: 'folders/1', projectId: 'p-one' }] } };
      return { json: { folders: [{ name: 'folders/1', parent: 'folders/2' }, { name: 'folders/2', parent: 'folders/1' }] } };
    });
    const [p] = await createResourceManagerInventory({ http }).listProjects();
    expect(p.ancestorFolderIds).toEqual(['folders/1', 'folders/2']);
    expect(p.displayName).toBe('p-one');
  });
});

describe('simulated inventory', () => {
  it('serves the simulated fixture without grants', async () => {
    const projects = await createSimulatedInventory().listProjects();
    expect(projects).toHaveLength(6);
    expect(projects[0]).not.toHaveProperty('grants');
    expect(projects[0].ancestorFolderIds).toEqual(['folders/1001', 'folders/1000']);
  });
});
