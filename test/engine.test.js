import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngine, blocksFor, rms, allFinite, seeded, BLOCK } from './helpers/worklet-env.js';

test('a note produces finite audio and decays to silence after release', () => {
  const eng = createEngine({ params: { g_engine: 0 } });
  eng.send({ type: 'noteOn', note: 60, vel: 0.9, ch: 0 });
  const on = eng.render(blocksFor(0.5));
  assert.ok(allFinite(on.L) && allFinite(on.R), 'finite output');
  assert.ok(rms(on.L) > 0.01, `audible (rms ${rms(on.L)})`);
  eng.send({ type: 'noteOff', note: 60, ch: 0 });
  const off = eng.render(blocksFor(1.5));
  assert.ok(allFinite(off.L));
  assert.ok(rms(off.L, off.L.length - 4 * BLOCK) < 1e-5, 'silent after the release');
});

test('silence when no note is playing', () => {
  const eng = createEngine();
  const { L } = eng.render(20);
  assert.equal(rms(L), 0);
});

test('the WebAssembly kernel matches the JavaScript oscillator', () => {
  const params = { a_unison: 7, a_detune: 0.4, a_wt: 0.6, b_on: 1, b_unison: 3, b_warpMode: 2, b_warp: 0.5 };
  const renderWith = (engine) => {
    const real = Math.random;
    Math.random = seeded(1234);
    try {
      const eng = createEngine({ params: { ...params, g_engine: engine }, tables: ['Saw Stack', 'Glass', 'Basic Shapes'], wasm: engine === 1 });
      if (engine === 1) assert.ok(eng.proc.wasm, 'kernel instantiated');
      eng.send({ type: 'noteOn', note: 57, vel: 0.8, ch: 0 });
      eng.send({ type: 'noteOn', note: 64, vel: 0.8, ch: 0 });
      return eng.render(blocksFor(0.3)).L;
    } finally { Math.random = real; }
  };
  const js = renderWith(0), wasm = renderWith(1);
  assert.ok(rms(js) > 0.01);
  // The kernel runs in f32 SIMD, the JS path in f64: compare the error relative to each block's level.
  let worst = 0;
  for (let k = 0; k < js.length / BLOCK; k++) {
    const a = js.subarray(k * BLOCK, (k + 1) * BLOCK), b = wasm.subarray(k * BLOCK, (k + 1) * BLOCK);
    let d = 0;
    for (let i = 0; i < BLOCK; i++) d += (a[i] - b[i]) ** 2;
    worst = Math.max(worst, Math.sqrt(d / BLOCK) / (rms(a) + 1e-9));
  }
  assert.ok(worst < 0.02, `worst block relative error ${worst}`);
});

test('with external sync the sequencer waits for the MIDI transport', () => {
  const steps = Array.from({ length: 32 }, () => ({ notes: [0], vel: 0.8 }));
  const eng = createEngine({ params: { arp_mode: 2, arp_latch: 1, seq_steps: 4, g_bpm: 120, arp_rate: 2 } });
  eng.send({ type: 'seq', steps });
  eng.send({ type: 'transport', sync: true, running: false });
  eng.render(blocksFor(0.5));
  assert.equal(eng.notes.filter((n) => n.type === 'on').length, 0, 'stopped transport: silent');
  eng.send({ type: 'transport', running: true, restart: true });
  eng.render(blocksFor(0.5));
  const played = eng.notes.filter((n) => n.type === 'on').length;
  assert.ok(played >= 2, `plays once started (${played} notes)`);
  eng.send({ type: 'transport', running: false });
  eng.render(blocksFor(0.5));
  assert.equal(eng.notes.filter((n) => n.type === 'on').length, played, 'stops with the transport');
});

// Sequencer: 4 steps at 1/16 and 120 BPM = 0.125 s per step (6000 samples at 48 kHz).
function runSeq(stepOverrides, { seconds = 0.49, params = {}, seed = 3 } = {}) {
  const real = Math.random;
  Math.random = seeded(seed);
  try {
    const steps = Array.from({ length: 32 }, (_, i) => ({ notes: [0], vel: 0.8, ...(stepOverrides[i] || {}) }));
    const eng = createEngine({ params: { arp_mode: 2, arp_latch: 1, seq_steps: 4, g_bpm: 120, arp_rate: 4, arp_gate: 0.5, ...params } });
    eng.send({ type: 'seq', steps });
    eng.render(blocksFor(seconds));
    return eng.notes;
  } finally { Math.random = real; }
}
const ons = (notes) => notes.filter((n) => n.type === 'on');
const STEP = 6000;

test('sequencer: one hit per step by default', () => {
  assert.equal(ons(runSeq({})).length, 4);
});

test('sequencer: probability 0 mutes a step, 0.5 plays about half of them', () => {
  assert.equal(ons(runSeq({ 0: { prob: 0 }, 1: { prob: 0 }, 2: { prob: 0 }, 3: { prob: 0 } })).length, 0);
  const n = ons(runSeq({ 0: { prob: 0.5 }, 1: { prob: 0.5 }, 2: { prob: 0.5 }, 3: { prob: 0.5 } }, { seconds: 8 })).length;
  assert.ok(n > 20 && n < 44, `${n} of 64 steps played`);
});

test('sequencer: ratchet 4 plays four evenly spaced hits in the step', () => {
  const hits = ons(runSeq({ 0: { ratchet: 4 } }, { seconds: 0.12 }));
  assert.equal(hits.length, 4);
  const gaps = hits.slice(1).map((h, i) => h.t - hits[i].t);
  for (const g of gaps) assert.ok(Math.abs(g - STEP / 4) <= 128, `gap ${g}`);
});

test('sequencer: per-step gate sets the note length', () => {
  const len = (gate) => {
    const ev = runSeq({ 0: { gate } }, { seconds: 0.12 });
    return ev.find((e) => e.type === 'off').t - ev.find((e) => e.type === 'on').t;
  };
  assert.ok(Math.abs(len(0.25) - STEP * 0.25) <= 128, `gate 0.25 → ${len(0.25)}`);
  assert.ok(Math.abs(len(0.9) - STEP * 0.9) <= 128, `gate 0.9 → ${len(0.9)}`);
});

test('sequencer: slide holds the note into the next step and glides there', () => {
  const ev = runSeq({ 0: { slide: true }, 1: { notes: [7] } }, { seconds: 0.2, params: { v_poly: 1 } });
  const on0 = ev.find((e) => e.type === 'on' && e.note === 60);
  const on1 = ev.find((e) => e.type === 'on' && e.note === 67);
  const off0 = ev.find((e) => e.type === 'off' && e.note === 60);
  assert.ok(off0.t > on1.t, 'first note released after the second starts');
  assert.ok(on1.t - on0.t >= STEP - 128);
});

test('tuning table retunes notes and silences unmapped keys', async () => {
  const { buildFreqTable, parseScl, edoScl } = await import('../js/tuning.js');
  const eng = createEngine();
  assert.ok(Math.abs(eng.proc.noteHz(81) - 880) < 1e-9, '12-TET by default');
  const freqs = buildFreqTable(parseScl(edoScl(19)));
  eng.send({ type: 'tuning', freqs });
  assert.ok(Math.abs(eng.proc.noteHz(70) / eng.proc.noteHz(69) - Math.pow(2, 1 / 19)) < 1e-6);
  assert.ok(Math.abs(eng.proc.noteHz(69.5) - Math.sqrt(freqs[69] * freqs[70])) < 1e-6);
  const holes = Float64Array.from(freqs); holes[61] = NaN;
  eng.send({ type: 'tuning', freqs: holes });
  eng.send({ type: 'noteOn', note: 61, vel: 1, ch: 0 });
  assert.equal(rms(eng.render(20).L), 0, 'unmapped key is silent');
  eng.send({ type: 'tuning', freqs: null });
  assert.ok(Math.abs(eng.proc.noteHz(69) - 440) < 1e-9);
});
