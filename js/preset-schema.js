// Preset validation. Everything that comes from outside the app (file import, shared link,
// browser storage) goes through sanitizePreset() before it touches the app state: unknown keys
// are dropped, numbers are clamped to their parameter ranges and strings are length-limited.
import { PARAMS, SOURCES, ALL_DESTS } from './params.js';
import { FX_IDS } from './fx.js';
import { TABLE_NAMES, TSIZE } from './wavetables.js';
import { SEQ_LOW, SEQ_HIGH } from './seq.js';

export const PRESET_VERSION = 2;
export const SEQ_LEN = 32;
export const MAX_MATRIX_ROWS = 64;
export const MAX_LFO_POINTS = 64;
export const MAX_NAME = 64;
export const MAX_TAGS = 8;
export const MAX_TAG_LEN = 24;
export const MAX_TUNING_TEXT = 16384;
export const MAX_STEP_NOTES = 12;
const MAX_TABLE_FRAMES = 256;
const MAX_SAMPLE_SECONDS = 30;
export const DEFAULT_TABLE = 'Basic Shapes';

const SRC_IDS = new Set(SOURCES.map((x) => x[0]));
const DEST_IDS = new Set(ALL_DESTS.map((x) => x[0]));
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// eslint-disable-next-line no-control-regex
const str = (x, max) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export const defaultLfoPoints = () => [[0, 0], [0.5, 1], [1, 0]];
export const emptyStep = () => ({ notes: [], vel: 0.8, gate: null, prob: 1, ratchet: 1, slide: false });

export function sanitizeParams(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [id, v] of Object.entries(raw)) {
    const def = PARAMS[id];
    if (!def) continue;
    let n = num(typeof v === 'boolean' ? +v : v);
    if (n === null) continue;
    if (def.kind === 'knob') {
      n = clamp(n, def.min, def.max);
      if (def.step) n = clamp(Math.round(n / def.step) * def.step, def.min, def.max);
    } else if (def.kind === 'select') n = clamp(Math.round(n), 0, def.options.length - 1);
    else n = n ? 1 : 0;
    out[id] = n;
  }
  return out;
}

export function sanitizeMatrix(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const r of raw) {
    if (out.length >= MAX_MATRIX_ROWS) break;
    if (!isObj(r) || !SRC_IDS.has(r.src) || !DEST_IDS.has(r.dst)) continue;
    const amt = num(r.amt);
    out.push({ src: r.src, dst: r.dst, amt: amt === null ? 0 : clamp(amt, -1, 1), bi: r.bi === true || r.bi === 1 });
  }
  return out;
}

function sanitizeLfoShape(raw) {
  if (!Array.isArray(raw)) return defaultLfoPoints();
  const pts = [];
  for (const q of raw.slice(0, MAX_LFO_POINTS)) {
    if (!Array.isArray(q)) continue;
    const x = num(q[0]), y = num(q[1]);
    if (x === null || y === null) continue;
    pts.push([clamp(x, 0, 1), clamp(y, 0, 1)]);
  }
  if (pts.length < 2) return defaultLfoPoints();
  pts.sort((a, b) => a[0] - b[0]);
  pts[0][0] = 0;
  pts[pts.length - 1][0] = 1;
  return pts;
}
export function sanitizeLfoPoints(raw) {
  return [0, 1, 2, 3].map((i) => sanitizeLfoShape(Array.isArray(raw) ? raw[i] : null));
}

export function sanitizeStep(st) {
  const s = emptyStep();
  if (!isObj(st)) return s;
  if (Array.isArray(st.notes)) {
    const set = new Set();
    for (const n of st.notes) {
      const v = num(n);
      if (v === null) continue;
      const r = Math.round(v);
      if (r >= SEQ_LOW && r <= SEQ_HIGH) set.add(r);
      if (set.size >= MAX_STEP_NOTES) break;
    }
    s.notes = [...set];
  }
  const vel = num(st.vel); if (vel !== null) s.vel = clamp(vel, 0.05, 1);
  const gate = num(st.gate); if (gate !== null) s.gate = clamp(gate, 0.05, 1);
  const prob = num(st.prob); if (prob !== null) s.prob = clamp(prob, 0, 1);
  const rat = num(st.ratchet); if (rat !== null) s.ratchet = clamp(Math.round(rat), 1, 4);
  s.slide = st.slide === true || st.slide === 1;
  return s;
}
export function sanitizeSeq(raw) {
  const steps = Array.isArray(raw) ? raw.slice(0, SEQ_LEN).map(sanitizeStep) : [];
  while (steps.length < SEQ_LEN) steps.push(emptyStep());
  return steps;
}

export function sanitizeFxOrder(raw) {
  const seen = new Set();
  const out = [];
  if (Array.isArray(raw)) for (const id of raw) if (FX_IDS.includes(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of FX_IDS) if (!seen.has(id)) out.push(id);
  return out;
}

function sanitizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const t of raw) {
    const s = str(t, MAX_TAG_LEN);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

/** Decoded byte length of a base64 string, or -1 when it is not well-formed base64. */
export function b64Bytes(s) {
  if (typeof s !== 'string' || s.length % 4 !== 0 || !B64.test(s)) return -1;
  return (s.length / 4) * 3 - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0);
}

function sanitizeCustomTables(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [rawName, t] of Object.entries(raw)) {
    if (Object.keys(out).length >= 3) break; // a preset references at most three tables
    const name = str(rawName, MAX_NAME);
    if (!name || TABLE_NAMES.includes(name) || !isObj(t)) continue;
    const frames = num(t.frames);
    if (frames === null || !Number.isInteger(frames) || frames < 1 || frames > MAX_TABLE_FRAMES) continue;
    if (b64Bytes(t.data) !== frames * TSIZE * 2) continue;
    const peak = num(t.peak);
    out[name] = { frames, peak: peak === null ? 1 : Math.max(0, peak), data: t.data };
  }
  return out;
}

export function sanitizeSample(raw) {
  if (!isObj(raw)) return null;
  const rate = num(raw.rate);
  if (rate === null || rate < 8000 || rate > 192000) return null;
  const bytes = b64Bytes(raw.data);
  if (bytes < 4 || bytes % 2 !== 0 || bytes > MAX_SAMPLE_SECONDS * rate * 2) return null;
  const root = num(raw.root);
  const peak = num(raw.peak);
  const def = PARAMS.c_root;
  return {
    rate,
    name: str(raw.name, MAX_NAME) || 'Sample',
    root: root === null ? null : clamp(Math.round(root), def.min, def.max),
    peak: peak === null ? 1 : Math.max(0, peak),
    data: raw.data,
  };
}

export function sanitizeTuning(raw) {
  if (!isObj(raw)) return null;
  const scl = typeof raw.scl === 'string' ? raw.scl.slice(0, MAX_TUNING_TEXT) : '';
  const kbm = typeof raw.kbm === 'string' ? raw.kbm.slice(0, MAX_TUNING_TEXT) : '';
  if (!scl.trim() && !kbm.trim()) return null;
  return { scl, kbm };
}

/**
 * Validate an untrusted preset object. Throws when it is not a preset at all; otherwise returns a
 * new, fully-populated preset (missing parts get the same defaults loadPreset would use).
 * - knownTables(name): true when a non-builtin table of that name is already loaded in the app.
 * - fallbackName: used when the preset has no usable name.
 */
export function sanitizePreset(raw, { knownTables = () => false, fallbackName = 'Untitled' } = {}) {
  if (!isObj(raw) || !isObj(raw.params)) throw new Error('not a Sonvalt preset');
  const p = {
    v: PRESET_VERSION,
    name: str(raw.name, MAX_NAME) || str(fallbackName, MAX_NAME) || 'Untitled',
    tags: sanitizeTags(raw.tags),
    params: sanitizeParams(raw.params),
    matrix: sanitizeMatrix(raw.matrix),
    lfoPoints: sanitizeLfoPoints(raw.lfoPoints),
    seq: sanitizeSeq(raw.seq),
    fxOrder: sanitizeFxOrder(raw.fxOrder),
  };
  const custom = sanitizeCustomTables(raw.customTables);
  if (Object.keys(custom).length) p.customTables = custom;
  const tbl = isObj(raw.tables) ? raw.tables : {};
  p.tables = {};
  for (const o of ['a', 'b', 'c']) {
    const n = str(tbl[o], MAX_NAME);
    p.tables[o] = n && (TABLE_NAMES.includes(n) || n in custom || knownTables(n)) ? n : DEFAULT_TABLE;
  }
  const smp = sanitizeSample(raw.sample);
  if (smp) p.sample = smp;
  const tuning = sanitizeTuning(raw.tuning);
  if (tuning) p.tuning = tuning;
  return p;
}
