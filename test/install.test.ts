import assert from 'node:assert/strict';
import test from 'node:test';
import { findInstallMethod } from '../src/install.ts';

const webkit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const browser = (userAgent: string, maxTouchPoints = 0) => ({ userAgent, maxTouchPoints });

const safari = browser(`${mac} ${webkit} Version/18.1 Safari/605.1.15`);
const oldSafari = browser(`${mac} ${webkit} Version/16.6 Safari/605.1.15`);
const ipad = browser(safari.userAgent, 5);
const iphone = browser(
  `Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) ${webkit} Version/18.1 Mobile/15E148 Safari/604.1`,
  5,
);
const chrome = browser(`${mac} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36`);
const firefox = browser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0');
const android = browser(
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  5,
);

test('the install popup appears only where the dashboard can be installed', () => {
  assert.equal(findInstallMethod(chrome, true), 'prompt');
  assert.equal(findInstallMethod(android, true), 'prompt');
  // Until the browser offers, it is already installed or cannot be.
  assert.equal(findInstallMethod(chrome, false), null);
  assert.equal(findInstallMethod(firefox, false), null);
  assert.equal(findInstallMethod(oldSafari, false), null);
  assert.equal(findInstallMethod(safari, false), 'file-menu');
  assert.equal(findInstallMethod(iphone, false), 'share-menu');
  assert.equal(findInstallMethod(ipad, false), 'share-menu');
});
