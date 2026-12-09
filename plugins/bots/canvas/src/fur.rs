//! bot-avatars' plush pile (plastic.ts' furJob), in Rust: the same bake,
//! step for step — its locks, fleece, strands, hairs, fringe, tufts and
//! halo — onto surfaces of this canvas, which the renderer then draws as
//! it would its own. The plugin's QuickJS took five seconds a pile; this
//! takes a few milliseconds. Kept to the original's arithmetic as far as
//! Rust allows: its random draws in the same order, its Float32Arrays as
//! f32, JS's rounding and integer wrapping, so the pile is the same pile.

use crate::par;
#[cfg(test)]
use tiny_skia::PathBuilder;
use tiny_skia::{LineJoin, Transform};

const PAD: f64 = 3.0;
const SPAN: f64 = 100.0 + 2.0 * PAD;
const FILM_M: f64 = 20.0;
const FILM_SPAN: f64 = SPAN + 2.0 * FILM_M;
const LOCK_COVER: f64 = 3.2;
const LOCK_DENSE: f64 = 1.0 / 2.56;
const LOCK_PART: f64 = 0.6;
const PILE_AMB: f64 = 0.07;
const PILE_FILL: f64 = 0.14;
const PILE_WRAP: f64 = 0.3;
const PILE_SHADOW: f64 = 0.6;
const PILE_AO: f64 = 0.35;
const PILE_ROOT: f64 = 0.3;
const PILE_KK: f64 = 0.3;
const PILE_GAIN: f64 = 1.26;
const PILE_LIFT: f64 = 1.6;
const PILE_BIAS: f64 = 0.045;
const PILE_STAND: f64 = 0.5;
const PILE_CREASE: f64 = 0.22;
const GAP_REF: f64 = 0.36;
const PILE_LIT: f64 = 1.1;
const TIP_TOP: f64 = 1.625;
const STRAND_TAPER: f64 = 0.5;
const STRAND_RISE: f64 = 0.9;
const STRAND_SHORT: f64 = 0.7;
const STRAND_CAST_H: f64 = 0.15;
const STRAND_CAST: f64 = 1.3;
const HALO_A: f64 = 0.8;
const HALO_STREAK: f64 = 0.3;
const HALO_HAIR: f64 = 0.8;
const HALO_LIFT: f64 = 0.7;
const HALO_CORE: f64 = 1.2;
const FUR_MID: f64 = 128.0;
const POW_N: usize = 1024;

fn lock_taper() -> f64 {
    1.0 / ((2.0 / 3.0) * (1.0f64 / 3.0).sqrt())
}

/// JS's Math.round: halves up.
fn jround(v: f64) -> f64 {
    (v + 0.5).floor()
}

/// x^e for x in [0, 2], from a table: the pile's lighting takes two powers at each of its hundreds of thousands of pixels, and a power is a library call in WebAssembly, the most of its time.
struct Pow {
    t: Vec<f64>,
}
impl Pow {
    const N: usize = 4096;
    fn new(e: f64) -> Pow {
        Pow { t: (0..=Pow::N + 1).map(|i| (2.0 * i as f64 / Pow::N as f64).powf(e)).collect() }
    }
    #[inline(always)]
    fn at(&self, x: f64) -> f64 {
        let f = (x.clamp(0.0, 2.0) * (Pow::N as f64 / 2.0)).min(Pow::N as f64);
        let i = f as usize;
        let u = f - i as f64;
        self.t[i] + (self.t[i + 1] - self.t[i]) * u
    }
}

/// cos and sin of a small angle (under one), by their series to the eighth: closer than a byte holds, without the library's calls.
#[inline(always)]
fn cos_sin(a: f64) -> (f64, f64) {
    let a2 = a * a;
    let c = 1.0 - a2 / 2.0 * (1.0 - a2 / 12.0 * (1.0 - a2 / 30.0 * (1.0 - a2 / 56.0)));
    let s = a * (1.0 - a2 / 6.0 * (1.0 - a2 / 20.0 * (1.0 - a2 / 42.0 * (1.0 - a2 / 72.0))));
    (c, s)
}

fn smooth(a: f64, b: f64, v: f64) -> f64 {
    let t = if v <= a { 0.0 } else if v >= b { 1.0 } else { (v - a) / (b - a) };
    t * t * (3.0 - 2.0 * t)
}

fn norm3(v: [f64; 3]) -> [f64; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let l = if l > 0.0 { l } else { 1.0 };
    [v[0] / l, v[1] / l, v[2] / l]
}

fn hypot3(a: f64, b: f64, c: f64) -> f64 {
    (a * a + b * b + c * c).sqrt()
}

fn hash2(x: f64, y: f64) -> f64 {
    let h = ((x as i64).wrapping_mul(374761393).wrapping_add((y as i64).wrapping_mul(668265263))) as i32;
    let h = (h ^ ((h as u32) >> 13) as i32).wrapping_mul(1274126177);
    ((h ^ ((h as u32) >> 16) as i32) as u32) as f64 / 4294967296.0
}

fn hash3(x: f64, y: f64, z: f64) -> f64 {
    let h = ((x as i64).wrapping_mul(374761393).wrapping_add((y as i64).wrapping_mul(668265263)).wrapping_add((z as i64).wrapping_mul(1274126177))) as i32;
    let h = (h ^ ((h as u32) >> 13) as i32).wrapping_mul(1274126177);
    ((h ^ ((h as u32) >> 16) as i32) as u32) as f64 / 4294967296.0
}

#[derive(Clone, Copy)]
struct Rng(i32);
impl Rng {
    /// The one k draws on: its state only steps, so any draw's is found at once.
    fn ahead(&self, k: usize) -> Rng {
        Rng(self.0.wrapping_add((0x6d2b79f5u32 as i32).wrapping_mul(k as i32)))
    }
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5u32 as i32);
        let a = self.0;
        let mut t = (a ^ ((a as u32) >> 15) as i32).wrapping_mul(1 | a);
        t = (t.wrapping_add((t ^ ((t as u32) >> 7) as i32).wrapping_mul(61 | t))) ^ t;
        ((t ^ ((t as u32) >> 14) as i32) as u32) as f64 / 4294967296.0
    }
}

struct Noise {
    scale: f64,
    seed: f64,
}
impl Noise {
    fn at(&self, x: f64, y: f64) -> f64 {
        let fx = x / self.scale;
        let fy = y / self.scale;
        let x0 = fx.floor();
        let y0 = fy.floor();
        let tx = fx - x0;
        let ty = fy - y0;
        let sx = tx * tx * (3.0 - 2.0 * tx);
        let sy = ty * ty * (3.0 - 2.0 * ty);
        let h = |i: f64, j: f64| hash2(i + self.seed * 131.0, j - self.seed * 71.0);
        let a = h(x0, y0);
        let b = h(x0 + 1.0, y0);
        let c = h(x0, y0 + 1.0);
        let d = h(x0 + 1.0, y0 + 1.0);
        (a + (b - a) * sx) * (1.0 - sy) + (c + (d - c) * sx) * sy
    }
    fn at3(&self, x: f64, y: f64, z: f64) -> f64 {
        let fx = x / self.scale;
        let fy = y / self.scale;
        let fz = z / self.scale;
        let (x0, y0, z0) = (fx.floor(), fy.floor(), fz.floor());
        let (tx, ty, tz) = (fx - x0, fy - y0, fz - z0);
        let sx = tx * tx * (3.0 - 2.0 * tx);
        let sy = ty * ty * (3.0 - 2.0 * ty);
        let sz = tz * tz * (3.0 - 2.0 * tz);
        let h = |i: f64, j: f64, k: f64| hash3(i + self.seed * 131.0, j - self.seed * 71.0, k + self.seed * 17.0);
        let lerp = |a: f64, b: f64, t: f64| a + (b - a) * t;
        let c00 = lerp(h(x0, y0, z0), h(x0 + 1.0, y0, z0), sx);
        let c10 = lerp(h(x0, y0 + 1.0, z0), h(x0 + 1.0, y0 + 1.0, z0), sx);
        let c01 = lerp(h(x0, y0, z0 + 1.0), h(x0 + 1.0, y0, z0 + 1.0), sx);
        let c11 = lerp(h(x0, y0 + 1.0, z0 + 1.0), h(x0 + 1.0, y0 + 1.0, z0 + 1.0), sx);
        lerp(lerp(c00, c10, sy), lerp(c01, c11, sy), sz)
    }
}

fn bilerp(f: &[f32], n: usize, x: f64, y: f64) -> f64 {
    let last = (n - 1) as f64;
    let fx = x.max(0.0).min(last);
    let fy = y.max(0.0).min(last);
    let x0 = (fx.trunc()).min(last - 1.0);
    let y0 = (fy.trunc()).min(last - 1.0);
    let tx = fx - x0;
    let ty = fy - y0;
    let i = y0 as usize * n + x0 as usize;
    (f[i] as f64 * (1.0 - tx) + f[i + 1] as f64 * tx) * (1.0 - ty) + (f[i + n] as f64 * (1.0 - tx) + f[i + n + 1] as f64 * tx) * ty
}

fn pow_lut(e: f64) -> Vec<f32> {
    (0..=POW_N).map(|i| (i as f64 / POW_N as f64).powf(e) as f32).collect()
}

/// A path of moves, lines and quadratics, as a Path2D is built.
/// A path of hairs: its segments, flattened (curves into short lines),
/// which strokes() lays itself: a hair is a pixel wide, and tiny-skia's
/// stroker and rasterizer took most of a pile's bake on tens of thousands
/// of them.
#[derive(Default)]
struct P {
    /// Each segment's ends.
    segs: Vec<[f32; 4]>,
    at: Option<(f32, f32)>,
    /// The path as it was given, curves and all: what tiny-skia would stroke (the tests compare).
    #[cfg(test)]
    b: PathBuilder,
}
impl P {
    fn mv(&mut self, x: f64, y: f64) {
        self.at = Some((x as f32, y as f32));
        #[cfg(test)]
        self.b.move_to(x as f32, y as f32);
    }
    fn ln(&mut self, x: f64, y: f64) {
        let (x, y) = (x as f32, y as f32);
        if let Some((ax, ay)) = self.at {
            self.segs.push([ax, ay, x, y]);
        }
        self.at = Some((x, y));
        #[cfg(test)]
        self.b.line_to(x, y);
    }
    fn qd(&mut self, a: f64, b: f64, x: f64, y: f64) {
        #[cfg(test)]
        self.b.quad_to(a as f32, b as f32, x as f32, y as f32);
        let Some((ax, ay)) = self.at else {
            self.at = Some((x as f32, y as f32));
            return;
        };
        let (bx, by, cx, cy) = (a as f32, b as f32, x as f32, y as f32);
        // Short lines along it, about a pixel and a half each.
        let len = ((bx - ax).hypot(by - ay) + (cx - bx).hypot(cy - by)).max(0.0);
        let n = ((len / 1.5).ceil() as usize).clamp(1, 16);
        let (mut px, mut py) = (ax, ay);
        for i in 1..=n {
            let t = i as f32 / n as f32;
            let u = 1.0 - t;
            let (qx, qy) = (u * u * ax + 2.0 * u * t * bx + t * t * cx, u * u * ay + 2.0 * u * t * by + t * t * cy);
            self.segs.push([px, py, qx, qy]);
            (px, py) = (qx, qy);
        }
        self.at = Some((cx, cy));
    }
}

impl P {
    /// o's segments after this one's, as if laid here after these.
    fn append(&mut self, o: P) {
        self.segs.extend_from_slice(&o.segs);
        if o.at.is_some() {
            self.at = o.at;
        }
        #[cfg(test)]
        if let Some(p) = o.b.finish() {
            self.b.push_path(&p);
        }
    }
}

/// m paths laid by f over 0..n: by chunks on the module's threads, each
/// into paths of its own, then each path's chunks joined in order: as one
/// pass over 0..n in order lays them.
fn in_chunks(n: usize, m: usize, f: &(dyn Fn(std::ops::Range<usize>, &mut [P]) + Sync)) -> Vec<P> {
    const CHUNK: usize = 256;
    let k = n.div_ceil(CHUNK).max(1);
    let mut parts: Vec<Vec<P>> = (0..k).map(|_| (0..m).map(|_| P::default()).collect()).collect();
    let out = par::Out::new(&mut parts);
    par::each(k, &|c| f(c * CHUNK..((c + 1) * CHUNK).min(n), unsafe { out.at(c) }));
    let mut all: Vec<P> = (0..m).map(|_| P::default()).collect();
    for (j, p) in all.iter_mut().enumerate() {
        p.segs.reserve_exact(parts.iter().map(|c| c[j].segs.len()).sum());
    }
    for chunk in parts {
        for (p, c) in all.iter_mut().zip(chunk) {
            p.append(c);
        }
    }
    all
}

/// How much of a pixel a line w wide covers, its middle d from the pixel's: the overlap of a pixel's width with the line's, across it.
#[inline(always)]
fn across(d: f32, hw: f32) -> f32 {
    ((d + hw).min(0.5) - (d - hw).max(-0.5)).max(0.0)
}

/// The coverage of a path's hairs onto mask (the surface's size, w × h), as tiny-skia strokes them: a line a pixel wide or more as one shape, its round-ended segments' union (each pixel the most any covers it); a thinner one as a hairline, each segment a pixel wide at width of its alpha, laid one over another where they cross, butt-ended. The box it was drawn in, or None.
/// Only its rows rows are laid: mask holds those alone, from its first.
#[allow(clippy::too_many_arguments)]
fn lay(mask: &mut [u8], touched: &mut Vec<u32>, w: usize, h: usize, rows: std::ops::Range<usize>, p: &P, ts: Transform, width: f32, alpha: f32) -> Option<(usize, usize, usize, usize)> {
    let base = rows.start * w;
    let hairline = width < 1.0;
    let hw = if hairline { 0.5 } else { width * 0.5 };
    // A hairline's segments are each blended at the stroke's alpha, one over another: the mask holds what they come to, alpha and all.
    let gain = if hairline { width.max(0.0) * alpha.clamp(0.0, 1.0) } else { 1.0 };
    let reach = hw + 1.0;
    let (mut x0, mut y0, mut x1, mut y1) = (usize::MAX, usize::MAX, 0, 0);
    let n = p.segs.len();
    for (k, s) in p.segs.iter().enumerate() {
        // A hairline's ends go half a pixel past its first and last points, as Skia's caps it.
        let first = k == 0 || p.segs[k - 1][2] != s[0] || p.segs[k - 1][3] != s[1];
        let last = k + 1 == n || p.segs[k + 1][0] != s[2] || p.segs[k + 1][1] != s[3];
        let (ax, ay) = (s[0] + ts.tx, s[1] + ts.ty);
        let (bx, by) = (s[2] + ts.tx, s[3] + ts.ty);
        let (dx, dy) = (bx - ax, by - ay);
        let l2 = dx * dx + dy * dy;
        let inv = if l2 > 1e-12 { 1.0 / l2 } else { 0.0 };
        let lx0 = ((ax.min(bx) - reach).floor().max(0.0) as usize).min(w);
        let ly0 = ((ay.min(by) - reach).floor().max(0.0) as usize).min(h).max(rows.start);
        let lx1 = ((ax.max(bx) + reach).ceil().max(0.0) as usize).min(w);
        let ly1 = ((ay.max(by) + reach).ceil().max(0.0) as usize).min(h).min(rows.end);
        if lx0 >= lx1 || ly0 >= ly1 {
            continue;
        }
        x0 = x0.min(lx0);
        y0 = y0.min(ly0);
        x1 = x1.max(lx1);
        y1 = y1.max(ly1);
        if hairline {
            // As Skia lays a hairline: a column (or row) at a time along its longer way, split between the two pixels across it nearest the line, butt-ended, the next segment's start its own; half a pixel past its first and last points.
            let xmajor = dx.abs() >= dy.abs();
            let major = if xmajor { dx } else { dy };
            if major == 0.0 {
                continue;
            }
            let ext = 0.5 / major.abs();
            let (lo, hi) = (if first { -ext } else { 0.0 }, if last { 1.0 + ext } else { 1.0 });
            // The pixels along its longer way whose middles are at t in [lo, hi).
            let (a0, d0) = if xmajor { (ax, dx) } else { (ay, dy) };
            let (b0, e0) = if xmajor { (ay, dy) } else { (ax, dx) };
            let (ta, tb) = (a0 + lo * d0, a0 + hi * d0);
            let (m0, m1) = (ta.min(tb), ta.max(tb));
            let limit = if xmajor { w } else { h } as i64;
            let other = if xmajor { h } else { w } as i64;
            let mut m = ((m0 - 0.5).ceil() as i64).max(0);
            while m < limit && (m as f32 + 0.5) <= m1 {
                let t = (m as f32 + 0.5 - a0) / d0;
                m += 1;
                if t < lo || t >= hi {
                    continue;
                }
                let c0 = b0 + t * e0;
                let first_px = (c0 - 1.5).floor() as i64 + 1;
                for q in first_px..first_px + 2 {
                    if q < 0 || q >= other {
                        continue;
                    }
                    let d = (q as f32 + 0.5 - c0).abs();
                    if d >= 1.0 {
                        continue;
                    }
                    let c = ((1.0 - d) * gain * 255.0 + 0.5) as u32;
                    let (row, col) = if xmajor { (q as usize, (m - 1) as usize) } else { ((m - 1) as usize, q as usize) };
                    if !rows.contains(&row) {
                        continue;
                    }
                    let i = row * w + col;
                    let l = i - base;
                    if mask[l] == 0 {
                        touched.push(i as u32);
                    }
                    // Laid over what's there, as each is blended in turn.
                    mask[l] = (mask[l] as u32 + c - (mask[l] as u32 * c + 127) / 255).min(255) as u8;
                }
            }
            continue;
        }
        for y in ly0..ly1 {
            let py = y as f32 + 0.5 - ay;
            let row = &mut mask[y * w - base..(y + 1) * w - base];
            for x in lx0..lx1 {
                let px = x as f32 + 0.5 - ax;
                // The nearest point of the segment, and how far.
                let t = ((px * dx + py * dy) * inv).clamp(0.0, 1.0);
                let (ex, ey) = (px - t * dx, py - t * dy);
                let d = (ex * ex + ey * ey).sqrt();
                if d >= reach {
                    continue;
                }
                let c = (across(d, hw) * 255.0 + 0.5) as u8;
                if c > row[x] {
                    if row[x] == 0 {
                        touched.push((y * w + x) as u32);
                    }
                    row[x] = c;
                }
            }
        }
    }
    (x0 < x1 && y0 < y1).then_some((x0, y0, x1, y1))
}

/// The bake's large buffers, kept from one bake to the next rather than
/// made and let go each time: a module's memory only grows, and a pile's
/// megabytes of scratch let go between the pictures kept were holes the
/// next pictures didn't fit, so a drawing worker's memory kept growing.
static mut POOL_F32: Vec<Vec<f32>> = Vec::new();
static mut POOL_I32: Vec<Vec<i32>> = Vec::new();
/// A buffer of n, each v, from the pool (its largest that fits, or a new one).
fn take<T: Copy>(pool: *mut Vec<Vec<T>>, n: usize, v: T) -> Vec<T> {
    // Only on this module's one thread.
    let pool = unsafe { &mut *pool };
    let at = pool.iter().position(|b| b.capacity() >= n);
    let mut b = match at {
        Some(i) => pool.swap_remove(i),
        None => Vec::with_capacity(n),
    };
    b.clear();
    b.resize(n, v);
    b
}
/// A buffer back to its pool.
fn give<T>(pool: *mut Vec<Vec<T>>, b: Vec<T>) {
    unsafe { (*pool).push(b) };
}
fn f32s(n: usize, v: f32) -> Vec<f32> {
    take(std::ptr::addr_of_mut!(POOL_F32), n, v)
}
fn i32s(n: usize, v: i32) -> Vec<i32> {
    take(std::ptr::addr_of_mut!(POOL_I32), n, v)
}

/// What the strokes go on: a surface, the transform, and the line.
struct Pen {
    id: usize,
    ts: Transform,
    join: LineJoin,
}

/// Paths of hairs stroked in turn onto the pen's surface, each (the path,
/// its width, white or black, its alpha, over it or cut out of it) as
/// stroke_on strokes it, by bands of its rows on the module's threads.
fn strokes(pen: &Pen, list: &[(&P, f64, bool, f64, bool)]) {
    let c = crate::cv();
    let Some(Some(s)) = c.surfaces.get_mut(pen.id) else { return };
    let (w, h) = (s.width() as usize, s.height() as usize);
    let _ = pen.join;
    let data = par::Out::new(s.data_mut());
    const BANDS: usize = 8;
    let band = h.div_ceil(BANDS).max(1);
    par::each(h.div_ceil(band), &|b| {
        let rows = b * band..((b + 1) * band).min(h);
        let d = unsafe { data.slice(rows.start * w * 4, rows.len() * w * 4) };
        let (mut mask, mut touched) = (vec![0u8; rows.len() * w], Vec::new());
        for &(p, width, white, alpha, out) in list {
            stroke_on(d, w, h, rows.clone(), &mut mask, &mut touched, pen.ts, p, width, white, alpha, out);
        }
    });
}

/// The same onto a surface's rows rows (w × h, data and mask those rows alone), through a mask clear, which it leaves clear.
#[allow(clippy::too_many_arguments)]
fn stroke_on(data: &mut [u8], w: usize, h: usize, rows: std::ops::Range<usize>, mask: &mut [u8], touched: &mut Vec<u32>, ts: Transform, p: &P, width: f64, white: bool, alpha: f64, out: bool) {
    touched.clear();
    let base = rows.start * w;
    if p.segs.is_empty() || lay(mask, touched, w, h, rows, p, ts, width as f32, alpha as f32).is_none() {
        return;
    }
    // A hairline's alpha is in its mask already.
    let a = if width < 1.0 { 255 } else { (alpha.clamp(0.0, 1.0) * 255.0 + 0.5) as u32 };
    let v = if white { 255u32 } else { 0 };
    for &i in touched.iter() {
        let i = i as usize - base;
        let cov = mask[i] as u32;
        mask[i] = 0;
        // The hair's alpha here, and the pixel's.
        let k = (a * cov + 127) / 255;
        let px = &mut data[i * 4..i * 4 + 4];
        if out {
            for ch in px.iter_mut() {
                *ch = ((*ch as u32 * (255 - k) + 127) / 255) as u8;
            }
        } else {
            let sv = (v * k + 127) / 255;
            for ch in 0..3 {
                px[ch] = (sv + (px[ch] as u32 * (255 - k) + 127) / 255).min(255) as u8;
            }
            px[3] = (k + (px[3] as u32 * (255 - k) + 127) / 255).min(255) as u8;
        }
    }
}

/// A surface's pixels, premultiplied, for bands of rows to write at once:
/// one made for the bake, all clear.
fn pixels(id: i32) -> par::Out<u8> {
    let c = crate::cv();
    par::Out::new(c.surfaces[id as usize].as_mut().expect("a surface of the bake's").data_mut())
}

fn byte(v: f64) -> u8 {
    jround(v).clamp(0.0, 255.0) as u8
}

pub struct Style {
    pub length: f64,
    pub density: f64,
    pub fuzz: f64,
    pub clumps: f64,
    pub curl: f64,
    pub gravity: f64,
}

/// The pile for a form (n×n, its signed distance sd and height h) at r
/// pixels, for a key at (lx, ly) on screen and the back light (bx, by),
/// the key front radians round to the front: its surfaces, as dark,
/// light, glint, back, back_soft, mask, haze, core.
#[allow(clippy::too_many_arguments)]
pub fn bake(n: usize, sd: &[f32], hf: &[f32], rr: usize, lx: f64, ly: f64, style: &Style, bxl: f64, byl: f64, front: f64) -> [i32; 8] {
    let r = rr as f64;
    let nf = n as f64;
    let px = r / SPAN;
    let at = |f: &[f32], x: f64, y: f64| bilerp(f, n, ((x + PAD) / SPAN) * nf - 0.5, ((y + PAD) / SPAN) * nf - 0.5);
    let sd_at = |x: f64, y: f64| at(sd, x, y);
    let o_ = PAD + FILM_M;
    let rb = jround((r * FILM_SPAN) / SPAN) as usize;
    let rbf = rb as f64;
    let surf = |w: usize| crate::surface(w as u32, w as u32);
    let (dc, lc, mc, gc, bc, sc2) = (surf(rb), surf(rb), surf(rr), surf(rb), surf(rb), surf(rb));
    let mut rand = Rng(((n * 7919 + 17) as u32) as i32);
    let lean = Noise { scale: 3.4, seed: 21.0 };
    let tone = Noise { scale: 22.0, seed: 9.0 };
    let swirl = Noise { scale: 13.0, seed: 57.0 };
    let (k_len, k_den, fuzz, clumps, curl, gravity) = (style.length, style.density, style.fuzz, style.clumps, style.curl, style.gravity);
    let ll = lx.hypot(ly);
    let ll = if ll > 0.0 { ll } else { 1.0 };
    let (lxx, lyy) = (lx / ll, ly / ll);
    let uf = [lxx, lyy, 0.0];
    let vf = [0.0, 0.0, 1.0];
    let df = [0.0, 1.0, 0.0];
    let k3 = {
        let (c, s) = (front.cos(), front.sin());
        norm3([uf[0] * c + vf[0] * s, uf[1] * c + vf[1] * s, uf[2] * c + vf[2] * s])
    };
    let b3 = {
        let k = [bxl, byl, 0.0];
        norm3([0.94 * k[0] - 0.34 * vf[0], 0.94 * k[1] - 0.34 * vf[1], 0.94 * k[2] - 0.34 * vf[2]])
    };
    let h3 = norm3([k3[0], k3[1], k3[2] + 1.0]);
    let f3 = norm3([-0.55 * uf[0] + 0.85 * vf[0] + 0.15 * df[0], -0.55 * uf[1] + 0.85 * vf[1] + 0.15 * df[1], -0.55 * uf[2] + 0.85 * vf[2] + 0.15 * df[2]]);

    let mut crown_y = 12.0;
    let mut y = -PAD;
    while y < 60.0 {
        if sd_at(50.0, y) > 0.5 {
            crown_y = y + 1.0;
            break;
        }
        y += 0.5;
    }
    crown_y -= 18.0;
    let crown_x = 50.0;
    let outward = |x: f64, y: f64| -> (f64, f64) {
        let e = 0.8;
        let ox = sd_at(x - e, y) - sd_at(x + e, y);
        let oy = sd_at(x, y - e) - sd_at(x, y + e);
        let ol = ox.hypot(oy);
        let ol = if ol > 0.0 { ol } else { 1.0 };
        (ox / ol, oy / ol)
    };
    let flow = |x: f64, y: f64| -> (f64, f64) {
        let mut rx = x - crown_x;
        let mut ry = y - crown_y;
        let rl = rx.hypot(ry);
        let rl = if rl > 0.0 { rl } else { 1.0 };
        rx /= rl;
        ry /= rl;
        let fall = gravity * (1.0 - 0.6 * (-rl / 8.0).exp());
        let mut dx = rx * (1.0 - 0.8 * fall);
        let mut dy = ry * (1.0 - 0.8 * fall) + fall;
        let d0 = sd_at(x, y);
        if d0 < 5.0 {
            let (ox, oy) = outward(x, y);
            let up = (-oy).max(0.0);
            let ex = ox * (1.0 - gravity * up);
            let ey = oy * (1.0 - gravity * up) + 1.2 * gravity;
            let w = (1.0 - d0 / 5.0).min(1.0).max(0.0) * 0.75;
            dx = dx * (1.0 - w) + ex * w * 1.6;
            dy = dy * (1.0 - w) + ey * w * 1.6;
        }
        let a = (lean.at(x, y) - 0.5) * (0.5 + 1.6 * curl) + (swirl.at(x, y) - 0.5) * (0.6 + curl);
        let (ca, sa) = (a.cos(), a.sin());
        let qx = dx * ca - dy * sa;
        let qy = dx * sa + dy * ca;
        let m = qx.hypot(qy);
        let m = if m > 0.0 { m } else { 1.0 };
        (qx / m, qy / m)
    };
    let h_at = |x: f64, y: f64| at(hf, x, y);
    let slope_at = |x: f64, y: f64| -> (f64, f64, f64) {
        let e = 0.6;
        let gx = (h_at(x + e, y) - h_at(x - e, y)) / (2.0 * e);
        let gy = (h_at(x, y + e) - h_at(x, y - e)) / (2.0 * e);
        let m = gx.hypot(gy);
        (if m > 1e-6 { -gx / m } else { 0.0 }, if m > 1e-6 { -gy / m } else { 0.0 }, m / (1.0 + m * m).sqrt())
    };
    let pile_cos = PILE_STAND.cos();
    let pile_sin = PILE_STAND.sin();

    // 1. the flow on a coarse grid.
    const G: usize = 112;
    let gu = FILM_SPAN / G as f64;
    let mut flow_x = vec![0f32; G * G];
    let mut flow_y = vec![0f32; G * G];
    let mut tilt_g = vec![0f32; G * G];
    let mut n_xg = vec![0f32; G * G];
    let mut n_yg = vec![0f32; G * G];
    let mut n_zg = vec![0f32; G * G];
    let mut on_g = vec![0f32; G * G];
    let mut pf_x = vec![0f32; G * G];
    let mut pf_y = vec![0f32; G * G];
    let mut fore_g = vec![0f32; G * G];
    let mut h_g = vec![0f32; G * G];
    let mut crease_g = vec![0f32; G * G];
    let mut tone_g = vec![0f32; G * G];
    // By bands of rows, on the module's threads.
    let grids = [&mut flow_x, &mut flow_y, &mut tilt_g, &mut n_xg, &mut n_yg, &mut n_zg, &mut on_g, &mut pf_x, &mut pf_y, &mut fore_g, &mut h_g, &mut tone_g].map(|g| par::Out::new(g));
    par::rows(G, 1, &|js| {
    // This band's rows of each.
    let (j0, n) = (js.start, js.len() * G);
    let [flow_x, flow_y, tilt_g, n_xg, n_yg, n_zg, on_g, pf_x, pf_y, fore_g, h_g, tone_g] = grids.each_ref().map(|g| unsafe { g.slice(j0 * G, n) });
    for j in js {
        for x in 0..G {
            let i = (j - j0) * G + x;
            let xx = (x as f64 + 0.5) * gu - o_;
            let yy = (j as f64 + 0.5) * gu - o_;
            let (mut fx, mut fy) = flow(xx, yy);
            let (dx, dy, tilt_s) = slope_at(xx, yy);
            let w = tilt_s * (0.25 + 0.5 * (1.0 - gravity)) * (1.0 - gravity * (-dy).max(0.0));
            fx = fx * (1.0 - w) + dx * w;
            fy = fy * (1.0 - w) + (dy + 0.35 * gravity) * w;
            let fl = fx.hypot(fy);
            let fl = if fl > 0.0 { fl } else { 1.0 };
            fx /= fl;
            fy /= fl;
            flow_x[i] = fx as f32;
            flow_y[i] = fy as f32;
            tilt_g[i] = tilt_s as f32;
            let mut nx = dx * tilt_s;
            let mut ny = dy * tilt_s;
            let mut nz = (1.0 - tilt_s * tilt_s).max(0.0).sqrt();
            let d0 = sd_at(xx, yy);
            if d0 < 2.0 {
                let (ox, oy) = outward(xx, yy);
                let w = if d0 >= 0.0 { 0.7 * (1.0 - d0 / 2.0) } else { (0.7 - 0.2 * d0).min(1.0) };
                nx += w * (ox - nx);
                ny += w * (oy - ny);
                nz -= w * nz;
                let nl = hypot3(nx, ny, nz);
                let nl = if nl > 0.0 { nl } else { 1.0 };
                nx /= nl;
                ny /= nl;
                nz /= nl;
            }
            n_xg[i] = nx as f32;
            n_yg[i] = ny as f32;
            n_zg[i] = nz as f32;
            on_g[i] = smooth(-3.5, -1.5, d0) as f32;
            tone_g[i] = tone.at(xx, yy) as f32;
            h_g[i] = if d0 > 0.0 { h_at(xx, yy) as f32 } else { 0.0 };
            let s = (nx * nx + ny * ny).sqrt();
            let gx = if s > 1e-4 { nx / s } else { 0.0 };
            let gy = if s > 1e-4 { ny / s } else { 0.0 };
            let a = fx * gx + fy * gy;
            let k = (1.0 - nz.max(0.0)) * a;
            let mut qx = pile_cos * (fx - k * gx) + pile_sin * s * gx;
            let mut qy = pile_cos * (fy - k * gy) + pile_sin * s * gy;
            let att = smooth(-0.5, 1.5, d0);
            qx = fx + (qx - fx) * att;
            qy = fy + (qy - fy) * att;
            let ql = (qx * qx + qy * qy).sqrt();
            let ql = if ql > 0.0 { ql } else { 1.0 };
            pf_x[i] = (qx / ql) as f32;
            pf_y[i] = (qy / ql) as f32;
            fore_g[i] = (1.0 + (ql.min(1.0) - 1.0) * att) as f32;
        }
    }
    });
    {
        let mut tmp = vec![0f32; G * G];
        let mut avg = h_g.clone();
        for _ in 0..3 {
            for y in 0..G {
                for x in 0..G {
                    let mut acc = 0.0f64;
                    for t in -2i32..=2 {
                        acc += avg[y * G + (x as i32 + t).clamp(0, G as i32 - 1) as usize] as f64;
                    }
                    tmp[y * G + x] = (acc / 5.0) as f32;
                }
            }
            for y in 0..G {
                for x in 0..G {
                    let mut acc = 0.0f64;
                    for t in -2i32..=2 {
                        acc += tmp[(y as i32 + t).clamp(0, G as i32 - 1) as usize * G + x] as f64;
                    }
                    avg[y * G + x] = (acc / 5.0) as f32;
                }
            }
        }
        for j in 0..G {
            for x in 0..G {
                let i = j * G + x;
                let inside = smooth(0.2, 2.0, sd_at((x as f64 + 0.5) * gu - o_, (j as f64 + 0.5) * gu - o_));
                let valley = smooth(0.3, 3.5, avg[i] as f64 - h_g[i] as f64) * inside;
                let under = smooth(0.15, 0.85, n_yg[i] as f64) * (1.0 - n_zg[i] as f64);
                crease_g[i] = ((valley + 0.45 * under).min(1.0) * on_g[i] as f64) as f32;
            }
        }
    }
    let grid_at = |f: &[f32], x: f64, y: f64| bilerp(f, G, (x + o_) / gu - 0.5, (y + o_) / gu - 0.5);
    let dir_at = |x: f64, y: f64| -> (f64, f64) {
        let ux = grid_at(&pf_x, x, y);
        let uy = grid_at(&pf_y, x, y);
        let ul = (ux * ux + uy * uy).sqrt();
        if ul > 1e-4 {
            (ux / ul, uy / ul)
        } else {
            (0.0, 1.0)
        }
    };
    let free_dir_at = |x: f64, y: f64| -> (f64, f64) {
        let ux = grid_at(&flow_x, x, y);
        let uy = grid_at(&flow_y, x, y);
        let ul = (ux * ux + uy * uy).sqrt();
        if ul > 1e-4 {
            (ux / ul, uy / ul)
        } else {
            (0.0, 1.0)
        }
    };

    // 2. the locks.
    let rl = rb >> 1;
    let rlf = rl as f64;
    let pl = rlf / FILM_SPAN;
    let mut lock = vec![0f32; rl * rl];
    let mut lock_lit = vec![0f32; rl * rl];
    let bump = Noise { scale: 0.7 + 0.35 * k_len, seed: 61.0 };
    let swell = Noise { scale: 2.2 + 0.6 * k_len, seed: 67.0 };
    let tuft_k = (0.2 + 0.5 * fuzz) * k_len.min(1.8);
    let lock_w = 0.8 + 0.45 * k_len;
    let lock_wd = lock_w * (0.65 + 0.4 * clumps);
    let lock_ld = 1.5 + 1.6 * k_len;
    let h_max = 0.32 * lock_wd * (0.15 + 0.85 * clumps);
    let mut pile_h = f32s(rb * rb, (-0.25 * h_max) as f32);
    let mut own = i32s(rb * rb, -1);
    const LP: usize = 16;
    let cell = ((0.6 * lock_wd * lock_ld) / LOCK_COVER / LOCK_DENSE).sqrt();
    let gn = (FILM_SPAN / cell).ceil() as usize;
    let mut locks = vec![0f32; gn * gn * LP];
    let mut n_locks = 0usize;
    let stand0 = 0.45 - 0.2 * gravity;
    let tuft_n = Noise { scale: 1.6 * lock_ld, seed: 79.0 };
    let size_n = Noise { scale: 9.0, seed: 73.0 };
    let tuft_h = 1.5 * h_max * (0.25 + clumps);
    // Each cell's lock, if it makes one, by bands of the grid's rows on the
    // module's threads: a cell takes nine draws whatever it makes, so its
    // own are found at once. Then those made, in the cells' order.
    let mut taken = vec![false; gn * gn];
    {
        let (locks_o, taken_o) = (par::Out::new(&mut locks), par::Out::new(&mut taken));
        let from = rand;
        par::rows(gn, 1, &|gys| {
            for gy in gys {
                for gx in 0..gn {
                    let mut rand = from.ahead(9 * (gy * gn + gx));
                    let xx = (gx as f64 + rand.next()) * cell - o_;
                    let yy = (gy as f64 + rand.next()) * cell - o_;
                    let (r1, r2, r3, r4, r5, r6, r7) = (rand.next(), rand.next(), rand.next(), rand.next(), rand.next(), rand.next(), rand.next());
                    let mut nx = grid_at(&n_xg, xx, yy);
                    let mut ny = grid_at(&n_yg, xx, yy);
                    let mut nz = grid_at(&n_zg, xx, yy);
                    let nl = hypot3(nx, ny, nz);
                    let nl = if nl > 0.0 { nl } else { 1.0 };
                    nx /= nl;
                    ny /= nl;
                    nz /= nl;
                    let (fx, fy) = free_dir_at(xx, yy);
                    let ja = (r1 - 0.5) * (0.2 + 0.45 * curl);
                    let (cj, sj) = (ja.cos(), ja.sin());
                    let ux = fx * cj - fy * sj;
                    let uy = fx * sj + fy * cj;
                    let a = ux * nx + uy * ny;
                    let (mut tx, mut ty, mut tz) = (ux - a * nx, uy - a * ny, -a * nz);
                    let mut tl = hypot3(tx, ty, tz);
                    if tl < 0.05 {
                        tx = nz * nx;
                        ty = nz * ny;
                        tz = nz * nz - 1.0;
                        tl = hypot3(tx, ty, tz);
                        if tl == 0.0 {
                            tl = 1.0;
                        }
                    }
                    tx /= tl;
                    ty /= tl;
                    tz /= tl;
                    let (mut bx, mut by, mut bz) = (ny * tz - nz * ty, nz * tx - nx * tz, nx * ty - ny * tx);
                    let st = stand0 + 0.2 * r2;
                    let (cs, sn) = (st.cos(), st.sin());
                    let grow = 0.8 + 0.45 * size_n.at(xx, yy);
                    let wd = lock_wd * grow * (0.8 + 0.4 * r3);
                    let ld = lock_ld * grow * (0.75 + 0.5 * r4);
                    let mut ax = (tx * cs + nx * sn) * ld * px;
                    let mut ay = (ty * cs + ny * sn) * ld * px;
                    let mut la = ax.hypot(ay);
                    if la < 1.5 {
                        ax = ux;
                        ay = uy;
                        la = 1.5;
                    } else {
                        ax /= la;
                        ay /= la;
                    }
                    let mut across = -bx * ay + by * ax;
                    if across < 0.0 {
                        bx = -bx;
                        by = -by;
                        bz = -bz;
                        across = -across;
                    }
                    let wa = (0.5 * wd * px * across.max(0.15)).max(0.6);
                    let seen = (la / (ld * px)) * (wa / (0.5 * wd * px));
                    let tn = tuft_n.at3(xx, yy, h_at(xx, yy));
                    if r5 > (LOCK_DENSE / LOCK_DENSE.max(seen)) * (1.0 - LOCK_PART * clumps * (1.0 - smooth(0.25, 0.65, tn))) {
                        continue;
                    }
                    let b = (gy * gn + gx) * LP;
                    unsafe { *taken_o.at(gy * gn + gx) = true };
                    let vals = [(xx + o_) * px, (yy + o_) * px, ax, ay, la, wa, 0.1 * h_max * r6 + tuft_h * tn, (r7 - 0.5) * 1.2 * curl, tx, ty, tz, bx, by, bz, ld, wd];
                    for (k, v) in vals.iter().enumerate() {
                        unsafe { *locks_o.at(b + k) = *v as f32 };
                    }
                }
            }
        });
    }
    rand = rand.ahead(9 * gn * gn);
    for c in 0..gn * gn {
        if taken[c] {
            locks.copy_within(c * LP..(c + 1) * LP, n_locks * LP);
            n_locks += 1;
        }
    }
    let lock_along = |s: f64| (if s < 0.25 { 4.0 * s } else { 1.0 }) * (1.0 - 0.5 * s);
    let taper = lock_taper();
    // By bands of rows, each its locks' rows in it: in the locks' order, as one pass would.
    let (pile_h_o, own_o) = (par::Out::new(&mut pile_h), par::Out::new(&mut own));
    let locks_ = &locks;
    // Each band's locks, in their order: those whose rows reach it, where each band looked at all of them.
    let band = rb.div_ceil((rb / 4).clamp(1, 64));
    let nb = rb.div_ceil(band);
    let mut bins: Vec<Vec<u32>> = (0..nb).map(|_| Vec::new()).collect();
    for k in 0..n_locks {
        let l = |i: usize| locks[k * LP + i] as f64;
        let (ox, oy, ax, ay, la, wa, bend) = (l(0), l(1), l(2), l(3), l(4), l(5), l(7));
        let ext = wa * (1.0 + bend.abs()) + 1.0;
        let ey = oy + ay * la;
        let _ = (ox, ax);
        let ya = (oy.min(ey) - ext).floor().max(0.0) as i64;
        let yb = ((oy.max(ey) + ext).ceil()).min(rbf - 1.0) as i64;
        if ya > yb {
            continue;
        }
        for bi in (ya as usize / band)..=((yb as usize / band).min(nb - 1)) {
            bins[bi].push(k as u32);
        }
    }
    let bins = &bins;
    par::each(nb, &|bi| {
    let ys = bi * band..((bi + 1) * band).min(rb);
    let locks = locks_;
    for &k in &bins[bi] {
        let k = k as usize;
        let b = k * LP;
        let l = |i: usize| locks[b + i] as f64;
        let (ox, oy, ax, ay, la, wa, z0, bend) = (l(0), l(1), l(2), l(3), l(4), l(5), l(6), l(7));
        let ext = wa * (1.0 + bend.abs()) + 1.0;
        let ex = ox + ax * la;
        let ey = oy + ay * la;
        let xa = (ox.min(ex) - ext).floor().max(0.0) as i64;
        let xb = ((ox.max(ex) + ext).ceil()).min(rbf - 1.0) as i64;
        let ya = ((oy.min(ey) - ext).floor().max(0.0) as i64).max(ys.start as i64);
        let yb = (((oy.max(ey) + ext).ceil()).min(rbf - 1.0) as i64).min(ys.end as i64 - 1);
        if ya > yb {
            continue;
        }
        let ila = 1.0 / la;
        let iwa = 1.0 / wa;
        // Along each row only where the lock can be: 0 < s < 1, and across it within ext of its axis (s and its distance across are linear in x).
        let across_max = wa * (taper * 0.385 + bend.abs()) + 1.0;
        for y in ya..=yb {
            let dy = y as f64 + 0.5 - oy;
            // s·la = dx·ax + dy·ay, c = dy·ax - dx·ay: each bounds dx.
            let (mut lo, mut hi) = (xa as f64 + 0.5 - ox, xb as f64 + 0.5 - ox);
            let mut bound = |k: f64, c0: f64, from: f64, to: f64| {
                // from < k·dx + c0 < to
                if k.abs() < 1e-9 {
                    if c0 <= from || c0 >= to {
                        hi = lo - 1.0;
                    }
                    return;
                }
                let (a, b) = ((from - c0) / k, (to - c0) / k);
                lo = lo.max(a.min(b));
                hi = hi.min(a.max(b));
            };
            bound(ax, dy * ay, 0.0, la);
            bound(-ay, dy * ax, -across_max, across_max);
            if hi < lo {
                continue;
            }
            let x0 = ((lo + ox - 0.5).floor().max(xa as f64)) as i64;
            let x1 = ((hi + ox - 0.5).ceil().min(xb as f64)) as i64;
            for x in x0..=x1 {
                let i = y as usize * rb + x as usize;
                let dx = x as f64 + 0.5 - ox;
                let s = (dx * ax + dy * ay) * ila;
                if s <= 0.0 || s >= 1.0 {
                    continue;
                }
                let w = taper * s.sqrt() * (1.0 - s);
                let v = (dy * ax - dx * ay) * iwa - bend * s * s;
                if v >= w || v <= -w {
                    continue;
                }
                let q = v / w;
                let h = z0 + h_max * lock_along(s) * (1.0 - q * q);
                let ph = unsafe { pile_h_o.at(i) };
                if h > *ph as f64 {
                    *ph = h as f32;
                    unsafe { *own_o.at(i) = k as i32 };
                }
            }
        }
    }
    });
    let mut pile_b = f32s(rb * rb, 0.0);
    let r_b = (jround(0.3 * lock_wd * px) as i64).max(1);
    // A box of half-width r along every row (stride 1) or column (stride
    // rb), each through its own copy: from src, or in place where it's
    // None. The lines in bands, on the module's threads.
    let boxes = |src: Option<&[f32]>, dst: &mut [f32], r: i64, stride: usize| {
        let d = par::Out::new(dst);
        let step = if stride == 1 { rb } else { 1 };
        let inv = 1.0 / (2 * r + 1) as f64;
        par::rows(rb, 1, &|ks| {
            let mut line = vec![0f32; rb];
            for k in ks {
                let o = k * step;
                for t in 0..rb {
                    line[t] = match src {
                        Some(s) => s[o + t * stride],
                        None => unsafe { *d.at(o + t * stride) },
                    };
                }
                let at = |t: i64| line[t.clamp(0, rb as i64 - 1) as usize] as f64;
                let mut acc = 0.0f64;
                for t in -r..=r {
                    acc += at(t);
                }
                for t in 0..rb as i64 {
                    unsafe { *d.at(o + t as usize * stride) = (acc * inv) as f32 };
                    acc += at(t + r + 1) - at(t - r);
                }
            }
        });
    };
    boxes(Some(&pile_h), &mut pile_b, r_b, 1);
    boxes(None, &mut pile_b, r_b, 1);
    for _ in 0..2 {
        boxes(None, &mut pile_b, r_b, rb);
    }
    boxes(None, &mut pile_h, 1, 1);
    boxes(None, &mut pile_h, 1, rb);

    // 3. the fleece.
    let mut white = f32s(rb * rb, 0.0);
    // The same tables every bake: made once.
    static POW16: std::sync::OnceLock<Pow> = std::sync::OnceLock::new();
    static POW085: std::sync::OnceLock<Pow> = std::sync::OnceLock::new();
    let (pow16, pow085) = (POW16.get_or_init(|| Pow::new(1.6)), POW085.get_or_init(|| Pow::new(0.85)));
    let fibre_light = |xx: f64, yy: f64, ux: f64, uy: f64, stand: f64, fib: &mut [f32; 11]| {
        let fx = ((xx + o_) / gu - 0.5).max(0.0).min((G - 1) as f64);
        let fy = ((yy + o_) / gu - 0.5).max(0.0).min((G - 1) as f64);
        let x0 = (fx.trunc()).min((G - 2) as f64);
        let y0 = (fy.trunc()).min((G - 2) as f64);
        let u = fx - x0;
        let v = fy - y0;
        let j = y0 as usize * G + x0 as usize;
        let (w00, w10, w01, w11) = ((1.0 - u) * (1.0 - v), u * (1.0 - v), (1.0 - u) * v, u * v);
        let read = |f: &[f32]| f[j] as f64 * w00 + f[j + 1] as f64 * w10 + f[j + G] as f64 * w01 + f[j + G + 1] as f64 * w11;
        let mut nx = read(&n_xg);
        let mut ny = read(&n_yg);
        let mut nz = read(&n_zg);
        let nn = (nx * nx + ny * ny + nz * nz).sqrt();
        let nn = if nn > 0.0 { nn } else { 1.0 };
        nx /= nn;
        ny /= nn;
        nz /= nn;
        let n_k = nx * k3[0] + ny * k3[1] + nz * k3[2];
        fib[4] = nx as f32;
        fib[5] = ny as f32;
        fib[6] = nz as f32;
        fib[7] = n_k as f32;
        fib[8] = read(&crease_g) as f32;
        let on = read(&on_g);
        fib[9] = on as f32;
        fib[10] = read(&tone_g) as f32;
        if on <= 0.0 {
            fib[0] = 0.0;
            fib[1] = 0.0;
            fib[3] = 0.0;
            fib[2] = 0.7;
            return;
        }
        let key = smooth(-0.2, 0.5, n_k);
        let along = ux * nx + uy * ny;
        let (mut tx, mut ty, mut tz) = (ux - along * nx, uy - along * ny, -along * nz);
        let tl = (tx * tx + ty * ty + tz * tz).sqrt();
        if tl > 1e-3 {
            tx /= tl;
            ty /= tl;
            tz /= tl;
        } else {
            tx = 0.0;
            ty = 0.0;
            tz = 1.0;
        }
        let (cs, sn) = cos_sin(stand);
        tx = tx * cs + nx * sn;
        ty = ty * cs + ny * sn;
        tz = tz * cs + nz * sn;
        let t_h = tx * h3[0] + ty * h3[1] + tz * h3[2];
        let n_h = nx * h3[0] + ny * h3[1] + nz * h3[2];
        let a1 = t_h - 0.12 * n_h;
        let a2 = t_h + 0.2 * n_h;
        let b1 = (1.0 - a1 * a1).max(0.0);
        let b2 = b1 * b1;
        let b4 = b2 * b2;
        let b8 = b4 * b4;
        let b16 = b8 * b8;
        let c1 = (1.0 - a2 * a2).max(0.0);
        let c2 = c1 * c1;
        let mut f0 = key * (0.85 * b16 * b16 * b4 + 0.15 * c2 * c2);
        fib[0] = f0 as f32;
        f0 = fib[0] as f64 * ((0.4 + 0.6 * (1.0 - smooth(0.35, 0.85, n_k))) * on);
        fib[0] = f0 as f32;
        let side = (1.0 - tz * tz).max(0.0).sqrt();
        let nb = nx * b3[0] + ny * b3[1] + nz * b3[2];
        fib[1] = (smooth(-0.3, 0.6, nb) * pow16.at(1.0 - nz) * (0.4 + 0.6 * side) * (1.0 - 0.6 * ny.max(0.0)) * on) as f32;
        fib[3] = (smooth(-0.5, 0.75, nb) * pow085.at(1.0 - nz) * (1.0 - 0.6 * ny.max(0.0)) * on) as f32;
        fib[2] = (key * on + 0.7 * (1.0 - on)) as f32;
    };
    let white_o = par::Out::new(&mut white);
    par::rows(rb, 1, &|ys| {
        for y in ys {
            let row = unsafe { white_o.slice(y * rb, rb) };
            for (x, v) in row.iter_mut().enumerate() {
                let h = hash2((x + 911) as f64, (y + 37) as f64);
                *v = (h * h * h) as f32;
            }
        }
    });
    let w_mean = 0.25f64;
    let w_sd = (1.0f64 / 7.0 - 1.0 / 16.0).sqrt();
    let strand_half = (jround((0.35 + 0.4 * k_len) * px) as i64).max(1) as usize;
    let mut strand_w: Vec<Vec<f32>> = Vec::new();
    let mut strand_mean = vec![0f32; 2 * strand_half + 1];
    let mut strand_sd = vec![0f32; 2 * strand_half + 1];
    for l in 0..=2 * strand_half {
        let mut w = vec![0f32; l + 1];
        let (mut m1, mut v2) = (0.0f64, 0.0f64);
        for t in 0..=l {
            let tau = if l > 0 { t as f64 / l as f64 } else { 0.0 };
            let p = if tau <= STRAND_SHORT { 1.0 } else { (1.0 - tau) / (1.0 - STRAND_SHORT) };
            w[t] = (1.0 - STRAND_TAPER * tau) as f32;
            let wt = w[t] as f64;
            m1 += wt * p * w_mean;
            v2 += wt * wt * (p / 7.0 - w_mean * w_mean * p * p);
        }
        strand_w.push(w);
        strand_mean[l] = m1 as f32;
        strand_sd[l] = v2.max(1e-6).sqrt() as f32;
    }
    let strand_k = 0.12 * (if rr >= 512 { 1.0 } else if rr >= 320 { 0.75 } else { 0.4 }) * (0.55 + 0.35 * k_den).min(1.4);
    let reach = (1.5 * lock_wd * px).max(1.0);
    let nsh = (jround(reach) as i64).clamp(1, 5) as usize;
    let mut sh_x = vec![0i32; nsh];
    let mut sh_y = vec![0i32; nsh];
    let mut sh_d = vec![0f32; nsh];
    for t in 0..nsh {
        let d = ((t + 1) as f64 / nsh as f64) * reach;
        sh_x[t] = jround(lxx * d) as i32;
        sh_y[t] = jround(lyy * d) as i32;
        sh_d[t] = ((sh_x[t] as f64).hypot(sh_y[t] as f64) / px) as f32;
    }
    static DIF: std::sync::OnceLock<Vec<f32>> = std::sync::OnceLock::new();
    static GAM: std::sync::OnceLock<Vec<f32>> = std::sync::OnceLock::new();
    let (dif_lut, gam_lut) = (DIF.get_or_init(|| pow_lut(1.35)), GAM.get_or_init(|| pow_lut(1.0 / 2.2)));
    let key_on = |nk: f64| {
        let q = (nk + PILE_WRAP) / (1.0 + PILE_WRAP);
        if q <= 0.0 {
            0.0
        } else if q >= 1.0 {
            1.0
        } else {
            dif_lut[(q * POW_N as f64) as usize] as f64
        }
    };
    let depth_k = if rr >= 512 { 1.0 } else if rr >= 320 { 0.8 } else { 0.55 };
    let lock_seen = |x: usize, y: usize, xx: f64, yy: f64, k: i32, seen: &mut [f32; 4]| {
        if k < 0 {
            let (ux, uy) = dir_at(xx, yy);
            seen[0] = ux as f32;
            seen[1] = uy as f32;
            seen[2] = 0.5;
            seen[3] = 0.0;
            return;
        }
        let b = k as usize * LP;
        let l = |i: usize| locks[b + i] as f64;
        let (ax, ay, la, wa, bend) = (l(2), l(3), l(4), l(5), l(7));
        let dx = x as f64 + 0.5 - l(0);
        let dy = y as f64 + 0.5 - l(1);
        let s = ((dx * ax + dy * ay) / la).max(0.005).min(0.995);
        let ss = s.sqrt();
        let w = taper * ss * (1.0 - s);
        let dw = taper * ((0.5 * (1.0 - s)) / ss - ss);
        let q = (((dy * ax - dx * ay) / wa - bend * s * s) / w).max(-1.0).min(1.0);
        let sl = (q * dw + 2.0 * bend * s).max(-1.2).min(1.2);
        let ux = la * ax - sl * wa * ay;
        let uy = la * ay + sl * wa * ax;
        let ul = (ux * ux + uy * uy).sqrt();
        let ul = if ul > 0.0 { ul } else { 1.0 };
        seen[0] = (ux / ul) as f32;
        seen[1] = (uy / ul) as f32;
        seen[2] = s as f32;
        seen[3] = (lock_along(s) * (1.0 - q * q)) as f32;
    };
    let mut strand_buf = f32s(rb * rb, 0.0);
    // Each pixel's place in its lock (lock_seen), found once for both passes over the pile.
    let mut seen_all = f32s(rb * rb * 4, 0.0);
    // Both passes by bands of rows, on the module's threads.
    let (seen_o, strand_o) = (par::Out::new(&mut seen_all), par::Out::new(&mut strand_buf));
    par::rows(rb, 1, &|ys| {
    let mut seen = [0f32; 4];
    for y in ys {
        let yy = (y as f64 + 0.5) / px - o_;
        for x in 0..rb {
            let i = y * rb + x;
            let xx = (x as f64 + 0.5) / px - o_;
            lock_seen(x, y, xx, yy, own[i], &mut seen);
            unsafe { seen_o.slice(i * 4, 4) }.copy_from_slice(&seen);
            let (ux, uy) = (seen[0] as f64, seen[1] as f64);
            let gx = ((xx + o_) / gu - 0.5).max(0.0).min((G - 1) as f64);
            let gy = ((yy + o_) / gu - 0.5).max(0.0).min((G - 1) as f64);
            let gx0 = gx.trunc().min((G - 2) as f64);
            let gy0 = gy.trunc().min((G - 2) as f64);
            let (gtx, gty) = (gx - gx0, gy - gy0);
            let gj = gy0 as usize * G + gx0 as usize;
            let bl = |f: &[f32]| (f[gj] as f64 * (1.0 - gtx) + f[gj + 1] as f64 * gtx) * (1.0 - gty) + (f[gj + G] as f64 * (1.0 - gtx) + f[gj + G + 1] as f64 * gtx) * gty;
            let tilt = bl(&tilt_g);
            let fore = bl(&fore_g);
            let l = 2 * (jround((strand_half as f64 * (0.5 + 0.5 * tilt) * fore) / pile_cos).min(strand_half as f64).max(1.0) as usize);
            let sw = &strand_w[l];
            let (mut acc, mut acc_r) = (0.0f64, 0.0f64);
            for t in 0..=l {
                let sx = jround(x as f64 - ux * t as f64);
                let sy = jround(y as f64 - uy * t as f64);
                if sx < 0.0 || sy < 0.0 || sx >= rbf || sy >= rbf {
                    acc += strand_mean[l] as f64 / (l + 1) as f64;
                    continue;
                }
                let m = white[sy as usize * rb + sx as usize] as f64;
                let f = m * 53.7;
                let ls = l as f64 * (STRAND_SHORT + (1.0 - STRAND_SHORT) * (f - f.floor()));
                if t as f64 <= ls {
                    acc += m * sw[t] as f64;
                    let d = if ls != 0.0 { ls } else { 1.0 };
                    acc_r += (m * sw[t] as f64 * t as f64) / d;
                }
            }
            let strand = (acc - strand_mean[l] as f64) / strand_sd[l] as f64;
            let along = if acc > 1e-4 { acc_r / acc } else { 0.5 };
            unsafe { *strand_o.at(i) = (strand + STRAND_RISE * strand.max(0.0).min(2.5) * (along - 0.45)) as f32 };
        }
    }
    });
    // The layers straight into their surfaces, premultiplied: dark black, the others white.
    let (dark_o, light_o, glint_o, back_o, soft_o) = (pixels(dc), pixels(lc), pixels(gc), pixels(bc), pixels(sc2));
    let (lock_o, lock_lit_o) = (par::Out::new(&mut lock), par::Out::new(&mut lock_lit));
    // Past which each pixel's reads stay within the pile: its neighbours, its shadow's steps.
    let margin = (0..nsh).map(|t| sh_x[t].unsigned_abs().max(sh_y[t].unsigned_abs()) as usize).max().unwrap_or(0) + 2;
    // Four pixels from (x, y) of the pass below, in f32 four at a time
    // (f4.rs), as each is in f64 one at a time: within a level or so of it.
    let layer4 = |x: usize, y: usize, base: usize, dark_img: &mut [u8], light_img: &mut [u8], glint_img: &mut [u8], back_img: &mut [u8], soft_img: &mut [u8]| {
        use crate::f4::{smooth as sm, F4};
        let (pxf, of, guf, rbf32) = (px as f32, o_ as f32, gu as f32, rbf as f32);
        let k3f = [k3[0] as f32, k3[1] as f32, k3[2] as f32];
        let h3f = [h3[0] as f32, h3[1] as f32, h3[2] as f32];
        let b3f = [b3[0] as f32, b3[1] as f32, b3[2] as f32];
        let f3f = [f3[0] as f32, f3[1] as f32, f3[2] as f32];
        let i0 = y * rb + x;
        let yy = (y as f32 + 0.5) / pxf - of;
        let xs = F4::from_fn(|j| (x + j) as f32);
        let xx = (xs + 0.5) / pxf - of;
        let kl = [own[i0], own[i0 + 1], own[i0 + 2], own[i0 + 3]];
        let has = F4::from_fn(|j| kl[j] as f32).ge(F4::splat(0.0));
        let sa = |c: usize| F4::from_fn(|j| seen_all[(i0 + j) * 4 + c]);
        let (ux, uy, s, hgt) = (sa(0), sa(1), sa(2), sa(3));
        let stand = 0.25 + 0.2 * hgt;
        // The fibres' light (fibre_light).
        let fx = ((xx + of) / guf - 0.5).clamp(0.0, (G - 1) as f32);
        let fy = ((yy + of) / guf - 0.5).max(0.0).min((G - 1) as f32);
        let x0 = fx.trunc().min(F4::splat((G - 2) as f32));
        let y0 = fy.trunc().min((G - 2) as f32);
        let u = fx - x0;
        let v = fy - y0;
        let xl = x0.lanes();
        let jj = [0, 1, 2, 3].map(|j| y0 as usize * G + xl[j] as usize);
        let (w00, w10, w01, w11) = ((1.0 - u) * (1.0 - v), u * (1.0 - v), (1.0 - u) * v, u * v);
        let read = |f: &[f32]| F4::from_fn(|j| f[jj[j]]) * w00 + F4::from_fn(|j| f[jj[j] + 1]) * w10 + F4::from_fn(|j| f[jj[j] + G]) * w01 + F4::from_fn(|j| f[jj[j] + G + 1]) * w11;
        let (nx0, ny0, nz0) = (read(&n_xg), read(&n_yg), read(&n_zg));
        let nn = (nx0 * nx0 + ny0 * ny0 + nz0 * nz0).sqrt();
        let nn = nn.gt(F4::splat(0.0)).pick(nn, F4::splat(1.0));
        let (nx, ny, nz) = (nx0 / nn, ny0 / nn, nz0 / nn);
        let n_kb = nx * k3f[0] + ny * k3f[1] + nz * k3f[2];
        let crease = read(&crease_g);
        let on = read(&on_g);
        let tone = read(&tone_g);
        let key = sm(-0.2, 0.5, n_kb);
        let along = ux * nx + uy * ny;
        let (tx0, ty0, tz0) = (ux - along * nx, uy - along * ny, -(along * nz));
        let tl = (tx0 * tx0 + ty0 * ty0 + tz0 * tz0).sqrt();
        let long = tl.gt(F4::splat(1e-3));
        let (tx1, ty1, tz1) = (long.pick(tx0 / tl, F4::splat(0.0)), long.pick(ty0 / tl, F4::splat(0.0)), long.pick(tz0 / tl, F4::splat(1.0)));
        let a2 = stand * stand;
        let cs = 1.0 - a2 / 2.0 * (1.0 - a2 / 12.0 * (1.0 - a2 / 30.0 * (1.0 - a2 / 56.0)));
        let sn = stand * (1.0 - a2 / 6.0 * (1.0 - a2 / 20.0 * (1.0 - a2 / 42.0 * (1.0 - a2 / 72.0))));
        let (tx, ty, tz) = (tx1 * cs + nx * sn, ty1 * cs + ny * sn, tz1 * cs + nz * sn);
        let t_h = tx * h3f[0] + ty * h3f[1] + tz * h3f[2];
        let n_h = nx * h3f[0] + ny * h3f[1] + nz * h3f[2];
        let a1 = t_h - 0.12 * n_h;
        let a2b = t_h + 0.2 * n_h;
        let b1 = (1.0 - a1 * a1).max(F4::splat(0.0));
        let b2 = b1 * b1;
        let b4 = b2 * b2;
        let b8 = b4 * b4;
        let b16 = b8 * b8;
        let c1 = (1.0 - a2b * a2b).max(F4::splat(0.0));
        let c2 = c1 * c1;
        let lit_on = on.gt(F4::splat(0.0));
        let f0 = key * (0.85 * b16 * b16 * b4 + 0.15 * c2 * c2) * ((0.4 + 0.6 * (1.0 - sm(0.35, 0.85, n_kb))) * on);
        let side = (1.0 - tz * tz).max(F4::splat(0.0)).sqrt();
        let nb = nx * b3f[0] + ny * b3f[1] + nz * b3f[2];
        let q = (1.0 - nz).lanes();
        let p16 = F4::from_fn(|j| pow16.at(q[j] as f64) as f32);
        let p085 = F4::from_fn(|j| pow085.at(q[j] as f64) as f32);
        let up = 1.0 - 0.6 * ny.max(F4::splat(0.0));
        let zero = F4::splat(0.0);
        let fib0 = lit_on.pick(f0, zero);
        let fib1 = lit_on.pick(sm(-0.3, 0.6, nb) * p16 * (0.4 + 0.6 * side) * up * on, zero);
        let fib3 = lit_on.pick(sm(-0.5, 0.75, nb) * p085 * up * on, zero);
        let fib2 = lit_on.pick(key * on + 0.7 * (1.0 - on), F4::splat(0.7));
        // The pile's own slope, shadow and occlusion.
        let gx = ((F4::load(&pile_h, i0 + 1) - F4::load(&pile_h, i0 - 1)) * pxf) / 2.0;
        let gy = ((F4::load(&pile_h, i0 + rb) - F4::load(&pile_h, i0 - rb)) * pxf * rbf32) / (2 * rb) as f32;
        let l1 = (nx * nx + ny * ny).sqrt();
        let tilt = l1.gt(F4::splat(1e-3));
        let (t1x, t1y) = (tilt.pick(-ny / l1, F4::splat(1.0)), tilt.pick(nx / l1, zero));
        let (t2x, t2y, t2z) = (tilt.pick(-(nz * nx) / l1, zero), tilt.pick(-(nz * ny) / l1, F4::splat(1.0)), tilt.pick(l1, zero));
        let g1 = (gx * t1x + gy * t1y).clamp(-1.5, 1.5);
        let g2 = (gx * t2x + gy * t2y).clamp(-1.5, 1.5);
        let (mx0, my0, mz0) = (nx - g1 * t1x - g2 * t2x, ny - g1 * t1y - g2 * t2y, nz - g2 * t2z);
        let ml = (mx0 * mx0 + my0 * my0 + mz0 * mz0).sqrt();
        let ml = ml.gt(zero).pick(ml, F4::splat(1.0));
        let (mx, my, mz) = (mx0 / ml, my0 / ml, mz0 / ml);
        let lk = |c: usize| F4::from_fn(|j| if kl[j] >= 0 { locks[kl[j] as usize * LP + c] } else { 0.0 });
        let (ltx, lty, ltz) = (lk(8), lk(9), lk(10));
        let (fx3, fy3, fz3) = (0.9 * ltx + 0.44 * nx, 0.9 * lty + 0.44 * ny, 0.9 * ltz + 0.44 * nz);
        let fl = (fx3 * fx3 + fy3 * fy3 + fz3 * fz3).sqrt();
        let f_k = (fx3 * k3f[0] + fy3 * k3f[1] + fz3 * k3f[2]) / fl.gt(zero).pick(fl, F4::splat(1.0));
        let kk = has.pick((1.0 - PILE_KK as f32) + (PILE_KK as f32) * ((1.0 - f_k * f_k).max(zero).sqrt() / 0.85).min(F4::splat(1.2)), F4::splat(1.0));
        let n_kp = mx * k3f[0] + my * k3f[1] + mz * k3f[2];
        let h0 = F4::load(&pile_h, i0);
        let sin_e = n_kb.clamp(0.05, 0.97);
        let tan_e = sin_e / (1.0 - sin_e * sin_e).sqrt();
        let mut occ = zero;
        for t in 0..nsh {
            let at = ((y as i64 + sh_y[t] as i64) as usize) * rb + (x as i64 + sh_x[t] as i64) as usize;
            occ = occ.max(F4::load(&pile_h, at) - h0 - sh_d[t] * tan_e);
        }
        let sh = n_kb.gt(F4::splat(-0.25)).pick(1.0 - (PILE_SHADOW as f32) * sm(0.0, (0.35 * h_max) as f32, occ), F4::splat(1.0));
        let pb = F4::load(&pile_b, i0);
        let ao0 = 1.0 - (PILE_AO as f32) * sm(0.0, (0.6 * h_max) as f32, pb - h0);
        let ao = has.pick(ao0 * (1.0 - (PILE_ROOT as f32) * (1.0 - sm(0.0, 0.35, s))), ao0);
        let fill_p = PILE_AMB as f32 + (PILE_FILL as f32) * (mx * f3f[0] + my * f3f[1] + mz * f3f[2]).max(zero);
        let fill_b = PILE_AMB as f32 + (PILE_FILL as f32) * (nx * f3f[0] + ny * f3f[1] + nz * f3f[2]).max(zero);
        let kon = |v: F4| {
            let l = v.lanes();
            F4::from_fn(|j| key_on(l[j] as f64) as f32)
        };
        let kon_b = kon(n_kb);
        let rr0 = (ao * (fill_p + kon(n_kp) * sh * kk) * PILE_GAIN as f32) / (fill_b + kon_b);
        let hash = F4::from_fn(|j| if kl[j] >= 0 { hash2(kl[j] as f64, 5.0) as f32 } else { 0.0 });
        let rr1 = has.pick(rr0 * (1.0 + 0.15 * s * s) * (1.0 + 0.08 * (hash - 0.5)), rr0);
        let rr2 = rr1 * (1.0 - (PILE_CREASE as f32) * crease * (0.6 + 0.4 * sm(0.0, (0.6 * h_max) as f32, pb - h0)));
        let rr = 1.0 + (rr2 - 1.0) * depth_k as f32;
        let lq = ((fill_b + kon_b) / PILE_LIT as f32).lanes();
        let lbs = F4::from_fn(|j| if lq[j] >= 1.0 { 1.0 } else { gam_lut[(lq[j] * POW_N as f32) as usize] }) * on + 0.75 * (1.0 - on);
        let m0a = rr.min(F4::splat(2.4)).sqrt();
        let m0 = m0a.gt(F4::splat(1.0)).pick(1.0 + (m0a - 1.0) / (1.0 + 2.5 * lbs * (m0a - 1.0)), m0a);
        let strand = F4::load(&strand_buf, i0);
        // The strands' shadows cast along the key.
        let kx = k3f[0] - n_kb * nx;
        let ky = k3f[1] - n_kb * ny;
        let kt = (1.0 - n_kb * n_kb).max(zero).sqrt();
        let reach_s = kt.gt(F4::splat(1e-3)).pick(((STRAND_CAST_H as f32) * pxf * (kt / n_kb.max(F4::splat(0.2))).min(F4::splat(3.0))) / kt, zero);
        let cxs = (xs + kx * reach_s).clamp(0.0, rbf32 - 1.001).lanes();
        let cys = (F4::splat(y as f32) + ky * reach_s).clamp(0.0, rbf32 - 1.001).lanes();
        let caster = F4::from_fn(|j| {
            let (cx0, cy0) = (cxs[j].trunc(), cys[j].trunc());
            let (tx, ty) = (cxs[j] - cx0, cys[j] - cy0);
            let ci = cy0 as usize * rb + cx0 as usize;
            (strand_buf[ci] * (1.0 - tx) + strand_buf[ci + 1] * tx) * (1.0 - ty) + (strand_buf[ci + rb] * (1.0 - tx) + strand_buf[ci + rb + 1] * tx) * ty
        });
        let cast = n_kb.gt(zero).pick((caster - strand.max(zero)).max(zero) * sm(0.0, 0.3, n_kb), zero);
        let m1 = m0 * (1.0 + (strand_k as f32) * (strand * (0.45 + 0.55 * fib2) * (0.75 + 0.5 * s) - (STRAND_CAST as f32) * cast)) + 0.04 * (tone - 0.5) + (PILE_BIAS * depth_k) as f32 * on;
        let span = FILM_SPAN as f32;
        let edge_d = (xx + of).min(span - of - xx).min(F4::splat(yy + of)).min(F4::splat(span - of - yy));
        let e8 = edge_d / 8.0;
        let fade = edge_d.ge(F4::splat(8.0)).pick(F4::splat(1.0), edge_d.le(zero).pick(zero, e8 * e8 * (3.0 - 2.0 * e8)));
        let m = 1.0 + (m1 - 1.0) * fade;
        let lit = (4.0 * (m0 - 1.0)).clamp(-2.0, 2.0);
        let darkv = (255.0 * (((1.0 - m) * lbs) / (lbs - GAP_REF as f32).max(F4::splat(0.4))).min(F4::splat(1.0))).lanes();
        let lightv = (255.0 * ((((PILE_LIFT * (TIP_TOP - 1.0)) as f32 * lbs) / (TIP_TOP as f32 - lbs)) * (m - 1.0) * (1.0 - 0.7 * crease)).min(F4::splat(1.0))).lanes();
        let tip_k = sm(-0.4, 1.0, lit) * (0.65 + 0.25 * strand).min(F4::splat(1.4)).max(zero);
        let glintv = (255.0 * (fib0 * tip_k).min(F4::splat(1.0))).lanes();
        let backv = (255.0 * (fib1 * (0.5 + 0.4 * strand).min(F4::splat(1.6)).max(zero)).min(F4::splat(1.0))).lanes();
        let on_pile = (0.85 + 0.15 * strand + 0.12 * lit).min(F4::splat(1.3)).max(F4::splat(0.55));
        let softv = (255.0 * (0.85 * fib3 * on_pile).min(F4::splat(1.0))).lanes();
        let (ml_, h0l, litl) = (m.lanes(), h0.lanes(), lit.lanes());
        let b8 = |v: f32| (v + 0.5).floor().clamp(0.0, 255.0) as u8;
        for j in 0..4 {
            let k4 = (i0 + j - base) * 4;
            if ml_[j] < 1.0 {
                dark_img[k4 + 3] = b8(darkv[j]);
            } else {
                light_img[k4..k4 + 4].fill(b8(lightv[j]));
            }
            let (xl, yl) = ((x + j) >> 1, y >> 1);
            if xl < rl && yl < rl {
                let jl = yl * rl + xl;
                let (lkc, llc) = unsafe { (lock_o.at(jl), lock_lit_o.at(jl)) };
                *lkc += 0.25 * h0l[j];
                *llc += 0.25 * litl[j];
            }
            glint_img[k4..k4 + 4].fill(b8(glintv[j]));
            back_img[k4..k4 + 4].fill(b8(backv[j]));
            soft_img[k4..k4 + 4].fill(b8(softv[j]));
        }
    };
    // In bands of an even number of rows: a lock's cell is two rows'.
    par::rows(rb, 2, &|ys| {
    let mut seen = [0f32; 4];
    let mut fib = [0f32; 11];
    // This band's rows of each.
    let (base, n) = (ys.start * rb, ys.len() * rb * 4);
    let (dark_img, light_img, glint_img, back_img, soft_img) = unsafe { (dark_o.slice(base * 4, n), light_o.slice(base * 4, n), glint_o.slice(base * 4, n), back_o.slice(base * 4, n), soft_o.slice(base * 4, n)) };
    for y in ys {
        let yy = (y as f64 + 0.5) / px - o_;
        let mut x = 0;
        while x < rb {
            // Four at a time within the margin (f32, SIMD: layer4), where each read of a neighbour, a shadow's step and the grid stays within the pile.
            if y >= margin && y < rb - margin && x >= margin && x + 4 <= rb - margin {
                layer4(x, y, base, &mut *dark_img, &mut *light_img, &mut *glint_img, &mut *back_img, &mut *soft_img);
                x += 4;
                continue;
            }
            let xx = (x as f64 + 0.5) / px - o_;
            let i = y * rb + x;
            let k = own[i];
            let b = if k >= 0 { k as usize * LP } else { 0 };
            seen.copy_from_slice(&seen_all[i * 4..i * 4 + 4]);
            let (ux, uy, s, hgt) = (seen[0] as f64, seen[1] as f64, seen[2] as f64, seen[3] as f64);
            fibre_light(xx, yy, ux, uy, 0.25 + 0.2 * hgt, &mut fib);
            let (nx, ny, nz, n_kb) = (fib[4] as f64, fib[5] as f64, fib[6] as f64, fib[7] as f64);
            let xl0 = if x > 0 { i - 1 } else { i };
            let xr0 = if x < rb - 1 { i + 1 } else { i };
            let yu0 = if y > 0 { i - rb } else { i };
            let yd0 = if y < rb - 1 { i + rb } else { i };
            let dxi = (xr0 - xl0) as f64;
            let dyi = (yd0 - yu0) as f64;
            let gx = ((pile_h[xr0] as f64 - pile_h[xl0] as f64) * px) / (if dxi != 0.0 { dxi } else { 1.0 });
            let gy = ((pile_h[yd0] as f64 - pile_h[yu0] as f64) * px * rbf) / (if dyi != 0.0 { dyi } else { 1.0 });
            let l1 = (nx * nx + ny * ny).sqrt();
            let (mut t1x, mut t1y, mut t2x, mut t2y, mut t2z) = (1.0, 0.0, 0.0, 1.0, 0.0);
            if l1 > 1e-3 {
                t1x = -ny / l1;
                t1y = nx / l1;
                t2x = (-nz * nx) / l1;
                t2y = (-nz * ny) / l1;
                t2z = l1;
            }
            let g1 = (gx * t1x + gy * t1y).max(-1.5).min(1.5);
            let g2 = (gx * t2x + gy * t2y).max(-1.5).min(1.5);
            let (mut mx, mut my, mut mz) = (nx - g1 * t1x - g2 * t2x, ny - g1 * t1y - g2 * t2y, nz - g2 * t2z);
            let ml = (mx * mx + my * my + mz * mz).sqrt();
            let ml = if ml > 0.0 { ml } else { 1.0 };
            mx /= ml;
            my /= ml;
            mz /= ml;
            let mut kk = 1.0;
            if k >= 0 {
                let (tx, ty, tz) = (locks[b + 8] as f64, locks[b + 9] as f64, locks[b + 10] as f64);
                let (fx, fy, fz) = (0.9 * tx + 0.44 * nx, 0.9 * ty + 0.44 * ny, 0.9 * tz + 0.44 * nz);
                let fl = (fx * fx + fy * fy + fz * fz).sqrt();
                let f_k = (fx * k3[0] + fy * k3[1] + fz * k3[2]) / (if fl > 0.0 { fl } else { 1.0 });
                kk = 1.0 - PILE_KK + PILE_KK * ((1.0 - f_k * f_k).max(0.0).sqrt() / 0.85).min(1.2);
            }
            let n_kp = mx * k3[0] + my * k3[1] + mz * k3[2];
            let h0 = pile_h[i] as f64;
            let mut sh = 1.0;
            if n_kb > -0.25 {
                let sin_e = n_kb.max(0.05).min(0.97);
                let tan_e = sin_e / (1.0 - sin_e * sin_e).sqrt();
                let mut occ = 0.0;
                for t in 0..nsh {
                    let sx = x as i64 + sh_x[t] as i64;
                    let sy = y as i64 + sh_y[t] as i64;
                    if sx < 0 || sy < 0 || sx >= rb as i64 || sy >= rb as i64 {
                        break;
                    }
                    let o = pile_h[sy as usize * rb + sx as usize] as f64 - h0 - sh_d[t] as f64 * tan_e;
                    if o > occ {
                        occ = o;
                    }
                }
                sh = 1.0 - PILE_SHADOW * smooth(0.0, 0.35 * h_max, occ);
            }
            let mut ao = 1.0 - PILE_AO * smooth(0.0, 0.6 * h_max, pile_b[i] as f64 - h0);
            if k >= 0 {
                ao *= 1.0 - PILE_ROOT * (1.0 - smooth(0.0, 0.35, s));
            }
            let fill_p = PILE_AMB + PILE_FILL * (mx * f3[0] + my * f3[1] + mz * f3[2]).max(0.0);
            let fill_b = PILE_AMB + PILE_FILL * (nx * f3[0] + ny * f3[1] + nz * f3[2]).max(0.0);
            let mut rr_ = (ao * (fill_p + key_on(n_kp) * sh * kk) * PILE_GAIN) / (fill_b + key_on(n_kb));
            if k >= 0 {
                rr_ *= (1.0 + 0.15 * s * s) * (1.0 + 0.08 * (hash2(k as f64, 5.0) - 0.5));
            }
            let crease = fib[8] as f64;
            rr_ *= 1.0 - PILE_CREASE * crease * (0.6 + 0.4 * smooth(0.0, 0.6 * h_max, pile_b[i] as f64 - h0));
            rr_ = 1.0 + (rr_ - 1.0) * depth_k;
            let on = fib[9] as f64;
            let lq = (fill_b + key_on(n_kb)) / PILE_LIT;
            let lbs = (if lq >= 1.0 { 1.0 } else { gam_lut[(lq * POW_N as f64) as usize] as f64 }) * on + 0.75 * (1.0 - on);
            let mut m0 = (if rr_ > 2.4 { 2.4 } else { rr_ }).sqrt();
            if m0 > 1.0 {
                m0 = 1.0 + (m0 - 1.0) / (1.0 + 2.5 * lbs * (m0 - 1.0));
            }
            let strand = strand_buf[i] as f64;
            let mut cast = 0.0;
            if n_kb > 0.0 {
                let kx = k3[0] - n_kb * nx;
                let ky = k3[1] - n_kb * ny;
                let kt = (1.0 - n_kb * n_kb).sqrt();
                let reach_s = if kt > 1e-3 { (STRAND_CAST_H * px * (kt / n_kb.max(0.2)).min(3.0)) / kt } else { 0.0 };
                let cx = (x as f64 + kx * reach_s).max(0.0).min(rbf - 1.001);
                let cy = (y as f64 + ky * reach_s).max(0.0).min(rbf - 1.001);
                let (cx0, cy0) = (cx.trunc(), cy.trunc());
                let (tx, ty) = (cx - cx0, cy - cy0);
                let ci = cy0 as usize * rb + cx0 as usize;
                let sb = |j: usize| strand_buf[j] as f64;
                let caster = (sb(ci) * (1.0 - tx) + sb(ci + 1) * tx) * (1.0 - ty) + (sb(ci + rb) * (1.0 - tx) + sb(ci + rb + 1) * tx) * ty;
                cast = (caster - strand.max(0.0)).max(0.0) * smooth(0.0, 0.3, n_kb);
            }
            let mut m = m0 * (1.0 + strand_k * (strand * (0.45 + 0.55 * fib[2] as f64) * (0.75 + 0.5 * s) - STRAND_CAST * cast)) + 0.04 * (fib[10] as f64 - 0.5) + PILE_BIAS * depth_k * on;
            let edge_d = (xx + o_).min(FILM_SPAN - o_ - xx).min(yy + o_).min(FILM_SPAN - o_ - yy);
            let fade_e = if edge_d >= 8.0 { 1.0 } else if edge_d <= 0.0 { 0.0 } else { (edge_d / 8.0) * (edge_d / 8.0) * (3.0 - (2.0 * edge_d) / 8.0) };
            m = 1.0 + (m - 1.0) * fade_e;
            let k4 = (i - base) * 4;
            if m < 1.0 {
                dark_img[k4 + 3] = byte(255.0 * (((1.0 - m) * lbs) / (lbs - GAP_REF).max(0.4)).min(1.0));
            } else {
                light_img[k4..k4 + 4].fill(byte(255.0 * (((PILE_LIFT * (TIP_TOP - 1.0) * lbs) / (TIP_TOP - lbs)) * (m - 1.0) * (1.0 - 0.7 * crease)).min(1.0)));
            }
            let lit = (4.0 * (m0 - 1.0)).max(-2.0).min(2.0);
            let (xl, yl) = (x >> 1, y >> 1);
            if xl < rl && yl < rl {
                let j = yl * rl + xl;
                let (lk, ll) = unsafe { (lock_o.at(j), lock_lit_o.at(j)) };
                *lk = (*lk as f64 + 0.25 * h0) as f32;
                *ll = (*ll as f64 + 0.25 * lit) as f32;
            }
            let tip_k = smooth(-0.4, 1.0, lit) * (0.65 + 0.25 * strand).min(1.4).max(0.0);
            glint_img[k4..k4 + 4].fill(byte(255.0 * (fib[0] as f64 * tip_k).min(1.0)));
            back_img[k4..k4 + 4].fill(byte(255.0 * (fib[1] as f64 * (0.5 + 0.4 * strand).min(1.6).max(0.0)).min(1.0)));
            let on_pile = (0.85 + 0.15 * strand + 0.12 * lit).min(1.3).max(0.55);
            soft_img[k4..k4 + 4].fill(byte(255.0 * (0.85 * fib[3] as f64 * on_pile).min(1.0)));
            x += 1;
        }
    }
    });
    {
        let nn = (rl * rl) as f64;
        let (mut lsum, mut lsum2) = (0.0f64, 0.0f64);
        for v in &lock {
            lsum += *v as f64;
            lsum2 += *v as f64 * *v as f64;
        }
        let mean = lsum / nn;
        let sdv = (lsum2 / nn - mean * mean).max(1e-9).sqrt();
        for v in lock.iter_mut() {
            *v = ((*v as f64 - mean) / sdv).max(-2.5).min(2.5) as f32;
        }
    }
    let film = Transform::from_translate((FILM_M * px) as f32, (FILM_M * px) as f32);
    // The hairs' strokes, kept to be laid on their four layers at once,
    // each layer's in their order: (layer — dark, light, glint, back — the
    // path, its width, white, alpha, cut out).
    const DARK: usize = 0;
    const LIGHT: usize = 1;
    const GLINT: usize = 2;
    const BACK: usize = 3;
    let mut laid: Vec<P> = Vec::new();
    let mut queue: Vec<(usize, usize, f64, bool, f64, bool)> = Vec::new();
    let keep = |laid: &mut Vec<P>, p: P| {
        laid.push(p);
        laid.len() - 1
    };
    // f(i) for each i below n, in chunks on the module's threads.
    let chunked = |n: usize, f: &(dyn Fn(usize) + Sync)| {
        const CHUNK: usize = 32;
        par::each(n.div_ceil(CHUNK), &|c| {
            for i in c * CHUNK..((c + 1) * CHUNK).min(n) {
                f(i);
            }
        });
    };
    let lock_at = |f: &[f32], x: f64, y: f64| bilerp(f, rl, (x + o_) * pl - 0.5, (y + o_) * pl - 0.5);
    let tuft_at = |x: f64, y: f64, lock: &[f32]| {
        let v = 0.3 * lock_at(lock, x, y).max(-1.6).min(1.6) / 1.6 + 0.25 * (bump.at(x, y) - 0.5) * 2.4 + 0.45 * (swell.at(x, y) - 0.5) * 2.4;
        tuft_k * v.max(-1.0).min(1.0)
    };

    // 2. single hairs.
    const SHADES: usize = 16;
    const GLINTS: usize = 6;
    let area = FILM_SPAN * FILM_SPAN;
    let fine = if rr >= 512 { 1.0 } else if rr >= 320 { 0.45 } else { 0.0 };
    struct Kind {
        count: f64,
        len: f64,
        vary: f64,
        end_on: f64,
        width: f64,
        spread: f64,
        alpha: f64,
        deep: f64,
        lift: f64,
        light: f64,
        dark: f64,
        bend: f64,
        clump: [f64; 2],
        clump_w: f64,
        shadow: f64,
        shadow_w: f64,
        over: f64,
        crowd: bool,
        short: f64,
    }
    let kinds = [
        Kind { count: 0.12, len: 1.2, vary: 1.0, end_on: 0.6, width: 0.09, spread: 30.0, alpha: 0.4, deep: 1.0, lift: 0.25, light: 0.46, dark: 0.34, bend: 0.93, clump: [1.0, 0.0], clump_w: 0.0, shadow: 0.0, shadow_w: 1.0, over: 0.0, crowd: false, short: 0.0 },
        Kind { count: 0.4 * fine, len: 0.9, vary: 1.2, end_on: 0.35, width: 0.13, spread: 100.0, alpha: 0.26, deep: 0.2, lift: 0.18, light: 0.55, dark: 0.06, bend: 1.2, clump: [1.0, jround(1.0 + 2.0 * clumps)], clump_w: 0.08 + 0.07 * clumps, shadow: 0.25, shadow_w: 2.0, over: 0.25, crowd: true, short: 1.0 },
    ];
    let shade_of = |v: f64| jround(((v.max(-1.0).min(1.0) + 1.0) / 2.0) * (SHADES - 1) as f64).max(0.0).min((SHADES - 1) as f64) as usize;
    let glint_of = |v: f64| ((v * GLINTS as f64).trunc() as usize).min(GLINTS - 1);
    const SEGS: usize = 4;
    for kd in &kinds {
        if kd.count <= 0.0 {
            continue;
        }
        let per_root = kd.clump[0] + 0.5 * kd.clump[1];
        let parts = ((area * kd.count * k_den * (if kd.crowd { 2.0 } else { 1.0 }) * (0.5 + 0.5 * per_root)) / 9000.0).ceil().max(1.0) as usize;
        for part in 0..parts {
            let count = jround((area * kd.count * k_den * (if kd.crowd { 2.0 } else { 1.0 })) / parts as f64) as i64;
            // In three passes, as the fuzz below: the draws and the tests
            // in their order; what each root needs (its flow, its fibres'
            // light) on the module's threads; its hairs laid in order.
            // A root: (its index, x, y, r0 to r4) and where its other draws start.
            let mut roots: Vec<([f64; 8], usize)> = Vec::new();
            let mut draws: Vec<f64> = Vec::new();
            // Each root its own draws, as many as its most hairs take,
            // whatever it makes: so all of them at once, on the module's
            // threads, those taken in their order.
            let most = 11 + 4 * (kd.clump[0].max(0.0).trunc() + (kd.clump[1] + 1.0).max(0.0).ceil()) as usize;
            let from = rand;
            let count_u = count.max(0) as usize;
            let mut got: Vec<Option<([f64; 8], Vec<f64>)>> = vec![None; count_u];
            let go = par::Out::new(&mut got);
            par::rows(count_u, 1, &|nns| {
                for nn in nns {
                    let mut rand = from.ahead(most * nn);
                    let xx = rand.next() * FILM_SPAN - o_;
                    let yy = rand.next() * FILM_SPAN - o_;
                    let (r0, r1, r2, r3, r4, r5) = (rand.next(), rand.next(), rand.next(), rand.next(), rand.next(), rand.next());
                    if r5 * 8.0 > (xx + o_).min(FILM_SPAN - o_ - xx).min(yy + o_).min(FILM_SPAN - o_ - yy) {
                        continue;
                    }
                    if kd.crowd && r5 > (if sd_at(xx, yy) > 0.0 { 0.5 / grid_at(&n_zg, xx, yy).max(0.25) } else { 0.5 }) {
                        continue;
                    }
                    // Its bend, the bend's other end where it isn't the first's mirror, its clump's size, and each hair's place in it.
                    let mut own = vec![rand.next()];
                    if r4 >= 0.3 {
                        own.push(rand.next());
                    }
                    let rh = rand.next();
                    own.push(rh);
                    let hairs = kd.clump[0] as i64 + (rh * (kd.clump[1] + 1.0)).trunc() as i64;
                    if hairs > 1 {
                        for _ in 0..4 * hairs {
                            own.push(rand.next());
                        }
                    }
                    unsafe { *go.at(nn) = Some(([nn as f64, xx, yy, r0, r1, r2, r3, r4], own)) };
                }
            });
            for (root, own) in got.into_iter().flatten() {
                roots.push((root, draws.len()));
                draws.extend_from_slice(&own);
            }
            rand = from.ahead(most * count_u);
            // Each root's way (x, y), length, shade, lit, its fibres' brightness, deepening, glint and back light.
            let mut lights = vec![[0f64; 9]; roots.len()];
            let out = par::Out::new(&mut lights);
            let roots_ = &roots;
            chunked(roots.len(), &|i| {
                let ([nn, xx, yy, r0, r1, r2, r3, r4], _) = roots_[i];
                let (fx, fy) = dir_at(xx, yy);
                let tilt_s = grid_at(&tilt_g, xx, yy);
                let vl = grid_at(&fore_g, xx, yy) / pile_cos;
                let ang = (r1 - 0.5) * (0.6 + 0.8 * curl) * (1.0 - 0.5 * tilt_s);
                let (ca, sa) = (ang.cos(), ang.sin());
                let ux = fx * ca - fy * sa;
                let uy = fx * sa + fy * ca;
                let longer = if r2 < 0.1 { 1.35 + 0.6 * r3 } else { 1.0 };
                let len = (kd.len + kd.vary * r3 * r3) * px * k_len * longer * vl * (1.0 - kd.end_on + 1.25 * kd.end_on * tilt_s);
                let mut fib = [0f32; 11];
                fibre_light(xx, yy, ux, uy, 0.1 + 0.5 * hash2(nn, (7 + part) as f64), &mut fib);
                let mut v = 0.22 * lock_at(&lock, xx, yy) + 0.3 * lock_at(&lock_lit, xx, yy);
                let f2 = fib[2] as f64;
                let lit = r0 < kd.light * (0.4 + 0.6 * f2);
                if lit {
                    v += 0.2 + 0.28 * r4;
                } else if r0 < kd.light + kd.dark {
                    v -= 0.2 + 0.28 * r4;
                }
                v += kd.lift;
                v += 0.45 * (f2 - 0.5) - 0.35 * fib[8] as f64;
                if v > 0.0 {
                    v *= 0.3 + 0.7 * f2;
                }
                unsafe { *out.at(i) = [ux, uy, len, v, lit as u8 as f64, f2, 0.15 * (1.0 - f2), fib[0] as f64, fib[1] as f64] };
            });
            // Their hairs, laid by chunks of roots on the module's threads.
            let (roots_, lights_) = (&roots, &lights);
            let mut made = in_chunks(roots.len(), SHADES + 2 * GLINTS + 4, &|range, ps| {
                let (roots, lights) = (roots_, lights_);
                let (buckets, rest) = ps.split_at_mut(SHADES);
                let (glints, rest) = rest.split_at_mut(GLINTS);
                let (backs, rest) = rest.split_at_mut(GLINTS);
                let (shades, over) = rest.split_at_mut(3);
                let over = &mut over[0];
                let mut hx = [0f32; SEGS + 1];
                let mut hy = [0f32; SEGS + 1];
                for (&([_, xx, yy, _, _, _, _, r4], from), &[ux, uy, len, v, lit, f2, deepen, fib0, fib1]) in roots[range.clone()].iter().zip(&lights[range]) {
                    let lit = lit != 0.0;
                    let mut at = from;
                    let mut draw = || {
                        at += 1;
                        draws[at - 1]
                    };
                    let x0 = (xx + PAD) * px;
                    let y0 = (yy + PAD) * px;
                    let b1 = (draw() - 0.5) * kd.bend * curl * len;
                    let b2 = if r4 < 0.3 { -0.6 * b1 } else { b1 * (0.6 + 0.8 * draw()) };
                    let hairs = kd.clump[0] as i64 + (draw() * (kd.clump[1] + 1.0)).trunc() as i64;
                    let w_c = kd.clump_w * px * k_len.min(1.5);
                    for k in 0..hairs {
                        let o = if hairs > 1 { draw() - 0.5 } else { 0.0 };
                        let f = if hairs > 1 { 0.7 + 0.3 * draw() } else { 1.0 };
                        let j = if hairs > 1 { (draw() - 0.5) * 0.3 } else { 0.0 };
                        let rx = x0 - uy * o * w_c;
                        let ry = y0 + ux * o * w_c;
                        let lk = len * f;
                        let e1 = b1 + j * lk;
                        let e2 = b2 + j * lk - o * w_c * 0.7;
                        let c1x = rx + ux * lk * 0.33 - uy * e1;
                        let c1y = ry + uy * lk * 0.33 + ux * e1;
                        let c2x = rx + ux * lk * 0.67 - uy * e2;
                        let c2y = ry + uy * lk * 0.67 + ux * e2;
                        let x1 = rx + ux * lk - uy * (b2 - o * w_c * 0.75);
                        let y1 = ry + uy * lk + ux * (b2 - o * w_c * 0.75);
                        let sg = if lk < 4.0 { 2 } else if lk < 10.0 { 3 } else { SEGS };
                        for s in 0..=sg {
                            let t = s as f64 / sg as f64;
                            let q = 1.0 - t;
                            let (a, b, c, d) = (q * q * q, 3.0 * q * q * t, 3.0 * q * t * t, t * t * t);
                            hx[s] = (a * rx + b * c1x + c * c2x + d * x1) as f32;
                            hy[s] = (a * ry + b * c1y + c * c2y + d * y1) as f32;
                        }
                        let vh = v + if hairs > 1 { (draw() - 0.5) * 0.25 } else { 0.0 };
                        let rise = 0.3 + 0.15 * f2;
                        for s in 0..sg {
                            let bk = &mut buckets[shade_of(vh - 0.3 - deepen * (1.0 - s as f64 / sg as f64) + (rise * (s as f64 + 0.5)) / sg as f64)];
                            bk.mv(hx[s] as f64, hy[s] as f64);
                            bk.ln(hx[s + 1] as f64, hy[s + 1] as f64);
                        }
                        if lit && kd.over > 0.0 {
                            over.mv(hx[1] as f64, hy[1] as f64);
                            for s in 2..=sg {
                                over.ln(hx[s] as f64, hy[s] as f64);
                            }
                        }
                        if k == 0 && kd.shadow > 0.0 && f2 > 0.25 && v > -0.2 {
                            let kk = kd.shadow * px * k_len.min(1.0);
                            let sh = &mut shades[(((f2 - 0.25) * 4.0).trunc() as usize).min(2)];
                            for s in 1..=sg {
                                let t = s as f64 / sg as f64;
                                let ox = -lxx * kk * t;
                                let oy = -lyy * kk * t + 0.3 * kk * t;
                                if s == 1 {
                                    sh.mv(hx[0] as f64, hy[0] as f64);
                                }
                                sh.ln(hx[s] as f64 + ox, hy[s] as f64 + oy);
                            }
                        }
                        let h = sg >> 1;
                        if fib0 > 0.3 {
                            let gb = &mut glints[glint_of(fib0)];
                            gb.mv(hx[h] as f64, hy[h] as f64);
                            for s in h + 1..=sg {
                                gb.ln(hx[s] as f64, hy[s] as f64);
                            }
                        }
                        if fib1 > 0.1 {
                            let bb = &mut backs[glint_of(fib1)];
                            bb.mv(hx[h] as f64, hy[h] as f64);
                            for s in h + 1..=sg {
                                bb.ln(hx[s] as f64, hy[s] as f64);
                            }
                        }
                    }
                }
            });
            let over = made.pop().unwrap();
            let shades = made.split_off(SHADES + 2 * GLINTS);
            let backs = made.split_off(SHADES + GLINTS);
            let glints = made.split_off(SHADES);
            let buckets = made;
            let short_k = k_len.min(1.0).powf(kd.short);
            let lw = (kd.width * px * (0.5 + 0.5 * short_k)).max(0.45);
            if kd.over > 0.0 {
                queue.push((DARK, keep(&mut laid, over), lw, false, kd.over * short_k, true));
            }
            if kd.shadow > 0.0 {
                for (i, sh) in shades.into_iter().enumerate() {
                    queue.push((DARK, keep(&mut laid, sh), lw * kd.shadow_w, false, 0.03 * (i + 1) as f64 * short_k, false));
                }
            }
            for (i, bucket) in buckets.into_iter().enumerate() {
                let v = FUR_MID + ((i as f64 / (SHADES - 1) as f64) * 2.0 - 1.0) * kd.spread;
                let a = kd.alpha * short_k * if v < FUR_MID { kd.deep * (1.0 - v / FUR_MID) } else { (v - FUR_MID) / (255.0 - FUR_MID) };
                queue.push((if v < FUR_MID { DARK } else { LIGHT }, keep(&mut laid, bucket), lw, v >= FUR_MID, a, false));
            }
            for (i, (glint, back)) in glints.into_iter().zip(backs).enumerate() {
                queue.push((GLINT, keep(&mut laid, glint), lw, true, (0.4 * (i as f64 + 0.5)) / GLINTS as f64, false));
                queue.push((BACK, keep(&mut laid, back), lw, true, (0.8 * (i as f64 + 0.5)) / GLINTS as f64, false));
            }
        }
    }

    // 3. the fuzz.
    let mut fringe = P::default();
    let mut fringe_back: Vec<P> = (0..GLINTS).map(|_| P::default()).collect();
    let cells: Vec<usize> = (0..n * n).filter(|&i| sd[i] > -1.6 && sd[i] < 2.2).collect();
    let cu = SPAN / nf;
    let cl = cells.len() as f64;
    let edge_tries = jround(cl * cu * cu * 24.0 * (0.3 + 1.4 * fuzz) * k_den.sqrt() * (0.5 + 0.5 * (r / 512.0).min(1.0)) * (1.0 - 0.55 * fine)) as i64;
    // Each in three passes: the random draws and the tests that take or
    // leave a place, in their order; then what each place taken needs
    // (its flow, its fibres' light) on the module's threads; then its
    // hairs laid, in their order.
    if !cells.is_empty() {
        // A place: (x, y, outward x, y, angle, length, bend) and its turn outward, if it turns.
        let mut places: Vec<([f64; 7], Option<(f64, f64)>)> = Vec::new();
        // Each try its own nine draws, whatever it makes (where each took
        // the next, as many as it used): so all of them at once, on the
        // module's threads, those taken in their order.
        let from = rand;
        let tries = edge_tries.max(0) as usize;
        let mut got: Vec<Option<([f64; 7], Option<(f64, f64)>)>> = vec![None; tries];
        let go = par::Out::new(&mut got);
        par::rows(tries, 1, &|ts| {
            for t in ts {
                let mut rand = from.ahead(9 * t);
                let c = cells[(rand.next() * cl).trunc() as usize];
                let xx = ((c % n) as f64 + rand.next()) * cu - PAD;
                let yy = ((c / n) as f64 + rand.next()) * cu - PAD;
                let d0 = sd_at(xx, yy);
                if d0 < -1.2 || d0 > 1.8 {
                    continue;
                }
                let d = d0 + tuft_at(xx, yy, &lock);
                if d < -0.2 || d > 1.2 {
                    continue;
                }
                let (ox, oy) = outward(xx, yy);
                let ang = (rand.next() - 0.5) * 1.1;
                let r1 = rand.next();
                let rb = rand.next();
                let turn = if oy < -0.3 && rand.next() < 0.06 * (0.3 + fuzz) { Some((rand.next(), rand.next())) } else { None };
                unsafe { *go.at(t) = Some(([xx, yy, ox, oy, ang, r1, rb], turn)) };
            }
        });
        places.extend(got.into_iter().flatten());
        rand = from.ahead(9 * tries);
        // Each one's hair (x0, y0, the curve's control, its end) and its back light's glint, if any.
        let mut hairs = vec![([0f64; 6], -1i8); places.len()];
        let out = par::Out::new(&mut hairs);
        let places_ = &places;
        chunked(places.len(), &|i| {
            let ([xx, yy, ox, oy, ang, r1, rb], turn) = places_[i];
            let (fx, fy) = flow(xx, yy);
            let (ca, sa) = (ang.cos(), ang.sin());
            let mut ux = fx * ca - fy * sa;
            let mut uy = fx * sa + fy * ca;
            let hang = 1.0 + 0.5 * gravity * oy.max(0.0) - 0.35 * gravity * (-oy).max(0.0);
            let mut fl = (0.3 + 1.5 * r1 * r1 * r1) * px * k_len * (0.5 + fuzz) * hang;
            let x0 = (xx + PAD) * px;
            let y0 = (yy + PAD) * px;
            let mut bend = (rb - 0.5) * 1.17 * curl * fl;
            if let Some((ru, rs)) = turn {
                ux = ox * 0.8 + (ru - 0.5) * 0.6;
                uy = oy * 0.8;
                fl *= 1.2;
                bend = (if rs < 0.5 { -1.0 } else { 1.0 }) * (0.25 + 0.3 * gravity) * fl;
            }
            let qx = x0 + ux * fl * 0.5 - uy * bend;
            let qy = y0 + uy * fl * 0.5 + ux * bend;
            let ex = x0 + ux * fl;
            let ey = y0 + uy * fl + gravity * fl * 0.25;
            let mut fib = [0f32; 11];
            fibre_light(xx, yy, ux, uy, 0.3, &mut fib);
            let g = if fib[1] as f64 > 0.08 { glint_of(fib[1] as f64) as i8 } else { -1 };
            unsafe { *out.at(i) = ([x0, y0, qx, qy, ex, ey], g) };
        });
        let hairs_ = &hairs;
        let mut made = in_chunks(hairs.len(), 1 + GLINTS, &|range, ps| {
            let (fringe, fringe_back) = ps.split_first_mut().unwrap();
            for &([x0, y0, qx, qy, ex, ey], g) in &hairs_[range] {
                fringe.mv(x0, y0);
                fringe.qd(qx, qy, ex, ey);
                if g >= 0 {
                    let fb = &mut fringe_back[g as usize];
                    fb.mv(x0, y0);
                    fb.qd(qx, qy, ex, ey);
                }
            }
        });
        fringe_back = made.split_off(1);
        fringe = made.pop().unwrap();
    }
    let mut tufts = P::default();
    let mut tuft_tips: Vec<P> = (0..3).map(|_| P::default()).collect();
    let mut tuft_back: Vec<P> = (0..GLINTS).map(|_| P::default()).collect();
    if !cells.is_empty() {
        let band = cl * cu * cu;
        let around = band / 3.8;
        let count = jround((around / (0.45 + 0.3 * k_len)) * (0.3 + 0.8 * fuzz) * k_den.sqrt() * (1.0 + 0.6 * fine)) as i64;
        // A tuft: (x, y, its draws r0, r1, r2), and its hairs' draws, three each, in draws.
        let mut tuft_at_: Vec<([f64; 5], usize, usize)> = Vec::new();
        let mut draws: Vec<f64> = Vec::new();
        // Each try its own 32 draws (its place, its hairs, eight at most),
        // whatever it makes: all of them at once, on the module's threads,
        // the first count taken, in their order.
        let from = rand;
        let tries = (6 * count).max(0) as usize;
        let mut got: Vec<Option<([f64; 5], Vec<f64>)>> = vec![None; tries];
        let go = par::Out::new(&mut got);
        par::rows(tries, 1, &|ts| {
            for t in ts {
                let mut rand = from.ahead(32 * t);
                let c = cells[(rand.next() * cl).trunc() as usize];
                let xx = ((c % n) as f64 + rand.next()) * cu - PAD;
                let yy = ((c / n) as f64 + rand.next()) * cu - PAD;
                let (r0, r1, r2, r3) = (rand.next(), rand.next(), rand.next(), rand.next());
                let d0 = sd_at(xx, yy);
                if d0 < -0.5 || d0 > 1.6 {
                    continue;
                }
                let d = d0 + tuft_at(xx, yy, &lock);
                if d < 0.0 || d > 0.9 {
                    continue;
                }
                if lock_at(&lock, xx, yy) < -0.4 + 0.8 * r3 {
                    continue;
                }
                let hairs = 4 + (rand.next() * 5.0).trunc() as usize;
                let own: Vec<f64> = (0..hairs * 3).map(|_| rand.next()).collect();
                unsafe { *go.at(t) = Some(([xx, yy, r0, r1, r2], own)) };
            }
        });
        for (place, own) in got.into_iter().flatten().take(count.max(0) as usize) {
            tuft_at_.push((place, draws.len(), own.len() / 3));
            draws.extend_from_slice(&own);
        }
        // Each one's root, middle and tip, across, width; its tips' shade and back light's glint.
        let mut shapes = vec![([0f64; 9], 0u8, -1i8); tuft_at_.len()];
        let out = par::Out::new(&mut shapes);
        let tufts_ = &tuft_at_;
        chunked(tuft_at_.len(), &|i| {
            let ([xx, yy, r0, r1, r2], _, _) = tufts_[i];
            let (fx, fy) = flow(xx, yy);
            let (ox, oy) = outward(xx, yy);
            let a = (r0 - 0.5) * 0.8 * (0.5 + curl);
            let (ca, sa) = (a.cos(), a.sin());
            let (mut sx, mut sy) = (0.75 * ox + 0.25 * fx, 0.75 * oy + 0.25 * fy);
            let (mut ex, mut ey) = (0.55 * fx + 0.45 * ox, 0.55 * fy + 0.45 * oy + 0.35 * gravity);
            let sl = sx.hypot(sy);
            let sl = if sl > 0.0 { sl } else { 1.0 };
            let el = ex.hypot(ey);
            let el = if el > 0.0 { el } else { 1.0 };
            let (nsx, nsy) = ((sx * ca - sy * sa) / sl, (sx * sa + sy * ca) / sl);
            sx = nsx;
            sy = nsy;
            let (nex, ney) = ((ex * ca - ey * sa) / el, (ex * sa + ey * ca) / el);
            ex = nex;
            ey = ney;
            let hang = 1.0 + 0.5 * gravity * oy.max(0.0) - 0.35 * gravity * (-oy).max(0.0);
            let lt = (0.5 + 1.1 * r1 * r1) * px * k_len * (0.5 + fuzz) * hang;
            let w_t = (0.3 + 0.35 * r2) * px * k_len.min(1.5);
            let x0 = (xx + PAD) * px;
            let y0 = (yy + PAD) * px;
            let cx = x0 + sx * lt * 0.5;
            let cy = y0 + sy * lt * 0.5;
            let tx = x0 + (sx * 0.4 + ex * 0.6) * lt;
            let ty = y0 + (sy * 0.4 + ey * 0.6) * lt;
            let mut fib = [0f32; 11];
            fibre_light(xx, yy, ex, ey, 0.4, &mut fib);
            let fb = if fib[1] as f64 > 0.08 { glint_of(fib[1] as f64) as i8 } else { -1 };
            let tt = ((fib[2] as f64 * 3.0).trunc() as usize).min(2) as u8;
            unsafe { *out.at(i) = ([x0, y0, cx, cy, tx, ty, -sy, sx, w_t], tt, fb) };
        });
        let shapes_ = &shapes;
        let mut made = in_chunks(tuft_at_.len(), 1 + 3 + GLINTS, &|range, ps| {
            let (tufts, rest) = ps.split_first_mut().unwrap();
            let (tuft_tips, tuft_back) = rest.split_at_mut(3);
            for (&(_, from, hairs), &([x0, y0, cx, cy, tx, ty, qx, qy, w_t], tt, fb)) in tufts_[range.clone()].iter().zip(&shapes_[range]) {
                let tt = tt as usize;
                for h in 0..hairs {
                    let o = draws[from + 3 * h] - 0.5;
                    let f = 0.7 + 0.3 * draws[from + 3 * h + 1];
                    let w = (draws[from + 3 * h + 2] - 0.5) * 0.35;
                    let hx0 = x0 + qx * o * w_t;
                    let hy0 = y0 + qy * o * w_t;
                    let hcx = cx + qx * o * w_t * 0.6;
                    let hcy = cy + qy * o * w_t * 0.6;
                    let htx = hx0 + (tx + qx * (o * 0.25 + w) * w_t - hx0) * f;
                    let hty = hy0 + (ty + qy * (o * 0.25 + w) * w_t - hy0) * f;
                    tufts.mv(hx0, hy0);
                    tufts.qd(hcx, hcy, htx, hty);
                    let mx = 0.25 * hx0 + 0.5 * hcx + 0.25 * htx;
                    let my = 0.25 * hy0 + 0.5 * hcy + 0.25 * hty;
                    tuft_tips[tt].mv(mx, my);
                    tuft_tips[tt].qd(0.5 * (hcx + htx), 0.5 * (hcy + hty), htx, hty);
                    if fb >= 0 {
                        tuft_back[fb as usize].mv(mx, my);
                        tuft_back[fb as usize].qd(0.5 * (hcx + htx), 0.5 * (hcy + hty), htx, hty);
                    }
                }
            }
        });
        tuft_back = made.split_off(4);
        tuft_tips = made.split_off(1);
        tufts = made.pop().unwrap();
    }
    let fringe = keep(&mut laid, fringe);
    {
        let tw = (0.11 * px).max(0.4);
        for (i, tips) in tuft_tips.into_iter().enumerate() {
            let tips = keep(&mut laid, tips);
            queue.push((DARK, tips, tw, false, 0.6, true));
            queue.push((LIGHT, tips, tw, true, 0.08 + 0.11 * i as f64, false));
        }
        for (i, back) in tuft_back.into_iter().enumerate() {
            queue.push((BACK, keep(&mut laid, back), tw, true, (i as f64 + 0.5) / GLINTS as f64, false));
        }
        let fw = (0.08 * px).max(0.35);
        queue.push((LIGHT, fringe, fw, true, 0.5 * ((140.0 - FUR_MID) / (255.0 - FUR_MID)), false));
        for (i, back) in fringe_back.into_iter().enumerate() {
            queue.push((BACK, keep(&mut laid, back), fw, true, (i as f64 + 0.5) / GLINTS as f64, false));
        }
        queue.push((DARK, fringe, fw, false, 0.7, true));
    }
    // Each layer's strokes by bands of its rows, on the module's threads:
    // each band all of them, in their order, where they cross it.
    {
        const BANDS: usize = 6;
        let layers = [dc, lc, gc, bc].map(pixels);
        let (laid, queue) = (&laid, &queue);
        let band = rb.div_ceil(BANDS);
        par::each(4 * BANDS, &|job| {
            let (l, b) = (job / BANDS, job % BANDS);
            let rows = b * band..((b + 1) * band).min(rb);
            if rows.is_empty() {
                return;
            }
            let data = unsafe { layers[l].slice(rows.start * rb * 4, rows.len() * rb * 4) };
            let (mut mask, mut touched) = (vec![0u8; rows.len() * rb], Vec::new());
            for &(layer, p, width, white, alpha, out) in queue {
                if layer == l {
                    stroke_on(data, rb, rb, rows.clone(), &mut mask, &mut touched, film, &laid[p], width, white, alpha, out);
                }
            }
        });
    }

    // 4. the halo: the mask, the haze and the core, straight into their surfaces.
    let (zc, oc) = (surf(rr), surf(rr));
    let h_out = 0.5 + 1.2 * fuzz;
    let reach_out = h_out + tuft_k;
    let halo_a = HALO_A * (1.0 - 0.6 * fine);
    let halo_streak = HALO_STREAK * (1.0 + 1.2 * fine);
    let hn = (jround(HALO_HAIR * k_len * px) as i64).max(1);
    let hs1 = (hn + 1) as f64;
    let hsd = (w_sd * (1.0 + (hn as f64 * (2.0 * hn as f64 + 1.0)) / (3.0 * hs1)).sqrt()) / hs1;
    let off = jround(FILM_M * px);
    let (mi_o, zi_o, ci_o) = (pixels(mc), pixels(zc), pixels(oc));
    par::rows(rr, 1, &|ys| {
    let (y0, n) = (ys.start, ys.len() * rr * 4);
    let (mi, zi, ci) = unsafe { (mi_o.slice(y0 * rr * 4, n), zi_o.slice(y0 * rr * 4, n), ci_o.slice(y0 * rr * 4, n)) };
    for y in ys {
        let yy = (y as f64 + 0.5) / px - PAD;
        for x in 0..rr {
            let xx = (x as f64 + 0.5) / px - PAD;
            let k = ((y - y0) * rr + x) * 4;
            // Premultiplied: the mask and the haze white, the core black.
            let d0 = sd_at(xx, yy);
            if d0 >= tuft_k + HALO_CORE {
                mi[k..k + 4].fill(255);
                ci[k + 3] = 255;
                continue;
            }
            let d = if d0 <= -reach_out { d0 } else { d0 + tuft_at(xx, yy, &lock) };
            if d >= 0.0 {
                mi[k..k + 4].fill(255);
                ci[k + 3] = byte(255.0 * smooth(0.25 * HALO_CORE, HALO_CORE, d));
                continue;
            }
            let z = (-d / (2.0 * h_out)).min(1.0);
            let n_b = grid_at(&n_xg, xx, yy) * b3[0] + grid_at(&n_yg, xx, yy) * b3[1];
            zi[k..k + 4].fill(byte(255.0 * HALO_LIFT * z * z * (3.0 - 2.0 * z) * (0.45 + 0.55 * smooth(-0.3, 0.6, n_b))));
            if d <= -h_out {
                continue;
            }
            let o = 1.0 + d / h_out;
            let f = o * o * (3.0 - 2.0 * o);
            let (ux, uy) = free_dir_at(xx, yy);
            let mut acc = 0.0;
            for t in -hn..=hn {
                let sx = jround(x as f64 + off + ux * t as f64);
                let sy = jround(y as f64 + off + uy * t as f64);
                acc += (if sx < 0.0 || sy < 0.0 || sx >= rbf || sy >= rbf { w_mean } else { white[sy as usize * rb + sx as usize] as f64 }) * (1.0 - (t.abs() as f64) / hs1);
            }
            let strand = (acc / hs1 - w_mean) / hsd;
            mi[k..k + 4].fill(byte(255.0 * (f * (halo_a + halo_streak * strand)).max(0.0).min(1.0)));
        }
    }
    });
    let mp = Pen { id: mc as usize, ts: Transform::identity(), join: LineJoin::Miter };
    strokes(&mp, &[(&laid[fringe], (0.08 * px).max(0.35), true, 0.45, false), (&tufts, (0.11 * px).max(0.4), true, 0.8, false)]);
    for b in [pile_h, pile_b, white, strand_buf, seen_all] {
        give(std::ptr::addr_of_mut!(POOL_F32), b);
    }
    give(std::ptr::addr_of_mut!(POOL_I32), own);
    [dc, lc, gc, bc, sc2, mc, zc, oc]
}


#[cfg(test)]
mod hairs_vs_skia {
    use super::*;
    use tiny_skia::{BlendMode, Color, LineCap, Paint, PathBuilder, Pixmap, Shader, Stroke};

    fn skia(p: &P, width: f32, w: u32, alpha: f32, join: LineJoin) -> Pixmap {
        let mut pm = Pixmap::new(w, w).unwrap();
        let path = p.b.clone().finish().unwrap();
        let paint = Paint { shader: Shader::SolidColor(Color::from_rgba(1.0, 1.0, 1.0, alpha).unwrap()), blend_mode: BlendMode::SourceOver, anti_alias: true, force_hq_pipeline: false };
        let st = Stroke { width, miter_limit: 10.0, line_cap: LineCap::Round, line_join: join, dash: None };
        pm.stroke_path(&path, &paint, &st, Transform::identity(), None);
        pm
    }

    fn mine(p: &P, width: f32, w: u32, alpha: f32) -> Vec<u8> {
        let n = (w * w) as usize;
        let mut mask = vec![0u8; n];
        lay(&mut mask, &mut Vec::new(), w as usize, w as usize, 0..w as usize, p, Transform::identity(), width, alpha);
        let a = if width < 1.0 { 255 } else { (alpha * 255.0).round() as u32 };
        mask.iter().map(|&c| (a * c as u32 / 255) as u8).collect()
    }

    fn hairs(seed: u32, curvy: bool) -> P {
        let mut r = seed;
        let mut rnd = || {
            r = r.wrapping_mul(1664525).wrapping_add(1013904223);
            (r >> 8) as f32 / (1u32 << 24) as f32
        };
        let mut p = P::default();
        for _ in 0..300 {
            let (x, y) = (10.0 + rnd() * 100.0, 10.0 + rnd() * 100.0);
            let a = rnd() * 6.283;
            let l = 3.0 + rnd() * 8.0;
            p.mv(x as f64, y as f64);
            if curvy {
                p.qd((x + a.cos() * l * 0.5 + 2.0) as f64, (y + a.sin() * l * 0.5) as f64, (x + a.cos() * l) as f64, (y + a.sin() * l) as f64);
            } else {
                let segs = 3;
                for k in 1..=segs {
                    let t = k as f32 / segs as f32;
                    p.ln((x + a.cos() * l * t) as f64, (y + a.sin() * l * t + (t * 3.0).sin()) as f64);
                }
            }
        }
        p
    }

    #[test]
    fn compare() {
        for &(width, curvy, join) in &[(0.35f32, true, LineJoin::Round), (0.4, true, LineJoin::Round), (0.35f32, true, LineJoin::Miter), (0.6, false, LineJoin::Round), (0.9, false, LineJoin::Round), (1.2, false, LineJoin::Round), (2.0, false, LineJoin::Round)] {
            let p = hairs(7, curvy);
            let a = skia(&p, width, 128, 0.8, join);
            let b = mine(&p, width, 128, 0.8);
            let (mut sa, mut sb, mut diff, mut big) = (0u64, 0u64, 0u64, 0u64);
            for i in 0..(128 * 128) {
                let x = a.data()[i * 4 + 3] as i64;
                let y = b[i] as i64;
                sa += x as u64;
                sb += y as u64;
                diff += (x - y).unsigned_abs();
                if (x - y).abs() > 16 {
                    big += 1;
                }
            }
            eprintln!("width {width} curvy {curvy}: skia total {sa} mine {sb} ({:.3}x), mean |diff| {:.2}, {} px off by >16", sb as f64 / sa.max(1) as f64, diff as f64 / 16384.0, big);
        }
    }
}
