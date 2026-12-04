// Preset links: the preset as compact JSON, deflate-compressed and base64url-encoded into the
// URL fragment (#p=...), so it never reaches a server. Embedded wavetables and samples are left
// out (they would make links hundreds of KB long); Export covers those.
import { sanitizePreset } from './preset-schema.js';

export const SHARE_PREFIX = '#p=';
export const MAX_SHARE_JSON = 64 * 1024;
const MAX_SHARE_CHARS = 32 * 1024;

/**
 * Drops what the receiver can rebuild: params equal to their defaults, default LFO shapes,
 * empty sequencer steps. Returns { data, dropped } where dropped lists what could not travel.
 */
export function compactPreset(p, { defaults = {}, defaultLfo = null, fxOrder = null } = {}) {
  const dropped = [];
  const out = { v: 2, name: p.name };
  if (p.tags?.length) out.tags = p.tags;
  const params = {};
  for (const [k, v] of Object.entries(p.params || {})) if (defaults[k] !== v) params[k] = v;
  out.params = params;
  if (p.matrix?.length) out.matrix = p.matrix.map(({ src, dst, amt, bi }) => (bi ? { src, dst, amt, bi: true } : { src, dst, amt }));
  const custom = new Set(Object.keys(p.customTables || {}));
  if (p.tables) {
    const t = {};
    for (const [o, n] of Object.entries(p.tables)) {
      if (custom.has(n)) dropped.push(`wavetable "${n}"`);
      else if (n !== 'Basic Shapes') t[o] = n;
    }
    if (Object.keys(t).length) out.tables = t;
  }
  if (p.sample) dropped.push(`sample "${p.sample.name || 'custom'}"`);
  if (p.lfoPoints && defaultLfo) {
    const def = JSON.stringify(defaultLfo);
    const lfo = p.lfoPoints.map((pts) => (JSON.stringify(pts) === def ? 0 : pts));
    if (lfo.some((x) => x !== 0)) out.lfoPoints = lfo;
  } else if (p.lfoPoints) out.lfoPoints = p.lfoPoints;
  if (p.seq?.some((st) => st.notes?.length)) {
    out.seq = p.seq.map((st) => {
      const s = { notes: st.notes };
      if (st.vel !== 0.8) s.vel = st.vel;
      if (st.gate != null) s.gate = st.gate;
      if (st.prob != null && st.prob !== 1) s.prob = st.prob;
      if (st.ratchet != null && st.ratchet !== 1) s.ratchet = st.ratchet;
      if (st.slide) s.slide = true;
      return s;
    });
  }
  if (p.fxOrder && (!fxOrder || p.fxOrder.join() !== fxOrder.join())) out.fxOrder = p.fxOrder;
  if (p.tuning) out.tuning = p.tuning;
  return { data: out, dropped };
}

async function pipe(bytes, stream) {
  const s = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(s).arrayBuffer());
}

function toB64url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s) {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('invalid link');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Encodes a compacted preset into a URL fragment ('#p=...'). */
export async function encodeShare(data) {
  const json = new TextEncoder().encode(JSON.stringify(data));
  return SHARE_PREFIX + toB64url(await pipe(json, new CompressionStream('deflate-raw')));
}

/** Decodes a fragment back into a sanitized preset. Throws on anything malformed or oversized. */
export async function decodeShare(hash, opts = {}) {
  if (!hash.startsWith(SHARE_PREFIX)) throw new Error('not a preset link');
  const body = hash.slice(SHARE_PREFIX.length);
  if (body.length > MAX_SHARE_CHARS) throw new Error('link is too long');
  const ds = new DecompressionStream('deflate-raw');
  // Stop reading once the output exceeds the limit, so a tiny "zip bomb" cannot exhaust memory.
  const reader = new Blob([fromB64url(body)]).stream().pipeThrough(ds).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    let r;
    try { r = await reader.read(); } catch { throw new Error('link is corrupted'); }
    if (r.done) break;
    total += r.value.length;
    if (total > MAX_SHARE_JSON) { reader.cancel(); throw new Error('preset in link is too large'); }
    chunks.push(r.value);
  }
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  let raw;
  try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error('link is corrupted'); }
  if (raw && Array.isArray(raw.lfoPoints)) raw.lfoPoints = raw.lfoPoints.map((x) => (x === 0 ? null : x));
  delete raw?.customTables;
  delete raw?.sample;
  return sanitizePreset(raw, opts);
}
