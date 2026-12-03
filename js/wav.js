// WAV (RIFF PCM) encoding and small helpers for recorded audio.

/**
 * Encodes Float32 channels as a PCM WAV file. 16-bit output is TPDF-dithered; 24-bit is not
 * (its noise floor is already far below audibility). `rng` is injectable for tests.
 */
export function encodeWav({ channels, sampleRate, bitDepth = 24, rng = Math.random }) {
  if (bitDepth !== 16 && bitDepth !== 24) throw new Error('bitDepth must be 16 or 24');
  const nch = channels.length;
  const frames = channels[0]?.length ?? 0;
  const bps = bitDepth / 8;
  const dataBytes = frames * nch * bps;
  const buf = new ArrayBuffer(44 + dataBytes + (dataBytes & 1));
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, buf.byteLength - 8, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nch * bps, true);
  v.setUint16(32, nch * bps, true); v.setUint16(34, bitDepth, true);
  str(36, 'data'); v.setUint32(40, dataBytes, true);

  const max = bitDepth === 16 ? 32767 : 8388607;
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      let x = channels[c][i] * max;
      if (bitDepth === 16) x += rng() - rng();   // TPDF dither, ±1 LSB
      let q = Math.round(x);
      if (q > max) q = max; else if (q < -max - 1) q = -max - 1;
      if (bitDepth === 16) v.setInt16(o, q, true);
      else { v.setUint8(o, q & 0xff); v.setUint8(o + 1, (q >> 8) & 0xff); v.setUint8(o + 2, (q >> 16) & 0xff); }
      o += bps;
    }
  }
  return new Uint8Array(buf);
}

/** Reads back a PCM WAV made by encodeWav (used by tests and for sanity checks). */
export function decodeWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(...bytes.subarray(o, o + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let o = 12, fmt = null;
  while (o + 8 <= bytes.length) {
    const id = tag(o), size = v.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { nch: v.getUint16(o + 10, true), sampleRate: v.getUint32(o + 12, true), bitDepth: v.getUint16(o + 22, true) };
    if (id === 'data' && fmt) {
      const bps = fmt.bitDepth / 8, frames = Math.floor(size / (bps * fmt.nch));
      const max = fmt.bitDepth === 16 ? 32768 : 8388608;
      const channels = Array.from({ length: fmt.nch }, () => new Float32Array(frames));
      let p = o + 8;
      for (let i = 0; i < frames; i++) for (let c = 0; c < fmt.nch; c++) {
        let q;
        if (bps === 2) q = v.getInt16(p, true);
        else { q = bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16); if (q & 0x800000) q |= ~0xffffff; }
        channels[c][i] = q / max;
        p += bps;
      }
      return { sampleRate: fmt.sampleRate, bitDepth: fmt.bitDepth, channels };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('WAV has no data');
}

/** Removes leading and trailing audio below `thresholdDb` (all channels), keeping a short fade margin. */
export function trimSilence(channels, { thresholdDb = -60, sampleRate = 48000, marginMs = 5 } = {}) {
  const th = Math.pow(10, thresholdDb / 20);
  const n = channels[0]?.length ?? 0;
  const loud = (i) => channels.some((ch) => Math.abs(ch[i]) > th);
  let a = 0, b = n - 1;
  while (a < n && !loud(a)) a++;
  if (a >= n) return channels.map(() => new Float32Array(0));
  while (b > a && !loud(b)) b--;
  const m = Math.round((marginMs / 1000) * sampleRate);
  a = Math.max(0, a - m);
  b = Math.min(n - 1, b + m);
  return channels.map((ch) => ch.slice(a, b + 1));
}

export function toMono(channels) {
  if (channels.length === 1) return Float32Array.from(channels[0]);
  const n = channels[0].length, out = new Float32Array(n), g = 1 / channels.length;
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i] * g;
  return out;
}

/** Concatenates recorded chunks ([[L, R], [L, R], ...]) into whole channels. */
export function joinChunks(chunks, nch = 2) {
  const total = chunks.reduce((s, c) => s + c[0].length, 0);
  const out = Array.from({ length: nch }, () => new Float32Array(total));
  let o = 0;
  for (const c of chunks) { for (let k = 0; k < nch; k++) out[k].set(c[k] || c[0], o); o += c[0].length; }
  return out;
}

export function peakDb(channels) {
  let p = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i]));
  return p > 0 ? 20 * Math.log10(p) : -Infinity;
}
