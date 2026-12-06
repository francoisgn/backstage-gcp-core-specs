import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createGcpHttpClient } from './http';
import { createHeaderAuth } from './headerAuth';
import { createClientCredentialsTokenSource } from '../directory/real';

type Seen = { method?: string; headers: http.IncomingHttpHeaders; body: string };

function server(handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void) {
  const seen: Seen[] = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, headers: req.headers, body });
      handler(req, res, body);
    });
  });
  return new Promise<{ url: string; seen: Seen[]; close: () => Promise<void> }>(resolve =>
    s.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${(s.address() as AddressInfo).port}`,
        seen,
        close: () => new Promise(r => s.close(() => r())),
      }),
    ),
  );
}

describe('credentials never follow a redirect', () => {
  let other: Awaited<ReturnType<typeof server>>;
  let first: Awaited<ReturnType<typeof server>>;
  beforeEach(async () => {
    other = await server((_q, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"access_token":"x"}'));
    first = await server((_q, res) => res.writeHead(307, { location: `${other.url}/stolen` }).end());
  });
  afterEach(async () => {
    await first.close();
    await other.close();
  });

  it('the shared client refuses a redirect and sends nothing to the other host', async () => {
    const client = createGcpHttpClient({ auth: createHeaderAuth({ 'private-token': 'secret-a', 'x-api-key': 'secret-b' }), maxAttempts: 1 });
    await expect(client.request({ method: 'POST', url: `${first.url}/x`, body: { payload: 1 }, target: 't', operation: 'o' })).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
    });
    expect(first.seen).toHaveLength(1);
    expect(other.seen).toHaveLength(0);
  });

  it('the OAuth2 token call refuses a redirect', async () => {
    const tokens = createClientCredentialsTokenSource({ tokenUrl: `${first.url}/token`, clientId: 'a', clientSecret: 'b' });
    await expect(tokens.getToken()).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
    expect(other.seen).toHaveLength(0);
  });
});
