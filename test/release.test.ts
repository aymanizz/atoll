import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { publishProblem } from '../scripts/release.ts';
import { isNewer, parseRelease } from '../shared/release.ts';
import { findUpdate, isCheckDue, manualProblem, parseCheck, readSavedCheck } from '../src/update-check.ts';
import type { Env } from '../worker/env.ts';
import { releasePath, serveRelease } from '../worker/release.ts';

const updateUrl = 'https://atoll.example.com/install';
const release = (version: string, digit: string) => ({ version, build: digit.repeat(40) });
const current = release('0.1.0', 'a');
const day = 86_400_000;

async function ask(t: TestContext, address: string | undefined, answer: (init: RequestInit) => Response) {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    asked.push(url);
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers, undefined);
    return answer(init);
  });
  const request = new Request(`https://dashboard.example.com${releasePath}`, {
    headers: { Cookie: 'private=1', 'Cf-Connecting-Ip': '192.0.2.1' },
  });
  const response = await serveRelease(request, { UPDATE_URL: address } as Env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  return { asked, result: await response.json() };
}

test('the Worker reads the newest release from the installer', async t => {
  for (const address of [updateUrl, ` ${updateUrl}/\n`]) {
    const { asked, result } = await ask(t, address, () => Response.json({ ...current, other: 'ignored' }));
    assert.deepEqual(asked, [`${updateUrl}/version.json`]);
    assert.deepEqual(result, { latest: current, updateUrl });
  }
});

test('an answer that cannot be used counts as no release', async t => {
  for (const answer of [
    () => new Response(null, { status: 302, headers: { Location: 'https://example.net/' } }),
    () => Response.json(current, { status: 404 }),
    () => new Response('<!doctype html>'),
    () => Response.json(null),
    () => Response.json({ version: 'next', build: current.build }),
    () => Response.json({ version: '0.2.0', build: '' }),
    () => new Response(`${JSON.stringify(current)}${' '.repeat(5000)}`),
    () => {
      throw new TypeError('unreachable');
    },
  ])
    assert.deepEqual((await ask(t, updateUrl, answer)).result, { latest: null, updateUrl });
});

test('a check that someone asks for skips the cached answer', async t => {
  const caching: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, { cache, cf }: RequestInit) => {
    caching.push({ cache, cf });
    return Response.json(current);
  });
  for (const query of ['', '?fresh']) {
    const request = new Request(`https://dashboard.example.com${releasePath}${query}`);
    const response = await serveRelease(request, { UPDATE_URL: updateUrl } as Env);
    assert.deepEqual(await response.json(), { latest: current, updateUrl });
  }
  assert.deepEqual(caching, [
    { cache: undefined, cf: { cacheTtl: 3600 } },
    { cache: 'no-store', cf: undefined },
  ]);
});

test('says why a check that someone asked for found no release', () => {
  assert.equal(manualProblem({ latest: current, updateUrl }), null);
  assert.equal(manualProblem({ latest: null, updateUrl }), 'failed');
  assert.equal(manualProblem({ latest: null, updateUrl: null }), 'not-set-up');
});

test('a slow installer is given up on', async t => {
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort(new DOMException('Too slow', 'TimeoutError')));
  const { result } = await ask(t, updateUrl, ({ signal }) => {
    signal!.throwIfAborted();
    return Response.json(current);
  });
  assert.deepEqual(result, { latest: null, updateUrl });
});

test('nothing is asked without a usable address, or by another method', async t => {
  for (const address of [
    undefined,
    '',
    'atoll.example.com',
    'http://atoll.example.com/install',
    'javascript:alert(1)',
    'https://user:password@atoll.example.com',
    `${updateUrl}?from=me`,
    `${updateUrl}#top`,
    `${updateUrl} https://example.net`,
  ]) {
    const { asked, result } = await ask(t, address, () => assert.fail('asked'));
    assert.deepEqual(asked, []);
    assert.deepEqual(result, { latest: null, updateUrl: null });
  }
  const post = new Request(`https://dashboard.example.com${releasePath}`, { method: 'POST' });
  assert.equal((await serveRelease(post, { UPDATE_URL: updateUrl } as Env)).status, 405);
});

test('an update is a higher version, whatever its build', () => {
  const state = (latest: typeof current | null, own = current, url: string | null = updateUrl) =>
    findUpdate(own, { latest, updateUrl: url, checkedAt: 0 }).state;
  assert.equal(state(release('0.2.0', 'b')), 'available');
  assert.equal(state(release('0.2.0', 'b'), { ...current, build: '' }), 'available');
  assert.equal(state(release('0.1.0', 'b')), 'current');
  // The installer is behind.
  assert.equal(state(current, release('0.2.0', 'b')), 'current');
  for (const unknown of [state(null), state(release('0.2.0', 'b'), current, null), findUpdate(current, null).state])
    assert.equal(unknown, 'unknown');
});

test('versions are compared as numbers', () => {
  const versions = ['0.1.0', '0.1.2', '0.1.10', '0.2.0', '0.10.0', '1.0.0'].map(version => release(version, 'a'));
  versions.forEach((one, index) => {
    versions.forEach((other, otherIndex) => {
      assert.equal(isNewer(one, other), index > otherIndex, `${one.version} and ${other.version}`);
    });
  });
});

test('a release from when dates were recorded can still be read', () => {
  assert.deepEqual(parseRelease({ ...current, date: 5 }), current);
});

test('only the commit tagged with its own version can be published', () => {
  assert.equal(publishProblem(current, ['v0.1.0'], ''), null);
  assert.equal(publishProblem(current, ['latest', 'v0.1.0'], ''), null);
  for (const tags of [[''], ['v0.2.0'], ['0.1.0']]) assert.match(publishProblem(current, tags, '')!, /tagged v0\.1\.0/);
  assert.match(publishProblem(current, ['v0.1.0'], ' M src/main.tsx')!, /changes/);
  assert.match(publishProblem({ ...current, build: '' }, ['v0.1.0'], '')!, /Git/);
});

test('only an https address becomes a link', () => {
  for (const address of ['javascript:alert(1)', 'http://atoll.example.com', '//atoll.example.com', 1, null]) {
    assert.deepEqual(parseCheck({ latest: current, updateUrl: address }), { latest: current, updateUrl: null });
  }
  assert.deepEqual(parseCheck(null), { latest: null, updateUrl: null });
});

test('asks again after a day, or as soon as this copy has been updated', () => {
  const saved = { latest: release('0.2.0', 'b'), updateUrl, checkedAt: 10 * day, version: current.version };
  const text = JSON.stringify(saved);
  assert.deepEqual(readSavedCheck(text, current), saved);
  assert.equal(isCheckDue(saved, 11 * day - 1), false);
  assert.equal(isCheckDue(saved, 11 * day), true);
  assert.equal(isCheckDue(saved, 9 * day), true);
  // An older answer must not offer a copy that this one has replaced.
  for (const [stored, own] of [
    [text, release('0.3.0', 'c')],
    [null, current],
    ['{', current],
    ['{"checkedAt":"x"}', current],
  ] as const) {
    assert.equal(readSavedCheck(stored, own), null);
  }
  assert.equal(isCheckDue(null, 0), true);
});
