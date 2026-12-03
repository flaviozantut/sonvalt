// Wavetable editor: draw frames, edit harmonics, write formulas, morph between frames.
import { TSIZE, fft } from './wavetables.js';
import { setupCanvas, trapDialog } from './ui.js';

const HARM = 64;
const EXAMPLES = [
  ['Sine', 'sin(2*PI*x)'],
  ['Saw → square', 'mix(w, sign(sin(2*PI*x)), y)'],
  ['PWM', 'x < 0.5 - y*0.45 ? 1 : -1'],
  ['Sync sweep', 'sin(2*PI*x*(1 + y*7)) * (1 - x)'],
  ['FM growl', 'sin(2*PI*x + y*6*sin(2*PI*3*x))'],
  ['Wavefold', 'sin(PI*(1 + y*6)*sin(2*PI*x))'],
  ['Formant', 'exp(-x*5) * sin(2*PI*x*(2 + y*20))'],
  ['Bit steps', 'round(sin(2*PI*x) * (2 + (1-y)*14)) / (2 + (1-y)*14)'],
  ['Supersaw-ish', 'w + 0.5*((x*1.01 + y*0.3) % 1 * 2 - 1)'],
];

function toSpectrum(frame) {
  const re = Float64Array.from(frame), im = new Float64Array(TSIZE);
  fft(re, im, false);
  return { re, im };
}
function fromSpectrum(re, im) {
  const r = Float64Array.from(re), i = Float64Array.from(im);
  fft(r, i, true);
  const out = new Float32Array(TSIZE);
  for (let k = 0; k < TSIZE; k++) out[k] = r[k] / TSIZE;
  return out;
}
function normalize(fr) {
  let mean = 0;
  for (let i = 0; i < TSIZE; i++) mean += fr[i];
  mean /= TSIZE;
  let peak = 0;
  for (let i = 0; i < TSIZE; i++) { fr[i] -= mean; peak = Math.max(peak, Math.abs(fr[i])); }
  if (peak > 1e-9) for (let i = 0; i < TSIZE; i++) fr[i] /= peak;
}

export function openEditor({ title, data, frames, onApply }) {
  let F = frames;
  let D = Float32Array.from(data);
  let cur = 0;
  let clip = null;
  const undo = [];
  const pushUndo = () => { undo.push(Float32Array.from(D)); if (undo.length > 30) undo.shift(); };
  const frame = (f = cur) => D.subarray(f * TSIZE, (f + 1) * TSIZE);

  const el = document.createElement('div');
  el.className = 'modal';
  el.innerHTML = `
    <div class="modal-box wted">
      <div class="ph"><span class="title">WAVETABLE EDITOR</span><span class="sub">${title}</span>
        <button class="btn sm" data-a="undo">Undo</button>
        <button class="btn" data-a="cancel">Cancel</button>
        <button class="btn primary" data-a="apply">Apply to oscillator</button></div>
      <div class="wted-grid">
        <div class="wted-main">
          <canvas class="wted-draw" title="Draw with the mouse"></canvas>
          <div class="wted-frames">
            <button class="btn sm" data-a="prev">◀</button>
            <input type="range" class="wted-slider" min="0" max="${F - 1}" step="1" value="0">
            <button class="btn sm" data-a="next">▶</button>
            <span class="wted-flabel"></span>
          </div>
          <canvas class="wted-strip" title="Click to select a frame"></canvas>
          <div class="wted-tools">
            <button class="btn sm" data-a="copy">Copy</button>
            <button class="btn sm" data-a="paste">Paste</button>
            <button class="btn sm" data-a="clear">Clear</button>
            <button class="btn sm" data-a="normalize">Normalize</button>
            <button class="btn sm" data-a="smooth">Smooth</button>
            <button class="btn sm" data-a="invert">Invert</button>
            <button class="btn sm" data-a="reverse">Reverse</button>
            <span class="sep"></span>
            <button class="btn sm" data-a="morph" title="Crossfade every frame between the first and the last">Morph first→last</button>
            <button class="btn sm" data-a="smorph" title="Interpolate harmonic magnitudes between first and last frames">Spectral morph</button>
            <button class="btn sm" data-a="normall">Normalize all</button>
          </div>
        </div>
        <div class="wted-side">
          <div class="wted-label">HARMONICS <small>(drag bars · current frame)</small></div>
          <canvas class="wted-harm"></canvas>
          <div class="wted-label">FORMULA <small>x: 0…1 phase · w: −1…1 · y: frame 0…1</small></div>
          <select class="wted-ex"><option value="">Examples…</option>${EXAMPLES.map(([n, f]) => `<option value="${f}">${n}</option>`).join('')}</select>
          <textarea class="wted-formula" spellcheck="false">sin(2*PI*x + y*4*sin(2*PI*2*x))</textarea>
          <div class="wted-row">
            <button class="btn sm" data-a="fcur">Apply to frame</button>
            <button class="btn sm" data-a="fall">Apply to all frames</button>
            <span class="wted-err"></span>
          </div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(el);
  const $ = (s) => el.querySelector(s);
  const drawCv = $('.wted-draw'), stripCv = $('.wted-strip'), harmCv = $('.wted-harm');
  const slider = $('.wted-slider');

  function render() {
    // main frame
    let { ctx: g, w, h } = setupCanvas(drawCv);
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,.07)';
    g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    for (let i = 1; i < 8; i++) { const x = (w * i) / 8; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    if (cur > 0) drawWave(g, frame(cur - 1), w, h, 'rgba(126,240,255,.15)', 1);
    drawWave(g, frame(), w, h, '#7ef0ff', 2);
    $('.wted-flabel').textContent = `Frame ${cur + 1} / ${F}`;
    slider.value = cur;
    // strip
    ({ ctx: g, w, h } = setupCanvas(stripCv));
    g.clearRect(0, 0, w, h);
    const cw = w / F;
    for (let f = 0; f < F; f++) {
      const fr = frame(f);
      g.beginPath();
      for (let i = 0; i <= 24; i++) {
        const v = fr[Math.min(TSIZE - 1, Math.floor((i / 24) * TSIZE))];
        const x = f * cw + (i / 24) * cw, y = h / 2 - v * h * 0.4;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = f === cur ? '#7ef0ff' : 'rgba(140,170,200,.45)';
      g.lineWidth = f === cur ? 1.5 : 1;
      g.stroke();
    }
    g.strokeStyle = '#39d5ff';
    g.strokeRect(cur * cw + 0.5, 0.5, cw - 1, h - 1);
    // harmonics
    ({ ctx: g, w, h } = setupCanvas(harmCv));
    g.clearRect(0, 0, w, h);
    const { re, im } = toSpectrum(frame());
    const mags = [];
    let mx = 1e-9;
    for (let k = 1; k <= HARM; k++) { const m = Math.hypot(re[k], im[k]); mags.push(m); mx = Math.max(mx, m); }
    const bw = w / HARM;
    mags.forEach((m, i) => {
      const v = m / mx, bh = v * (h - 4);
      g.fillStyle = i % 2 ? 'rgba(255,207,74,.75)' : 'rgba(255,207,74,.95)';
      g.fillRect(i * bw + 1, h - bh, Math.max(1, bw - 2), bh);
    });
    harmScale = mx;
  }
  let harmScale = 1;

  function drawWave(g, fr, w, h, color, lw) {
    g.beginPath();
    const N = Math.min(512, Math.floor(w));
    for (let i = 0; i <= N; i++) {
      const v = fr[Math.min(TSIZE - 1, Math.floor((i / N) * TSIZE))];
      const x = (i / N) * w, y = h / 2 - v * h * 0.45;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = color; g.lineWidth = lw; g.stroke();
  }

  // drawing on the frame
  let drawing = false, lastI = -1, lastV = 0;
  const posOf = (e) => {
    const r = drawCv.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const v = Math.max(-1, Math.min(1, -((e.clientY - r.top) / r.height - 0.5) / 0.45));
    return [Math.min(TSIZE - 1, Math.floor(x * TSIZE)), v];
  };
  drawCv.addEventListener('pointerdown', (e) => {
    pushUndo(); drawing = true; drawCv.setPointerCapture(e.pointerId);
    [lastI, lastV] = posOf(e); frame()[lastI] = lastV; render();
  });
  drawCv.addEventListener('pointermove', (e) => {
    if (!drawing) return;
    const [i, v] = posOf(e);
    const fr = frame();
    const a = Math.min(i, lastI), b = Math.max(i, lastI);
    for (let k = a; k <= b; k++) {
      const t = b === a ? 1 : (k - lastI) / (i - lastI);
      fr[k] = lastV + (v - lastV) * t;
    }
    lastI = i; lastV = v;
    render();
  });
  drawCv.addEventListener('pointerup', () => { drawing = false; });

  // harmonics editing (keeps phases, sets magnitudes)
  let hdrag = false;
  const setHarm = (e) => {
    const r = harmCv.getBoundingClientRect();
    const k = Math.max(1, Math.min(HARM, Math.floor(((e.clientX - r.left) / r.width) * HARM) + 1));
    const v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    const { re, im } = toSpectrum(frame());
    const m = Math.hypot(re[k], im[k]);
    const target = v * harmScale;
    let pr, pi;
    if (m > 1e-9) { pr = re[k] / m; pi = im[k] / m; } else { pr = 0; pi = -1; } // new partials start as sines
    re[k] = pr * target; im[k] = pi * target;
    re[TSIZE - k] = re[k]; im[TSIZE - k] = -im[k];
    frame().set(fromSpectrum(re, im));
    render();
  };
  harmCv.addEventListener('pointerdown', (e) => { pushUndo(); hdrag = true; harmCv.setPointerCapture(e.pointerId); setHarm(e); });
  harmCv.addEventListener('pointermove', (e) => { if (hdrag) setHarm(e); });
  harmCv.addEventListener('pointerup', () => { hdrag = false; });

  stripCv.addEventListener('pointerdown', (e) => {
    const r = stripCv.getBoundingClientRect();
    cur = Math.max(0, Math.min(F - 1, Math.floor(((e.clientX - r.left) / r.width) * F)));
    render();
  });
  slider.addEventListener('input', () => { cur = +slider.value; render(); });

  function compileFormula() {
    const src = $('.wted-formula').value;
    const fn = new Function('x', 'w', 'y', 'f', `
      const {sin,cos,tan,abs,pow,exp,log,sqrt,floor,ceil,round,min,max,sign,PI,tanh,atan,atan2,random,hypot} = Math;
      const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), fract = (v) => v - Math.floor(v);
      return (${src});`);
    return fn;
  }
  function applyFormula(all) {
    let fn;
    try { fn = compileFormula(); } catch (err) { $('.wted-err').textContent = err.message; return; }
    pushUndo();
    const list = all ? [...Array(F).keys()] : [cur];
    try {
      for (const f of list) {
        const fr = frame(f), y = F === 1 ? 0 : f / (F - 1);
        for (let i = 0; i < TSIZE; i++) {
          const x = i / TSIZE;
          const v = +fn(x, 2 * x - 1, y, f);
          fr[i] = Number.isFinite(v) ? v : 0;
        }
        normalize(fr);
      }
      $('.wted-err').textContent = '';
    } catch (err) { $('.wted-err').textContent = err.message; }
    render();
  }

  const actions = {
    undo: () => { if (undo.length) { D = undo.pop(); render(); } },
    prev: () => { cur = Math.max(0, cur - 1); render(); },
    next: () => { cur = Math.min(F - 1, cur + 1); render(); },
    copy: () => { clip = Float32Array.from(frame()); },
    paste: () => { if (clip) { pushUndo(); frame().set(clip); render(); } },
    clear: () => { pushUndo(); frame().fill(0); render(); },
    normalize: () => { pushUndo(); normalize(frame()); render(); },
    normall: () => { pushUndo(); for (let f = 0; f < F; f++) normalize(frame(f)); render(); },
    smooth: () => {
      pushUndo();
      const fr = frame(), c = Float32Array.from(fr);
      for (let i = 0; i < TSIZE; i++) {
        let s = 0;
        for (let k = -4; k <= 4; k++) s += c[(i + k + TSIZE) & (TSIZE - 1)];
        fr[i] = s / 9;
      }
      render();
    },
    invert: () => { pushUndo(); const fr = frame(); for (let i = 0; i < TSIZE; i++) fr[i] = -fr[i]; render(); },
    reverse: () => { pushUndo(); frame().reverse(); render(); },
    morph: () => {
      pushUndo();
      const a = Float32Array.from(frame(0)), b = Float32Array.from(frame(F - 1));
      for (let f = 1; f < F - 1; f++) {
        const t = f / (F - 1), fr = frame(f);
        for (let i = 0; i < TSIZE; i++) fr[i] = a[i] + (b[i] - a[i]) * t;
      }
      render();
    },
    smorph: () => {
      pushUndo();
      const A = toSpectrum(frame(0)), B = toSpectrum(frame(F - 1));
      for (let f = 1; f < F - 1; f++) {
        const t = f / (F - 1);
        const re = new Float64Array(TSIZE), im = new Float64Array(TSIZE);
        for (let k = 1; k < TSIZE / 2; k++) {
          const ma = Math.hypot(A.re[k], A.im[k]), mb = Math.hypot(B.re[k], B.im[k]);
          const m = ma + (mb - ma) * t;
          const pa = Math.atan2(A.im[k], A.re[k]);
          let pb = Math.atan2(B.im[k], B.re[k]);
          if (pb - pa > Math.PI) pb -= 2 * Math.PI; else if (pa - pb > Math.PI) pb += 2 * Math.PI;
          const p = pa + (pb - pa) * t;
          re[k] = m * Math.cos(p); im[k] = m * Math.sin(p);
          re[TSIZE - k] = re[k]; im[TSIZE - k] = -im[k];
        }
        const fr = fromSpectrum(re, im);
        normalize(fr);
        frame(f).set(fr);
      }
      render();
    },
    fcur: () => applyFormula(false),
    fall: () => applyFormula(true),
    cancel: () => close(),
    apply: () => { onApply(Float32Array.from(D), F); close(); },
  };
  el.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a && actions[a]) actions[a]();
  });
  $('.wted-ex').addEventListener('change', (e) => { if (e.target.value) $('.wted-formula').value = e.target.value; });
  const dialog = trapDialog(el, 'Wavetable editor');
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    dialog.onKey(e);
    // Cmd/Ctrl+Z undoes inside the editor (the global undo would change the synth behind it).
    const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range';
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !typing) { e.preventDefault(); actions.undo(); }
    e.stopPropagation();
  };
  window.addEventListener('keydown', onKey, true);
  function close() { window.removeEventListener('keydown', onKey, true); el.remove(); dialog(); }
  requestAnimationFrame(render);
}
