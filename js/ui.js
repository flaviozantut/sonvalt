// UI widgets: knobs, popup menu, small helpers.
import { toNorm, fromNorm } from './params.js';

const A0 = -135, A1 = 135;
const R = 19, CX = 25, CY = 25;

function pt(deg, r = R) {
  const a = (deg * Math.PI) / 180;
  return [CX + r * Math.sin(a), CY - r * Math.cos(a)];
}
function arc(d0, d1, r = R) {
  if (Math.abs(d1 - d0) < 0.01) return '';
  const lo = Math.min(d0, d1), hi = Math.max(d0, d1);
  const [x0, y0] = pt(lo, r), [x1, y1] = pt(hi, r);
  return `M${x0.toFixed(2)},${y0.toFixed(2)} A${r},${r} 0 ${hi - lo > 180 ? 1 : 0} 1 ${x1.toFixed(2)},${y1.toFixed(2)}`;
}
const n2deg = (n) => A0 + (A1 - A0) * Math.max(0, Math.min(1, n));

export class Knob {
  constructor(el, def, app) {
    this.el = el;
    this.def = def;
    this.app = app;
    this.value = def.def;
    this.live = null;
    el.classList.add('knob');
    if (def.mod) el.classList.add('mod-target');
    el.innerHTML = `
      <svg viewBox="0 0 50 50">
        <path class="trk" d="${arc(A0, A1)}"/>
        <g class="mods"></g>
        <path class="val"/>
        <circle class="cap" cx="25" cy="25" r="13"/>
        <line class="ptr" x1="25" y1="25" x2="25" y2="14"/>
        <circle class="live" r="2.2" cx="25" cy="25" style="display:none"/>
      </svg>
      <span class="lbl">${el.dataset.label || def.label}</span>`;
    this.svgVal = el.querySelector('.val');
    this.svgPtr = el.querySelector('.ptr');
    this.svgMods = el.querySelector('.mods');
    this.svgLive = el.querySelector('.live');
    this.bind();
    this.render();
  }

  get norm() { return toNorm(this.def, this.value); }

  bind() {
    const el = this.el;
    let startY = 0, startN = 0, modRow = null, startAmt = 0;
    const move = (e) => {
      const sens = e.shiftKey ? 900 : 180;
      const dn = (startY - e.clientY) / sens;
      if (modRow) {
        modRow.amt = Math.max(-1, Math.min(1, Math.round((startAmt + dn * 2) * 1000) / 1000));
        this.app.matrixChanged();
        this.app.readout(`${this.app.srcLabel(modRow.src)} → ${this.def.label}`, `${Math.round(modRow.amt * 100)}%`);
        return;
      }
      this.app.setParam(this.def.id, fromNorm(this.def, startN + dn), true);
      this.showReadout();
    };
    const up = (e) => {
      el.classList.remove('active');
      el.releasePointerCapture(e.pointerId);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      startY = e.clientY;
      startN = this.norm;
      modRow = null;
      if ((e.altKey || e.ctrlKey) && this.def.mod) {
        const rows = this.app.modsFor(this.def.mod);
        if (rows.length) { modRow = rows[rows.length - 1]; startAmt = modRow.amt; }
      }
      el.classList.add('active');
      el.setPointerCapture(e.pointerId);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => { this.app.setParam(this.def.id, this.def.def, true); this.showReadout(); });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const step = this.def.step ? this.def.step / (this.def.max - this.def.min) : 0.01;
      const dir = e.deltaY < 0 ? 1 : -1;
      this.app.setParam(this.def.id, fromNorm(this.def, this.norm + dir * step * (e.shiftKey ? 0.2 : 1)), true);
      this.showReadout();
    }, { passive: false });
    el.addEventListener('pointerenter', () => this.showReadout());
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const items = [{ label: 'Reset to default', fn: () => this.app.setParam(this.def.id, this.def.def, true) }];
      const cc = this.app.ccFor(this.def.id);
      items.push({ label: cc != null ? `MIDI Learn (now CC ${cc})` : 'MIDI Learn', fn: () => this.app.midiLearn(this.def.id) });
      if (cc != null) items.push({ label: `Clear MIDI CC ${cc}`, fn: () => this.app.clearCC(this.def.id) });
      if (this.def.mod) {
        for (const r of this.app.modsFor(this.def.mod)) {
          items.push({ label: `Remove ${this.app.srcLabel(r.src)} (${Math.round(r.amt * 100)}%)`, fn: () => this.app.removeMod(r) });
          items.push({ label: `Invert ${this.app.srcLabel(r.src)}`, fn: () => { r.amt = -r.amt; this.app.matrixChanged(); } });
        }
      }
      popup(e.clientX, e.clientY, items);
    });
    if (this.def.mod) {
      el.addEventListener('dragover', (e) => {
        if (!this.app.dragSrc) return;
        e.preventDefault();
        el.classList.add('drop-hover');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-hover'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        el.classList.remove('drop-hover');
        if (this.app.dragSrc) this.app.addMod(this.app.dragSrc, this.def.mod);
      });
    }
  }

  showReadout() { this.app.readout(this.def.label, this.def.fmt(this.value)); }

  set(v) { this.value = v; this.render(); }

  render() {
    const n = this.norm;
    const d = n2deg(n);
    const base = this.def.bipolar ? n2deg(0.5) : A0;
    this.svgVal.setAttribute('d', arc(base, d));
    const [x, y] = pt(d, 11);
    this.svgPtr.setAttribute('x2', x.toFixed(2));
    this.svgPtr.setAttribute('y2', y.toFixed(2));
    this.renderMods();
  }

  renderMods() {
    if (!this.def.mod) return;
    const rows = this.app.modsFor(this.def.mod);
    const n = this.norm;
    let html = '';
    rows.forEach((r, i) => {
      const span = r.bi ? [n - Math.abs(r.amt), n + Math.abs(r.amt)] : [n, n + r.amt];
      html += `<path class="modarc${r.amt < 0 ? ' neg' : ''}" d="${arc(n2deg(span[0]), n2deg(span[1]), R + 3.6 + i * 2.6)}"/>`;
    });
    this.svgMods.innerHTML = html;
    this.el.classList.toggle('has-mod', rows.length > 0);
  }

  setLive(modVal) {
    if (modVal == null || !this.el.classList.contains('has-mod')) {
      if (this.live !== null) { this.svgLive.style.display = 'none'; this.live = null; }
      return;
    }
    const n = Math.max(0, Math.min(1, this.norm + modVal));
    if (this.live !== null && Math.abs(this.live - n) < 0.002) return;
    if (this.live === null) this.svgLive.style.display = '';
    this.live = n;
    const [x, y] = pt(n2deg(n), R);
    this.svgLive.setAttribute('cx', x.toFixed(2));
    this.svgLive.setAttribute('cy', y.toFixed(2));
  }
}

let popEl = null;
export function popup(x, y, items) {
  closePopup();
  popEl = document.createElement('div');
  popEl.className = 'popup';
  for (const it of items) {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.onclick = () => { closePopup(); it.fn(); };
    popEl.appendChild(b);
  }
  document.body.appendChild(popEl);
  const r = popEl.getBoundingClientRect();
  popEl.style.left = Math.min(x, innerWidth - r.width - 8) + 'px';
  popEl.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', onDocDown), 0);
}
function onDocDown(e) { if (popEl && !popEl.contains(e.target)) closePopup(); }
export function closePopup() {
  if (popEl) { popEl.remove(); popEl = null; }
  document.removeEventListener('pointerdown', onDocDown);
}

export function setupCanvas(cv) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}
