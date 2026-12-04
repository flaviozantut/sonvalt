import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClockFollower, PPQ } from '../js/midiclock.js';
import { seeded } from './helpers/worklet-env.js';

function feed(f, bpm, beats, { t0 = 0, jitter = 0, rng = seeded(7) } = {}) {
  const dt = 60000 / (bpm * PPQ);
  let out = null, t = t0;
  for (let i = 0; i < beats * PPQ; i++) {
    t = t0 + i * dt;
    const r = f.tick(t + (rng() - 0.5) * 2 * jitter);
    if (r !== null) out = r;
  }
  return { out, t };
}

test('locks to a steady clock', () => {
  const f = new ClockFollower();
  assert.ok(Math.abs(feed(f, 128, 4).out - 128) < 0.05);
});

test('stays within ±0.5 BPM with 1.5 ms of jitter', () => {
  for (const bpm of [70, 120, 174]) {
    const f = new ClockFollower();
    const { out } = feed(f, bpm, 8, { jitter: 1.5 });
    assert.ok(Math.abs(out - bpm) <= 0.5, `${bpm} → ${out}`);
    assert.ok(Math.abs(f.bpm - bpm) <= 0.5);
  }
});

test('ignores a dropped pulse', () => {
  const f = new ClockFollower();
  const dt = 60000 / (120 * PPQ);
  let t = 0;
  for (let i = 0; i < 96; i++) { if (i !== 50) f.tick(t); t += dt; }
  assert.ok(Math.abs(f.bpm - 120) < 0.1);
});

test('small wobbles are not reported, real changes are', () => {
  const f = new ClockFollower();
  const a = feed(f, 120, 4);
  assert.equal(a.out, 120);
  const reports = [];
  const dt = 60000 / (120.2 * PPQ);
  for (let i = 1; i <= 96; i++) { const r = f.tick(a.t + i * dt); if (r !== null) reports.push(r); }
  assert.deepEqual(reports, []);
  const b = feed(f, 140, 4, { t0: a.t + 3000 });
  assert.ok(Math.abs(b.out - 140) < 0.1, 'restarts after a gap and follows the new tempo');
});

test('goes stale without pulses', () => {
  const f = new ClockFollower({ staleMs: 2000 });
  assert.ok(f.isStale(0));
  f.tick(1000);
  assert.ok(!f.isStale(2500));
  assert.ok(f.isStale(3500));
});
