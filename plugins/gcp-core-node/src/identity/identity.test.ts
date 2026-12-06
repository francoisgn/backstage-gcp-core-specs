import { mockCredentials, mockServices } from '@backstage/backend-test-utils';
import { createUserIdentityResolver } from './index';

function setup(entities: Record<string, any>) {
  const getEntitiesByRefs = jest.fn(async ({ entityRefs }: { entityRefs: string[] }) => ({
    items: entityRefs.map(r => entities[r]),
  }));
  const userInfo = {
    getUserInfo: jest.fn(async () => ({
      userEntityRef: 'user:default/Jane',
      ownershipEntityRefs: ['user:default/jane', 'group:default/team-a', 'group:default/team-b'],
    })),
  };
  const resolver = createUserIdentityResolver({
    userInfo,
    catalog: { getEntitiesByRefs } as any,
    auth: mockServices.auth(),
  });
  return { resolver, getEntitiesByRefs, userInfo };
}

describe('createUserIdentityResolver', () => {
  it('returns the lowercased user e-mail, group e-mails and ownership refs, cached', async () => {
    const { resolver, userInfo } = setup({
      'user:default/jane': { spec: { profile: { email: 'Jane@Example.com' } } },
      'group:default/team-a': { spec: { profile: { email: 'Team-A@example.com' } } },
      'group:default/team-b': { spec: {} },
    });
    const creds = mockCredentials.user('user:default/jane');
    const id = await resolver.resolve(creds);
    expect(id).toEqual({
      email: 'jane@example.com',
      userEntityRef: 'user:default/jane',
      ownershipEntityRefs: ['user:default/jane', 'group:default/team-a', 'group:default/team-b'],
      groupEmails: ['team-a@example.com'],
      userGroups: ['team-a@example.com', 'user:default/jane', 'group:default/team-a', 'group:default/team-b'],
    });
    await resolver.resolve(creds);
    expect(userInfo.getUserInfo).toHaveBeenCalledTimes(1);
  });

  it('rejects a user without e-mail and a non-user principal', async () => {
    const { resolver } = setup({ 'user:default/jane': { spec: {} } });
    await expect(resolver.resolve(mockCredentials.user('user:default/jane'))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(resolver.resolve(mockCredentials.service() as any)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
