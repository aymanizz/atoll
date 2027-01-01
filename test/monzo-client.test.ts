import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { MonzoStatus } from '../shared/snapshot.ts';
import type { Env, MonzoEnv } from '../worker/env.ts';
import { serveMonzoRoute } from '../worker/monzo/routes.ts';
import { MonzoStore } from '../worker/monzo/store.ts';
import { memoryStorage } from './memory-storage.ts';

const origin = 'https://dashboard.example.com';
const tokenKey = Buffer.alloc(32, 1).toString('base64');
const saved = { id: 'oauth2client_saved', secret: 'mnzconf.very-secret' };

/** The real routes and store, with everything they answer or log kept to look for secrets in. */
function deployment(t: TestContext, extra: Partial<MonzoEnv> = {}) {
  const { storage, alarm } = memoryStorage(t);
  const env = { MONZO_TOKEN_KEY: tokenKey, ...extra };
  const store = new MonzoStore({ storage }, env);
  const seen: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    t.mock.method(console, method, (...values: unknown[]) => void seen.push(values.join(' ')));
  }
  const grants: URLSearchParams[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
    assert.equal(input, 'https://api.monzo.com/oauth2/token');
    grants.push(options.body as URLSearchParams);
    return Response.json({ access_token: 'access', refresh_token: 'refresh', expires_in: 21600, user_id: 'user' });
  });
  const workerEnv = {
    ...env,
    MONZO_STORE: {
      idFromName: (owner: string) => owner,
      get: () => ({ fetch: (url: string, options?: RequestInit) => store.fetch(new Request(url, options)) }),
    },
  } as unknown as Env;
  const send = async (action: string, options: RequestInit = {}) => {
    const response = await serveMonzoRoute(new Request(`${origin}/api/monzo/${action}`, options), workerEnv, 'owner');
    const text = await response.text();
    seen.push(text, ...[...response.headers].map(([, value]) => value));
    return { status: response.status, headers: response.headers, json: () => JSON.parse(text) };
  };
  const post = (action: string, body?: unknown, headers: Record<string, string> = { Origin: origin }) =>
    send(action, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const connect = async () => {
    const started = await post('connect');
    const { authorizationURL } = started.json() as { authorizationURL: string };
    const state = new URL(authorizationURL).searchParams.get('state')!;
    const finish = () =>
      send(`callback?state=${state}&code=code`, { headers: { Cookie: `__Host-fin-monzo=${state}` } });
    return { clientId: new URL(authorizationURL).searchParams.get('client_id'), finish };
  };
  const stored = () => JSON.stringify(storage.sql.exec('SELECT * FROM monzo_state').toArray());
  const setup = async () => {
    const { client, tokenKey } = ((await send('status')).json() as MonzoStatus).setup;
    return { client, tokenKey };
  };
  return { store, alarm, post, send, connect, stored, setup, seen, grants };
}

test('connects with a client entered in the dashboard and never gives its secret back', async t => {
  const { post, connect, stored, setup, seen, grants, store } = deployment(t);
  assert.deepEqual(await setup(), { client: null, tokenKey: true });
  assert.equal((await post('connect')).status, 409);

  assert.equal((await post('client', saved)).status, 200);
  assert.deepEqual(await setup(), { client: 'saved', tokenKey: true });
  const { clientId, finish } = await connect();
  assert.equal(clientId, saved.id);
  assert.equal((await finish()).headers.get('Location'), '/?monzo=pending');
  assert.equal(grants[0].get('client_id'), saved.id);
  assert.equal(grants[0].get('client_secret'), saved.secret);

  seen.push(JSON.stringify(store.snapshot()), stored());
  assert.ok(seen.every(text => !text.includes(saved.secret) && !text.includes(tokenKey)));
});

test('accepts a client only from the dashboard itself and within limits', async t => {
  const { post, send, setup } = deployment(t);
  for (const headers of [{}, { Origin: 'null' }, { Origin: 'https://other.example.com' }] as Record<string, string>[]) {
    assert.equal((await post('client', saved, headers)).status, 403);
    assert.equal((await post('forget-client', undefined, headers)).status, 403);
  }
  assert.equal((await send('client')).status, 405);
  assert.equal((await send('forget-client')).status, 405);
  for (const body of [
    '{',
    'null',
    {},
    { id: saved.id },
    { ...saved, secret: '' },
    { ...saved, id: 1 },
    { ...saved, id: 'two words' },
    { ...saved, secret: 'line\nbreak' },
    { ...saved, id: 'x'.repeat(201) },
    { ...saved, secret: 'x'.repeat(1001) },
    { ...saved, padding: 'x'.repeat(5000) },
  ])
    assert.equal((await post('client', body)).status, 400);
  assert.deepEqual(await setup(), { client: null, tokenKey: true });
});

test('the client set on the Worker wins and cannot be replaced from the dashboard', async t => {
  const { post, connect, setup } = deployment(t, {
    MONZO_CLIENT_ID: 'from-worker',
    MONZO_CLIENT_SECRET: 'worker-secret',
  });
  assert.equal((await setup()).client, 'environment');
  assert.equal((await post('client', saved)).status, 409);
  assert.equal((await connect()).clientId, 'from-worker');
});

test('half a client on the Worker is not used', async t => {
  const { post, connect } = deployment(t, { MONZO_CLIENT_ID: 'from-worker' });
  await post('client', saved);
  assert.equal((await connect()).clientId, saved.id);
});

test('replacing the client needs a new approval, unless only its secret changed', async t => {
  const { post, connect, store, alarm } = deployment(t);
  await post('client', saved);
  await (await connect()).finish();
  await post('client', { ...saved, secret: 'mnzconf.rotated' });
  assert.equal(store.status().sync.status, 'awaiting_approval');
  await post('client', { id: 'oauth2client_other', secret: 'mnzconf.other' });
  assert.deepEqual(store.status().sync, { status: 'reconnect', issue: 'consent' });
  assert.equal(alarm(), null);
});

test('a sign-in started with the old client cannot finish with the new one', async t => {
  const { post, connect, grants } = deployment(t);
  await post('client', saved);
  const { finish } = await connect();
  await post('client', { ...saved, id: 'oauth2client_other' });
  assert.equal((await finish()).headers.get('Location'), '/?monzo=failed');
  assert.equal(grants.length, 0);
});

test('the client outlasts disconnecting and is removed only on request', async t => {
  const { post, connect, setup, stored } = deployment(t);
  await post('client', saved);
  await (await connect()).finish();
  assert.equal((await post('forget-client')).status, 409);
  await post('disconnect');
  assert.equal((await setup()).client, 'saved');
  assert.equal((await post('forget-client')).status, 200);
  assert.equal((await setup()).client, null);
  assert.equal(stored(), '[]');
});

test('reports a key of the wrong form and saves nothing with it', async t => {
  const { post, setup, stored } = deployment(t, { MONZO_TOKEN_KEY: btoa('too short') });
  assert.deepEqual(await setup(), { client: null, tokenKey: false });
  // The Worker turns this into a plain failure.
  await assert.rejects(post('client', saved));
  assert.equal(stored(), '[]');
});
