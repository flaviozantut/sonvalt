// Sonvalt — main thread: layout, state, audio graph, visuals, input.
import {
  PARAMS, SOURCES, DESTS, FX_DESTS, ALL_DESTS, defaults, isFx, fromNorm, paramLabel,
} from './params.js';
import {
  getTable, getFrames, tableFromSamples, tableFromFrames, TABLE_NAMES, TSIZE, isBuiltin,
  serializeTable, loadSerializedTable, serializeSample, deserializeSample, spectralTable, makeDefaultSample,
} from './wavetables.js';
import { FXRack, FX_IDS, FX_NAMES } from './fx.js';
import { FACTORY } from './presets.js';
import { Knob, setupCanvas, fillSelect, popup } from './ui.js';
import { encodeWav, trimSilence, toMono, joinChunks, peakDb } from './wav.js';
import { openEditor } from './wtedit.js';
import { SeqEditor, emptySeq } from './seq.js';
import { openBrowser } from './browser.js';
import { previewPhrase, playPhrase } from './preview.js';
import { sanitizePreset, MAX_TUNING_TEXT } from './preset-schema.js';
import { parseScl, parseKbm, buildFreqTable } from './tuning.js';
import { openPresetStore, storageInfo } from './storage.js';
import { createHistory } from './history.js';
import { ClockFollower } from './midiclock.js';
import { getSettings, setSetting } from './settings.js';
import { mutate, randomize, GROUPS } from './random.js';
import { compactPreset, encodeShare, decodeShare, SHARE_PREFIX } from './share.js';
import { installPlatform, installUi } from './pwa.js';

// One-time migration of data saved under the project's previous name.
for (const k of ['userPresets', 'midiMap']) {
  try {
    const old = localStorage.getItem('ferum.' + k);
    if (old !== null && localStorage.getItem('sonvalt.' + k) === null) localStorage.setItem('sonvalt.' + k, old);
    localStorage.removeItem('ferum.' + k);
  } catch { /* storage unavailable */ }
}

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const DEST_IDX = Object.fromEntries(DESTS.map((d, i) => [d[0], i]));
const SRC_LABEL = Object.fromEntries(SOURCES);
const DEST_LABEL = Object.fromEntries(ALL_DESTS);
const DEFAULT_LFO_PTS = () => [[0, 0], [0.5, 1], [1, 0]];
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- layout helpers
const k = (id, cls = '', label = '') => `<div class="knob ${cls}" data-p="${id}"${label ? ` data-label="${label}"` : ''}></div>`;
const s = (id, cls = '') => `<select class="${cls}" data-p="${id}"></select>`;
const t = (id, label = '', cls = '') => `<button class="tog ${cls}" data-p="${id}">${label}</button>`;
const src = (id, label) => `<span class="src" draggable="true" data-src="${id}" role="button" tabindex="0" aria-pressed="false"
  aria-label="Modulation source ${label}: press Enter, then a knob" title="Drag onto a knob to modulate it — or tap/Enter here, then tap/Enter a knob">⠿ ${label}</span>`;

function oscPanel(o) {
  const O = o.toUpperCase();
  return `
  <div class="panel osc" id="osc-${o}">
    <div class="ph">${t(o + '_on', '', 'power')}<span class="title">OSC ${O}</span>
      <select class="tblsel" data-osc="${o}"></select>
      <button class="btn sm edit" data-osc="${o}" title="Open the wavetable editor">EDIT</button>
      <button class="btn sm wav" data-osc="${o}" title="Import a .wav wavetable (2048 samples per frame)">WAV</button>
    </div>
    <div class="wtwrap"><canvas class="wtview" id="wt-${o}"></canvas><div class="frame-lbl" id="frame-${o}"></div></div>
    <div class="krow">
      ${k(o + '_wt', 'lg')}
      <div class="kgrp warp">${s(o + '_warpMode')}${k(o + '_warp')}</div>
      ${k(o + '_unison')}${k(o + '_detune')}${k(o + '_blend')}${k(o + '_spread')}
    </div>
    <div class="krow">
      ${k(o + '_oct')}${k(o + '_semi')}${k(o + '_fine')}${k(o + '_phase')}${k(o + '_rand')}${k(o + '_pan')}${k(o + '_level', 'lg')}
    </div>
  </div>`;
}

function oscCPanel() {
  return `
  <div class="panel osc" id="osc-c">
    <div class="ph">${t('c_on', '', 'power')}<span class="title">OSC C</span>
      ${s('c_mode', 'cmode')}
      <select class="tblsel" data-osc="c"></select>
      <button class="btn sm edit" data-osc="c" title="Open the wavetable editor">EDIT</button>
      <button class="btn sm smp" title="Load an audio file for Sample / Granular / Spectral modes">LOAD</button>
    </div>
    <div class="wtwrap"><canvas class="wtview" id="wt-c"></canvas><div class="frame-lbl" id="frame-c"></div></div>
    <div class="krow">
      ${k('c_pos', 'lg')}${k('c_scan')}${k('c_root')}
      <div class="kgrp gran">${k('c_gsize')}</div><div class="kgrp gran">${k('c_gdens')}</div>
      <div class="kgrp gran">${k('c_gspray')}</div><div class="kgrp gran">${k('c_gpitch')}</div>
    </div>
    <div class="krow">
      ${k('c_oct')}${k('c_semi')}${k('c_fine')}<div class="kgrp">${t('c_loop', 'Loop', 'chip')}</div>${k('c_pan')}${k('c_level', 'lg')}
    </div>
  </div>`;
}

const FX_BODY = {
  dist: () => `${s('dist_mode')}${k('dist_drive', 'lg')}${k('dist_tone')}${k('dist_mix')}`,
  flt: () => `${s('flt_type')}${k('flt_cut', 'lg')}${k('flt_res')}${k('flt_mix')}`,
  cho: () => `${k('cho_rate')}${k('cho_depth')}${k('cho_delay')}${k('cho_fb')}${k('cho_mix')}`,
  pha: () => `${k('pha_rate')}${k('pha_freq')}${k('pha_depth')}${k('pha_fb')}${k('pha_mix')}`,
  dim: () => `${k('dim_size', 'lg')}${k('dim_width')}${k('dim_mix')}`,
  dly: () => `<div class="col">${t('dly_sync', 'Sync', 'chip')}${t('dly_ping', 'Ping-Pong', 'chip')}</div>${s('dly_div')}${k('dly_time')}${k('dly_fb')}${k('dly_tone')}${k('dly_mix')}`,
  rev: () => `${k('rev_size', 'lg')}${k('rev_pre')}${k('rev_damp')}${k('rev_mix')}`,
  eq: () => `${k('eq_lf')}${k('eq_lg')}${k('eq_mf')}${k('eq_mg')}${k('eq_mq')}${k('eq_hf')}${k('eq_hg')}`,
  mb: () => `${k('mb_low')}${k('mb_high')}${k('mb_amt', 'lg')}${k('mb_lg')}${k('mb_mg')}${k('mb_hg')}${k('mb_mix')}`,
  cmp: () => `${k('cmp_thr')}${k('cmp_ratio')}${k('cmp_att')}${k('cmp_rel')}${k('cmp_gain')}`,
};

function buildLayout() {
  const envTabs = [1, 2, 3].map((e) => `<div class="tab" data-env="${e}">${src('env' + e, 'ENV ' + e)}</div>`).join('');
  const envSets = [1, 2, 3].map((e) => `
    <div class="envset" data-env="${e}">
      <div class="krow">${['a', 'h', 'd', 's', 'r'].map((x) => k(`e${e}_${x}`)).join('')}</div>
      <div class="krow sm">${k(`e${e}_ac`, 'sm')}${k(`e${e}_dc`, 'sm')}${k(`e${e}_rc`, 'sm')}</div>
    </div>`).join('');
  const lfoTabs = [1, 2, 3, 4].map((l) => `<div class="tab" data-lfo="${l}">${src('lfo' + l, 'LFO ' + l)}</div>`).join('');
  const lfoSets = [1, 2, 3, 4].map((l) => `
    <div class="lfoset" data-lfo="${l}">
      <div class="krow">
        <div class="col">${s(`l${l}_shape`)}${s(`l${l}_mode`)}</div>
        <div class="col">${t(`l${l}_sync`, 'BPM', 'chip')}${s(`l${l}_div`, 'divsel')}</div>
        ${k(`l${l}_rate`, 'ratek')}
      </div>
      <div class="krow sm">${k(`l${l}_delay`, 'sm')}${k(`l${l}_rise`, 'sm')}${k(`l${l}_phase`, 'sm')}</div>
    </div>`).join('');
  const fltSet = (f, n) => `
    <div class="fltset" data-flt="${n}">
      <div class="krow">${s(`${f}_type`)}${k(`${f}_cut`, 'lg')}${k(`${f}_res`, 'lg')}</div>
      <div class="krow">${k(`${f}_drive`)}${k(`${f}_key`)}${k(`${f}_mix`)}</div>
    </div>`;

  $('#app').innerHTML = `
  <header>
    <div class="logo">SONVALT<small>wavetable synth</small></div>
    <div class="presets">
      <button class="btn" id="undoBtn" title="Nothing to undo" aria-label="Undo" disabled>↶</button>
      <button class="btn" id="redoBtn" title="Nothing to redo" aria-label="Redo" disabled>↷</button>
      <button class="btn" id="pPrev" title="Previous preset">◀</button>
      <select id="presetSel"></select>
      <button class="btn" id="pNext" title="Next preset">▶</button>
      <button class="btn" id="pBrowse" title="Browse presets by tag">Browse</button>
      <button class="btn" id="pSave">Save</button>
      <button class="btn" id="pShare" title="Copy a link to this sound">Share</button>
      <button class="btn" id="pFile" aria-haspopup="menu" title="Export or import a preset file">File ▾</button>
      <button class="btn" id="diceBtn" title="Mutate or randomize the sound" aria-haspopup="dialog" aria-expanded="false">🎲</button>
      <button class="btn rec" id="recBtn" title="Record the output to a WAV file" aria-pressed="false">● REC</button>
      <input type="file" id="importFile" accept=".json,application/json" hidden>
      <input type="file" id="wavFile" accept="audio/*,.wav" hidden>
      <input type="file" id="smpFile" accept="audio/*" hidden>
    </div>
    <div class="readout"><span id="roName">SONVALT</span><span id="roVal">ready</span></div>
    <nav class="tabs">
      <button data-tab="osc" class="active">OSC</button>
      <button data-tab="arp">ARP/SEQ</button>
      <button data-tab="fx">FX</button>
      <button data-tab="matrix">MATRIX</button>
      <button data-tab="global">GLOBAL</button>
    </nav>
    <canvas id="scope" title="Click: scope / spectrum"></canvas>
    <div class="voices"><span id="voiceCount">0</span><small>voices</small></div>
    ${k('master', 'master')}
  </header>

  <main>
    <section class="page active" id="tab-osc">
      <div class="osc-row">
        <div class="col-small">
          <div class="panel small" id="p-sub">
            <div class="ph">${t('sub_on', '', 'power')}<span class="title">SUB</span>${s('sub_shape')}</div>
            <div class="krow">${k('sub_oct')}${k('sub_level')}${k('sub_pan')}</div>
          </div>
          <div class="panel small" id="p-noise">
            <div class="ph">${t('n_on', '', 'power')}<span class="title">NOISE</span>${s('n_type')}</div>
            <div class="krow">${k('n_level')}${k('n_pan')}</div>
          </div>
          <div class="panel small" id="p-route">
            <div class="ph"><span class="title">TO FILTER</span></div>
            <div class="route">${t('a_filt', 'A', 'chip')}${t('b_filt', 'B', 'chip')}${t('c_filt', 'C', 'chip')}${t('sub_filt', 'S', 'chip')}${t('n_filt', 'N', 'chip')}</div>
          </div>
        </div>
        ${oscPanel('a')}
        ${oscPanel('b')}
        ${oscCPanel()}
      </div>

      <div class="mod-row">
        <div class="panel env">
          <div class="tabs-row">${envTabs}</div>
          <canvas id="envView"></canvas>
          ${envSets}
        </div>
        <div class="panel lfo">
          <div class="tabs-row">${lfoTabs}</div>
          <canvas id="lfoView" title="Custom shape: click to add points, drag to move, double-click to delete"></canvas>
          ${lfoSets}
        </div>
        <div class="panel filter">
          <div class="tabs-row">
            <div class="tab ftab" data-flt="1">${t('f_on', '', 'power')}<span>FILTER 1</span></div>
            <div class="tab ftab" data-flt="2">${t('f2_on', '', 'power')}<span>FILTER 2</span></div>
            ${s('f_route', 'froute')}
          </div>
          <canvas id="filterView"></canvas>
          ${fltSet('f', 1)}${fltSet('f2', 2)}
        </div>
        <div class="col-stack">
          <div class="panel voicing">
            <div class="ph"><span class="title">VOICING</span>${t('v_legato', 'Legato', 'chip')}</div>
            <div class="krow wrap">${k('v_poly')}${k('v_glide')}${k('v_bend')}${k('v_velamp')}</div>
          </div>
          <div class="panel macros">
            <div class="ph"><span class="title">MACROS</span></div>
            <div class="krow wrap">${[1, 2, 3, 4].map((m) => `<div class="macro">${k('m' + m, '', 'M' + m)}${src('macro' + m, '')}</div>`).join('')}</div>
            <div class="srcs">${src('vel', 'VEL')}${src('note', 'NOTE')}${src('modwheel', 'MW')}${src('random', 'RND')}${src('pressure', 'AT')}${src('slide', 'SLIDE')}</div>
          </div>
        </div>
      </div>
    </section>

    <section class="page" id="tab-arp">
      <div class="panel arp">
        <div class="ph"><span class="title">ARPEGGIATOR / SEQUENCER</span>${s('arp_mode', 'arpmode')}${t('arp_latch', 'Latch', 'chip')}</div>
        <div class="krow arp-ctl">
          <div class="kgrp"><span class="mini">Pattern</span>${s('arp_pattern')}</div>
          <div class="kgrp"><span class="mini">Rate</span>${s('arp_rate')}</div>
          ${k('arp_oct')}${k('arp_gate')}${k('arp_swing')}${k('seq_steps')}
          <div class="seq-tools">
            <button class="btn sm" data-seq="clear">Clear</button>
            <button class="btn sm" data-seq="random">Random</button>
            <button class="btn sm" data-seq="left">◀ Shift</button>
            <button class="btn sm" data-seq="right">Shift ▶</button>
            <button class="btn sm" data-seq="up">+1 st</button>
            <button class="btn sm" data-seq="down">−1 st</button>
          </div>
        </div>
        <canvas id="seqRoll" title="Click/drag to toggle notes"></canvas>
        <div class="seq-lanes" role="tablist" aria-label="Step lane">
          <button class="chip on" data-lane="vel" role="tab" aria-selected="true">Velocity</button>
          <button class="chip" data-lane="gate" role="tab" aria-selected="false">Gate</button>
          <button class="chip" data-lane="prob" role="tab" aria-selected="false">Chance</button>
          <button class="chip" data-lane="ratchet" role="tab" aria-selected="false">Ratchet</button>
          <button class="chip" data-lane="slide" role="tab" aria-selected="false">Slide</button>
        </div>
        <canvas id="seqVel" title="Drag to set step velocity"></canvas>
        <p class="hint"><b>Arpeggiator</b>: hold a chord. <b>Sequencer</b>: notes play relative to the lowest held key (row 0 = the key you hold); with <b>Latch</b> on it runs without keys, from C4. Rates follow the BPM on the Global page.</p>
      </div>
    </section>

    <section class="page" id="tab-fx">
      <div class="fx-grid" id="fxGrid"></div>
      <p class="hint" id="fxFlow"></p>
    </section>

    <section class="page" id="tab-matrix">
      <div class="panel matrix">
        <div class="ph"><span class="title">MOD MATRIX</span><button class="btn sm" id="addMod">+ Add slot</button></div>
        <table><thead><tr><th>Source</th><th>Amount</th><th>Polarity</th><th>Destination</th><th></th></tr></thead><tbody id="mxBody"></tbody></table>
        <p class="hint">Tip: drag any <b>⠿ source</b> (ENV, LFO, Macro…) onto a glowing knob — including FX knobs. Alt/Ctrl-drag a modulated knob to change the amount; right-click it to remove.</p>
      </div>
    </section>

    <section class="page" id="tab-global">
      <div class="global-grid">
        <div class="panel"><div class="ph"><span class="title">TEMPO</span></div><div class="krow">${k('g_bpm', 'lg')}</div>
          <div class="col gap"><span class="mini">Clock</span><select id="clockSrc"><option value="internal">Internal</option><option value="midi">MIDI clock</option></select>
          <span class="mini" id="clockInfo" aria-live="polite"></span></div></div>
        <div class="panel"><div class="ph"><span class="title">TUNING</span></div>
          <div class="col gap">
            <div class="row gap"><button class="btn sm" id="sclBtn">Load .scl</button><button class="btn sm" id="kbmBtn">Load .kbm</button><button class="btn sm" id="tetBtn">12-TET</button></div>
            <span class="mini" id="tuningInfo">12-TET (standard)</span>
            <input type="file" id="sclFile" accept=".scl,text/plain" hidden><input type="file" id="kbmFile" accept=".kbm,text/plain" hidden>
          </div></div>
        <div class="panel"><div class="ph"><span class="title">ENGINE</span></div>
          <div class="col gap"><span class="mini">Oscillator quality</span>${s('g_quality')}<span class="mini">DSP engine</span>${s('g_engine')}<span class="mini" id="engineInfo"></span></div></div>
        <div class="panel"><div class="ph"><span class="title">MPE</span>${t('g_mpe', 'Enable', 'chip')}</div><div class="krow">${k('g_mpebend')}</div>
          <p class="mini">Channel 1 = master, 2–16 = per-note bend, pressure and slide (CC74).</p></div>
        <div class="panel"><div class="ph"><span class="title">MIDI</span></div><div id="midiStatus" class="midi">Not connected</div>
          <button class="btn" id="midiConnect" hidden>Connect MIDI</button>
          <label class="mini chk"><input type="checkbox" id="pcToggle"> Program Change selects presets</label>
          <div class="ph" style="margin-top:8px"><span class="title">CC MAP</span></div><div id="ccMap" class="midi"></div></div>
        <div class="panel"><div class="ph"><span class="title">APP</span></div>
          <button class="btn" id="installBtn" hidden>Install app</button><p class="mini" id="pwaInfo">Works offline once loaded.</p><p class="mini" id="storageInfo"></p></div>
        <div class="panel help">
          <div class="ph"><span class="title">HOW TO PLAY</span></div>
          <ul>
            <li>Computer keyboard: <kbd>A</kbd>–<kbd>;</kbd> white keys, <kbd>W E T Y U O P</kbd> black keys, <kbd>Z</kbd>/<kbd>X</kbd> octave</li>
            <li>Knobs: drag (<kbd>Shift</kbd> fine), wheel, double-click resets, right-click for MIDI Learn / modulation</li>
            <li>Modulation: drag a ⠿ source onto a knob; <kbd>Alt</kbd>-drag a knob to set depth</li>
            <li>EDIT opens the wavetable editor (draw, harmonics, formulas, morph). FX panels can be reordered by dragging their title.</li>
            <li>Sustain pedal (CC64), aftertouch, CC74 and MPE controllers are supported</li>
          </ul>
        </div>
      </div>
    </section>
  </main>

  <footer>
    <div class="wheels">
      <div class="wheel"><input type="range" id="bendWheel" min="-1" max="1" step="0.001" value="0"><small>PB</small></div>
      <div class="wheel"><input type="range" id="modWheel" min="0" max="1" step="0.001" value="0"><small>MW</small></div>
      <div class="oct"><button class="btn sm" id="octDown">−</button><span id="octLbl">C4</span><button class="btn sm" id="octUp">+</button></div>
    </div>
    <div id="keyboard"></div>
  </footer>

  <div id="overlay"><div class="ov-box"><div class="logo big">SONVALT</div><p>Browser wavetable synthesizer</p><button id="startBtn">▶ Power on</button></div></div>`;

  // FX panels (order is dynamic)
  $('#fxGrid').innerHTML = FX_IDS.map((id) => `
    <div class="panel fx" data-fx="${id}">
      <div class="ph"><span class="fx-handle" draggable="true" title="Drag to reorder">⠿</span>${t(id + '_on', '', 'power')}<span class="title">${FX_NAMES[id]}</span></div>
      <div class="krow">${FX_BODY[id]()}</div>
    </div>`).join('');
}

// ---------------------------------------------------------------- state
const state = {
  params: defaults(),
  matrix: [],
  tables: { a: 'Basic Shapes', b: 'Basic Shapes', c: 'Basic Shapes' },
  lfoPoints: [DEFAULT_LFO_PTS(), DEFAULT_LFO_PTS(), DEFAULT_LFO_PTS(), DEFAULT_LFO_PTS()],
  seq: emptySeq(),
  fxOrder: FX_IDS.slice(),
  sample: null,
  tuning: null,   // { scl, kbm } Scala text, or null for 12-TET
};
const builtinSample = makeDefaultSample(48000);
state.sample = builtinSample;
const customTables = new Set();
const knobs = {};
const selects = {};
const toggles = {};
let ctx = null, node = null, fx = null, analyser = null;
let viz = { voices: 0, wtA: null, wtB: null, posC: null, lfoPh: [0, 0, 0, 0], lfoV: [0, 0, 0, 0], env: [0, 0, 0], mod: null, step: -1 };
const dirty = new Set(['wt-a', 'wt-b', 'wt-c', 'filter', 'env', 'lfo', 'seq']);
let curEnv = 1, curLfo = 1, curFlt = 1;
let seqEditor = null;

const app = {
  dragSrc: null,
  setParam(id, v, fromUI) {
    const def = PARAMS[id];
    if (!def) return;
    if (def.kind === 'knob') v = Math.max(def.min, Math.min(def.max, v));
    if (state.params[id] === v && fromUI) return;
    if (fromUI) hist.relabel(paramLabel(id));
    state.params[id] = v;
    if (knobs[id]) knobs[id].forEach((kn) => kn.set(v));
    if (selects[id]) selects[id].forEach((el) => { el.value = String(v); });
    if (toggles[id]) toggles[id].forEach((el) => { el.classList.toggle('on', !!v); el.setAttribute('aria-pressed', String(!!v)); });
    send({ type: 'params', values: { [id]: v } });
    if (fx && isFx(id)) fx.set(id, v);
    sideEffects(id);
  },
  modsFor(dst) { return state.matrix.filter((r) => r.dst === dst); },
  srcLabel(sid) { return SRC_LABEL[sid] || sid; },
  addMod(srcId, dst) {
    const ex = state.matrix.find((r) => r.src === srcId && r.dst === dst);
    if (ex) { app.readout(`${app.srcLabel(srcId)} → ${DEST_LABEL[dst]}`, 'already assigned'); return; }
    state.matrix.push({ src: srcId, dst, amt: 0.5, bi: false });
    app.matrixChanged();
    app.readout(`${app.srcLabel(srcId)} → ${DEST_LABEL[dst]}`, '50%');
  },
  removeMod(row) {
    state.matrix = state.matrix.filter((r) => r !== row);
    app.matrixChanged();
  },
  matrixChanged() {
    hist.relabel('Modulation');
    send({ type: 'matrix', rows: state.matrix });
    Object.values(knobs).flat().forEach((kn) => kn.renderMods());
    renderMatrix();
  },
  /** Shows a message in the header readout; `quiet` skips the screen-reader announcement (knob moves). */
  readout(name, val, quiet) {
    $('#roName').textContent = name;
    $('#roVal').textContent = val;
    if (!quiet) app.announce(`${name}: ${val}`);
  },
  announce(text) {
    const el = $('#srLive');
    if (!el) return;
    el.textContent = '';
    // A fresh text node after a tick makes screen readers repeat identical messages.
    setTimeout(() => { el.textContent = text; }, 30);
  },
  // Tap/keyboard modulation assignment (drag-and-drop does not work on touch screens).
  armedSrc: null,
  arm(srcId) {
    app.armedSrc = app.armedSrc === srcId ? null : srcId;
    $$('.src').forEach((el) => { const on = el.dataset.src === app.armedSrc; el.classList.toggle('armed', on); el.setAttribute('aria-pressed', String(on)); });
    document.body.classList.toggle('dragging-mod', !!app.armedSrc);
    if (app.armedSrc) app.readout(app.srcLabel(srcId), 'now tap or press Enter on a knob · Esc cancels');
  },
  disarm() { if (app.armedSrc) app.arm(app.armedSrc); },
  // MIDI learn
  learnTarget: null,
  midiMap: (() => { try { return JSON.parse(localStorage.getItem('sonvalt.midiMap')) || {}; } catch { return {}; } })(),
  ccFor(id) { const e = Object.entries(app.midiMap).find(([, v]) => v === id); return e ? +e[0] : null; },
  midiLearn(id) { app.learnTarget = id; app.readout(`MIDI Learn: ${PARAMS[id].label}`, 'move a CC…'); },
  saveMidiMap() { localStorage.setItem('sonvalt.midiMap', JSON.stringify(app.midiMap)); renderCCMap(); },
  clearCC(id) {
    for (const [cc, v] of Object.entries(app.midiMap)) if (v === id) delete app.midiMap[cc];
    app.saveMidiMap();
    app.readout(PARAMS[id].label, 'CC cleared');
  },
  handleCC(cc, val) {
    if (app.learnTarget) {
      for (const [kk, v] of Object.entries(app.midiMap)) if (v === app.learnTarget) delete app.midiMap[kk];
      app.midiMap[cc] = app.learnTarget;
      app.saveMidiMap();
      app.readout(PARAMS[app.learnTarget].label, `→ CC ${cc}`);
      app.learnTarget = null;
      return true;
    }
    const id = app.midiMap[cc];
    if (!id) return false;
    app.setParam(id, fromNorm(PARAMS[id], val / 127), true);
    knobs[id]?.[0]?.showReadout();
    return true;
  },
};

function send(msg, transfer) { if (node) node.port.postMessage(msg, transfer || []); }

function sideEffects(id) {
  if (/^a_(wt|warp|warpMode|on)$/.test(id)) dirty.add('wt-a');
  if (/^b_(wt|warp|warpMode|on)$/.test(id)) dirty.add('wt-b');
  if (/^c_/.test(id)) dirty.add('wt-c');
  if (id === 'c_mode') updateOscCMode();
  if (id === 'c_root' && (state.params.c_mode | 0) === 3) scheduleSpectral();
  if (/^f2?_/.test(id)) dirty.add('filter');
  if (/^e\d_/.test(id)) dirty.add('env');
  if (/^l\d_/.test(id)) {
    dirty.add('lfo');
    if (/_sync$/.test(id)) updateLfoSyncVis();
  }
  if (id === 'dly_sync') {
    $('[data-p="dly_div"]').classList.toggle('hidden', !state.params.dly_sync);
    $('[data-p="dly_time"]').classList.toggle('hidden', !!state.params.dly_sync);
  }
  if (id === 'arp_mode' || id === 'seq_steps') { updateArpVis(); dirty.add('seq'); }
  if (/_on$/.test(id) && !/^f2?_on$/.test(id)) {
    const panel = $(`[data-p="${id}"]`)?.closest('.panel');
    if (panel) panel.classList.toggle('off', !state.params[id]);
  }
  if (/^f2?_on$/.test(id)) {
    $(`.ftab[data-flt="${id === 'f_on' ? 1 : 2}"]`).classList.toggle('off', !state.params[id]);
  }
}

function updateLfoSyncVis() {
  for (let l = 1; l <= 4; l++) {
    const set = $(`.lfoset[data-lfo="${l}"]`);
    const sync = !!state.params[`l${l}_sync`];
    set.querySelector('.divsel').classList.toggle('hidden', !sync);
    set.querySelector('.ratek').classList.toggle('hidden', sync);
  }
}

function updateArpVis() {
  const mode = state.params.arp_mode | 0;
  $('#tab-arp .arp').classList.toggle('mode-arp', mode === 1);
  $('#tab-arp .arp').classList.toggle('mode-seq', mode === 2);
  $('#tab-arp .arp').classList.toggle('off', mode === 0);
  $('nav.tabs [data-tab="arp"]').classList.toggle('lit', mode > 0);
}

function updateOscCMode() {
  const mode = state.params.c_mode | 0;
  const panel = $('#osc-c');
  panel.dataset.mode = String(mode);
  $$('.gran', panel).forEach((el) => el.classList.toggle('dim', mode !== 2));
  updateOscCTable();
}

// ---------------------------------------------------------------- tables & samples
function fillTableSelects() {
  const options = [...TABLE_NAMES, ...customTables].map((n) => ({ value: n, text: n }));
  $$('.tblsel').forEach((el) => {
    fillSelect(el, [{ options }]);
    el.value = state.tables[el.dataset.osc];
  });
}

const OSC_IDX = { a: 0, b: 1, c: 2 };
function setTable(osc, name) {
  if (!TABLE_NAMES.includes(name) && !customTables.has(name)) name = 'Basic Shapes';
  if (state.tables[osc] !== name) hist.relabel(`Osc ${osc.toUpperCase()} table`);
  state.tables[osc] = name;
  $$(`.tblsel[data-osc="${osc}"]`).forEach((el) => { el.value = name; });
  if (osc === 'c') { updateOscCTable(); return; }
  const tbl = getTable(name);
  send({ type: 'table', osc: OSC_IDX[osc], frames: tbl.frames, data: tbl.data });
  dirty.add('wt-' + osc);
}

let spectralKey = null, spectralTimer = null;
function spectralName() { return `__spectral:${state.sample.name}:${state.params.c_root}`; }
function updateOscCTable() {
  const mode = state.params.c_mode | 0;
  let tbl;
  if (mode === 3) {
    const name = spectralName();
    if (spectralKey !== name) {
      spectralKey = name;
      const rootHz = 440 * Math.pow(2, ((state.params.c_root ?? 48) - 69) / 12);
      tbl = spectralTable(name, state.sample.data, state.sample.rate, rootHz);
    } else tbl = getTable(name);
  } else tbl = getTable(state.tables.c);
  send({ type: 'table', osc: 2, frames: tbl.frames, data: tbl.data });
  dirty.add('wt-c');
}
function scheduleSpectral() {
  clearTimeout(spectralTimer);
  spectralTimer = setTimeout(updateOscCTable, 250);
}
function setSample(smp) {
  state.sample = smp;
  spectralKey = null;
  send({ type: 'sample', data: smp.data, rate: smp.rate });
  if (smp.root != null) app.setParam('c_root', smp.root);
  if ((state.params.c_mode | 0) === 3) updateOscCTable();
  dirty.add('wt-c');
}

function uniqueName(base) {
  let n = base, i = 2;
  while (TABLE_NAMES.includes(n) || customTables.has(n)) n = `${base} ${i++}`;
  return n;
}

function openWtEditor(osc) {
  const cur = state.tables[osc];
  const { frames, data } = getFrames(cur);
  openEditor({
    title: `OSC ${osc.toUpperCase()} · ${cur}`,
    data, frames,
    onApply: (d, F) => {
      const name = cur.startsWith('Edit: ') ? cur : uniqueName('Edit: ' + cur.replace(/^WAV: /, ''));
      tableFromFrames(name, d, F);
      customTables.add(name);
      fillTableSelects();
      setTable(osc, name);
      if (osc === 'c' && (state.params.c_mode | 0) === 3) app.setParam('c_mode', 0);
      app.readout('Wavetable', `${name} applied`);
    },
  });
}

// ---------------------------------------------------------------- controls
function bindControls() {
  $$('[data-p]').forEach((el) => {
    const id = el.dataset.p;
    const def = PARAMS[id];
    if (!def) return;
    if (def.kind === 'knob' && el.classList.contains('knob')) {
      (knobs[id] ||= []).push(new Knob(el, def, app));
    } else if (def.kind === 'select' && el.tagName === 'SELECT') {
      el.innerHTML = def.options.map((o, i) => `<option value="${i}">${o}</option>`).join('');
      el.addEventListener('change', () => app.setParam(id, Number(el.value), true));
      el.title = def.label;
      (selects[id] ||= []).push(el);
    } else if (def.kind === 'toggle') {
      el.addEventListener('click', (e) => { e.stopPropagation(); app.setParam(id, state.params[id] ? 0 : 1, true); });
      el.title = def.label;
      (toggles[id] ||= []).push(el);
    }
  });

  $$('.tblsel').forEach((el) => el.addEventListener('change', () => {
    setTable(el.dataset.osc, el.value);
    if (el.dataset.osc === 'c' && (state.params.c_mode | 0) !== 0) app.setParam('c_mode', 0);
  }));
  $$('.edit').forEach((b) => b.addEventListener('click', () => openWtEditor(b.dataset.osc)));
  $$('.wav').forEach((b) => b.addEventListener('click', () => {
    const inp = $('#wavFile');
    inp.dataset.osc = b.dataset.osc;
    inp.value = '';
    inp.click();
  }));
  $('#wavFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const osc = e.target.dataset.osc;
    const before = captureState();
    try {
      const buf = await decodeFile(file);
      const name = uniqueName('WAV: ' + file.name.replace(/\.[^.]+$/, ''));
      tableFromSamples(name, buf.getChannelData(0));
      customTables.add(name);
      fillTableSelects();
      setTable(osc, name);
      hist.record(`Osc ${osc.toUpperCase()} table`, before);
    } catch (err) {
      app.readout('WAV import failed', String(err.message || err));
    }
  });
  $('.smp').addEventListener('click', () => { $('#smpFile').value = ''; $('#smpFile').click(); });
  $('#smpFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const before = captureState();
    try {
      const buf = await decodeFile(file);
      let data = buf.getChannelData(0);
      const maxLen = Math.floor(buf.sampleRate * 20);
      if (data.length > maxLen) data = data.slice(0, maxLen);
      else data = Float32Array.from(data);
      setSample({ data, rate: buf.sampleRate, name: file.name.replace(/\.[^.]+$/, ''), root: 60 });
      if ((state.params.c_mode | 0) === 0) app.setParam('c_mode', 1);
      app.setParam('c_on', 1);
      hist.record('Load sample', before);
      app.readout('Sample loaded', `${(data.length / buf.sampleRate).toFixed(1)} s`);
    } catch (err) {
      app.readout('Sample load failed', String(err.message || err));
    }
  });

  // tabs
  $('nav.tabs').setAttribute('role', 'tablist');
  $$('nav.tabs button').forEach((b) => {
    b.setAttribute('role', 'tab');
    b.id = 'tabbtn-' + b.dataset.tab;
    b.setAttribute('aria-controls', 'tab-' + b.dataset.tab);
    b.setAttribute('aria-selected', String(b.classList.contains('active')));
    const page = $('#tab-' + b.dataset.tab);
    page?.setAttribute('role', 'tabpanel');
    page?.setAttribute('aria-labelledby', b.id);
  });
  $('nav.tabs').addEventListener('keydown', (e) => {   // arrow keys move between tabs
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = $$('nav.tabs button'), i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    next.click();
  });
  $$('nav.tabs button').forEach((b) => b.addEventListener('click', () => {
    $$('nav.tabs button').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', String(x === b)); });
    $$('.page').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + b.dataset.tab));
    ['wt-a', 'wt-b', 'wt-c', 'filter', 'env', 'lfo', 'seq'].forEach((d) => dirty.add(d));
  }));
  $$('.tab[data-env]').forEach((el) => el.addEventListener('click', () => selectEnv(+el.dataset.env)));
  $$('.tab[data-lfo]').forEach((el) => el.addEventListener('click', () => selectLfo(+el.dataset.lfo)));
  $$('.ftab').forEach((el) => el.addEventListener('click', () => selectFlt(+el.dataset.flt)));

  // drag sources
  $$('.src').forEach((el) => {
    el.addEventListener('click', () => app.arm(el.dataset.src));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); app.arm(el.dataset.src); }
    });
    el.addEventListener('dragstart', (e) => {
      app.dragSrc = el.dataset.src;
      e.dataTransfer.setData('text/plain', el.dataset.src);
      e.dataTransfer.effectAllowed = 'link';
      document.body.classList.add('dragging-mod');
    });
    el.addEventListener('dragend', () => {
      app.dragSrc = null;
      document.body.classList.remove('dragging-mod');
    });
  });

  $('#addMod').addEventListener('click', () => {
    state.matrix.push({ src: 'lfo1', dst: 'f_cut', amt: 0, bi: false });
    app.matrixChanged();
  });
  $('#scope').addEventListener('click', () => { scopeMode = scopeMode === 'scope' ? 'spec' : 'scope'; });

  bindFxReorder();
  bindSeq();
}

async function decodeFile(file) {
  const actx = ctx || new OfflineAudioContext(1, 1, 48000);
  return actx.decodeAudioData(await file.arrayBuffer());
}

function selectEnv(e) {
  curEnv = e;
  $$('.tab[data-env]').forEach((x) => x.classList.toggle('active', +x.dataset.env === e));
  $$('.envset').forEach((x) => x.classList.toggle('active', +x.dataset.env === e));
  dirty.add('env');
}
function selectLfo(l) {
  curLfo = l;
  $$('.tab[data-lfo]').forEach((x) => x.classList.toggle('active', +x.dataset.lfo === l));
  $$('.lfoset').forEach((x) => x.classList.toggle('active', +x.dataset.lfo === l));
  dirty.add('lfo');
}
function selectFlt(f) {
  curFlt = f;
  $$('.ftab').forEach((x) => x.classList.toggle('active', +x.dataset.flt === f));
  $$('.fltset').forEach((x) => x.classList.toggle('active', +x.dataset.flt === f));
  dirty.add('filter');
}

// ---------------------------------------------------------------- FX reorder
function applyFxOrder() {
  const grid = $('#fxGrid');
  for (const id of state.fxOrder) grid.appendChild($(`.panel.fx[data-fx="${id}"]`));
  if (fx) fx.setOrder(state.fxOrder);
  $('#fxFlow').textContent = 'Signal flow: ' + state.fxOrder.map((id) => FX_NAMES[id][0] + FX_NAMES[id].slice(1).toLowerCase()).join(' → ') + '  ·  drag ⠿ to reorder';
}
function bindFxReorder() {
  let dragId = null;
  $$('.fx-handle').forEach((h) => {
    h.addEventListener('dragstart', (e) => {
      dragId = h.closest('.panel').dataset.fx;
      e.dataTransfer.setData('text/plain', 'fx:' + dragId);
      e.dataTransfer.effectAllowed = 'move';
      h.closest('.panel').classList.add('dragging');
    });
    h.addEventListener('dragend', () => { $$('.panel.fx').forEach((p) => p.classList.remove('dragging', 'drop-before', 'drop-after')); dragId = null; });
  });
  $$('.panel.fx').forEach((p) => {
    p.addEventListener('dragover', (e) => {
      if (!dragId || dragId === p.dataset.fx) return;
      e.preventDefault();
      const r = p.getBoundingClientRect();
      const after = e.clientX > r.left + r.width / 2;
      p.classList.toggle('drop-after', after);
      p.classList.toggle('drop-before', !after);
    });
    p.addEventListener('dragleave', () => p.classList.remove('drop-before', 'drop-after'));
    p.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      const after = p.classList.contains('drop-after');
      p.classList.remove('drop-before', 'drop-after');
      const order = state.fxOrder.filter((id) => id !== dragId);
      let idx = order.indexOf(p.dataset.fx);
      if (after) idx++;
      order.splice(idx, 0, dragId);
      state.fxOrder = order;
      hist.relabel('FX order');
      applyFxOrder();
    });
  });
}

// ---------------------------------------------------------------- arp / seq
function sendSeq() { hist.relabel('Sequencer'); send({ type: 'seq', steps: state.seq }); }
function bindSeq() {
  seqEditor = new SeqEditor($('#seqRoll'), $('#seqVel'),
    () => ({ steps: state.seq, count: state.params.seq_steps | 0, playStep: viz.step }),
    () => sendSeq());
  $$('[data-lane]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-lane]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    seqEditor.setLane(b.dataset.lane);
  }));
  $$('[data-seq]').forEach((b) => b.addEventListener('click', () => {
    const n = state.params.seq_steps | 0;
    const a = b.dataset.seq;
    if (a === 'clear') state.seq = emptySeq();
    if (a === 'random') {
      const scale = [0, 3, 5, 7, 10, 12, 15];
      state.seq = emptySeq().map((st, i) => (Math.random() < (i % 4 === 0 ? 0.9 : 0.55)
        ? { ...st, notes: [scale[Math.floor(Math.random() * scale.length)] - (Math.random() < 0.2 ? 12 : 0)], vel: 0.5 + Math.random() * 0.5 }
        : st));
    }
    if (a === 'left' || a === 'right') {
      const part = state.seq.slice(0, n);
      if (a === 'left') part.push(part.shift()); else part.unshift(part.pop());
      state.seq.splice(0, n, ...part);
    }
    if (a === 'up' || a === 'down') {
      const d = a === 'up' ? 1 : -1;
      state.seq.forEach((st) => { st.notes = st.notes.map((x) => Math.max(-12, Math.min(24, x + d))); });
    }
    sendSeq();
    dirty.add('seq');
  }));
}

// ---------------------------------------------------------------- matrix page
function renderMatrix() {
  const body = $('#mxBody');
  if (!state.matrix.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty">No modulation yet — drag a source onto a knob or click “Add slot”.</td></tr>';
    return;
  }
  const destOpts = (sel) => `<optgroup label="Voice">${DESTS.map(([id, l]) => `<option value="${id}"${id === sel ? ' selected' : ''}>${l}</option>`).join('')}</optgroup>`
    + `<optgroup label="Effects">${FX_DESTS.map(([id, l]) => `<option value="${id}"${id === sel ? ' selected' : ''}>${l}</option>`).join('')}</optgroup>`;
  body.innerHTML = state.matrix.map((r, i) => `
    <tr data-i="${i}">
      <td><select class="mx-src">${SOURCES.map(([id, l]) => `<option value="${id}"${id === r.src ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
      <td class="amt"><input type="range" class="mx-amt" min="-1" max="1" step="0.01" value="${r.amt}"><span>${Math.round(r.amt * 100)}%</span></td>
      <td><button class="chip mx-bi${r.bi ? ' on' : ''}">${r.bi ? 'Bipolar' : 'Unipolar'}</button></td>
      <td><select class="mx-dst">${destOpts(r.dst)}</select></td>
      <td><button class="btn sm mx-del" title="Remove">✕</button></td>
    </tr>`).join('');
  $$('tr[data-i]', body).forEach((tr) => {
    const r = state.matrix[+tr.dataset.i];
    tr.querySelector('.mx-src').onchange = (e) => { r.src = e.target.value; app.matrixChanged(); };
    tr.querySelector('.mx-dst').onchange = (e) => { r.dst = e.target.value; app.matrixChanged(); };
    tr.querySelector('.mx-amt').oninput = (e) => {
      r.amt = Number(e.target.value);
      tr.querySelector('.amt span').textContent = Math.round(r.amt * 100) + '%';
      send({ type: 'matrix', rows: state.matrix });
      Object.values(knobs).flat().forEach((kn) => kn.renderMods());
    };
    tr.querySelector('.mx-bi').onclick = () => { r.bi = !r.bi; app.matrixChanged(); };
    tr.querySelector('.mx-del').onclick = () => app.removeMod(r);
  });
}

function renderCCMap() {
  const el = $('#ccMap');
  const entries = Object.entries(app.midiMap);
  el.innerHTML = entries.length
    ? entries.map(([cc, id]) => `<div class="ccrow">CC ${cc} → ${PARAMS[id]?.label || id} <small>(${id})</small><button class="btn sm" data-cc="${cc}">✕</button></div>`).join('')
    : 'Right-click any knob → MIDI Learn';
  $$('[data-cc]', el).forEach((b) => b.addEventListener('click', () => { delete app.midiMap[b.dataset.cc]; app.saveMidiMap(); }));
}

// ---------------------------------------------------------------- presets
// User presets live in IndexedDB (see storage.js); `userPresets` is the in-memory copy the UI reads.
let presetStore = null;
let userPresets = [];
const loadUser = () => userPresets;
const sanitizeStored = (p) => sanitizePreset(p, { knownTables: (n) => customTables.has(n) });
async function initUserPresets() {
  presetStore = await openPresetStore({ sanitize: sanitizeStored });
  userPresets = await presetStore.list();
  const keep = presetList[curPreset]?.name;
  refreshPresetList(keep);
  storageInfo().then(showStorageInfo);
}
/** Runs a storage operation, refreshes the list and reports failures. Returns success. */
async function storeOp(fn, selectName) {
  try {
    if (!presetStore) throw new Error('storage is still loading');
    await fn(presetStore);
    userPresets = await presetStore.list();
    refreshPresetList(selectName);
    storageInfo({ persist: true }).then(showStorageInfo);
    return true;
  } catch (err) {
    app.readout('Save failed', err.message);
    return false;
  }
}
function showStorageInfo(info) {
  const el = $('#storageInfo');
  if (!el || !info) return;
  const mb = (b) => (b / 1048576).toFixed(b < 1048576 * 10 ? 1 : 0);
  el.textContent = `${userPresets.length} user presets · ${mb(info.usage)} MB used of ${mb(info.quota)} MB`
    + (info.persisted ? ' · persistent' : '') + (presetStore?.kind === 'localstorage' ? ' · localStorage fallback' : '');
}
let presetList = [];
let sharedPreset = null;   // a preset opened from a link: playable, listed, not saved
let curPreset = 0;

function refreshPresetList(selectName) {
  const user = loadUser();
  presetList = [...FACTORY.map((p) => ({ ...p, factory: true })), ...user];
  if (sharedPreset) presetList.push({ ...sharedPreset, shared: true });
  const sel = $('#presetSel');
  const groups = {};
  presetList.forEach((p, i) => {
    const g = p.shared ? 'Shared link' : p.factory ? (p.tags?.[0] || 'Factory') : 'User';
    (groups[g] ||= []).push({ value: String(i), text: p.shared ? `★ ${p.name} (shared)` : p.name });
  });
  fillSelect(sel, Object.entries(groups).map(([label, options]) => ({ label, options })));
  if (selectName) {
    const idx = presetList.findIndex((p) => p.name === selectName);
    if (idx >= 0) curPreset = idx;
  }
  curPreset = Math.min(curPreset, presetList.length - 1);
  sel.value = String(curPreset);
}

/** Snapshot of everything that defines the sound, for undo. Big buffers are shared, not copied. */
function captureState() {
  return {
    params: { ...state.params },
    matrix: state.matrix.map((r) => ({ ...r })),
    lfoPoints: state.lfoPoints.map((pts) => pts.map((q) => [...q])),
    seq: state.seq.map((st) => ({ ...st, notes: [...st.notes] })),
    fxOrder: state.fxOrder.slice(),
    tables: { ...state.tables },
    sample: state.sample,
    tuning: state.tuning,
  };
}

/** Makes `s` (a snapshot or a decoded preset) the current sound and syncs UI and engine. */
function applyState(s) {
  state.matrix = (s.matrix || []).map((r) => ({ bi: false, ...r }));
  state.lfoPoints = [0, 1, 2, 3].map((i) => (s.lfoPoints && s.lfoPoints[i]) ? s.lfoPoints[i].map((q) => [...q]) : DEFAULT_LFO_PTS());
  const empty = emptySeq();
  state.seq = empty.map((e, i) => (s.seq && s.seq[i] ? { ...e, ...s.seq[i], notes: [...(s.seq[i].notes || [])] } : e));
  state.fxOrder = s.fxOrder ? s.fxOrder.slice() : FX_IDS.slice();
  const smp = s.sample || builtinSample;
  if (smp !== state.sample) { state.sample = smp; spectralKey = null; send({ type: 'sample', data: smp.data, rate: smp.rate }); }
  const params = { ...defaults(), ...(s.params || {}) };
  for (const id in params) app.setParam(id, params[id]);
  send({ type: 'params', values: state.params });
  state.lfoPoints.forEach((pts, i) => send({ type: 'lfoPoints', idx: i, points: pts }));
  sendSeq();
  applyFxOrder();
  setTable('a', s.tables?.a || 'Basic Shapes');
  setTable('b', s.tables?.b || 'Basic Shapes');
  setTable('c', s.tables?.c || 'Basic Shapes');
  app.matrixChanged();
  applyTuning(s.tuning || null);
  ['lfo', 'seq', 'wt-c'].forEach((d) => dirty.add(d));
}

function loadPreset(p) {
  // embedded tables & sample first
  for (const [name, obj] of Object.entries(p.customTables || {})) {
    if (!isBuiltin(name) && loadSerializedTable(name, obj)) customTables.add(name);
  }
  fillTableSelects();
  applyState({ ...p, sample: p.sample ? deserializeSample(p.sample) : builtinSample });
  hist.relabel(`Preset ${p.name}`);
  app.readout('Preset', p.name);
}

// ---------------------------------------------------------------- preset links
async function sharePreset() {
  const curP = presetList[curPreset];
  const { data, dropped } = compactPreset(currentPreset(curP?.name || 'Sonvalt Preset', curP?.tags), {
    defaults: defaults(), defaultLfo: DEFAULT_LFO_PTS(), fxOrder: FX_IDS,
  });
  const url = location.origin + location.pathname + await encodeShare(data);
  const note = dropped.length ? `left out ${dropped.join(', ')} — use Export for the full preset` : '';
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: `Sonvalt · ${data.name}`, url });
      app.readout('Shared', note || data.name);
    } else {
      await navigator.clipboard.writeText(url);
      app.readout('Link copied', note || `${url.length} characters`);
    }
  } catch (err) {
    if (err.name === 'AbortError') return;
    prompt('Copy this link:', url);
  }
}
/** Opens the preset in the URL fragment, if any, as the current (unsaved) sound. */
async function openSharedFromHash() {
  if (!location.hash.startsWith(SHARE_PREFIX)) return;
  const hash = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const p = await decodeShare(hash, { knownTables: (n) => customTables.has(n) });
    const before = captureState();
    sharedPreset = p;
    refreshPresetList();
    curPreset = presetList.length - 1;
    $('#presetSel').value = String(curPreset);
    loadPreset(p);
    hist.record(`Open link ${p.name}`, before);
  } catch (err) {
    app.readout('Link failed', err.message);
  }
}

// ---------------------------------------------------------------- mutate / randomize
function applyVariation(kind) {
  const st = getSettings();
  const groups = st.randomGroups.filter((g) => GROUPS[g]);
  if (!groups.length) { app.readout('Randomize', 'pick at least one group'); return; }
  hist.begin(kind);
  const next = kind === 'Mutate' ? mutate(state.params, { amount: st.randomAmount, groups }) : randomize(state.params, { groups });
  for (const id in next) if (next[id] !== state.params[id]) app.setParam(id, next[id]);
  if (kind === 'Randomize' && groups.includes('osc')) {
    const pick = () => TABLE_NAMES[Math.floor(Math.random() * TABLE_NAMES.length)];
    setTable('a', pick());
    if (Math.random() < 0.6) setTable('b', pick());
  }
  hist.relabel(kind);
  hist.end();
  app.readout(kind, groups.map((g) => GROUPS[g].label).join(', '));
}

function toggleDicePanel() {
  const btn = $('#diceBtn');
  let el = $('#dicePanel');
  if (el) { closeDice(); return; }
  const st = getSettings();
  el = document.createElement('div');
  el.id = 'dicePanel';
  el.className = 'dice-panel';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Mutate or randomize');
  el.innerHTML = `
    <div class="ph"><span class="title">VARIATIONS</span></div>
    <label class="mini">Mutate amount <output id="diceAmtVal"></output>
      <input type="range" id="diceAmt" min="0.02" max="1" step="0.01"></label>
    <fieldset><legend class="mini">Change</legend>${Object.entries(GROUPS).map(([g, d]) =>
      `<label class="mini chk"><input type="checkbox" data-group="${g}"> ${d.label}</label>`).join('')}</fieldset>
    <div class="row gap"><button class="btn" data-dice="Mutate">Mutate</button><button class="btn" data-dice="Randomize">Randomize</button></div>
    <p class="mini">Master, voice, tempo, arp/seq and macros are never changed. Undo with ⌘Z.</p>`;
  document.body.appendChild(el);
  const amt = el.querySelector('#diceAmt'), out = el.querySelector('#diceAmtVal');
  amt.value = st.randomAmount;
  out.textContent = `${Math.round(st.randomAmount * 100)}%`;
  amt.addEventListener('input', () => { setSetting('randomAmount', +amt.value); out.textContent = `${Math.round(amt.value * 100)}%`; });
  el.querySelectorAll('[data-group]').forEach((cb) => {
    cb.checked = st.randomGroups.includes(cb.dataset.group);
    cb.addEventListener('change', () => setSetting('randomGroups', [...el.querySelectorAll('[data-group]:checked')].map((x) => x.dataset.group)));
  });
  el.querySelectorAll('[data-dice]').forEach((b) => b.addEventListener('click', () => applyVariation(b.dataset.dice)));
  const r = btn.getBoundingClientRect();
  el.style.left = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8)) + 'px';
  el.style.top = r.bottom + 6 + 'px';
  btn.setAttribute('aria-expanded', 'true');
  el.querySelector('[data-dice]').focus();
  setTimeout(() => {
    document.addEventListener('pointerdown', onDiceOutside, true);
    document.addEventListener('keydown', onDiceKey, true);
  }, 0);
}
function onDiceOutside(e) { if (!e.target.closest('#dicePanel, #diceBtn')) closeDice(); }
function onDiceKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeDice(); $('#diceBtn').focus(); } }
function closeDice() {
  $('#dicePanel')?.remove();
  $('#diceBtn').setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', onDiceOutside, true);
  document.removeEventListener('keydown', onDiceKey, true);
}

// ---------------------------------------------------------------- microtuning
/** Makes `t` ({ scl, kbm } Scala text, or null) the current tuning. Returns false if it does not parse. */
function applyTuning(t) {
  let freqs = null, info = '12-TET (standard)';
  if (t && t.scl && t.scl.trim()) {
    try {
      const scl = parseScl(t.scl);
      const kbm = t.kbm && t.kbm.trim() ? parseKbm(t.kbm) : null;
      freqs = buildFreqTable(scl, kbm);
      info = `${scl.description || 'Untitled scale'} · ${scl.cents.length} notes` + (kbm ? ' · custom mapping' : '');
    } catch (err) {
      app.readout('Tuning error', err.message);
      return false;
    }
  }
  state.tuning = freqs ? { scl: t.scl, kbm: t.kbm || '' } : null;
  send({ type: 'tuning', freqs });
  const el = $('#tuningInfo');
  if (el) el.textContent = info;
  return true;
}
function bindTuning() {
  const load = (which) => async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > MAX_TUNING_TEXT) { app.readout('Tuning error', `file is over ${MAX_TUNING_TEXT / 1024} KB`); return; }
    const text = await f.text();
    const before = captureState();
    const cur = state.tuning || { scl: '', kbm: '' };
    if (which === 'kbm' && !cur.scl) { app.readout('Tuning', 'load a .scl scale first'); return; }
    if (applyTuning({ ...cur, [which]: text })) {
      hist.record(which === 'scl' ? 'Load scale' : 'Load key mapping', before);
      app.readout('Tuning', $('#tuningInfo').textContent);
    }
  };
  $('#sclFile').addEventListener('change', load('scl'));
  $('#kbmFile').addEventListener('change', load('kbm'));
  $('#sclBtn').onclick = () => { $('#sclFile').value = ''; $('#sclFile').click(); };
  $('#kbmBtn').onclick = () => { $('#kbmFile').value = ''; $('#kbmFile').click(); };
  $('#tetBtn').onclick = () => { hist.relabel('Reset tuning'); applyTuning(null); app.readout('Tuning', '12-TET (standard)'); };
}

// ---------------------------------------------------------------- undo / redo
const hist = createHistory({ capture: captureState, apply: applyState, onChange: updateUndoButtons });
function updateUndoButtons() {
  const u = $('#undoBtn'), r = $('#redoBtn');
  if (!u) return;
  u.disabled = !hist.canUndo;
  r.disabled = !hist.canRedo;
  u.title = hist.canUndo ? `Undo: ${hist.undoLabel} (⌘Z)` : 'Nothing to undo';
  r.title = hist.canRedo ? `Redo: ${hist.redoLabel} (⇧⌘Z)` : 'Nothing to redo';
}
function doUndo(redo) {
  const label = redo ? hist.redo() : hist.undo();
  app.readout(redo ? 'Redo' : 'Undo', label || 'nothing to ' + (redo ? 'redo' : 'undo'));
}
/**
 * Every edit starts with a DOM event on the synth UI, so gestures are recorded generically:
 * a snapshot is taken in the capture phase (before any handler runs) and compared once the
 * gesture is over. Asynchronous edits (file loads) call hist.record() themselves.
 */
function bindHistory() {
  const skip = (t) => !(t instanceof Element) || t.closest('footer, #undoBtn, #redoBtn');
  const endSoon = () => queueMicrotask(() => hist.end());
  document.addEventListener('pointerdown', (e) => { if (!skip(e.target)) hist.begin('Edit'); }, true);
  window.addEventListener('pointerup', () => hist.end());
  window.addEventListener('pointercancel', () => hist.end());
  for (const type of ['click', 'dblclick', 'change']) {
    document.addEventListener(type, (e) => { if (!skip(e.target)) { hist.begin('Edit'); endSoon(); } }, true);
  }
  document.addEventListener('dragstart', (e) => { if (!skip(e.target)) hist.begin('Edit'); }, true);
  document.addEventListener('dragend', () => hist.end(), true);
  document.addEventListener('wheel', (e) => {
    if (skip(e.target)) return;
    const id = e.target.closest('.knob')?.dataset.p;
    hist.touch(id ? paramLabel(id) : 'Edit');
  }, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => {
    const id = e.target instanceof Element && e.target.closest('.knob')?.dataset.p;
    if (id && /^(Arrow|Page|Home|End|Delete|Backspace)/.test(e.key)) hist.touch(paramLabel(id));
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && app.armedSrc) { app.disarm(); return; }
    const mod = e.metaKey || e.ctrlKey;
    if (!mod || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || (t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox') || t.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    if (k === 'z') { e.preventDefault(); doUndo(e.shiftKey); }
    else if (k === 'y' && e.ctrlKey) { e.preventDefault(); doUndo(true); }
  });
  $('#undoBtn').onclick = () => doUndo(false);
  $('#redoBtn').onclick = () => doUndo(true);
  updateUndoButtons();
}

function currentPreset(name, tags) {
  const custom = {};
  for (const o of ['a', 'b', 'c']) {
    const n = state.tables[o];
    if (!isBuiltin(n) && customTables.has(n)) custom[n] = serializeTable(n);
  }
  const p = {
    name,
    tags: tags || [],
    params: { ...state.params },
    matrix: state.matrix.map((r) => ({ ...r })),
    tables: { ...state.tables },
    lfoPoints: state.lfoPoints.map((pts) => pts.map((q) => [...q])),
    seq: state.seq.map((st) => ({ ...st, notes: [...st.notes] })),
    fxOrder: state.fxOrder.slice(),
  };
  if (Object.keys(custom).length) p.customTables = custom;
  if (state.tuning) p.tuning = { ...state.tuning };
  if (state.sample !== builtinSample) p.sample = serializeSample(state.sample);
  return p;
}

function selectPreset(i) {
  curPreset = (i + presetList.length) % presetList.length;
  $('#presetSel').value = String(curPreset);
  loadPreset(presetList[curPreset]);
}

function bindPresets() {
  refreshPresetList();
  const sel = $('#presetSel');
  sel.addEventListener('change', () => selectPreset(+sel.value));
  $('#pPrev').onclick = () => selectPreset(curPreset - 1);
  $('#pNext').onclick = () => selectPreset(curPreset + 1);
  $('#pSave').onclick = async () => {
    const curP = presetList[curPreset];
    const name = prompt('Preset name:', curP?.factory ? 'My Preset' : curP?.name);
    if (!name) return;
    const tags = (prompt('Tags (comma separated, e.g. Bass, Mono):', (curP?.tags || []).join(', ')) || '')
      .split(',').map((x) => x.trim()).filter(Boolean);
    if (await storeOp((st) => st.put(currentPreset(name, tags)), name)) app.readout('Saved', name);
  };
  $('#pShare').onclick = () => sharePreset();
  $('#diceBtn').onclick = () => toggleDicePanel();
  $('#recBtn').onclick = () => (recorder.on ? stopRecording() : startRecording());
  const doExport = () => {
    const curP = presetList[curPreset];
    const p = currentPreset(curP?.name || 'Sonvalt Preset', curP?.tags);
    const blob = new Blob([JSON.stringify(p)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${p.name.replace(/[^\w\- ]+/g, '')}.sonvalt.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const doImport = () => { $('#importFile').value = ''; $('#importFile').click(); };
  $('#pFile').onclick = () => {
    const r = $('#pFile').getBoundingClientRect();
    popup(r.left, r.bottom + 4, [
      { label: 'Export preset file (.json)…', fn: doExport },
      { label: 'Import preset file…', fn: doImport },
    ], $('#pFile'));
  };
  $('#importFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const before = captureState();
    try {
      const p = sanitizePreset(JSON.parse(await f.text()), {
        knownTables: (n) => customTables.has(n),
        fallbackName: f.name.replace(/\.sonvalt\.json$|\.json$/i, ''),
      });
      await storeOp((st) => st.put(p), p.name);
      loadPreset(p);
      hist.record(`Import ${p.name}`, before);
    } catch (err) { app.readout('Import failed', err.message); }
  });
  $('#pBrowse').onclick = () => openBrowser({
    presets: () => presetList,
    current: () => curPreset,
    onLoad: (i) => selectPreset(i),
    onPreview: (i, onEnd) => {
      if (i !== curPreset) selectPreset(i);
      if (ctx?.state === 'suspended') ctx.resume();
      return playPhrase(previewPhrase(presetList[i]?.tags), { noteOn: (n, v) => noteOn(n, v), noteOff: (n) => noteOff(n), onEnd });
    },
    onDelete: async (i) => {
      const p = presetList[i];
      if (!p || p.factory || p.shared || !confirm(`Delete preset "${p.name}"? This cannot be undone.`)) return;
      const keep = presetList[curPreset]?.name;
      await storeOp((st) => st.remove(p.name), keep === p.name ? undefined : keep);
    },
    onEditTags: async (i) => {
      const p = presetList[i];
      if (!p || p.factory || p.shared) return;
      const tags = (prompt('Tags (comma separated):', (p.tags || []).join(', ')) || '').split(',').map((x) => x.trim()).filter(Boolean);
      const { factory, ...stored } = p;
      await storeOp((st) => st.put({ ...stored, tags }), presetList[curPreset]?.name);
    },
  });
}

// ---------------------------------------------------------------- visuals
function warpPhase(p, mode, amt) {
  switch (mode) {
    case 1: { const q = p * (1 + amt * 15); return q - Math.floor(q); }
    case 2: return Math.pow(p, 1 + amt * 5);
    case 3: return 1 - Math.pow(1 - p, 1 + amt * 5);
    case 4: { const w = 0.5 - amt * 0.48; return p < w ? (p * 0.5) / w : 0.5 + ((p - w) * 0.5) / (1 - w); }
    case 5: return p < 0.5 ? p : p + (1 - 2 * p) * amt;
    case 7: { const q = p + amt * 0.6 * Math.sin(TAU * p); return q - Math.floor(q); }
  }
  return p;
}

const lastWt = { a: -1, b: -1, c: -1 };
function drawWavetable(o) {
  const cv = $('#wt-' + o);
  if (!cv.offsetParent) return;
  const P = state.params;
  if (o === 'c' && [1, 2].includes(P.c_mode | 0)) { drawSample(); return; }
  const { ctx: g, w, h } = setupCanvas(cv);
  const tname = o === 'c' && (P.c_mode | 0) === 3 ? spectralName() : state.tables[o];
  const tbl = getTable(tname);
  const F = tbl.frames, d = tbl.data;
  const on = !!P[o + '_on'];
  const liveWt = o === 'a' ? viz.wtA : o === 'b' ? viz.wtB : viz.posC;
  const wt = liveWt ?? (o === 'c' ? P.c_pos : P[o + '_wt']);
  lastWt[o] = wt;

  g.clearRect(0, 0, w, h);
  const ww = w * 0.66, amp = h * 0.2;
  const ox = w * 0.06, oy = h * 0.72;
  const dx = w * 0.26, dy = -h * 0.46;
  const lines = Math.min(F, 28);
  const PTS = 96;
  for (let li = lines - 1; li >= 0; li--) {
    const fi = lines === 1 ? 0 : li / (lines - 1);
    const f = Math.round(fi * (F - 1));
    const x0 = ox + dx * fi, y0 = oy + dy * fi;
    g.beginPath();
    for (let i = 0; i <= PTS; i++) {
      const idx = Math.min(TSIZE - 1, Math.floor((i / PTS) * TSIZE));
      const v = d[f * TSIZE + idx];
      const x = x0 + (i / PTS) * ww, y = y0 - v * amp;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    const near = Math.abs(fi - wt) < 0.5 / lines;
    g.strokeStyle = near ? 'rgba(120,230,255,0.35)' : `rgba(110,140,170,${0.12 + 0.18 * (1 - fi)})`;
    g.lineWidth = 1;
    g.stroke();
  }
  const fpos = wt * (F - 1), f0 = Math.floor(fpos), f1 = Math.min(F - 1, f0 + 1), ff = fpos - f0;
  const mode = o === 'c' ? 0 : P[o + '_warpMode'] | 0, amt = o === 'c' ? 0 : P[o + '_warp'];
  const x0 = ox + dx * wt, y0 = oy + dy * wt;
  g.beginPath();
  const N = 256;
  for (let i = 0; i <= N; i++) {
    let p = i / N;
    if (p >= 1) p = 0.99999;
    if (mode && mode !== 6) p = warpPhase(p, mode, amt);
    const idx = Math.min(TSIZE - 1, Math.floor(p * TSIZE));
    let v = d[f0 * TSIZE + idx] * (1 - ff) + d[f1 * TSIZE + idx] * ff;
    if (mode === 6 && amt > 0) { const q = Math.pow(2, 1 + (1 - amt) * 10); v = Math.round(v * q) / q; }
    const x = x0 + (i / N) * ww, y = y0 - v * amp;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.strokeStyle = on ? '#7ef0ff' : '#4d6070';
  g.lineWidth = 2;
  g.shadowColor = on ? 'rgba(80,220,255,0.8)' : 'transparent';
  g.shadowBlur = 8;
  g.stroke();
  g.shadowBlur = 0;
  const label = o === 'c' && (P.c_mode | 0) === 3 ? `Spectral · ${state.sample.name}` : state.tables[o];
  $('#frame-' + o).textContent = `${label} · frame ${Math.round(fpos) + 1}/${F}`;
}

let samplePeaks = null, samplePeaksFor = null;
function drawSample() {
  const cv = $('#wt-c');
  const { ctx: g, w, h } = setupCanvas(cv);
  const P = state.params;
  const smp = state.sample;
  g.clearRect(0, 0, w, h);
  const W = Math.floor(w);
  if (samplePeaksFor !== smp || !samplePeaks || samplePeaks.length !== W) {
    samplePeaks = new Float32Array(W);
    const per = smp.data.length / W;
    for (let x = 0; x < W; x++) {
      let m = 0;
      const a = Math.floor(x * per), b = Math.floor((x + 1) * per);
      for (let i = a; i < b; i += Math.max(1, Math.floor((b - a) / 64))) m = Math.max(m, Math.abs(smp.data[i]));
      samplePeaks[x] = m;
    }
    samplePeaksFor = smp;
  }
  let mx = 1e-6;
  for (const v of samplePeaks) mx = Math.max(mx, v);
  const on = !!P.c_on;
  g.fillStyle = on ? 'rgba(126,240,255,.55)' : 'rgba(110,140,170,.35)';
  for (let x = 0; x < W; x++) {
    const v = (samplePeaks[x] / mx) * h * 0.4;
    g.fillRect(x, h / 2 - v, 1, v * 2);
  }
  const pos = viz.posC ?? P.c_pos;
  const x = pos * w;
  if ((P.c_mode | 0) === 2) {
    const sizeFrac = (P.c_gsize * smp.rate) / smp.data.length;
    g.fillStyle = 'rgba(255,207,74,.18)';
    g.fillRect(x - (P.c_gspray * 0.2) * w, 0, (sizeFrac + P.c_gspray * 0.4) * w, h);
  }
  g.fillStyle = '#ffcf4a';
  g.fillRect(x - 1, 0, 2, h);
  const modeName = ['Wavetable', 'Sample', 'Granular', 'Spectral'][P.c_mode | 0];
  $('#frame-c').textContent = `${modeName} · ${smp.name} · ${(smp.data.length / smp.rate).toFixed(1)} s`;
}

// --- filter response (analytic approximations of the engine's filters) ---
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240]];
function filterMag(type, f, cutN, res) {
  const fc = 20 * Math.pow(2, cutN * 10);
  const w = f / fc;
  const k = 2 - 2 * res * 0.985;
  const den = Math.sqrt((1 - w * w) ** 2 + (k * w) ** 2);
  switch (type) {
    case 0: return 1 / den;
    case 1: return 1 / (den * den);
    case 2: return (w * w) / den;
    case 3: return (w * w / den) ** 2;
    case 4: return (w / den) * Math.sqrt(k);
    case 5: return Math.abs(1 - w * w) / den;
    case 6: { // ladder: G^4 / (1 + kk G^4), G = 1/(1+jw)
      const kk = res * 3.95;
      const mag = Math.pow(1 + w * w, -2), ph = -4 * Math.atan(w);
      const gr = mag * Math.cos(ph), gi = mag * Math.sin(ph);
      const dr = 1 + kk * gr, di = kk * gi;
      return (mag / Math.hypot(dr, di)) * (1 + kk * 0.3);
    }
    case 7: case 8: {
      const fb = (type === 7 ? 1 : -1) * res * 0.97;
      const th = TAU * f / fc;
      return (1 - Math.abs(fb) * 0.5) / Math.sqrt(1 - 2 * fb * Math.cos(th) + fb * fb);
    }
    case 9: {
      const pos = cutN * 4, i0 = Math.min(3, Math.floor(pos)), fr = pos - i0;
      const kf = 2 - res * 1.85;
      let m = 0;
      for (let b = 0; b < 3; b++) {
        const F = VOWELS[i0][b] + (VOWELS[i0 + 1][b] - VOWELS[i0][b]) * fr;
        const ww = f / F;
        m += (b === 0 ? 1 : b === 1 ? 0.8 : 0.5) * kf * ww / Math.sqrt((1 - ww * ww) ** 2 + (kf * ww) ** 2);
      }
      return m * 1.4;
    }
    case 10: {
      const fb = res * 0.9;
      const ph = -8 * Math.atan(w); // 4 first-order allpasses
      const ar = Math.cos(ph), ai = Math.sin(ph);
      const dr = 1 - fb * ar, di = -fb * ai;
      const d2 = dr * dr + di * di;
      const ur = (ar * dr + ai * di) / d2, ui = (ai * dr - ar * di) / d2; // A / (1 - fb A)
      return 0.5 * Math.hypot(1 + ur, ui);
    }
  }
  return 1;
}

function drawFilter() {
  const cv = $('#filterView');
  if (!cv.offsetParent) return;
  const { ctx: g, w, h } = setupCanvas(cv);
  const P = state.params;
  g.clearRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = 1;
  for (const f of [100, 1000, 10000]) {
    const x = (Math.log2(f / 20) / 10) * w;
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
  }
  const md = (id) => (viz.mod && DEST_IDX[id] !== undefined ? viz.mod[DEST_IDX[id]] : 0);
  const cl = (x) => Math.max(0, Math.min(1, x));
  const F = [
    { on: !!P.f_on, type: P.f_type | 0, cut: cl(P.f_cut + md('f_cut')), res: cl(P.f_res + md('f_res')), mix: cl(P.f_mix + md('f_mix')) },
    { on: !!P.f2_on, type: P.f2_type | 0, cut: cl(P.f2_cut + md('f2_cut')), res: cl(P.f2_res + md('f2_res')), mix: cl(P.f2_mix + md('f2_mix')) },
  ];
  const resp = (fi, f) => { const c = F[fi]; return c.mix * filterMag(c.type, f, c.cut, c.res) + (1 - c.mix); };
  const parallel = (P.f_route | 0) === 1 && F[0].on && F[1].on;
  const dbToY = (db) => h * 0.35 - (db / 24) * h * 0.6;
  const plot = (fn, stroke, fill, lw) => {
    g.beginPath();
    for (let i = 0; i <= 200; i++) {
      const f = 20 * Math.pow(2, (i / 200) * 10);
      const m = fn(f);
      const db = Math.max(-60, 20 * Math.log10(Math.max(m, 1e-6)));
      const x = (i / 200) * w, y = Math.min(h - 1, dbToY(db));
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.strokeStyle = stroke; g.lineWidth = lw; g.stroke();
    if (fill) { g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fillStyle = fill; g.fill(); }
  };
  // individual curves (faint), then the combined response
  F.forEach((c, i) => { if (c.on) plot((f) => resp(i, f), i === 0 ? 'rgba(255,179,71,.35)' : 'rgba(255,120,170,.35)', null, 1); });
  const total = (f) => {
    if (parallel) return 0.7 * (resp(0, f) + resp(1, f));
    let m = 1;
    if (F[0].on) m *= resp(0, f);
    if (F[1].on) m *= resp(1, f);
    return m;
  };
  const any = F[0].on || F[1].on;
  plot(total, any ? (curFlt === 1 ? '#ffb347' : '#ff78aa') : '#5a5a5a', any ? 'rgba(255,170,60,0.10)' : 'rgba(120,120,120,0.08)', 2);
}

function drawEnv() {
  const cv = $('#envView');
  if (!cv.offsetParent) return;
  const { ctx: g, w, h } = setupCanvas(cv);
  const P = state.params, e = curEnv;
  const a = P[`e${e}_a`], ho = P[`e${e}_h`], d = P[`e${e}_d`], s = P[`e${e}_s`], r = P[`e${e}_r`];
  const ae = Math.pow(2, -2 * P[`e${e}_ac`]), de = Math.pow(2, 2 * P[`e${e}_dc`]), re = Math.pow(2, 2 * P[`e${e}_rc`]);
  g.clearRect(0, 0, w, h);
  const total = Math.max(0.3, a + ho + d + r) * 1.25;
  const sx = (w - 10) / total, top = 8, bot = h - 6, H = bot - top;
  const sus = total * 0.2;
  const pts = [];
  let x = 5;
  for (let i = 0; i <= 30; i++) { const tt = i / 30; pts.push([x + tt * a * sx, bot - Math.pow(tt, ae) * H]); }
  x += a * sx;
  x += ho * sx; pts.push([x, top]);
  const xd = x;
  for (let i = 1; i <= 30; i++) { const tt = i / 30; pts.push([xd + tt * d * sx, bot - (s + (1 - s) * Math.pow(1 - tt, de)) * H]); }
  x = xd + d * sx + sus * sx; pts.push([x, bot - s * H]);
  const xr = x;
  for (let i = 1; i <= 30; i++) { const tt = i / 30; pts.push([xr + tt * r * sx, bot - s * Math.pow(1 - tt, re) * H]); }
  g.beginPath();
  pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
  g.strokeStyle = '#b48cff';
  g.lineWidth = 2;
  g.stroke();
  g.lineTo(pts[pts.length - 1][0], bot);
  g.lineTo(5, bot);
  g.closePath();
  g.fillStyle = 'rgba(180,140,255,0.12)';
  g.fill();
  const lv = viz.env[e - 1];
  if (viz.voices > 0 && lv > 0.001) {
    g.fillStyle = '#e6d9ff';
    g.fillRect(w - 6, bot - lv * H, 4, lv * H);
  }
}

function lfoShapeVal(shape, ph, pts) {
  switch (shape) {
    case 0: return 0.5 - 0.5 * Math.cos(TAU * ph);
    case 1: return ph < 0.5 ? 2 * ph : 2 - 2 * ph;
    case 2: return ph;
    case 3: return 1 - ph;
    case 4: return ph < 0.5 ? 1 : 0;
    case 5: return Math.floor(ph * 8) % 3 === 0 ? 0.8 : Math.floor(ph * 8) % 2 ? 0.3 : 0.55;
    case 6: return 0.5 + 0.35 * Math.sin(TAU * ph * 2 + 1) * Math.cos(TAU * ph);
    case 7: {
      for (let i = 1; i < pts.length; i++) {
        if (ph <= pts[i][0]) {
          const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
          return x1 - x0 < 1e-9 ? y1 : y0 + (y1 - y0) * ((ph - x0) / (x1 - x0));
        }
      }
      return pts[pts.length - 1][1];
    }
  }
  return 0;
}

function drawLfo() {
  const cv = $('#lfoView');
  if (!cv.offsetParent) return;
  const { ctx: g, w, h } = setupCanvas(cv);
  const l = curLfo, P = state.params;
  const shape = P[`l${l}_shape`] | 0;
  const pts = state.lfoPoints[l - 1];
  g.clearRect(0, 0, w, h);
  const pad = 8, W = w - pad * 2, H = h - pad * 2;
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  for (let i = 1; i < 4; i++) { const x = pad + (W * i) / 4; g.beginPath(); g.moveTo(x, pad); g.lineTo(x, pad + H); g.stroke(); }
  g.beginPath();
  for (let i = 0; i <= 200; i++) {
    const ph = i / 200;
    const v = lfoShapeVal(shape, Math.min(ph, 0.99999), pts);
    const x = pad + ph * W, y = pad + (1 - v) * H;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.strokeStyle = '#5cf2a6';
  g.lineWidth = 2;
  g.stroke();
  g.lineTo(pad + W, pad + H); g.lineTo(pad, pad + H); g.closePath();
  g.fillStyle = 'rgba(90,240,160,0.10)';
  g.fill();
  if (shape === 7) {
    for (const [x, y] of pts) {
      g.beginPath();
      g.arc(pad + x * W, pad + (1 - y) * H, 4, 0, TAU);
      g.fillStyle = '#0d1a14';
      g.fill();
      g.strokeStyle = '#5cf2a6';
      g.lineWidth = 1.5;
      g.stroke();
    }
  }
  const ph = viz.lfoPh[l - 1];
  if (ph != null) {
    const v = viz.lfoV[l - 1];
    const x = pad + ph * W;
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, pad); g.lineTo(x, pad + H); g.stroke();
    g.beginPath(); g.arc(x, pad + (1 - v) * H, 3.5, 0, TAU); g.fillStyle = '#fff'; g.fill();
  }
}

function bindLfoEditor() {
  const cv = $('#lfoView');
  let drag = -1;
  const pos = (e) => {
    const r = cv.getBoundingClientRect(), pad = 8;
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left - pad) / (r.width - pad * 2))),
      Math.max(0, Math.min(1, 1 - (e.clientY - r.top - pad) / (r.height - pad * 2))),
    ];
  };
  const isCustom = () => (state.params[`l${curLfo}_shape`] | 0) === 7;
  const hit = (pts, x, y) => {
    const r = cv.getBoundingClientRect();
    return pts.findIndex(([px, py]) => Math.hypot((px - x) * r.width, (py - y) * r.height) < 9);
  };
  const commit = () => {
    send({ type: 'lfoPoints', idx: curLfo - 1, points: state.lfoPoints[curLfo - 1] });
    dirty.add('lfo');
  };
  cv.addEventListener('pointerdown', (e) => {
    if (!isCustom()) { app.readout(`LFO ${curLfo}`, 'select "Custom" shape to draw'); return; }
    const pts = state.lfoPoints[curLfo - 1];
    const [x, y] = pos(e);
    let i = hit(pts, x, y);
    if (i < 0) {
      i = pts.findIndex((p) => p[0] > x);
      if (i <= 0) i = pts.length - 1;
      pts.splice(i, 0, [x, y]);
    }
    drag = i;
    cv.setPointerCapture(e.pointerId);
    commit();
  });
  cv.addEventListener('pointermove', (e) => {
    if (drag < 0) return;
    const pts = state.lfoPoints[curLfo - 1];
    let [x, y] = pos(e);
    if (drag === 0) x = 0;
    else if (drag === pts.length - 1) x = 1;
    else x = Math.max(pts[drag - 1][0], Math.min(pts[drag + 1][0], x));
    pts[drag] = [x, y];
    commit();
  });
  cv.addEventListener('pointerup', () => { drag = -1; });
  cv.addEventListener('dblclick', (e) => {
    if (!isCustom()) return;
    const pts = state.lfoPoints[curLfo - 1];
    const [x, y] = pos(e);
    const i = hit(pts, x, y);
    if (i > 0 && i < pts.length - 1) { pts.splice(i, 1); commit(); }
  });
}

let scopeMode = 'scope';
let scopeBuf = null, specBuf = null;
function drawScope() {
  const cv = $('#scope');
  const { ctx: g, w, h } = setupCanvas(cv);
  g.clearRect(0, 0, w, h);
  if (!analyser) return;
  g.strokeStyle = '#7ef0ff';
  g.lineWidth = 1.2;
  g.beginPath();
  if (scopeMode === 'scope') {
    if (!scopeBuf) scopeBuf = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(scopeBuf);
    let start = 0;
    for (let i = 1; i < scopeBuf.length / 2; i++) if (scopeBuf[i - 1] < 0 && scopeBuf[i] >= 0) { start = i; break; }
    const N = 512;
    for (let i = 0; i < N; i++) {
      const v = scopeBuf[start + i] || 0;
      const x = (i / N) * w, y = h / 2 - v * h * 0.45;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
  } else {
    if (!specBuf) specBuf = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(specBuf);
    const ny = ctx.sampleRate / 2;
    for (let i = 0; i <= 120; i++) {
      const f = 20 * Math.pow(1000, i / 120);
      const b = Math.min(specBuf.length - 1, Math.round((f / ny) * specBuf.length));
      const db = Math.max(-100, specBuf[b]);
      const x = (i / 120) * w, y = h - ((db + 100) / 100) * h;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
  }
  g.stroke();
}

function frame() {
  if (dirty.has('wt-a')) drawWavetable('a');
  if (dirty.has('wt-b')) drawWavetable('b');
  if (dirty.has('wt-c')) drawWavetable('c');
  if (dirty.has('filter')) drawFilter();
  if (dirty.has('env')) drawEnv();
  if (dirty.has('lfo')) drawLfo();
  if (dirty.has('seq') && seqEditor) seqEditor.render();
  dirty.clear();
  drawScope();
  requestAnimationFrame(frame);
}

function onViz(m) {
  const prevActive = viz.voices > 0;
  const prevStep = viz.step;
  viz = m;
  $('#voiceCount').textContent = m.voices;
  const active = m.voices > 0;
  if (active || prevActive) {
    if ((m.wtA ?? state.params.a_wt) !== lastWt.a) dirty.add('wt-a');
    if ((m.wtB ?? state.params.b_wt) !== lastWt.b) dirty.add('wt-b');
    if ((m.posC ?? state.params.c_pos) !== lastWt.c) dirty.add('wt-c');
    dirty.add('filter');
    dirty.add('env');
  }
  if (m.step !== prevStep) dirty.add('seq');
  dirty.add('lfo');
  for (const id in knobs) {
    const def = PARAMS[id];
    if (!def.mod || DEST_IDX[def.mod] === undefined) continue;
    let scale = 1;
    if (def.mod.endsWith('_pitch')) scale = id.endsWith('_semi') ? 1 : id.endsWith('_oct') ? 0.25 : null;
    else if (/^l\d_rate$/.test(def.mod)) scale = 0.365;
    else if (def.mod === 'c_gsize' || def.mod === 'c_gdens') scale = 0.4;
    const mv = m.mod && scale != null ? m.mod[DEST_IDX[def.mod]] * scale : null;
    knobs[id].forEach((kn) => kn.setLive(mv));
  }
}

// ---------------------------------------------------------------- keyboard & MIDI
let baseOct = 4;
const held = new Map();
const keyEls = {};
const KEYMAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16 };

function noteOn(note, vel = 0.8, ch = 0) {
  if (!node) return;
  if (recorder.on) recorder.lastNote = note;
  send({ type: 'noteOn', note, vel, ch });
  keyEls[note]?.classList.add('down');
}
function noteOff(note, ch = 0) {
  send({ type: 'noteOff', note, ch });
  keyEls[note]?.classList.remove('down');
}

/** On-screen key range for the keyboard's width: 5 octaves on desktops, 3 on tablets, 2 on phones. */
function keyboardRange(width) {
  const octs = width >= 900 ? 5 : width >= 480 ? 3 : 2;
  if (octs === 5) return [36, 96];
  let lo = (baseOct + 1) * 12 - (octs === 3 ? 12 : 0);   // follows the octave buttons
  lo = Math.max(0, Math.min(127 - octs * 12, lo));
  return [lo, lo + octs * 12];
}
let kbRange = null;
function renderKeys() {
  const kb = $('#keyboard');
  const range = keyboardRange(kb.clientWidth || innerWidth);
  if (kbRange && range[0] === kbRange[0] && range[1] === kbRange[1]) return;
  kbRange = range;
  const [lo, hi] = range;
  for (const k in keyEls) delete keyEls[k];
  let whites = 0;
  for (let n = lo; n <= hi; n++) if (![1, 3, 6, 8, 10].includes(n % 12)) whites++;
  const ww = 100 / whites;
  let wi = 0;
  let html = '';
  for (let n = lo; n <= hi; n++) {
    const black = [1, 3, 6, 8, 10].includes(n % 12);
    if (black) html += `<div class="key black" data-n="${n}" style="left:${(wi - 0.32) * ww}%;width:${ww * 0.64}%"></div>`;
    else {
      html += `<div class="key white" data-n="${n}" style="left:${wi * ww}%;width:${ww}%">${n % 12 === 0 ? `<span>C${n / 12 - 1}</span>` : ''}</div>`;
      wi++;
    }
  }
  kb.innerHTML = html;
  $$('.key', kb).forEach((el) => { keyEls[+el.dataset.n] = el; });
}

function buildKeyboard() {
  const kb = $('#keyboard');
  renderKeys();
  new ResizeObserver(() => renderKeys()).observe(kb);

  const ptrNote = new Map();
  const velFrom = (e, el) => {
    const r = el.getBoundingClientRect();
    return Math.max(0.15, Math.min(1, (e.clientY - r.top) / r.height * 1.1));
  };
  kb.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.key');
    if (!el) return;
    kb.setPointerCapture(e.pointerId);
    const n = +el.dataset.n;
    ptrNote.set(e.pointerId, n);
    noteOn(n, velFrom(e, el));
  });
  kb.addEventListener('pointermove', (e) => {
    if (!ptrNote.has(e.pointerId)) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.key');
    if (!el) return;
    const n = +el.dataset.n, prev = ptrNote.get(e.pointerId);
    if (n !== prev) { noteOff(prev); noteOn(n, velFrom(e, el)); ptrNote.set(e.pointerId, n); }
  });
  const end = (e) => {
    if (!ptrNote.has(e.pointerId)) return;
    noteOff(ptrNote.get(e.pointerId));
    ptrNote.delete(e.pointerId);
  };
  kb.addEventListener('pointerup', end);
  kb.addEventListener('pointercancel', end);

  const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'range';
  const updOct = () => { $('#octLbl').textContent = 'C' + baseOct; renderKeys(); };
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing()) return;
    const key = e.key.toLowerCase();
    if (key === 'z') { baseOct = Math.max(0, baseOct - 1); updOct(); return; }
    if (key === 'x') { baseOct = Math.min(8, baseOct + 1); updOct(); return; }
    if (key in KEYMAP && !held.has(key)) {
      const n = (baseOct + 1) * 12 + KEYMAP[key];
      held.set(key, n);
      noteOn(n, 0.8);
    }
  });
  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (held.has(key)) { noteOff(held.get(key)); held.delete(key); }
  });
  window.addEventListener('blur', () => { held.forEach((n) => noteOff(n)); held.clear(); });
  $('#octDown').onclick = () => { baseOct = Math.max(0, baseOct - 1); updOct(); };
  $('#octUp').onclick = () => { baseOct = Math.min(8, baseOct + 1); updOct(); };

  const bw = $('#bendWheel'), mw = $('#modWheel');
  bw.addEventListener('input', () => send({ type: 'bend', value: +bw.value }));
  const springBack = () => { bw.value = 0; send({ type: 'bend', value: 0 }); };
  bw.addEventListener('pointerup', springBack);
  bw.addEventListener('change', springBack);
  mw.addEventListener('input', () => send({ type: 'modwheel', value: +mw.value }));
}

// ---------------------------------------------------------------- MIDI clock / program change
const clock = new ClockFollower();
let transportRunning = false;
function onRealtime(s0, ts) {
  if (getSettings().clockSource !== 'midi') return;
  if (s0 === 0xf8) {
    const bpm = clock.tick(ts);
    if (bpm !== null) app.setParam('g_bpm', bpm);
  } else if (s0 === 0xfa || s0 === 0xfb) {     // start / continue
    transportRunning = true;
    send({ type: 'transport', running: true, restart: s0 === 0xfa });
    updateClockInfo();
  } else if (s0 === 0xfc) {                    // stop
    transportRunning = false;
    send({ type: 'transport', running: false });
    updateClockInfo();
  }
}
function updateClockInfo() {
  const el = $('#clockInfo');
  if (!el) return;
  if (getSettings().clockSource !== 'midi') { el.textContent = ''; return; }
  const stale = clock.isStale(performance.now());
  el.textContent = stale ? 'Waiting for MIDI clock… (keeping last tempo)'
    : `${clock.bpm ? clock.bpm.toFixed(1) : '…'} BPM · ${transportRunning ? '▶ playing' : '■ stopped'}`;
  el.classList.toggle('warn', stale);
}
function bindClockSettings() {
  const st = getSettings();
  const sel = $('#clockSrc'), pc = $('#pcToggle');
  sel.value = st.clockSource;
  pc.checked = st.programChange;
  const apply = () => {
    const midi = getSettings().clockSource === 'midi';
    clock.reset();
    transportRunning = false;
    send({ type: 'transport', sync: midi, running: false });
    knobs.g_bpm?.forEach((kn) => kn.el.classList.toggle('ext', midi));
    updateClockInfo();
  };
  sel.addEventListener('change', (e) => { e.stopPropagation(); setSetting('clockSource', sel.value); apply(); });
  pc.addEventListener('change', (e) => { e.stopPropagation(); setSetting('programChange', pc.checked); });
  setInterval(updateClockInfo, 500);
  app.syncTransport = apply;
}

function onMidi(ev) {
  const [s0, d1, d2] = ev.data;
  if (s0 >= 0xf8) { onRealtime(s0, ev.timeStamp || performance.now()); return; }
  if (s0 >= 0xf0) return;   // sysex and system common
  const cmd = s0 & 0xf0, ch = s0 & 0x0f;
  if (cmd === 0xc0) {
    if (getSettings().programChange && d1 < presetList.length) selectPreset(d1);
    return;
  }
  const mpe = !!state.params.g_mpe;
  const member = mpe && ch !== 0; // MPE lower zone: ch 1 master, 2–16 members
  const noteCh = mpe ? ch : 0;
  if (cmd === 0x90 && d2 > 0) noteOn(d1, d2 / 127, noteCh);
  else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) noteOff(d1, noteCh);
  else if (cmd === 0xe0) {
    const v = ((d2 << 7) | d1) / 8192 - 1;
    if (member) send({ type: 'vbend', ch, value: v });
    else { send({ type: 'bend', value: v }); $('#bendWheel').value = v; }
  } else if (cmd === 0xd0) {
    if (member) send({ type: 'vpress', ch, value: d1 / 127 });
    else send({ type: 'pressure', value: d1 / 127 });
  } else if (cmd === 0xa0) send({ type: 'polyPressure', note: d1, value: d2 / 127 });
  else if (cmd === 0xb0) {
    if (member && d1 === 74) { send({ type: 'vslide', ch, value: d2 / 127 }); return; }
    if (app.handleCC(d1, d2)) return;
    if (d1 === 1) { send({ type: 'modwheel', value: d2 / 127 }); $('#modWheel').value = d2 / 127; }
    else if (d1 === 64) send({ type: 'sustain', on: d2 >= 64 });
    else if (d1 === 74) send({ type: 'slide', value: d2 / 127 });
    else if (d1 === 123 || d1 === 120) send({ type: 'allOff' });
  }
}

// MIDI access is only requested from the "Connect MIDI" button, so the first run never opens a
// permission prompt. If the browser already granted it on an earlier visit, connect silently.
async function initMidi() {
  const st = $('#midiStatus');
  const btn = $('#midiConnect');
  if (!navigator.requestMIDIAccess) { st.textContent = 'Web MIDI not supported in this browser'; return; }
  btn.hidden = false;
  btn.onclick = connectMidi;
  try {
    if ((await navigator.permissions?.query({ name: 'midi' }))?.state === 'granted') connectMidi();
  } catch { /* permission name not queryable: wait for the button */ }
}

async function connectMidi() {
  const st = $('#midiStatus');
  const btn = $('#midiConnect');
  btn.disabled = true;
  try {
    const access = await navigator.requestMIDIAccess();
    btn.hidden = true;
    const attach = () => {
      const rows = [];
      access.inputs.forEach((inp) => {
        const row = document.createElement('div');
        row.textContent = `🎹 ${inp.name}`;
        rows.push(row);
        inp.onmidimessage = onMidi;
      });
      if (rows.length) st.replaceChildren(...rows); else st.textContent = 'No MIDI inputs found';
    };
    attach();
    access.onstatechange = attach;
  } catch {
    st.textContent = 'MIDI access denied';
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------- audio
async function startAudio() {
  ctx = new AudioContext({ latencyHint: 'interactive' });
  await ctx.audioWorklet.addModule('js/synth-processor.js');
  node = new AudioWorkletNode(ctx, 'sonvalt-synth', {
    numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, FX_DESTS.length],
    processorOptions: { srcs: SOURCES.map((x) => x[0]), dests: DESTS.map((x) => x[0]), fxDests: FX_DESTS.map((x) => x[0]) },
  });
  node.port.onmessage = (e) => {
    if (e.data.type === 'viz') onViz(e.data);
    else if (e.data.type === 'engine') $('#engineInfo').textContent = e.data.info;
  };
  fx = new FXRack(ctx);
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.6;
  node.connect(fx.input, 0);
  fx.connectMods(node, 1, FX_DESTS.map((x) => x[0]));
  // Safety limiter: catches chord peaks above 0 dBFS instead of hard-clipping at the device.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  fx.output.connect(limiter).connect(analyser);
  await setupRecorder(limiter);
  analyser.connect(ctx.destination);
  fx.setOrder(state.fxOrder);

  send({ type: 'params', values: state.params });
  send({ type: 'matrix', rows: state.matrix });
  state.lfoPoints.forEach((pts, i) => send({ type: 'lfoPoints', idx: i, points: pts }));
  sendSeq();
  send({ type: 'sample', data: state.sample.data, rate: state.sample.rate });
  setTable('a', state.tables.a);
  setTable('b', state.tables.b);
  setTable('c', state.tables.c);
  for (const id in state.params) if (isFx(id)) fx.set(id, state.params[id]);
  if (ctx.state !== 'running') await ctx.resume();
  initMidi();
  app.syncTransport?.();
  applyTuning(state.tuning);
  try {
    const bytes = await (await fetch('js/sonvalt-dsp.wasm')).arrayBuffer();
    send({ type: 'wasm', bytes }, [bytes]);
  } catch (err) { $('#engineInfo').textContent = 'WebAssembly kernel not found — using JavaScript'; }
}

// ---------------------------------------------------------------- recording
const REC_MAX_S = 300;
const recorder = { node: null, on: false, chunks: [], frames: 0, lastNote: null, timer: 0, started: 0 };

async function setupRecorder(source) {
  try {
    await ctx.audioWorklet.addModule('js/recorder-processor.js');
    const n = new AudioWorkletNode(ctx, 'sonvalt-recorder', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit',
    });
    const mute = ctx.createGain();
    mute.gain.value = 0;
    source.connect(n);
    n.connect(mute).connect(ctx.destination);
    n.port.onmessage = (e) => {
      const { L, R, last } = e.data;
      if (L.length) { recorder.chunks.push([L, R]); recorder.frames += L.length; }
      if (recorder.frames >= REC_MAX_S * ctx.sampleRate && recorder.on) stopRecording();
      if (last) finishRecording();
    };
    recorder.node = n;
  } catch (err) {
    console.warn('recorder unavailable', err);
    $('#recBtn').disabled = true;
    $('#recBtn').title = 'Recording is not supported in this browser';
  }
}

function startRecording() {
  if (!recorder.node) { app.readout('REC', 'press Power on first'); return; }
  Object.assign(recorder, { on: true, chunks: [], frames: 0, lastNote: null, started: performance.now() });
  recorder.node.port.postMessage('start');
  const b = $('#recBtn');
  b.classList.add('on');
  b.setAttribute('aria-pressed', 'true');
  const tick = () => {
    const t = (performance.now() - recorder.started) / 1000;
    b.textContent = `■ ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  };
  tick();
  recorder.timer = setInterval(tick, 250);
  app.readout('Recording', `up to ${REC_MAX_S / 60} min`);
}

function stopRecording() {
  recorder.on = false;
  clearInterval(recorder.timer);
  recorder.node.port.postMessage('stop');   // the final chunk arrives with last: true
  const b = $('#recBtn');
  b.classList.remove('on');
  b.setAttribute('aria-pressed', 'false');
  b.textContent = '● REC';
}

function finishRecording() {
  const sr = ctx.sampleRate;
  const raw = joinChunks(recorder.chunks);
  recorder.chunks = [];
  const trimmed = trimSilence(raw, { sampleRate: sr, thresholdDb: -70 });
  if (!trimmed[0].length) { app.readout('Recording', 'nothing was recorded (silence)'); return; }
  const secs = (raw[0].length / sr).toFixed(1);
  app.readout('Recorded', `${secs} s · peak ${peakDb(raw).toFixed(1)} dBFS`);
  const name = presetList[curPreset]?.name || 'sonvalt';
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const file = `sonvalt-${name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-')}-${stamp}.wav`;
  const download = (channels, bitDepth) => {
    const blob = new Blob([encodeWav({ channels, sampleRate: sr, bitDepth })], { type: 'audio/wav' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const r = $('#recBtn').getBoundingClientRect();
  popup(r.left, r.bottom + 4, [
    { label: `Download WAV · 24-bit (${secs} s)`, fn: () => download(raw, 24) },
    { label: 'Download WAV · silence trimmed', fn: () => download(trimmed, 24) },
    { label: 'Download WAV · 16-bit, trimmed', fn: () => download(trimmed, 16) },
    { label: 'Send to Osc C (sample)', fn: () => sendRecordingToOscC(trimmed, sr) },
    { label: 'Discard', fn: () => app.readout('Recording', 'discarded') },
  ]);
}

function sendRecordingToOscC(channels, sr) {
  const before = captureState();
  let data = toMono(channels);
  if (data.length > sr * 20) data = data.slice(0, sr * 20);
  setSample({ data, rate: sr, name: 'Recording', root: recorder.lastNote ?? 60 });
  if ((state.params.c_mode | 0) === 0) app.setParam('c_mode', 1);
  app.setParam('c_on', 1);
  hist.record('Resample to Osc C', before);
  app.readout('Osc C', `recording loaded (${(data.length / sr).toFixed(1)} s, root ${recorder.lastNote ?? 60})`);
}

// ---------------------------------------------------------------- boot
buildLayout();
bindControls();
fillTableSelects();
bindPresets();
initUserPresets().catch((err) => app.readout('Presets', `could not open storage: ${err.message}`));
buildKeyboard();
bindLfoEditor();
selectEnv(1);
selectLfo(1);
selectFlt(1);
curPreset = 1;
loadPreset(FACTORY[1]);
$('#presetSel').value = '1';
bindHistory();
bindClockSettings();
bindTuning();
hist.clear();
openSharedFromHash();
window.addEventListener('hashchange', openSharedFromHash);
updateLfoSyncVis();
updateArpVis();
updateOscCMode();
renderMatrix();
renderCCMap();
requestAnimationFrame(frame);
window.addEventListener('resize', () => ['wt-a', 'wt-b', 'wt-c', 'filter', 'env', 'lfo', 'seq'].forEach((d) => dirty.add(d)));

$('#startBtn').addEventListener('click', async () => {
  $('#startBtn').textContent = 'Starting…';
  try {
    await startAudio();
    $('#overlay').remove();
  } catch (err) {
    console.error(err);
    $('#startBtn').textContent = 'Audio failed: ' + err.message;
  }
});

window.sonvalt = { state, app, noteOn, noteOff, midi: onMidi, get ctx() { return ctx; }, get node() { return node; }, get fx() { return fx; } };

// ---- PWA: service worker + install prompt ----
// The Install button appears only once the browser fires beforeinstallprompt; browsers that never
// do (Safari, Firefox, Arc, Dia) get a hint pointing at their own install option instead.
const pwa = { offline: 'Works offline once loaded.', prompt: null, installed: false, platform: installPlatform(navigator) };
function showPwaInfo() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const { button, hint } = installUi({ standalone, installed: pwa.installed, canPrompt: !!pwa.prompt, platform: pwa.platform });
  $('#installBtn').hidden = !button;
  $('#pwaInfo').textContent = `${pwa.offline} ${hint}`;
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  pwa.prompt = e;
  showPwaInfo();
});
$('#installBtn').addEventListener('click', async () => {
  const evt = pwa.prompt;
  if (!evt) return;
  pwa.prompt = null; // each event can show the prompt only once
  evt.prompt();
  const { outcome } = await evt.userChoice;
  if (outcome === 'accepted') pwa.installed = true;
  showPwaInfo();
});
window.addEventListener('appinstalled', () => { pwa.installed = true; pwa.prompt = null; showPwaInfo(); });
if ('serviceWorker' in navigator && isSecureContext) {
  navigator.serviceWorker.register('sw.js').then(
    () => { pwa.offline = 'Offline cache ready.'; showPwaInfo(); },
    (err) => { pwa.offline = `Service worker unavailable: ${err.message.replace(/\.?$/, '.')}`; showPwaInfo(); },
  );
} else {
  pwa.offline = 'Offline mode needs HTTPS or localhost.';
}
showPwaInfo();
