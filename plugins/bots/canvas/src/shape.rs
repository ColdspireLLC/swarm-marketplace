//! What bot-avatars measures of a shape, once per outline, in loops over
//! its texels that QuickJS took milliseconds over each: a form's relief
//! (plastic.ts' reliefFor), its rim (rimOf), the spans of an outline's
//! rows (wear.ts' marksFor) and felt's grain (grainTile). Kept to the
//! original's arithmetic: its sums in f64 in the same order, its
//! Float32Arrays as f32.

const PAD: f64 = 3.0;
const SPAN: f64 = 100.0 + 2.0 * PAD;

/// A form's relief at K levels cut with exponent q (n × n, its height h
/// and signed distance sd): its top, then each level's depth, scale,
/// centre (x, y) and inset, K each.
pub fn relief(n: usize, h: &[f32], sd: &[f32], k_levels: usize, q: f64) -> Vec<f32> {
    let kk = k_levels;
    let mut top = 0f64;
    for &v in &h[..n * n] {
        if v as f64 > top {
            top = v as f64;
        }
    }
    let u = SPAN / n as f64;
    let mut tau = vec![0f64; kk];
    tau[0] = f64::NEG_INFINITY;
    for (k, t) in tau.iter_mut().enumerate().skip(1) {
        *t = top * (k as f64 / kk as f64).powf(1.0 / q);
    }
    let band = top / (2 * kk) as f64;
    let (mut count, mut sum_x, mut sum_y, mut edge_n, mut edge_sum) = (vec![0f64; kk], vec![0f64; kk], vec![0f64; kk], vec![0f64; kk], vec![0f64; kk]);
    for j in 0..n {
        for x in 0..n {
            let i = j * n + x;
            let d = sd[i] as f64;
            if !(d >= 0.0) {
                continue;
            }
            let v = h[i] as f64;
            // The deepest level it stands at.
            let (mut lo, mut hi) = (0usize, kk - 1);
            while lo < hi {
                let m = (lo + hi + 1) >> 1;
                if v >= tau[m] {
                    lo = m;
                } else {
                    hi = m - 1;
                }
            }
            count[lo] += 1.0;
            sum_x[lo] += x as f64;
            sum_y[lo] += j as f64;
            if d > 0.0 {
                let mut k = lo;
                while k >= 1 && (v - tau[k]).abs() < band {
                    edge_n[k] += 1.0;
                    edge_sum[k] += d;
                    k -= 1;
                }
                let mut k = lo + 1;
                while k < kk && (v - tau[k]).abs() < band {
                    edge_n[k] += 1.0;
                    edge_sum[k] += d;
                    k += 1;
                }
            }
        }
    }
    for k in (0..kk.saturating_sub(1)).rev() {
        count[k] += count[k + 1];
        sum_x[k] += sum_x[k + 1];
        sum_y[k] += sum_y[k + 1];
    }
    let measured = |k: usize| if count[k] != 0.0 { (count[k], ((sum_x[k] / count[k] + 0.5) * u) - PAD, ((sum_y[k] / count[k] + 0.5) * u) - PAD) } else { (0.0, 50.0, 50.0) };
    let (mut z, mut scale, mut cx, mut cy, mut inset) = (vec![0f32; kk], vec![0f32; kk], vec![0f32; kk], vec![0f32; kk], vec![0f32; kk]);
    inset[0] = 1.2;
    let (a0, x0, y0) = measured(0);
    scale[0] = 1.0;
    cx[0] = x0 as f32;
    cy[0] = y0 as f32;
    for k in 1..kk {
        z[k] = (top * (k as f64 / kk as f64)) as f32;
        let (ak, xk, yk) = measured(k);
        scale[k] = (scale[k - 1] as f64).min(if a0 != 0.0 { (ak / a0).sqrt() } else { 1.0 }) as f32;
        cx[k] = xk as f32;
        cy[k] = yk as f32;
        inset[k] = (inset[k - 1] as f64).max(if edge_n[k] != 0.0 { edge_sum[k] / edge_n[k] } else { inset[k - 1] as f64 }) as f32;
    }
    let mut out = Vec::with_capacity(1 + 5 * kk);
    out.push(top as f32);
    for a in [z, scale, cx, cy, inset] {
        out.extend_from_slice(&a);
    }
    out
}

/// A form's rim: each texel at most two texels in from its outline, as
/// (x, y, its distance in).
pub fn rim(n: usize, sd: &[f32]) -> Vec<f32> {
    let u = SPAN / n as f64;
    let mut out = Vec::new();
    for j in 0..n {
        for x in 0..n {
            let d = sd[j * n + x] as f64;
            if d >= 0.0 && d < 2.0 * u {
                out.extend_from_slice(&[((x as f64 + 0.5) * u - PAD) as f32, ((j as f64 + 0.5) * u - PAD) as f32, d as f32]);
            }
        }
    }
    out
}

/// plastic.ts' bilerp: f, n × n, at (x, y) in its texels, clamped (NaN
/// where either is, as JS's Math.min and max carry it through).
fn bilerp(f: &[f32], n: usize, x: f64, y: f64) -> f64 {
    if x.is_nan() || y.is_nan() {
        return f64::NAN;
    }
    let last = (n - 1) as f64;
    let (fx, fy) = (x.max(0.0).min(last), y.max(0.0).min(last));
    let (x0, y0) = (fx.trunc().min(last - 1.0), fy.trunc().min(last - 1.0));
    let (tx, ty) = (fx - x0, fy - y0);
    let i = y0 as usize * n + x0 as usize;
    (f[i] as f64 * (1.0 - tx) + f[i + 1] as f64 * tx) * (1.0 - ty) + (f[i + n] as f64 * (1.0 - tx) + f[i + n + 1] as f64 * tx) * ty
}

/// Which slices of a turned body show (drawPlasticCap's tests, at once):
/// for each level k, whether the far half's slice lies wholly inside the
/// equator's (far, where fur), and the near half's wholly inside the
/// front's opaque part (near, where near_test): 1 it's hidden, 0 it
/// shows, -1 not tested. p is the turn's numbers, as cull reads them.
#[allow(clippy::too_many_arguments)]
pub fn cull(p: &[f64], z: &[f64], scale: &[f64], cx: &[f64], cy: &[f64], rx: &[f64], ry: &[f64], rd: &[f64], sd: &[f32], nf: usize, fur: bool, near_test: bool) -> (Vec<i8>, Vec<i8>) {
    let [near, dxs, dys, hide_by, texel, sy, cyy, sp, m1, cp, ca, cb, cc, cd, ce, cf, ta, tb, tc, td, m0, m1c, m2, m3, m4, m5, cdet, cover_by] = p[..28].try_into().unwrap();
    const PAD: f64 = 3.0;
    const SPAN: f64 = 106.0;
    let to_g = |v: f64| ((v + PAD) / SPAN) * nf as f64 - 0.5;
    let k_n = z.len();
    let (mut far, mut nearv) = (vec![-1i8; k_n], vec![-1i8; k_n]);
    for k in 1..k_n {
        let sk = scale[k];
        if fur {
            let zz = -near * z[k];
            let bx = cx[k] - sk * cx[0] + zz * dxs;
            let by = cy[k] - sk * cy[0] + zz * dys;
            let mut hidden = bx.is_finite() && by.is_finite();
            for i in 0..rx.len() {
                if !hidden {
                    break;
                }
                if bilerp(sd, nf, to_g(sk * rx[i] + bx), to_g(sk * ry[i] + by)) < hide_by + sk * (rd[i] + texel) {
                    hidden = false;
                }
            }
            far[k] = hidden as i8;
        }
        if near_test {
            let zz = near * z[k];
            let e = zz * sy - 50.0 * cyy;
            let fo = -zz * cyy * sp - 50.0 * m1 - 50.0 * cp;
            let ee = ca * e + cc * fo + ce - m4;
            let ff = cb * e + cd * fo + cf - m5;
            let ux = cx[k] - sk * cx[0];
            let uy = cy[k] - sk * cy[0];
            let mut covered = true;
            for i in 0..rx.len() {
                if !covered {
                    break;
                }
                let u = sk * rx[i] + ux;
                let v = sk * ry[i] + uy;
                let xx = ta * u + tc * v + ee;
                let yy = tb * u + td * v + ff;
                let qx = (m3 * xx - m2 * yy) / cdet;
                let qy = (m0 * yy - m1c * xx) / cdet;
                if bilerp(sd, nf, to_g(qx), to_g(qy)) < cover_by + sk * (rd[i] + texel) {
                    covered = false;
                }
            }
            nearv[k] = covered as i8;
        }
    }
    (far, nearv)
}

/// How far a rim reaches each way (x, y): its points' most of x·dx + y·dy
/// + their distance in, as plastic.ts' reach has it.
pub fn reaches(rim: &[f32], dirs: &[f64]) -> Vec<f64> {
    dirs.chunks_exact(2)
        .map(|d| {
            let mut m = f64::NEG_INFINITY;
            for p in rim.chunks_exact(3) {
                let v = p[0] as f64 * d[0] + p[1] as f64 * d[1] + p[2] as f64;
                if v > m {
                    m = v;
                }
            }
            m
        })
        .collect()
}

/// An outline's coverage (n × n), inside where it's half or more: the
/// first and last rows inside of the columns c0..=c1 (n and -1 where
/// none is), then each row's first and last texel inside (-1 where none
/// is).
pub fn spans(n: usize, cov: &[u8], c0: usize, c1: usize) -> Vec<i16> {
    let inside = |x: usize, y: usize| cov[y * n + x] >= 128;
    let (mut top, mut bottom) = (n as i64, -1i64);
    for x in c0..=c1.min(n - 1) {
        if let Some(y) = (0..n).find(|&y| inside(x, y)) {
            top = top.min(y as i64);
        }
        if let Some(y) = (0..n).rev().find(|&y| inside(x, y)) {
            bottom = bottom.max(y as i64);
        }
    }
    let mut out = vec![top as i16, bottom as i16];
    for y in 0..n {
        let l = (0..n).find(|&x| inside(x, y));
        let r = (0..n).rev().find(|&x| inside(x, y));
        out.push(l.map_or(-1, |v| v as i16));
        out.push(r.map_or(-1, |v| v as i16));
    }
    out
}

/// wear.ts' rnd: a stable pseudo-random per index.
fn rnd(i: u64, k: u64) -> f64 {
    let mut h = (i * 2654435761 + k * 40503) as u32;
    h = (h ^ (h >> 15)).wrapping_mul(2246822507);
    h = (h ^ (h >> 13)).wrapping_mul(3266489909);
    (h ^ (h >> 16)) as f64 / 4294967296.0
}

/// Felt's grain: a tile n × n of short diagonal fibres, straight RGBA.
pub fn grain(n: usize) -> Vec<u8> {
    let mut out = vec![0u8; n * n * 4];
    for i in 0..n * n {
        let (x, y) = (i % n, i / n);
        let mut v = 0.0;
        for k in -2i64..=2 {
            let xx = (x as i64 + k + n as i64) as usize % n;
            let yy = (y as i64 + k + n as i64) as usize % n;
            v += rnd((xx + yy * n) as u64, 5);
        }
        v /= 5.0;
        // Math.round: half up.
        let m = (255.0 * (0.82 + 0.36 * v) + 0.5).floor().min(255.0) as u8;
        out[i * 4..i * 4 + 4].copy_from_slice(&[m, m, m, 255]);
    }
    out
}
