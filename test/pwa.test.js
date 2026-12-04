import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installPlatform, installUi } from '../js/pwa.js';

const APPLE = 'Apple Computer, Inc.';
const GOOGLE = 'Google Inc.';
const UA = {
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36',
  firefoxMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/147.0.7727.102 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
};
const nav = (userAgent, vendor, maxTouchPoints = 0) => ({ userAgent, vendor, maxTouchPoints });
const PLATFORMS = ['ios', 'safari', 'other'];

test('installPlatform finds Safari on the Mac and iOS devices', () => {
  assert.equal(installPlatform(nav(UA.safariMac, APPLE)), 'safari');
  assert.equal(installPlatform(nav(UA.iphone, APPLE, 5)), 'ios');
  assert.equal(installPlatform(nav(UA.chromeIphone, APPLE, 5)), 'ios');
  // iPadOS Safari asks for desktop sites with a Mac user agent; touch support gives it away.
  assert.equal(installPlatform(nav(UA.safariMac, APPLE, 5)), 'ios');
});

test('installPlatform leaves Chromium, Firefox and unknown browsers to their own menu', () => {
  assert.equal(installPlatform(nav(UA.chromeMac, GOOGLE)), 'other'); // Chrome, Edge, Arc, Dia
  assert.equal(installPlatform(nav(UA.firefoxMac, '')), 'other');
  assert.equal(installPlatform(nav(UA.android, GOOGLE, 5)), 'other');
  assert.equal(installPlatform({}), 'other');
  assert.equal(installPlatform(undefined), 'other');
});

test('the Install button shows only while an install prompt is waiting', () => {
  for (const platform of PLATFORMS) {
    assert.equal(installUi({ platform }).button, false, platform);
    assert.equal(installUi({ platform, canPrompt: true }).button, true, platform);
  }
  assert.equal(installUi({ canPrompt: true, standalone: true }).button, false);
  assert.equal(installUi({ canPrompt: true, installed: true }).button, false);
});

test('without a prompt, the hint names where the browser installs apps', () => {
  assert.match(installUi({ platform: 'safari' }).hint, /File → Add to Dock/);
  assert.match(installUi({ platform: 'ios' }).hint, /Share → Add to Home Screen/);
  assert.match(installUi({ platform: 'other' }).hint, /browser menu/);
  assert.equal(installUi({ platform: 'unknown' }).hint, installUi({ platform: 'other' }).hint);
  assert.equal(installUi().hint, installUi({ platform: 'other' }).hint);
  for (const platform of PLATFORMS) assert.doesNotMatch(installUi({ platform }).hint, /from here/, platform);
});

test('the installed states win over a waiting prompt', () => {
  assert.equal(installUi({ standalone: true, canPrompt: true, platform: 'safari' }).hint, 'Running as an installed app.');
  assert.match(installUi({ installed: true, canPrompt: true }).hint, /^Installed/);
  assert.match(installUi({ canPrompt: true, platform: 'safari' }).hint, /from here/);
});
