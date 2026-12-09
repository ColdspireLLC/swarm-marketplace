//! bot-avatars' matcaps (plastic.ts' buildMatcap and buildFabricMatcap):
//! the lit sphere for a colour, a frame and a material, M × M × rgb in
//! sRGB 0–255. Made again whenever the body turns enough, every frame of a
//! hop: 20–50 ms each in the plugin's QuickJS, well under one here. The
//! same arithmetic as the original, in f64 as JS has it, into f32s.

const M: usize = 64;
const POW_N: usize = 1024;
const TONE_N: usize = 2048;
const TONE_MAX: f64 = 2.5;
const TONE_SCALE: f64 = TONE_N as f64 / TONE_MAX;
const KEY_EL: f64 = 32.0 * std::f64::consts::PI / 180.0;
const BACK_SOFT: f64 = 1.0;
const ENV: [f64; 3] = [0.92, 0.96, 1.0];
const WARM: [f64; 3] = [1.0, 0.98, 0.95];

type V3 = [f64; 3];

pub struct Frame {
    pub l: V3,
    pub v: V3,
    pub h: V3,
    pub u: V3,
    pub w: V3,
    pub a: V3,
    pub b: V3,
    pub d: V3,
    pub k: V3,
}

pub struct Material {
    pub shadow: f64,
    pub highlight: f64,
    pub spread: f64,
    pub rim: f64,
    pub vivid: f64,
    /// NaN where it isn't given: KEY_EL.
    pub front: f64,
    /// NaN where it isn't given: BACK_SOFT.
    pub back_soft: f64,
    pub sheen: f64,
}

fn tone_lut() -> &'static [f32; TONE_N] {
    static mut LUT: Option<[f32; TONE_N]> = None;
    unsafe {
        let l = &mut *std::ptr::addr_of_mut!(LUT);
        l.get_or_insert_with(|| {
            let mut t = [0f32; TONE_N];
            for (i, v) in t.iter_mut().enumerate() {
                let x = (i as f64 + 0.5) / TONE_SCALE;
                let y = if x <= 0.75 { x } else { 0.75 + 0.25 * (1.0 - (-(x - 0.75) / 0.25).exp()) };
                *v = (255.0 * if y <= 0.0031308 { 12.92 * y } else { 1.055 * y.powf(1.0 / 2.4) - 0.055 }) as f32;
            }
            t
        })
    }
}

fn tone(v: f64) -> f32 {
    let t = tone_lut();
    t[if v <= 0.0 { 0 } else if v >= TONE_MAX { TONE_N - 1 } else { (v * TONE_SCALE) as usize }]
}

fn srgb(v: f64) -> f64 {
    if v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        255.0
    } else {
        255.0 * if v <= 0.0031308 { 12.92 * v } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 }
    }
}

fn pow_lut(e: f64) -> Vec<f32> {
    (0..=POW_N).map(|i| (i as f64 / POW_N as f64).powf(e) as f32).collect()
}

fn smooth(a: f64, b: f64, v: f64) -> f64 {
    let t = if v <= a { 0.0 } else if v >= b { 1.0 } else { (v - a) / (b - a) };
    t * t * (3.0 - 2.0 * t)
}

fn soft(w: f64, s: f64, x: f64) -> f64 {
    1.0 - smooth(w - s, w + s, x)
}

fn norm3(v: V3) -> V3 {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let l = if l > 0.0 { l } else { 1.0 };
    [v[0] / l, v[1] / l, v[2] / l]
}

fn dot(a: V3, x: f64, y: f64, z: f64) -> f64 {
    x * a[0] + y * a[1] + z * a[2]
}

fn vivify(c: &mut V3, v: f64, cap: f64) {
    if !(v > 0.0) {
        return;
    }
    let y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    let mn = c[0].min(c[1]).min(c[2]);
    let mx = c[0].max(c[1]).max(c[2]);
    let mut k = 1.0 + 3.0 * v;
    if mn < y {
        k = k.min(y / (y - mn));
    }
    if mx > y {
        k = k.min(1f64.max((cap - y) / (mx - y)));
    }
    for ch in c.iter_mut() {
        *ch = y + (*ch - y) * k;
    }
}

/// The sphere's normal at cell (i, j), or None for a corner never read.
fn normal(i: usize, j: usize) -> Option<(f64, f64, f64)> {
    let mut nx = (i as f64 / (M - 1) as f64) * 2.0 - 1.0;
    let mut ny = (j as f64 / (M - 1) as f64) * 2.0 - 1.0;
    let mut r2 = nx * nx + ny * ny;
    if r2 > 1.14 {
        return None;
    }
    if r2 > 1.0 {
        let s = 1.0 / r2.sqrt();
        nx *= s;
        ny *= s;
        r2 = 1.0;
    }
    Some((nx, ny, (1.0 - r2).sqrt()))
}

/// buildMatcap: the clear coat's sphere.
pub fn plastic(out: &mut [f32], c: V3, f: &Frame, p: &Material) {
    let (l, v, h, u, w, a, b) = (f.l, f.v, f.h, f.u, f.w, f.a, f.b);
    let vivid = p.vivid;
    let mx = c[0].max(c[1]).max(c[2]).max(0.05);
    let tint = [c[0] / mx, c[1] / mx, c[2] / mx];
    let amb = 0.03f64.max(0.30 - 0.15 * p.shadow);
    let wrap = 0.15 + 0.14 * p.spread;
    let kd = 0.85;
    let e1 = 90f64.min((110.0 / p.spread.powf(1.3) + 0.5).floor());
    let e2 = 2f64.max((8.0 / p.spread + 0.5).floor());
    let (lut1, lut2) = (pow_lut(e1), pow_lut(e2));
    let (ks1, ks2, win_k, rim_k) = (0.45 * p.highlight, 0.10 * p.highlight, 0.11 * p.highlight, 0.30 * p.rim);
    let amb_t = [amb * tint[0], amb * tint[1], amb * tint[2]];
    // By bands of rows, on the module's threads: each texel is its own.
    let out_o = crate::par::Out::new(out);
    crate::par::rows(M, 1, &|js| {
    for j in js {
        for i in 0..M {
            let Some((nx, ny, nz)) = normal(i, j) else { continue };
            let nl = dot(l, nx, ny, nz);
            let nv = dot(v, nx, ny, nz).max(0.0);
            let nh = dot(h, nx, ny, nz).max(0.0);
            let dif = ((nl + wrap) / (1.0 + wrap)).max(0.0).min(1.0);
            let q = 1.0 - nv;
            let q2 = q * q;
            let f3 = q2 * q;
            let f5 = f3 * q2;
            let ni = (nh * POW_N as f64) as usize;
            let spec = (ks1 * lut1[ni] as f64 + ks2 * lut2[ni] as f64) * (1.0 + 3.0 * f5);
            let (rx, ry, rz) = (2.0 * nv * nx - v[0], 2.0 * nv * ny - v[1], 2.0 * nv * nz - v[2]);
            let sky = 0.45 + 0.55 * smooth(-0.4, 0.6, dot(u, rx, ry, rz));
            let rw = dot(w, rx, ry, rz);
            let mut win = 0.0;
            if rw > 0.5 {
                let ra = dot(a, rx, ry, rz) / rw;
                let rb = dot(b, rx, ry, rz) / rw;
                win = soft(0.34, 0.12, ra.abs()) * soft(0.12, 0.06, rb.abs());
            }
            let env = rim_k * f3 * sky + win_k * win;
            let k = (j * M + i) * 3;
            let mut px = [c[0] * (amb_t[0] + kd * dif), c[1] * (amb_t[1] + kd * dif), c[2] * (amb_t[2] + kd * dif)];
            vivify(&mut px, vivid, f64::INFINITY);
            for ch in 0..3 {
                unsafe { *out_o.at(k + ch) = tone(px[ch] + spec * WARM[ch] + env * ENV[ch]) };
            }
        }
    }
    });
}

/// buildFabricMatcap: the pile's sphere.
pub fn fabric(out: &mut [f32], c: V3, f: &Frame, p: &Material) {
    let (v, u, d) = (f.v, f.u, f.d);
    let vivid = p.vivid;
    let front = if p.front.is_nan() { KEY_EL } else { p.front };
    let l = {
        let (cs, sn) = (front.cos(), front.sin());
        norm3([u[0] * cs + v[0] * sn, u[1] * cs + v[1] * sn, u[2] * cs + v[2] * sn])
    };
    let lb = norm3([0.94 * f.k[0] - 0.34 * v[0], 0.94 * f.k[1] - 0.34 * v[1], 0.94 * f.k[2] - 0.34 * v[2]]);
    let amb = 0.03f64.max(0.2 - 0.15 * p.shadow);
    let fill_k = 0.04f64.max(0.24 - 0.13 * p.shadow);
    let wrap = 0.7f64.min(0.05 + 0.12 * p.spread);
    let kd = 1.3;
    let floor_k = 0.34 * 1.6f64.min(p.shadow / 0.35);
    let fl = norm3([-0.55 * u[0] + 0.85 * v[0] + 0.15 * d[0], -0.55 * u[1] + 0.85 * v[1] + 0.15 * d[1], -0.55 * u[2] + 0.85 * v[2] + 0.15 * d[2]]);
    let satin = p.sheen;
    let back_soft = 1f64.min(0f64.max(if p.back_soft.is_nan() { BACK_SOFT } else { p.back_soft }));
    let (sheen_k, rim_k, sss_k) = (0.16 * p.highlight * satin, 1.15 * p.rim * satin, 0.2 + 0.25 * vivid);
    let mx = c[0].max(c[1]).max(c[2]).max(0.02);
    let cb = [c[0] / mx, c[1] / mx, c[2] / mx];
    let rim_in = cb;
    let w_r = 0.45 * (1.0 - vivid);
    let w_s = 0.25 * (1.0 - vivid);
    let rim_out = [w_r + (1.0 - w_r) * cb[0], w_r + (1.0 - w_r) * cb[1], w_r + (1.0 - w_r) * cb[2]];
    let sheen_c = [w_s + (1.0 - w_s) * cb[0], w_s + (1.0 - w_s) * cb[1], w_s + (1.0 - w_s) * cb[2]];
    let y_of = |q: V3| 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2];
    let de = 1.8 + 2.2 * vivid;
    let d0 = [c[0].powf(de), c[1].powf(de), c[2].powf(de)];
    let dk = y_of(c) / 1e-4f64.max(y_of(d0));
    let deep = [d0[0] * dk, d0[1] * dk, d0[2] * dk];
    let sc = [cb[0] * cb[0] * c[0], cb[1] * cb[1] * c[1], cb[2] * cb[2] * c[2]];
    // By bands of rows, on the module's threads: each texel is its own.
    let out_o = crate::par::Out::new(out);
    crate::par::rows(M, 1, &|js| {
    for j in js {
        for i in 0..M {
            let Some((nx, ny, nz)) = normal(i, j) else { continue };
            let nl = dot(l, nx, ny, nz);
            let nv = dot(v, nx, ny, nz).max(0.0);
            let nd = dot(d, nx, ny, nz);
            let nb = dot(lb, nx, ny, nz);
            let q = 1.0 - nv;
            let w = wrap + (0.45 - wrap) * q * q;
            let mut dif = ((nl + w) / (1.0 + w)).max(0.0).min(1.0);
            dif = dif.powf(1.35);
            let fill = fill_k * dot(fl, nx, ny, nz).max(0.0);
            let floor = 1.0 - floor_k * nd.max(0.0) * (0.6 + 0.4 * q);
            let light = (amb + kd * dif + fill) * floor;
            let t = (1.0 - light).max(0.0).min(1.0);
            let sb = (1.0 - ((nl + 0.08) * (nl + 0.08)) / 0.18).max(0.0);
            let sss = sss_k * sb * sb * floor;
            let lit = ((nl + 0.2) / 0.8).max(0.0).min(1.0);
            let sheen = sheen_k * q * q * lit;
            let bl = smooth(-0.3, 0.6, nb);
            let rq = smooth(0.18 - 0.12 * back_soft, 0.62 + 0.18 * back_soft, q);
            let rim = rim_k * rq * rq.sqrt() * (0.3 + 0.7 * bl) * (1.0 - 0.7 * nd.max(0.0));
            let hot = rq * rq * rq.sqrt() * (1.0 - 0.5 * back_soft);
            let k = (j * M + i) * 3;
            let mut px = [0.0; 3];
            for ch in 0..3 {
                let base = c[ch] + (deep[ch] - c[ch]) * t * 0.9;
                px[ch] = base * light + sss * sc[ch] + sheen * sheen_c[ch] + rim * (rim_in[ch] + (rim_out[ch] - rim_in[ch]) * hot);
            }
            let m = px[0].max(px[1]).max(px[2]);
            if m > 0.8 {
                let kk = (0.8 + 0.2 * (1.0 - (-(m - 0.8) / 0.2).exp())) / m;
                for ch in px.iter_mut() {
                    *ch *= kk;
                }
            }
            if vivid > 0.0 {
                vivify(&mut px, vivid, 1.0);
            }
            for ch in 0..3 {
                unsafe { *out_o.at(k + ch) = srgb(px[ch]) as f32 };
            }
        }
    }
    });
}

pub const SIZE: usize = M * M * 3;
