// Step sequencer piano roll (+ velocity lane). Notes are semitone offsets relative to the
// lowest held key (or C3 when the sequencer runs latched without keys).
import { setupCanvas } from './ui.js';
import { emptyStep } from './preset-schema.js';

export const SEQ_LOW = -12, SEQ_HIGH = 24;
const ROWS = SEQ_HIGH - SEQ_LOW + 1;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function emptySeq() { return Array.from({ length: 32 }, emptyStep); }

// Per-step lanes under the piano roll. `get`/`set` work in 0..1 bar height.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const LANES = {
  vel: { label: 'VEL', title: 'Velocity', get: (st) => st.vel, set: (st, y) => { st.vel = clamp(y, 0.05, 1); }, reset: (st) => { st.vel = 0.8; }, text: (st) => `${Math.round(st.vel * 100)}%` },
  gate: {
    label: 'GATE', title: 'Gate length (empty bar = use the global Gate)',
    get: (st) => st.gate ?? null, set: (st, y) => { st.gate = clamp(y, 0.05, 1); }, reset: (st) => { st.gate = null; },
    text: (st) => (st.gate == null ? 'global' : `${Math.round(st.gate * 100)}%`),
  },
  prob: { label: 'CHANCE', title: 'Chance that the step plays', get: (st) => st.prob ?? 1, set: (st, y) => { st.prob = clamp(Math.round(y * 20) / 20, 0, 1); }, reset: (st) => { st.prob = 1; }, text: (st) => `${Math.round((st.prob ?? 1) * 100)}%` },
  ratchet: {
    label: 'RATCH', title: 'Repeats within the step (1–4)',
    get: (st) => ((st.ratchet || 1) - 1) / 3, set: (st, y) => { st.ratchet = clamp(Math.round(y * 3) + 1, 1, 4); }, reset: (st) => { st.ratchet = 1; },
    text: (st) => `×${st.ratchet || 1}`,
  },
  slide: { label: 'SLIDE', title: 'Hold into the next step and glide to it', toggle: true, get: (st) => (st.slide ? 1 : 0), set: (st, on) => { st.slide = !!on; }, reset: (st) => { st.slide = false; }, text: (st) => (st.slide ? 'slide' : 'off') },
};

export class SeqEditor {
  constructor(rollCv, velCv, getState, onChange) {
    this.roll = rollCv;
    this.velCv = velCv;
    this.get = getState; // () => { steps, count, playStep }
    this.onChange = onChange;
    this.lane = 'vel';
    this.bind();
  }

  cellAt(e) {
    const r = this.roll.getBoundingClientRect();
    const { count } = this.get();
    const gutter = 34;
    const x = e.clientX - r.left - gutter;
    if (x < 0) return null;
    const step = Math.floor((x / (r.width - gutter)) * count);
    const row = Math.floor(((e.clientY - r.top) / r.height) * ROWS);
    if (step < 0 || step >= count || row < 0 || row >= ROWS) return null;
    return { step, off: SEQ_HIGH - row };
  }

  bind() {
    let paint = null;
    this.roll.addEventListener('pointerdown', (e) => {
      const c = this.cellAt(e);
      if (!c) return;
      const st = this.get().steps[c.step];
      paint = !st.notes.includes(c.off);
      this.roll.setPointerCapture(e.pointerId);
      this.setCell(c, paint);
    });
    this.roll.addEventListener('pointermove', (e) => {
      if (paint === null) return;
      const c = this.cellAt(e);
      if (c) this.setCell(c, paint);
    });
    this.roll.addEventListener('pointerup', () => { paint = null; });

    let vdrag = false, paintSlide = null;
    const stepAt = (e) => {
      const r = this.velCv.getBoundingClientRect();
      const { count } = this.get();
      const gutter = 34;
      const step = Math.floor(((e.clientX - r.left - gutter) / (r.width - gutter)) * count);
      return step >= 0 && step < count ? { step, y: 1 - (e.clientY - r.top) / r.height } : null;
    };
    const setLane = (e) => {
      const c = stepAt(e);
      if (!c) return;
      const L = LANES[this.lane], st = this.get().steps[c.step];
      if (L.toggle) {
        if (paintSlide === null) paintSlide = !st.slide;
        L.set(st, paintSlide);
      } else L.set(st, c.y);
      this.onChange();
      this.render();
      this.velCv.title = `${L.title}: step ${c.step + 1} = ${L.text(st)}`;
    };
    this.velCv.addEventListener('pointerdown', (e) => { vdrag = true; paintSlide = null; this.velCv.setPointerCapture(e.pointerId); setLane(e); });
    this.velCv.addEventListener('pointermove', (e) => { if (vdrag) setLane(e); });
    this.velCv.addEventListener('pointerup', () => { vdrag = false; });
    this.velCv.addEventListener('dblclick', (e) => {
      const c = stepAt(e);
      if (!c) return;
      LANES[this.lane].reset(this.get().steps[c.step]);
      this.onChange();
      this.render();
    });
  }

  setLane(name) {
    if (!LANES[name]) return;
    this.lane = name;
    this.velCv.title = LANES[name].title + ' — drag to set, double-click to reset';
    this.render();
  }

  setCell(c, on) {
    const st = this.get().steps[c.step];
    const has = st.notes.includes(c.off);
    if (on && !has) st.notes.push(c.off);
    else if (!on && has) st.notes = st.notes.filter((n) => n !== c.off);
    else return;
    this.onChange();
    this.render();
  }

  render() {
    if (!this.roll.offsetParent) return;
    const { steps, count, playStep } = this.get();
    let { ctx: g, w, h } = setupCanvas(this.roll);
    const gutter = 34;
    const cw = (w - gutter) / count, rh = h / ROWS;
    g.clearRect(0, 0, w, h);
    for (let r = 0; r < ROWS; r++) {
      const off = SEQ_HIGH - r;
      const pc = ((off % 12) + 12) % 12;
      const black = [1, 3, 6, 8, 10].includes(pc);
      g.fillStyle = black ? '#0b1015' : '#111820';
      g.fillRect(gutter, r * rh, w - gutter, rh);
      g.fillStyle = black ? '#1a222b' : '#c8d1da';
      g.fillRect(0, r * rh, gutter - 4, rh - 0.5);
      if (pc === 0) {
        g.fillStyle = '#5d6772';
        g.font = '9px ui-monospace, Menlo, monospace';
        g.fillText(`${NAMES[pc]}${off >= 0 ? '+' : ''}${off / 12 | 0}`, 3, r * rh + rh - 2);
        g.fillStyle = 'rgba(255,255,255,.08)';
        g.fillRect(gutter, r * rh + rh - 1, w - gutter, 1);
      }
    }
    for (let s = 0; s <= count; s++) {
      g.fillStyle = s % 4 === 0 ? 'rgba(255,255,255,.14)' : 'rgba(255,255,255,.05)';
      g.fillRect(gutter + s * cw, 0, 1, h);
    }
    if (playStep >= 0) {
      g.fillStyle = 'rgba(57,213,255,.12)';
      g.fillRect(gutter + (playStep % count) * cw, 0, cw, h);
    }
    for (let s = 0; s < count; s++) {
      for (const off of steps[s].notes) {
        if (off < SEQ_LOW || off > SEQ_HIGH) continue;
        const r = SEQ_HIGH - off;
        const st = steps[s];
        const a = (st.prob ?? 1) < 1 ? 0.3 + 0.5 * st.prob : 1;
        g.fillStyle = `rgba(57,213,255,${(0.45 + 0.55 * st.vel) * a})`;
        const rat = st.ratchet || 1, sw = (cw - 3) / rat;
        for (let k = 0; k < rat; k++) g.fillRect(gutter + s * cw + 1.5 + k * sw, r * rh + 1, sw - (rat > 1 ? 1.5 : 0), rh - 2);
        if (st.slide) g.fillRect(gutter + s * cw + cw - 3, r * rh + rh / 2 - 1, 6, 2);
      }
    }
    // per-step lane (velocity, gate, chance, ratchet or slide)
    ({ ctx: g, w, h } = setupCanvas(this.velCv));
    g.clearRect(0, 0, w, h);
    const L = LANES[this.lane];
    g.fillStyle = '#5d6772';
    g.font = '9px ui-monospace, Menlo, monospace';
    g.fillText(L.label, 3, h / 2 + 3);
    for (let s = 0; s < count; s++) {
      const st = steps[s], v = L.get(st);
      const on = st.notes.length > 0;
      if (v === null) {   // gate: follows the global setting
        g.strokeStyle = on ? 'rgba(255,207,74,.5)' : 'rgba(255,207,74,.2)';
        g.strokeRect(gutter + s * cw + 2.5, 1.5, cw - 5, h - 3);
        continue;
      }
      const bh = L.toggle ? (v ? h - 4 : 3) : Math.max(2, v * (h - 2));
      g.fillStyle = on ? '#ffcf4a' : 'rgba(255,207,74,.25)';
      g.fillRect(gutter + s * cw + 2, h - bh, cw - 4, bh);
    }
  }
}
