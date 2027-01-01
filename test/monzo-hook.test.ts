import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Env } from '../worker/env.ts';
import production from '../worker/index.ts';
import { MonzoStore } from '../worker/monzo/store.ts';
import { memoryStorage } from './memory-storage.ts';

const hostname = 'dashboard.example.com';
const key = 'a1'.repeat(32);
const address = `https://${hostname}/hook/${key}`;
const account = { id: 'acc_1', type: 'uk_retail', created: '2025-01-01T00:00:00Z' };
const old = {
  id: 'tx_old',
  account_id: 'acc_1',
  amount: -500,
  currency: 'GBP',
  created: '2025-02-01T10:00:00Z',
  description: 'Shop',
  notes: 'New note',
};
const event = (data: object = {}, type = 'transaction.updated') =>
  JSON.stringify({ type, data: { id: 'tx_old', account_id: 'acc_1', notes: 'FORGED', amount: -1, ...data } });

/** A connected dashboard, with a made-up Monzo that has one old transaction. */
async function connected(t: TestContext, changes: Partial<Env> = {}) {
  const hooks: { id: string; url: string }[] = [
    { id: 'other', url: 'https://other.example.com/x' },
    { id: 'earlier', url: `https://${hostname}/hook/${'b2'.repeat(32)}` },
  ];
  const asked: string[] = [];
  let hooksWork = true;
  let now = Date.parse('2026-06-03T00:00:00Z');
  t.mock.method(Date, 'now', () => now);
  t.mock.method(console, 'log', () => {});
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const method = init.method ?? 'GET';
    asked.push(`${method} ${url.pathname}`);
    if (url.pathname === '/oauth2/token')
      return Response.json({ access_token: 'a', refresh_token: 'r', user_id: 'u', expires_in: 9999 });
    if (url.pathname === '/accounts') return Response.json({ accounts: [account] });
    if (url.pathname === '/balance') return Response.json({ balance: 1, total_balance: 1, currency: 'GBP' });
    if (url.pathname === '/pots') return Response.json({ pots: [] });
    if (url.pathname === '/transactions') return Response.json({ transactions: [] });
    if (url.pathname === '/transactions/tx_old') return Response.json({ transaction: old });
    if (url.pathname.startsWith('/transactions/')) return new Response(null, { status: 404 });
    if (url.pathname.startsWith('/webhooks') && !hooksWork) return new Response(null, { status: 500 });
    if (url.pathname === '/webhooks' && method === 'GET') return Response.json({ webhooks: hooks });
    if (url.pathname === '/webhooks') {
      const body = init.body as URLSearchParams;
      assert.equal(body.get('account_id'), 'acc_1');
      hooks.push({ id: `hook-${hooks.length}`, url: body.get('url')! });
      return Response.json({ webhook: hooks.at(-1) });
    }
    if (url.pathname.startsWith('/webhooks/')) {
      const index = hooks.findIndex(({ id }) => url.pathname === `/webhooks/${id}`);
      hooks.splice(index, 1);
      return Response.json({});
    }
    return new Response(null, { status: 204 });
  });
  const settings = {
    MONZO_CLIENT_ID: 'c',
    MONZO_CLIENT_SECRET: 's',
    MONZO_TOKEN_KEY: Buffer.alloc(32, 1).toString('base64'),
    ACCESS_HOSTNAME: hostname,
    WEBHOOK_KEY: key,
    ...changes,
  };
  const make = () => new MonzoStore({ storage: memoryStorage(t).storage }, settings);
  const { storage, alarm } = memoryStorage(t);
  const store = new MonzoStore({ storage }, settings);
  const directory = make();
  const post = (path: string, body = {}) =>
    store.fetch(new Request(`https://store/${path}`, { method: 'POST', body: JSON.stringify(body) }));
  await directory.fetch(new Request('https://store/owner', { method: 'POST', body: '{"owner":"owner-id"}' }));
  const state = 'a'.repeat(64);
  await post('start', { state, owner: 'owner-id' });
  await post('callback', { state, owner: 'owner-id', redirectUri: 'x', code: 'code' });
  const sync = async () => {
    for (let run = 0; run < 80; run++) {
      now = alarm()!;
      await store.alarm();
      const { status } = store.status().sync;
      if (status !== 'syncing' && status !== 'awaiting_approval') return;
    }
    assert.fail('sync did not finish');
  };
  const env = {
    ACCESS_ISSUER: 'https://unit-test.cloudflareaccess.com',
    ACCESS_AUD: 'a1'.repeat(32),
    ACCESS_ALLOWED_EMAIL: 'owner@example.com',
    ...settings,
    MONZO_STORE: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: (url: string, init?: RequestInit) =>
          (name === 'owner-id' ? store : directory).fetch(new Request(url, init)),
      }),
    },
    ASSETS: { fetch: async () => new Response('private dashboard') },
  } as unknown as Env;
  const call = (url: string, init: RequestInit = { method: 'POST', body: event() }) =>
    production.fetch(new Request(url, init), env, { waitUntil() {} } as unknown as ExecutionContext);
  const saved = () =>
    store.sql
      .exec<{ value: string }>('SELECT value FROM monzo_rows')
      .toArray()
      .map(({ value }) => JSON.parse(value));
  const breakHooks = () => {
    hooksWork = false;
  };
  return { store, post, sync, call, saved, hooks, asked, breakHooks };
}

test('a sync registers the address once, replaces an earlier key and leaves other webhooks alone', async t => {
  const { store, post, sync, hooks } = await connected(t);
  await sync();
  assert.deepEqual(hooks.map(({ url }) => url).sort(), [address, 'https://other.example.com/x'].sort());
  assert.deepEqual(store.status().liveUpdates, { on: true, last: null });
  await post('sync');
  await sync();
  assert.equal(hooks.length, 2);
  await post('disconnect');
  assert.deepEqual(
    hooks.map(({ id }) => id),
    ['other'],
  );
});

test('a sync still finishes when Monzo cannot register the address', async t => {
  const { store, sync, breakHooks } = await connected(t);
  breakHooks();
  await sync();
  assert.equal(store.status().sync.status, 'ready');
  assert.equal(store.status().liveUpdates.on, false);
});

test('without a key, nothing is registered and no address skips sign-in', async t => {
  const { sync, call, asked } = await connected(t, { WEBHOOK_KEY: undefined });
  await sync();
  assert.ok(!asked.some(request => request.includes('/webhooks')));
  assert.equal((await call(address)).status, 403);
  assert.equal((await call(`https://${hostname}/hook/undefined`)).status, 403);
});

test('a reported change is read from Monzo again, and the message itself is never saved or answered', async t => {
  const { store, call, saved, sync } = await connected(t);
  await sync();
  const response = await call(address);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
  assert.equal(saved().length, 1);
  assert.equal(saved()[0].notes, 'New note');
  assert.equal(saved()[0].amountPence, -500);
  assert.notEqual(store.status().liveUpdates.last, null);

  // Monzo does not have this one, so there is nothing to try again.
  assert.equal((await call(address, { method: 'POST', body: event({ id: 'tx_none' }) })).status, 204);
  assert.equal(saved().length, 1);
});

test('only the exact address skips sign-in, and only for a usable message', async t => {
  const { call, sync, asked } = await connected(t);
  await sync();
  const before = asked.length;
  for (const url of [
    `https://${hostname}/hook/${'c3'.repeat(32)}`,
    `https://${hostname}/hook/`,
    `${address}/`,
    `${address}/more`,
    `https://${hostname}/api/transactions`,
    `https://other.example.com/hook/${key}`,
  ]) {
    const response = await call(url);
    assert.ok([403, 404, 421].includes(response.status), `${url}: ${response.status}`);
  }
  assert.equal((await call(address, {})).status, 405);
  for (const body of [
    '',
    'null',
    '{}',
    event({ id: '../accounts' }),
    event({ id: 5 }),
    event({}, 'account.closed'),
    'x'.repeat(70_000),
  ])
    assert.equal((await call(address, { method: 'POST', body })).status, 400, body.slice(0, 80));
  assert.equal(asked.length, before);
});

test('a flood of messages stops reaching Monzo', async t => {
  const { call, sync, asked } = await connected(t);
  await sync();
  const before = asked.length;
  const statuses = [];
  for (let count = 0; count < 70; count++) statuses.push((await call(address)).status);
  assert.equal(statuses.filter(status => status === 204).length, 60);
  assert.equal(asked.length - before, 60);
});

test('one transaction can be read again by hand, and says whether it changed', async t => {
  const { post, sync, store } = await connected(t);
  await sync();
  const refetch = async (id: string) => post('refetch', { id, kind: 'personal' });
  assert.deepEqual(await (await refetch('tx_old')).json(), { changed: true });
  assert.deepEqual(await (await refetch('tx_old')).json(), { changed: false });
  assert.equal((await refetch('tx_none')).status, 404);
  assert.equal(store.status().liveUpdates.last, null);
  await post('disconnect');
  assert.equal((await refetch('tx_old')).status, 409);
});
