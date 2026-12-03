import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compactPreset, encodeShare, decodeShare, SHARE_PREFIX, MAX_SHARE_JSON } from '../js/share.js';
import { FACTORY } from '../js/presets.js';
import { defaults } from '../js/params.js';
import { defaultLfoPoints } from '../js/preset-schema.js';
import { FX_IDS } from '../js/fx.js';

const ctx = { defaults: defaults(), defaultLfo: defaultLfoPoints(), fxOrder: FX_IDS };

async function deflate(text) {
  const s = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const b = new Uint8Array(await new Response(s).arrayBuffer());
  return SHARE_PREFIX + Buffer.from(b).toString('base64url');
}

test('every factory preset survives a link round trip', async () => {
  for (const p of FACTORY) {
    const { data, dropped } = compactPreset(p, ctx);
    assert.deepEqual(dropped, []);
    const hash = await encodeShare(data);
    assert.match(hash, /^#p=[A-Za-z0-9_-]+$/);
    assert.ok(hash.length < 4000, `${p.name} link is ${hash.length} chars`);
    const back = await decodeShare(hash);
    assert.equal(back.name, p.name);
    const full = { ...defaults(), ...back.params };
    for (const [k, v] of Object.entries(p.params)) assert.equal(full[k], v, `${p.name} ${k}`);
    assert.deepEqual(back.matrix.map(({ src, dst, amt }) => ({ src, dst, amt })), (p.matrix || []).map(({ src, dst, amt }) => ({ src, dst, amt })));
    if (p.seq) p.seq.forEach((st, i) => assert.deepEqual(back.seq[i].notes, st.notes));
  }
});

test('custom wavetables and samples are reported, not embedded', () => {
  const p = { name: 'x', params: {}, tables: { a: 'Mine', b: 'PWM' }, customTables: { Mine: {} }, sample: { name: 'kick' } };
  const { data, dropped } = compactPreset(p, ctx);
  assert.deepEqual(dropped, ['wavetable "Mine"', 'sample "kick"']);
  assert.deepEqual(data.tables, { b: 'PWM' });
  assert.equal(data.customTables, undefined);
  assert.equal(data.sample, undefined);
});

test('rejects malformed links', async () => {
  await assert.rejects(decodeShare('#x=abc'), /not a preset link/);
  await assert.rejects(decodeShare('#p=@@@'), /invalid link/);
  await assert.rejects(decodeShare('#p=AAAA'), /corrupted/);
  await assert.rejects(decodeShare(await deflate('{"name":"no params"}')), /not a Sonvalt preset/);
  await assert.rejects(decodeShare(await deflate('not json')), /corrupted/);
});

test('rejects a link that expands past the size limit', async () => {
  const bomb = await deflate(JSON.stringify({ params: {}, name: 'x'.repeat(MAX_SHARE_JSON * 4) }));
  assert.ok(bomb.length < 2000, 'tiny link');
  await assert.rejects(decodeShare(bomb), /too large/);
});

test('names from links are sanitized', async () => {
  const hash = await deflate(JSON.stringify({ name: '<img src=x onerror=alert(1)>', params: { a_wt: 99, evil: 1 }, customTables: { a: 1 } }));
  const p = await decodeShare(hash);
  assert.equal(p.name, '<img src=x onerror=alert(1)>');
  assert.deepEqual(p.params, { a_wt: 1 });
  assert.equal(p.customTables, undefined);
});
