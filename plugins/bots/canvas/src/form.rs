//! bot-avatars' form of an outline (plastic.ts' buildForm), the soft mask
//! of one (softMask) and its texels shaded from a matcap (shadeTexels): a
//! body's shape made once, and its lit texture made again at each change
//! of its colour. Half a second, a sixth of one and thirty milliseconds in
//! the plugin's QuickJS, at every body a studio's stage first shows; a few
//! milliseconds each here. The same arithmetic as the original: in f64 as
//! JS has it, kept in f32s where it keeps Float32Arrays.

const PAD: f64 = 3.0;
const SPAN: f64 = 100.0 + 2.0 * PAD;
/// The matcap's side, in cells.
const M: usize = 64;
const INF: f64 = 1e12;
const FRONT_FADE: f64 = 5.0;

const DX: [i32; 8] = [1, 1, 0, -1, -1, -1, 0, 1];
const DY: [i32; 8] = [0, 1, 1, 1, 0, -1, -1, -1];

/// Math.round, for what's never negative here.
fn round(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// Felzenszwalb–Huttenlocher's squared distance transform of a row; s gets
/// the nearest site's index.
fn edt1d(f: &[f32], n: usize, d: &mut [f32], s: &mut [i32], v: &mut [i32], z: &mut [f32]) {
    let mut k = 0usize;
    v[0] = 0;
    z[0] = -1e30;
    z[1] = 1e30;
    for q in 1..n {
        let mut x;
        loop {
            let vk = v[k] as usize;
            x = (f[q] as f64 + (q * q) as f64 - f[vk] as f64 - (vk * vk) as f64) / (2.0 * (q as f64 - vk as f64));
            if x > z[k] as f64 {
                break;
            }
            k -= 1;
        }
        k += 1;
        v[k] = q as i32;
        z[k] = x as f32;
        z[k + 1] = 1e30;
    }
    k = 0;
    for q in 0..n {
        while (z[k + 1] as f64) < q as f64 {
            k += 1;
        }
        let vk = v[k] as usize;
        let dq = q as f64 - vk as f64;
        d[q] = (dq * dq + f[vk] as f64) as f32;
        s[q] = vk as i32;
    }
}

/// The squared distance, in texels, from each texel to the nearest whose
/// mask is site; and that texel's index, where asked.
fn edt2d(mask: &[u8], site: u8, n: usize, out: &mut [f32], mut near: Option<&mut [i32]>) {
    let mut f = vec![0f32; n];
    let mut d = vec![0f32; n];
    let mut s = vec![0i32; n];
    let mut v = vec![0i32; n];
    let mut z = vec![0f32; n + 1];
    let mut g = vec![0f32; n * n];
    let mut row = vec![0i32; n * n];
    for x in 0..n {
        for y in 0..n {
            f[y] = if mask[y * n + x] == site { 0.0 } else { INF as f32 };
        }
        edt1d(&f, n, &mut d, &mut s, &mut v, &mut z);
        for y in 0..n {
            g[y * n + x] = d[y];
            row[y * n + x] = s[y];
        }
    }
    for y in 0..n {
        let o = y * n;
        f[..n].copy_from_slice(&g[o..o + n]);
        edt1d(&f, n, &mut d, &mut s, &mut v, &mut z);
        for x in 0..n {
            out[o + x] = d[x];
            if let Some(near) = near.as_deref_mut() {
                near[o + x] = row[o + s[x] as usize] * n as i32 + s[x];
            }
        }
    }
}

/// A binomial blur, [1 4 6 4 1]/16 each way, its edges clamped.
fn blur5(a: &mut [f32], n: usize, tmp: &mut [f32]) {
    for y in 0..n {
        let o = y * n;
        for x in 0..n {
            let x0 = if x < 2 { 0 } else { x - 2 };
            let x1 = if x < 1 { 0 } else { x - 1 };
            let x3 = if x + 2 > n { n - 1 } else { (x + 1).min(n - 1) };
            let x4 = if x + 3 > n { n - 1 } else { (x + 2).min(n - 1) };
            tmp[o + x] = ((a[o + x0] as f64 + 4.0 * a[o + x1] as f64 + 6.0 * a[o + x] as f64 + 4.0 * a[o + x3] as f64 + a[o + x4] as f64) * 0.0625) as f32;
        }
    }
    for x in 0..n {
        for y in 0..n {
            let y0 = if y < 2 { 0 } else { y - 2 };
            let y1 = if y < 1 { 0 } else { y - 1 };
            let y3 = if y + 2 > n { n - 1 } else { (y + 1).min(n - 1) };
            let y4 = if y + 3 > n { n - 1 } else { (y + 2).min(n - 1) };
            a[y * n + x] = ((tmp[y0 * n + x] as f64 + 4.0 * tmp[y1 * n + x] as f64 + 6.0 * tmp[y * n + x] as f64 + 4.0 * tmp[y3 * n + x] as f64 + tmp[y4 * n + x] as f64) * 0.0625) as f32;
        }
    }
}

struct Level {
    n: usize,
    mask: Vec<u8>,
    phi: Vec<f32>,
}

fn sweep(l: &mut Level, s: f64, iters: usize, om: f64) {
    let n = l.n;
    let s2 = s * s;
    for _ in 0..iters {
        for y in 1..n - 1 {
            let o = y * n;
            for x in 1..n - 1 {
                let i = o + x;
                if l.mask[i] == 0 {
                    continue;
                }
                let v = (l.phi[i - 1] as f64 + l.phi[i + 1] as f64 + l.phi[i - n] as f64 + l.phi[i + n] as f64 + s2) * 0.25;
                l.phi[i] = (l.phi[i] as f64 + om * (v - l.phi[i] as f64)) as f32;
            }
        }
    }
}

/// Δφ = −1 inside, φ = 0 outside: Gauss–Seidel with over-relaxation, from a
/// quarter-size grid up.
fn poisson(cov: &[u8], big: usize, u: f64) -> Vec<f32> {
    let mut levels: Vec<Level> = Vec::new();
    let (mut n, mut f) = (big, 1usize);
    while (f <= 4 && n % 2 == 0) || f == 1 {
        let mut mask = vec![0u8; n * n];
        for y in 0..n {
            for x in 0..n {
                let mut sum = 0u32;
                for j in 0..f {
                    for i in 0..f {
                        sum += cov[(y * f + j) * big + x * f + i] as u32;
                    }
                }
                mask[y * n + x] = (sum >= 128 * (f * f) as u32) as u8;
            }
        }
        levels.push(Level { n, mask, phi: vec![0f32; n * n] });
        if f == 4 {
            break;
        }
        n >>= 1;
        f <<= 1;
    }
    for l in (0..levels.len()).rev() {
        let f = (1usize << l) as f64;
        if l < levels.len() - 1 {
            // Carried up from the coarser level, bilinear.
            let (fine, coarse) = levels.split_at_mut(l + 1);
            let (lv, c) = (&mut fine[l], &coarse[0]);
            let (n, cn) = (lv.n, c.n);
            let top = (cn - 1) as f64;
            for y in 0..n {
                let fy = ((y as f64 + 0.5) / 2.0 - 0.5).max(0.0).min(top);
                let y0 = fy as usize;
                let y1 = (y0 + 1).min(cn - 1);
                let ty = fy - y0 as f64;
                for x in 0..n {
                    let i = y * n + x;
                    if lv.mask[i] == 0 {
                        continue;
                    }
                    let fx = ((x as f64 + 0.5) / 2.0 - 0.5).max(0.0).min(top);
                    let x0 = fx as usize;
                    let x1 = (x0 + 1).min(cn - 1);
                    let tx = fx - x0 as f64;
                    lv.phi[i] = ((c.phi[y0 * cn + x0] as f64 * (1.0 - tx) + c.phi[y0 * cn + x1] as f64 * tx) * (1.0 - ty) + (c.phi[y1 * cn + x0] as f64 * (1.0 - tx) + c.phi[y1 * cn + x1] as f64 * tx) * ty) as f32;
                }
            }
        }
        let lv = &mut levels[l];
        let om = (2.0 / (1.0 + (std::f64::consts::PI / lv.n as f64).sin()) - 0.05).min(1.9);
        sweep(lv, u * f, 4, 1.0);
        sweep(lv, u * f, if l == 2 { 100 } else if l == 1 { 30 } else { 16 }, om);
        sweep(lv, u * f, 8, 1.0);
    }
    levels.swap_remove(0).phi
}

/// A form's fields, as plastic.ts' Form has them.
pub struct Form {
    pub i00: Vec<u16>,
    pub wx: Vec<u8>,
    pub wy: Vec<u8>,
    pub ao: Vec<u8>,
    pub sd: Vec<f32>,
    pub h: Vec<f32>,
}

/// The form of an outline from its coverage (n × n, 0–255): its signed
/// distance, its pillow's height, its normals as matcap cells and its
/// occlusion.
pub fn build(cov: &[u8], n: usize, half_depth: f64) -> Form {
    let u = SPAN / n as f64;
    let nn = n * n;
    let mask: Vec<u8> = cov.iter().map(|&c| (c >= 128) as u8).collect();

    let mut d_in = vec![0f32; nn];
    let mut d_out = vec![0f32; nn];
    let mut near_in = vec![0i32; nn];
    edt2d(&mask, 0, n, &mut d_in, None);
    edt2d(&mask, 1, n, &mut d_out, Some(&mut near_in));
    let mut sd = vec![0f32; nn];
    let mut tmp = vec![0f32; nn];
    for i in 0..nn {
        let a = cov[i] as f64 / 255.0;
        sd[i] = (u * if a > 0.0 && a < 1.0 {
            a - 0.5
        } else if mask[i] != 0 {
            (d_in[i] as f64).sqrt() - 0.5
        } else {
            0.5 - (d_out[i] as f64).sqrt()
        }) as f32;
    }
    blur5(&mut sd, n, &mut tmp);
    blur5(&mut sd, n, &mut tmp);

    let phi = poisson(cov, n, u);
    let mut phi_max = 0f64;
    for &p in &phi {
        if p as f64 > phi_max {
            phi_max = p as f64;
        }
    }
    let r_in = 2.0 * phi_max.sqrt();
    let h_max = (1.5 * half_depth + 0.32 * r_in).min(1.4 * r_in);
    let kh = if phi_max > 0.0 { h_max / phi_max.sqrt() } else { 0.0 };
    let mut h = vec![0f32; nn];
    for i in 0..nn {
        h[i] = if phi[i] > 0.0 { (kh * (phi[i] as f64).sqrt()) as f32 } else { 0.0 };
    }
    blur5(&mut h, n, &mut tmp);

    let (mut i00, mut wx, mut wy, mut ao) = (vec![0u16; nn], vec![0u8; nn], vec![0u8; nn], vec![0u8; nn]);
    let steps: &[i32] = if n <= 64 {
        &[1, 2, 3, 5, 8]
    } else if n <= 96 {
        &[1, 2, 4, 7, 11]
    } else {
        &[1, 2, 4, 7, 11, 15]
    };
    let dl = [1.0, std::f64::consts::SQRT_2, 1.0, std::f64::consts::SQRT_2, 1.0, std::f64::consts::SQRT_2, 1.0, std::f64::consts::SQRT_2];
    // Outside texels within eight of the outline borrow their nearest inside one.
    let halo = 64.0;
    let last = n as i32 - 1;
    for y in 0..n {
        for x in 0..n {
            let i = y * n + x;
            let src = if mask[i] != 0 {
                i as i32
            } else if d_out[i] as f64 <= halo {
                near_in[i]
            } else {
                -1
            };
            if src < 0 {
                continue;
            }
            let src = src as usize;
            let sx = (src % n) as i32;
            let sy = ((src - sx as usize) / n) as i32;
            let xl = if sx > 0 { sx - 1 } else { 0 } as usize;
            let xr = if sx < last { sx + 1 } else { last } as usize;
            let yu = if sy > 0 { sy - 1 } else { 0 } as usize;
            let yd = if sy < last { sy + 1 } else { last } as usize;
            let (sxu, syu) = (sx as usize, sy as usize);
            let mut nx = -(h[syu * n + xr] as f64 - h[syu * n + xl] as f64) / (2.0 * u);
            let mut ny = -(h[yd * n + sxu] as f64 - h[yu * n + sxu] as f64) / (2.0 * u);
            let mut len = (nx * nx + ny * ny + 1.0).sqrt();
            nx /= len;
            ny /= len;
            let mut nz = 1.0 / len;
            let dd = (sd[src] as f64).max(0.0);
            if dd < 2.0 {
                // Toward the outward direction in the plane: the silhouette grazes.
                let mut gx = sd[syu * n + xr] as f64 - sd[syu * n + xl] as f64;
                let mut gy = sd[yd * n + sxu] as f64 - sd[yu * n + sxu] as f64;
                let gl = gx.hypot(gy);
                let gl = if gl == 0.0 || gl.is_nan() { 1.0 } else { gl };
                gx /= gl;
                gy /= gl;
                let w = 0.7 * (1.0 - dd / 2.0);
                nx += w * (-gx - nx);
                ny += w * (-gy - ny);
                nz += w * (0.0 - nz);
                len = (nx * nx + ny * ny + nz * nz).sqrt();
                if len == 0.0 || len.is_nan() {
                    len = 1.0;
                }
                nx /= len;
                ny /= len;
            }
            // Occlusion from the height field's horizons.
            let h0 = h[src] as f64;
            let mut occ = 0f64;
            for d in 0..8 {
                let mut m = 0f64;
                for &r in steps {
                    let qx = (sx + DX[d] * r).clamp(0, last) as usize;
                    let qy = (sy + DY[d] * r).clamp(0, last) as usize;
                    let t = (h[qy * n + qx] as f64 - h0) / (r as f64 * u * dl[d]);
                    if t > m {
                        m = t;
                    }
                }
                occ += m / (1.0 + m * m).sqrt();
            }
            let e = 1.0 - (dd / 3.0).min(1.0);
            let edge = 1.0 - 0.2 * e * e;
            let ao_lin = (1.0 - 0.9 * occ / 8.0).powf(1.5) * edge;
            ao[i] = round(255.0 * ao_lin.powf(1.0 / 2.2)).max(1.0) as u8;
            let fx = (nx * 0.5 + 0.5) * (M - 1) as f64;
            let fy = (ny * 0.5 + 0.5) * (M - 1) as f64;
            let cx = (fx as i64).clamp(0, M as i64 - 2) as usize;
            let cy = (fy as i64).clamp(0, M as i64 - 2) as usize;
            i00[i] = (cy * M + cx) as u16;
            wx[i] = round(255.0 * (fx - cx as f64).clamp(0.0, 1.0)) as u8;
            wy[i] = round(255.0 * (fy - cy as f64).clamp(0.0, 1.0)) as u8;
        }
    }
    Form { i00, wx, wy, ao, sd, h }
}

/// A field on a form's grid read at any point, bilinear.
fn bilerp(f: &[f32], n: usize, x: f64, y: f64) -> f64 {
    let last = (n - 1) as f64;
    let fx = x.max(0.0).min(last);
    let fy = y.max(0.0).min(last);
    let x0 = (fx as usize).min(n - 2);
    let y0 = (fy as usize).min(n - 2);
    let (tx, ty) = (fx - x0 as f64, fy - y0 as f64);
    let i = y0 * n + x0;
    (f[i] as f64 * (1.0 - tx) + f[i + 1] as f64 * tx) * (1.0 - ty) + (f[i + n] as f64 * (1.0 - tx) + f[i + n + 1] as f64 * tx) * ty
}

/// A form's outline as a mask r pixels a side, soft at its edge: white,
/// premultiplied, as a surface keeps it.
pub fn soft_mask(sd: &[f32], n: usize, r: usize) -> Vec<u8> {
    let px = r as f64 / SPAN;
    let mut out = vec![0u8; r * r * 4];
    for y in 0..r {
        for x in 0..r {
            let d = bilerp(sd, n, (((x as f64 + 0.5) / px) / SPAN) * n as f64 - 0.5, (((y as f64 + 0.5) / px) / SPAN) * n as f64 - 0.5);
            let t = (d + 0.2) / 0.6;
            let a = if t >= 1.0 {
                255
            } else if t <= 0.0 {
                0
            } else {
                round(255.0 * t * t * (3.0 - 2.0 * t)) as u8
            };
            let k = (y * r + x) * 4;
            out[k] = a;
            out[k + 1] = a;
            out[k + 2] = a;
            out[k + 3] = a;
        }
    }
    out
}

/// What a Uint8ClampedArray keeps of a number.
fn clamped(v: f64) -> u8 {
    if v.is_nan() {
        return 0;
    }
    v.clamp(0.0, 255.0).round_ties_even() as u8
}

/// A form's texels shaded from a matcap (64 × 64 × rgb), its occlusion
/// through ao_mul, with the fabric's lift where given (its own occlusion
/// and gain): straight RGBA, n × n.
#[allow(clippy::too_many_arguments)]
pub fn shade(n: usize, i00: &[u16], wx: &[u8], wy: &[u8], ao: &[u8], sd: &[f32], mc: &[f32], ao_mul: &[f32], lift: Option<(&[u8], &[f32])>) -> Vec<u8> {
    let r = M * 3;
    let mut px = vec![0u8; n * n * 4];
    for i in 0..n * n {
        let k = i * 4;
        let a = ao[i];
        if a == 0 {
            continue;
        }
        let mut m = match lift {
            Some((lao, lk)) => ao_mul[lao[i] as usize] as f64 * lk[i] as f64,
            None => ao_mul[a as usize] as f64,
        };
        let b = i00[i] as usize * 3;
        let x = wx[i] as f64 * (1.0 / 255.0);
        let y = wy[i] as f64 * (1.0 / 255.0);
        let at = |j: usize| mc[j] as f64;
        if lift.is_some() {
            // The occlusion hides the room's light, not the key's: where the matcap is lit by the key it takes less of it.
            let g = (at(b + 1) * (1.0 - x) + at(b + 4) * x) * (1.0 - y) + (at(b + r + 1) * (1.0 - x) + at(b + r + 4) * x) * y;
            m = 1.0 - (1.0 - m) * (1.1 - 0.75 * (g / 235.0).min(1.0));
        }
        let (w00, w10, w01, w11) = ((1.0 - x) * (1.0 - y) * m, x * (1.0 - y) * m, (1.0 - x) * y * m, x * y * m);
        px[k] = clamped(at(b) * w00 + at(b + 3) * w10 + at(b + r) * w01 + at(b + r + 3) * w11);
        px[k + 1] = clamped(at(b + 1) * w00 + at(b + 4) * w10 + at(b + r + 1) * w01 + at(b + r + 4) * w11);
        px[k + 2] = clamped(at(b + 2) * w00 + at(b + 5) * w10 + at(b + r + 2) * w01 + at(b + r + 5) * w11);
        let t = sd[i] as f64 / FRONT_FADE;
        px[k + 3] = if t >= 1.0 {
            255
        } else if t <= 0.0 {
            0
        } else {
            round(255.0 * t * t * (3.0 - 2.0 * t)) as u8
        };
    }
    px
}
