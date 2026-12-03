import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScl, parseKbm, buildFreqTable, noteHzFrom, edoScl, tet12 } from '../js/tuning.js';

const close = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

test('without a scale the table is 12-TET', () => {
  const t = buildFreqTable();
  for (let n = 0; n < 128; n++) assert.ok(close(t[n], 440 * Math.pow(2, (n - 69) / 12)), `note ${n}`);
});

test('12-EDO .scl reproduces 12-TET', () => {
  const t = buildFreqTable(parseScl(edoScl(12)));
  for (let n = 0; n < 128; n++) assert.ok(close(t[n], tet12(n), 1e-9), `note ${n}: ${t[n]}`);
});

test('19-EDO steps are 1200/19 cents apart and A4 stays 440 Hz', () => {
  const t = buildFreqTable(parseScl(edoScl(19)));
  assert.ok(close(t[69], 440));
  for (let n = 1; n < 128; n++) assert.ok(Math.abs(1200 * Math.log2(t[n] / t[n - 1]) - 1200 / 19) < 1e-4);
});

test('parses ratios, cents, comments and descriptions', () => {
  const s = parseScl(`! just.scl
!
Just intonation
 7
!
 9/8
 5/4
 4/3
 3/2
 5/3
 15/8
 2/1 ! octave
`);
  assert.equal(s.description, 'Just intonation');
  assert.equal(s.cents.length, 7);
  assert.ok(close(s.cents[3], 1200 * Math.log2(1.5)));
  assert.ok(close(s.cents[6], 1200));
  assert.ok(close(parseScl('x\n2\n100.0\n1200.\n').cents[0], 100));
});

test('rejects malformed scales', () => {
  assert.throws(() => parseScl('only a description'), /too short/);
  assert.throws(() => parseScl('d\n3\n100.\n200.\n'), /2 of 3/);
  assert.throws(() => parseScl('d\n1\nabc\n'), /bad ratio/);
  assert.throws(() => parseScl('d\n1\n0/2\n'), /bad ratio/);
  assert.throws(() => parseScl('d\n0\n'), /count/);
});

test('kbm: white keys only, with unmapped black keys and a custom reference', () => {
  // 7-note just major scale mapped to the white keys; black keys silent. C4 = 261.6256 Hz.
  const scl = parseScl('just\n7\n9/8\n5/4\n4/3\n3/2\n5/3\n15/8\n2/1\n');
  const kbm = parseKbm(`! whites.kbm
12
0
127
60
60
261.6256
7
0
x
1
x
2
3
x
4
x
5
x
6
`);
  assert.deepEqual(kbm.map, [0, null, 1, null, 2, 3, null, 4, null, 5, null, 6]);
  const t = buildFreqTable(scl, kbm);
  assert.ok(close(t[60], 261.6256));
  assert.ok(close(t[67], 261.6256 * 1.5), 'G = 3/2');
  assert.ok(close(t[72], 261.6256 * 2), 'next C = octave');
  assert.ok(close(t[48], 261.6256 / 2), 'previous C');
  assert.ok(Number.isNaN(t[61]), 'C# is unmapped');
});

test('kbm key range leaves notes outside it unmapped', () => {
  const kbm = parseKbm('0\n36\n96\n60\n69\n440.0\n0\n');
  const t = buildFreqTable(parseScl(edoScl(12)), kbm);
  assert.ok(Number.isNaN(t[35]) && Number.isNaN(t[97]));
  assert.ok(close(t[69], 440));
});

test('fractional notes interpolate in log frequency and skip unmapped neighbours', () => {
  const t = buildFreqTable();
  assert.ok(close(noteHzFrom(t, 69.5), tet12(69.5), 1e-9));
  assert.ok(close(noteHzFrom(t, -1), tet12(-1), 1e-9));
  assert.ok(close(noteHzFrom(t, 130), tet12(130), 1e-9));
  const gap = Float64Array.from(t);
  gap[70] = NaN;
  assert.equal(noteHzFrom(gap, 69.5), gap[69]);
});
