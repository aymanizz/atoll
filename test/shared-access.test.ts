import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { MonzoSnapshot } from '../shared/snapshot.ts';
import type { Env } from '../worker/env.ts';
import production from '../worker/index.ts';
import { MonzoStore } from '../worker/monzo/store.ts';
import { memoryStorage } from './memory-storage.ts';

const origin = 'https://dashboard.example.com';
const issuer = 'https://unit-test.cloudflareaccess.com';
const audience = 'a1'.repeat(32);
const directory = 'owner directory';
const owner = { email: 'owner@example.com', sub: 'owner-id' };
const other = { email: 'other@example.com', sub: 'other-id' };
type Person = typeof owner;

const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const jwk = Object.assign(await exportJWK(publicKey), { kid: 'test-key', alg: 'RS256', use: 'sig' });
const sign = ({ email, sub }: Person) =>
  new SignJWT({ email, type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);

/** The Worker with real stores, by name, and a list of what they were asked. */
function worker(t: TestContext, changes: Partial<Env> = {}) {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ keys: [jwk] }));
  const monzo = { MONZO_TOKEN_KEY: Buffer.alloc(32, 1).toString('base64') };
  const stores = new Map<string, MonzoStore>();
  const asked: string[] = [];
  const env = {
    ACCESS_ISSUER: issuer,
    ACCESS_AUD: audience,
    ACCESS_ALLOWED_EMAIL: owner.email,
    ...monzo,
    MONZO_STORE: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async (url: string, options?: RequestInit) => {
          asked.push(`${name}: ${options?.method ?? 'GET'} ${new URL(url).pathname}`);
          if (!stores.has(name)) stores.set(name, new MonzoStore({ storage: memoryStorage(t).storage }, monzo));
          return stores.get(name)!.fetch(new Request(url, options));
        },
      }),
    },
    ASSETS: { fetch: async () => new Response('private dashboard') },
    ...changes,
  } as unknown as Env;
  const send = async (person: Person, path: string, method = 'GET', body?: string) => {
    const waiting: Promise<unknown>[] = [];
    const headers = { 'Cf-Access-Jwt-Assertion': await sign(person), Origin: origin };
    const context = { waitUntil: (task: Promise<unknown>) => waiting.push(task) } as unknown as ExecutionContext;
    const response = await production.fetch(new Request(origin + path, { method, headers, body }), env, context);
    await Promise.all(waiting);
    return response;
  };
  return { send, asked, stores };
}

const rename = JSON.stringify([{ section: 'categoryNames', key: 'a', value: 'Hobbies' }]);

// The Worker remembers the owner between requests, so these run in order.
test('someone who arrives before the owner is told so, and then sees what the owner sees', async t => {
  const { send, asked, stores } = worker(t);
  const page = await send(other, '/');
  assert.equal(page.status, 409);
  assert.equal(page.headers.get('Cache-Control'), 'private, no-store');
  assert.match(await page.text(), /has to open it once first/);
  const early = await send(other, '/api/transactions');
  assert.equal(early.status, 409);
  assert.match((await early.json<{ error: string }>()).error, /has to open it once first/);
  assert.deepEqual([...stores.keys()], [directory]);

  assert.equal((await send(owner, '/api/settings', 'POST', rename)).status, 200);
  assert.equal((await send(owner, '/')).status, 200);
  // The name of the owner's store has not changed, and the directory is written once.
  assert.deepEqual([...stores.keys()], [directory, owner.sub]);
  assert.equal(asked.filter(entry => entry === `${directory}: POST /owner`).length, 1);

  assert.equal(await (await send(other, '/')).text(), 'private dashboard');
  const seen = await (await send(other, '/api/transactions')).json<MonzoSnapshot>();
  assert.deepEqual(seen.settings.settings.categoryNames, { a: 'Hobbies' });
  assert.deepEqual(await (await send(owner, '/api/transactions')).json(), seen);
  assert.ok(!stores.has(other.sub));
});

test('everyone can do the same things, in the same store', async t => {
  const { send, asked } = worker(t);
  const connect = async (person: Person) => {
    assert.equal((await send(person, '/api/settings', 'POST', rename)).status, 200);
    const client = JSON.stringify({ id: `oauth2client_${'a'.repeat(22)}`, secret: `mnzconf.${'s'.repeat(80)}` });
    const statuses = [];
    for (const [action, body] of [
      ['client', client],
      ['connect', '{}'],
      ['sync', '{}'],
      ['disconnect', '{}'],
      ['forget-client', '{}'],
    ])
      statuses.push((await send(person, `/api/monzo/${action}`, 'POST', body)).status);
    return { statuses, asked: asked.splice(0) };
  };
  const first = await connect(owner);
  assert.ok(first.statuses.every(status => status !== 403));
  assert.deepEqual(await connect(other), first);
  assert.ok(first.asked.every(entry => entry.startsWith(`${owner.sub}: `)));
});

test('nobody can reach the directory through a public address', async t => {
  const { send, asked } = worker(t);
  for (const person of [owner, other]) {
    for (const path of ['/owner', '/api/owner', '/api/monzo/owner', '/api/monzo/../owner', '/api/monzo/%2Fowner']) {
      await send(person, path);
      await send(person, path, 'POST', '{"owner":"other-id"}');
    }
  }
  assert.deepEqual(
    asked.filter(entry => entry.includes('/owner')),
    [],
  );
});

test('Access alone decides who else gets in, and none of them is taken for the owner', async t => {
  const { send, asked, stores } = worker(t);
  await send(owner, '/api/settings', 'POST', rename);
  const before = asked.length;
  for (const email of ['stranger@example.com', 'owner@example.com.example.net', 'xowner@example.com', '*'])
    assert.equal((await send({ email, sub: 'somebody' }, '/api/transactions')).status, 200, email);
  assert.ok(!stores.has('somebody'));
  assert.ok(asked.slice(before).every(entry => !entry.includes('POST /owner')));
});

test('the owner is not held up when the directory cannot be written', async t => {
  t.mock.method(console, 'error', () => {});
  const { send } = worker(t, {
    MONZO_STORE: {
      idFromName: (name: string) => name,
      get: (name: string) => ({
        fetch: async () => {
          if (name === directory) throw new Error('unavailable');
          return Response.json({ source: 'monzo', transactions: [] });
        },
      }),
    } as unknown as DurableObjectNamespace,
  });
  const replaced = { ...owner, sub: 'another-id' };
  assert.equal((await send(replaced, '/api/transactions')).status, 200);

  // Nobody else can be shown anything then, or is told that the owner is missing.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 120_000 });
  assert.equal((await send(other, '/api/transactions')).status, 502);
});

test('everyone follows the owner to a new ID within a minute', async t => {
  const { send, stores } = worker(t);
  await send({ ...owner, sub: 'new-id' }, '/api/settings', 'POST', rename);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 61_000 });
  assert.equal((await send(other, '/api/transactions')).status, 200);
  assert.deepEqual([...stores.keys()].sort(), ['new-id', directory]);
});
