// Preset browser: search, tag filters, factory/user sections.
import { escapeHtml, trapDialog } from './ui.js';

export const TAGS = ['Bass', 'Lead', 'Pad', 'Pluck', 'Keys', 'FX', 'Arp', 'Seq', 'Texture', 'Mono', 'Granular'];

export function openBrowser({ presets, current, onLoad, onDelete, onEditTags, onPreview }) {
  const el = document.createElement('div');
  el.className = 'modal';
  let query = '';
  const active = new Set();
  let source = 'all';
  let preview = null;   // { i, stop } while a preview plays
  el.innerHTML = `
    <div class="modal-box browser">
      <div class="ph"><span class="title">PRESET BROWSER</span>
        <input class="br-search" type="search" placeholder="Search presets…" autofocus>
        <div class="seg br-src"><button data-s="all" class="on">All</button><button data-s="factory">Factory</button><button data-s="user">User</button></div>
        <button class="btn" data-a="close">Close</button></div>
      <div class="br-tags">${TAGS.map((t) => `<button class="chip" data-t="${t}">${t}</button>`).join('')}</div>
      <div class="br-list"></div>
      <p class="hint">Click to load · double-click to load and close · ▶ loads and plays a short preview · ⓘ user presets can be renamed with tags or deleted</p>
    </div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const list = $('.br-list');

  function render() {
    const q = query.trim().toLowerCase();
    const items = presets()
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => source === 'all' || (source === 'factory' ? p.factory : !p.factory))
      .filter(({ p }) => !q || p.name.toLowerCase().includes(q) || (p.tags || []).some((t) => t.toLowerCase().includes(q)))
      .filter(({ p }) => [...active].every((t) => (p.tags || []).includes(t)));
    list.innerHTML = items.length ? items.map(({ p, i }) => `
      <div class="br-item${i === current() ? ' cur' : ''}${i === preview?.i ? ' playing' : ''}" data-i="${i}">
        ${onPreview ? previewButton(i === preview?.i) : ''}
        <span class="br-name">${escapeHtml(p.name)}</span>
        <span class="br-tagl">${(p.tags || []).map((t) => `<em>${escapeHtml(t)}</em>`).join('')}</span>
        <span class="br-kind">${p.factory ? 'Factory' : 'User'}</span>
        ${p.factory ? '' : '<button class="btn sm" data-a="tags" title="Edit tags">Tags</button><button class="btn sm" data-a="del" title="Delete">✕</button>'}
      </div>`).join('') : '<div class="empty">No presets match.</div>';
  }
  $('.br-search').addEventListener('input', (e) => { query = e.target.value; render(); });
  el.addEventListener('click', (e) => {
    const tag = e.target.closest('[data-t]');
    if (tag) { const t = tag.dataset.t; active.has(t) ? active.delete(t) : active.add(t); tag.classList.toggle('on'); render(); return; }
    const s = e.target.closest('[data-s]');
    if (s) { source = s.dataset.s; el.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', b === s)); render(); return; }
    const a = e.target.closest('[data-a]')?.dataset.a;
    const item = e.target.closest('.br-item');
    if (a === 'close') { close(); return; }
    if (item && a === 'play') { togglePreview(+item.dataset.i, item); return; }
    if (item && a === 'del') { Promise.resolve(onDelete(+item.dataset.i)).then(render); return; }
    if (item && a === 'tags') { Promise.resolve(onEditTags(+item.dataset.i)).then(render); return; }
    // Only move the highlight: re-rendering would replace the element and swallow the dblclick.
    if (item) { stopPreview(); onLoad(+item.dataset.i); list.querySelectorAll('.br-item').forEach((x) => x.classList.toggle('cur', x === item)); }
  });
  list.addEventListener('dblclick', (e) => { const item = e.target.closest('.br-item'); if (item && !e.target.closest('[data-a]')) { stopPreview(); onLoad(+item.dataset.i); close(); } });

  function setPlaying(i) {
    list.querySelectorAll('.br-item').forEach((x) => {
      const on = +x.dataset.i === i;
      x.classList.toggle('playing', on);
      const b = x.querySelector('[data-a=play]');
      if (b) { b.textContent = on ? '■' : '▶'; b.title = on ? 'Stop preview' : 'Preview'; b.setAttribute('aria-pressed', String(on)); }
    });
  }
  function stopPreview() { const p = preview; preview = null; p?.stop(); setPlaying(-1); }
  function togglePreview(i, item) {
    const same = preview?.i === i;
    stopPreview();
    if (same) return;
    list.querySelectorAll('.br-item').forEach((x) => x.classList.toggle('cur', x === item));
    const entry = { i, stop: () => {} };
    preview = entry;
    entry.stop = onPreview(i, () => { if (preview === entry) { preview = null; setPlaying(-1); } }) || (() => {});
    if (preview === entry) setPlaying(i);
  }
  const dialog = trapDialog(el, 'Preset browser', $('.br-search'));
  const onKey = (e) => { if (e.key === 'Escape') close(); else dialog.onKey(e); e.stopPropagation(); };
  window.addEventListener('keydown', onKey, true);
  el.addEventListener('pointerdown', (e) => { if (e.target === el) close(); });
  function close() { stopPreview(); window.removeEventListener('keydown', onKey, true); el.remove(); dialog(); }
  render();
}

function previewButton(on) {
  return `<button class="btn sm br-play" data-a="play" title="${on ? 'Stop preview' : 'Preview'}" aria-pressed="${on}">${on ? '■' : '▶'}</button>`;
}
