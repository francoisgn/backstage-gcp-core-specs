import { createSimulatedAuth } from '../auth/adc';
import { createGcpHttpClient, FetchLike } from '../auth/http';

/** A request as the fake Google API saw it. */
export interface SeenRequest {
  method: string;
  url: URL;
  body?: any;
  headers: Record<string, string>;
}

type Reply = { status?: number; json?: unknown } | undefined;

/**
 * Fake Google REST endpoint for client tests: the handler answers each request (undefined = 404). The client under
 * test goes through the real `createGcpHttpClient`, so URLs, query strings, bodies and error mapping are exercised.
 */
export function fakeGoogle(handler: (req: SeenRequest) => Reply | Promise<Reply>) {
  const seen: SeenRequest[] = [];
  const fetch: FetchLike = async (url, init) => {
    const req: SeenRequest = {
      method: init.method,
      url: new URL(url),
      body: init.body === undefined ? undefined : JSON.parse(init.body),
      headers: init.headers,
    };
    seen.push(req);
    const reply = await handler(req);
    const status = reply?.status ?? (reply ? 200 : 404);
    const text = reply?.json === undefined ? '' : JSON.stringify(reply.json);
    return { status, ok: status >= 200 && status < 300, text: async () => text };
  };
  const http = createGcpHttpClient({ auth: createSimulatedAuth(), fetch, sleep: async () => {}, maxAttempts: 1 });
  return { http, seen };
}
