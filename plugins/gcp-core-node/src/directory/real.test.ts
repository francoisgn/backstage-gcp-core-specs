import type { FetchLike } from '../auth/http';
import { createCatalogDirectoryProvider, createClientCredentialsTokenSource, createHttpDirectoryProvider, jsonPath } from './real';

function hr(route: (url: URL, init: any) => { status: number; json?: unknown }) {
  const seen: Array<{ url: URL; init: any }> = [];
  const fetch: FetchLike = async (u, init) => {
    const url = new URL(u);
    seen.push({ url, init });
    const r = route(url, init);
    const text = r.json === undefined ? '' : JSON.stringify(r.json);
    return { status: r.status, ok: r.status < 300, text: async () => text };
  };
  return { fetch, seen };
}

const people: Record<string, unknown> = {
  'alice@example.com': { name: 'Alice', status: 'ACTIVE', job: { code: 'DEV' }, managerId: 'm1' },
  'dave@example.com': { name: 'Dave', status: 'LEFT', job: { code: 'DEV' } },
};

describe('jsonPath', () => {
  it('walks objects and arrays', () => {
    expect(jsonPath({ a: { b: [{ c: 1 }] } }, 'a.b.0.c')).toBe(1);
    expect(jsonPath({ a: null }, 'a.b')).toBeUndefined();
  });
});

describe('http directory', () => {
  const fields = { active: 'status', activeValues: ['ACTIVE'], displayName: 'name', attributes: { roleCode: 'job.code' } };

  it('maps a record, follows the manager lookup and treats 404 as unknown', async () => {
    const { fetch, seen } = hr(url => {
      if (url.pathname.startsWith('/people/')) {
        const p = people[decodeURIComponent(url.pathname.slice(8))];
        return p ? { status: 200, json: p } : { status: 404 };
      }
      if (url.pathname === '/managers/m1') return { status: 200, json: { mail: 'Carol@Example.com' } };
      return { status: 404 };
    });
    const d = createHttpDirectoryProvider({
      url: 'https://hr.example.com/people/{email}',
      authType: 'header',
      headerName: 'X-Api-Key',
      token: 'k',
      fields,
      managerLookup: { idField: 'managerId', url: 'https://hr.example.com/managers/{id}', emailField: 'mail' },
      fetch,
    });
    expect(await d.getAccount('Alice@example.com')).toEqual({
      email: 'alice@example.com',
      displayName: 'Alice',
      active: true,
      managerEmail: 'carol@example.com',
      attributes: { roleCode: 'DEV' },
    });
    expect(seen[0].init.headers['x-api-key']).toBe('k');
    const many = await d.getAccounts(['dave@example.com', 'nobody@example.com']);
    expect([...many.keys()]).toEqual(['dave@example.com']);
    expect(many.get('dave@example.com')!.active).toBe(false);
  });

  it('raises on a server error instead of reporting the person unknown or inactive', async () => {
    const { fetch } = hr(() => ({ status: 500 }));
    const d = createHttpDirectoryProvider({ url: 'https://hr.example.com/people/{email}', authType: 'bearer', token: 't', fetch, sleep: async () => {} });
    await expect(d.getAccount('alice@example.com')).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
  });

  it('OAuth2 client credentials: basic client auth, token cached, refreshed once on 401', async () => {
    let tokenCalls = 0;
    let rejectNext = false;
    const { fetch, seen } = hr((url, init) => {
      if (url.pathname === '/oauth/token') {
        tokenCalls++;
        return { status: 200, json: { access_token: `tok${tokenCalls}`, expires_in: 3600, token_type: 'Bearer' } };
      }
      if (rejectNext && init.headers.authorization === 'Bearer tok1') {
        return { status: 401 };
      }
      return { status: 200, json: people['alice@example.com'] };
    });
    const d = createHttpDirectoryProvider({
      url: 'https://hr.example.com/people/{email}',
      authType: 'oauth2-client-credentials',
      clientCredentials: { tokenUrl: 'https://idp.example.com/oauth/token', clientId: 'id:1', clientSecret: 's&2', scope: 'people.read' },
      fields,
      fetch,
    });
    await d.getAccount('alice@example.com');
    await d.getAccount('alice@example.com');
    expect(tokenCalls).toBe(1);
    const tokenReq = seen[0].init;
    expect(tokenReq.headers.authorization).toBe(`Basic ${Buffer.from('id%3A1:s%262').toString('base64')}`);
    expect(tokenReq.body).toBe('grant_type=client_credentials&scope=people.read');
    rejectNext = true;
    expect((await d.getAccount('alice@example.com'))!.active).toBe(true);
    expect(tokenCalls).toBe(2);
  });

  it('a token is reused until 60 s before it expires; a failed token request is not cached', async () => {
    let now = 0;
    let n = 0;
    let fail = true;
    const { fetch } = hr(() => {
      if (fail) return { status: 503 };
      n++;
      return { status: 200, json: { access_token: `t${n}`, expires_in: 120 } };
    });
    const src = createClientCredentialsTokenSource({ tokenUrl: 'https://idp.example.com/t', clientId: 'a', clientSecret: 'b', fetch, now: () => now });
    await expect(src.getToken()).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
    fail = false;
    expect(await src.getToken()).toBe('t1');
    now = 59_000;
    expect(await src.getToken()).toBe('t1');
    now = 61_000;
    expect(await src.getToken()).toBe('t2');
  });

  it('refuses a URL without {email}', () => {
    expect(() => createHttpDirectoryProvider({ url: 'https://hr.example.com/people', authType: 'bearer', token: 't' })).toThrow(/\{email\}/);
  });
});

describe('catalog directory', () => {
  it('maps User entities found by e-mail', async () => {
    const asked: string[][] = [];
    const d = createCatalogDirectoryProvider({
      async findUsersByEmail(emails) {
        asked.push(emails);
        return [
          { metadata: { name: 'alice', labels: { team: 'payments' } }, spec: { profile: { email: 'Alice@example.com', displayName: 'Alice E.' } } },
          { metadata: { name: 'ghost' }, spec: { profile: {} } },
        ];
      },
    });
    expect(await d.getAccount('ALICE@example.com')).toEqual({ email: 'alice@example.com', displayName: 'Alice E.', active: true, attributes: { team: 'payments' } });
    expect(asked[0]).toEqual(['alice@example.com']);
    expect((await d.getAccounts(['bob@example.com'])).size).toBe(0);
  });
});
