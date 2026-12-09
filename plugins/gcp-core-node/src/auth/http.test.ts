import { GcpCoreError } from '@gcp-backstage/backstage-plugin-gcp-core-common';
import { createSimulatedAuth } from './adc';
import { createGcpHttpClient, FetchLike, isGoogleApiHost } from './http';
import { createInMemoryTelemetryRecorder } from '../helpers/telemetry';

const response = (status: number, body = '') => ({
  status,
  ok: status >= 200 && status < 300,
  text: async () => body,
});

describe('createGcpHttpClient', () => {
  it('sends auth and quota headers, the query and a JSON body, and parses JSON', async () => {
    const calls: any[] = [];
    const fetch: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return response(200, '{"a":1}');
    };
    const client = createGcpHttpClient({ auth: createSimulatedAuth({ quotaProject: 'q' }), fetch });
    const out = await client.request<{ a: number }>({
      method: 'POST',
      url: 'https://serviceusage.googleapis.com/v1/projects/p/services/x:enable',
      query: { pageSize: 10, skip: undefined },
      body: { b: 2 },
      target: 'serviceusage',
      operation: 'enable',
    });
    expect(out).toEqual({ a: 1 });
    expect(calls[0].url).toBe('https://serviceusage.googleapis.com/v1/projects/p/services/x:enable?pageSize=10');
    expect(calls[0].init.headers).toEqual({
      authorization: 'Bearer simulated-token',
      'x-goog-user-project': 'q',
      'content-type': 'application/json',
    });
    expect(calls[0].init.body).toBe('{"b":2}');
  });

  it('retries 429/5xx with backoff, then maps the final status to a suite error', async () => {
    const sleeps: number[] = [];
    let n = 0;
    const fetch: FetchLike = async () => {
      n++;
      return response(503);
    };
    const client = createGcpHttpClient({
      auth: createSimulatedAuth(),
      fetch,
      sleep: async ms => {
        sleeps.push(ms);
      },
    });
    await expect(client.request({ url: 'https://x.example.com/', target: 't', operation: 'o' })).rejects.toMatchObject({
      code: 'UPSTREAM_UNAVAILABLE',
    });
    expect(n).toBe(3);
    expect(sleeps).toEqual([250, 500]);
  });

  it.each([
    [404, 'NOT_FOUND'],
    [403, 'FORBIDDEN'],
    [409, 'CONFLICT'],
    [400, 'UPSTREAM_ERROR'],
  ])('maps HTTP %s to %s without retry', async (status, code) => {
    let n = 0;
    const client = createGcpHttpClient({
      auth: createSimulatedAuth(),
      fetch: async () => {
        n++;
        return response(status);
      },
    });
    const err: any = await client.request({ url: 'https://x.example.com/', target: 't', operation: 'o' }).catch((e: any) => e);
    expect(err).toBeInstanceOf(GcpCoreError);
    expect(err.code).toBe(code);
    expect(n).toBe(1);
  });

  it('records telemetry for each call', async () => {
    const telemetry = createInMemoryTelemetryRecorder();
    const client = createGcpHttpClient({
      auth: createSimulatedAuth(),
      fetch: async () => response(200, ''),
      telemetry,
    });
    await client.request({ url: 'https://x.example.com/', target: 'cloudasset', operation: 'search', origin: 'UX' });
    expect(telemetry.events).toHaveLength(1);
    expect(telemetry.events[0]).toMatchObject({ target: 'cloudasset', operation: 'search', origin: 'UX', outcome: 'ok' });
  });
});

describe('createGcpHttpClient network failures and query arrays', () => {
  it('repeats a query parameter given as an array (e.g. Cloud Asset assetTypes)', async () => {
    const urls: string[] = [];
    const client = createGcpHttpClient({
      auth: createSimulatedAuth(),
      fetch: async url => {
        urls.push(url);
        return response(200, '{}');
      },
    });
    await client.request({ url: 'https://x.example.com/s', query: { assetTypes: ['a/A', 'b/B'] }, target: 't', operation: 'o' });
    expect(urls[0]).toBe('https://x.example.com/s?assetTypes=a%2FA&assetTypes=b%2FB');
  });

  it('retries a network error or a timeout, then raises UPSTREAM_UNAVAILABLE without the cause text', async () => {
    let n = 0;
    const client = createGcpHttpClient({
      auth: createSimulatedAuth(),
      fetch: async () => {
        n++;
        if (n === 1) throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
        throw new TypeError('fetch failed');
      },
      sleep: async () => {},
    });
    const err = await client.request({ url: 'https://x.example.com/', target: 't', operation: 'o' }).catch(e => e);
    expect(n).toBe(3);
    expect(err).toBeInstanceOf(GcpCoreError);
    expect(err).toMatchObject({ code: 'UPSTREAM_UNAVAILABLE', details: { target: 't', operation: 'o', network: true } });
  });

  it('does not retry a non-network error thrown by the auth layer', async () => {
    let n = 0;
    const client = createGcpHttpClient({
      auth: { mode: 'x', getAccessToken: async () => '', getRequestHeaders: async () => { n++; throw new GcpCoreError('CONFIG_INVALID', 'no ADC'); } },
      fetch: async () => response(200),
    });
    await expect(client.request({ url: 'https://x.example.com/', target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    expect(n).toBe(1);
  });
});

describe('createGcpHttpClient response handling', () => {
  it('rejects a 2xx body that is not JSON, unless responseType is none', async () => {
    const client = createGcpHttpClient({ auth: createSimulatedAuth(), fetch: async () => response(200, 'OK') });
    await expect(client.request({ url: 'https://x.example.com/', target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
    await expect(client.request({ url: 'https://x.example.com/', target: 't', operation: 'o', responseType: 'none' })).resolves.toEqual({});
  });
});

describe('retries are limited to idempotent calls', () => {
  const counting = (statuses: Array<number | 'net'>) => {
    let n = 0;
    const fetch: FetchLike = async () => {
      const s = statuses[Math.min(n++, statuses.length - 1)];
      if (s === 'net') throw new TypeError('fetch failed');
      return response(s, '{}');
    };
    return { fetch, calls: () => n };
  };
  const client = (fetch: FetchLike) => createGcpHttpClient({ auth: createSimulatedAuth(), fetch, sleep: async () => undefined });

  it('a POST or a PATCH is sent once on a 503 or a network error', async () => {
    for (const method of ['POST', 'PATCH'] as const) {
      for (const first of [503, 'net'] as const) {
        const f = counting([first, 200]);
        await expect(client(f.fetch).request({ method, url: 'https://h.example.com/x', body: {}, target: 't', operation: 'o' })).rejects.toBeInstanceOf(GcpCoreError);
        expect([method, f.calls()]).toEqual([method, 1]);
      }
    }
  });

  it('reads (drains) the body of every error response so the connection can be reused', async () => {
    const text = jest.fn(async () => 'error page');
    const fetch: FetchLike = async () => ({ status: 503, ok: false, text });
    await expect(client(fetch).request({ url: 'https://h.example.com/x', target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' });
    expect(text).toHaveBeenCalledTimes(3);
    const broken: FetchLike = async () => ({ status: 404, ok: false, text: async () => Promise.reject(new Error('reset')) });
    await expect(client(broken).request({ url: 'https://h.example.com/x', target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a POST that opts in, a GET, a PUT and a DELETE are retried', async () => {
    for (const [method, retry] of [['POST', true], ['GET', undefined], ['PUT', undefined], ['DELETE', undefined]] as const) {
      const f = counting([503, 200]);
      await client(f.fetch).request({ method, retry, url: 'https://h.example.com/x', target: 't', operation: 'o' });
      expect(f.calls()).toBe(2);
    }
  });
});

describe('where credentials may be sent', () => {
  const ok: FetchLike = async () => response(200, '{}');

  it('refuses a non-https URL before any header is computed (http://localhost only outside production)', async () => {
    const getRequestHeaders = jest.fn(async () => ({ authorization: 'Bearer secret' }));
    const auth = { mode: 't', getAccessToken: async () => 'secret', getRequestHeaders };
    const fetch = jest.fn(ok);
    for (const url of ['http://evil.example.com/x', 'ftp://evil.example.com/x', 'http://localhost:7007/x']) {
      await expect(createGcpHttpClient({ auth, fetch, production: true }).request({ url, target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    }
    expect(getRequestHeaders).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    await createGcpHttpClient({ auth, fetch, production: false }).request({ url: 'http://localhost:7007/x', target: 't', operation: 'o' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('allowedHosts restricts the hosts that receive the credentials', async () => {
    const fetch = jest.fn(ok);
    const c = createGcpHttpClient({ auth: createSimulatedAuth(), fetch, allowedHosts: h => h.endsWith('.googleapis.com') });
    await c.request({ url: 'https://serviceusage.googleapis.com/v1/x', target: 't', operation: 'o' });
    await expect(c.request({ url: 'https://evil.example.com/googleapis.com', target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    await expect(c.request({ url: 'https://googleapis.com.evil.example.com/x', target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('outside production, plain http is allowed to localhost only, and userinfo never', async () => {
    const getRequestHeaders = jest.fn(async () => ({ authorization: 'Bearer secret' }));
    const auth = { mode: 't', getAccessToken: async () => 'secret', getRequestHeaders };
    const fetch = jest.fn(ok);
    for (const production of [false, true]) {
      for (const url of ['http://evil.example.com/x', 'http://localhost.evil.example.com/x', 'https://u:p@serviceusage.googleapis.com/x', 'https://u@serviceusage.googleapis.com/x', 'https://:p@serviceusage.googleapis.com/x']) {
        await expect(createGcpHttpClient({ auth, fetch, production }).request({ url, target: 't', operation: 'o' })).rejects.toMatchObject({ code: 'CONFIG_INVALID' });
      }
    }
    expect(getRequestHeaders).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    for (const url of ['http://127.0.0.1:7007/x', 'http://[::1]:7007/x']) {
      await createGcpHttpClient({ auth, fetch, production: false }).request({ url, target: 't', operation: 'o' });
    }
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('isGoogleApiHost', () => {
  it.each([
    ['googleapis.com', true],
    ['serviceusage.googleapis.com', true],
    ['a.b.googleapis.com', true],
    ['evilgoogleapis.com', false],
    ['googleapis.com.evil.example', false],
    ['x.googleapis.com.evil.example', false],
    ['x.googleapis.com-evil.example', false],
    ['googleapis.co', false],
    ['evil.example', false],
    ['', false],
  ])('%s -> %s', (host, want) => {
    expect(isGoogleApiHost(host)).toBe(want);
  });
});
