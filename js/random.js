// Sound variations: Mutate nudges the current patch, Randomize rolls a new one inside musical
// limits. Both work in each knob's normalized (0..1, curve-aware) space and only touch the chosen
// groups; performance and utility settings (master, voice, tempo, arp/seq, macros) never change.
import { PARAMS, toNorm, fromNorm, isFx } from './params.js';

export const GROUPS = {
  osc: { label: 'Oscillators', test: (id) => /^(a|b|c|sub|n)_/.test(id) },
  filter: { label: 'Filters', test: (id) => /^f2?_/.test(id) },
  env: { label: 'Envelopes', test: (id) => /^e[1-3]_/.test(id) },
  lfo: { label: 'LFOs', test: (id) => /^l[1-4]_/.test(id) },
  fx: { label: 'Effects', test: (id) => isFx(id) && id !== 'g_bpm' },
};

// Kept as they are by every action: they define how the patch is played or are file-bound.
const LOCKED = new Set(['a_on', 'c_root', 'c_mode', 'master', 'g_bpm']);
const isLocked = (id) => LOCKED.has(id) || /^(g|v|arp|seq)_/.test(id) || /^m\d$/.test(id);

/** Seeded PRNG (mulberry32): same seed, same patch. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function paramsInGroups(groups) {
  const tests = groups.map((g) => GROUPS[g]?.test).filter(Boolean);
  return Object.keys(PARAMS).filter((id) => !isLocked(id) && tests.some((t) => t(id)));
}

const quantize = (def, v) => {
  if (def.step) v = Math.round(v / def.step) * def.step;
  return Math.max(def.min, Math.min(def.max, v));
};
const gauss = (rng) => {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

/** Returns a copy of `params` with the chosen groups nudged by `amount` (0..1). */
export function mutate(params, { amount = 0.25, groups = Object.keys(GROUPS), rng = Math.random } = {}) {
  const out = { ...params };
  for (const id of paramsInGroups(groups)) {
    const def = PARAMS[id];
    const cur = params[id] ?? def.def;
    if (def.kind === 'knob') {
      const n = Math.max(0, Math.min(1, toNorm(def, cur) + gauss(rng) * amount * 0.35));
      out[id] = quantize(def, fromNorm(def, n));
    } else if (rng() < amount * 0.25) {
      if (def.kind === 'select') out[id] = Math.floor(rng() * def.options.length);
      else if (!id.endsWith('_on') || rng() < 0.5) out[id] = cur ? 0 : 1;
    }
  }
  return applyGuards(out, groups);
}

/** Returns a copy of `params` with the chosen groups rolled anew, within musical limits. */
export function randomize(params, { groups = Object.keys(GROUPS), rng = Math.random } = {}) {
  const out = { ...params };
  for (const id of paramsInGroups(groups)) {
    const def = PARAMS[id];
    if (def.kind === 'knob') out[id] = quantize(def, fromNorm(def, rng()));
    else if (def.kind === 'select') out[id] = Math.floor(rng() * def.options.length);
    // Effects and extra sources default to off more often than on, so patches stay focused.
    else out[id] = rng() < (isFx(id) ? 0.3 : 0.5) ? 1 : 0;
  }
  return applyGuards(out, groups);
}

/** Keeps generated patches playable: audible, not clipping into mush, no endless swells. */
export function applyGuards(p, groups) {
  const has = (g) => groups.includes(g);
  const set = (id, fn) => { if (PARAMS[id]) p[id] = quantize(PARAMS[id], fn(p[id] ?? PARAMS[id].def)); };
  if (has('env')) {
    set('e1_a', (v) => Math.min(v, 0.6));     // amp attack ≤ 0.6 s
    set('e1_s', (v) => Math.max(v, 0.3));     // amp sustain ≥ 30 %
    set('e1_r', (v) => Math.min(v, 3));
  }
  if (has('filter')) set('f_cut', (v) => Math.max(v, fromNorm(PARAMS.f_cut, 0.3)));
  if (has('fx')) {
    set('rev_mix', (v) => Math.min(v, 0.5));
    set('dly_mix', (v) => Math.min(v, 0.5));
    set('dly_fb', (v) => Math.min(v, 0.7));
    set('dist_drive', (v) => Math.min(v, 0.6));
  }
  if (has('osc')) {
    set('a_level', (v) => Math.max(v, 0.4));
    const any = ['b_on', 'c_on', 'sub_on', 'n_on'].some((id) => p[id]);
    if (!any) set('a_level', (v) => Math.max(v, 0.6));
  }
  return p;
}
