// Factory presets (partial overrides on top of defaults). First tag = category.
const seqPattern = (spec) => {
  // spec: array of [stepIndex, offsets[], vel]
  const steps = Array.from({ length: 32 }, () => ({ notes: [], vel: 0.8 }));
  for (const [i, notes, vel] of spec) steps[i] = { notes, vel: vel ?? 0.85 };
  return steps;
};

export const FACTORY = [
  { name: 'Init', tags: ['Keys'], tables: { a: 'Basic Shapes', b: 'Basic Shapes' }, params: { a_wt: 0.5 }, matrix: [] },

  // ---------------- Leads ----------------
  {
    name: 'Supersaw Lead', tags: ['Lead'],
    tables: { a: 'Basic Shapes', b: 'Saw Stack' },
    params: {
      a_wt: 0.5, a_unison: 7, a_detune: 0.3, a_blend: 0.8, b_on: 1, b_unison: 5, b_detune: 0.22, b_oct: 1, b_level: 0.45,
      f_type: 1, f_cut: 0.82, f_res: 0.15, e1_a: 0.005, e1_d: 0.6, e1_s: 0.85, e1_r: 0.35,
      v_poly: 8, v_glide: 0.04, cho_on: 1, cho_mix: 0.35, dly_on: 1, dly_div: 4, dly_mix: 0.2, rev_on: 1, rev_mix: 0.2,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.18 }, { src: 'macro1', dst: 'a_detune', amt: 0.5 }],
  },
  {
    name: 'Sync Screamer', tags: ['Lead', 'Mono'],
    tables: { a: 'Hard Sync', b: 'Basic Shapes' },
    params: {
      a_unison: 3, a_detune: 0.1, b_on: 1, b_wt: 0.5, b_oct: -1, b_level: 0.4, v_poly: 1, v_legato: 1, v_glide: 0.07,
      f_type: 6, f_cut: 0.75, f_res: 0.35, f_drive: 0.3, e2_a: 0.01, e2_d: 0.9, e2_s: 0.2,
      dist_on: 1, dist_drive: 0.25, dist_mix: 0.6, dly_on: 1, dly_div: 7, dly_mix: 0.22, rev_on: 1, rev_mix: 0.18,
    },
    matrix: [{ src: 'env2', dst: 'a_wt', amt: 0.8 }, { src: 'modwheel', dst: 'a_wt', amt: 0.4 }, { src: 'pressure', dst: 'f_cut', amt: 0.25 }],
  },
  {
    name: 'FM Bell Lead', tags: ['Lead', 'Keys'],
    tables: { a: 'FM Sweep', b: 'FM Metal' },
    params: {
      a_wt: 0.2, b_on: 1, b_level: 0.35, b_oct: 1, f_type: 0, f_cut: 0.9, e1_a: 0.002, e1_d: 1.4, e1_s: 0.3, e1_r: 0.9,
      e2_a: 0.001, e2_d: 0.5, e2_s: 0.0, rev_on: 1, rev_mix: 0.3, dly_on: 1, dly_mix: 0.18,
    },
    matrix: [{ src: 'env2', dst: 'a_wt', amt: 0.6 }, { src: 'vel', dst: 'b_wt', amt: 0.5 }],
  },

  // ---------------- Bass ----------------
  {
    name: 'Wobble Bass', tags: ['Bass', 'Mono'],
    tables: { a: 'Basic Shapes', b: 'Growl' },
    params: {
      a_wt: 0.55, a_oct: -1, b_on: 1, b_oct: -1, b_wt: 0.3, b_level: 0.6, sub_on: 1, sub_oct: -1, sub_level: 0.6, sub_filt: 0,
      f_type: 1, f_cut: 0.25, f_res: 0.45, f_drive: 0.4, v_poly: 1, v_glide: 0.05, v_legato: 1,
      l1_sync: 1, l1_div: 6, l1_mode: 1, l1_shape: 0, dist_on: 1, dist_drive: 0.35, cmp_on: 1, cmp_gain: 4,
    },
    matrix: [{ src: 'lfo1', dst: 'f_cut', amt: 0.5 }, { src: 'lfo1', dst: 'b_wt', amt: 0.5 }, { src: 'macro1', dst: 'l1_rate', amt: 0.5 }],
  },
  {
    name: 'Vowel Growl', tags: ['Bass', 'Mono'],
    tables: { a: 'Vowel', b: 'Wavefold' },
    params: {
      a_oct: -1, a_unison: 3, a_detune: 0.1, b_on: 1, b_oct: -1, b_level: 0.5, sub_on: 1, sub_oct: -1, sub_filt: 0,
      f_type: 0, f_cut: 0.7, f_res: 0.2, f_drive: 0.5, v_poly: 1, v_glide: 0.06, v_legato: 1,
      l1_sync: 1, l1_div: 7, l1_shape: 7, l1_mode: 1, dist_on: 1, dist_mode: 3, dist_drive: 0.25, dist_mix: 0.5, cmp_on: 1, cmp_gain: 6,
    },
    matrix: [{ src: 'lfo1', dst: 'a_wt', amt: 1 }, { src: 'lfo1', dst: 'b_wt', amt: 0.6 }, { src: 'lfo1', dst: 'f_cut', amt: 0.2 }],
    lfoPoints: [[[0, 0], [0.25, 1], [0.5, 0.2], [0.75, 0.8], [1, 0]], null, null, null],
  },
  {
    name: 'Formant Talker', tags: ['Bass', 'Mono'],
    tables: { a: 'Basic Shapes', b: 'Saw Stack' },
    params: {
      a_wt: 0.5, a_oct: -1, a_unison: 2, a_detune: 0.06, b_on: 1, b_oct: -1, b_level: 0.4, sub_on: 1, sub_oct: -2, sub_filt: 0,
      f_type: 9, f_cut: 0.2, f_res: 0.6, f_drive: 0.3, f2_on: 1, f2_type: 1, f2_cut: 0.8, f2_res: 0.1,
      v_poly: 1, v_legato: 1, v_glide: 0.05, l1_sync: 1, l1_div: 6, l1_mode: 1, l1_shape: 1,
      dist_on: 1, dist_drive: 0.2, cmp_on: 1, cmp_gain: 5,
    },
    matrix: [{ src: 'lfo1', dst: 'f_cut', amt: 0.75 }, { src: 'macro1', dst: 'l1_rate', amt: 0.6 }],
  },
  {
    name: 'Reese', tags: ['Bass'],
    tables: { a: 'Basic Shapes', b: 'Basic Shapes' },
    params: {
      a_wt: 0.5, a_oct: -1, a_unison: 4, a_detune: 0.18, a_spread: 0.4, b_on: 1, b_wt: 0.5, b_oct: -1, b_fine: 14, b_unison: 2, b_detune: 0.1,
      f_type: 6, f_cut: 0.42, f_res: 0.25, f_drive: 0.35, v_poly: 2, e1_r: 0.25, l2_rate: 0.15,
      pha_on: 1, pha_mix: 0.3, dist_on: 1, dist_drive: 0.2, dist_mix: 0.5, cmp_on: 1, cmp_gain: 4,
    },
    matrix: [{ src: 'lfo2', dst: 'f_cut', amt: 0.12 }, { src: 'macro1', dst: 'f_cut', amt: 0.4 }],
  },
  {
    name: 'Deep Sub', tags: ['Bass', 'Mono'],
    tables: { a: 'Basic Shapes', b: 'Basic Shapes' },
    params: {
      a_wt: 0, a_oct: -2, a_level: 0.9, sub_on: 1, sub_oct: -2, sub_shape: 1, sub_level: 0.4,
      f_type: 1, f_cut: 0.35, e1_a: 0.003, e1_r: 0.12, v_poly: 1, v_glide: 0.08, dist_on: 1, dist_drive: 0.15, dist_mix: 0.4,
    },
    matrix: [],
  },
  {
    name: 'Comb Metal Bass', tags: ['Bass', 'FX'],
    tables: { a: 'Bitcrush', b: 'FM Metal' },
    params: {
      a_oct: -1, a_wt: 0.3, b_on: 1, b_oct: -1, b_level: 0.4, f_type: 7, f_cut: 0.38, f_res: 0.8, f_key: 1,
      f2_on: 1, f2_type: 1, f2_cut: 0.6, v_poly: 1, e2_a: 0.001, e2_d: 0.4, e2_s: 0.1, mb_on: 1, mb_amt: 0.5,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.3 }, { src: 'env2', dst: 'f2_cut', amt: 0.3 }],
  },

  // ---------------- Pads & textures ----------------
  {
    name: 'Glass Pad', tags: ['Pad'],
    tables: { a: 'Glass', b: 'Harmonic Sweep' },
    params: {
      a_unison: 4, a_detune: 0.15, a_wt: 0.2, b_on: 1, b_wt: 0.15, b_oct: 1, b_level: 0.35, b_unison: 3,
      f_type: 0, f_cut: 0.72, f_res: 0.1, e1_a: 1.4, e1_d: 2, e1_s: 0.8, e1_r: 2.5,
      l1_rate: 0.08, l2_rate: 0.13, cho_on: 1, cho_mix: 0.5, rev_on: 1, rev_size: 0.85, rev_mix: 0.45, dly_on: 1, dly_mix: 0.18,
    },
    matrix: [{ src: 'lfo1', dst: 'a_wt', amt: 0.6 }, { src: 'lfo2', dst: 'b_wt', amt: 0.5 }, { src: 'lfo2', dst: 'f_cut', amt: 0.08 }],
  },
  {
    name: 'Granular Choir', tags: ['Pad', 'Granular', 'Texture'],
    tables: { a: 'Basic Shapes', b: 'Basic Shapes' },
    params: {
      a_on: 0, c_on: 1, c_mode: 2, c_pos: 0.25, c_scan: 0.08, c_gsize: 0.18, c_gdens: 30, c_gspray: 0.35, c_gpitch: 0.02, c_level: 0.9,
      f_type: 0, f_cut: 0.78, e1_a: 1.2, e1_d: 1, e1_s: 0.9, e1_r: 2.4, l1_rate: 0.1,
      dim_on: 1, dim_mix: 0.5, rev_on: 1, rev_size: 0.9, rev_mix: 0.45,
    },
    matrix: [{ src: 'lfo1', dst: 'c_pos', amt: 0.25 }, { src: 'modwheel', dst: 'c_gspray', amt: 0 }, { src: 'macro1', dst: 'c_gsize', amt: -0.6 }],
  },
  {
    name: 'Spectral Drift', tags: ['Pad', 'Texture'],
    tables: { a: 'Basic Shapes', b: 'Glass' },
    params: {
      a_on: 0, c_on: 1, c_mode: 3, c_pos: 0, c_scan: 0.12, c_loop: 1, c_level: 0.8, b_on: 1, b_level: 0.2, b_oct: 1, b_unison: 4, b_detune: 0.2,
      f_type: 0, f_cut: 0.8, e1_a: 0.9, e1_s: 0.9, e1_r: 2, cho_on: 1, cho_mix: 0.4, rev_on: 1, rev_size: 0.8, rev_mix: 0.4,
    },
    matrix: [{ src: 'lfo2', dst: 'b_wt', amt: 0.6 }],
  },
  {
    name: 'Phaser Strings', tags: ['Pad'],
    tables: { a: 'Saw Stack', b: 'PWM' },
    params: {
      a_unison: 6, a_detune: 0.2, a_wt: 0.1, b_on: 1, b_level: 0.4, b_unison: 3, b_detune: 0.15, l2_rate: 0.3,
      f_type: 10, f_cut: 0.5, f_res: 0.5, f2_on: 1, f2_type: 1, f2_cut: 0.7,
      e1_a: 0.6, e1_s: 0.85, e1_r: 1.6, rev_on: 1, rev_mix: 0.35, cho_on: 1, cho_mix: 0.3,
    },
    matrix: [{ src: 'lfo1', dst: 'f_cut', amt: 0.35 }, { src: 'lfo2', dst: 'b_wt', amt: 0.6 }],
  },
  {
    name: 'Dark Swell', tags: ['Pad', 'FX'],
    tables: { a: 'Formant', b: 'Wavefold' },
    params: {
      a_unison: 5, a_detune: 0.22, b_on: 1, b_level: 0.4, b_oct: -1, n_on: 1, n_type: 1, n_level: 0.12,
      f_type: 1, f_cut: 0.3, f_res: 0.3, e1_a: 2.5, e1_s: 1, e1_r: 3, e2_a: 4, e2_ac: 0.6, e2_s: 1,
      rev_on: 1, rev_size: 1, rev_mix: 0.55, dly_on: 1, dly_mix: 0.25,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.5 }, { src: 'env2', dst: 'a_wt', amt: 0.8 }, { src: 'env2', dst: 'rev_mix', amt: 0.3 }],
  },

  // ---------------- Plucks & keys ----------------
  {
    name: 'Pluck', tags: ['Pluck'],
    tables: { a: 'Basic Shapes', b: 'Hard Sync' },
    params: {
      a_wt: 0.45, a_unison: 3, a_detune: 0.12, b_on: 1, b_level: 0.4, b_wt: 0.4,
      f_type: 1, f_cut: 0.3, f_res: 0.3, e1_a: 0.001, e1_d: 0.5, e1_s: 0, e1_r: 0.4,
      e2_a: 0.001, e2_d: 0.25, e2_s: 0, e2_r: 0.2, dly_on: 1, dly_div: 7, dly_mix: 0.3, rev_on: 1, rev_mix: 0.25,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.55 }, { src: 'env2', dst: 'b_wt', amt: 0.4 }, { src: 'vel', dst: 'f_cut', amt: 0.15 }],
  },
  {
    name: 'Kalimba Comb', tags: ['Pluck', 'Keys'],
    tables: { a: 'Basic Shapes', b: 'Basic Shapes' },
    params: {
      a_wt: 0, n_on: 1, n_level: 0.5, f_type: 7, f_cut: 0.5, f_res: 0.9, f_key: 1, e1_a: 0.001, e1_d: 0.9, e1_s: 0, e1_r: 0.8, e1_dc: 0.9,
      e2_a: 0.001, e2_d: 0.03, e2_s: 0, rev_on: 1, rev_mix: 0.3, dly_on: 1, dly_div: 10, dly_mix: 0.15,
    },
    matrix: [{ src: 'env2', dst: 'n_level', amt: 0.5 }],
  },
  {
    name: 'FM Keys', tags: ['Keys'],
    tables: { a: 'Basic Shapes', b: 'FM Metal' },
    params: {
      a_wt: 0, a_warpMode: 7, a_warp: 0.35, b_on: 1, b_level: 0.15, b_oct: 1, b_wt: 0.2,
      f_type: 0, f_cut: 0.85, e1_a: 0.002, e1_d: 1.8, e1_s: 0.2, e1_r: 0.6,
      e2_a: 0.001, e2_d: 0.6, e2_s: 0.1, cho_on: 1, cho_mix: 0.3, rev_on: 1, rev_mix: 0.3,
    },
    matrix: [{ src: 'env2', dst: 'a_warp', amt: 0.4 }, { src: 'vel', dst: 'a_warp', amt: 0.25 }],
  },
  {
    name: 'Ladder Organ', tags: ['Keys'],
    tables: { a: 'Harmonic Sweep', b: 'Basic Shapes' },
    params: {
      a_wt: 0.25, b_on: 1, b_wt: 0.25, b_oct: 1, b_level: 0.3, sub_on: 1, sub_level: 0.3, f_type: 6, f_cut: 0.68, f_res: 0.15,
      e1_a: 0.005, e1_s: 1, e1_r: 0.1, l1_rate: 6, pha_on: 1, pha_rate: 0.8, pha_mix: 0.4, rev_on: 1, rev_mix: 0.2,
    },
    matrix: [{ src: 'lfo1', dst: 'a_pitch', amt: 0.004 }, { src: 'modwheel', dst: 'pha_mix', amt: 0.5 }],
  },

  // ---------------- Arps & sequences ----------------
  {
    name: 'Trance Gate Arp', tags: ['Arp', 'Lead'],
    tables: { a: 'Basic Shapes', b: 'Saw Stack' },
    params: {
      a_wt: 0.5, a_unison: 5, a_detune: 0.25, b_on: 1, b_level: 0.35, f_type: 1, f_cut: 0.45, f_res: 0.3,
      e1_a: 0.001, e1_d: 0.2, e1_s: 0.4, e1_r: 0.15, e2_a: 0.001, e2_d: 0.18, e2_s: 0,
      arp_mode: 1, arp_pattern: 2, arp_rate: 4, arp_oct: 2, arp_gate: 0.6, dly_on: 1, dly_div: 4, dly_mix: 0.28, rev_on: 1, rev_mix: 0.25,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.35 }, { src: 'macro1', dst: 'f_cut', amt: 0.4 }],
  },
  {
    name: 'Bubble Arp', tags: ['Arp', 'Pluck'],
    tables: { a: 'Formant', b: 'Basic Shapes' },
    params: {
      a_wt: 0.3, f_type: 4, f_cut: 0.55, f_res: 0.55, e1_a: 0.001, e1_d: 0.25, e1_s: 0, e1_r: 0.2,
      arp_mode: 1, arp_pattern: 4, arp_rate: 4, arp_oct: 3, arp_gate: 0.4, arp_swing: 0.18, dly_on: 1, dly_div: 8, dly_mix: 0.3, rev_on: 1, rev_mix: 0.3,
    },
    matrix: [{ src: 'random', dst: 'f_cut', amt: 0.35 }, { src: 'random', dst: 'a_wt', amt: 0.6 }],
  },
  {
    name: 'Acid Line', tags: ['Seq', 'Bass', 'Mono'],
    tables: { a: 'Basic Shapes', b: 'Basic Shapes' },
    params: {
      a_wt: 0.5, a_oct: -1, f_type: 6, f_cut: 0.25, f_res: 0.75, f_drive: 0.4, v_poly: 1, v_glide: 0.05, v_legato: 1,
      e1_a: 0.002, e1_d: 0.3, e1_s: 0.6, e1_r: 0.08, e2_a: 0.001, e2_d: 0.22, e2_s: 0,
      arp_mode: 2, arp_rate: 4, arp_gate: 0.7, arp_swing: 0.1, seq_steps: 16, dist_on: 1, dist_drive: 0.3, dly_on: 1, dly_div: 8, dly_mix: 0.15,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.4 }, { src: 'vel', dst: 'f_cut', amt: 0.2 }, { src: 'macro1', dst: 'f_res', amt: 0.2 }],
    seq: seqPattern([[0, [0], 1], [2, [0], 0.6], [3, [12], 0.9], [5, [0], 0.6], [6, [3], 0.8], [8, [0], 1], [10, [10], 0.7], [11, [12], 0.9], [13, [7], 0.6], [14, [3], 0.8]]),
  },
  {
    name: 'Chord Stabs Seq', tags: ['Seq', 'Keys'],
    tables: { a: 'Saw Stack', b: 'Basic Shapes' },
    params: {
      a_unison: 4, a_detune: 0.18, b_on: 1, b_level: 0.3, f_type: 1, f_cut: 0.5, f_res: 0.2, e1_a: 0.002, e1_d: 0.3, e1_s: 0.2, e1_r: 0.2,
      e2_a: 0.001, e2_d: 0.2, e2_s: 0, arp_mode: 2, arp_rate: 3, arp_gate: 0.5, seq_steps: 8,
      dly_on: 1, dly_div: 4, dly_mix: 0.3, rev_on: 1, rev_mix: 0.3,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.3 }],
    seq: seqPattern([[0, [0, 3, 7], 1], [3, [0, 3, 7], 0.7], [4, [-2, 2, 5], 0.9], [6, [-4, 0, 3], 0.8]]),
  },

  // ---------------- FX ----------------
  {
    name: 'Riser Noise', tags: ['FX'],
    tables: { a: 'Basic Shapes', b: 'Basic Shapes' },
    params: {
      a_on: 0, n_on: 1, n_level: 0.8, f_type: 4, f_cut: 0.2, f_res: 0.6, e1_a: 0.01, e1_s: 1, e1_r: 1.5,
      e2_a: 6, e2_ac: -0.5, e2_s: 1, flt_on: 1, flt_type: 1, flt_cut: 0.1, rev_on: 1, rev_size: 0.9, rev_mix: 0.5, dly_on: 1, dly_mix: 0.3,
    },
    matrix: [{ src: 'env2', dst: 'f_cut', amt: 0.75 }, { src: 'env2', dst: 'flt_cut', amt: 0.6 }, { src: 'env2', dst: 'n_level', amt: 0.2 }],
  },
  {
    name: 'Sync Sweep', tags: ['FX', 'Lead'],
    tables: { a: 'Hard Sync', b: 'PWM' },
    params: {
      a_unison: 2, a_detune: 0.08, b_on: 1, b_level: 0.4, b_oct: -1, f_type: 0, f_cut: 0.8, f_res: 0.25,
      e2_a: 0.6, e2_d: 1.5, e2_s: 0.3, pha_on: 1, pha_mix: 0.4, dly_on: 1, dly_mix: 0.2,
    },
    matrix: [{ src: 'env2', dst: 'a_wt', amt: 0.9 }, { src: 'lfo1', dst: 'b_wt', amt: 0.7 }, { src: 'modwheel', dst: 'f_cut', amt: -0.4 }],
  },
  {
    name: 'Tape Wobble Keys', tags: ['Keys', 'Texture'],
    tables: { a: 'Basic Shapes', b: 'Glass' },
    params: {
      a_wt: 0.1, b_on: 1, b_level: 0.3, f_type: 0, f_cut: 0.62, e1_a: 0.004, e1_d: 1.2, e1_s: 0.5, e1_r: 0.8,
      l1_rate: 0.6, l1_shape: 6, dist_on: 1, dist_mode: 1, dist_drive: 0.2, dist_mix: 0.4, cho_on: 1, cho_mix: 0.4,
      flt_on: 1, flt_type: 0, flt_cut: 0.75, rev_on: 1, rev_mix: 0.3,
    },
    matrix: [{ src: 'lfo1', dst: 'a_pitch', amt: 0.006 }, { src: 'lfo1', dst: 'b_pitch', amt: 0.006 }, { src: 'lfo1', dst: 'flt_cut', amt: 0.06 }],
  },
];
