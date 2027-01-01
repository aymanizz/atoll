import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { isPotTransfer } from '../shared/pots.ts';
import type { Snapshot } from '../shared/snapshot.ts';
import { demoTransactions, openingPence } from '../worker/demo.ts';
import type { Env } from '../worker/env.ts';
import production from '../worker/index.ts';
import { serveDashboard } from '../worker/http.ts';
import local from '../worker/local.ts';

const origin = 'https://dashboard.example.com';
const issuer = 'https://unit-test.cloudflareaccess.com';
const email = 'owner@example.com';
const audience = 'a1'.repeat(32);
const path = '/api/transactions';
const access = { ACCESS_ISSUER: issuer, ACCESS_AUD: audience, ACCESS_ALLOWED_EMAIL: email };

// The Worker caches the Access signing keys per issuer, so every test shares one key pair.
const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const jwk = Object.assign(await exportJWK(publicKey), { kid: 'test-key', alg: 'RS256', use: 'sig' });

function sign(options: { email?: string; type?: string; issuer?: string; audience?: string; expires?: string } = {}) {
  return new SignJWT({ email: options.email ?? email, type: options.type ?? 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(options.issuer ?? issuer)
    .setAudience(options.audience ?? audience)
    .setSubject('test-user')
    .setIssuedAt()
    .setExpirationTime(options.expires ?? '5m')
    .sign(privateKey);
}

test('production rejects unauthenticated requests before assets or Monzo on every path', async () => {
  const env = {
    ...access,
    ASSETS: { fetch: () => assert.fail('asset served before authorisation') },
  } as unknown as Env;
  for (const location of [
    '/',
    '/assets/app.js',
    path,
    '/api/settings',
    '/api/logo',
    '/api/monzo/callback',
    '/api/monzo/connect',
    '/api/monzo/sync',
    '/api/monzo/disconnect',
  ]) {
    const response = await production.fetch(new Request(origin + location), env);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  }
});

test('local serves demo data privately and only on loopback with the expected method', async () => {
  const request = new Request(`http://127.0.0.1:8787${path}`);
  const env = {} as Env;
  const response = await local.fetch(request, env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const snapshot = await response.json<Snapshot>();
  assert.equal(snapshot.source, 'demo');
  assert.equal((await local.fetch(new Request(`http://example.com${path}`), env)).status, 403);
  assert.equal((await local.fetch(new Request(request.url, { method: 'POST' }), env)).status, 405);
});

test('demo data covers the 24 months up to today, including the first day of a year', () => {
  const { transactions } = demoTransactions(new Date('2027-01-01T12:00:00Z'));
  const months = [...new Set(transactions.map(row => row.dateStr.slice(0, 7)))].sort();
  assert.equal(months.length, 24);
  assert.equal(months[0], '2025-02');
  assert.equal(months.at(-1), '2027-01');
  assert.ok(transactions.every(row => row.dateStr <= '2027-01-01'));
  assert.equal(new Set(transactions.map(row => row.id)).size, transactions.length);
});

test('demo balances agree with the demo transactions', () => {
  const { accounts, transactions } = demoTransactions(new Date('2026-12-24T12:00:00Z'));
  for (const { id, balance } of accounts) {
    const sum = transactions
      .filter(row => row.accountId === id && !isPotTransfer(row))
      .reduce((total, row) => total + row.amountPence, 0);
    const pots = balance!.pots.reduce((total, pot) => total + pot.balancePence, 0);
    assert.equal(balance!.totalPence, (id === 'flex' ? 0 : openingPence[id as keyof typeof openingPence]) + sum);
    assert.equal(balance!.availablePence + pots, balance!.totalPence);
    assert.ok(id === 'flex' || balance!.availablePence > 0);
  }
  // Transfers between the accounts cancel out.
  assert.equal(
    transactions.filter(row => row.internalTransfer).reduce((total, row) => total + row.amountPence, 0),
    0,
  );
});

test("production reads the signed-in owner's Monzo store and reports store failures privately", async t => {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    assert.equal(new URL(input instanceof Request ? input.url : input).href, `${issuer}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  });
  const asked: string[] = [];
  let store: () => Response = () => Response.json({ source: 'monzo', transactions: [] });
  const owners: string[] = [];
  const env = {
    ...access,
    MONZO_CLIENT_ID: 'client',
    MONZO_CLIENT_SECRET: 'secret',
    MONZO_TOKEN_KEY: 'key',
    MONZO_STORE: {
      idFromName: (owner: string) => owner,
      get: (owner: string) => ({
        fetch: async (_url: string, options?: RequestInit) => {
          owners.push(owner);
          asked.push(String(options?.body));
          return store();
        },
      }),
    },
  } as unknown as Env;
  const token = await sign();
  const send = (pathname: string, method = 'GET', headers = {}) =>
    production.fetch(
      new Request(origin + pathname, { method, headers: { 'Cf-Access-Jwt-Assertion': token, ...headers } }),
      env,
    );

  const loaded = await send(path);
  assert.equal(loaded.status, 200);
  assert.equal(loaded.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await loaded.json(), { source: 'monzo', transactions: [] });
  assert.deepEqual(owners, ['test-user']);

  const change = JSON.stringify([{ section: 'movedPayees', key: 'a', value: true }]);
  const saved = await production.fetch(
    new Request(`${origin}/api/settings`, {
      method: 'POST',
      headers: { 'Cf-Access-Jwt-Assertion': token, Origin: origin },
      body: change,
    }),
    env,
  );
  assert.equal(saved.status, 200);
  assert.deepEqual(owners, ['test-user', 'test-user']);

  // Only opening the dashboard asks for a quick sync.
  asked.length = 0;
  for (const query of ['', '?quick']) await send(`/api/monzo/sync${query}`, 'POST', { Origin: origin });
  assert.deepEqual(asked, ['{"quick":false}', '{"quick":true}']);

  t.mock.method(console, 'error', () => {});
  store = () => new Response('internal detail', { status: 500 });
  const failed = await send(path);
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /internal detail/);

  store = () => {
    throw new Error('internal detail');
  };
  const action = await send('/api/monzo/sync', 'POST', { Origin: origin });
  assert.equal(action.status, 502);
  assert.doesNotMatch(await action.text(), /internal detail/);
  const state = 'a'.repeat(64);
  const callback = await send(`/api/monzo/callback?state=${state}&code=x`, 'GET', {
    Cookie: `__Host-fin-monzo=${state}`,
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.get('Location'), '/?monzo=failed');
});

test('production verifies Access identity before reading Monzo or serving assets', async t => {
  const request = (pathname: string, token: string, hostname = origin, method = 'GET') =>
    new Request(hostname + pathname, {
      method,
      headers: { 'Cf-Access-Jwt-Assertion': token, 'Cf-Access-Authenticated-User-Email': email },
    });
  const env = {
    ...access,
    MONZO_STORE: {
      idFromName: (owner: string) => owner,
      get: () => ({
        fetch: async () => {
          storeReads++;
          return Response.json({ source: 'monzo', transactions: [] });
        },
      }),
    },
    ASSETS: { fetch: async () => new Response('private dashboard') },
  } as unknown as Env;
  let storeReads = 0;

  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    assert.equal(new URL(input instanceof Request ? input.url : input).href, `${issuer}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  });

  const token = await sign();
  for (const wrongToken of [
    'invalid',
    await sign({ audience: 'b2'.repeat(32) }),
    await sign({ type: 'org' }),
    await sign({ issuer: 'https://wrong.cloudflareaccess.com' }),
    await sign({ expires: '0s' }),
  ]) {
    assert.equal((await production.fetch(request(path, wrongToken), env)).status, 403);
  }
  assert.equal((await production.fetch(request(path, token, origin, 'POST'), env)).status, 405);
  assert.equal(storeReads, 0);

  const home = await production.fetch(request('/', token), env);
  assert.equal(await home.text(), 'private dashboard');
  assert.match(home.headers.get('Content-Security-Policy')!, /frame-ancestors 'none'/);

  assert.equal((await production.fetch(request(path, token), env)).status, 200);
  assert.equal(storeReads, 1);
});

test('recolours the icon with plain hex colours only', async () => {
  const artwork = await readFile('public/brand/mark.svg', 'utf8');
  const env = { ASSETS: { fetch: async () => new Response(artwork) } } as unknown as Env;
  const read = async (query: string) => {
    const request = new Request(`${origin}/brand/mark.svg${query}`);
    return (await serveDashboard(request, env, () => assert.fail('read transactions'))).text();
  };
  const icon = await read('?fill=ff4f40&ink=0f0f0f');
  assert.match(icon, /fill="#ff4f40"/);
  assert.match(icon, /stroke="#0f0f0f"/);
  assert.doesNotMatch(icon, /#1d4936|#fff"/);
  // White on the tile must not be taken for the artwork's white lines.
  const white = await read('?fill=ffffff&ink=000000');
  assert.match(white, /fill="#ffffff"/);
  assert.match(white, /stroke="#000000"/);
  for (const query of ['', '?fill=ff4f40', '?fill=red&ink=000000', '?fill=%22%3E%3Cscript%3E&ink=000000']) {
    assert.equal(await read(query), artwork);
  }
});
