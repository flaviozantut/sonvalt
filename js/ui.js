// UI widgets: knobs, popup menu, small helpers.
import { toNorm, fromNorm, paramLabel } from './params.js';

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
    // Screen readers and keyboards see a slider: arrows step, Page Up/Down jump, Home/End go to
    // the ends, Delete resets, Enter (or the context-menu key) opens the knob menu.
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', paramLabel(def.id));
    el.setAttribute('aria-valuemin', String(def.min));
    el.setAttribute('aria-valuemax', String(def.max));
    el.innerHTML = `
      <svg viewBox="0 0 50 50" aria-hidden="true">
        <path class="trk" d="${arc(A0, A1)}"/>
        <g class="mods"></g>
        <path class="val"/>
        <circle class="cap" cx="25" cy="25" r="13"/>
        <line class="ptr" x1="25" y1="25" x2="25" y2="14"/>
        <circle class="live" r="2.2" cx="25" cy="25" style="display:none"/>
      </svg>
      <span class="lbl" aria-hidden="true">${el.dataset.label || def.label}</span>`;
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
      if (pressTimer && Math.abs(e.clientY - startY) > 6) cancelPress();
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
      cancelPress();
      el.classList.remove('active');
      if (el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    let pressTimer = 0;
    const cancelPress = () => { clearTimeout(pressTimer); pressTimer = 0; };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.focus({ preventScroll: true });
      if (this.app.armedSrc) {   // a modulation source was picked by tap/keyboard: assign it here
        if (this.def.mod) { this.app.addMod(this.app.armedSrc, this.def.mod); this.app.disarm(); }
        return;
      }
      // Touch long-press opens the menu (iOS has no contextmenu event); moving cancels it.
      if (e.pointerType !== 'mouse') {
        const x = e.clientX, y = e.clientY;
        pressTimer = setTimeout(() => { pressTimer = 0; up(e); this.openMenu(x, y); }, 500);
      }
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
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.openMenu(e.clientX, e.clientY); });
    el.addEventListener('keydown', (e) => this.onKey(e));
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

  onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const d = this.def;
    const fine = e.shiftKey ? 0.2 : 1;
    const step = (d.step ? d.step / (d.max - d.min) : 0.01) * fine;
    let n = null, v = null;
    switch (e.key) {
      case 'ArrowUp': case 'ArrowRight': n = this.norm + step; break;
      case 'ArrowDown': case 'ArrowLeft': n = this.norm - step; break;
      case 'PageUp': n = this.norm + 0.1; break;
      case 'PageDown': n = this.norm - 0.1; break;
      case 'Home': v = d.min; break;
      case 'End': v = d.max; break;
      case 'Delete': case 'Backspace': v = d.def; break;
      case 'Enter': case ' ':
        if (this.app.armedSrc && d.mod) { this.app.addMod(this.app.armedSrc, d.mod); this.app.disarm(); break; }
        if (e.key === 'Enter') { const r = this.el.getBoundingClientRect(); this.openMenu(r.left, r.bottom); break; }
        return;
      case 'ContextMenu': { const r = this.el.getBoundingClientRect(); this.openMenu(r.left, r.bottom); break; }
      case 'F10': if (e.shiftKey) { const r = this.el.getBoundingClientRect(); this.openMenu(r.left, r.bottom); break; } return;
      default: return;   // letters keep playing notes
    }
    e.preventDefault();
    e.stopPropagation();
    if (n !== null) v = fromNorm(d, Math.max(0, Math.min(1, n)));
    if (v !== null) { this.app.setParam(d.id, v, true); this.showReadout(); }
  }

  openMenu(x, y) {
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
    popup(x, y, items, this.el);
  }

  showReadout() { this.app.readout(this.def.label, this.def.fmt(this.value), true); }

  set(v) { this.value = v; this.render(); }

  updateAria() {
    const el = this.el;
    el.setAttribute('aria-valuenow', String(+this.value.toFixed(4)));
    el.setAttribute('aria-valuetext', this.def.fmt(this.value));
  }

  render() {
    const n = this.norm;
    const d = n2deg(n);
    const base = this.def.bipolar ? n2deg(0.5) : A0;
    this.svgVal.setAttribute('d', arc(base, d));
    const [x, y] = pt(d, 11);
    this.svgPtr.setAttribute('x2', x.toFixed(2));
    this.svgPtr.setAttribute('y2', y.toFixed(2));
    this.updateAria();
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

let popEl = null, popOpener = null;
/** Context menu. Keyboard: arrows move, Enter activates, Esc closes and returns focus to `opener`. */
export function popup(x, y, items, opener = document.activeElement) {
  closePopup();
  popOpener = opener instanceof HTMLElement ? opener : null;
  popEl = document.createElement('div');
  popEl.className = 'popup';
  popEl.setAttribute('role', 'menu');
  for (const it of items) {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.setAttribute('role', 'menuitem');
    b.onclick = () => { closePopup(true); it.fn(); };
    popEl.appendChild(b);
  }
  popEl.addEventListener('keydown', (e) => {
    const btns = [...popEl.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') closePopup(true);
    else if (e.key === 'ArrowDown') btns[(i + 1) % btns.length].focus();
    else if (e.key === 'ArrowUp') btns[(i - 1 + btns.length) % btns.length].focus();
    else if (e.key === 'Home') btns[0].focus();
    else if (e.key === 'End') btns[btns.length - 1].focus();
    else if (e.key === 'Tab') closePopup(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.body.appendChild(popEl);
  const r = popEl.getBoundingClientRect();
  popEl.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  popEl.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
  popEl.querySelector('button')?.focus({ preventScroll: true });
  setTimeout(() => document.addEventListener('pointerdown', onDocDown), 0);
}
function onDocDown(e) { if (popEl && !popEl.contains(e.target)) closePopup(); }
export function closePopup(restoreFocus = false) {
  if (popEl) { popEl.remove(); popEl = null; }
  document.removeEventListener('pointerdown', onDocDown);
  if (restoreFocus && popOpener?.isConnected) popOpener.focus({ preventScroll: true });
  popOpener = null;
}

/**
 * Accessible modal behaviour for an overlay element: dialog role, initial focus, Tab kept
 * inside (via release.onKey), focus returned to the opener on close. Returns release() for close().
 */
export function trapDialog(el, label, initial) {
  const opener = document.activeElement;
  const box = el.firstElementChild || el;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  const focusables = () => [...el.querySelectorAll('button, input, select, textarea, canvas[tabindex], [tabindex="0"]')]
    .filter((x) => !x.disabled && x.offsetParent !== null);
  const onKey = (e) => {
    if (e.key !== 'Tab') return;
    const f = focusables();
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  (initial || focusables()[0])?.focus({ preventScroll: true });
  const release = () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  release.onKey = onKey;   // the modal's own capture-phase key handler must call this
  return release;
}

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Replace a <select>'s options with plain-text labels (no HTML parsing). groups: [{label?, options: [{value, text}]}] */
export function fillSelect(sel, groups) {
  sel.replaceChildren();
  for (const g of groups) {
    const parent = g.label != null ? document.createElement('optgroup') : sel;
    if (g.label != null) { parent.label = g.label; sel.appendChild(parent); }
    for (const o of g.options) parent.appendChild(new Option(o.text, o.value));
  }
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
