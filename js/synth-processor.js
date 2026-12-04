// Sonvalt — wavetable synth engine (AudioWorkletProcessor)
// Voices, oscillators (A/B wavetable, C wavetable/sample/granular/spectral), sub, noise,
// dual filter, envelopes, LFOs, mod matrix, arpeggiator / step sequencer, MPE, FX-mod output.

const TSIZE = 2048;
const TMASK = TSIZE - 1;
const MIPS = 11;
const CHUNK = 32;
const MAX_VOICES = 16;
const MAX_UNI = 16;
const MAX_GRAINS = 24;
const TAU = Math.PI * 2;
const CBUF = 8192; // comb filter buffer
const CMASK = CBUF - 1;

const LFO_DIVS = [32, 16, 8, 4, 2, 1, 0.5, 0.25, 0.125, 3, 1.5, 0.75, 0.375, 4 / 3, 2 / 3, 1 / 3, 1 / 6];
const ARP_DIVS = [4, 2, 1, 0.5, 0.25, 0.125, 2 / 3, 1 / 3, 1 / 6, 0.75, 0.375];
const SLIDE_TIME = 0.06;   // seconds: glide used by sequencer slides when Voice Glide is shorter
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240]];

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const frac = (x) => x - Math.floor(x);

// ---------------------------------------------------------------- envelopes
function mkEnv() { return { stage: 0, v: 0, x: 0, t: 0, start: 0 }; }
const attackExp = (c) => Math.pow(2, -2 * c);
const fallExp = (c) => Math.pow(2, 2 * c);

function envAdvance(e, a, h, d, s, r, ac, dc, rc, dt) {
  switch (e.stage) {
    case 1:
      e.x += dt / Math.max(a, 0.0005);
      if (e.x >= 1) { e.x = 0; e.v = 1; e.stage = 2; e.t = 0; }
      else e.v = e.start + (1 - e.start) * Math.pow(e.x, attackExp(ac));
      break;
    case 2:
      e.t += dt;
      if (e.t >= h) { e.stage = 3; e.x = 0; }
      break;
    case 3:
      e.x += dt / Math.max(d, 0.0005);
      if (e.x >= 1) { e.v = s; e.stage = 4; }
      else e.v = s + (1 - s) * Math.pow(1 - e.x, fallExp(dc));
      break;
    case 4:
      e.v = s;
      break;
    case 5:
      e.x += dt / Math.max(r, 0.0005);
      if (e.x >= 1) { e.v = 0; e.stage = 0; }
      else e.v = e.start * Math.pow(1 - e.x, fallExp(rc));
      break;
  }
}
function envTrigger(e, fromCurrent) { e.stage = 1; e.x = 0; e.t = 0; e.start = fromCurrent ? e.v : 0; if (!fromCurrent) e.v = 0; }
function envRelease(e) { if (e.stage !== 0) { e.stage = 5; e.x = 0; e.start = e.v; } }

// ---------------------------------------------------------------- LFOs
function mkLfo() { return { ph: 0, r0: Math.random(), r1: Math.random(), done: false }; }

function lfoShape(shape, ph, st, pts) {
  switch (shape) {
    case 0: return 0.5 - 0.5 * Math.cos(TAU * ph);
    case 1: return ph < 0.5 ? 2 * ph : 2 - 2 * ph;
    case 2: return ph;
    case 3: return 1 - ph;
    case 4: return ph < 0.5 ? 1 : 0;
    case 5: return st.r1;
    case 6: { const t = 0.5 - 0.5 * Math.cos(Math.PI * ph); return st.r0 + (st.r1 - st.r0) * t; }
    case 7: {
      if (!pts || pts.length < 2) return 0;
      for (let i = 1; i < pts.length; i++) {
        const p1 = pts[i];
        if (ph <= p1[0]) {
          const p0 = pts[i - 1];
          const w = p1[0] - p0[0];
          return w <= 1e-9 ? p1[1] : p0[1] + (p1[1] - p0[1]) * ((ph - p0[0]) / w);
        }
      }
      return pts[pts.length - 1][1];
    }
  }
  return 0;
}

function lfoAdvance(st, rate, dt, oneShot) {
  if (st.done) return;
  st.ph += rate * dt;
  if (st.ph >= 1) {
    if (oneShot) { st.ph = 1; st.done = true; return; }
    st.ph -= Math.floor(st.ph);
    st.r0 = st.r1;
    st.r1 = Math.random();
  }
}

// ---------------------------------------------------------------- oscillators
function warpPhase(p, mode, amt, fm) {
  switch (mode) {
    case 1: { const q = p * (1 + amt * 15); return q - Math.floor(q); }
    case 2: return Math.pow(p, 1 + amt * 5);
    case 3: return 1 - Math.pow(1 - p, 1 + amt * 5);
    case 4: { const w = 0.5 - amt * 0.48; return p < w ? (p * 0.5) / w : 0.5 + ((p - w) * 0.5) / (1 - w); }
    case 5: return p < 0.5 ? p : p + (1 - 2 * p) * amt;
    case 7: { const q = p + amt * 2 * fm; return q - Math.floor(q); }
  }
  return p;
}

/** Render a unison wavetable oscillator into outL/outR (overwrites) and mono. */
function renderWT(o, ph, outL, outR, mono, count, fm) {
  const d = o.data, b0 = o.b0, b1 = o.b1, ff = o.ff, mode = o.mode, amt = o.amt, q = o.qSteps;
  const N = o.uni, inc = o.inc, gl = o.gl, gr = o.gr;
  const invN = 1 / N;
  for (let i = 0; i < count; i++) {
    let sl = 0, sr = 0, m = 0;
    const fmv = fm ? fm[i] : 0;
    for (let u = 0; u < N; u++) {
      let p = ph[u];
      if (mode) p = warpPhase(p, mode, amt, fmv);
      const x = p * TSIZE; let i0 = x | 0; const fr = x - i0; i0 &= TMASK; const i1 = (i0 + 1) & TMASK;
      const va = d[b0 + i0] + (d[b0 + i1] - d[b0 + i0]) * fr;
      const vb = d[b1 + i0] + (d[b1 + i1] - d[b1 + i0]) * fr;
      let s = va + (vb - va) * ff;
      if (mode === 6) s = Math.round(s * q) / q;
      sl += s * gl[u]; sr += s * gr[u]; m += s;
      let np = ph[u] + inc[u]; if (np >= 1) np -= 1; ph[u] = np;
    }
    outL[i] = sl; outR[i] = sr; mono[i] = m * invN;
  }
}

function decim(z, b, x, q1, q2) {
  let y = q1[0] * x + z[b];
  z[b] = q1[1] * x - q1[3] * y + z[b + 1];
  z[b + 1] = q1[2] * x - q1[4] * y;
  x = y;
  y = q2[0] * x + z[b + 2];
  z[b + 2] = q2[1] * x - q2[3] * y + z[b + 3];
  z[b + 3] = q2[2] * x - q2[4] * y;
  return y;
}

function polyBlep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

// ---------------------------------------------------------------- filters
function mkFilterState() { return { s: new Float64Array(8), buf: null, w: 0 }; }
function mkFilterCoef() {
  return { on: false, type: 0, g: 0, k: 2, a1: 0, a2: 0, a3: 0, bp: 1, drive: 0, dGain: 1, dNorm: 1, mix: 1,
    lg: 0, lk: 0, delay: 100, fb: 0, apA: 0, fk: [0, 0, 0], fa1: [0, 0, 0], fa2: [0, 0, 0], fa3: [0, 0, 0] };
}

function prepFilter(c, type, cutN, res, drive, mix, sr) {
  c.type = type;
  c.mix = mix;
  c.drive = drive;
  c.dGain = 1 + drive * 10;
  c.dNorm = 1.6 / (1 + drive * 2.5);
  const fc = Math.min(20 * Math.pow(2, cutN * 10), sr * 0.49);
  if (type <= 5) {
    const g = Math.tan(Math.PI * fc / sr);
    const k = 2 - 2 * res * 0.985;
    c.g = g; c.k = k;
    c.a1 = 1 / (1 + g * (g + k)); c.a2 = g * c.a1; c.a3 = g * c.a2;
    c.bp = Math.sqrt(k);
  } else if (type === 6) {
    c.lg = 1 - Math.exp(-TAU * Math.min(fc, sr * 0.45) / sr);
    c.lk = res * 3.95;
  } else if (type === 7 || type === 8) {
    c.delay = clamp(sr / Math.max(fc, 20), 2, CBUF - 4);
    c.fb = (type === 7 ? 1 : -1) * res * 0.97;
  } else if (type === 9) {
    const pos = cutN * 4, i0 = Math.min(3, Math.floor(pos)), fr = pos - i0;
    const k = 2 - res * 1.85;
    for (let b = 0; b < 3; b++) {
      const f = Math.min(sr * 0.45, VOWELS[i0][b] + (VOWELS[i0 + 1][b] - VOWELS[i0][b]) * fr);
      const g = Math.tan(Math.PI * f / sr);
      const a1 = 1 / (1 + g * (g + k));
      c.fk[b] = k; c.fa1[b] = a1; c.fa2[b] = g * a1; c.fa3[b] = g * g * a1;
    }
  } else if (type === 10) {
    const t = Math.tan(Math.PI * Math.min(fc, sr * 0.45) / sr);
    c.apA = (t - 1) / (t + 1);
    c.fb = res * 0.9;
  }
}

function tickFilter(c, st, x) {
  let xin = x;
  if (c.drive > 0) xin = Math.tanh(x * c.dGain) * c.dNorm;
  const s = st.s;
  let y;
  const t = c.type;
  if (t <= 5) {
    const a1 = c.a1, a2 = c.a2, a3 = c.a3, k = c.k;
    let v3 = xin - s[1];
    let v1 = a1 * s[0] + a2 * v3;
    let v2 = s[1] + a2 * s[0] + a3 * v3;
    s[0] = 2 * v1 - s[0]; s[1] = 2 * v2 - s[1];
    const low = v2, band = v1, high = xin - k * v1 - v2;
    switch (t) {
      case 0: y = low; break;
      case 2: y = high; break;
      case 4: y = band * c.bp; break;
      case 5: y = low + high; break;
      default: {
        const inp = t === 1 ? low : high;
        v3 = inp - s[3]; v1 = a1 * s[2] + a2 * v3; v2 = s[3] + a2 * s[2] + a3 * v3;
        s[2] = 2 * v1 - s[2]; s[3] = 2 * v2 - s[3];
        y = t === 1 ? v2 : inp - k * v1 - v2;
      }
    }
  } else if (t === 6) {
    const g = c.lg, k = c.lk;
    const u = Math.tanh(xin - k * s[3]);
    s[0] += g * (u - s[0]); s[1] += g * (s[0] - s[1]); s[2] += g * (s[1] - s[2]); s[3] += g * (s[2] - s[3]);
    y = s[3] * (1 + k * 0.3);
  } else if (t === 7 || t === 8) {
    if (!st.buf) st.buf = new Float32Array(CBUF);
    const b = st.buf;
    const rp = st.w - c.delay;
    const fl = Math.floor(rp), fr = rp - fl;
    const i0 = fl & CMASK, i1 = (fl + 1) & CMASK;
    const dv = b[i0] + (b[i1] - b[i0]) * fr;
    let yy = xin + c.fb * dv;
    if (yy > 4) yy = 4; else if (yy < -4) yy = -4;
    b[st.w] = yy;
    st.w = (st.w + 1) & CMASK;
    y = yy * (1 - Math.abs(c.fb) * 0.5);
  } else if (t === 9) {
    y = 0;
    for (let bnd = 0; bnd < 3; bnd++) {
      const j = bnd * 2;
      const a1 = c.fa1[bnd], a2 = c.fa2[bnd], a3 = c.fa3[bnd];
      const v3 = xin - s[j + 1];
      const v1 = a1 * s[j] + a2 * v3;
      const v2 = s[j + 1] + a2 * s[j] + a3 * v3;
      s[j] = 2 * v1 - s[j]; s[j + 1] = 2 * v2 - s[j + 1];
      y += v1 * c.fk[bnd] * (bnd === 0 ? 1 : bnd === 1 ? 0.8 : 0.5);
    }
    y *= 1.4;
  } else {
    const a = c.apA;
    let u = xin + c.fb * s[4];
    for (let j = 0; j < 4; j++) { const yy = a * u + s[j]; s[j] = u - a * yy; u = yy; }
    s[4] = u;
    y = (xin + u) * 0.5;
  }
  return x + (y - x) * c.mix;
}

// ---------------------------------------------------------------- voice
class Voice {
  constructor() {
    this.active = false; this.gate = false; this.held = false;
    this.note = 60; this.vel = 1; this.ch = 0;
    this.pitch = 60; this.target = 60; this.age = 0; this.rand = 0; this.time = 0;
    this.press = 0; this.slide = 0; this.slideSet = false; this.vbend = 0;
    this.env = [mkEnv(), mkEnv(), mkEnv()];
    this.lfo = [mkLfo(), mkLfo(), mkLfo(), mkLfo()];
    this.lfoVal = new Float32Array(4);
    this.phA = new Float64Array(MAX_UNI);
    this.phB = new Float64Array(MAX_UNI);
    this.phC = new Float64Array(1);
    this.subPh = 0;
    this.pink = new Float64Array(7);
    this.flt = [mkFilterState(), mkFilterState(), mkFilterState(), mkFilterState()]; // F1 L/R, F2 L/R
    this.dec = new Float64Array(16);
    this.cPh = 0; this.cScan = 0; this.gTimer = 0;
    this.grains = Array.from({ length: MAX_GRAINS }, () => ({ on: false, pos: 0, inc: 0, age: 0, len: 1, gl: 0, gr: 0, delay: 0 }));
    this.mod = null; this.src = null;
    this.wtA = 0; this.wtB = 0; this.posC = 0;
  }
}

// ---------------------------------------------------------------- processor
class SonvaltProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const po = (options && options.processorOptions) || {};
    this.SRC = po.srcs || [];
    this.DEST = po.dests || [];
    this.FXD = po.fxDests || [];
    this.S = Object.fromEntries(this.SRC.map((s, i) => [s, i]));
    this.D = Object.fromEntries(this.DEST.map((d, i) => [d, i]));
    this.FX = Object.fromEntries(this.FXD.map((d, i) => [d, i]));
    const D = this.D;
    this.dA = ['a_wt', 'a_pitch', 'a_level', 'a_pan', 'a_warp', 'a_detune', 'a_blend'].map((k) => D[k] ?? -1);
    this.dB = ['b_wt', 'b_pitch', 'b_level', 'b_pan', 'b_warp', 'b_detune', 'b_blend'].map((k) => D[k] ?? -1);

    this.P = {};
    this.matrix = [];
    this.fxMatrix = [];
    this.tables = [null, null, null];
    this.sample = null;
    this.lfoPts = [null, null, null, null];
    this.voices = Array.from({ length: MAX_VOICES }, () => {
      const v = new Voice();
      v.mod = new Float32Array(this.DEST.length);
      v.src = new Float32Array(this.SRC.length);
      return v;
    });
    this.gLfo = [mkLfo(), mkLfo(), mkLfo(), mkLfo()];
    this.gLfoVal = new Float32Array(4);
    this.counter = 0;
    this.lastNote = null;
    this.monoStack = [];
    this.bend = 0; this.modwheel = 0; this.chanPress = 0; this.slide = 0;
    this.sustain = false;
    this.chState = Array.from({ length: 16 }, () => ({ bend: 0, press: 0, slide: 0, slideSet: false }));
    this.blockCount = 0;
    this.time = 0; // samples
    this.fxPrev = new Float32Array(this.FXD.length);
    this.fxVals = new Float32Array(this.FXD.length);
    this.dC = [-1, D.c_pitch ?? -1, D.c_level ?? -1, D.c_pan ?? -1, -1, -1, -1];
    this.gsrc = new Float32Array(this.SRC.length);

    // generator (arp / seq)
    this.gen = { held: [], latched: [], phys: 0, running: false, step: 0, next: 0, offs: [], ons: [], slide: false, order: 0, mode: 0, lastLatchOff: true };
    this.ext = { sync: false, running: false };   // external MIDI transport
    this.freqs = null;   // microtuning: Float64Array(128) of Hz (NaN = unmapped key), null = 12-TET
    this.seq = [];

    // scratch
    const L = CHUNK * 2;
    const mk = () => new Float32Array(L);
    this.bAL = mk(); this.bAR = mk(); this.bAM = mk();
    this.bBL = mk(); this.bBR = mk(); this.bBM = mk();
    this.bCL = mk(); this.bCR = mk(); this.bCM = mk();
    this.zero = mk();
    this.oFL = mk(); this.oFR = mk(); this.oDL = mk(); this.oDR = mk();
    this.oscA = this.mkOscInfo(); this.oscB = this.mkOscInfo(); this.oscC = this.mkOscInfo();
    this.fc1 = mkFilterCoef(); this.fc2 = mkFilterCoef();
    this.initDecimator();
    this.port.onmessage = (e) => this.onMessage(e.data);
  }

  mkOscInfo() {
    return { on: false, data: null, b0: 0, b1: 0, ff: 0, mode: 0, amt: 0, qSteps: 1, uni: 1, filt: true,
      inc: new Float64Array(MAX_UNI), gl: new Float64Array(MAX_UNI), gr: new Float64Array(MAX_UNI), wt: 0 };
  }

  initDecimator() {
    const mkq = (Q) => {
      const w0 = TAU * 0.225, cs = Math.cos(w0), al = Math.sin(w0) / (2 * Q), a0 = 1 + al;
      return [(1 - cs) / 2 / a0, (1 - cs) / a0, (1 - cs) / 2 / a0, (-2 * cs) / a0, (1 - al) / a0];
    };
    this.dq1 = mkq(0.5412);
    this.dq2 = mkq(1.3066);
  }

  onMessage(m) {
    switch (m.type) {
      case 'params': {
        const prevMode = this.P.arp_mode | 0;
        Object.assign(this.P, m.values);
        if ((this.P.arp_mode | 0) !== prevMode) this.genReset(prevMode);
        break;
      }
      case 'matrix': {
        const rows = m.rows.filter((r) => r.src in this.S && r.amt !== 0);
        this.matrix = rows.filter((r) => r.dst in this.D).map((r) => ({ s: this.S[r.src], d: this.D[r.dst], a: r.amt, bi: !!r.bi }));
        this.fxMatrix = rows.filter((r) => r.dst in this.FX).map((r) => ({ s: this.S[r.src], d: this.FX[r.dst], a: r.amt, bi: !!r.bi }));
        break;
      }
      case 'table':
        this.tables[m.osc] = { F: m.frames, data: m.data };
        if (this.wasm) this.wasmUpload(m.osc);
        break;
      case 'wasm': this.initWasm(m.bytes); break;
      case 'sample': this.sample = { data: m.data, rate: m.rate }; break;
      case 'lfoPoints': this.lfoPts[m.idx] = m.points; break;
      case 'seq': this.seq = m.steps; break;
      case 'tuning': this.freqs = m.freqs || null; break;
      case 'transport': {
        // External MIDI transport: with sync on, the arp/sequencer only runs while it plays.
        const g = this.gen;
        if (m.sync !== undefined) this.ext.sync = !!m.sync;
        if (m.running !== undefined) this.ext.running = !!m.running;
        if (m.restart && g.running) { g.step = 0; g.next = this.time; }
        break;
      }
      case 'noteOn': this.inNoteOn(m.note, m.vel, m.ch || 0); break;
      case 'noteOff': this.inNoteOff(m.note, m.ch || 0); break;
      case 'bend': this.bend = m.value; break;
      case 'modwheel': this.modwheel = m.value; break;
      case 'pressure': this.chanPress = m.value; break;
      case 'slide': this.slide = m.value; break;
      case 'polyPressure': for (const v of this.voices) if (v.active && v.note === m.note) v.press = m.value; break;
      case 'vbend': case 'vpress': case 'vslide': {
        const cs = this.chState[m.ch & 15];
        if (m.type === 'vbend') cs.bend = m.value;
        else if (m.type === 'vpress') cs.press = m.value;
        else { cs.slide = m.value; cs.slideSet = true; }
        for (const v of this.voices) {
          if (!v.active || v.ch !== m.ch) continue;
          if (m.type === 'vbend') v.vbend = m.value;
          else if (m.type === 'vpress') v.press = m.value;
          else { v.slide = m.value; v.slideSet = true; }
        }
        break;
      }
      case 'sustain':
        this.sustain = !!m.on;
        if (!this.sustain) for (const v of this.voices) if (v.active && v.gate && !v.held) this.releaseVoice(v);
        break;
      case 'allOff':
        for (const v of this.voices) { v.active = false; v.gate = false; v.env[0].stage = 0; }
        this.monoStack = [];
        this.gen.held = []; this.gen.latched = []; this.gen.offs = []; this.gen.running = false; this.gen.phys = 0;
        break;
    }
  }

  // ---------- input → generator or engine ----------
  inNoteOn(note, vel, ch) {
    const mode = this.P.arp_mode | 0;
    if (!mode) { this.noteOn(note, vel, ch); return; }
    const g = this.gen;
    if (this.P.arp_latch && g.phys === 0) g.latched = [];
    g.phys++;
    g.held = g.held.filter((h) => h.note !== note);
    g.held.push({ note, vel, order: g.order++ });
    if (this.P.arp_latch) { g.latched = g.latched.filter((h) => h.note !== note); g.latched.push({ note, vel, order: g.order++ }); }
  }

  inNoteOff(note, ch) {
    const mode = this.P.arp_mode | 0;
    if (!mode) { this.noteOff(note, ch); return; }
    const g = this.gen;
    g.phys = Math.max(0, g.phys - 1);
    g.held = g.held.filter((h) => h.note !== note);
  }

  genReset() {
    const g = this.gen;
    for (const o of g.offs) this.noteOff(o.note, 0);
    g.offs = []; g.ons = []; g.slide = false; g.running = false; g.step = 0;
    // pass still-held keys through when switching off
    if (!(this.P.arp_mode | 0)) { for (const h of g.held) this.noteOn(h.note, h.vel, 0); g.held = []; g.latched = []; g.phys = 0; }
  }

  genActiveNotes() {
    const g = this.gen;
    return this.P.arp_latch && g.latched.length ? g.latched : g.held;
  }

  genTick(blockEnd) {
    const P = this.P;
    const mode = P.arp_mode | 0;
    const g = this.gen;
    if (!mode) return;
    const notes = this.genActiveNotes();
    let shouldRun = notes.length > 0 || (mode === 2 && !!P.arp_latch);
    if (this.ext.sync && !this.ext.running) shouldRun = false;
    if (shouldRun && !g.running) { g.running = true; g.step = 0; g.next = this.time; }
    if (!shouldRun && g.running) {
      g.running = false;
      for (const o of g.offs) this.noteOff(o.note, 0);
      g.offs = [];
      g.ons = [];
      g.slide = false;
    }
    // Three queues in time order: note-offs, delayed hits (ratchets) and the next step.
    // Offs win ties so a retriggered note is released before it starts again.
    for (;;) {
      let oi = -1, tOff = Infinity, ni = -1, tOn = Infinity;
      for (let i = 0; i < g.offs.length; i++) if (g.offs[i].at < tOff) { tOff = g.offs[i].at; oi = i; }
      for (let i = 0; i < g.ons.length; i++) if (g.ons[i].at < tOn) { tOn = g.ons[i].at; ni = i; }
      const tStep = g.running ? g.next : Infinity;
      const t = Math.min(tOff, tOn, tStep);
      if (t >= blockEnd) break;
      if (tOff === t) { this.noteOff(g.offs[oi].note, 0); g.offs.splice(oi, 1); }
      else if (tOn === t) { const h = g.ons[ni]; g.ons.splice(ni, 1); this.genHit(h.note, h.vel, h.at, h.len, false); }
      else this.genStep();
    }
  }

  /** Plays one generated note at time `at` and schedules its release `len` samples later. */
  genHit(note, vel, at, len, slide) {
    const g = this.gen;
    const ex = g.offs.findIndex((o) => o.note === note);
    if (ex >= 0) { this.noteOff(note, 0); g.offs.splice(ex, 1); }   // close an overlapping instance first
    this.noteOn(note, vel, 0, slide);
    g.offs.push({ note, at: at + Math.max(32, len) });
  }

  genStep() {
    const P = this.P, g = this.gen;
    const beats = ARP_DIVS[P.arp_rate | 0] || 0.25;
    const stepLen = (60 / (P.g_bpm || 120)) * beats * sampleRate;
    const gate = clamp(P.arp_gate ?? 0.5, 0.02, 1);
    const swing = clamp(P.arp_swing || 0, 0, 0.75);
    const now = g.next;
    const play = [];
    const notes = this.genActiveNotes();
    if ((P.arp_mode | 0) === 1) {
      if (notes.length) {
        const oct = clamp(P.arp_oct | 0, 1, 4);
        const pat = P.arp_pattern | 0;
        const sorted = notes.slice().sort((a, b) => a.note - b.note);
        const played = notes.slice().sort((a, b) => a.order - b.order);
        const expand = (arr) => { const out = []; for (let o = 0; o < oct; o++) for (const h of arr) out.push({ note: h.note + 12 * o, vel: h.vel }); return out; };
        let seq;
        switch (pat) {
          case 1: seq = expand(sorted).reverse(); break;
          case 2: { const up = expand(sorted); seq = up.concat(up.slice(1, -1).reverse()); break; }
          case 3: { const dn = expand(sorted).reverse(); seq = dn.concat(dn.slice(1, -1).reverse()); break; }
          case 4: { const all = expand(sorted); seq = [all[Math.floor(Math.random() * all.length)]]; break; }
          case 5: seq = expand(played); break;
          case 6: { const o = g.step % oct; for (const h of sorted) play.push({ note: h.note + 12 * o, vel: h.vel }); break; }
          default: seq = expand(sorted);
        }
        if (seq && seq.length) play.push(seq[pat === 4 ? 0 : g.step % seq.length]);
      }
    } else {
      const steps = clamp(P.seq_steps | 0, 1, 32);
      const st = this.seq[g.step % steps];
      const prob = st && st.prob != null ? clamp(st.prob, 0, 1) : 1;
      if (st && st.notes && st.notes.length && (prob >= 1 || Math.random() < prob)) {
        const low = notes.length ? notes.reduce((m, h) => Math.min(m, h.note), 127) : 60;
        const kvel = notes.length ? notes[notes.length - 1].vel : 0.8;
        for (const off of st.notes) play.push({ note: clamp(low + off, 0, 127), vel: clamp((st.vel ?? 0.8) * (0.4 + 0.6 * kvel), 0.05, 1) });
      }
    }
    const swingMul = g.step % 2 === 0 ? 1 + swing : 1 - swing;
    const thisLen = stepLen * swingMul;
    const slideIn = g.slide;
    g.slide = false;
    if (play.length) {
      const st = (P.arp_mode | 0) === 2 ? this.seq[g.step % clamp(P.seq_steps | 0, 1, 32)] : null;
      const stepGate = st && st.gate != null ? clamp(st.gate, 0.02, 1) : gate;
      const ratchet = st ? clamp(st.ratchet | 0 || 1, 1, 4) : 1;
      const sub = thisLen / ratchet;
      if (st && st.slide) {
        // Hold into the next step (which glides from this note): release just after it starts.
        g.slide = true;
        for (const p of play) this.genHit(p.note, p.vel, now, thisLen + 64, slideIn);
      } else {
        const len = stepGate * sub * (stepGate >= 1 ? 0.999 : 1);
        for (const p of play) this.genHit(p.note, p.vel, now, len, slideIn);
        for (let k = 1; k < ratchet; k++) for (const p of play) g.ons.push({ note: p.note, vel: p.vel, at: now + k * sub, len });
      }
    }
    g.next = now + thisLen;
    g.step++;
  }

  // ---------- voice management ----------
  startVoice(v, note, vel, ch, glideFrom, legato, slide = false) {
    const P = this.P;
    const wasActive = v.active;
    v.note = note; v.target = note; v.vel = vel; v.held = true;
    v.slideTime = slide && glideFrom != null ? Math.max(P.v_glide || 0, SLIDE_TIME) : 0;
    if (legato) { v.gate = true; return; }
    v.ch = ch;
    const cs = this.chState[ch & 15];
    v.vbend = P.g_mpe ? cs.bend : 0;
    v.press = P.g_mpe ? cs.press : 0;
    v.slide = cs.slide; v.slideSet = !!P.g_mpe && cs.slideSet;
    v.pitch = (P.v_glide > 0 || v.slideTime > 0) && glideFrom != null ? (wasActive ? v.pitch : glideFrom) : note;
    v.gate = true; v.active = true;
    v.age = this.counter++;
    v.rand = Math.random();
    v.time = 0;
    for (const e of v.env) envTrigger(e, wasActive);
    for (let i = 0; i < 4; i++) {
      const n = i + 1;
      const mode = P['l' + n + '_mode'] | 0;
      if (mode > 0 || !wasActive) {
        const st = v.lfo[i];
        st.ph = mode === 2 ? clamp01(P['l' + n + '_phase'] || 0) : 0;
        st.done = false; st.r0 = Math.random(); st.r1 = Math.random();
      }
    }
    // osc C
    v.cScan = 0;
    v.cPh = clamp01(P.c_pos || 0) * (this.sample ? this.sample.data.length - 2 : 0);
    v.gTimer = 0;
    for (const gr of v.grains) gr.on = false;
    if (!wasActive) {
      for (const f of v.flt) { f.s.fill(0); if (f.buf) f.buf.fill(0); }
      v.pink.fill(0); v.dec.fill(0);
      const ra = P.a_rand ?? 1, rb = P.b_rand ?? 1;
      for (let u = 0; u < MAX_UNI; u++) {
        v.phA[u] = frac((P.a_phase || 0) + Math.random() * ra);
        v.phB[u] = frac((P.b_phase || 0) + Math.random() * rb);
      }
      v.phC[0] = 0;
      v.subPh = 0;
    }
  }

  releaseVoice(v) {
    v.gate = false;
    for (const e of v.env) envRelease(e);
  }

  noteOn(note, vel, ch, slide = false) {
    const P = this.P;
    if (this.freqs && !(this.freqs[note] > 0)) return;   // key left unmapped by the tuning
    const poly = Math.max(1, P.v_poly | 0);
    if (poly === 1) {
      const v = this.voices[0];
      this.monoStack = this.monoStack.filter((n) => n !== note);
      this.monoStack.push(note);
      const legato = (!!P.v_legato || slide) && v.active && v.gate;
      if (legato) {
        v.target = note; v.note = note; v.held = true; v.ch = ch;
        v.slideTime = slide ? Math.max(P.v_glide || 0, SLIDE_TIME) : 0;
      } else this.startVoice(v, note, vel, ch, this.lastNote, false, slide);
    } else {
      let v = null;
      for (let i = 0; i < poly; i++) if (!this.voices[i].active) { v = this.voices[i]; break; }
      if (!v) {
        let best = null;
        for (let i = 0; i < poly; i++) {
          const c = this.voices[i];
          if (!best) { best = c; continue; }
          if (best.gate && !c.gate) best = c;
          else if (best.gate === c.gate && c.age < best.age) best = c;
        }
        v = best;
      }
      this.startVoice(v, note, vel, ch, this.lastNote, false, slide);
    }
    this.lastNote = note;
  }

  noteOff(note, ch) {
    const P = this.P;
    const poly = Math.max(1, P.v_poly | 0);
    if (poly === 1) {
      this.monoStack = this.monoStack.filter((n) => n !== note);
      const v = this.voices[0];
      if (this.monoStack.length) {
        const n = this.monoStack[this.monoStack.length - 1];
        if (v.active) { v.target = n; v.note = n; if (!(P.v_glide > 0)) v.pitch = n; }
        this.lastNote = n;
        return;
      }
      if (v.active && v.gate) { if (this.sustain) v.held = false; else this.releaseVoice(v); }
      return;
    }
    const mpe = !!P.g_mpe;
    for (const v of this.voices) {
      if (v.active && v.gate && v.note === note && (!mpe || v.ch === ch)) {
        if (this.sustain) v.held = false;
        else this.releaseVoice(v);
      }
    }
  }

  lfoRate(i, modAmt) {
    const P = this.P;
    const n = i + 1;
    let rate;
    if (P['l' + n + '_sync']) rate = (P.g_bpm || 120) / 60 / (LFO_DIVS[P['l' + n + '_div'] | 0] || 1);
    else rate = P['l' + n + '_rate'] || 1;
    return rate * Math.pow(2, modAmt * 4);
  }

  lfoEval(i, st) {
    const P = this.P, n = i + 1;
    const mode = P['l' + n + '_mode'] | 0;
    const off = P['l' + n + '_phase'] || 0;
    const ph = mode === 2 ? Math.min(st.ph, 1) : frac(st.ph + off);
    return lfoShape(P['l' + n + '_shape'] | 0, Math.min(ph, 0.999999), st, this.lfoPts[i]);
  }

  lfoGate(i, t) {
    const P = this.P, n = i + 1;
    const dl = P['l' + n + '_delay'] || 0, rise = P['l' + n + '_rise'] || 0;
    if (t < dl) return 0;
    return rise > 0 ? Math.min(1, (t - dl) / rise) : 1;
  }

  /** Frequency of a (fractional) note: 12-TET, or log-interpolated from the tuning table. */
  noteHz(note) {
    const t = this.freqs;
    if (!t) return 440 * Math.pow(2, (note - 69) / 12);
    if (note <= 0) return (t[0] || 8.18) * Math.pow(2, note / 12);
    if (note >= 127) return (t[127] || 12543.85) * Math.pow(2, (note - 127) / 12);
    const i = Math.floor(note), f = note - i;
    const a = t[i], b = t[i + 1];
    if (f === 0 || !(b > 0)) return a > 0 ? a : (b > 0 ? b : 440);
    if (!(a > 0)) return b;
    return a * Math.pow(b / a, f);
  }

  // ---------- oscillator setup ----------
  setupWT(o, info, tbl, base, mod, idx, sr, os, fixedWt) {
    const P = this.P;
    info.on = false;
    if (!P[o + '_on'] || !tbl) return info;
    const g = (k) => (idx[k] >= 0 ? mod[idx[k]] : 0);
    const note = base + (P[o + '_oct'] | 0) * 12 + (P[o + '_semi'] | 0) + (P[o + '_fine'] || 0) / 100 + g(1) * 24;
    const freq = this.noteHz(note);
    const wt = fixedWt != null ? fixedWt : clamp01(P[o + '_wt'] + g(0));
    const level = clamp01(P[o + '_level'] + g(2));
    const pan = clamp((P[o + '_pan'] || 0) + g(3), -1, 1);
    const amt = idx[4] >= 0 ? clamp01((P[o + '_warp'] || 0) + g(4)) : 0;
    const det = idx[5] >= 0 ? clamp01((P[o + '_detune'] || 0) + g(5)) : 0;
    const blend = idx[6] >= 0 ? clamp01((P[o + '_blend'] ?? 0.75) + g(6)) : 1;
    const N = idx[5] >= 0 ? clamp(P[o + '_unison'] | 0, 1, MAX_UNI) : 1;
    const width = clamp01(P[o + '_spread'] ?? 1);
    const maxSemi = det * 0.5 + det * det * det * 1.5;
    const rate = sr * os;
    let norm = 0, maxF = freq;
    const inc = info.inc, gl = info.gl, gr = info.gr;
    for (let u = 0; u < N; u++) {
      const tt = N === 1 ? 0 : (u / (N - 1)) * 2 - 1;
      const f = freq * Math.pow(2, (tt * maxSemi) / 12);
      if (f > maxF) maxF = f;
      inc[u] = f / rate;
      const center = N === 1 || (N % 2 === 1 ? u === (N - 1) / 2 : u === N / 2 - 1 || u === N / 2);
      const gain = center ? 1 : blend;
      norm += gain * gain;
      const ang = (clamp(pan + tt * width, -1, 1) + 1) * Math.PI / 4;
      gl[u] = Math.cos(ang) * gain; gr[u] = Math.sin(ang) * gain;
    }
    const scale = level / Math.sqrt(Math.max(norm, 1e-6));
    for (let u = 0; u < N; u++) { gl[u] *= scale; gr[u] *= scale; }
    const nyq = sr / 2;
    let lvl = 0;
    while (lvl < MIPS - 1 && Math.max(1, 1024 >> lvl) * maxF > nyq) lvl++;
    const F = tbl.F;
    const fpos = wt * (F - 1);
    const f0 = Math.min(F - 1, Math.floor(fpos)), f1 = Math.min(F - 1, f0 + 1);
    const mode = idx[4] >= 0 ? P[o + '_warpMode'] | 0 : 0;
    info.on = true;
    info.data = tbl.data;
    info.wt = wt;
    info.uni = N;
    info.mode = mode === 7 || amt > 0 ? mode : 0;
    info.amt = amt;
    info.b0 = (lvl * F + f0) * TSIZE; info.b1 = (lvl * F + f1) * TSIZE; info.ff = fpos - f0;
    info.qSteps = Math.pow(2, 1 + (1 - amt) * 10);
    info.filt = !!P[o + '_filt'];
    info.freq = freq;
    return info;
  }

  // ---------- osc C (sample / granular) ----------
  renderSample(v, freq, gl, gr, outL, outR, count, rate) {
    const smp = this.sample;
    if (!smp) return false;
    const d = smp.data, len = d.length;
    const P = this.P;
    const root = 440 * Math.pow(2, ((P.c_root ?? 60) - 69) / 12);
    const inc = (freq / root) * (smp.rate / rate);
    const loop = !!P.c_loop;
    const ls = clamp01(P.c_pos || 0) * (len - 2);
    let pos = v.cPh;
    for (let i = 0; i < count; i++) {
      if (pos >= len - 1) {
        if (!loop) { for (let j = i; j < count; j++) { outL[j] = 0; outR[j] = 0; } v.cPh = pos; return true; }
        const span = Math.max(1, len - 1 - ls);
        pos = ls + ((pos - ls) % span);
      }
      const i0 = pos | 0, fr = pos - i0;
      const s = d[i0] + (d[i0 + 1] - d[i0]) * fr;
      outL[i] = s * gl; outR[i] = s * gr;
      pos += inc;
    }
    v.cPh = pos;
    return true;
  }

  renderGranular(v, freq, pan, level, posN, size, dens, outL, outR, count, rate) {
    const smp = this.sample;
    if (!smp) return false;
    const P = this.P;
    const d = smp.data, len = d.length;
    const root = 440 * Math.pow(2, ((P.c_root ?? 60) - 69) / 12);
    const baseInc = (freq / root) * (smp.rate / rate);
    const spray = clamp01(P.c_gspray || 0);
    const prnd = clamp01(P.c_gpitch || 0);
    const glen = Math.max(32, size * rate);
    const interval = rate / Math.max(0.5, dens);
    const overlap = Math.max(1, dens * size);
    const gain = level / Math.sqrt(overlap);
    for (let i = 0; i < count; i++) outL[i] = outR[i] = 0;
    // spawn
    for (let i = 0; i < count; i++) {
      v.gTimer -= 1;
      if (v.gTimer <= 0) {
        v.gTimer += interval * (0.6 + 0.8 * Math.random());
        const gslot = v.grains.find((x) => !x.on);
        if (gslot) {
          const p = frac(posN + (Math.random() - 0.5) * spray * 0.4);
          gslot.on = true;
          gslot.pos = p * (len - 2);
          gslot.inc = baseInc * Math.pow(2, ((Math.random() * 2 - 1) * prnd * 12) / 12);
          gslot.age = 0;
          gslot.len = glen;
          gslot.delay = i;
          const ang = (clamp(pan + (Math.random() * 2 - 1) * spray, -1, 1) + 1) * Math.PI / 4;
          gslot.gl = Math.cos(ang) * gain; gslot.gr = Math.sin(ang) * gain;
        }
      }
    }
    for (const g of v.grains) {
      if (!g.on) continue;
      let pos = g.pos, age = g.age;
      const inv = 1 / g.len;
      for (let i = g.delay; i < count; i++) {
        const x = age * inv;
        if (x >= 1) { g.on = false; break; }
        const w = 4 * x * (1 - x);
        if (pos >= len - 1) pos -= len - 2;
        const i0 = pos | 0, fr = pos - i0;
        const s = (d[i0] + (d[i0 + 1] - d[i0]) * fr) * w;
        outL[i] += s * g.gl; outR[i] += s * g.gr;
        pos += g.inc; age++;
      }
      g.pos = pos; g.age = age; g.delay = 0;
    }
    return true;
  }

  // ---------- WebAssembly kernel ----------
  initWasm(bytes) {
    try {
      const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
      const mem = inst.exports.memory;
      this.wasm = { render: inst.exports.render, mem, top: mem.buffer.byteLength, tables: [null, null, null], buf: null, f32: null, f64: null };
      this.wasm.scratch = this.walloc(4 * 16 * 8 + 4 * 64 * 4);
      for (let i = 0; i < 3; i++) if (this.tables[i]) this.wasmUpload(i);
      this.port.postMessage({ type: 'engine', info: 'WebAssembly kernel loaded' });
    } catch (err) {
      this.wasm = null;
      this.port.postMessage({ type: 'engine', info: 'WebAssembly unavailable: ' + err.message });
    }
  }

  walloc(bytes) {
    const W = this.wasm;
    const ptr = (W.top + 15) & ~15;
    const end = ptr + bytes;
    const cur = W.mem.buffer.byteLength;
    if (end > cur) W.mem.grow(Math.ceil((end - cur) / 65536));
    W.top = end;
    return ptr;
  }

  wviews() {
    const W = this.wasm;
    if (W.buf !== W.mem.buffer) { W.buf = W.mem.buffer; W.f32 = new Float32Array(W.buf); W.f64 = new Float64Array(W.buf); }
  }

  wasmUpload(idx) {
    const W = this.wasm, t = this.tables[idx];
    const bytes = t.data.length * 4;
    let slot = W.tables[idx];
    if (!slot || slot.cap < bytes) slot = W.tables[idx] = { ptr: this.walloc(bytes), cap: bytes, src: null };
    this.wviews();
    W.f32.set(t.data, slot.ptr >> 2);
    slot.src = t.data;
  }

  osc(o, idx, ph, outL, outR, mono, count, fm) {
    const W = this.wasm;
    const slot = W && (this.P.g_engine ?? 1) ? W.tables[idx] : null;
    if (!slot || slot.src !== o.data) { renderWT(o, ph, outL, outR, mono, count, fm); return; }
    this.wviews();
    const f32 = W.f32, f64 = W.f64, sp = W.scratch;
    const N = o.uni;
    const p8 = sp >> 3;
    for (let u = 0; u < N; u++) { f64[p8 + u] = ph[u]; f64[p8 + 16 + u] = o.inc[u]; f64[p8 + 32 + u] = o.gl[u]; f64[p8 + 48 + u] = o.gr[u]; }
    const oL = sp + 512, oR = sp + 768, oM = sp + 1024, fP = sp + 1280;
    if (fm) f32.set(fm.subarray(0, count), fP >> 2);
    W.render(slot.ptr, o.b0, o.b1, o.ff, o.mode, o.amt, o.qSteps, N, sp, sp + 128, sp + 256, sp + 384, oL, oR, oM, count, fP, fm ? 1 : 0);
    for (let u = 0; u < N; u++) ph[u] = f64[p8 + u];
    outL.set(f32.subarray(oL >> 2, (oL >> 2) + count));
    outR.set(f32.subarray(oR >> 2, (oR >> 2) + count));
    mono.set(f32.subarray(oM >> 2, (oM >> 2) + count));
  }

  // ---------- rendering ----------
  renderChunk(v, L, R, start, n) {
    const P = this.P;
    const sr = sampleRate;
    const dt = n / sr;
    const mod = v.mod, src = v.src, D = this.D;
    const md = (k) => { const i = D[k]; return i === undefined ? 0 : mod[i]; };

    // --- mod sources ---
    for (let i = 0; i < 4; i++) {
      const mode = P['l' + (i + 1) + '_mode'] | 0;
      let val;
      if (mode === 0) val = this.gLfoVal[i];
      else {
        val = this.lfoEval(i, v.lfo[i]);
        const ri = D['l' + (i + 1) + '_rate'];
        lfoAdvance(v.lfo[i], this.lfoRate(i, ri === undefined ? 0 : mod[ri]), dt, mode === 2);
      }
      v.lfoVal[i] = val * this.lfoGate(i, v.time);
    }
    this.fillSources(src, v);

    mod.fill(0);
    const mx = this.matrix;
    for (let i = 0; i < mx.length; i++) {
      const r = mx[i];
      let s = src[r.s];
      if (r.bi) s = s * 2 - 1;
      mod[r.d] += r.a * s;
    }

    // envelopes
    const e1Start = v.env[0].v;
    for (let e = 0; e < 3; e++) {
      const p = 'e' + (e + 1) + '_';
      envAdvance(v.env[e], P[p + 'a'], P[p + 'h'], P[p + 'd'], P[p + 's'], P[p + 'r'],
        P[p + 'ac'] || 0, P[p + 'dc'] ?? 0.6, P[p + 'rc'] ?? 0.6, dt);
    }
    const e1End = v.env[0].v;
    v.time += dt;

    // glide
    if (v.pitch !== v.target) {
      const g = v.slideTime > 0 ? v.slideTime : (P.v_glide || 0);
      if (g <= 0) v.pitch = v.target;
      else {
        v.pitch += (v.target - v.pitch) * (1 - Math.exp(-dt / (g / 4)));
        if (Math.abs(v.target - v.pitch) < 0.001) v.pitch = v.target;
      }
    }
    const base = v.pitch + this.bend * (P.v_bend || 2) + (P.g_mpe ? v.vbend * (P.g_mpebend || 48) : 0);

    // --- oscillators ---
    const os = P.g_quality ? 2 : 1;
    const cnt = n * os;
    const oA = this.setupWT('a', this.oscA, this.tables[0], base, mod, this.dA, sr, os);
    const oB = this.setupWT('b', this.oscB, this.tables[1], base, mod, this.dB, sr, os);
    v.wtA = oA.on ? oA.wt : clamp01(P.a_wt + md('a_wt'));
    v.wtB = oB.on ? oB.wt : clamp01(P.b_wt + md('b_wt'));
    const aFM = oA.on && oA.mode === 7, bFM = oB.on && oB.mode === 7;
    if (bFM && !aFM) {
      if (oA.on) this.osc(oA, 0, v.phA, this.bAL, this.bAR, this.bAM, cnt, null);
      if (oB.on) this.osc(oB, 1, v.phB, this.bBL, this.bBR, this.bBM, cnt, oA.on ? this.bAM : this.zero);
    } else {
      if (oB.on) this.osc(oB, 1, v.phB, this.bBL, this.bBR, this.bBM, cnt, bFM ? this.zero : null);
      if (oA.on) this.osc(oA, 0, v.phA, this.bAL, this.bAR, this.bAM, cnt, aFM ? (oB.on ? this.bBM : this.zero) : null);
    }

    // osc C
    let cOn = false, cFilt = true;
    if (P.c_on) {
      const cmode = P.c_mode | 0;
      const note = base + (P.c_oct | 0) * 12 + (P.c_semi | 0) + (P.c_fine || 0) / 100 + md('c_pitch') * 24;
      const freq = this.noteHz(note);
      const level = clamp01((P.c_level ?? 0.7) + md('c_level'));
      const pan = clamp((P.c_pan || 0) + md('c_pan'), -1, 1);
      v.cScan += (P.c_scan || 0) * dt * 0.5;
      let posN = (P.c_pos || 0) + md('c_pos') + v.cScan;
      posN = P.c_loop || cmode === 2 ? frac(posN) : clamp01(posN);
      v.posC = posN;
      cFilt = !!P.c_filt;
      const ang = (pan + 1) * Math.PI / 4;
      if (cmode === 0 || cmode === 3) {
        const tbl = this.tables[2];
        if (tbl) {
          const oC = this.setupWT('c', this.oscC, tbl, base, mod, this.dC, sr, os, posN);
          if (oC.on) { this.osc(oC, 2, v.phC, this.bCL, this.bCR, this.bCM, cnt, null); cOn = true; }
        }
      } else if (cmode === 1) {
        cOn = this.renderSample(v, freq, Math.cos(ang) * level, Math.sin(ang) * level, this.bCL, this.bCR, cnt, sr * os);
      } else {
        const size = clamp((P.c_gsize ?? 0.12) * Math.pow(2, md('c_gsize') * 3), 0.005, 1);
        const dens = clamp((P.c_gdens ?? 20) * Math.pow(2, md('c_gdens') * 3), 0.5, 400);
        cOn = this.renderGranular(v, freq, pan, level, posN, size, dens, this.bCL, this.bCR, cnt, sr * os);
      }
    }

    // combine into filter / direct streams at base rate (with decimation in HQ)
    const oFL = this.oFL, oFR = this.oFR, oDL = this.oDL, oDR = this.oDR;
    const aF = oA.filt, bF = oB.filt;
    const dec = v.dec, q1 = this.dq1, q2 = this.dq2;
    for (let j = 0, i = 0; j < cnt; j++) {
      let fL = 0, fR = 0, dL = 0, dR = 0;
      if (oA.on) { if (aF) { fL += this.bAL[j]; fR += this.bAR[j]; } else { dL += this.bAL[j]; dR += this.bAR[j]; } }
      if (oB.on) { if (bF) { fL += this.bBL[j]; fR += this.bBR[j]; } else { dL += this.bBL[j]; dR += this.bBR[j]; } }
      if (cOn) { if (cFilt) { fL += this.bCL[j]; fR += this.bCR[j]; } else { dL += this.bCL[j]; dR += this.bCR[j]; } }
      if (os === 1) { oFL[j] = fL; oFR[j] = fR; oDL[j] = dL; oDR[j] = dR; continue; }
      // 4th-order lowpass on each of the 4 streams, keep every 2nd sample
      fL = decim(dec, 0, fL, q1, q2); fR = decim(dec, 4, fR, q1, q2);
      dL = decim(dec, 8, dL, q1, q2); dR = decim(dec, 12, dR, q1, q2);
      if (j & 1) { oFL[i] = fL; oFR[i] = fR; oDL[i] = dL; oDR[i] = dR; i++; }
    }

    // sub
    const subOn = !!P.sub_on;
    const subInc = subOn ? this.noteHz(base + (P.sub_oct | 0) * 12) / sr : 0;
    const subShape = P.sub_shape | 0;
    const subLvl = subOn ? clamp01(P.sub_level + md('sub_level')) : 0;
    const subAng = (clamp(P.sub_pan || 0, -1, 1) + 1) * Math.PI / 4;
    const subL = Math.cos(subAng) * subLvl, subR = Math.sin(subAng) * subLvl;
    const subF = !!P.sub_filt;
    // noise
    const nOn = !!P.n_on;
    const nLvl = nOn ? clamp01(P.n_level + md('n_level')) : 0;
    const nAng = (clamp(P.n_pan || 0, -1, 1) + 1) * Math.PI / 4;
    const nL = Math.cos(nAng) * nLvl, nR = Math.sin(nAng) * nLvl;
    const nPink = (P.n_type | 0) === 1;
    const nF = !!P.n_filt;

    // filters
    const keyOff = (base - 60) / 120;
    const c1 = this.fc1, c2 = this.fc2;
    c1.on = !!P.f_on; c2.on = !!P.f2_on;
    if (c1.on) prepFilter(c1, P.f_type | 0, clamp01(P.f_cut + md('f_cut') + (P.f_key || 0) * keyOff),
      clamp01(P.f_res + md('f_res')), clamp01(P.f_drive + md('f_drive')), clamp01(P.f_mix + md('f_mix')), sr);
    if (c2.on) prepFilter(c2, P.f2_type | 0, clamp01(P.f2_cut + md('f2_cut') + (P.f2_key || 0) * keyOff),
      clamp01(P.f2_res + md('f2_res')), clamp01(P.f2_drive + md('f2_drive')), clamp01(P.f2_mix + md('f2_mix')), sr);
    const parallel = (P.f_route | 0) === 1 && c1.on && c2.on;
    const fl = v.flt;

    // amp
    const velAmt = P.v_velamp ?? 1;
    const velGain = 1 - velAmt + velAmt * v.vel;
    const ampMod = clamp(1 + md('amp'), 0, 2);
    const ampK = 0.28 * velGain * ampMod;
    let amp = e1Start * ampK;
    const ampStep = (e1End * ampK - amp) / n;

    for (let i = 0; i < n; i++) {
      let fL = oFL[i], fR = oFR[i], dL = oDL[i], dR = oDR[i];
      if (subOn) {
        const p = v.subPh;
        let s;
        switch (subShape) {
          case 0: s = Math.sin(TAU * p); break;
          case 1: s = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4; break;
          case 2: s = 2 * p - 1 - polyBlep(p, subInc); break;
          default: {
            s = p < 0.5 ? 1 : -1;
            s += polyBlep(p, subInc);
            let q = p + 0.5; if (q >= 1) q -= 1;
            s -= polyBlep(q, subInc);
          }
        }
        let np = p + subInc; if (np >= 1) np -= 1; v.subPh = np;
        if (subF) { fL += s * subL; fR += s * subR; } else { dL += s * subL; dR += s * subR; }
      }
      if (nOn) {
        let w = Math.random() * 2 - 1;
        if (nPink) {
          const b = v.pink;
          b[0] = 0.99886 * b[0] + w * 0.0555179; b[1] = 0.99332 * b[1] + w * 0.0750759;
          b[2] = 0.96900 * b[2] + w * 0.1538520; b[3] = 0.86650 * b[3] + w * 0.3104856;
          b[4] = 0.55000 * b[4] + w * 0.5329522; b[5] = -0.7616 * b[5] - w * 0.0168980;
          w = (b[0] + b[1] + b[2] + b[3] + b[4] + b[5] + b[6] + w * 0.5362) * 0.11;
          b[6] = w * 0.115926;
        }
        if (nF) { fL += w * nL; fR += w * nR; } else { dL += w * nL; dR += w * nR; }
      }
      let oL = fL, oR = fR;
      if (parallel) {
        oL = (tickFilter(c1, fl[0], fL) + tickFilter(c2, fl[2], fL)) * 0.7;
        oR = (tickFilter(c1, fl[1], fR) + tickFilter(c2, fl[3], fR)) * 0.7;
      } else {
        if (c1.on) { oL = tickFilter(c1, fl[0], oL); oR = tickFilter(c1, fl[1], oR); }
        if (c2.on) { oL = tickFilter(c2, fl[2], oL); oR = tickFilter(c2, fl[3], oR); }
      }
      L[start + i] += (oL + dL) * amp;
      R[start + i] += (oR + dR) * amp;
      amp += ampStep;
    }

    for (const f of fl) if (!(Math.abs(f.s[0]) < 1e6) || !(Math.abs(f.s[1]) < 1e6) || !(Math.abs(f.s[3]) < 1e6)) { f.s.fill(0); if (f.buf) f.buf.fill(0); }
  }

  fillSources(src, v) {
    const P = this.P, S = this.S;
    const set = (k, val) => { const i = S[k]; if (i !== undefined) src[i] = val; };
    set('env1', v ? v.env[0].v : 0); set('env2', v ? v.env[1].v : 0); set('env3', v ? v.env[2].v : 0);
    set('lfo1', v ? v.lfoVal[0] : this.gLfoVal[0]); set('lfo2', v ? v.lfoVal[1] : this.gLfoVal[1]);
    set('lfo3', v ? v.lfoVal[2] : this.gLfoVal[2]); set('lfo4', v ? v.lfoVal[3] : this.gLfoVal[3]);
    set('vel', v ? v.vel : 0); set('note', v ? v.note / 127 : 0.5); set('modwheel', this.modwheel);
    set('macro1', P.m1 || 0); set('macro2', P.m2 || 0); set('macro3', P.m3 || 0); set('macro4', P.m4 || 0);
    set('random', v ? v.rand : 0); set('bend', (this.bend + 1) * 0.5);
    set('pressure', Math.max(this.chanPress, v ? v.press : 0));
    set('slide', v && v.slideSet ? v.slide : this.slide);
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const L = out[0], R = out[1] || out[0];
    const n = L.length;
    L.fill(0); if (R !== L) R.fill(0);
    const P = this.P;
    if (P.e1_a === undefined) return true;

    this.genTick(this.time + n);

    const dtB = n / sampleRate;
    for (let i = 0; i < 4; i++) {
      const st = this.gLfo[i];
      this.gLfoVal[i] = this.lfoEval(i, st);
      lfoAdvance(st, this.lfoRate(i, 0), dtB, false);
    }

    let newest = null, count = 0;
    for (const v of this.voices) {
      if (!v.active) continue;
      for (let c = 0; c < n; c += CHUNK) {
        this.renderChunk(v, L, R, c, Math.min(CHUNK, n - c));
        if (v.env[0].stage === 0) { v.active = false; v.gate = false; break; }
      }
      if (v.active) { count++; if (!newest || v.age > newest.age) newest = v; }
    }

    const master = P.master ?? 0.8;
    for (let i = 0; i < n; i++) { L[i] *= master; if (R !== L) R[i] *= master; }

    // global modulation for FX (second output, one channel per FX destination)
    const fxOut = outputs[1];
    if (fxOut && fxOut.length) {
      const gs = this.gsrc;
      if (newest) gs.set(newest.src); else this.fillSources(gs, null);
      const vals = this.fxVals;
      vals.fill(0);
      for (const r of this.fxMatrix) { let s = gs[r.s]; if (r.bi) s = s * 2 - 1; vals[r.d] += r.a * s; }
      for (let c = 0; c < fxOut.length && c < vals.length; c++) {
        const ch = fxOut[c], a = this.fxPrev[c], b = vals[c], st = (b - a) / n;
        for (let i = 0; i < n; i++) ch[i] = a + st * i;
        this.fxPrev[c] = b;
      }
    }

    this.time += n;

    if ((++this.blockCount & 7) === 0) {
      const lfoPh = [], lfoV = [];
      for (let i = 0; i < 4; i++) {
        const mode = P['l' + (i + 1) + '_mode'] | 0;
        const off = P['l' + (i + 1) + '_phase'] || 0;
        if (mode === 0 || !newest) { lfoPh.push(frac(this.gLfo[i].ph + off)); lfoV.push(newest ? newest.lfoVal[i] : this.gLfoVal[i]); }
        else { lfoPh.push(mode === 2 ? Math.min(1, newest.lfo[i].ph) : frac(newest.lfo[i].ph + off)); lfoV.push(newest.lfoVal[i]); }
      }
      this.port.postMessage({
        type: 'viz', voices: count,
        wtA: newest ? newest.wtA : null, wtB: newest ? newest.wtB : null, posC: newest ? newest.posC : null,
        lfoPh, lfoV,
        env: newest ? [newest.env[0].v, newest.env[1].v, newest.env[2].v] : [0, 0, 0],
        mod: newest ? Array.from(newest.mod) : null,
        step: this.gen.running ? (this.gen.step - 1) : -1,
      });
    }
    return true;
  }
}

registerProcessor('sonvalt-synth', SonvaltProcessor);
