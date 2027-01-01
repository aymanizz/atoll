import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { exportJWK, exportSPKI, generateKeyPair, SignJWT, UnsecuredJWT, type JWTPayload } from 'jose';
import type { Env } from '../worker/env.ts';
import production from '../worker/index.ts';

const issuer = 'https://unit-test.cloudflareaccess.com';
const audience = 'a1'.repeat(32);
const email = 'owner@example.com';
const settings = { ACCESS_ISSUER: issuer, ACCESS_AUD: audience, ACCESS_ALLOWED_EMAIL: email };
const names = Object.keys(settings);
const claims = { iss: issuer, aud: [audience], sub: 'test-user', email, type: 'app' };
const customDomain = 'https://dashboard.example.com';
const workersDev = 'https://atoll.example.workers.dev';
const preview = 'https://0a1b2c3d-atoll.example.workers.dev';

const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const header = { alg: 'RS256', kid: 'test-key' };
const sign = (payload: JWTPayload = claims, key: CryptoKey | Uint8Array = privateKey, alg = 'RS256') =>
  new SignJWT(payload)
    .setProtectedHeader({ ...header, alg })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key);

/** The Worker with a store and assets that record whether they were reached. */
async function worker(t: TestContext, changes: Partial<Env> = {}) {
  const jwk = { ...(await exportJWK(publicKey)), kid: header.kid, alg: header.alg, use: 'sig' };
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    assert.equal(String(input instanceof Request ? input.url : input), `${issuer}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  });
  const reached: string[] = [];
  const env = {
    ...settings,
    MONZO_CLIENT_ID: 'client',
    MONZO_CLIENT_SECRET: 'client-secret',
    MONZO_TOKEN_KEY: 'token-key',
    MONZO_STORE: {
      idFromName: (owner: string) => owner,
      get: () => ({
        fetch: async (url: string) => {
          reached.push(new URL(url).pathname);
          return Response.json({ source: 'monzo', transactions: [] });
        },
      }),
    },
    ASSETS: {
      fetch: async () => {
        reached.push('assets');
        return new Response('private dashboard');
      },
    },
    ...changes,
  } as unknown as Env;
  const send = (address: string, token?: string, options: RequestInit = {}) =>
    production.fetch(
      new Request(address, {
        ...options,
        headers: { ...(token && { 'Cf-Access-Jwt-Assertion': token }), ...(options.headers as object) },
      }),
      env,
    );
  return { send, reached };
}

test('serves the owner on whichever hostname the Worker has', async t => {
  const { send } = await worker(t);
  const token = await sign();
  for (const origin of [customDomain, workersDev]) {
    assert.equal((await send(`${origin}/`, token)).status, 200);
    assert.equal((await send(`${origin}/api/transactions`, token)).status, 200);
    const connect = await send(`${origin}/api/monzo/connect`, token, { method: 'POST', headers: { Origin: origin } });
    const { authorizationURL } = await connect.json<{ authorizationURL: string }>();
    assert.equal(new URL(authorizationURL).searchParams.get('redirect_uri'), `${origin}/api/monzo/callback`);
  }
});

test('a request that bypasses Access gets nothing on any hostname', async t => {
  const { send, reached } = await worker(t);
  const stranger = await generateKeyPair('RS256');
  const { email: _, ...withoutEmail } = claims;
  const now = Math.floor(Date.now() / 1000);
  const forgeries: [string, string | undefined][] = [
    ['no token', undefined],
    ['unsigned', new UnsecuredJWT(claims).setIssuedAt().setExpirationTime('5m').encode()],
    ['signed by another key', await sign(claims, stranger.privateKey)],
    ['HMAC with the public key', await sign(claims, new TextEncoder().encode(await exportSPKI(publicKey)), 'HS256')],
    ['another application', await sign({ ...claims, aud: ['b2'.repeat(32)] })],
    ['another team', await sign({ ...claims, iss: 'https://other.cloudflareaccess.com' })],
    ['empty email', await sign({ ...claims, email: '' })],
    ['global session', await sign({ ...claims, type: 'org' })],
    ['service token', await sign({ ...withoutEmail, sub: '', common_name: 'service.access' })],
    ['no subject', await sign({ ...claims, sub: '' })],
    [
      'expired',
      await new SignJWT(claims)
        .setProtectedHeader(header)
        .setIssuedAt()
        .setExpirationTime(now - 60)
        .sign(privateKey),
    ],
    ['no expiry', await new SignJWT(claims).setProtectedHeader(header).setIssuedAt().sign(privateKey)],
  ];
  for (const origin of [customDomain, `${customDomain}.`, `${customDomain}:8443`, workersDev, preview]) {
    for (const [reason, token] of forgeries) {
      for (const path of ['/', '/api/transactions', '/api/monzo/status', '/assets/app.js']) {
        assert.equal((await send(origin + path, token)).status, 403, `${reason} at ${origin}${path}`);
      }
    }
  }
  assert.deepEqual(reached, []);
});

test('ignores a valid token that did not arrive in the Access header, and headers naming the owner or host', async t => {
  const { send, reached } = await worker(t);
  const token = await sign();
  for (const headers of [
    { Cookie: `CF_Authorization=${token}` },
    { Authorization: `Bearer ${token}` },
    { 'Cf-Access-Authenticated-User-Email': email },
    { 'X-Forwarded-Host': 'dashboard.example.com', 'X-Forwarded-Proto': 'https' },
  ] as Record<string, string>[]) {
    assert.equal((await send(`${workersDev}/api/transactions`, undefined, { headers })).status, 403);
  }
  assert.equal((await send(`${workersDev}/api/transactions?token=${token}`)).status, 403);
  assert.deepEqual(reached, []);
});

test('writes need an Origin that matches the address they were sent to', async t => {
  const { send, reached } = await worker(t);
  const token = await sign();
  for (const headers of [
    {},
    { Origin: 'null' },
    { Origin: customDomain },
    { Origin: customDomain, 'X-Forwarded-Host': 'dashboard.example.com' },
    { Origin: 'https://other.example.workers.dev' },
    { Origin: workersDev.replace('https', 'http') },
  ] as Record<string, string>[]) {
    for (const path of ['/api/settings', '/api/monzo/connect', '/api/monzo/sync', '/api/monzo/disconnect']) {
      assert.equal((await send(workersDev + path, token, { method: 'POST', headers, body: '[]' })).status, 403);
    }
  }
  assert.deepEqual(reached, []);
});

test('serves nothing over plain HTTP, even with a valid token', async t => {
  const { send, reached } = await worker(t);
  const token = await sign();
  const page = await send('http://dashboard.example.com/trends?period=2024', token);
  assert.equal(page.status, 307);
  assert.equal(page.headers.get('Location'), `${customDomain}/trends?period=2024`);
  assert.equal(await page.text(), '');
  const write = await send('http://dashboard.example.com/api/settings', token, {
    method: 'POST',
    headers: { Origin: 'http://dashboard.example.com' },
    body: '[]',
  });
  assert.equal(write.status, 403);
  // The path cannot send the visitor to another site.
  const odd = await send('http://dashboard.example.com//other.example.net/', token);
  assert.equal(new URL(odd.headers.get('Location')!).origin, customDomain);
  assert.deepEqual(reached, []);
});

test('without complete Access settings it names what is wrong and serves nothing', async t => {
  const token = await sign();
  const broken: Record<string, (string | undefined)[]> = {
    ACCESS_ISSUER: [
      undefined,
      '',
      'http://unit-test.cloudflareaccess.com',
      'https://cloudflareaccess.com',
      'https://unit-test.cloudflareaccess.com.example.net',
      'https://example.net/.cloudflareaccess.com',
      `${issuer}\nhttps://example.net`,
    ],
    ACCESS_AUD: [undefined, '', ' ', 'dashboard', `${audience},${'b2'.repeat(32)}`],
    ACCESS_ALLOWED_EMAIL: [undefined, '', 'owner', '*@example.com', `${email},somebody@example.com`],
  };
  for (const [name, values] of Object.entries(broken)) {
    for (const value of values) {
      const { send, reached } = await worker(t, { [name]: value });
      for (const [path, method] of [
        ['/', 'GET'],
        ['/api/transactions', 'GET'],
        ['/api/settings', 'POST'],
        ['/api/monzo/disconnect', 'POST'],
      ]) {
        const response = await send(workersDev + path, token, { method, headers: { Origin: workersDev } });
        assert.equal(response.status, 503, `${name}=${value}`);
        assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
        const text = await response.text();
        assert.ok(text.includes(name));
        for (const other of names) if (other !== name) assert.ok(!text.includes(other));
        for (const secret of [issuer, audience, email, 'client-secret', 'token-key']) assert.ok(!text.includes(secret));
      }
      assert.deepEqual(reached, []);
    }
  }
});

test('accepts settings pasted with spaces or a new line around them', async t => {
  const { send } = await worker(t, {
    ACCESS_ISSUER: `${issuer}\n`,
    ACCESS_AUD: ` ${audience}`,
    ACCESS_ALLOWED_EMAIL: ' Owner@Example.com\n',
  });
  assert.equal((await send(`${workersDev}/`, await sign())).status, 200);
});

test('a set hostname refuses a valid token on every other address', async t => {
  const { send, reached } = await worker(t, { ACCESS_HOSTNAME: 'dashboard.example.com' });
  const token = await sign();
  for (const origin of [workersDev, preview, `${customDomain}.`, 'https://example.com', 'http://example.com']) {
    assert.equal((await send(`${origin}/api/transactions`, token)).status, 403);
  }
  assert.deepEqual(reached, []);
  assert.equal((await send(`${customDomain}/api/transactions`, token)).status, 200);

  // An empty value is a mistake, not permission for every address.
  const empty = await worker(t, { ACCESS_HOSTNAME: '' });
  assert.equal((await empty.send(`${customDomain}/api/transactions`, token)).status, 403);
});
