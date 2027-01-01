import assert from 'node:assert/strict';
import test from 'node:test';
import type { Env } from '../worker/env.ts';
import { serveMonzoRoute } from '../worker/monzo/routes.ts';

const origin = 'https://dashboard.example.com';
const client = {
  MONZO_CLIENT_ID: 'test-client',
  MONZO_CLIENT_SECRET: 'test-secret',
  MONZO_TOKEN_KEY: Buffer.alloc(32, 1).toString('base64'),
};

test('Monzo OAuth routes require a same-origin action and the callback cookie', async () => {
  const calls: { path: string; owner: string; body: { state: string; code?: string; redirectUri?: string } }[] = [];
  let statusReads = 0;
  const env = {
    ...client,
    MONZO_STORE: {
      idFromName: (owner: string) => owner,
      get: (owner: string) => ({
        async fetch(url: string, options?: { body: string }) {
          if (!options) {
            assert.equal(new URL(url).pathname, '/status');
            statusReads++;
            return Response.json({ sync: { status: 'syncing' } });
          }
          calls.push({ path: new URL(url).pathname, owner, body: JSON.parse(options.body) });
          return new Response(null, { status: 204 });
        },
      }),
    },
  } as unknown as Env;
  const request = (path: string, options?: RequestInit) =>
    serveMonzoRoute(new Request(origin + path, options), env, 'owner');
  assert.equal((await request('/api/monzo/status', { method: 'POST', headers: { Origin: origin } })).status, 405);
  const status = await request('/api/monzo/status');
  assert.equal(status.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await status.json(), { sync: { status: 'syncing' } });
  assert.equal(statusReads, 1);
  for (const headers of [
    {},
    { Origin: 'null' },
    { Origin: 'http://dashboard.example.com' },
    { Origin: `${origin}.` },
    { Origin: `${origin}:8443` },
    { Origin: 'https://other.example.com' },
  ] as Record<string, string>[]) {
    assert.equal((await request('/api/monzo/connect', { method: 'POST', headers })).status, 403);
  }
  const started = await request('/api/monzo/connect', { method: 'POST', headers: { Origin: origin } });
  const { authorizationURL } = await started.json<{ authorizationURL: string }>();
  const state = new URL(authorizationURL).searchParams.get('state');
  assert.equal(new URL(authorizationURL).searchParams.get('redirect_uri'), `${origin}/api/monzo/callback`);
  assert.equal(calls[0].body.state, state);
  assert.match(started.headers.get('Set-Cookie')!, /Secure; HttpOnly; SameSite=Lax/);
  assert.equal(started.headers.get('Cache-Control'), 'private, no-store');
  const query = `/api/monzo/callback?state=${state}&code=example`;
  assert.equal((await request(query)).headers.get('Location'), '/?monzo=failed');
  assert.equal(calls.length, 1);
  const done = await request(query, { headers: { Cookie: `__Host-fin-monzo=${state}` } });
  assert.equal(done.headers.get('Location'), '/?monzo=pending');
  assert.equal(calls[1].owner, 'owner');
  assert.equal(calls[1].body.code, 'example');
  assert.equal(calls[1].body.redirectUri, `${origin}/api/monzo/callback`);
});
