import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const shell = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('the service worker caches every app file', () => {
  const expected = [
    'index.html', 'manifest.webmanifest', 'css/style.css', 'icons/icon-192.png', 'icons/icon-512.png',
    ...readdirSync(new URL('js/', root)).map((f) => 'js/' + f),
  ];
  for (const f of expected) assert.ok(shell.includes(f), `${f} missing from SHELL in sw.js`);
});

test('every SHELL entry exists', () => {
  for (const f of shell) if (f !== './') assert.ok(existsSync(new URL(f, root)), `${f} listed in sw.js but not found`);
});
