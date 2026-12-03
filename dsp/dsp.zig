// Sonvalt DSP kernel: unison wavetable oscillator, compiled to WebAssembly (SIMD128).
// Mirrors renderWT() in js/synth-processor.js; unison voices are processed 4 at a time.
// Build: dsp/build.sh
const V = @Vector(4, f32);
const VU = @Vector(4, u32);
const MASK: VU = @splat(2047);
const ONE: V = @splat(1.0);
const ZERO: V = @splat(0.0);

fn frac(x: f32) f32 {
    return x - @floor(x);
}

fn powf(p: f32, e: f32) f32 {
    if (p <= 0.0) return 0.0;
    return @exp(e * @log(p));
}

fn warp(p: f32, mode: i32, a: f32, fm: f32) f32 {
    const r: f32 = switch (mode) {
        1 => frac(p * (1.0 + a * 15.0)),
        2 => powf(p, 1.0 + a * 5.0),
        3 => 1.0 - powf(1.0 - p, 1.0 + a * 5.0),
        4 => blk: {
            const w = 0.5 - a * 0.48;
            break :blk if (p < w) (p * 0.5) / w else 0.5 + ((p - w) * 0.5) / (1.0 - w);
        },
        5 => if (p < 0.5) p else p + (1.0 - 2.0 * p) * a,
        7 => frac(p + a * 2.0 * fm),
        else => p,
    };
    return if (r < 0.0) 0.0 else if (r > 0.9999999) 0.9999999 else r;
}

export fn render(
    data: [*]const f32,
    b0: u32,
    b1: u32,
    ff: f32,
    mode: i32,
    amt: f32,
    q: f32,
    n_uni: u32,
    ph: [*]f64,
    inc: [*]const f64,
    gl: [*]const f64,
    gr: [*]const f64,
    out_l: [*]f32,
    out_r: [*]f32,
    mono: [*]f32,
    count: u32,
    fm: [*]const f32,
    has_fm: u32,
) void {
    var phs: [16]f32 = [_]f32{0} ** 16;
    var incs: [16]f32 = [_]f32{0} ** 16;
    var gls: [16]f32 = [_]f32{0} ** 16;
    var grs: [16]f32 = [_]f32{0} ** 16;
    var valid: [16]f32 = [_]f32{0} ** 16;
    var u: u32 = 0;
    while (u < n_uni) : (u += 1) {
        phs[u] = @floatCast(ph[u]);
        incs[u] = @floatCast(inc[u]);
        gls[u] = @floatCast(gl[u]);
        grs[u] = @floatCast(gr[u]);
        valid[u] = 1.0;
    }
    const groups: u32 = (n_uni + 3) / 4;
    const inv_n: f32 = 1.0 / @as(f32, @floatFromInt(n_uni));
    const ffv: V = @splat(ff);
    const qv: V = @splat(q);
    const tsize: V = @splat(2048.0);

    var i: u32 = 0;
    while (i < count) : (i += 1) {
        var acc_l: V = ZERO;
        var acc_r: V = ZERO;
        var acc_m: V = ZERO;
        const fmv: f32 = if (has_fm != 0) fm[i] else 0;
        var g: u32 = 0;
        while (g < groups) : (g += 1) {
            const o = g * 4;
            const p0: V = phs[o..][0..4].*;
            var p: V = p0;
            if (mode != 0) {
                var arr: [4]f32 = p;
                inline for (0..4) |l| arr[l] = warp(arr[l], mode, amt, fmv);
                p = arr;
            }
            const x = p * tsize;
            const xf = @floor(x);
            const fr = x - xf;
            const idx0: VU = @as(VU, @intFromFloat(xf)) & MASK;
            const idx1: VU = (idx0 + @as(VU, @splat(1))) & MASK;
            var a0: V = undefined;
            var a1: V = undefined;
            var c0: V = undefined;
            var c1: V = undefined;
            inline for (0..4) |l| {
                a0[l] = data[b0 + idx0[l]];
                a1[l] = data[b0 + idx1[l]];
                c0[l] = data[b1 + idx0[l]];
                c1[l] = data[b1 + idx1[l]];
            }
            const va = a0 + (a1 - a0) * fr;
            const vb = c0 + (c1 - c0) * fr;
            var s = va + (vb - va) * ffv;
            if (mode == 6) s = @round(s * qv) / qv;
            const glv: V = gls[o..][0..4].*;
            const grv: V = grs[o..][0..4].*;
            const vv: V = valid[o..][0..4].*;
            acc_l += s * glv;
            acc_r += s * grv;
            acc_m += s * vv;
            const iv: V = incs[o..][0..4].*;
            var np = p0 + iv;
            np -= @select(f32, np >= ONE, ONE, ZERO);
            phs[o..][0..4].* = np;
        }
        out_l[i] = @reduce(.Add, acc_l);
        out_r[i] = @reduce(.Add, acc_r);
        mono[i] = @reduce(.Add, acc_m) * inv_n;
    }
    u = 0;
    while (u < n_uni) : (u += 1) ph[u] = phs[u];
}
