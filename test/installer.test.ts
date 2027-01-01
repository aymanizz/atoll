import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Bundle } from '../installer/bundle.ts';
import { readFileSync } from 'node:fs';
import { freeName, isName, parseDomain } from '../installer/address.ts';
import { isReturnAddress } from '../installer/assistants.ts';
import {
  cloudflare,
  findDashboards,
  inspect,
  install,
  setLogin,
  setOthers,
  undoing,
  update,
} from '../installer/install.ts';
import { loginMethods, worksForOthers } from '../installer/login.ts';
import { beginSignIn, exchangeCode } from '../installer/oauth.ts';
import type { Session } from '../installer/session.ts';
import { loadPage } from '../scripts/load-page.ts';

const { renderPage } = await loadPage<typeof import('../installer/page.tsx')>('installer/page.tsx');
const { Installation } = await loadPage<typeof import('../installer/worker.ts')>('installer/worker.ts');

const account = { id: 'a'.repeat(32), name: 'Example' };
const aud = 'b'.repeat(64);
const mcpAud = 'f'.repeat(64);
const returnAddress = 'https://assistant.example.com/callback';
const release = { version: '0.1.0', build: 'd'.repeat(40) };
const updateUrl = 'https://atoll.example.com/install';
const bundle: Bundle = {
  release,
  script: 'export default {}',
  assets: [{ path: '/index.html', hash: 'c'.repeat(32), type: 'text/html', size: 9, base64: btoa('<p>Hi</p>') }],
  compatibilityDate: '2026-11-28',
  observability: { logs: { enabled: true } },
  assetsConfig: { run_worker_first: true },
  durableObjects: [{ name: 'MONZO_STORE', class_name: 'MonzoStore' }],
  migrations: [{ tag: 'monzo-v1', new_sqlite_classes: ['MonzoStore'] }],
};

type Answer = { status?: number; result?: unknown; errors?: unknown[] };
/** An answer, or a way to work one out from what was sent. */
type Reply = Answer | ((sent: string) => Answer);

/** A made-up Cloudflare that records what it is asked. */
function fakeCloudflare(replies: Record<string, Reply> = {}, visit: () => Response = signInPage) {
  const calls: { key: string; body: unknown; authorization: string | null }[] = [];
  const all: Record<string, Reply> = {
    'GET /workers/scripts': { result: [{ id: 'other' }] },
    'GET /access/organizations': { result: { auth_domain: 'example.cloudflareaccess.com' } },
    'GET /access/identity_providers': { result: [{ id: 'code-1', type: 'onetimepin', name: 'One-time PIN' }] },
    'GET /workers/subdomain': { result: { subdomain: 'example' } },
    'GET /access/apps': { result: [] },
    'POST /access/apps': { result: { id: 'app-1', aud } },
    'POST /workers/scripts/atoll-test/assets-upload-session': {
      result: { jwt: 'upload', buckets: [['c'.repeat(32)]] },
    },
    'POST /workers/assets/upload': { status: 201, result: { jwt: 'finished' } },
    'PUT /workers/scripts/atoll-test': { result: {} },
    'POST /workers/scripts/atoll-test/subdomain': { result: { enabled: true } },
    'DELETE /workers/scripts/atoll-test': { result: null },
    'DELETE /access/apps/app-1': { result: {} },
    'DELETE /access/apps/hook-1': { result: {} },
    'POST /mcp': { result: { id: 'mcp-1', aud: mcpAud } },
    'DELETE /access/apps/mcp-1': { result: {} },
    ...replies,
  };
  const request = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const key = `${init.method} ${url.pathname.replace(`/client/v4/accounts/${account.id}`, '')}`;
    calls.push({ key, body: init.body, authorization: new Headers(init.headers).get('Authorization') });
    const isHook = key === 'POST /access/apps' && String(init.body).includes('/hook/');
    const isEntrance = key === 'POST /access/apps' && String(init.body).includes('/mcp"');
    const reply = isHook ? { result: { id: 'hook-1' } } : isEntrance ? all['POST /mcp'] : all[key];
    assert.ok(reply, `Unexpected request: ${key}`);
    const { status = 200, result, errors = [] } = typeof reply === 'function' ? reply(String(init.body)) : reply;
    return Response.json({ success: status < 400, result, errors }, { status });
  }) as typeof fetch;
  return { calls, request, visit: (async () => visit()) as typeof fetch, keys: () => calls.map(({ key }) => key) };
}

function signInPage() {
  return new Response(null, { status: 302, headers: { Location: 'https://example.cloudflareaccess.com/login' } });
}

const run = (
  fake: ReturnType<typeof fakeCloudflare>,
  wait = async (_milliseconds: number) => {},
  choices: { domain?: string; methods?: string[]; assistants?: string[] } = {},
) =>
  install(
    'token',
    { account, name: 'atoll-test', email: 'me@example.com', bundle, updateUrl, methods: ['onetimepin'], ...choices },
    { request: fake.request, visit: fake.visit, wait },
  );

test('installs a private dashboard, with sign-in before it goes online', async () => {
  const fake = fakeCloudflare();
  assert.deepEqual(await run(fake), { hostname: 'atoll-test.example.workers.dev', appId: 'app-1' });
  const changes = fake.keys().filter(key => !key.startsWith('GET'));
  assert.deepEqual(changes, [
    'POST /access/apps',
    'POST /access/apps',
    'POST /workers/scripts/atoll-test/assets-upload-session',
    'POST /workers/assets/upload',
    'PUT /workers/scripts/atoll-test',
    'POST /workers/scripts/atoll-test/subdomain',
  ]);
  const sent = (key: string) => fake.calls.find(call => call.key === key)!;
  const app = JSON.parse(sent('POST /access/apps').body as string);
  assert.equal(app.domain, 'atoll-test.example.workers.dev');
  assert.deepEqual(app.policies[0].include, [{ email: { email: 'me@example.com' } }]);
  assert.equal(app.policies[0].decision, 'allow');
  assert.equal(app.policies.length, 1);
  assert.deepEqual(app.allowed_idps, ['code-1']);

  assert.equal(sent('POST /workers/assets/upload').authorization, 'Bearer upload');
  const file = (sent('POST /workers/assets/upload').body as FormData).get('c'.repeat(32)) as File;
  assert.equal(Buffer.from(await file.text(), 'base64').toString(), '<p>Hi</p>');

  const metadata = JSON.parse((sent('PUT /workers/scripts/atoll-test').body as FormData).get('metadata') as string);
  assert.equal(metadata.assets.jwt, 'finished');
  assert.deepEqual(metadata.tags, ['atoll']);
  assert.deepEqual(metadata.migrations, { new_tag: 'monzo-v1', steps: [{ new_sqlite_classes: ['MonzoStore'] }] });
  const bindings = Object.fromEntries(metadata.bindings.map((binding: { name: string }) => [binding.name, binding]));
  assert.equal(bindings.ACCESS_ISSUER.text, 'https://example.cloudflareaccess.com');
  assert.equal(bindings.ACCESS_AUD.text, aud);
  assert.equal(bindings.ACCESS_ALLOWED_EMAIL.text, 'me@example.com');
  assert.equal(bindings.ACCESS_HOSTNAME.text, 'atoll-test.example.workers.dev');
  assert.equal(Buffer.from(bindings.MONZO_TOKEN_KEY.text, 'base64').length, 32);
  // Only the exact address with the key skips sign-in.
  const hook = JSON.parse(fake.calls.filter(({ key }) => key === 'POST /access/apps')[1].body as string);
  assert.match(bindings.WEBHOOK_KEY.text, /^[0-9a-f]{64}$/);
  assert.equal(hook.domain, `atoll-test.example.workers.dev/hook/${bindings.WEBHOOK_KEY.text}`);
  assert.equal(hook.policies[0].decision, 'bypass');
  assert.deepEqual(JSON.parse(bindings.RELEASE.text), release);
  assert.equal(bindings.UPDATE_URL.text, updateUrl);
  for (const name of ['ACCESS_ISSUER', 'ACCESS_AUD', 'ACCESS_ALLOWED_EMAIL', 'MONZO_TOKEN_KEY', 'WEBHOOK_KEY'])
    assert.equal(bindings[name].type, 'secret_text');
});

test('waits for a new address, and keeps the installation if it is slow', async () => {
  let visits = 0;
  const slow = fakeCloudflare({}, () => {
    visits++;
    if (visits < 4) throw new Error('no certificate yet');
    return visits < 6 ? new Response(null, { status: 404 }) : signInPage();
  });
  assert.equal((await run(slow)).notReady, undefined);
  assert.equal(visits, 6);

  // The Worker refuses everyone by itself, so an installation without working sign-in is still private.
  const unprotected = fakeCloudflare({}, () => new Response(null, { status: 403 }));
  assert.match((await run(unprotected)).notReady!, /did not ask for sign-in/);
  assert.ok(unprotected.keys().every(key => !key.startsWith('DELETE')));
});

test('changes nothing when the Worker or its Access application already exists', async () => {
  const taken: Record<string, Reply>[] = [
    { 'GET /workers/scripts': { result: [{ id: 'atoll-test' }] } },
    { 'GET /access/apps': { result: [{ domain: 'atoll-test.example.workers.dev' }] } },
  ];
  for (const replies of taken) {
    const fake = fakeCloudflare(replies);
    await assert.rejects(run(fake), /already has/);
    assert.ok(fake.keys().every(key => key.startsWith('GET')));
  }
});

test('sets up Zero Trust and an address in an empty account', async () => {
  const fake = fakeCloudflare({
    'GET /access/organizations': { status: 404, errors: [{ code: 1, message: 'not found' }] },
    'POST /access/organizations': { result: { auth_domain: 'other.cloudflareaccess.com' } },
    'GET /workers/subdomain': { status: 404, errors: [{ code: 10007, message: 'none' }] },
    'PUT /workers/subdomain': { result: {} },
    'GET /access/identity_providers': { result: [] },
    'POST /access/identity_providers': { result: { id: 'code-2' } },
  });
  assert.match((await run(fake)).hostname, /^atoll-test\.atoll-[0-9a-f]{8}\.workers\.dev$/);
});

const choice = { name: 'atoll', methods: ['onetimepin'] };
const person = (email: string) => ({ email: { email } });
const installedApp = {
  id: 'app-1',
  domain: 'atoll-test.example.workers.dev',
  policies: [
    { name: 'atoll-test owner', include: [person('me@example.com')] },
    { name: 'atoll-test others', include: [person('partner@example.com')] },
  ],
};
const old = { version: '0.0.9', build: 'e'.repeat(40) };
const settings = [
  { type: 'assets', name: 'ASSETS' },
  { type: 'durable_object_namespace', name: 'MONZO_STORE', class_name: 'MonzoStore' },
  { type: 'plain_text', name: 'ACCESS_HOSTNAME', text: 'atoll-test.example.workers.dev' },
  { type: 'plain_text', name: 'RELEASE', text: JSON.stringify(old) },
  { type: 'secret_text', name: 'MONZO_TOKEN_KEY' },
  { type: 'secret_text', name: 'ACCESS_OTHER_EMAILS' },
];
const installed: Record<string, Reply> = {
  'GET /workers/scripts': { result: [{ id: 'atoll-test', migration_tag: 'monzo-v1', tags: ['mine'] }] },
  'GET /workers/scripts/atoll-test/settings': { result: { bindings: settings } },
  'GET /access/apps': { result: [installedApp] },
};
const target = { account, name: 'atoll-test' };
const runUpdate = (fake: ReturnType<typeof fakeCloudflare>, changes: Partial<Bundle> = {}) =>
  update(
    'token',
    { ...target, bundle: { ...bundle, ...changes }, updateUrl },
    { request: fake.request, visit: fake.visit, wait: async () => {} },
  );

test('finds a dashboard, its version and who can open it', async () => {
  const find = (replies: Record<string, Reply>) =>
    inspect(cloudflare('token', fakeCloudflare(replies).request), target);
  const found = await find(installed);
  assert.deepEqual(found?.release, old);
  assert.equal(found?.owner, 'me@example.com');
  assert.deepEqual(found?.others, ['partner@example.com']);
  assert.equal(await find({}), null);

  // Terraform's rules are reusable. They are not the installer's to change, nor is the dashboard.
  const policies = [{ ...installedApp.policies[0], reusable: true }];
  const terraform = { ...installed, 'GET /access/apps': { result: [{ ...installedApp, policies }] } };
  assert.equal((await find(terraform))?.owner, '');
  const fake = fakeCloudflare(terraform);
  await assert.rejects(runUpdate(fake), /deployed another way/);
  assert.ok(fake.keys().every(key => key.startsWith('GET')));

  // Copies from before releases were recorded can still be updated.
  const early = settings.filter(({ name }) => name !== 'RELEASE');
  const unnumbered = { ...installed, 'GET /workers/scripts/atoll-test/settings': { result: { bindings: early } } };
  assert.equal((await find(unnumbered))?.release, null);

  // Someone else's Worker with the same name must be left alone.
  const other = { ...installed, 'GET /workers/scripts/atoll-test/settings': { result: { bindings: [] } } };
  await assert.rejects(find(other), /was not installed from here/);
  await assert.rejects(find({ ...installed, 'GET /access/apps': { result: [] } }), /was not installed from here/);
});

test('updates the code and keeps the data, secrets and address', async () => {
  const fake = fakeCloudflare(installed);
  assert.deepEqual(await runUpdate(fake), { hostname: 'atoll-test.example.workers.dev', appId: 'app-1' });
  assert.deepEqual(
    fake.keys().filter(key => !key.startsWith('GET')),
    [
      'POST /workers/scripts/atoll-test/assets-upload-session',
      'POST /workers/assets/upload',
      'POST /access/apps',
      'PUT /workers/scripts/atoll-test',
    ],
  );
  const form = fake.calls.find(({ key }) => key.startsWith('PUT'))!.body as FormData;
  const metadata = JSON.parse(form.get('metadata') as string);
  assert.equal(metadata.migrations, undefined);
  assert.deepEqual(metadata.tags, ['mine', 'atoll']);
  const names = metadata.bindings.map(({ name }: { name: string }) => name);
  assert.equal(new Set(names).size, names.length);
  const bindings = Object.fromEntries(metadata.bindings.map((binding: { name: string }) => [binding.name, binding]));
  assert.equal(bindings.ACCESS_OTHER_EMAILS, undefined);
  for (const name of ['MONZO_TOKEN_KEY', 'ACCESS_HOSTNAME'])
    assert.deepEqual(bindings[name], { type: 'inherit', name });
  assert.equal(bindings.MONZO_STORE.type, 'durable_object_namespace');
  assert.match(bindings.WEBHOOK_KEY.text, /^[0-9a-f]{64}$/);

  // A copy that already has a key keeps it.
  const keyed = [...settings, { type: 'secret_text', name: 'WEBHOOK_KEY' }];
  const again = fakeCloudflare({
    ...installed,
    'GET /workers/scripts/atoll-test/settings': { result: { bindings: keyed } },
  });
  await runUpdate(again);
  assert.ok(!again.keys().includes('POST /access/apps'));
  assert.deepEqual(JSON.parse(bindings.RELEASE.text), release);
});

test('applies only the storage changes that a dashboard does not have', async () => {
  const migrations = [...bundle.migrations, { tag: 'monzo-v2', new_sqlite_classes: ['Other'] }];
  const fake = fakeCloudflare(installed);
  await runUpdate(fake, { migrations });
  const form = fake.calls.find(({ key }) => key.startsWith('PUT'))!.body as FormData;
  assert.deepEqual(JSON.parse(form.get('metadata') as string).migrations, {
    old_tag: 'monzo-v1',
    new_tag: 'monzo-v2',
    steps: [{ new_sqlite_classes: ['Other'] }],
  });

  for (const [tag, reason] of [
    ['monzo-v9', /newer than the installer/],
    [undefined, /did not say which storage/],
  ] as const) {
    const unknown = fakeCloudflare({
      ...installed,
      'GET /workers/scripts': { result: [{ id: 'atoll-test', migration_tag: tag }] },
    });
    await assert.rejects(runUpdate(unknown), reason);
    assert.ok(unknown.keys().every(key => !key.startsWith('PUT') && !key.startsWith('DELETE')));
  }
});

test('never puts older code back', async () => {
  const fake = fakeCloudflare(installed);
  await assert.rejects(runUpdate(fake, { release: { ...release, version: '0.0.8' } }), /newer than the installer/);
  assert.ok(fake.keys().every(key => key.startsWith('GET')));
});

test('never removes a dashboard when its update fails', async () => {
  const failed = fakeCloudflare({ ...installed, 'PUT /workers/scripts/atoll-test': { status: 400 } });
  await assert.rejects(runUpdate(failed), /Update the Worker/);
  const open = fakeCloudflare(installed, () => new Response('Hi'));
  await assert.rejects(runUpdate(open), /without asking for sign-in/);
  const removed = (fake: typeof failed) => fake.keys().filter(key => key.startsWith('DELETE'));
  assert.deepEqual(removed(failed), ['DELETE /access/apps/hook-1']);
  assert.deepEqual(removed(open), []);
});

test('changes who can open the dashboard without touching the owner’s rule', async () => {
  const policies = '/access/apps/app-1/policies';
  const owner = { id: 'owner-1', name: 'atoll-test owner' };
  const others = { id: 'others-1', name: 'atoll-test others' };
  const end = 'POST /access/apps/app-1/revoke_tokens';
  const change = async (current: unknown[], emails: string[], endSessions = false) => {
    const fake = fakeCloudflare({
      [`GET ${policies}`]: { result: current },
      [`POST ${policies}`]: { result: {} },
      [`PUT ${policies}/others-1`]: { result: {} },
      [`DELETE ${policies}/others-1`]: { result: {} },
      [end]: { result: null },
    });
    await setOthers(cloudflare('token', fake.request), { ...target, appId: 'app-1' }, emails, endSessions);
    const sent = fake.calls.filter(({ key }) => !key.startsWith('GET'));
    return { keys: sent.map(({ key }) => key), include: sent[0]?.body && JSON.parse(sent[0].body as string).include };
  };
  const two = ['a@example.com', 'b@example.com'];
  assert.deepEqual(await change([owner], two), { keys: [`POST ${policies}`], include: two.map(person) });
  // Sessions end only after the rules have changed.
  assert.deepEqual((await change([owner, others], two, true)).keys, [`PUT ${policies}/others-1`, end]);
  assert.deepEqual((await change([owner, others], [], true)).keys, [`DELETE ${policies}/others-1`, end]);
  assert.deepEqual((await change([owner], [])).keys, []);
});

test('ends sessions when someone is removed, and tries again if that failed', async t => {
  t.mock.method(console, 'error', () => {});
  const end = 'POST /access/apps/app-1/revoke_tokens';
  const current = settings.map(binding =>
    binding.name === 'RELEASE' ? { ...binding, text: JSON.stringify(release) } : binding,
  );
  const replies: Record<string, Reply> = {
    ...installed,
    'GET /workers/scripts/atoll-test/settings': { result: { bindings: current } },
    'GET /access/apps/app-1/policies': { result: [] },
    'POST /access/apps/app-1/policies': { result: {} },
    [end]: { status: 500 },
  };
  const { post, fake } = await installer(t, { stage: 'choose', accounts: [account], ...access }, replies);
  await post('/account', [['account', account.id]]);
  const ended = () => fake.keys().filter(key => key === end).length;
  const added = await post('/people', [['people', 'partner@example.com new@example.com']]);
  assert.ok(added.stage === 'found' && added.message);
  assert.equal(ended(), 0);
  for (const count of [1, 2]) {
    const failed = await post('/people', [['people', '']]);
    assert.ok(failed.stage === 'found');
    assert.match(failed.error!, /Try again/);
    assert.equal(ended(), count);
  }
});

test('points out Access policies that let in more than the people listed', async t => {
  const [own, others] = installedApp.policies;
  const everyone = [{ everyone: {} }];
  for (const [policies, expected] of [
    [[own, others], []],
    [[own, { name: 'Blocked', decision: 'deny', include: everyone }], []],
    [[own, { name: 'Family <b>', decision: 'allow', include: everyone }], ['Family <b>']],
    [[own, { ...others, include: [...others.include, ...everyone] }], ['atoll-test others']],
    [[{ ...own, include: [...own.include, person('new@example.com')] }], ['atoll-test owner']],
  ] as const) {
    const replies = { ...installed, 'GET /access/apps': { result: [{ ...installedApp, policies }] } };
    const { post, html } = await installer(t, { stage: 'choose', accounts: [account], ...access }, replies);
    const found = await post('/account', [['account', account.id]]);
    assert.ok(found.stage === 'found');
    assert.deepEqual(found.existing.otherPolicies, expected);
    assert.equal((await html()).includes('may let in people'), expected.length > 0);
    assert.ok(!(await html()).includes('Family <b>'));
  }
});

test('changes people only on a build that leaves them to Access', async t => {
  const { post, html, fake } = await installer(t, { stage: 'choose', accounts: [account], ...access }, installed);
  await post('/account', [['account', account.id]]);
  assert.match(await html(), /Update it first/);
  await post('/people', [['people', 'new@example.com']]);
  assert.ok(fake.keys().every(key => key.startsWith('GET')));
});

test('does not create a Zero Trust team when it was only refused', async () => {
  const fake = fakeCloudflare({
    'GET /access/organizations': { status: 403, errors: [{ code: 10000, message: 'Authentication error' }] },
  });
  await assert.rejects(run(fake), /Read the Zero Trust team: Authentication error/);
  assert.ok(fake.keys().every(key => key.startsWith('GET')));
});

test('removes only what it made when a step fails', async () => {
  const early = fakeCloudflare({ 'PUT /workers/scripts/atoll-test': { status: 400, errors: [] } });
  await assert.rejects(run(early), /Create the Worker/);
  assert.deepEqual(
    early.keys().filter(key => key.startsWith('DELETE')),
    ['DELETE /access/apps/hook-1', 'DELETE /access/apps/app-1'],
  );

  // A dashboard that answers without sign-in must not stay online.
  const open = fakeCloudflare({}, () => new Response('Hi'));
  await assert.rejects(run(open), /without asking for sign-in/);
  assert.deepEqual(
    open.keys().filter(key => key.startsWith('DELETE')),
    ['DELETE /workers/scripts/atoll-test', 'DELETE /access/apps/hook-1', 'DELETE /access/apps/app-1'],
  );
});

test('says so when something could not be removed', async () => {
  const fake = fakeCloudflare({
    'PUT /workers/scripts/atoll-test': { status: 400 },
    'DELETE /access/apps/app-1': { status: 500 },
  });
  await assert.rejects(run(fake), /Not everything could be removed\. Remove the Access application/);
});

test('signs in with PKCE and no secret', async () => {
  const client = { id: 'client', redirectUri: 'http://localhost:8799/callback' };
  const { url, state, verifier } = beginSignIn(client);
  const query = new URL(url).searchParams;
  assert.equal(query.get('state'), state);
  assert.equal(query.get('code_challenge_method'), 'S256');
  assert.equal(query.get('code_challenge'), createHash('sha256').update(verifier).digest('base64url'));
  assert.ok(!url.includes(verifier));
  assert.ok(!query.get('scope')!.includes('offline'));

  let sent = new URLSearchParams();
  const token = await exchangeCode(client, 'code', verifier, (async (_url: string, init: RequestInit) => {
    sent = init.body as URLSearchParams;
    return Response.json({ access_token: 'token' });
  }) as typeof fetch);
  assert.equal(token, 'token');
  assert.equal(sent.get('code_verifier'), verifier);
  assert.equal(sent.has('client_secret'), false);
});

test('shows which steps are done, which is running and which failed', () => {
  const { html } = renderPage({
    stage: 'installing',
    steps: ['One', 'Two <b>', undoing],
    begun: true,
    account,
    name: 'atoll-test',
    choices: { email: 'me@example.com', methods: ['onetimepin'] },
    token: 'secret-token',
    client: { id: 'client', redirectUri: 'https://example.com/install/callback' },
  });
  const steps = [...html.matchAll(/<li class="(\w+)"/g)].map(([, state]) => state);
  assert.deepEqual(steps, ['done', 'failed', 'current']);
  assert.match(html, /Two &lt;b&gt;/);
  assert.ok(!html.includes('secret-token'));
});

test('runs only its own scripts', () => {
  const { html, headers } = renderPage({ stage: 'start' });
  const [, nonce] = /script-src 'nonce-([^']+)';/.exec(headers['Content-Security-Policy'])!;
  assert.deepEqual(html.match(/<script[^>]*>/g), [
    `<script nonce="${nonce}" src="/install/theme.js">`,
    `<script nonce="${nonce}" type="module" src="/install/theme-menu.js">`,
  ]);
});

test('asks about the Cloudflare plan before showing the dashboard address', () => {
  const ready = {
    address: 'https://atoll-test.example.workers.dev',
    email: 'a@example.com',
    account: { id: 'account-1', name: 'A' },
    note: '',
    name: 'atoll-test',
    methods: ['onetimepin'],
  };
  const plan = renderPage({ stage: 'plan', ...ready });
  assert.match(plan.html, /<input type="checkbox"(?=[^>]* required)[^>]* name="chosen"[^>]* value="yes"/);
  assert.match(plan.html, /href="https:\/\/one\.dash\.cloudflare\.com\/account-1\/settings"/);
  assert.doesNotMatch(plan.html, /workers\.dev/);
  assert.doesNotMatch(plan.headers['Content-Security-Policy'], /connect-src/);
  assert.match(renderPage({ stage: 'done', ...ready }).html, /href="https:\/\/atoll-test\.example/);
});

test('says what became of the access after finishing, and where to revoke it', async t => {
  const access = { token: 'secret-token', client: { id: 'client', redirectUri: `${updateUrl}/callback` } };
  const installed = {
    address: 'https://atoll.example.workers.dev',
    email: 'a@example.com',
    account,
    note: '',
    ...choice,
  };
  const sessions: Session[] = [
    { stage: 'ready', account, name: 'atoll', methods: [], isFirst: true, ...access },
    { stage: 'people', ...installed, access: { ...access, appId: 'app-1' } },
  ];
  t.mock.method(console, 'error', () => {});
  for (const [status, expected] of [
    [200, /access has ended, but Cloudflare still lists it/],
    [500, /could not be ended and may still be active, so revoke it now/],
  ] as const) {
    t.mock.method(globalThis, 'fetch', async (input: string) => {
      assert.equal(input, 'https://dash.cloudflare.com/oauth2/revoke');
      return new Response(null, { status });
    });
    for (const session of sessions) {
      const storage = { get: async () => session, put: async () => {}, setAlarm: async () => {} };
      let loaded: Promise<unknown> | undefined;
      const blockConcurrencyWhile = (task: () => Promise<unknown>) => (loaded = task());
      const context = { storage, blockConcurrencyWhile };
      const installation = new Installation(
        context as unknown as ConstructorParameters<typeof Installation>[0],
        {} as ConstructorParameters<typeof Installation>[1],
      );
      await loaded;
      await installation.fetch(new Request(`${updateUrl}/finish`, { method: 'POST' }));
      const html = await (await installation.fetch(new Request(updateUrl))).text();
      assert.match(html, expected);
      assert.match(html, /href="https:\/\/dash\.cloudflare\.com\/\?to=\/profile\/access-management\/authorization"/);
      assert.ok(!html.includes('secret-token'));
    }
  }
  assert.doesNotMatch(renderPage({ stage: 'start' }).html, /access-management/);
});

test('mentions a tip only once the dashboard is ready', () => {
  const tip = 'https://ko-fi.com/example';
  const ready = { address: 'https://atoll.example.workers.dev', email: 'a@example.com', account, note: '', ...choice };
  const shows = (session: Parameters<typeof renderPage>[0], address?: string) =>
    renderPage(session, address).html.includes('Buy me a coffee');
  assert.ok(shows({ stage: 'done', ...ready }, tip));
  assert.ok(!shows({ stage: 'done', ...ready }));
  assert.ok(!shows({ stage: 'done', ...ready, notReady: 'HTTP 404' }, tip));
  assert.ok(!shows({ stage: 'plan', ...ready }, tip));
  assert.ok(!shows({ stage: 'start' }, tip));
});

test('offers an update only when it is newer', () => {
  const found = (current: typeof old | null) =>
    renderPage({
      stage: 'found',
      token: 'secret-token',
      client: { id: 'client', redirectUri: `${updateUrl}/callback` },
      account,
      latest: release,
      existing: {
        name: 'atoll',
        tags: [],
        methods: loginMethods([]),
        otherPolicies: [],
        providers: [],
        assistants: null,
        hostname: 'atoll.example.workers.dev',
        appId: 'app-1',
        release: current,
        owner: 'me@example.com',
        others: ['<b>@example.com'],
        migrationTag: 'monzo-v1',
        settings: [],
      },
    }).html;
  assert.match(found(old), /update to version 0\.1\.0 \(build ddddddd\)/);
  assert.match(found(old), /action="\/install\/update"/);
  assert.match(found(release), /&lt;b&gt;@example\.com<\/textarea>/);
  assert.ok(!found(old).includes('secret-token'));
  assert.doesNotMatch(found(release), /action="\/install\/update"/);
  const ahead = found({ ...old, version: '0.2.0' });
  assert.doesNotMatch(ahead, /action="\/install\/update"/);
  assert.match(ahead, /newer than the one offered here/);
  assert.match(ahead, /<textarea/);
  // An old copy also keeps its own list of people, so it has to be updated first.
  assert.match(found(null), /action="\/install\/update"/);
  assert.doesNotMatch(found(null), /<textarea/);
});

test('installs on a person’s own domain, and nowhere else', async () => {
  const domain = 'fin.example.com';
  const replies: Record<string, Reply> = {
    'GET /workers/domains': { result: [] },
    'PUT /workers/domains': { result: { id: 'domain-1' } },
    'DELETE /workers/domains/domain-1': { result: null },
  };
  const fake = fakeCloudflare(replies);
  assert.equal((await run(fake, undefined, { domain })).hostname, domain);
  const sent = (key: string) => JSON.parse(fake.calls.find(call => call.key === key)!.body as string);
  assert.equal(sent('POST /access/apps').domain, domain);
  assert.deepEqual(sent('POST /workers/scripts/atoll-test/subdomain'), { enabled: false, previews_enabled: false });
  // Without a request to replace anything, Cloudflare refuses an address that is in use.
  assert.deepEqual(sent('PUT /workers/domains'), { hostname: domain, service: 'atoll-test' });
  // Sign-in is there before the address is, and no workers.dev address is registered.
  const keys = fake.keys();
  assert.ok(keys.indexOf('POST /access/apps') < keys.indexOf('PUT /workers/domains'));
  assert.ok(!keys.includes('GET /workers/subdomain'));

  const used = fakeCloudflare({ ...replies, 'GET /workers/domains': { result: [{ service: 'shop' }] } });
  await assert.rejects(run(used, undefined, { domain }), /already belongs to the Worker shop/);
  assert.ok(used.keys().every(key => key.startsWith('GET')));

  const refused = fakeCloudflare({ ...replies, 'PUT /workers/domains': { status: 409 } });
  await assert.rejects(run(refused, undefined, { domain }), /active in this Cloudflare account/);
  assert.ok(refused.keys().includes('DELETE /workers/scripts/atoll-test'));

  const open = fakeCloudflare(replies, () => new Response('Hi'));
  await assert.rejects(run(open, undefined, { domain }), /without asking for sign-in/);
  assert.equal(
    open.keys().find(key => key.startsWith('DELETE')),
    'DELETE /workers/domains/domain-1',
  );
});

test('checks names and addresses', () => {
  for (const name of ['atoll', 'a', 'atoll-2', 'a'.repeat(50)]) assert.ok(isName(name), name);
  for (const name of ['', '-a', 'a-', 'A', 'a.b', 'a/b', 'a b', 'a'.repeat(51)]) assert.ok(!isName(name), name);
  assert.equal(freeName([]), 'atoll');
  assert.equal(freeName(['atoll', 'atoll-2', 'other']), 'atoll-3');

  assert.equal(parseDomain(' https://Fin.Example.com/ '), 'fin.example.com');
  for (const text of [
    'fin',
    'fin.example.com/path',
    'fin.example.com?a=b',
    'fin.example.com:8443',
    'http://fin.example.com',
    '*.example.com',
    'user@example.com',
    '192.0.2.1',
    'atoll.example.workers.dev',
    `${'a'.repeat(64)}.example.com`,
  ])
    assert.equal(parseDomain(text), null, text);
});

test('finds dashboards by their tag or storage, whatever they are called', async () => {
  // Early copies have no tag, so the storage of this version has to be recognised by itself.
  const { migrations } = JSON.parse(readFileSync(join(import.meta.dirname, '../wrangler.jsonc'), 'utf8'));
  const bindings = (hostname: string) => ({
    result: {
      bindings: [
        { type: 'durable_object_namespace', name: 'MONZO_STORE' },
        { type: 'plain_text', name: 'ACCESS_HOSTNAME', text: hostname },
      ],
    },
  });
  const fake = fakeCloudflare({
    'GET /workers/scripts': {
      result: [
        { id: 'tagged', migration_tag: 'later-v9', tags: ['mine', 'atoll'] },
        { id: 'early', migration_tag: migrations.at(-1).tag },
        { id: 'unprotected', migration_tag: 'monzo-v1' },
        { id: 'impostor', tags: ['atoll'] },
        { id: 'shop', migration_tag: 'v1', tags: null },
      ],
    },
    'GET /workers/scripts/tagged/settings': bindings('fin.example.com'),
    'GET /workers/scripts/early/settings': bindings('early.example.workers.dev'),
    'GET /workers/scripts/unprotected/settings': bindings('unprotected.example.workers.dev'),
    'GET /workers/scripts/impostor/settings': { result: { bindings: [] } },
    'GET /access/apps': { result: [{ domain: 'fin.example.com' }, { domain: 'early.example.workers.dev' }] },
  });
  const { dashboards, taken } = await findDashboards(cloudflare('token', fake.request), account);
  assert.deepEqual(dashboards, [
    { name: 'tagged', hostname: 'fin.example.com' },
    { name: 'early', hostname: 'early.example.workers.dev' },
  ]);
  assert.deepEqual(taken, ['tagged', 'early', 'unprotected', 'impostor', 'shop']);
  assert.ok(!fake.keys().includes('GET /workers/scripts/shop/settings'));
});

test('adds only the login methods that the team does not have', async () => {
  const fake = fakeCloudflare({
    'GET /access/identity_providers': { result: [{ id: 'cloudflare-1', type: 'cloudflare' }] },
    'POST /access/identity_providers': { result: { id: 'new-1' } },
  });
  await run(fake, undefined, { methods: ['cloudflare', 'passkeys'] });
  const added = fake.calls.filter(({ key }) => key === 'POST /access/identity_providers');
  assert.deepEqual(
    added.map(({ body }) => JSON.parse(body as string)),
    [{ name: 'Passkeys', type: 'passkeys', config: { login_page_auto_prompt: false } }],
  );
  const app = JSON.parse(fake.calls.find(({ key }) => key === 'POST /access/apps')!.body as string);
  assert.deepEqual(app.allowed_idps, ['cloudflare-1', 'new-1']);

  // Only members of the account, because a Cloudflare account could have anyone's email address.
  const empty = fakeCloudflare({
    'GET /access/identity_providers': { result: null },
    'POST /access/identity_providers': { result: { id: 'new-1' } },
  });
  await run(empty, undefined, { methods: ['cloudflare'] });
  const cloudflareMethod = empty.calls.find(({ key }) => key === 'POST /access/identity_providers')!;
  assert.deepEqual(JSON.parse(cloudflareMethod.body as string).config, { restrict_to_account_members: true });
});

test('offers the team’s login methods beside the ones it can add', () => {
  const providers = [
    { id: 'g', type: 'google', name: 'Google' },
    { id: 'c', type: 'onetimepin' },
  ];
  const on = (accepted?: string[]) =>
    loginMethods(providers, accepted)
      .filter(method => method.on)
      .map(({ key }) => key);
  assert.deepEqual(
    loginMethods(providers).map(({ key }) => key),
    ['onetimepin', 'passkeys', 'cloudflare', 'g'],
  );
  assert.deepEqual(on(), ['onetimepin', 'g']);
  assert.deepEqual(on(['g']), ['g']);

  assert.ok(worksForOthers(['onetimepin', 'cloudflare']));
  assert.ok(worksForOthers(['passkeys']));
  assert.ok(!worksForOthers(['cloudflare']));
  assert.ok(!worksForOthers(['cloudflare', 'passkeys']));
});

test('changes how someone signs in and sends back everything else as it was', async () => {
  const path = '/access/apps/app-1';
  const inline = {
    id: 'p-1',
    name: 'atoll-test owner',
    precedence: 1,
    decision: 'allow',
    include: [person('me@example.com')],
  };
  const app = {
    id: 'app-1',
    aud,
    created_at: 'then',
    name: 'atoll-test',
    session_duration: '30m',
    enable_binding_cookie: true,
    policies: [
      { ...inline, created_at: 'then', reusable: false },
      { id: 'p-2', precedence: 2, name: 'Shared', reusable: true },
    ],
  };
  const change = (answer: unknown) => {
    const fake = fakeCloudflare({ [`GET ${path}`]: { result: app }, [`PUT ${path}`]: { result: answer } });
    return { fake, done: setLogin(cloudflare('token', fake.request), account, ['app-1'], ['onetimepin']) };
  };
  const { fake, done } = change(app);
  await done;
  assert.deepEqual(JSON.parse(fake.calls.at(-1)!.body as string), {
    name: 'atoll-test',
    session_duration: '30m',
    enable_binding_cookie: true,
    policies: [inline, { id: 'p-2', precedence: 2 }],
    allowed_idps: ['code-1'],
  });
  await assert.rejects(change({ ...app, policies: [] }).done, /did not keep the sign-in rules/);
});

/** The installer with someone's session, whose requests to Cloudflare go to a made-up one. */
async function installer(t: TestContext, session: Session, replies: Record<string, Reply> = {}) {
  const fake = fakeCloudflare(replies);
  t.mock.method(globalThis, 'fetch', fake.request);
  let saved = session;
  const storage = {
    get: async () => session,
    put: async (_key: string, value: Session) => {
      saved = structuredClone(value);
    },
    setAlarm: async () => {},
  };
  let loaded: Promise<unknown> | undefined;
  const context = { storage, blockConcurrencyWhile: (task: () => Promise<unknown>) => (loaded = task()) };
  const installation = new Installation(
    context as unknown as ConstructorParameters<typeof Installation>[0],
    { FILES: { fetch: async () => Response.json(release) } } as unknown as ConstructorParameters<
      typeof Installation
    >[1],
  );
  await loaded;
  const post = async (path: string, fields: [string, string][] = []) => {
    const body = new FormData();
    for (const [name, value] of fields) body.append(name, value);
    await installation.fetch(new Request(`${updateUrl}${path}`, { method: 'POST', body }));
    return saved;
  };
  const html = async () => (await installation.fetch(new Request(updateUrl))).text();
  return { post, html, fake };
}

const access = { token: 'secret-token', client: { id: 'client', redirectUri: `${updateUrl}/callback` } };

test('goes from one dashboard to the list and on to another installation', async t => {
  const { post, html } = await installer(t, { stage: 'choose', accounts: [account], ...access }, installed);
  const found = await post('/account', [['account', account.id]]);
  assert.ok(found.stage === 'found' && found.existing.name === 'atoll-test');
  assert.match(await html(), /How you sign in/);

  const list = await post('/list');
  assert.ok(list.stage === 'list' && list.dashboards.length === 1);
  assert.match(await html(), /Install another/);
  // Only a dashboard that is in the list can be opened.
  assert.equal((await post('/open', [['name', 'other']])).stage, 'list');

  const ready = await post('/new');
  assert.ok(ready.stage === 'ready' && ready.name === 'atoll' && !ready.isFirst);
  const fields = (changes: Record<string, string>): [string, string][] =>
    Object.entries({ email: 'me@example.com', name: 'fin', domain: '', method: 'passkeys', ...changes });
  for (const [changes, error] of [
    [{ email: 'me' }, /one email address/],
    [{ name: 'My money' }, /lowercase letters/],
    [{ domain: 'nonsense' }, /own domain/],
    [{ method: 'unknown' }, /at least one way/],
  ] as const) {
    const wrong = await post('/install', fields(changes));
    assert.ok(wrong.stage === 'ready');
    assert.match(wrong.error!, error);
  }
  // What was typed is still there to correct.
  assert.match(await html(), /name="email"[^>]*value="me@example\.com"/);

  const installing = await post('/install', fields({ domain: 'https://fin.example.com/' }));
  assert.ok(installing.stage === 'installing');
  assert.equal(installing.name, 'fin');
  assert.deepEqual(installing.choices, { email: 'me@example.com', domain: 'fin.example.com', methods: ['passkeys'] });

  const again = await installer(t, ready, installed);
  const chosen = await again.post('/install', fields({ assistants: 'yes' }));
  assert.ok(chosen.stage === 'installing');
  // Those on the owner's computer, until others are allowed.
  assert.deepEqual(chosen.choices?.assistants, []);
});

test('suggests a free name when another Worker has the usual one', async t => {
  const { post, html } = await installer(
    t,
    { stage: 'choose', accounts: [account], ...access },
    { 'GET /workers/scripts': { result: [{ id: 'atoll' }] } },
  );
  const ready = await post('/account', [['account', account.id]]);
  assert.ok(ready.stage === 'ready' && ready.name === 'atoll-2' && ready.isFirst);
  assert.match(await html(), /<input(?=[^>]* checked)[^>]* value="onetimepin"/);
});

test('keeps a way to sign in for the owner and for other people', async t => {
  const { post, fake } = await installer(t, { stage: 'choose', accounts: [account], ...access }, installed);
  await post('/account', [['account', account.id]]);
  const none = await post('/login');
  assert.ok(none.stage === 'found');
  assert.match(none.error!, /at least one way/);
  // This dashboard has another person, who may not be in the Cloudflare account.
  const alone = await post('/login', [['method', 'cloudflare']]);
  assert.ok(alone.stage === 'found');
  assert.match(alone.error!, /Other people cannot sign in/);
  assert.ok(fake.keys().every(key => key.startsWith('GET')));
});

test('leaves a dashboard from Terraform alone', async t => {
  const policies = [{ ...installedApp.policies[0], reusable: true }];
  const { post, html, fake } = await installer(
    t,
    { stage: 'choose', accounts: [account], ...access },
    { ...installed, 'GET /access/apps': { result: [{ ...installedApp, policies }] } },
  );
  await post('/account', [['account', account.id]]);
  assert.match(await html(), /not set up by the installer/);
  assert.doesNotMatch(await html(), /action="\/install\/(?:update|people|login|assistants)"/);
  for (const path of ['/update', '/people', '/login', '/assistants', '/assistants-off', '/assistants-sign-out'])
    assert.equal((await post(path, [['method', 'onetimepin']])).stage, 'found');
  assert.ok(fake.keys().every(key => key.startsWith('GET')));
});

test('lets AI assistants connect to a new dashboard only when asked', async () => {
  const without = fakeCloudflare();
  await run(without);
  assert.ok(without.calls.every(({ body }) => !String(body).includes('/mcp"')));

  const fake = fakeCloudflare();
  await run(fake, undefined, { assistants: [returnAddress] });
  const app = JSON.parse(fake.calls.find(({ body }) => String(body).includes('/mcp"'))!.body as string);
  assert.equal(app.domain, 'atoll-test.example.workers.dev/mcp');
  // Only the owner, with the same ways to sign in as the dashboard.
  assert.deepEqual(
    app.policies.map(({ decision, include }: { decision: string; include: unknown }) => [decision, include]),
    [['allow', [person('me@example.com')]]],
  );
  assert.deepEqual(app.allowed_idps, ['code-1']);
  assert.deepEqual(app.oauth_configuration.dynamic_client_registration.allowed_uris, [returnAddress]);
  const form = fake.calls.find(({ key }) => key === 'PUT /workers/scripts/atoll-test')!.body as FormData;
  const { bindings } = JSON.parse(form.get('metadata') as string);
  assert.deepEqual(
    bindings.find(({ name }: { name: string }) => name === 'ACCESS_MCP_AUD'),
    { type: 'secret_text', name: 'ACCESS_MCP_AUD', text: mcpAud },
  );

  const failed = fakeCloudflare({ 'PUT /workers/scripts/atoll-test': { status: 400 } });
  await assert.rejects(run(failed, undefined, { assistants: [] }), /Create the Worker/);
  for (const id of ['mcp-1', 'hook-1', 'app-1']) assert.ok(failed.keys().includes(`DELETE /access/apps/${id}`), id);
});

const current = settings.map(binding =>
  binding.name === 'RELEASE' ? { ...binding, text: JSON.stringify(release) } : binding,
);
const mcpApp = {
  id: 'mcp-1',
  aud: mcpAud,
  name: 'atoll-test assistants',
  domain: 'atoll-test.example.workers.dev/mcp',
  policies: [{ id: 'p-1', name: 'atoll-test owner', include: [person('me@example.com')] }],
  oauth_configuration: {
    enabled: true,
    dynamic_client_registration: { enabled: true, allowed_uris: [returnAddress] },
    grant: { session_duration: '336h' },
  },
};
const secretsPath = '/workers/scripts/atoll-test/secrets';
type App = Pick<typeof mcpApp, 'id' | 'aud' | 'domain'> &
  Partial<Pick<typeof mcpApp, 'oauth_configuration'>> & {
    policies: { include: ReturnType<typeof person>[] }[];
    allowed_idps?: string[];
  };

/** A Cloudflare account with an up-to-date dashboard, which keeps what is changed in it. */
function accountWith(assistants: 'on' | 'off' | 'cut short', failing: string[] = []) {
  const dashboard: App = { ...installedApp, aud };
  const state = {
    apps: assistants === 'off' ? [dashboard] : [dashboard, mcpApp as App],
    /** The audience whose sign-in the dashboard takes from assistants. */
    audience: assistants === 'on' ? mcpAud : null,
    signedOut: [] as string[],
  };
  const forApp = (id: string): Record<string, Reply> => ({
    [`GET /access/apps/${id}`]: () => ({ result: state.apps.find(app => app.id === id) }),
    [`PUT /access/apps/${id}`]: sent => {
      state.apps = state.apps.map(app => (app.id === id ? { id, aud: app.aud, ...JSON.parse(sent) } : app));
      return { result: state.apps.find(app => app.id === id) };
    },
    [`DELETE /access/apps/${id}`]: () => {
      state.apps = state.apps.filter(app => app.id !== id);
      return { result: {} };
    },
    [`POST /access/apps/${id}/revoke_tokens`]: () => {
      state.signedOut.push(id);
      return { result: null };
    },
  });
  const replies: Record<string, Reply> = {
    ...installed,
    'GET /workers/scripts/atoll-test/settings': () => ({
      result: {
        bindings: state.audience ? [...current, { type: 'secret_text', name: 'ACCESS_MCP_AUD' }] : current,
      },
    }),
    'GET /access/apps': () => ({ result: state.apps }),
    ...forApp('app-1'),
    ...forApp('mcp-1'),
    ...forApp('mcp-2'),
    'POST /mcp': sent => {
      const app: App = { ...JSON.parse(sent), id: 'mcp-2', aud: 'e'.repeat(64) };
      state.apps.push(app);
      return { result: app };
    },
    [`PUT ${secretsPath}`]: sent => {
      const { name, text } = JSON.parse(sent);
      assert.equal(name, 'ACCESS_MCP_AUD');
      state.audience = text;
      return { result: {} };
    },
    [`DELETE ${secretsPath}/ACCESS_MCP_AUD`]: () => {
      state.audience = null;
      return { result: null };
    },
    ...Object.fromEntries(failing.map(key => [key, { status: 500 }])),
  };
  const entrances = () => state.apps.filter(({ domain }) => domain === mcpApp.domain);
  const returnAddresses = () => entrances()[0].oauth_configuration!.dynamic_client_registration.allowed_uris;
  return { state, replies, entrances, returnAddresses };
}

async function managing(t: TestContext, replies: Record<string, Reply>) {
  const opened = await installer(t, { stage: 'choose', accounts: [account], ...access }, replies);
  const found = await opened.post('/account', [['account', account.id]]);
  assert.ok(found.stage === 'found');
  return { ...opened, found };
}

test('turns AI assistants on for a dashboard, for the owner alone', async t => {
  const { replies, state, entrances, returnAddresses } = accountWith('off');
  const { post, html, found } = await managing(t, replies);
  assert.equal(found.existing.assistants, null);
  assert.doesNotMatch(await html(), /assistants-(?:off|sign-out)/);
  const saved = await post('/assistants', [['addresses', ` ${returnAddress}\nassistant://example/callback `]]);
  assert.ok(saved.stage === 'found' && saved.message);
  assert.equal(entrances().length, 1);
  assert.equal(entrances()[0].aud, state.audience);
  assert.deepEqual(
    entrances()[0].policies.flatMap(({ include }) => include),
    [person('me@example.com')],
  );
  assert.deepEqual(returnAddresses(), [returnAddress, 'assistant://example/callback']);
});

test('leaves nothing behind when turning AI assistants on fails', async t => {
  t.mock.method(console, 'error', () => {});
  const { replies, state, entrances } = accountWith('off', [`PUT ${secretsPath}`]);
  const { post } = await managing(t, replies);
  const failed = await post('/assistants', [['addresses', returnAddress]]);
  assert.ok(failed.stage === 'found' && failed.error);
  assert.deepEqual(entrances(), []);
  assert.equal(state.audience, null);
});

test('starts again when turning AI assistants on was cut short', async t => {
  const { replies, state, entrances } = accountWith('cut short');
  const { post, found } = await managing(t, replies);
  assert.equal(found.existing.assistants?.on, false);
  await post('/assistants', [['addresses', returnAddress]]);
  assert.equal(entrances().length, 1);
  assert.equal(entrances()[0].aud, state.audience);
});

test('changes which AI assistants can connect and nothing else about them', async t => {
  const { replies, state, entrances, returnAddresses } = accountWith('on');
  const { post, html } = await managing(t, replies);
  assert.match(await html(), /https:\/\/atoll-test\.example\.workers\.dev\/mcp/);
  await post('/assistants');
  assert.deepEqual(returnAddresses(), []);
  const [{ aud: audience, policies, oauth_configuration }] = entrances();
  assert.deepEqual([audience, state.audience], [mcpAud, mcpAud]);
  assert.deepEqual(policies, mcpApp.policies);
  assert.deepEqual(oauth_configuration!.grant, { session_duration: '336h' });
});

test('signs out AI assistants without signing anyone out of the dashboard', async t => {
  const { replies, state } = accountWith('on');
  const { post } = await managing(t, replies);
  await post('/assistants-sign-out');
  assert.deepEqual(state.signedOut, ['mcp-1']);
});

test('turns off AI assistants, and stops answering them even if their address stays', async t => {
  const { replies, state, entrances } = accountWith('on');
  await (await managing(t, replies)).post('/assistants-off');
  assert.deepEqual(entrances(), []);
  assert.equal(state.audience, null);
  assert.equal(state.apps.length, 1);

  t.mock.method(console, 'error', () => {});
  const stuck = accountWith('on', ['DELETE /access/apps/mcp-1']);
  const failed = await (await managing(t, stuck.replies)).post('/assistants-off');
  assert.ok(failed.stage === 'found' && failed.error);
  assert.equal(stuck.state.audience, null);
});

test('assistants keep the same ways to sign in as the dashboard', async t => {
  const { replies, state } = accountWith('on');
  await (await managing(t, replies)).post('/login', [['method', 'onetimepin']]);
  assert.deepEqual(
    state.apps.map(app => app.allowed_idps),
    [['code-1'], ['code-1']],
  );
});

test('refuses unsafe return addresses, and copies that cannot answer assistants', async t => {
  for (const address of [returnAddress, 'assistant://example/callback', 'https://example.com:8443/a?b=c'])
    assert.ok(isReturnAddress(address), address);
  for (const address of [
    'http://example.com/callback',
    'https://*.example.com/callback',
    'https://user:pass@example.com/',
    'https://example.com/#part',
    'javascript://example.com/%0aalert(1)',
    'data://text/html,hi',
    'example.com/callback',
    `https://example.com/${'a'.repeat(300)}`,
  ])
    assert.ok(!isReturnAddress(address), address);

  const { replies, entrances } = accountWith('off');
  const { post } = await managing(t, replies);
  const wrong = await post('/assistants', [['addresses', 'http://example.com/callback']]);
  assert.ok(wrong.stage === 'found');
  assert.match(wrong.error!, /cannot be used/);
  const many = Array.from({ length: 11 }, (_, index) => `https://example.com/${index}`).join('\n');
  const long = await post('/assistants', [['addresses', many]]);
  assert.ok(long.stage === 'found');
  assert.match(long.error!, /up to 10/);
  assert.deepEqual(entrances(), []);

  // The version it has must know what the address is for.
  const old = await managing(t, installed);
  await old.post('/assistants', [['addresses', returnAddress]]);
  assert.ok(old.fake.keys().every(key => key.startsWith('GET')));
});

test('an update keeps AI assistants as they were', async () => {
  const fake = fakeCloudflare(accountWith('on').replies);
  await runUpdate(fake);
  const form = fake.calls.find(({ key }) => key === 'PUT /workers/scripts/atoll-test')!.body as FormData;
  const { bindings } = JSON.parse(form.get('metadata') as string);
  assert.ok(bindings.some(({ type, name }: Record<string, string>) => type === 'inherit' && name === 'ACCESS_MCP_AUD'));
});
