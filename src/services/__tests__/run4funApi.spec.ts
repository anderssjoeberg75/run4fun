import { afterEach, describe, expect, it } from '@jest/globals';
import { exchangeSessionToken, revokeSessionToken } from '../run4funApi';

describe('run4funApi session token exchange (#37)', () => {
  const realFetch = globalThis.fetch;
  const API = 'https://run4fun.andrix.se';

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('exchanges the RoburformaAI key for a dedicated Run4fun session token', async () => {
    const calls: { url: string; method: string; auth: string }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, method: init.method ?? 'GET', auth: headers.Authorization });
      return new Response(JSON.stringify({ token: 'r4f_session_abc' }), { status: 200 });
    }) as typeof fetch;

    const res = await exchangeSessionToken('hck_robur', API);
    expect(res).toEqual({ status: 'ok', token: 'r4f_session_abc' });
    expect(calls).toEqual([
      { url: `${API}/v1/session`, method: 'POST', auth: 'Bearer hck_robur' },
    ]);
  });

  it('returns unsupported on 404/405 so older servers fall back cleanly', async () => {
    globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
    expect(await exchangeSessionToken('hck_robur', API)).toEqual({ status: 'unsupported' });
  });

  it('returns unauthorized on 401 and retry on network error', async () => {
    globalThis.fetch = (async () => new Response('', { status: 401 })) as typeof fetch;
    expect(await exchangeSessionToken('hck_robur', API)).toEqual({ status: 'unauthorized' });

    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await exchangeSessionToken('hck_robur', API)).toEqual({ status: 'retry' });
  });

  it('revokes the session token via DELETE /v1/session on logout', async () => {
    const calls: { url: string; method: string; auth: string }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, method: init.method ?? 'GET', auth: headers.Authorization });
      return new Response(null, { status: 204 });
    }) as typeof fetch;

    await revokeSessionToken('r4f_session_abc', API);
    expect(calls).toEqual([
      { url: `${API}/v1/session`, method: 'DELETE', auth: 'Bearer r4f_session_abc' },
    ]);
  });
});
