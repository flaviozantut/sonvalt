import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fft, TSIZE, MIPS, getTable, getFrames, serializeTable, loadSerializedTable,
  serializeSample, deserializeSample, TABLE_NAMES,
} from '../js/wavetables.js';

test('fft followed by the inverse transform restores the signal', () => {
  const n = 1024;
  const x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + 0.3 * Math.cos(i * 1.91));
  const re = Float64Array.from(x), im = new Float64Array(n);
  fft(re, im, false);
  fft(re, im, true);
  for (let i = 0; i < n; i++) assert.ok(Math.abs(re[i] / n - x[i]) < 1e-9, `sample ${i}`);
});

test('every built-in table has finite, normalized mipmaps', () => {
  for (const name of TABLE_NAMES) {
    const t = getTable(name);
    assert.equal(t.data.length, t.frames * MIPS * TSIZE, name);
    let peak = 0;
    for (let i = 0; i < t.frames * TSIZE; i++) {
      assert.ok(Number.isFinite(t.data[i]), `${name} sample ${i}`);
      peak = Math.max(peak, Math.abs(t.data[i]));
    }
    assert.ok(peak > 0.5 && peak <= 1.0001, `${name} level-0 peak ${peak}`);
  }
});

test('table serialization round-trips within Int16 precision', () => {
  const src = getFrames('Glass');
  const obj = serializeTable('Glass');
  assert.equal(obj.frames, src.frames);
  assert.ok(loadSerializedTable('Glass copy', obj));
  const back = getFrames('Glass copy');
  let maxErr = 0;
  for (let i = 0; i < src.data.length; i++) maxErr = Math.max(maxErr, Math.abs(back.data[i] - src.data[i]));
  assert.ok(maxErr < 2e-3, `max error ${maxErr}`);
});

test('sample serialization round-trips within Int16 precision', () => {
  const data = Float32Array.from({ length: 4801 }, (_, i) => 0.6 * Math.sin(i * 0.05));
  const back = deserializeSample(serializeSample({ data, rate: 48000, name: 'x', root: 60 }));
  assert.equal(back.rate, 48000);
  assert.equal(back.root, 60);
  assert.equal(back.data.length, data.length);
  for (let i = 0; i < data.length; i++) assert.ok(Math.abs(back.data[i] - data[i]) <= 0.6 / 32767 + 1e-7);
});
