// Global effects rack built from Web Audio nodes.
// Modules can be reordered; FX parameters can be modulated from the mod matrix through
// a multichannel control signal coming out of the synth worklet (one channel per destination).

const DIVS_BEATS = [4, 2, 1.5, 1, 0.75, 2 / 3, 0.5, 0.375, 1 / 3, 0.25, 0.1875, 1 / 6, 0.125];
export const DELAY_DIVS = ['1 bar', '1/2', '1/4.', '1/4', '1/8.', '1/4T', '1/8', '1/16.', '1/8T', '1/16', '1/32.', '1/16T', '1/32'];
export const FX_IDS = ['dist', 'flt', 'cho', 'pha', 'dim', 'dly', 'rev', 'eq', 'mb', 'cmp'];
export const FX_NAMES = {
  dist: 'DISTORTION', flt: 'FILTER', cho: 'CHORUS', pha: 'PHASER', dim: 'DIMENSION',
  dly: 'DELAY', rev: 'REVERB', eq: 'EQ', mb: 'MULTIBAND', cmp: 'COMPRESSOR',
};

class Slot {
  constructor(ctx, id) {
    this.ctx = ctx;
    this.id = id;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.input.connect(this.dry).connect(this.output);
    this.wet.connect(this.output);
    this.on = false;
    this.mix = 1;
    this.modGates = [];
    this.apply();
  }
  apply() {
    const t = this.ctx.currentTime;
    const mix = this.on ? this.mix : 0;
    this.dry.gain.setTargetAtTime(Math.cos(mix * Math.PI / 2) ** 0.7, t, 0.01);
    this.wet.gain.setTargetAtTime(this.on ? Math.sin(mix * Math.PI / 2) ** 0.7 : 0, t, 0.01);
    for (const m of this.modGates) m.g.gain.setTargetAtTime(this.on ? m.scale : 0, t, 0.01);
  }
}

function makeCurve(mode, drive) {
  const n = 4096, c = new Float32Array(n);
  const g = 1 + drive * 30;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    let y;
    switch (mode) {
      case 0: y = Math.tanh(x * g) / Math.tanh(g); break;
      case 1: { const v = x * g; y = v / (1 + Math.abs(v)); y *= (1 + g) / g; break; }
      case 2: y = Math.max(-1, Math.min(1, x * g)); break;
      case 3: y = Math.sin(x * g * Math.PI / 2); break;
      case 4: { const st = Math.max(2, Math.round(64 / g)); y = Math.round(Math.tanh(x * 2) * st) / st; break; }
      default: y = x;
    }
    c[i] = Math.max(-1, Math.min(1, y));
  }
  return c;
}

function makeImpulse(ctx, seconds) {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(rate * seconds));
  const buf = ctx.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2) * (i < 64 ? i / 64 : 1);
    }
  }
  return buf;
}

export class FXRack {
  constructor(ctx) {
    this.ctx = ctx;
    this.params = {};
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.slots = {};
    const S = (id) => (this.slots[id] = new Slot(ctx, id));
    const bq = (type, f = 1000, q = 0.707) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };

    // --- Distortion ---
    const dist = this.dist = S('dist');
    dist.pre = ctx.createGain();
    dist.shaper = ctx.createWaveShaper();
    dist.shaper.oversample = '4x';
    dist.tone = bq('lowpass');
    dist.post = ctx.createGain();
    dist.input.connect(dist.pre).connect(dist.shaper).connect(dist.tone).connect(dist.post).connect(dist.wet);

    // --- Filter FX ---
    const flt = this.flt = S('flt');
    flt.f1 = bq('lowpass'); flt.f2 = bq('lowpass');
    flt.input.connect(flt.f1).connect(flt.f2).connect(flt.wet);

    // --- Chorus ---
    const cho = this.cho = S('cho');
    cho.split = ctx.createChannelSplitter(2);
    cho.merge = ctx.createChannelMerger(2);
    cho.dl = ctx.createDelay(0.1); cho.dr = ctx.createDelay(0.1);
    cho.fbl = ctx.createGain(); cho.fbr = ctx.createGain();
    cho.lfo = ctx.createOscillator();
    cho.depthL = ctx.createGain(); cho.depthR = ctx.createGain();
    cho.input.connect(cho.split);
    cho.split.connect(cho.dl, 0); cho.split.connect(cho.dr, 1);
    cho.dl.connect(cho.fbl).connect(cho.dl); cho.dr.connect(cho.fbr).connect(cho.dr);
    cho.dl.connect(cho.merge, 0, 0); cho.dr.connect(cho.merge, 0, 1);
    cho.merge.connect(cho.wet);
    cho.lfo.connect(cho.depthL).connect(cho.dl.delayTime);
    cho.lfo.connect(cho.depthR).connect(cho.dr.delayTime);
    cho.lfo.start();

    // --- Phaser ---
    const pha = this.pha = S('pha');
    pha.stages = [];
    pha.lfo = ctx.createOscillator();
    pha.depth = ctx.createGain();
    pha.lfo.connect(pha.depth);
    pha.fb = ctx.createGain();
    pha.sum = ctx.createGain();
    pha.input.connect(pha.sum);
    let prev = pha.sum;
    for (let i = 0; i < 6; i++) {
      const ap = bq('allpass', 1000, 0.6);
      pha.depth.connect(ap.frequency);
      prev.connect(ap);
      prev = ap;
      pha.stages.push(ap);
    }
    prev.connect(pha.wet);
    pha.fbDelay = ctx.createDelay(0.01);
    pha.fbDelay.delayTime.value = 0.0005;
    prev.connect(pha.fbDelay).connect(pha.fb).connect(pha.sum);
    pha.lfo.start();

    // --- Dimension (stereo widener: cross-fed short delays) ---
    const dim = this.dim = S('dim');
    dim.split = ctx.createChannelSplitter(2);
    dim.merge = ctx.createChannelMerger(2);
    dim.dl = ctx.createDelay(0.1); dim.dr = ctx.createDelay(0.1);
    dim.xl = ctx.createGain(); dim.xr = ctx.createGain();
    dim.lp = bq('lowpass', 7000);
    dim.hp = bq('highpass', 180);
    dim.lfo = ctx.createOscillator(); dim.lfo.frequency.value = 0.23;
    dim.lfoG = ctx.createGain(); dim.lfoG.gain.value = 0.0008;
    dim.lfo.connect(dim.lfoG); dim.lfoG.connect(dim.dl.delayTime); dim.lfoG.connect(dim.dr.delayTime);
    dim.lfo.start();
    dim.input.connect(dim.hp).connect(dim.lp).connect(dim.split);
    dim.split.connect(dim.dl, 0); dim.split.connect(dim.dr, 1);
    dim.dl.connect(dim.xl).connect(dim.merge, 0, 1); // L delayed → R
    dim.dr.connect(dim.xr).connect(dim.merge, 0, 0); // R delayed → L
    dim.merge.connect(dim.wet);
    // keep the dry image inside the wet path too, so mix=100% still sounds full
    dim.input.connect(dim.wet);

    // --- Delay (ping-pong) ---
    const dly = this.dly = S('dly');
    dly.merge = ctx.createChannelMerger(2);
    dly.dl = ctx.createDelay(4); dly.dr = ctx.createDelay(4);
    dly.fbl = ctx.createGain(); dly.fbr = ctx.createGain();
    dly.hp = bq('highpass', 120);
    dly.lp = bq('lowpass');
    dly.input.connect(dly.hp).connect(dly.lp);
    dly.lp.connect(dly.dl);
    dly.dl.connect(dly.fbl).connect(dly.dr);
    dly.dr.connect(dly.fbr).connect(dly.dl);
    dly.dl.connect(dly.merge, 0, 0); dly.dr.connect(dly.merge, 0, 1);
    dly.merge.connect(dly.wet);

    // --- Reverb ---
    const rev = this.rev = S('rev');
    rev.pre = ctx.createDelay(0.5);
    rev.conv = ctx.createConvolver();
    rev.damp = bq('lowpass');
    rev.low = bq('highpass', 150);
    rev.input.connect(rev.pre).connect(rev.low).connect(rev.conv).connect(rev.damp).connect(rev.wet);
    rev.size = -1;

    // --- EQ ---
    const eq = this.eq = S('eq');
    eq.ls = bq('lowshelf'); eq.pk = bq('peaking'); eq.hs = bq('highshelf');
    eq.input.connect(eq.ls).connect(eq.pk).connect(eq.hs).connect(eq.wet);

    // --- Multiband compressor (3 bands, LR4-style crossovers) ---
    const mb = this.mb = S('mb');
    mb.bands = [];
    const lp1 = [bq('lowpass'), bq('lowpass')];
    const hp1 = [bq('highpass'), bq('highpass')];
    const lp2 = [bq('lowpass'), bq('lowpass')];
    const hp2 = [bq('highpass'), bq('highpass')];
    mb.x = { lp1, hp1, lp2, hp2 };
    const chain = (src, filters) => { let p = src; for (const f of filters) { p.connect(f); p = f; } return p; };
    const lowOut = chain(mb.input, lp1);
    const restOut = chain(mb.input, hp1);
    const midOut = chain(restOut, lp2);
    const highOut = chain(restOut, hp2);
    for (const outNode of [lowOut, midOut, highOut]) {
      const comp = ctx.createDynamicsCompressor();
      comp.knee.value = 6;
      const g = ctx.createGain();
      outNode.connect(comp).connect(g).connect(mb.wet);
      mb.bands.push({ comp, g });
    }

    // --- Compressor ---
    const cmp = this.cmp = S('cmp');
    cmp.comp = ctx.createDynamicsCompressor();
    cmp.makeup = ctx.createGain();
    cmp.input.connect(cmp.comp).connect(cmp.makeup).connect(cmp.wet);

    this.order = FX_IDS.slice();
    this.setOrder(this.order);
  }

  setOrder(order) {
    const ids = order.filter((id) => this.slots[id]);
    for (const id of FX_IDS) if (!ids.includes(id)) ids.push(id);
    this.order = ids;
    this.input.disconnect();
    for (const id of FX_IDS) this.slots[id].output.disconnect();
    let prev = this.input;
    for (const id of ids) { prev.connect(this.slots[id].input); prev = this.slots[id].output; }
    prev.connect(this.output);
  }

  /** Route the worklet's FX-mod output (one channel per destination) to AudioParams. */
  connectMods(node, outIdx, ids) {
    const ctx = this.ctx;
    const split = ctx.createChannelSplitter(ids.length);
    node.connect(split, outIdx);
    const T = {
      dist_drive: [[this.dist, [this.dist.pre.gain], 3]],
      dist_mix: [[this.dist, [this.dist.wet.gain], 1]],
      cho_rate: [[this.cho, [this.cho.lfo.frequency], 4]],
      cho_mix: [[this.cho, [this.cho.wet.gain], 1]],
      pha_freq: [[this.pha, this.pha.stages.map((s) => s.detune), 3600]],
      pha_mix: [[this.pha, [this.pha.wet.gain], 1]],
      dly_fb: [[this.dly, [this.dly.fbl.gain, this.dly.fbr.gain], 0.5]],
      dly_mix: [[this.dly, [this.dly.wet.gain], 1]],
      rev_mix: [[this.rev, [this.rev.wet.gain], 1]],
      eq_lg: [[this.eq, [this.eq.ls.gain], 18]],
      eq_mg: [[this.eq, [this.eq.pk.gain], 18]],
      eq_hg: [[this.eq, [this.eq.hs.gain], 18]],
      flt_cut: [[this.flt, [this.flt.f1.detune, this.flt.f2.detune], 12000]],
      flt_res: [[this.flt, [this.flt.f1.Q, this.flt.f2.Q], 12]],
      dim_mix: [[this.dim, [this.dim.wet.gain], 1]],
      mb_amt: [[this.mb, this.mb.bands.map((b) => b.comp.threshold), -40]],
    };
    ids.forEach((id, i) => {
      for (const [slot, params, scale] of T[id] || []) {
        const g = ctx.createGain();
        g.gain.value = 0;
        split.connect(g, i);
        for (const p of params) g.connect(p);
        slot.modGates.push({ g, scale });
      }
    });
    for (const id of FX_IDS) this.slots[id].apply();
  }

  set(id, v) {
    this.params[id] = v;
    const p = this.params;
    const t = this.ctx.currentTime;
    const T = (param, val) => param.setTargetAtTime(val, t, 0.02);
    const [mod] = id.split('_');
    switch (mod) {
      case 'dist': {
        const s = this.dist;
        s.on = !!p.dist_on; s.mix = p.dist_mix ?? 1;
        if (id === 'dist_mode' || id === 'dist_drive' || !s.curveSet) {
          s.shaper.curve = makeCurve(p.dist_mode | 0, p.dist_drive ?? 0.3);
          s.curveSet = true;
        }
        T(s.tone.frequency, 200 * Math.pow(100, p.dist_tone ?? 1));
        T(s.post.gain, 1 / (1 + (p.dist_drive ?? 0.3) * 1.2));
        s.apply();
        break;
      }
      case 'flt': {
        const s = this.flt;
        s.on = !!p.flt_on; s.mix = p.flt_mix ?? 1;
        const type = ['lowpass', 'highpass', 'bandpass', 'notch'][p.flt_type | 0];
        s.f1.type = type; s.f2.type = type;
        const f = 20 * Math.pow(2, (p.flt_cut ?? 0.7) * 10);
        T(s.f1.frequency, f); T(s.f2.frequency, f);
        const q = 0.5 + (p.flt_res ?? 0.2) * 9;
        T(s.f1.Q, q); T(s.f2.Q, type === 'lowpass' || type === 'highpass' ? 0.707 : q);
        s.apply();
        break;
      }
      case 'cho': {
        const s = this.cho;
        s.on = !!p.cho_on; s.mix = p.cho_mix ?? 0.5;
        const base = 0.008 + (p.cho_delay ?? 0.3) * 0.02;
        T(s.dl.delayTime, base); T(s.dr.delayTime, base * 1.13);
        const dep = (p.cho_depth ?? 0.5) * 0.006;
        T(s.depthL.gain, dep); T(s.depthR.gain, -dep);
        T(s.lfo.frequency, p.cho_rate ?? 0.6);
        T(s.fbl.gain, (p.cho_fb ?? 0.2) * 0.85); T(s.fbr.gain, (p.cho_fb ?? 0.2) * 0.85);
        s.apply();
        break;
      }
      case 'pha': {
        const s = this.pha;
        s.on = !!p.pha_on; s.mix = p.pha_mix ?? 0.5;
        const f = 200 * Math.pow(30, p.pha_freq ?? 0.4);
        s.stages.forEach((ap) => T(ap.frequency, f));
        T(s.depth.gain, f * 0.9 * (p.pha_depth ?? 0.6));
        T(s.lfo.frequency, p.pha_rate ?? 0.3);
        T(s.fb.gain, (p.pha_fb ?? 0.4) * 0.85);
        s.apply();
        break;
      }
      case 'dim': {
        const s = this.dim;
        s.on = !!p.dim_on; s.mix = p.dim_mix ?? 0.5;
        const size = p.dim_size ?? 0.5;
        T(s.dl.delayTime, 0.006 + size * 0.018); T(s.dr.delayTime, 0.009 + size * 0.022);
        const w = p.dim_width ?? 0.8;
        T(s.xl.gain, w * 0.8); T(s.xr.gain, -w * 0.8);
        s.apply();
        break;
      }
      case 'dly': {
        const s = this.dly;
        s.on = !!p.dly_on; s.mix = p.dly_mix ?? 0.3;
        let time = p.dly_time ?? 0.35;
        if (p.dly_sync ?? 1) time = (60 / (p.g_bpm || 120)) * DIVS_BEATS[p.dly_div ?? 4];
        const ping = p.dly_ping ?? 1;
        T(s.dl.delayTime, Math.min(3.9, time));
        T(s.dr.delayTime, Math.min(3.9, ping ? time : time * 1.02));
        T(s.fbl.gain, (p.dly_fb ?? 0.4) * 0.95); T(s.fbr.gain, (p.dly_fb ?? 0.4) * 0.95);
        T(s.lp.frequency, 500 * Math.pow(36, p.dly_tone ?? 0.6));
        s.apply();
        break;
      }
      case 'rev': {
        const s = this.rev;
        s.on = !!p.rev_on; s.mix = p.rev_mix ?? 0.3;
        const size = Math.round((0.4 + (p.rev_size ?? 0.5) * 7.6) * 10) / 10;
        if (size !== s.size) {
          s.size = size;
          clearTimeout(s.timer);
          s.timer = setTimeout(() => { s.conv.buffer = makeImpulse(this.ctx, size); }, 80);
        }
        T(s.pre.delayTime, (p.rev_pre ?? 0.1) * 0.25);
        T(s.damp.frequency, 1000 * Math.pow(18, p.rev_damp ?? 0.6));
        s.apply();
        break;
      }
      case 'eq': {
        const s = this.eq;
        s.on = !!p.eq_on; s.mix = 1;
        T(s.ls.frequency, p.eq_lf ?? 120); T(s.ls.gain, p.eq_lg ?? 0);
        T(s.pk.frequency, p.eq_mf ?? 1000); T(s.pk.gain, p.eq_mg ?? 0); T(s.pk.Q, p.eq_mq ?? 1);
        T(s.hs.frequency, p.eq_hf ?? 6000); T(s.hs.gain, p.eq_hg ?? 0);
        s.apply();
        break;
      }
      case 'mb': {
        const s = this.mb;
        s.on = !!p.mb_on; s.mix = p.mb_mix ?? 1;
        const lo = p.mb_low ?? 200, hi = Math.max(lo * 1.5, p.mb_high ?? 3000);
        s.x.lp1.forEach((f) => T(f.frequency, lo)); s.x.hp1.forEach((f) => T(f.frequency, lo));
        s.x.lp2.forEach((f) => T(f.frequency, hi)); s.x.hp2.forEach((f) => T(f.frequency, hi));
        const amt = p.mb_amt ?? 0.5;
        const gains = [p.mb_lg ?? 0, p.mb_mg ?? 0, p.mb_hg ?? 0];
        s.bands.forEach((b, i) => {
          T(b.comp.threshold, -6 - amt * 40);
          T(b.comp.ratio, 1.5 + amt * 10);
          T(b.comp.attack, [0.01, 0.005, 0.002][i]);
          T(b.comp.release, [0.25, 0.15, 0.08][i]);
          T(b.g.gain, Math.pow(10, (gains[i] + amt * 10) / 20));
        });
        s.apply();
        break;
      }
      case 'cmp': {
        const s = this.cmp;
        s.on = !!p.cmp_on; s.mix = 1;
        T(s.comp.threshold, p.cmp_thr ?? -18);
        T(s.comp.ratio, p.cmp_ratio ?? 4);
        T(s.comp.attack, p.cmp_att ?? 0.005);
        T(s.comp.release, p.cmp_rel ?? 0.15);
        T(s.makeup.gain, Math.pow(10, (p.cmp_gain ?? 0) / 20));
        s.apply();
        break;
      }
      case 'g':
        if (id === 'g_bpm') this.set('dly_sync', p.dly_sync ?? 1);
        break;
    }
  }
}
