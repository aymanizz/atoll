import assert from 'node:assert/strict';
import test from 'node:test';
import type { Env } from '../worker/env.ts';
import production from '../worker/index.ts';

const origin = 'https://dashboard.example.com';
const key = Buffer.alloc(32, 7).toString('base64');
const settings = {
  ACCESS_ISSUER: 'https://unit-test.cloudflareaccess.com',
  ACCESS_AUD: 'a'.repeat(64),
  ACCESS_ALLOWED_EMAIL: 'owner@example.com',
  MONZO_TOKEN_KEY: key,
};
const untouchable = {
  ASSETS: { fetch: () => assert.fail('served an asset') },
  MONZO_STORE: { idFromName: () => assert.fail('opened the store'), get: () => assert.fail('opened the store') },
};
const visit = (env: object, path = '/', options?: RequestInit) =>
  production.fetch(new Request(origin + path, options), { ...untouchable, ...env } as unknown as Env);

test('the setup page names what is missing and never shows a value', async () => {
  const wrong = { ...settings, ACCESS_ISSUER: 'https://secret-team.example.com', ACCESS_ALLOWED_EMAIL: '' };
  const response = await visit(wrong, '/?q=<script>reflected</script>', {
    headers: { 'Cf-Access-Jwt-Assertion': 'reflected', Cookie: 'reflected=1' },
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  const page = await response.text();
  assert.match(page, /data-copy="ACCESS_ISSUER"[\s\S]*?not in the right form/);
  assert.match(page, /data-copy="ACCESS_ALLOWED_EMAIL"[\s\S]*?Not added yet/);
  assert.doesNotMatch(page, /data-copy="(ACCESS_AUD|MONZO_TOKEN_KEY)"/);
  assert.doesNotMatch(page, /secret-team|reflected|<form|<input/);
  for (const value of [settings.ACCESS_AUD, key]) assert.ok(!page.includes(value));
});

test('the setup page runs only its own script and sends nothing', async () => {
  const read = async () => {
    const response = await visit({});
    const policy = response.headers.get('Content-Security-Policy')!;
    const nonce = /script-src 'nonce-([^']+)'/.exec(policy)![1];
    const page = await response.text();
    assert.equal(page.split(`nonce="${nonce}"`).length, 3);
    assert.match(policy, /default-src 'none'/);
    assert.match(policy, /form-action 'none'/);
    assert.doesNotMatch(policy, /unsafe|connect-src/);
    return nonce;
  };
  assert.notEqual(await read(), await read());
});

test('until sign-in is set up, every address and method is refused without touching data', async () => {
  for (const path of ['/api/transactions', '/api/settings', '/api/monzo/client', '/api/monzo/callback']) {
    for (const method of ['GET', 'POST']) {
      const response = await visit({}, path, { method, headers: { Origin: origin } });
      assert.equal(response.status, 503);
      assert.match(await response.text(), /^Cloudflare Access is not set up/);
    }
  }
  assert.doesNotMatch(await (await visit({}, '/', { method: 'POST', body: 'x' })).text(), /<html/);
  assert.equal(await (await visit({}, '/', { method: 'HEAD' })).text(), '');
});

test('the setup page stops once the Access settings are valid, even without a key', async () => {
  const { MONZO_TOKEN_KEY: _, ...access } = settings;
  for (const env of [settings, access]) {
    const response = await visit(env);
    assert.equal(response.status, 403);
    const page = await response.text();
    assert.match(page, /Sign-in not confirmed/);
    assert.doesNotMatch(page, /Finish setting up/);
    for (const value of Object.values(settings)) assert.ok(!page.includes(value));
  }
});
