// Wavetable generation: procedural tables + band-limited mipmaps via FFT.
export const TSIZE = 2048;
export const MIPS = 11;
export const FRAMES = 64;
const TAU = Math.PI * 2;

// ---------- FFT (radix-2, in place) ----------
export function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (inverse ? TAU : -TAU) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/**
 * Build a mipmapped wavetable from a frame generator or from raw frames.
 * Layout: data[((level * F) + frame) * TSIZE + i]
 */
export function buildTable(frameCount, fill) {
  const F = frameCount;
  const data = new Float32Array(F * MIPS * TSIZE);
  const x = new Float64Array(TSIZE);
  const re = new Float64Array(TSIZE), im = new Float64Array(TSIZE);
  const r2 = new Float64Array(TSIZE), i2 = new Float64Array(TSIZE);
  for (let f = 0; f < F; f++) {
    x.fill(0);
    fill(f, F === 1 ? 0 : f / (F - 1), x);
    re.set(x); im.fill(0);
    fft(re, im, false);
    re[0] = 0; im[0] = 0;
    let scale = 0;
    for (let L = 0; L < MIPS; L++) {
      const maxH = Math.max(1, 1024 >> L);
      r2.fill(0); i2.fill(0);
      for (let k = 1; k <= maxH && k < TSIZE / 2; k++) {
        r2[k] = re[k]; i2[k] = im[k];
        r2[TSIZE - k] = re[TSIZE - k]; i2[TSIZE - k] = im[TSIZE - k];
      }
      fft(r2, i2, true);
      if (L === 0) {
        let peak = 0;
        for (let i = 0; i < TSIZE; i++) { const a = Math.abs(r2[i]); if (a > peak) peak = a; }
        scale = peak > 1e-9 ? 1 / peak : 0;
      }
      const off = (L * F + f) * TSIZE;
      for (let i = 0; i < TSIZE; i++) data[off + i] = r2[i] * scale;
    }
  }
  return { frames: F, data };
}

// ---------- shape helpers ----------
const sine = (p) => Math.sin(TAU * p);
const tri = (p) => (p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4);
const saw = (p) => (p < 0.5 ? 2 * p : 2 * p - 2);
const pulse = (p, w) => (p < w ? 1 : -1);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function additive(x, amps, phases) {
  const N = x.length;
  for (let h = 1; h < amps.length; h++) {
    const a = amps[h];
    if (Math.abs(a) < 1e-5) continue;
    const ph = phases ? phases[h] : 0;
    for (let i = 0; i < N; i++) x[i] += a * Math.sin(TAU * h * i / N + ph);
  }
}

const gauss = (x, mu, w) => Math.exp(-((x - mu) * (x - mu)) / (2 * w * w));

// Each generator: (frameIndex, t in [0,1], out Float64Array)
const GENERATORS = {
  'Basic Shapes': (f, t, x) => {
    const s = t * 4, k = Math.min(3, Math.floor(s)), fr = s - k;
    const shp = [sine, tri, saw, (p) => pulse(p, 0.5), (p) => pulse(p, 0.12)];
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      x[i] = shp[k](p) * (1 - fr) + shp[k + 1](p) * fr;
    }
  },
  'PWM': (f, t, x) => {
    const w = 0.5 - t * 0.47;
    for (let i = 0; i < x.length; i++) x[i] = pulse(i / x.length, w);
  },
  'Hard Sync': (f, t, x) => {
    const ratio = 1 + t * 7;
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      const q = (p * ratio) % 1;
      x[i] = (2 * q - 1) * (1 - p * 0.15);
    }
  },
  'Harmonic Sweep': (f, t, x) => {
    const count = 1 + t * 79;
    const amps = new Float64Array(81);
    for (let h = 1; h <= 80; h++) {
      const fade = Math.max(0, Math.min(1, count - h + 1));
      amps[h] = fade / h;
    }
    additive(x, amps);
  },
  'Formant': (f, t, x) => {
    const h1 = 2 + t * 22;
    const decay = 5 + t * 3;
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      x[i] = Math.exp(-p * decay) * Math.sin(TAU * h1 * p) + 0.5 * Math.exp(-p * decay * 1.5) * Math.sin(TAU * h1 * 1.7 * p);
    }
  },
  'Vowel': (f, t, x) => {
    // morph through formant pairs (in harmonic numbers, ~110 Hz fundamental)
    const V = [[7, 10], [4, 20], [3, 21], [4.5, 8], [3, 7], [7, 10]];
    const s = t * (V.length - 1), k = Math.min(V.length - 2, Math.floor(s)), fr = s - k;
    const F1 = V[k][0] + (V[k + 1][0] - V[k][0]) * fr;
    const F2 = V[k][1] + (V[k + 1][1] - V[k][1]) * fr;
    const amps = new Float64Array(64);
    for (let h = 1; h < 64; h++) amps[h] = (1 / Math.sqrt(h)) * (0.08 + gauss(h, F1, 1.4) + 0.7 * gauss(h, F2, 2.2) + 0.25 * gauss(h, 28, 4));
    additive(x, amps);
  },
  'FM Sweep': (f, t, x) => {
    const I = t * 7;
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      x[i] = Math.sin(TAU * p + I * Math.sin(TAU * 2 * p));
    }
  },
  'FM Metal': (f, t, x) => {
    const I = 0.5 + t * 5;
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      x[i] = Math.sin(TAU * p + I * Math.sin(TAU * 5 * p + 0.7 * Math.sin(TAU * 3 * p)));
    }
  },
  'Wavefold': (f, t, x) => {
    const gain = 1 + t * 10;
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      x[i] = Math.sin(gain * (0.6 * sine(p) + 0.4 * tri(p)) * Math.PI / 2);
    }
  },
  'Bitcrush': (f, t, x) => {
    const steps = Math.max(1, Math.round(Math.pow(2, 6 - t * 5.5)));
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      const s = 0.5 * sine(p) + 0.5 * saw(p);
      x[i] = Math.round(s * steps) / steps;
    }
  },
  'Glass': (f, t, x) => {
    const r = rng(1337);
    const H = 48;
    const a1 = [], a2 = [], ph = [];
    for (let h = 0; h <= H; h++) { a1.push(r()); a2.push(r()); ph.push(r() * TAU); }
    const amps = new Float64Array(H + 1);
    for (let h = 1; h <= H; h++) {
      const odd = h % 2 ? 1 : 0.35 + t * 0.65;
      const a = a1[h] * (1 - t) + a2[h] * t;
      amps[h] = (a * a * odd) / Math.pow(h, 0.8);
    }
    amps[1] = 1;
    additive(x, amps, ph);
  },
  'Growl': (f, t, x) => {
    const r = rng(42);
    for (let i = 0; i < x.length; i++) {
      const p = i / x.length;
      const sw = saw(p);
      const fold = Math.sin(sw * (1 + t * 6) * Math.PI);
      const vow = Math.sin(TAU * p * (3 + t * 9)) * Math.exp(-p * 3);
      x[i] = 0.55 * fold + 0.45 * vow + 0.02 * (r() - 0.5);
    }
  },
  'Saw Stack': (f, t, x) => {
    const amps = new Float64Array(160);
    const r2 = 1 + t * 1.01; // second saw ratio sweeps to an octave
    for (let h = 1; h < 160; h++) amps[h] += 1 / h;
    const N = x.length;
    additive(x, amps);
    for (let i = 0; i < N; i++) {
      const p = (i / N) * Math.round(r2 * 4) / 4;
      x[i] += 0.6 * saw(p % 1) * t;
    }
  },
};

export const TABLE_NAMES = Object.keys(GENERATORS);

const cache = new Map();

export function getTable(name) {
  if (cache.has(name)) return cache.get(name);
  const gen = GENERATORS[name] || GENERATORS['Basic Shapes'];
  const tbl = buildTable(FRAMES, (f, t, x) => gen(f, t, x));
  cache.set(name, tbl);
  return tbl;
}

/** Build a wavetable from decoded audio samples (single cycle or multi-frame). */
export function tableFromSamples(name, samples) {
  let frames;
  if (samples.length < TSIZE * 2) {
    // single cycle: resample to TSIZE
    const src = samples;
    frames = [(x) => {
      for (let i = 0; i < TSIZE; i++) {
        const pos = (i / TSIZE) * src.length;
        const i0 = Math.floor(pos), fr = pos - i0;
        x[i] = src[i0 % src.length] * (1 - fr) + src[(i0 + 1) % src.length] * fr;
      }
    }];
  } else {
    const total = Math.floor(samples.length / TSIZE);
    const count = Math.min(total, 256);
    frames = [];
    for (let k = 0; k < count; k++) {
      const fi = Math.round((k / Math.max(1, count - 1)) * (total - 1));
      frames.push((x) => { for (let i = 0; i < TSIZE; i++) x[i] = samples[fi * TSIZE + i]; });
    }
  }
  const tbl = buildTable(frames.length, (f, t, x) => frames[f](x));
  cache.set(name, tbl);
  return tbl;
}



export function hasTable(name) { return cache.has(name) || name in GENERATORS; }
export const isBuiltin = (name) => name in GENERATORS;

/** Copy of the level-0 (full bandwidth) frames of a table: Float32Array(F * TSIZE). */
export function getFrames(name) {
  const t = getTable(name);
  return { frames: t.frames, data: t.data.slice(0, t.frames * TSIZE) };
}

/** Build and cache a table from raw frames (Float32Array of F * TSIZE). */
export function tableFromFrames(name, data, F) {
  const tbl = buildTable(F, (f, t, x) => { for (let i = 0; i < TSIZE; i++) x[i] = data[f * TSIZE + i]; });
  cache.set(name, tbl);
  return tbl;
}

// ---------- serialization (Int16 + base64) for presets ----------
function f32ToB64(arr) {
  const i16 = new Int16Array(arr.length);
  let peak = 0;
  for (let i = 0; i < arr.length; i++) peak = Math.max(peak, Math.abs(arr[i]));
  const sc = peak > 0 ? 32767 / peak : 1;
  for (let i = 0; i < arr.length; i++) i16[i] = Math.round(arr[i] * sc);
  const bytes = new Uint8Array(i16.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { b64: btoa(bin), peak };
}
function b64ToF32(b64, peak) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const i16 = new Int16Array(bytes.buffer);
  const out = new Float32Array(i16.length);
  const sc = (peak || 32767) / 32767;
  for (let i = 0; i < i16.length; i++) out[i] = i16[i] * sc;
  return out;
}
export function serializeTable(name) {
  const { frames, data } = getFrames(name);
  const { b64, peak } = f32ToB64(data);
  return { frames, peak, data: b64 };
}
export function loadSerializedTable(name, obj) {
  if (!obj || !obj.data) return false;
  tableFromFrames(name, b64ToF32(obj.data, obj.peak), obj.frames);
  return true;
}
export function serializeSample(smp) {
  const { b64, peak } = f32ToB64(smp.data);
  return { rate: smp.rate, name: smp.name, root: smp.root, peak, data: b64 };
}
export function deserializeSample(obj) {
  return { rate: obj.rate, name: obj.name, root: obj.root, data: b64ToF32(obj.data, obj.peak) };
}

// ---------- spectral resynthesis: sample → pitch-tracking wavetable ----------
export function spectralTable(name, samples, rate, rootHz, F = 64) {
  const W = 4096;
  const re = new Float64Array(W), im = new Float64Array(W);
  const win = new Float64Array(W);
  for (let i = 0; i < W; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (W - 1));
  const r = rng(99);
  const phases = new Float64Array(1024);
  for (let h = 0; h < 1024; h++) phases[h] = r() * 2 * Math.PI;
  const span = Math.max(1, samples.length - W);
  const maxH = Math.min(512, Math.floor(rate / 2 / rootHz));
  const binHz = rate / W;
  const tbl = buildTable(F, (f, t, x) => {
    const start = Math.floor(t * span);
    for (let i = 0; i < W; i++) { re[i] = (samples[start + i] || 0) * win[i]; im[i] = 0; }
    fft(re, im, false);
    const mag = (bin) => {
      const b0 = Math.floor(bin), fr = bin - b0;
      if (b0 + 1 >= W / 2) return 0;
      const m0 = Math.hypot(re[b0], im[b0]), m1 = Math.hypot(re[b0 + 1], im[b0 + 1]);
      return m0 + (m1 - m0) * fr;
    };
    for (let h = 1; h <= maxH; h++) {
      // take the strongest bin around each harmonic so slightly detuned material still resolves
      const c = (h * rootHz) / binHz;
      const a = Math.max(mag(c - 0.5), mag(c), mag(c + 0.5));
      if (a < 1e-6) continue;
      const ph = phases[h];
      for (let i = 0; i < TSIZE; i++) x[i] += a * Math.sin((2 * Math.PI * h * i) / TSIZE + ph);
    }
  });
  cache.set(name, tbl);
  return tbl;
}

// ---------- built-in sample for osc C: an evolving vowel pad (root C3) ----------
export function makeDefaultSample(rate = 48000) {
  const len = Math.floor(rate * 3);
  const out = new Float32Array(len);
  const f0 = 130.8128;
  const H = 40;
  const V = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240]];
  const ph = new Float64Array(H + 1);
  const r = rng(7);
  for (let h = 1; h <= H; h++) ph[h] = r() * 6.283;
  const BLK = 256;
  const amps = new Float64Array(H + 1);
  let vib = 0;
  for (let b = 0; b < len; b += BLK) {
    const t = b / len;
    const pos = t * 4, i0 = Math.min(3, Math.floor(pos)), fr = pos - i0;
    const F = [0, 1, 2].map((k) => V[i0][k] + (V[i0 + 1][k] - V[i0][k]) * fr);
    for (let h = 1; h <= H; h++) {
      const fh = h * f0;
      amps[h] = (1 / Math.sqrt(h)) * (0.05 + Math.exp(-(((fh - F[0]) / 120) ** 2)) + 0.6 * Math.exp(-(((fh - F[1]) / 180) ** 2)) + 0.3 * Math.exp(-(((fh - F[2]) / 260) ** 2)));
    }
    const env = Math.min(1, t * 12) * Math.min(1, (1 - t) * 10);
    for (let i = b; i < Math.min(len, b + BLK); i++) {
      vib += (2 * Math.PI * 5.2) / rate;
      const fm = 1 + 0.006 * Math.sin(vib) * Math.min(1, t * 3);
      let sum = 0;
      for (let h = 1; h <= H; h++) {
        ph[h] += (2 * Math.PI * h * f0 * fm) / rate;
        sum += amps[h] * Math.sin(ph[h]);
      }
      out[i] = (sum * 0.22 + (r() - 0.5) * 0.02) * env;
    }
  }
  return { data: out, rate, name: 'Vowel Pad (built-in)', root: 48 };
}
