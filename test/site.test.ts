import assert from 'node:assert/strict';
import test from 'node:test';
import { commonHeaders, headersFile, webAddress } from '../site/build-settings.ts';
import { renderLanding, renderMissing } from '../site/render.ts';

const demo = 'https://demo.example.com';
const repository = 'https://github.com/example/atoll';
const support = 'https://ko-fi.com/example';
const installer = 'https://example.com/install';
const base = { demo: null, repository: null, installer, support: null };

test('the page offers the installer, whatever else is set', () => {
  for (const settings of [base, { ...base, demo, repository, support }]) {
    assert.ok(renderLanding(settings).includes(`href="${installer}"`));
  }
});

test('the demo, source and tips appear only when they are set', () => {
  const page = renderLanding({ ...base, demo, repository, support });
  assert.ok(page.includes(`href="${demo}"`));
  assert.ok(page.includes(`href="${repository}"`));
  assert.match(page, /href="https:\/\/ko-fi\.com\/example"[^>]*><img [^>]*alt="Tip on Ko-fi"/);
  const bare = renderLanding(base);
  assert.doesNotMatch(bare, /Try the demo|>GitHub<|id="tip"/);
});

test('the pages are plain HTML, without scripts or parts that need them', () => {
  for (const page of [renderLanding({ ...base, demo, repository, support }), renderMissing()]) {
    assert.doesNotMatch(page, /<script|<button|data-reactroot|undefined|\[object/);
  }
});

test('links within the page lead somewhere', () => {
  const page = renderLanding(base);
  for (const [, id] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(page.includes(`id="${id}"`), id);
});

test('addresses in the page are escaped', () => {
  const page = renderLanding({ ...base, demo: 'https://demo.example.com/?a=1&b="><script>' });
  assert.ok(!page.includes('<script>'));
});

test('build settings are optional and must be https addresses', () => {
  assert.equal(webAddress('NAME', {}), null);
  assert.equal(webAddress('NAME', { NAME: ' ' }), null);
  assert.equal(webAddress('NAME', { NAME: demo }), demo);
  for (const value of ['http://example.com', 'javascript:alert(1)', 'example.com', 'https://user:pass@example.com']) {
    assert.throws(() => webAddress('NAME', { NAME: value }), /NAME must be/);
  }
});

test('narrower header rules replace the ones for every path', () => {
  const file = headersFile({ ...commonHeaders, A: '1' }, { '/x/*': { A: '2' } });
  assert.ok(file.startsWith('/*\n  Referrer-Policy: no-referrer\n'));
  assert.ok(file.endsWith('/x/*\n  ! A\n  A: 2\n'));
});
