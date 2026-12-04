// Parameter definitions: ranges, defaults, display formatting and knob curves.
import { DELAY_DIVS } from './fx.js';

export const WARPS_A = ['Off', 'Sync', 'Bend +', 'Bend −', 'Squeeze', 'Mirror', 'Quantize', 'FM ← B'];
export const WARPS_B = ['Off', 'Sync', 'Bend +', 'Bend −', 'Squeeze', 'Mirror', 'Quantize', 'FM ← A'];
export const FILTER_TYPES = ['Low 12', 'Low 24', 'High 12', 'High 24', 'Band 12', 'Notch', 'Ladder 24', 'Comb +', 'Comb −', 'Formant', 'Phaser'];
export const FILTER_ROUTES = ['Serial', 'Parallel'];
export const OSC_C_MODES = ['Wavetable', 'Sample', 'Granular', 'Spectral'];
export const ARP_MODES = ['Off', 'Arpeggiator', 'Sequencer'];
export const ARP_PATTERNS = ['Up', 'Down', 'Up-Down', 'Down-Up', 'Random', 'As Played', 'Chord'];
export const ARP_DIVS = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/4T', '1/8T', '1/16T', '1/8.', '1/16.'];
export const QUALITY = ['Normal', 'High (2× OS)'];
export const FLTFX_TYPES = ['Low Pass', 'High Pass', 'Band Pass', 'Notch'];
export const LFO_SHAPES = ['Sine', 'Triangle', 'Saw Up', 'Saw Down', 'Square', 'S&H', 'Smooth Rnd', 'Custom'];
export const LFO_MODES = ['Free', 'Retrig', 'Envelope'];
export const LFO_DIVS = ['8 bars', '4 bars', '2 bars', '1 bar', '1/2', '1/4', '1/8', '1/16', '1/32',
  '1/2.', '1/4.', '1/8.', '1/16.', '1/2T', '1/4T', '1/8T', '1/16T'];
export const SUB_SHAPES = ['Sine', 'Triangle', 'Saw', 'Square'];
export const NOISE_TYPES = ['White', 'Pink'];
export const DIST_MODES = ['Tube', 'Soft Clip', 'Hard Clip', 'Fold', 'Crush'];

export const SOURCES = [
  ['env1', 'ENV 1'], ['env2', 'ENV 2'], ['env3', 'ENV 3'],
  ['lfo1', 'LFO 1'], ['lfo2', 'LFO 2'], ['lfo3', 'LFO 3'], ['lfo4', 'LFO 4'],
  ['vel', 'Velocity'], ['note', 'Note #'], ['modwheel', 'Mod Wheel'],
  ['macro1', 'Macro 1'], ['macro2', 'Macro 2'], ['macro3', 'Macro 3'], ['macro4', 'Macro 4'],
  ['random', 'Note Random'], ['bend', 'Pitch Bend'], ['pressure', 'Pressure/AT'], ['slide', 'Slide (CC74)'],
];
export const DESTS = [
  ['a_wt', 'A WT Pos'], ['a_pitch', 'A Pitch'], ['a_level', 'A Level'], ['a_pan', 'A Pan'],
  ['a_warp', 'A Warp'], ['a_detune', 'A Detune'], ['a_blend', 'A Blend'],
  ['b_wt', 'B WT Pos'], ['b_pitch', 'B Pitch'], ['b_level', 'B Level'], ['b_pan', 'B Pan'],
  ['b_warp', 'B Warp'], ['b_detune', 'B Detune'], ['b_blend', 'B Blend'],
  ['c_pos', 'C Position'], ['c_pitch', 'C Pitch'], ['c_level', 'C Level'], ['c_pan', 'C Pan'],
  ['c_gsize', 'C Grain Size'], ['c_gdens', 'C Grain Density'],
  ['sub_level', 'Sub Level'], ['n_level', 'Noise Level'],
  ['f_cut', 'F1 Cutoff'], ['f_res', 'F1 Res'], ['f_drive', 'F1 Drive'], ['f_mix', 'F1 Mix'],
  ['f2_cut', 'F2 Cutoff'], ['f2_res', 'F2 Res'], ['f2_drive', 'F2 Drive'], ['f2_mix', 'F2 Mix'],
  ['l1_rate', 'LFO 1 Rate'], ['l2_rate', 'LFO 2 Rate'], ['l3_rate', 'LFO 3 Rate'], ['l4_rate', 'LFO 4 Rate'],
  ['amp', 'Amp'],
];
// FX destinations are evaluated globally (newest voice) and drive Web Audio params
export const FX_DESTS = [
  ['dist_drive', 'FX Dist Drive'], ['dist_mix', 'FX Dist Mix'], ['cho_rate', 'FX Chorus Rate'], ['cho_mix', 'FX Chorus Mix'],
  ['pha_freq', 'FX Phaser Freq'], ['pha_mix', 'FX Phaser Mix'], ['dly_fb', 'FX Delay Feedback'], ['dly_mix', 'FX Delay Mix'],
  ['rev_mix', 'FX Reverb Mix'], ['eq_lg', 'FX EQ Low'], ['eq_mg', 'FX EQ Mid'], ['eq_hg', 'FX EQ High'],
  ['flt_cut', 'FX Filter Cutoff'], ['flt_res', 'FX Filter Res'], ['dim_mix', 'FX Dimension Mix'], ['mb_amt', 'FX Multiband Amt'],
];
export const ALL_DESTS = [...DESTS, ...FX_DESTS];
const DEST_SET = new Set(ALL_DESTS.map((d) => d[0]));

// --- formatters ---
const pct = (v) => `${Math.round(v * 100)}%`;
const int = (v) => `${Math.round(v)}`;
const sint = (v) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`);
const cents = (v) => `${v > 0 ? '+' : ''}${Math.round(v)} ct`;
const pan = (v) => (Math.abs(v) < 0.01 ? 'C' : v < 0 ? `${Math.round(-v * 100)}L` : `${Math.round(v * 100)}R`);
const secs = (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
const hz = (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${v < 10 ? v.toFixed(2) : Math.round(v)} Hz`);
const cutoff = (v) => hz(20 * Math.pow(2, v * 10));
const db = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const deg = (v) => `${Math.round(v * 360)}°`;
const NOTE = (v) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][Math.round(v) % 12] + (Math.floor(Math.round(v) / 12) - 1);
const curveFmt = (v) => (Math.abs(v) < 0.02 ? 'Linear' : v > 0 ? `Exp ${Math.round(v * 100)}` : `Log ${Math.round(-v * 100)}`);

// --- curves (value <-> normalized knob position) ---
const powCurve = (max, e, min = 0) => ({
  toN: (v) => Math.pow((v - min) / (max - min), 1 / e),
  fromN: (n) => min + (max - min) * Math.pow(n, e),
});
function expCurveF(min, max) { return expCurve(min, max); }
const expCurve = (min, max) => ({
  toN: (v) => Math.log(v / min) / Math.log(max / min),
  fromN: (n) => min * Math.pow(max / min, n),
});

export const PARAMS = {};
function knob(id, label, def, min, max, o = {}) {
  PARAMS[id] = { id, label, def, min, max, kind: 'knob', fmt: pct, ...o };
  if (!('mod' in o)) PARAMS[id].mod = DEST_SET.has(id) ? id : null;
}
function sel(id, label, def, options) { PARAMS[id] = { id, label, def, kind: 'select', options }; }
function tog(id, label, def) { PARAMS[id] = { id, label, def, kind: 'toggle' }; }

for (const o of ['a', 'b']) {
  const O = o.toUpperCase();
  tog(`${o}_on`, `Osc ${O}`, o === 'a' ? 1 : 0);
  knob(`${o}_wt`, 'WT Pos', 0, 0, 1);
  sel(`${o}_warpMode`, 'Warp Mode', 0, o === 'a' ? WARPS_A : WARPS_B);
  knob(`${o}_warp`, 'Warp', 0, 0, 1);
  knob(`${o}_oct`, 'Oct', 0, -4, 4, { step: 1, fmt: sint, bipolar: true, mod: `${o}_pitch` });
  knob(`${o}_semi`, 'Semi', 0, -12, 12, { step: 1, fmt: sint, bipolar: true, mod: `${o}_pitch` });
  knob(`${o}_fine`, 'Fine', 0, -100, 100, { step: 1, fmt: cents, bipolar: true, mod: `${o}_pitch` });
  knob(`${o}_unison`, 'Unison', 1, 1, 16, { step: 1, fmt: int });
  knob(`${o}_detune`, 'Detune', 0.25, 0, 1);
  knob(`${o}_blend`, 'Blend', 0.75, 0, 1);
  knob(`${o}_spread`, 'Width', 0.8, 0, 1);
  knob(`${o}_phase`, 'Phase', 0, 0, 1, { fmt: deg });
  knob(`${o}_rand`, 'Rand', 1, 0, 1);
  knob(`${o}_pan`, 'Pan', 0, -1, 1, { bipolar: true, fmt: pan });
  knob(`${o}_level`, 'Level', 0.75, 0, 1);
  tog(`${o}_filt`, 'Filter', 1);
}

tog('c_on', 'Osc C', 0);
sel('c_mode', 'Mode', 1, OSC_C_MODES);
knob('c_oct', 'Oct', 0, -4, 4, { step: 1, fmt: sint, bipolar: true, mod: 'c_pitch' });
knob('c_semi', 'Semi', 0, -12, 12, { step: 1, fmt: sint, bipolar: true, mod: 'c_pitch' });
knob('c_fine', 'Fine', 0, -100, 100, { step: 1, fmt: cents, bipolar: true, mod: 'c_pitch' });
knob('c_pos', 'Position', 0, 0, 1);
knob('c_scan', 'Scan', 0, -1, 1, { bipolar: true, fmt: (v) => `${(v * 0.5).toFixed(2)}/s` });
knob('c_root', 'Root', 48, 24, 96, { step: 1, fmt: (v) => NOTE(v) });
tog('c_loop', 'Loop', 1);
knob('c_gsize', 'Grain', 0.12, 0.005, 1, { fmt: secs, curve: expCurveF(0.005, 1) });
knob('c_gdens', 'Density', 20, 0.5, 200, { fmt: (v) => `${v.toFixed(1)}/s`, curve: expCurveF(0.5, 200) });
knob('c_gspray', 'Spray', 0.2, 0, 1);
knob('c_gpitch', 'Pitch Rnd', 0, 0, 1, { fmt: (v) => `±${(v * 12).toFixed(1)} st` });
knob('c_pan', 'Pan', 0, -1, 1, { bipolar: true, fmt: pan });
knob('c_level', 'Level', 0.7, 0, 1);
tog('c_filt', 'Filter', 1);

tog('sub_on', 'Sub', 0);
sel('sub_shape', 'Shape', 0, SUB_SHAPES);
knob('sub_oct', 'Oct', -1, -4, 0, { step: 1, fmt: sint });
knob('sub_level', 'Level', 0.6, 0, 1);
knob('sub_pan', 'Pan', 0, -1, 1, { bipolar: true, fmt: pan });
tog('sub_filt', 'Filter', 1);

tog('n_on', 'Noise', 0);
sel('n_type', 'Type', 0, NOISE_TYPES);
knob('n_level', 'Level', 0.3, 0, 1);
knob('n_pan', 'Pan', 0, -1, 1, { bipolar: true, fmt: pan });
tog('n_filt', 'Filter', 1);

for (const f of ['f', 'f2']) {
  tog(`${f}_on`, f === 'f' ? 'Filter 1' : 'Filter 2', f === 'f' ? 1 : 0);
  sel(`${f}_type`, 'Type', f === 'f' ? 1 : 2, FILTER_TYPES);
  knob(`${f}_cut`, 'Cutoff', f === 'f' ? 1 : 0.1, 0, 1, { fmt: cutoff });
  knob(`${f}_res`, 'Res', 0.1, 0, 1);
  knob(`${f}_drive`, 'Drive', 0, 0, 1);
  knob(`${f}_key`, 'Key', 0, 0, 1);
  knob(`${f}_mix`, 'Mix', 1, 0, 1);
}
sel('f_route', 'Routing', 0, FILTER_ROUTES);

for (let e = 1; e <= 3; e++) {
  const p = `e${e}_`;
  knob(p + 'a', 'Attack', 0.002, 0, 10, { fmt: secs, curve: powCurve(10, 3) });
  knob(p + 'h', 'Hold', 0, 0, 5, { fmt: secs, curve: powCurve(5, 3) });
  knob(p + 'd', 'Decay', e === 1 ? 1 : 0.5, 0, 10, { fmt: secs, curve: powCurve(10, 3) });
  knob(p + 's', 'Sustain', e === 1 ? 1 : 0, 0, 1);
  knob(p + 'r', 'Release', e === 1 ? 0.15 : 0.3, 0, 10, { fmt: secs, curve: powCurve(10, 3) });
  knob(p + 'ac', 'A Curve', 0, -1, 1, { bipolar: true, fmt: curveFmt });
  knob(p + 'dc', 'D Curve', 0.6, -1, 1, { bipolar: true, fmt: curveFmt });
  knob(p + 'rc', 'R Curve', 0.6, -1, 1, { bipolar: true, fmt: curveFmt });
}

for (let l = 1; l <= 4; l++) {
  const p = `l${l}_`;
  sel(p + 'shape', 'Shape', 0, LFO_SHAPES);
  sel(p + 'mode', 'Mode', 0, LFO_MODES);
  tog(p + 'sync', 'BPM', 0);
  sel(p + 'div', 'Div', 5, LFO_DIVS);
  knob(p + 'rate', 'Rate', 1, 0.02, 40, { fmt: hz, curve: expCurve(0.02, 40) });
  knob(p + 'delay', 'Delay', 0, 0, 4, { fmt: secs, curve: powCurve(4, 2) });
  knob(p + 'rise', 'Rise', 0, 0, 4, { fmt: secs, curve: powCurve(4, 2) });
  knob(p + 'phase', 'Phase', 0, 0, 1, { fmt: deg });
}

knob('v_poly', 'Voices', 8, 1, 16, { step: 1, fmt: (v) => (v <= 1 ? 'Mono' : int(v)) });
tog('v_legato', 'Legato', 0);
knob('v_glide', 'Glide', 0, 0, 2, { fmt: secs, curve: powCurve(2, 2.5) });
knob('v_bend', 'Bend', 2, 0, 24, { step: 1, fmt: (v) => `±${Math.round(v)} st` });
knob('v_velamp', 'Vel→Amp', 0.8, 0, 1);
knob('g_bpm', 'BPM', 120, 40, 240, { step: 1, fmt: int });
knob('master', 'Master', 0.75, 0, 1);
for (let m = 1; m <= 4; m++) knob(`m${m}`, `Macro ${m}`, 0, 0, 1);
sel('g_quality', 'Quality', 0, QUALITY);
sel('g_engine', 'Engine', 1, ['JavaScript', 'WebAssembly']);
tog('g_mpe', 'MPE', 0);
knob('g_mpebend', 'MPE Bend', 48, 1, 96, { step: 1, fmt: (v) => `±${Math.round(v)} st` });

sel('arp_mode', 'Mode', 0, ARP_MODES);
sel('arp_pattern', 'Pattern', 0, ARP_PATTERNS);
sel('arp_rate', 'Rate', 4, ARP_DIVS);
knob('arp_oct', 'Octaves', 1, 1, 4, { step: 1, fmt: int });
knob('arp_gate', 'Gate', 0.5, 0.02, 1);
knob('arp_swing', 'Swing', 0, 0, 0.75);
tog('arp_latch', 'Latch', 0);
knob('seq_steps', 'Steps', 16, 1, 32, { step: 1, fmt: int });

// FX
tog('dist_on', 'Distortion', 0);
sel('dist_mode', 'Mode', 0, DIST_MODES);
knob('dist_drive', 'Drive', 0.3, 0, 1);
knob('dist_tone', 'Tone', 1, 0, 1);
knob('dist_mix', 'Mix', 1, 0, 1);

tog('cho_on', 'Chorus', 0);
knob('cho_rate', 'Rate', 0.6, 0.05, 8, { fmt: hz, curve: expCurve(0.05, 8) });
knob('cho_depth', 'Depth', 0.5, 0, 1);
knob('cho_delay', 'Delay', 0.3, 0, 1);
knob('cho_fb', 'Feedback', 0.2, 0, 1);
knob('cho_mix', 'Mix', 0.5, 0, 1);

tog('pha_on', 'Phaser', 0);
knob('pha_rate', 'Rate', 0.3, 0.02, 8, { fmt: hz, curve: expCurve(0.02, 8) });
knob('pha_freq', 'Freq', 0.4, 0, 1);
knob('pha_depth', 'Depth', 0.6, 0, 1);
knob('pha_fb', 'Feedback', 0.4, 0, 1);
knob('pha_mix', 'Mix', 0.5, 0, 1);

tog('dly_on', 'Delay', 0);
knob('dly_time', 'Time', 0.35, 0.01, 2, { fmt: secs, curve: powCurve(2, 2, 0.01) });
tog('dly_sync', 'Sync', 1);
sel('dly_div', 'Div', 4, DELAY_DIVS);
knob('dly_fb', 'Feedback', 0.4, 0, 1);
knob('dly_tone', 'Tone', 0.6, 0, 1);
tog('dly_ping', 'Ping-Pong', 1);
knob('dly_mix', 'Mix', 0.25, 0, 1);

tog('rev_on', 'Reverb', 0);
knob('rev_size', 'Size', 0.5, 0, 1);
knob('rev_pre', 'Pre-Dly', 0.1, 0, 1, { fmt: (v) => `${Math.round(v * 250)} ms` });
knob('rev_damp', 'Damp', 0.6, 0, 1);
knob('rev_mix', 'Mix', 0.25, 0, 1);

tog('eq_on', 'EQ', 0);
knob('eq_lf', 'Low F', 120, 30, 600, { fmt: hz, curve: expCurve(30, 600) });
knob('eq_lg', 'Low G', 0, -18, 18, { fmt: db, bipolar: true });
knob('eq_mf', 'Mid F', 1000, 200, 8000, { fmt: hz, curve: expCurve(200, 8000) });
knob('eq_mg', 'Mid G', 0, -18, 18, { fmt: db, bipolar: true });
knob('eq_mq', 'Mid Q', 1, 0.2, 8, { fmt: (v) => v.toFixed(2), curve: expCurve(0.2, 8) });
knob('eq_hf', 'High F', 6000, 1500, 18000, { fmt: hz, curve: expCurve(1500, 18000) });
knob('eq_hg', 'High G', 0, -18, 18, { fmt: db, bipolar: true });

tog('cmp_on', 'Compressor', 0);
knob('cmp_thr', 'Thresh', -18, -60, 0, { fmt: db });
knob('cmp_ratio', 'Ratio', 4, 1, 20, { fmt: (v) => `${v.toFixed(1)}:1`, curve: expCurve(1, 20) });
knob('cmp_att', 'Attack', 0.005, 0.001, 0.2, { fmt: secs, curve: expCurve(0.001, 0.2) });
knob('cmp_rel', 'Release', 0.15, 0.02, 1, { fmt: secs, curve: expCurve(0.02, 1) });
knob('cmp_gain', 'Makeup', 0, 0, 24, { fmt: db });

tog('flt_on', 'Filter FX', 0);
sel('flt_type', 'Type', 0, FLTFX_TYPES);
knob('flt_cut', 'Cutoff', 0.7, 0, 1, { fmt: cutoff });
knob('flt_res', 'Res', 0.2, 0, 1);
knob('flt_mix', 'Mix', 1, 0, 1);

tog('dim_on', 'Dimension', 0);
knob('dim_size', 'Size', 0.5, 0, 1);
knob('dim_width', 'Width', 0.8, 0, 1);
knob('dim_mix', 'Mix', 0.5, 0, 1);

tog('mb_on', 'Multiband', 0);
knob('mb_low', 'Low X', 200, 60, 800, { fmt: hz, curve: expCurve(60, 800) });
knob('mb_high', 'High X', 3000, 1000, 10000, { fmt: hz, curve: expCurve(1000, 10000) });
knob('mb_amt', 'Amount', 0.5, 0, 1);
knob('mb_lg', 'Low', 0, -12, 12, { fmt: db, bipolar: true });
knob('mb_mg', 'Mid', 0, -12, 12, { fmt: db, bipolar: true });
knob('mb_hg', 'High', 0, -12, 12, { fmt: db, bipolar: true });
knob('mb_mix', 'Mix', 1, 0, 1);

export function defaults() {
  const o = {};
  for (const k in PARAMS) o[k] = PARAMS[k].def;
  return o;
}

export const isFx = (id) => /^(dist|cho|pha|dly|rev|eq|cmp|flt|dim|mb)_/.test(id) || id === 'g_bpm';

export function toNorm(def, v) {
  if (def.curve) return Math.max(0, Math.min(1, def.curve.toN(v)));
  return (v - def.min) / (def.max - def.min);
}
export function fromNorm(def, n) {
  n = Math.max(0, Math.min(1, n));
  let v = def.curve ? def.curve.fromN(n) : def.min + n * (def.max - def.min);
  if (def.step) v = Math.round(v / def.step) * def.step;
  return v;
}

// Human-readable section names, for undo labels and screen readers ("Osc A Detune").
const SECTION = {
  a: 'Osc A', b: 'Osc B', c: 'Osc C', sub: 'Sub', n: 'Noise', f: 'Filter 1', f2: 'Filter 2',
  e1: 'Env 1', e2: 'Env 2', e3: 'Env 3', l1: 'LFO 1', l2: 'LFO 2', l3: 'LFO 3', l4: 'LFO 4',
  v: 'Voice', g: 'Global', arp: 'Arp', seq: 'Sequencer', dist: 'Distortion', cho: 'Chorus',
  pha: 'Phaser', dly: 'Delay', rev: 'Reverb', eq: 'EQ', cmp: 'Compressor', flt: 'Filter FX',
  dim: 'Dimension', mb: 'Multiband',
};
export function paramLabel(id) {
  const def = PARAMS[id];
  if (!def) return id;
  const sec = SECTION[id.split('_')[0]];
  if (!sec || id === 'master' || /^m\d$/.test(id)) return def.label;
  if (id.endsWith('_on')) return `${def.label} on/off`;
  return `${sec} ${def.label}`;
}
