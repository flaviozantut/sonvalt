import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACTORY } from '../js/presets.js';
import { PARAMS, SOURCES, ALL_DESTS } from '../js/params.js';
import { TABLE_NAMES } from '../js/wavetables.js';
import { TAGS } from '../js/browser.js';
import { sanitizePreset } from '../js/preset-schema.js';

const SRC = new Set(SOURCES.map((x) => x[0]));
const DST = new Set(ALL_DESTS.map((x) => x[0]));

test('factory preset names are unique', () => {
  const names = FACTORY.map((p) => p.name);
  assert.equal(new Set(names).size, names.length);
});

for (const p of FACTORY) {
  test(`factory preset "${p.name}" only references things that exist`, () => {
    assert.ok(p.tags?.length && TAGS.includes(p.tags[0]), `category tag ${p.tags?.[0]}`);
    for (const [id, v] of Object.entries(p.params)) {
      const def = PARAMS[id];
      assert.ok(def, `unknown param ${id}`);
      if (def.kind === 'knob') assert.ok(v >= def.min && v <= def.max, `${id}=${v} outside ${def.min}..${def.max}`);
      if (def.kind === 'select') assert.ok(v >= 0 && v < def.options.length, `${id}=${v}`);
    }
    for (const name of Object.values(p.tables || {})) assert.ok(TABLE_NAMES.includes(name), `table ${name}`);
    for (const r of p.matrix || []) {
      assert.ok(SRC.has(r.src), `source ${r.src}`);
      assert.ok(DST.has(r.dst), `destination ${r.dst}`);
      assert.ok(r.amt >= -1 && r.amt <= 1, `amount ${r.amt}`);
    }
    if (p.seq) assert.equal(p.seq.length, 32);
  });
}

test('sanitizing a factory preset keeps its sound', () => {
  for (const p of FACTORY) {
    const s = sanitizePreset(p);
    assert.equal(s.name, p.name);
    assert.deepEqual(s.params, p.params, p.name);
    assert.deepEqual(s.matrix.map(({ src, dst, amt }) => ({ src, dst, amt })), (p.matrix || []).map(({ src, dst, amt }) => ({ src, dst, amt })), p.name);
    for (const o of ['a', 'b', 'c']) assert.equal(s.tables[o], p.tables?.[o] || 'Basic Shapes', `${p.name} table ${o}`);
    if (p.seq) p.seq.forEach((st, i) => {
      assert.deepEqual(s.seq[i].notes, st.notes, `${p.name} step ${i}`);
      assert.equal(s.seq[i].vel, st.vel, `${p.name} step ${i}`);
    });
  }
});
