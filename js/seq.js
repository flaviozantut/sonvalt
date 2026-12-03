// Step sequencer piano roll (+ velocity lane). Notes are semitone offsets relative to the
// lowest held key (or C3 when the sequencer runs latched without keys).
import { setupCanvas } from './ui.js';

export const SEQ_LOW = -12, SEQ_HIGH = 24;
const ROWS = SEQ_HIGH - SEQ_LOW + 1;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function emptySeq() { return Array.from({ length: 32 }, () => ({ notes: [], vel: 0.8 })); }

export class SeqEditor {
  constructor(rollCv, velCv, getState, onChange) {
    this.roll = rollCv;
    this.velCv = velCv;
    this.get = getState; // () => { steps, count, playStep }
    this.onChange = onChange;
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

    let vdrag = false;
    const setVel = (e) => {
      const r = this.velCv.getBoundingClientRect();
      const { count, steps } = this.get();
      const gutter = 34;
      const step = Math.floor(((e.clientX - r.left - gutter) / (r.width - gutter)) * count);
      if (step < 0 || step >= count) return;
      steps[step].vel = Math.max(0.05, Math.min(1, 1 - (e.clientY - r.top) / r.height));
      this.onChange();
      this.render();
    };
    this.velCv.addEventListener('pointerdown', (e) => { vdrag = true; this.velCv.setPointerCapture(e.pointerId); setVel(e); });
    this.velCv.addEventListener('pointermove', (e) => { if (vdrag) setVel(e); });
    this.velCv.addEventListener('pointerup', () => { vdrag = false; });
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
        g.fillStyle = `rgba(57,213,255,${0.45 + 0.55 * steps[s].vel})`;
        g.fillRect(gutter + s * cw + 1.5, r * rh + 1, cw - 3, rh - 2);
      }
    }
    // velocity lane
    ({ ctx: g, w, h } = setupCanvas(this.velCv));
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#5d6772';
    g.font = '9px ui-monospace, Menlo, monospace';
    g.fillText('VEL', 4, h / 2 + 3);
    for (let s = 0; s < count; s++) {
      const v = steps[s].vel, bh = v * (h - 2);
      g.fillStyle = steps[s].notes.length ? '#ffcf4a' : 'rgba(255,207,74,.25)';
      g.fillRect(gutter + s * cw + 2, h - bh, cw - 4, bh);
    }
  }
}
