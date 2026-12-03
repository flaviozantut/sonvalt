import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mutate, randomize, mulberry32, paramsInGroups, GROUPS } from '../js/random.js';
import { PARAMS, defaults, fromNorm } from '../js/params.js';

const inRange = (p) => {
  for (const [id, v] of Object.entries(p)) {
    const def = PARAMS[id];
    assert.ok(Number.isFinite(v), `${id} is ${v}`);
    if (def.kind === 'knob') {
      assert.ok(v >= def.min && v <= def.max, `${id}=${v} outside ${def.min}..${def.max}`);
      if (def.step) assert.ok(Math.abs(v / def.step - Math.round(v / def.step)) < 1e-9 || v === def.min || v === def.max, `${id}=${v} off step ${def.step}`);
    } else if (def.kind === 'select') assert.ok(Number.isInteger(v) && v >= 0 && v < def.options.length, `${id}=${v}`);
    else assert.ok(v === 0 || v === 1, `${id}=${v}`);
  }
};

test('randomize and mutate stay inside every range and step', () => {
  for (let seed = 1; seed <= 40; seed++) {
    inRange(randomize(defaults(), { rng: mulberry32(seed) }));
    inRange(mutate(defaults(), { amount: 1, rng: mulberry32(seed) }));
  }
});

test('same seed, same patch', () => {
  assert.deepEqual(randomize(defaults(), { rng: mulberry32(9) }), randomize(defaults(), { rng: mulberry32(9) }));
  assert.notDeepEqual(randomize(defaults(), { rng: mulberry32(9) }), randomize(defaults(), { rng: mulberry32(10) }));
});

test('groups that are not selected, and locked params, never change', () => {
  const base = defaults();
  for (let seed = 1; seed <= 20; seed++) {
    const p = randomize(base, { groups: ['filter'], rng: mulberry32(seed) });
    for (const id of Object.keys(PARAMS)) {
      if (GROUPS.filter.test(id)) continue;
      assert.equal(p[id], base[id], `${id} changed`);
    }
  }
  const all = paramsInGroups(Object.keys(GROUPS));
  for (const id of ['master', 'g_bpm', 'v_poly', 'arp_mode', 'seq_steps', 'm1', 'c_root', 'a_on']) assert.ok(!all.includes(id), id);
});

test('mutate amount scales the change', () => {
  const base = defaults();
  const dist = (a) => {
    let d = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const p = mutate(base, { amount: a, groups: ['filter', 'env'], rng: mulberry32(seed) });
      for (const id of paramsInGroups(['filter', 'env'])) if (PARAMS[id].kind === 'knob') d += Math.abs(p[id] - base[id]) / (PARAMS[id].max - PARAMS[id].min);
    }
    return d;
  };
  assert.ok(dist(0.05) < dist(0.5));
  assert.deepEqual(mutate(base, { amount: 0, rng: mulberry32(1) }), { ...base, ...mutate(base, { amount: 0, rng: mulberry32(1) }) });
});

test('musical guards hold on random patches', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const p = randomize(defaults(), { rng: mulberry32(seed) });
    assert.ok(p.e1_a <= 0.6, `attack ${p.e1_a}`);
    assert.ok(p.e1_s >= 0.3, `sustain ${p.e1_s}`);
    assert.ok(p.rev_mix <= 0.5 && p.dly_mix <= 0.5);
    assert.ok(p.dist_drive <= 0.6);
    assert.ok(p.f_cut >= fromNorm(PARAMS.f_cut, 0.3) - 1e-9);
  }
});
