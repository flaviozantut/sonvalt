import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARAMS, defaults, toNorm, fromNorm, SOURCES, DESTS, FX_DESTS } from '../js/params.js';

const knobs = Object.values(PARAMS).filter((d) => d.kind === 'knob');

test('defaults stay inside each parameter range', () => {
  const d = defaults();
  for (const [id, def] of Object.entries(PARAMS)) {
    const v = d[id];
    if (def.kind === 'knob') assert.ok(v >= def.min && v <= def.max, `${id}=${v}`);
    else if (def.kind === 'select') assert.ok(Number.isInteger(v) && v >= 0 && v < def.options.length, `${id}=${v}`);
    else assert.ok(v === 0 || v === 1, `${id}=${v}`);
  }
});

test('toNorm and fromNorm are inverse for every knob', () => {
  for (const def of knobs) {
    for (const n of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
      const v = fromNorm(def, n);
      assert.ok(v >= def.min - 1e-9 && v <= def.max + 1e-9, `${def.id} fromNorm(${n})=${v}`);
      const back = fromNorm(def, toNorm(def, v));
      const tol = def.step ? 1e-9 : Math.abs(def.max - def.min) * 1e-9 + 1e-12;
      assert.ok(Math.abs(back - v) <= tol, `${def.id}: ${v} → ${back}`);
    }
  }
});

test('every knob formatter returns text for its whole range', () => {
  for (const def of knobs) {
    for (const n of [0, 0.5, 1]) assert.equal(typeof def.fmt(fromNorm(def, n)), 'string', def.id);
  }
});

test('modulation ids are unique', () => {
  const ids = [...SOURCES, ...DESTS, ...FX_DESTS].map((x) => x[0]);
  assert.equal(new Set(ids).size, ids.length);
});

test('paramLabel names the section and the control', async () => {
  const { paramLabel } = await import('../js/params.js');
  assert.equal(paramLabel('a_wt'), 'Osc A WT Pos');
  assert.equal(paramLabel('f2_cut'), 'Filter 2 Cutoff');
  assert.equal(paramLabel('rev_on'), 'Reverb on/off');
  assert.equal(paramLabel('m3'), 'Macro 3');
  for (const id of Object.keys(PARAMS)) assert.ok(paramLabel(id).length > 1, id);
});
