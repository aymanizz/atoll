import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { privacyProblems, readAccessApps, signedOutView, type AccessApp } from '../scripts/access.ts';
import { buildEnvironment, configFor, parseSettings } from '../scripts/deployment.ts';

const hostname = 'demo.example.com';
const owner = { name: 'Owner', decision: 'allow', include: [{ email: { email: 'owner@example.com' } }] };
const app: AccessApp = { name: 'Demo', type: 'self_hosted', domain: hostname, policies: [owner] };
const base = { name: 'atoll', main: 'worker/index.ts', workers_dev: true, routes: ['old.example.com/*'] };

test('the example settings are valid', async () => {
  const settings = parseSettings(JSON.parse(await readFile('deployment.example.json', 'utf8')));
  assert.deepEqual(buildEnvironment(settings), {
    DEMO_SITE_URL: 'https://atoll-site.example.com',
    SITE_DEMO_URL: 'https://atoll-demo.example.com',
    SITE_REPO_URL: 'https://github.com/example/atoll',
    SITE_SUPPORT_URL: 'https://ko-fi.com/example',
  });
  assert.deepEqual(buildEnvironment({}), {});
});

test('rejects settings that are misspelt or unsafe', () => {
  for (const settings of [
    [],
    { dashbord: { hostname } },
    { accountId: 'abc' },
    { demo: { hostname: 'https://demo.example.com' } },
    { demo: { hostname: '*.example.com' } },
    { demo: { hostname, public: 'false' } },
    { dashboard: { hostname, public: true } },
    { site: { hostname, supportUrl: 'http://ko-fi.com/example' } },
    { demo: { hostname }, site: { hostname } },
  ]) {
    assert.throws(() => parseSettings(settings), /deployment\.json/, JSON.stringify(settings));
  }
});

test('a custom domain replaces every other address', () => {
  assert.deepEqual(configFor('dashboard', base, 'fin.example.com'), {
    name: 'atoll',
    main: 'worker/index.ts',
    workers_dev: false,
    preview_urls: false,
    routes: [{ pattern: 'fin.example.com', custom_domain: true }],
    vars: { ACCESS_HOSTNAME: 'fin.example.com' },
  });
  assert.equal(configFor('demo', base, hostname).vars, undefined);
});

test('an earlier deployment can keep its own Worker', () => {
  assert.equal(configFor('dashboard', base, 'fin.example.com', 'earlier').name, 'earlier');
  assert.equal(parseSettings({ dashboard: { hostname, workerName: 'earlier' } }).dashboard?.workerName, 'earlier');
  assert.throws(() => parseSettings({ dashboard: { hostname, workerName: 'Not a name' } }), /workerName/);
  assert.throws(() => parseSettings({ demo: { hostname, workerName: 'earlier' } }), /not a setting/);
});

test('a workers.dev address must match the Worker name', () => {
  const config = configFor('dashboard', base, 'atoll.example.workers.dev');
  assert.equal(config.workers_dev, true);
  assert.equal(config.routes, undefined);
  assert.throws(() => configFor('dashboard', base, 'other.example.workers.dev'), /start with the Worker name/);
});

// This repeats the configuration on purpose. Cloudflare ties stored data to these names, so a rename would start empty.
test('configuration guard: existing dashboards keep their stored data', async () => {
  const { name, migrations } = JSON.parse(await readFile('wrangler.jsonc', 'utf8'));
  assert.equal(name, 'atoll');
  // Later migrations may be added, but the first must stay as it was deployed.
  assert.deepEqual(migrations[0], { tag: 'monzo-v1', new_sqlite_classes: ['MonzoStore'] });
});

test('accepts a hostname that only named people can open', () => {
  assert.deepEqual(privacyProblems([app], hostname), []);
  const byDestination = { ...app, domain: undefined, destinations: [{ type: 'public', uri: `${hostname}/*` }] };
  assert.deepEqual(privacyProblems([byDestination], hostname), []);
  const unrelated = { ...app, domain: 'www.example.com', policies: [{ decision: 'bypass' }] };
  assert.deepEqual(privacyProblems([app, unrelated], hostname), []);
});

test('refuses a hostname that Access does not keep private', () => {
  const withPolicy = (policy: object) => [{ ...app, policies: [owner, policy] }];
  for (const apps of [
    [],
    [{ ...app, domain: 'other.example.com' }],
    [{ ...app, domain: `${hostname}/admin` }],
    [{ ...app, type: 'bookmark' }],
    [{ ...app, policies: [] }],
    withPolicy({ decision: 'bypass', include: [{ everyone: {} }] }),
    withPolicy({ decision: 'allow', include: [{ everyone: {} }] }),
    withPolicy({ decision: 'allow', include: [{ email: { email: 'a@example.com' } }, { everyone: {} }] }),
    withPolicy({ decision: 'allow', include: [{ login_method: { id: 'x' } }] }),
    withPolicy({ decision: 'non_identity', include: [{ any_valid_service_token: {} }] }),
    withPolicy({ decision: 'allow', include: [] }),
    withPolicy({ decision: 'allow' }),
    [app, { ...app, domain: `${hostname}/open`, policies: [{ decision: 'bypass', include: [{ everyone: {} }] }] }],
    [{ ...app, destinations: [{ type: 'public', uri: hostname, overrides: [{ path_pattern: '/*' }] }] }],
  ]) {
    assert.notEqual(privacyProblems(apps, hostname).length, 0, JSON.stringify(apps));
  }
});

test('reads every page of Access applications and stops on an error', async () => {
  const urls: string[] = [];
  const pages = (async (url: string) => {
    urls.push(url);
    return Response.json({ result: [app], result_info: { total_pages: 2 } });
  }) as unknown as typeof fetch;
  assert.equal((await readAccessApps('account', 'token', pages)).length, 2);
  assert.match(urls[1], /page=2$/);

  const refused = (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
  await assert.rejects(readAccessApps('account', 'token', refused), /HTTP 403/);
});

test('recognises the Access sign-in page', async () => {
  const view = (status: number, location?: string) =>
    signedOutView(
      hostname,
      (async () => new Response(null, { status, headers: location ? { location } : {} })) as unknown as typeof fetch,
    );
  assert.equal(await view(302, 'https://example.cloudflareaccess.com/cdn-cgi/access/login'), 'sign-in');
  assert.equal(await view(200), 'public');
  assert.equal(await view(302, 'https://www.example.com/'), 'not ready');
  assert.equal(await view(522), 'not ready');
});

test('only the version file and the exact address for Monzo may be public on a private site', () => {
  const everyone = { name: 'Everyone', decision: 'bypass', include: [{ everyone: {} }] };
  const open = (domain: string, more: Partial<AccessApp> = {}): AccessApp => ({
    name: 'Open',
    type: 'self_hosted',
    domain,
    policies: [everyone],
    ...more,
  });
  const file = `${hostname}/install/version.json`;
  assert.deepEqual(privacyProblems([app, open(file)], hostname), []);
  const hook = `${hostname}/hook/${'a1'.repeat(32)}`;
  assert.deepEqual(privacyProblems([app, open(hook)], hostname), []);
  assert.equal(privacyProblems([open(file)], hostname).length, 1);
  for (const wider of [
    open(`${hostname}/install`),
    open(`${hostname}/install/*`),
    open(`${file}*`),
    open(`${hostname}/hook/*`),
    open(`${hostname}/hook/short`),
    open(`${hook}*`),
    open(`${hook}/more`),
    open(file, { self_hosted_domains: [file, hostname] }),
  ])
    assert.notEqual(privacyProblems([app, wider], hostname).length, 0);
});
