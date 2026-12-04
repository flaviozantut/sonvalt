import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav, decodeWav, trimSilence, toMono, joinChunks, peakDb } from '../js/wav.js';
import { seeded } from './helpers/worklet-env.js';

const sine = (n, amp = 0.5) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin(i * 0.05));

test('RIFF header describes the data', () => {
  const L = sine(1001), R = sine(1001, 0.25);
  const b = encodeWav({ channels: [L, R], sampleRate: 44100, bitDepth: 24 });
  const v = new DataView(b.buffer);
  const tag = (o) => String.fromCharCode(...b.subarray(o, o + 4));
  assert.equal(tag(0), 'RIFF');
  assert.equal(tag(8), 'WAVE');
  assert.equal(v.getUint32(4, true), b.length - 8);
  assert.equal(v.getUint16(20, true), 1, 'PCM');
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(24, true), 44100);
  assert.equal(v.getUint32(28, true), 44100 * 2 * 3);
  assert.equal(v.getUint16(32, true), 6);
  assert.equal(v.getUint16(34, true), 24);
  assert.equal(v.getUint32(40, true), 1001 * 6);
  assert.equal(b.length % 2, 0, 'chunks are word-aligned');
});

for (const bitDepth of [16, 24]) {
  test(`${bitDepth}-bit round trip`, () => {
    const L = sine(4800), R = sine(4800, -0.9);
    const back = decodeWav(encodeWav({ channels: [L, R], sampleRate: 48000, bitDepth, rng: seeded(1) }));
    assert.equal(back.sampleRate, 48000);
    assert.equal(back.bitDepth, bitDepth);
    const tol = bitDepth === 16 ? 2.5 / 32768 : 1.5 / 8388608;
    for (let i = 0; i < L.length; i++) {
      assert.ok(Math.abs(back.channels[0][i] - L[i]) <= tol);
      assert.ok(Math.abs(back.channels[1][i] - R[i]) <= tol);
    }
  });
}

test('clips instead of wrapping around', () => {
  const back = decodeWav(encodeWav({ channels: [Float32Array.of(2, -2, 1, -1)], sampleRate: 8000, bitDepth: 24 }));
  assert.ok(back.channels[0][0] > 0.999 && back.channels[0][1] < -0.999);
});

test('trimSilence keeps the sound plus a margin', () => {
  const n = 48000, x = new Float32Array(n);
  x.fill(0.5, 10000, 20000);
  const [t] = trimSilence([x], { sampleRate: 48000, marginMs: 5 });
  assert.equal(t.length, 10000 + 2 * 240);
  assert.equal(trimSilence([new Float32Array(100)])[0].length, 0);
});

test('helpers', () => {
  assert.deepEqual([...toMono([Float32Array.of(1, 0), Float32Array.of(0, 1)])], [0.5, 0.5]);
  const [L, R] = joinChunks([[Float32Array.of(1, 2), Float32Array.of(3, 4)], [Float32Array.of(5), Float32Array.of(6)]]);
  assert.deepEqual([...L], [1, 2, 5]);
  assert.deepEqual([...R], [3, 4, 6]);
  assert.ok(Math.abs(peakDb([Float32Array.of(0.5)]) + 6.0206) < 1e-3);
});
