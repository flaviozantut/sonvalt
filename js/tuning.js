// Scala microtuning: .scl scales and .kbm keyboard mappings → a frequency for each MIDI note.
// Format reference: https://www.huygens-fokker.org/scala/scl_format.html and help.htm#mappings

const isComment = (l) => l.trimStart().startsWith('!');
const lines = (text) => String(text).replace(/\r\n?/g, '\n').split('\n').filter((l) => !isComment(l));

/** Parses one pitch line: cents if it contains a dot, otherwise a ratio (or integer). */
function parsePitch(line) {
  const tok = line.trim().split(/\s+/)[0];
  if (!tok) throw new Error('empty pitch line');
  if (tok.includes('.')) {
    const c = Number(tok);
    if (!Number.isFinite(c)) throw new Error(`bad cents value "${tok}"`);
    return c;
  }
  const m = tok.match(/^(\d+)(?:\/(\d+))?$/);
  if (!m) throw new Error(`bad ratio "${tok}"`);
  const num = Number(m[1]), den = m[2] ? Number(m[2]) : 1;
  if (!(num > 0 && den > 0)) throw new Error(`bad ratio "${tok}"`);
  return 1200 * Math.log2(num / den);
}

/** Returns { description, cents: [degree 1..n in cents] }; the last degree is the period. */
export function parseScl(text) {
  const ls = lines(text);
  if (ls.length < 2) throw new Error('.scl file is too short');
  const description = ls[0].trim();
  const count = parseInt(ls[1].trim(), 10);
  if (!(count >= 1 && count <= 1024)) throw new Error('.scl note count must be 1–1024');
  const body = ls.slice(2).filter((l) => l.trim() !== '');
  if (body.length < count) throw new Error(`.scl lists ${body.length} of ${count} pitches`);
  const cents = body.slice(0, count).map(parsePitch);
  if (!(cents[count - 1] > 0)) throw new Error('.scl period must be above the unison');
  return { description, cents };
}

/**
 * Returns { size, first, last, middle, refNote, refFreq, degree, map } where map[i] is the scale
 * degree for keyboard position i in the pattern, or null for an unmapped key ("x").
 */
export function parseKbm(text) {
  const ls = lines(text).map((l) => l.trim()).filter((l) => l !== '');
  if (ls.length < 7) throw new Error('.kbm file is too short');
  const int = (s, name) => { const v = parseInt(s, 10); if (!Number.isFinite(v)) throw new Error(`.kbm: bad ${name}`); return v; };
  const size = int(ls[0], 'map size');
  const k = {
    size, first: int(ls[1], 'first note'), last: int(ls[2], 'last note'), middle: int(ls[3], 'middle note'),
    refNote: int(ls[4], 'reference note'), refFreq: Number(ls[5]), degree: int(ls[6], 'octave degree'), map: [],
  };
  if (!(k.refFreq > 0)) throw new Error('.kbm: bad reference frequency');
  if (size < 0 || size > 1024) throw new Error('.kbm: bad map size');
  for (let i = 0; i < size; i++) {
    const t = ls[7 + i];
    if (t === undefined || /^x/i.test(t)) k.map.push(null);
    else k.map.push(int(t, `mapping ${i}`));
  }
  return k;
}

export const STANDARD_KBM = { size: 0, first: 0, last: 127, middle: 60, refNote: 69, refFreq: 440, degree: 0, map: [] };

/** 12-TET reference: 440 Hz at A4. */
export const tet12 = (n) => 440 * Math.pow(2, (n - 69) / 12);

/**
 * Frequency table for MIDI notes 0..127 (null entries = unmapped keys, which stay silent).
 * Without a scale this is 12-TET.
 */
export function buildFreqTable(scl = null, kbm = null) {
  const out = new Float64Array(128);
  if (!scl) { for (let n = 0; n < 128; n++) out[n] = tet12(n); return out; }
  const k = kbm || STANDARD_KBM;
  const n = scl.cents.length;
  const period = scl.cents[n - 1];
  const centsOf = (deg) => {
    const oct = Math.floor(deg / n), d = deg - oct * n;
    return oct * period + (d === 0 ? 0 : scl.cents[d - 1]);
  };
  // Linear mapping (size 0) uses consecutive degrees; otherwise the pattern repeats every
  // `size` keys and moves up `degree` scale steps (or one period when degree is 0).
  const degreeOf = (note) => {
    if (k.size === 0) return note - k.middle;
    const rel = note - k.middle;
    const rep = Math.floor(rel / k.size), idx = rel - rep * k.size;
    const m = k.map[idx];
    if (m === null || m === undefined) return null;
    const step = k.degree || n;
    return rep * step + m;
  };
  const refDeg = degreeOf(k.refNote);
  const refCents = refDeg === null ? 0 : centsOf(refDeg);
  for (let note = 0; note < 128; note++) {
    const d = note < k.first || note > k.last ? null : degreeOf(note);
    out[note] = d === null ? NaN : k.refFreq * Math.pow(2, (centsOf(d) - refCents) / 1200);
  }
  return out;
}

/** Frequency for a fractional note (bends, glides) by log-interpolating the table. */
export function noteHzFrom(table, note) {
  if (note <= 0) return table[0] * Math.pow(2, note / 12);
  if (note >= 127) return table[127] * Math.pow(2, (note - 127) / 12);
  const i = Math.floor(note), f = note - i;
  const a = table[i], b = table[i + 1];
  if (f === 0 || !(b > 0)) return a;
  if (!(a > 0)) return b;
  return a * Math.pow(b / a, f);
}

/** Generates an equal division of the octave as .scl text (handy for tests and presets). */
export function edoScl(n) {
  const rows = Array.from({ length: n }, (_, i) => ((1200 * (i + 1)) / n).toFixed(5));
  return `! ${n}-EDO\n${n} equal divisions of the octave\n${n}\n!\n${rows.join('\n')}\n`;
}
