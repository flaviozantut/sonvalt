// Minimal AudioWorkletGlobalScope stand-in so js/synth-processor.js can run under Node.
// Importing this module registers the processor class and exposes a small engine harness.
import { readFileSync } from 'node:fs';
import { SOURCES, DESTS, FX_DESTS, defaults } from '../../js/params.js';
import { getTable } from '../../js/wavetables.js';

export const SR = 48000;
export const BLOCK = 128;

const registry = new Map();
globalThis.sampleRate = SR;
globalThis.currentTime = 0;
globalThis.AudioWorkletProcessor = class {
  constructor() {
    this.port = {
      onmessage: null,
      posted: [],
      postMessage(m) { this.posted.push(m); if (this.posted.length > 64) this.posted.shift(); },
    };
  }
};
globalThis.registerProcessor = (name, cls) => registry.set(name, cls);

await import('../../js/synth-processor.js');

const WASM_BYTES = readFileSync(new URL('../../js/sonvalt-dsp.wasm', import.meta.url));

/** Deterministic PRNG (mulberry32) used to make Math.random reproducible in engine tests. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a processor instance fed with defaults() + overrides.
 * Returns { proc, send, render(blocks) → {L, R}, notes } where `notes` logs engine noteOn/noteOff calls.
 */
export function createEngine({ params = {}, tables = ['Basic Shapes', 'Basic Shapes', 'Basic Shapes'], wasm = false } = {}) {
  const Cls = registry.get('sonvalt-synth');
  const proc = new Cls({
    processorOptions: { srcs: SOURCES.map((x) => x[0]), dests: DESTS.map((x) => x[0]), fxDests: FX_DESTS.map((x) => x[0]) },
  });
  const send = (m) => proc.port.onmessage({ data: m });
  send({ type: 'params', values: { ...defaults(), ...params } });
  tables.forEach((name, osc) => {
    const t = getTable(name);
    send({ type: 'table', osc, frames: t.frames, data: t.data });
  });
  if (wasm) send({ type: 'wasm', bytes: WASM_BYTES });

  // Log the voice-level note events the generator (arp/seq) produces.
  const notes = [];
  const on = proc.noteOn.bind(proc), off = proc.noteOff.bind(proc);
  proc.noteOn = (note, vel, ch, ...rest) => { notes.push({ type: 'on', note, vel, t: proc.time }); return on(note, vel, ch, ...rest); };
  proc.noteOff = (note, ch, ...rest) => { notes.push({ type: 'off', note, t: proc.time }); return off(note, ch, ...rest); };

  const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
  const fxOut = FX_DESTS.map(() => new Float32Array(BLOCK));
  function render(blocks) {
    const L = new Float32Array(blocks * BLOCK), R = new Float32Array(blocks * BLOCK);
    for (let b = 0; b < blocks; b++) {
      proc.process([], [out, fxOut]);
      L.set(out[0], b * BLOCK);
      R.set(out[1], b * BLOCK);
    }
    return { L, R };
  }
  return { proc, send, render, notes };
}

export const blocksFor = (seconds) => Math.ceil((seconds * SR) / BLOCK);

export function rms(buf, from = 0, to = buf.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

export const allFinite = (buf) => buf.every((x) => Number.isFinite(x));
