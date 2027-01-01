import assert from 'node:assert/strict';
import test from 'node:test';
import { logoAddress } from '../shared/logo.ts';
import { serveLogo } from '../worker/logo.ts';

const logo = 'https://logos.example.com/shop.png?size=large&v=2';
const ask = (address: string, site = 'same-origin', method = 'GET') =>
  serveLogo(
    new Request(`https://dashboard.example.com${logoAddress(address)}`, {
      method,
      headers: { 'Sec-Fetch-Site': site, Cookie: 'CF_Authorization=secret' },
    }),
  );

test('passes on a logo for the browser to keep, without the visitor’s headers', async t => {
  const fetched = t.mock.method(globalThis, 'fetch', async (address: string, options: RequestInit) => {
    assert.equal(address, logo);
    assert.equal(options.headers, undefined);
    return new Response('pixels', { headers: { 'Content-Type': 'image/png', 'Set-Cookie': 'track=1' } });
  });
  const response = await ask(logo);
  assert.equal(await response.text(), 'pixels');
  assert.equal(response.headers.get('Content-Type'), 'image/png');
  assert.equal(response.headers.get('Cache-Control'), 'private, max-age=2592000');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Set-Cookie'), null);
  assert.equal(fetched.mock.callCount(), 1);
});

test('refuses other sites, methods and insecure addresses without fetching', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('fetched'));
  assert.equal((await ask(logo, 'cross-site')).status, 403);
  assert.equal((await ask(logo, 'none')).status, 403);
  assert.equal((await ask(logo, 'same-origin', 'POST')).status, 405);
  for (const address of ['', 'shop.png', 'http://logos.example.com/shop.png', 'data:image/png,a']) {
    assert.equal((await ask(address)).status, 400);
  }
});

test('does not pass on anything but an image, or keep a failure', async t => {
  let answer = async () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } });
  t.mock.method(globalThis, 'fetch', () => answer());
  assert.equal((await ask(logo)).status, 404);
  answer = async () => new Response('missing', { status: 500, headers: { 'Content-Type': 'image/png' } });
  assert.equal((await ask(logo)).status, 404);
  answer = () => Promise.reject(new Error('timeout'));
  const response = await ask(logo);
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
});
