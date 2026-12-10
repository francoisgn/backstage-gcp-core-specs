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

  // #40 item 1: the resolver applies the suite's e-mail format, not a mere `@` check.
  it.each(['jane doe@example.com', 'jane@example', '[x](//evil.example)@example.com'])(
    'does not resolve a user whose catalog e-mail has an @ but not the suite format (%j)',
    async email => {
      const { resolver } = setup({ 'user:default/jane': { spec: { profile: { email } } } });
      await expect(resolver.resolve(mockCredentials.user('user:default/jane'))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    },
  );

  it('rejects a user without e-mail and a non-user principal', async () => {
    const { resolver } = setup({ 'user:default/jane': { spec: {} } });
    await expect(resolver.resolve(mockCredentials.user('user:default/jane'))).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(resolver.resolve(mockCredentials.service() as any)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});

// #39: an e-mail present but outside the suite's format is not "no e-mail"; the operator sees which address was
// ignored, once.
describe('createUserIdentityResolver: e-mails outside the suite format', () => {
  const withLogger = (entities: Record<string, any>, ttlSeconds?: number) => {
    const logger = { warn: jest.fn() };
    const getEntitiesByRefs = jest.fn(async ({ entityRefs }: { entityRefs: string[] }) => ({ items: entityRefs.map(r => entities[r]) }));
    const resolver = createUserIdentityResolver({
      userInfo: {
        getUserInfo: jest.fn(async () => ({ userEntityRef: 'user:default/jane', ownershipEntityRefs: ['user:default/jane', 'group:default/team-a'] })),
      },
      catalog: { getEntitiesByRefs } as any,
      auth: mockServices.auth(),
      logger,
      ttlSeconds,
    });
    return { resolver, logger };
  };

  it.each(['john-@example.com', '-john@example.com', 'john+@example.com', 'john b@example.com'])(
    'refuses %j as outside the format, not as missing, and logs it once',
    async email => {
      const { resolver, logger } = withLogger({ 'user:default/jane': { spec: { profile: { email } } } });
      const creds = mockCredentials.user('user:default/jane');
      const err = await resolver.resolve(creds).catch(e => e);
      expect(err).toMatchObject({ code: 'UNAUTHENTICATED' });
      expect(err.message).toMatch(/outside the suite's e-mail format/);
      expect(err.message).not.toMatch(/no e-mail/);
      await resolver.resolve(creds).catch(() => undefined);
      expect(logger.warn).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/outside the suite's e-mail format/), {
        source: 'identity',
        email: email.includes(' ') ? '<not an address>' : email,
      });
    },
  );

  it.each([undefined, '', '  ', 42])('a missing or blank e-mail (%j) is still "no e-mail", nothing logged', async email => {
    const { resolver, logger } = withLogger({ 'user:default/jane': { spec: { profile: { email } } } });
    const err = await resolver.resolve(mockCredentials.user('user:default/jane')).catch(e => e);
    expect(err).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(err.message).toMatch(/no e-mail in the catalog/);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('a group e-mail outside the format is dropped and logged once, the user still resolves', async () => {
    const { resolver, logger } = withLogger(
      { 'user:default/jane': { spec: { profile: { email: 'jane@example.com' } } }, 'group:default/team-a': { spec: { profile: { email: 'team-@example.com' } } } },
      0,
    );
    const creds = mockCredentials.user('user:default/jane');
    expect((await resolver.resolve(creds)).groupEmails).toEqual([]);
    expect((await resolver.resolve(creds)).groupEmails).toEqual([]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { source: 'identity', email: 'team-@example.com' });
  });

  it('an IAM-prefixed refused e-mail is logged normalised, without the prefix', async () => {
    const { resolver, logger } = withLogger({ 'user:default/jane': { spec: { profile: { email: 'user:A-@Example.com' } } } });
    await resolver.resolve(mockCredentials.user('user:default/jane')).catch(() => undefined);
    expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { source: 'identity', email: 'a-@example.com' });
  });
});
