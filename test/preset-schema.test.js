import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizePreset, b64Bytes, SEQ_LEN, MAX_NAME } from '../js/preset-schema.js';
import { FX_IDS } from '../js/fx.js';
import { serializeTable, serializeSample } from '../js/wavetables.js';

test('rejects things that are not presets', () => {
  for (const bad of [null, 42, 'x', [], {}, { params: [] }, { params: 'a' }]) {
    assert.throws(() => sanitizePreset(bad), /not a Sonvalt preset/);
  }
});

test('drops unknown params and clamps the rest', () => {
  const p = sanitizePreset({
    params: { nope: 1, a_wt: 7, a_unison: 3.6, f_type: 99.2, a_on: 'yes', b_on: true, a_level: NaN, a_pan: -5, __proto__: 1 },
  });
  assert.deepEqual(p.params, { a_wt: 1, a_unison: 4, f_type: 10, b_on: 1, a_pan: -1 });
});

test('matrix rows are validated and limited', () => {
  const rows = [
    { src: 'lfo1', dst: 'f_cut', amt: 3, bi: 1 },
    { src: 'evil', dst: 'f_cut', amt: 0.5 },
    { src: 'env2', dst: 'nowhere', amt: 0.5 },
    { src: 'env2', dst: 'rev_mix', amt: 'x' },
    ...Array.from({ length: 100 }, () => ({ src: 'vel', dst: 'amp', amt: 0.1 })),
  ];
  const p = sanitizePreset({ params: {}, matrix: rows });
  assert.deepEqual(p.matrix[0], { src: 'lfo1', dst: 'f_cut', amt: 1, bi: true });
  assert.deepEqual(p.matrix[1], { src: 'env2', dst: 'rev_mix', amt: 0, bi: false });
  assert.equal(p.matrix.length, 64);
});

test('names and tags are plain, bounded strings', () => {
  const evil = '<img src=x onerror="alert(1)">';
  const p = sanitizePreset({ name: evil + 'x'.repeat(200), tags: [evil, 7, 'Bass', 'Bass', 'a\u0000b', ...'cdefghijk'] , params: {} });
  assert.equal(typeof p.name, 'string');
  assert.ok(p.name.startsWith(evil), 'kept as text, escaped at render time');
  assert.equal(p.name.length, MAX_NAME);
  assert.deepEqual(p.tags.slice(0, 3), [evil.slice(0, 24), 'Bass', 'a b']);
  assert.equal(p.tags.length, 8);
  assert.equal(sanitizePreset({ params: {} }, { fallbackName: 'from file' }).name, 'from file');
});

test('lfo shapes, sequencer and fx order are repaired', () => {
  const p = sanitizePreset({
    params: {},
    lfoPoints: [[[0.5, 2], [0.2, -1], 'x'], 'bad', [[0, 0]], null],
    seq: [{ notes: [0, 0, 99, -40, 3.4, 'a'], vel: 9, gate: 0, prob: -1, ratchet: 7, slide: 1 }, 'junk'],
    fxOrder: ['rev', 'rev', 'nope', 'dly'],
  });
  assert.deepEqual(p.lfoPoints[0], [[0, 0], [1, 1]]);
  assert.deepEqual(p.lfoPoints[1], [[0, 0], [0.5, 1], [1, 0]]);
  assert.equal(p.seq.length, SEQ_LEN);
  assert.deepEqual(p.seq[0], { notes: [0, 3], vel: 1, gate: 0.05, prob: 0, ratchet: 4, slide: true });
  assert.deepEqual(p.seq[1], { notes: [], vel: 0.8, gate: null, prob: 1, ratchet: 1, slide: false });
  assert.deepEqual(p.fxOrder.slice(0, 2), ['rev', 'dly']);
  assert.deepEqual([...p.fxOrder].sort(), [...FX_IDS].sort());
});

test('tables fall back unless they are built in, embedded or already loaded', () => {
  const table = serializeTable('PWM');
  const p = sanitizePreset({
    params: {},
    tables: { a: 'Mine', b: 'Nope', c: 'Loaded' },
    customTables: { Mine: table, '<b>x</b>': { frames: 2, peak: 1, data: 'AAAA' }, PWM: table },
  }, { knownTables: (n) => n === 'Loaded' });
  assert.deepEqual(Object.keys(p.customTables), ['Mine']);
  assert.deepEqual(p.tables, { a: 'Mine', b: 'Basic Shapes', c: 'Loaded' });
});

test('embedded samples must be well-formed', () => {
  const good = serializeSample({ data: new Float32Array(480), rate: 48000, name: 'hit', root: 60 });
  assert.equal(sanitizePreset({ params: {}, sample: good }).sample.data, good.data);
  assert.equal(sanitizePreset({ params: {}, sample: { ...good, rate: 5 } }).sample, undefined);
  assert.equal(sanitizePreset({ params: {}, sample: { ...good, data: 'not base64!' } }).sample, undefined);
  assert.equal(sanitizePreset({ params: {}, sample: { ...good, root: 500 } }).sample.root, 96);
});

test('b64Bytes measures decoded size and rejects garbage', () => {
  assert.equal(b64Bytes('AAAA'), 3);
  assert.equal(b64Bytes('AAA='), 2);
  assert.equal(b64Bytes('AA=='), 1);
  assert.equal(b64Bytes('AAA'), -1);
  assert.equal(b64Bytes('A$AA'), -1);
  assert.equal(b64Bytes(12), -1);
});
