//! The canvas's compositing, by hand: an image drawn into a surface
//! (drawImage), and a path filled with a colour or a linear gradient,
//! by a composite operation, at an alpha, through a clip.
//!
//! tiny-skia draws these through its float pipeline, and an operation
//! that reaches past the shape through a scratch layer the surface's
//! size. In Swarm's runtime that's three to six milliseconds an image
//! and over one a gradient's fill, and a body's picture is twenty of
//! the one and fifty of the other: nearly all of the time it takes.
//!
//! Here a drawing is one pass over the rows it covers. Each row's source
//! pixels are made first (copied where the image lands pixel on pixel,
//! else sampled: nearest, bilinear, or Skia's bicubic; a gradient's from
//! a table), then composed with the surface's, four channels at once.
//! tiny-skia still finds what a path covers, and draws everything else.

use tiny_skia::{Mask, Pixmap, Transform};

/// The composite operations drawn here, as canvas.ts numbers them (lib.rs' blend_of).
pub const SRC_OVER: u32 = 0;
pub const SRC_IN: u32 = 1;
pub const SRC_ATOP: u32 = 3;
pub const DST_OVER: u32 = 4;
pub const DST_IN: u32 = 5;
pub const DST_OUT: u32 = 6;
pub const DST_ATOP: u32 = 7;
pub const PLUS: u32 = 8;
pub const COPY: u32 = 9;

/// Whether the operation is drawn here; others go tiny-skia's way.
pub fn handles(blend: u32) -> bool {
    matches!(blend, SRC_OVER | SRC_IN | SRC_ATOP | DST_OVER | DST_IN | DST_OUT | DST_ATOP | PLUS | COPY)
}

/// The operations that reach past the shape: what the source doesn't cover is cleared.
pub fn clears_outside(blend: u32) -> bool {
    matches!(blend, SRC_IN | DST_IN | DST_ATOP | COPY)
}

/// x / 255, rounded: exact for x up to 255 × 255.
#[inline(always)]
fn div255(x: u32) -> u32 {
    let x = x + 128;
    (x + (x >> 8)) >> 8
}

// ---- A row composed ----

/// A source pixel s and the surface's d, premultiplied, each channel a u32: s scaled by k of 255, composed by the operation M, and as much of that taken as m of 255 says.
#[inline(always)]
fn compose1<const M: u32>(s: [u32; 4], d: [u32; 4], k: u32, m: u32) -> [u32; 4] {
    let s = if k >= 255 { s } else { [div255(s[0] * k), div255(s[1] * k), div255(s[2] * k), div255(s[3] * k)] };
    let (sa, da) = (s[3], d[3]);
    let mut r = [0u32; 4];
    for c in 0..4 {
        r[c] = match M {
            SRC_OVER => s[c] + div255(d[c] * (255 - sa)),
            SRC_IN => div255(s[c] * da),
            SRC_ATOP => div255(s[c] * da + d[c] * (255 - sa)),
            DST_OVER => d[c] + div255(s[c] * (255 - da)),
            DST_IN => div255(d[c] * sa),
            DST_OUT => div255(d[c] * (255 - sa)),
            DST_ATOP => div255(d[c] * sa + s[c] * (255 - da)),
            PLUS => s[c] + d[c],
            _ => s[c],
        }
        .min(255);
        if m < 255 {
            r[c] = div255(d[c] * (255 - m) + r[c] * m);
        }
    }
    // Premultiplied still, each channel rounded on its own.
    [r[0].min(r[3]), r[1].min(r[3]), r[2].min(r[3]), r[3]]
}

#[cfg(target_arch = "wasm32")]
mod simd {
    use super::*;
    use core::arch::wasm32::*;

    #[inline(always)]
    unsafe fn load(p: *const u8) -> v128 {
        u32x4_extend_low_u16x8(u16x8_extend_low_u8x16(v128_load32_zero(p as *const u32)))
    }
    #[inline(always)]
    fn div255w(x: v128) -> v128 {
        let x = u16x8_add(x, u16x8_splat(128));
        u16x8_shr(u16x8_add(x, u16x8_shr(x, 8)), 8)
    }
    /// Each pixel's alpha in its four channels' places: two pixels, their channels u16s.
    #[inline(always)]
    fn alphas(v: v128) -> v128 {
        i16x8_shuffle::<3, 3, 3, 3, 7, 7, 7, 7>(v, v)
    }
    /// Four bytes, each in the four channels' places of its pixel.
    #[inline(always)]
    unsafe fn spread(p: *const u8) -> v128 {
        u8x16_swizzle(v128_load32_zero(p as *const u32), u8x16(0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3))
    }

    /// compose1 for two pixels, their channels u16s: s scaled already.
    #[inline(always)]
    fn compose<const M: u32>(s: v128, d: v128) -> v128 {
        let c255 = u16x8_splat(255);
        let r = match M {
            SRC_OVER => u16x8_add(s, div255w(u16x8_mul(d, u16x8_sub(c255, alphas(s))))),
            SRC_IN => div255w(u16x8_mul(s, alphas(d))),
            SRC_ATOP => div255w(u16x8_add(u16x8_mul(s, alphas(d)), u16x8_mul(d, u16x8_sub(c255, alphas(s))))),
            DST_OVER => u16x8_add(d, div255w(u16x8_mul(s, u16x8_sub(c255, alphas(d))))),
            DST_IN => div255w(u16x8_mul(d, alphas(s))),
            DST_OUT => div255w(u16x8_mul(d, u16x8_sub(c255, alphas(s)))),
            DST_ATOP => div255w(u16x8_add(u16x8_mul(d, alphas(s)), u16x8_mul(s, u16x8_sub(c255, alphas(d))))),
            PLUS => u16x8_add(s, d),
            _ => s,
        };
        u16x8_min(r, c255)
    }

    pub fn row<const M: u32>(dst: &mut [u8], src: &[u8], k: Option<&[u8]>, k_all: u32, mask: Option<&[u8]>) {
        let n = dst.len() / 4;
        // What a clear source pixel leaves as it is, which most of a sprite's box is.
        let skips = matches!(M, SRC_OVER | SRC_ATOP | DST_OVER | DST_OUT | PLUS);
        let mut i = 0;
        unsafe {
            let (dp, sp) = (dst.as_mut_ptr(), src.as_ptr());
            let c255 = u16x8_splat(255);
            let opaque = u32x4_splat(0xff00_0000);
            let kall = u16x8_splat(k_all as u16);
            while i + 4 <= n {
                let s = v128_load(sp.add(i * 4) as *const v128);
                if skips && !v128_any_true(s) {
                    i += 4;
                    continue;
                }
                let at = dp.add(i * 4) as *mut v128;
                // How much of these four is taken: all of each, inside a shape, where nothing scales them.
                let k4 = match k {
                    Some(k) => (k.as_ptr().add(i) as *const u32).read_unaligned(),
                    None => u32::MAX,
                };
                if skips && k4 == 0 {
                    i += 4;
                    continue;
                }
                let scaled = k4 != u32::MAX || k_all < 255;
                if !scaled && mask.is_none() && (M == COPY || M == SRC_OVER && u32x4_all_true(u32x4_eq(v128_and(s, opaque), opaque))) {
                    v128_store(at, s);
                    i += 4;
                    continue;
                }
                let (mut s0, mut s1) = (u16x8_extend_low_u8x16(s), u16x8_extend_high_u8x16(s));
                if scaled {
                    let (mut k0, mut k1) = (kall, kall);
                    if let Some(k) = k {
                        let kv = spread(k.as_ptr().add(i));
                        k0 = u16x8_extend_low_u8x16(kv);
                        k1 = u16x8_extend_high_u8x16(kv);
                        if k_all < 255 {
                            k0 = div255w(u16x8_mul(k0, kall));
                            k1 = div255w(u16x8_mul(k1, kall));
                        }
                    }
                    s0 = div255w(u16x8_mul(s0, k0));
                    s1 = div255w(u16x8_mul(s1, k1));
                }
                let d = v128_load(at as *const v128);
                let (d0, d1) = (u16x8_extend_low_u8x16(d), u16x8_extend_high_u8x16(d));
                let (mut r0, mut r1) = (compose::<M>(s0, d0), compose::<M>(s1, d1));
                if let Some(m) = mask {
                    let mv = spread(m.as_ptr().add(i));
                    let (m0, m1) = (u16x8_extend_low_u8x16(mv), u16x8_extend_high_u8x16(mv));
                    r0 = div255w(u16x8_add(u16x8_mul(d0, u16x8_sub(c255, m0)), u16x8_mul(r0, m0)));
                    r1 = div255w(u16x8_add(u16x8_mul(d1, u16x8_sub(c255, m1)), u16x8_mul(r1, m1)));
                }
                // Premultiplied still, each channel rounded on its own.
                r0 = u16x8_min(r0, alphas(r0));
                r1 = u16x8_min(r1, alphas(r1));
                v128_store(at, u8x16_narrow_i16x8(r0, r1));
                i += 4;
            }
        }
        // What's left of the row, a pixel at a time.
        for i in i..n {
            let kk = match k {
                Some(k) => div255(k[i] as u32 * k_all),
                None => k_all,
            };
            let mm = mask.map_or(255, |m| m[i] as u32);
            let px = |b: &[u8]| [b[i * 4] as u32, b[i * 4 + 1] as u32, b[i * 4 + 2] as u32, b[i * 4 + 3] as u32];
            let r = compose1::<M>(px(src), px(dst), kk, mm);
            for c in 0..4 {
                dst[i * 4 + c] = r[c] as u8;
            }
        }
    }

    /// Four pixels mixed: p's two and the two a stride on, tx of 256 across and ty of 256 down.
    #[inline(always)]
    pub unsafe fn bilinear(p: *const u8, stride: usize, tx: u32, ty: u32) -> u32 {
        let (t8, b8) = ((p as *const u64).read_unaligned(), (p.add(stride) as *const u64).read_unaligned());
        // Four clear pixels weigh to clear.
        if t8 | b8 == 0 {
            return 0;
        }
        let half = u16x8_splat(128);
        let top = u16x8_extend_low_u8x16(u64x2_replace_lane::<0>(u64x2_splat(0), t8));
        let bottom = u16x8_extend_low_u8x16(u64x2_replace_lane::<0>(u64x2_splat(0), b8));
        let v = u16x8_shr(u16x8_add(u16x8_add(u16x8_mul(top, u16x8_splat(256 - ty as u16)), u16x8_mul(bottom, u16x8_splat(ty as u16))), half), 8);
        let right = i64x2_shuffle::<1, 1>(v, v);
        let h = u16x8_shr(u16x8_add(u16x8_add(u16x8_mul(v, u16x8_splat(256 - tx as u16)), u16x8_mul(right, u16x8_splat(tx as u16))), half), 8);
        u32x4_extract_lane::<0>(u8x16_narrow_i16x8(h, h))
    }

    /// Skia's bicubic of sixteen pixels wholly within the source, from p, the first of them: wx and wy their weights across and down, of 1 << 14.
    #[inline(always)]
    pub unsafe fn bicubic_within(p: *const u8, stride: usize, wx: &[i16; 4], wy: &[i16; 4]) -> u32 {
        // Each row's four pixels as pairs of a channel, so that a dot product weighs two pixels' at once.
        let pairs = u8x16(0, 4, 1, 5, 2, 6, 3, 7, 8, 12, 9, 13, 10, 14, 11, 15);
        let w01 = i16x8(wx[0], wx[1], wx[0], wx[1], wx[0], wx[1], wx[0], wx[1]);
        let w23 = i16x8(wx[2], wx[3], wx[2], wx[3], wx[2], wx[3], wx[2], wx[3]);
        let rows = [0, 1, 2, 3].map(|j| v128_load(p.add(j * stride) as *const v128));
        // Sixteen clear pixels, as much of a sprite's or a texture's square is, weigh to clear.
        if !v128_any_true(v128_or(v128_or(rows[0], rows[1]), v128_or(rows[2], rows[3]))) {
            return 0;
        }
        let mut acc = i32x4_splat(0);
        for (j, w) in wy.iter().enumerate() {
            let r = u8x16_swizzle(rows[j], pairs);
            let h = i32x4_add(i32x4_dot_i16x8(u16x8_extend_low_u8x16(r), w01), i32x4_dot_i16x8(u16x8_extend_high_u8x16(r), w23));
            acc = i32x4_add(acc, i32x4_mul(i32x4_shr(i32x4_add(h, i32x4_splat(32)), 6), i32x4_splat(*w as i32)));
        }
        // As Skia keeps a bicubic's overshoot: alpha within its range, colour within alpha.
        let v = i32x4_max(i32x4_shr(i32x4_add(acc, i32x4_splat(1 << 21)), 22), i32x4_splat(0));
        let v = i32x4_min(v, i32x4_splat(i32x4_extract_lane::<3>(v).min(255)));
        let n = i16x8_narrow_i32x4(v, v);
        u32x4_extract_lane::<0>(u8x16_narrow_i16x8(n, n))
    }

    /// Skia's bicubic of the sixteen pixels round a point: wx and wy their weights across and down, at[j][i] their places.
    #[inline(always)]
    pub unsafe fn bicubic(data: *const u8, at: &[[usize; 4]; 4], wx: &[f32; 4], wy: &[f32; 4]) -> u32 {
        let mut acc = f32x4_splat(0.0);
        for j in 0..4 {
            let mut line = f32x4_splat(0.0);
            for i in 0..4 {
                line = f32x4_add(line, f32x4_mul(f32x4_convert_i32x4(load(data.add(at[j][i]))), f32x4_splat(wx[i])));
            }
            acc = f32x4_add(acc, f32x4_mul(line, f32x4_splat(wy[j])));
        }
        // As Skia keeps a bicubic's overshoot: alpha within its range, colour within alpha.
        let acc = f32x4_max(acc, f32x4_splat(0.0));
        let a = f32x4_extract_lane::<3>(acc).min(255.0);
        let acc = f32x4_min(acc, f32x4_splat(a));
        let v = i32x4_trunc_sat_f32x4(f32x4_add(acc, f32x4_splat(0.5)));
        let n = i16x8_narrow_i32x4(v, v);
        u32x4_extract_lane::<0>(u8x16_narrow_i16x8(n, n))
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod simd {
    use super::*;

    pub fn row<const M: u32>(dst: &mut [u8], src: &[u8], k: Option<&[u8]>, k_all: u32, mask: Option<&[u8]>) {
        for i in 0..dst.len() / 4 {
            let kk = match k {
                Some(k) => (k[i] as u32 * k_all + 127) / 255,
                None => k_all,
            };
            let mm = mask.map_or(255, |m| m[i] as u32);
            let px = |b: &[u8]| [b[i * 4] as u32, b[i * 4 + 1] as u32, b[i * 4 + 2] as u32, b[i * 4 + 3] as u32];
            let r = compose1::<M>(px(src), px(dst), kk, mm);
            for c in 0..4 {
                dst[i * 4 + c] = r[c] as u8;
            }
        }
    }

    pub unsafe fn bilinear(p: *const u8, stride: usize, tx: u32, ty: u32) -> u32 {
        let get = |q: *const u8| (q as *const u32).read_unaligned();
        mix(mix(get(p), get(p.add(4)), tx), mix(get(p.add(stride)), get(p.add(stride + 4)), tx), ty)
    }

    pub unsafe fn bicubic_within(p: *const u8, stride: usize, wx: &[i16; 4], wy: &[i16; 4]) -> u32 {
        let mut acc = [0i64; 4];
        for j in 0..4 {
            for i in 0..4 {
                for c in 0..4 {
                    acc[c] += *p.add(j * stride + i * 4 + c) as i64 * wx[i] as i64 * wy[j] as i64;
                }
            }
        }
        let b = |v: i64, top: i64| ((v + (1 << 27)) >> 28).clamp(0, top) as u32;
        let a = b(acc[3], 255);
        b(acc[0], a as i64) | b(acc[1], a as i64) << 8 | b(acc[2], a as i64) << 16 | a << 24
    }

    pub unsafe fn bicubic(data: *const u8, at: &[[usize; 4]; 4], wx: &[f32; 4], wy: &[f32; 4]) -> u32 {
        let mut acc = [0f32; 4];
        for j in 0..4 {
            for i in 0..4 {
                for c in 0..4 {
                    acc[c] += *data.add(at[j][i] + c) as f32 * wx[i] * wy[j];
                }
            }
        }
        let a = acc[3].clamp(0.0, 255.0);
        let b = |v: f32| (v.clamp(0.0, a) + 0.5) as u32;
        b(acc[0]) | b(acc[1]) << 8 | b(acc[2]) << 16 | b(acc[3]) << 24
    }
}

/// A row of src composed onto dst by the operation: each source pixel scaled by k_all of 255, and by k's of 255 where given (how much of the pixel the shape covers); through mask, where given.
pub fn row(blend: u32, dst: &mut [u8], src: &[u8], k: Option<&[u8]>, k_all: u32, mask: Option<&[u8]>) {
    match blend {
        SRC_OVER => simd::row::<SRC_OVER>(dst, src, k, k_all, mask),
        SRC_IN => simd::row::<SRC_IN>(dst, src, k, k_all, mask),
        SRC_ATOP => simd::row::<SRC_ATOP>(dst, src, k, k_all, mask),
        DST_OVER => simd::row::<DST_OVER>(dst, src, k, k_all, mask),
        DST_IN => simd::row::<DST_IN>(dst, src, k, k_all, mask),
        DST_OUT => simd::row::<DST_OUT>(dst, src, k, k_all, mask),
        DST_ATOP => simd::row::<DST_ATOP>(dst, src, k, k_all, mask),
        PLUS => simd::row::<PLUS>(dst, src, k, k_all, mask),
        _ => simd::row::<COPY>(dst, src, k, k_all, mask),
    }
}

/// A row of dst cleared between x0 and x1, as much as the clip says.
fn clear_row(dst: &mut [u8], mask: Option<&[u8]>, x0: usize, x1: usize) {
    match mask {
        None => dst[x0 * 4..x1 * 4].fill(0),
        Some(m) => {
            for x in x0..x1 {
                let keep = 255 - m[x] as u32;
                for c in 0..4 {
                    dst[x * 4 + c] = div255(dst[x * 4 + c] as u32 * keep) as u8;
                }
            }
        }
    }
}

/// What an operation that reaches past the shape does outside the box (bx0, by0)–(bx1, by1) the shape is in: clears it.
fn clear_outside(ddata: &mut [u8], mdata: Option<&[u8]>, w: usize, h: usize, bx0: usize, by0: usize, bx1: usize, by1: usize) {
    for y in 0..h {
        let row = &mut ddata[y * w * 4..(y + 1) * w * 4];
        let m = mdata.map(|m| &m[y * w..(y + 1) * w]);
        if y < by0 || y >= by1 || bx0 >= bx1 {
            clear_row(row, m, 0, w);
        } else {
            clear_row(row, m, 0, bx0);
            clear_row(row, m, bx1, w);
        }
    }
}

/// clear_outside on the rows ys alone: a band's.
#[allow(clippy::too_many_arguments)]
pub fn clear_outside_rows(dout: crate::par::Out<u8>, mdata: Option<&[u8]>, w: usize, ys: std::ops::Range<usize>, bx0: usize, by0: usize, bx1: usize, by1: usize) {
    for y in ys {
        let row = unsafe { dout.slice(y * w * 4, w * 4) };
        let m = mdata.map(|m| &m[y * w..(y + 1) * w]);
        if y < by0 || y >= by1 || bx0 >= bx1 {
            clear_row(row, m, 0, w);
        } else {
            clear_row(row, m, 0, bx0);
            clear_row(row, m, bx1, w);
        }
    }
}

/// The rows' scratch: a row of source pixels and how much of each is taken, kept between drawings.
pub struct Scratch {
    px: Vec<u8>,
    k: Vec<u8>,
}

impl Scratch {
    pub const fn new() -> Self {
        Scratch { px: Vec::new(), k: Vec::new() }
    }
    fn room(&mut self, n: usize) {
        if self.px.len() < n * 4 {
            self.px.resize(n * 4, 0);
            self.k.resize(n, 0);
        }
    }
}

/// A draw this many pixels or more is split into bands of rows, on the module's threads.
const PAR_MIN: usize = 24 << 10;

/// f over the rows ys, each n pixels: on this thread with sc, or in bands on the module's threads, each with a scratch of its own, where they're many.
fn bands(sc: &mut Scratch, ys: std::ops::Range<usize>, n: usize, f: &(dyn Fn(&mut Scratch, std::ops::Range<usize>) + Sync)) {
    if ys.len() * n < PAR_MIN {
        f(sc, ys);
        return;
    }
    let y0 = ys.start;
    crate::par::rows(ys.len(), 1, &|r| f(&mut Scratch::new(), y0 + r.start..y0 + r.end));
}

// ---- drawImage ----

/// Skia's bicubic (Mitchell, B = C = 1/3): the weights of the four pixels round a point t of the way between the middle two.
#[inline(always)]
fn cubic(t: f32) -> [f32; 4] {
    let near = |t: f32| 1.0 / 18.0 + t * (9.0 / 18.0 + t * (27.0 / 18.0 - t * (21.0 / 18.0)));
    let far = |t: f32| t * t * (t * (7.0 / 18.0) - 6.0 / 18.0);
    [far(1.0 - t), near(1.0 - t), near(t), far(t)]
}

/// The bicubic's weights for each 256th of the way between two pixels, of 1 << 14, summing to it.
fn cubics() -> &'static [[i16; 4]; 256] {
    static mut TABLE: Option<[[i16; 4]; 256]> = None;
    unsafe {
        let t = &mut *std::ptr::addr_of_mut!(TABLE);
        t.get_or_insert_with(|| {
            let mut all = [[0i16; 4]; 256];
            for (i, w) in all.iter_mut().enumerate() {
                let f = cubic(i as f32 / 256.0);
                for k in 0..4 {
                    w[k] = (f[k] * 16384.0).round() as i16;
                }
                // What rounding left over goes to the heaviest.
                let most = if w[1] >= w[2] { 1 } else { 2 };
                w[most] += 16384 - w.iter().map(|&v| v as i32).sum::<i32>() as i16;
            }
            all
        })
    }
}

/// Two pixels mixed, t of 256 of the second: their four channels in two halves of a u32 each.
#[inline(always)]
fn mix(p0: u32, p1: u32, t: u32) -> u32 {
    const LO: u32 = 0x00ff_00ff;
    let rb = ((p0 & LO) * (256 - t) + (p1 & LO) * t + 0x0080_0080) >> 8 & LO;
    let ag = (((p0 >> 8) & LO) * (256 - t) + ((p1 >> 8) & LO) * t + 0x0080_0080) & !LO;
    rb | ag
}

/// Draws src's rectangle (sx, sy, sw, sh) into dst's (dx, dy, dw, dh) under ts. False where it isn't drawn here (an operation or a transform it doesn't take): nothing is drawn then.
#[allow(clippy::too_many_arguments)]
/// A drawImage by hand, made ready (ImageJob::new): what each band of
/// the device's rows needs to compose its rows (rows), and to clear them
/// outside the image's box where the operation reaches past it (clear).
pub struct ImageJob<'a> {
    sdata: &'a [u8],
    mdata: Option<&'a [u8]>,
    iw: usize,
    ih: usize,
    w: usize,
    pub bx0: usize,
    pub by0: usize,
    pub bx1: usize,
    pub by1: usize,
    blend: u32,
    k_all: u32,
    pub outside: bool,
    quality: u32,
    /// Pixel on pixel, all of it within the source: where the device's (0, 0) is in it, and the box's first column there.
    straight: Option<(i64, i64)>,
    inv: Transform,
    src_box: (f32, f32, f32, f32),
}

impl<'a> ImageJob<'a> {
    /// src's rectangle (sx, sy, sw, sh) into the device's (dx, dy, dw, dh) of a w × h surface, in the transform; None where it isn't drawn by hand.
    #[allow(clippy::too_many_arguments)]
    pub fn new(w: usize, h: usize, src: &'a Pixmap, sx: f32, sy: f32, sw: f32, sh: f32, dx: f32, dy: f32, dw: f32, dh: f32, ts: Transform, alpha: f32, blend: u32, mask: Option<&'a Mask>, quality: u32) -> Option<ImageJob<'a>> {
        if !handles(blend) {
            return None;
        }
        let (iw, ih) = (src.width() as usize, src.height() as usize);
        if mask.is_some_and(|m| m.width() as usize != w || m.height() as usize != h) {
            return None;
        }
        // The source's pixels to the device's, and back.
        let to = ts.pre_translate(dx, dy).pre_scale(dw / sw, dh / sh).pre_translate(-sx, -sy);
        let inv = to.invert()?;
        if ![to.sx, to.kx, to.ky, to.sy, to.tx, to.ty, inv.sx, inv.kx, inv.ky, inv.sy, inv.tx, inv.ty].iter().all(|v| v.is_finite() && v.abs() < 16384.0) {
            return None;
        }
        let k_all = (alpha.clamp(0.0, 1.0) * 255.0 + 0.5) as u32;
        // The device's box of the rectangle drawn.
        let (mut x0f, mut y0f, mut x1f, mut y1f) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for (px, py) in [(sx, sy), (sx + sw, sy), (sx, sy + sh), (sx + sw, sy + sh)] {
            let (qx, qy) = (to.sx * px + to.kx * py + to.tx, to.ky * px + to.sy * py + to.ty);
            x0f = x0f.min(qx);
            x1f = x1f.max(qx);
            y0f = y0f.min(qy);
            y1f = y1f.max(qy);
        }
        let bx0 = (x0f.floor().max(0.0) as usize).min(w);
        let by0 = (y0f.floor().max(0.0) as usize).min(h);
        let bx1 = (x1f.ceil().max(0.0) as usize).min(w);
        let by1 = (y1f.ceil().max(0.0) as usize).min(h);
        // Pixel on pixel, all of it within the source: its rows composed as they are.
        let whole = |v: f32| (v - v.round()).abs() < 1e-4;
        let mut straight = None;
        if to.kx == 0.0 && to.ky == 0.0 && (to.sx - 1.0).abs() < 1e-6 && (to.sy - 1.0).abs() < 1e-6 && whole(to.tx) && whole(to.ty) && whole(sx) && whole(sy) && whole(sw) && whole(sh) {
            let (ox, oy) = (to.tx.round() as i64, to.ty.round() as i64);
            let (u0, u1) = (bx0 as i64 - ox, bx1 as i64 - ox);
            let (v0, v1) = (by0 as i64 - oy, by1 as i64 - oy);
            if u0 >= 0 && v0 >= 0 && u1 <= iw as i64 && v1 <= ih as i64 {
                straight = Some((ox, oy));
            }
        }
        Some(ImageJob { sdata: src.data(), mdata: mask.map(|m| m.data()), iw, ih, w, bx0, by0, bx1, by1, blend, k_all, outside: clears_outside(blend), quality, straight, inv, src_box: (sx, sy, sw, sh) })
    }

    /// The rows ys cleared outside the box, where the operation reaches past it.
    pub fn clear(&self, dout: crate::par::Out<u8>, ys: std::ops::Range<usize>) {
        if self.outside {
            clear_outside_rows(dout, self.mdata, self.w, ys, self.bx0, self.by0, self.bx1, self.by1);
        }
    }

    /// The rows ys (of the device's) composed, within the box.
    pub fn rows(&self, sc: &mut Scratch, dout: crate::par::Out<u8>, ys: std::ops::Range<usize>) {
        let (w, iw, bx0, bx1) = (self.w, self.iw, self.bx0, self.bx1);
        let ys = ys.start.max(self.by0)..ys.end.min(self.by1);
        if bx0 >= bx1 || ys.is_empty() {
            return;
        }
        let n = bx1 - bx0;
        let (sdata, mdata, blend, k_all) = (self.sdata, self.mdata, self.blend, self.k_all);
        if let Some((ox, oy)) = self.straight {
            let u0 = bx0 as i64 - ox;
            for y in ys {
                let v = (y as i64 - oy) as usize;
                let srow = &sdata[(v * iw + u0 as usize) * 4..(v * iw + u0 as usize + n) * 4];
                let drow = unsafe { dout.slice((y * w + bx0) * 4, n * 4) };
                let m = mdata.map(|m| &m[y * w + bx0..y * w + bx1]);
                if blend == COPY && k_all >= 255 && m.is_none() {
                    drow.copy_from_slice(srow);
                } else {
                    row(blend, drow, srow, None, k_all, m);
                }
            }
            return;
        }
        // Sampled: each device pixel's middle carried back into the source,
        // in 16.16. How much of a pixel the rectangle's edge covers is told
        // from how far inside it the pixel's middle is, in pixels: exact
        // where the transform keeps the axes, close where it leans.
        let (inv, (sx, sy, sw, sh), quality, outside) = (self.inv, self.src_box, self.quality, self.outside);
        let ih = self.ih;
        const ONE: f32 = 65536.0;
        let fx = |v: f32| (v * ONE).round() as i64;
        let (dux, dvx) = (fx(inv.sx), fx(inv.ky));
        let inv_fu = (ONE / (inv.sx.abs() + inv.kx.abs()).max(1e-6)).min(1e9) as i64;
        let inv_fv = (ONE / (inv.ky.abs() + inv.sy.abs()).max(1e-6)).min(1e9) as i64;
        let (su0, su1, sv0, sv1) = (fx(sx), fx(sx + sw), fx(sy), fx(sy + sh));
        let (umax, vmax) = (iw as i64 - 1, ih as i64 - 1);
        let at = |x: i64, y: i64| -> usize { (y.clamp(0, vmax) as usize * iw + x.clamp(0, umax) as usize) * 4 };
        let get = |i: usize| -> u32 { u32::from_le_bytes([sdata[i], sdata[i + 1], sdata[i + 2], sdata[i + 3]]) };
        // A pixel this far inside the rectangle, each way, is wholly inside it.
        let (hu, hv) = (fx((inv.sx.abs() + inv.kx.abs()) * 0.5), fx((inv.ky.abs() + inv.sy.abs()) * 0.5));
        let weights = cubics();
        let stride = iw * 4;
        sc.room(n);
        let sp = sdata.as_ptr();
        let (pxp, kp) = (sc.px.as_mut_ptr() as *mut u32, sc.k.as_mut_ptr());
        for y in ys {
            let (cx, cy) = (bx0 as f32 + 0.5, y as f32 + 0.5);
            let mut u = fx(inv.sx * cx + inv.kx * cy + inv.tx);
            let mut v = fx(inv.ky * cx + inv.sy * cy + inv.ty);
            let (mut first, mut last) = (n, 0);
            for i in 0..n {
                let (pu, pv) = (u, v);
                u += dux;
                v += dvx;
                let (u0, u1, v0, v1) = (pu - su0, su1 - pu, pv - sv0, sv1 - pv);
                let edge = if u0 >= hu && u1 >= hu && v0 >= hv && v1 >= hv {
                    255
                } else {
                    // Its middle's depth inside the rectangle, in device pixels, from half a pixel outside (0) to half inside (1).
                    let eu = ((u0.min(u1) * inv_fu >> 16) + 32768).clamp(0, 65536);
                    let ev = ((v0.min(v1) * inv_fv >> 16) + 32768).clamp(0, 65536);
                    (((eu * ev) >> 24) as u32).min(255)
                };
                // Within sc.px and sc.k, which room(n) made n long.
                unsafe { *kp.add(i) = edge as u8 };
                if edge == 0 {
                    unsafe { pxp.add(i).write_unaligned(0) };
                    continue;
                }
                first = first.min(i);
                last = i + 1;
                let p = match quality {
                    0 => get(at(pu >> 16, pv >> 16)),
                    1 => {
                        let (qu, qv) = (pu - 32768, pv - 32768);
                        let (x0, y0) = (qu >> 16, qv >> 16);
                        let (tx, ty) = (((qu >> 8) & 255) as u32, ((qv >> 8) & 255) as u32);
                        if x0 >= 0 && x0 < umax && y0 >= 0 && y0 < vmax {
                            // The four are within the source.
                            unsafe { simd::bilinear(sp.add((y0 as usize * iw + x0 as usize) * 4), stride, tx, ty) }
                        } else {
                            let top = mix(get(at(x0, y0)), get(at(x0 + 1, y0)), tx);
                            let bottom = mix(get(at(x0, y0 + 1)), get(at(x0 + 1, y0 + 1)), tx);
                            mix(top, bottom, ty)
                        }
                    }
                    _ => {
                        let (qu, qv) = (pu - 32768, pv - 32768);
                        let (x0, y0) = (qu >> 16, qv >> 16);
                        if x0 >= 1 && x0 + 2 <= umax && y0 >= 1 && y0 + 2 <= vmax {
                            // The sixteen are within the source.
                            unsafe { simd::bicubic_within(sp.add(((y0 as usize - 1) * iw + x0 as usize - 1) * 4), stride, &weights[((qu >> 8) & 255) as usize], &weights[((qv >> 8) & 255) as usize]) }
                        } else {
                            let (wx, wy) = (cubic((qu & 65535) as f32 * (1.0 / ONE)), cubic((qv & 65535) as f32 * (1.0 / ONE)));
                            let mut places = [[0usize; 4]; 4];
                            for (j, line) in places.iter_mut().enumerate() {
                                for (i, place) in line.iter_mut().enumerate() {
                                    *place = at(x0 + i as i64 - 1, y0 + j as i64 - 1);
                                }
                            }
                            unsafe { simd::bicubic(sp, &places, &wx, &wy) }
                        }
                    }
                };
                unsafe { pxp.add(i).write_unaligned(p) };
            }
            // What the rectangle leaves of the row: nothing to compose, unless the operation clears there.
            let (a, b) = if outside { (0, n) } else { (first, last) };
            if a >= b {
                continue;
            }
            // This band's own row.
            let drow = unsafe { dout.slice((y * w + bx0 + a) * 4, (b - a) * 4) };
            let m = mdata.map(|m| &m[y * w + bx0 + a..y * w + bx0 + b]);
            row(blend, drow, &sc.px[a * 4..b * 4], Some(&sc.k[a..b]), k_all, m);
        }
    }
}

/// Draws src's rectangle (sx, sy, sw, sh) into dst's (dx, dy, dw, dh), in the transform, by the operation, at alpha, through the clip: false where it isn't drawn by hand (then nothing is).
#[allow(clippy::too_many_arguments)]
pub fn image(sc: &mut Scratch, dst: &mut Pixmap, src: &Pixmap, sx: f32, sy: f32, sw: f32, sh: f32, dx: f32, dy: f32, dw: f32, dh: f32, ts: Transform, alpha: f32, blend: u32, mask: Option<&Mask>, quality: u32) -> bool {
    let (w, h) = (dst.width() as usize, dst.height() as usize);
    let Some(job) = ImageJob::new(w, h, src, sx, sy, sw, sh, dx, dy, dw, dh, ts, alpha, blend, mask, quality) else { return false };
    let dout = crate::par::Out::new(dst.data_mut());
    job.clear(dout, 0..h);
    if job.bx0 >= job.bx1 || job.by0 >= job.by1 {
        return true;
    }
    // By bands of rows, on the module's threads where they're many.
    bands(sc, job.by0..job.by1, job.bx1 - job.bx0, &|sc, ys| job.rows(sc, dout, ys));
    true
}

// ---- A path filled ----

/// What fills a path here: a colour, or a linear gradient's table of them along its line, each premultiplied r | g << 8 | b << 16 | a << 24.
pub enum Ink {
    Solid(u32),
    /// The table, and where a device pixel's middle is along the line, in table steps: t = ax·x + ay·y + c.
    Linear { table: Vec<u32>, ax: f64, ay: f64, c: f64 },
}

/// A straight RGBA colour of 0 to 1, at alpha, as a premultiplied pixel.
pub fn pixel(c: [f32; 4], alpha: f32) -> u32 {
    let a = (c[3] * alpha).clamp(0.0, 1.0);
    let b = |v: f32| ((v.clamp(0.0, 1.0) * a * 255.0 + 0.5) as u32).min(255);
    b(c[0]) | b(c[1]) << 8 | b(c[2]) << 16 | ((a * 255.0 + 0.5) as u32).min(255) << 24
}

/// As many steps as a gradient's table has: more than the pixels its line crosses on any avatar.
pub const STEPS: usize = 512;

/// A linear gradient's table: its stops' colours (straight RGBA, at alpha) along its line, padded past its ends.
pub fn table(stops: &[(f32, [f32; 4])], alpha: f32) -> Vec<u32> {
    let mut t = Vec::with_capacity(STEPS);
    let mut j = 0;
    for i in 0..STEPS {
        let at = i as f32 / (STEPS - 1) as f32;
        while j + 1 < stops.len() && stops[j + 1].0 <= at {
            j += 1;
        }
        let c = if at <= stops[0].0 || j + 1 >= stops.len() {
            stops[if at <= stops[0].0 { 0 } else { stops.len() - 1 }].1
        } else {
            let (a, b) = (stops[j], stops[j + 1]);
            let u = if b.0 > a.0 { (at - a.0) / (b.0 - a.0) } else { 1.0 };
            [a.1[0] + (b.1[0] - a.1[0]) * u, a.1[1] + (b.1[1] - a.1[1]) * u, a.1[2] + (b.1[2] - a.1[2]) * u, a.1[3] + (b.1[3] - a.1[3]) * u]
        };
        t.push(pixel(c, alpha));
    }
    t
}

/// Fills what cover says of dst (a path's coverage: rows of the surface's width from row cover_y0, as many as its box has) with ink, by the operation, through the clip; the path's box on the device is (x0, y0)–(x1, y1).
/// Where hide is given (the surface's pixels, and this fill's place t in
/// a run, from 1), a pixel it holds past t is left: a later fill of the
/// run covers it wholly in an opaque colour, so nothing drawn there
/// before shows.
#[allow(clippy::too_many_arguments)]
pub fn fill(sc: &mut Scratch, dst: &mut Pixmap, cover: &[u8], cover_y0: usize, ink: &Ink, blend: u32, mask: Option<&Mask>, x0: usize, y0: usize, x1: usize, y1: usize, hide: Option<(&[u16], u16)>) {
    let (w, h) = (dst.width() as usize, dst.height() as usize);
    let mdata = mask.map(|m| m.data());
    let ddata = dst.data_mut();
    let (bx0, by0, bx1, by1) = (x0.min(w), y0.min(h), x1.min(w), y1.min(h));
    let outside = clears_outside(blend);
    if outside {
        clear_outside(ddata, mdata, w, h, bx0, by0, bx1, by1);
    }
    if bx0 >= bx1 || by0 >= by1 {
        return;
    }
    let dout = crate::par::Out::new(ddata);
    bands(sc, by0..by1, bx1 - bx0, &|sc, ys| fill_rows(sc, dout, w, ys, cover, cover_y0, ink, blend, mdata, bx0, bx1, hide));
}

/// Which of the eight pixels from i a fill composes, bit j for pixel i + j:
/// those no later fill of its run hides (hr ≤ t) that it covers, or all
/// of those where its operation reaches past it.
#[inline(always)]
fn shown8(hr: &[u16], k: &[u8], i: usize, t: u16, outside: bool) -> u32 {
    debug_assert!(i + 8 <= hr.len() && i + 8 <= k.len());
    #[cfg(target_arch = "wasm32")]
    unsafe {
        use core::arch::wasm32::*;
        let h = v128_load(hr.as_ptr().add(i) as *const v128);
        let open = i16x8_bitmask(u16x8_le(h, u16x8_splat(t))) as u32;
        if outside {
            return open;
        }
        let kv = v128_load64_zero(k.as_ptr().add(i) as *const u64);
        open & (u8x16_bitmask(u8x16_ne(kv, u8x16_splat(0))) as u32 & 0xff)
    }
    #[cfg(not(target_arch = "wasm32"))]
    (0..8).fold(0, |m, j| m | (((hr[i + j] <= t && (outside || k[i + j] != 0)) as u32) << j))
}

/// fill's rows ys (within its box's), into dst's pixels (w wide): a band's.
#[allow(clippy::too_many_arguments)]
pub fn fill_rows(sc: &mut Scratch, dout: crate::par::Out<u8>, w: usize, ys: std::ops::Range<usize>, cover: &[u8], cover_y0: usize, ink: &Ink, blend: u32, mdata: Option<&[u8]>, bx0: usize, bx1: usize, hide: Option<(&[u16], u16)>) {
    let n = bx1 - bx0;
    if n == 0 {
        return;
    }
    let outside = clears_outside(blend);
    sc.room(n);
    if let Ink::Solid(p) = ink {
        for i in 0..n {
            sc.px[i * 4..i * 4 + 4].copy_from_slice(&p.to_le_bytes());
        }
    }
    for y in ys {
        let cy = y - cover_y0;
        let k = &cover[cy * w + bx0..cy * w + bx1];
        // The row's covered run: most rows of a body's box are clear at their ends.
        let (a, b) = if outside {
            (0, n)
        } else {
            // Eight pixels at a look from each end, then one by one.
            let clear = |i: usize| i + 8 <= n && u64::from_le_bytes(k[i..i + 8].try_into().unwrap()) == 0;
            let (mut a, mut b) = (0, n);
            while clear(a) {
                a += 8;
            }
            while b >= a + 8 && clear(b - 8) {
                b -= 8;
            }
            while a < b && k[a] == 0 {
                a += 1;
            }
            while b > a && k[b - 1] == 0 {
                b -= 1;
            }
            if a >= b {
                continue;
            }
            (a, b)
        };
        // Its runs to compose: all of it, or what no later fill hides.
        let mut at = a;
        let hr = hide.map(|(hb, t)| (&hb[y * w + bx0..y * w + bx1], t));
        loop {
            let (s, e) = match hr {
                None => {
                    if at > a {
                        break;
                    }
                    at = b;
                    (a, b)
                }
                Some((hr, t)) => {
                    let shown = |i: usize| hr[i] <= t && (outside || k[i] != 0);
                    // Eight at a look, then one by one: most of a slice's box is hidden or bare.
                    let mut i = at;
                    while i + 8 <= b {
                        let m = shown8(hr, k, i, t, outside);
                        if m != 0 {
                            i += m.trailing_zeros() as usize;
                            break;
                        }
                        i += 8;
                    }
                    while i < b && !shown(i) {
                        i += 1;
                    }
                    let s = i;
                    while i + 8 <= b {
                        let m = shown8(hr, k, i, t, outside);
                        if m != 0xff {
                            i += (!m).trailing_zeros() as usize;
                            break;
                        }
                        i += 8;
                    }
                    while i < b && shown(i) {
                        i += 1;
                    }
                    at = i;
                    if s >= i {
                        break;
                    }
                    (s, i)
                }
            };
            if let Ink::Linear { table, ax, ay, c } = ink {
                // Along the line in table steps of 65536ths, a step a pixel; past either end, that end's colour. A line a few pixels long is a hundred steps a pixel: 64 bits, where 32 clipped it. From the run's start as stepping from the row's.
                const FAR: f64 = (1u64 << 60) as f64;
                let t0 = ((ax * ((bx0 + a) as f64 + 0.5) + ay * (y as f64 + 0.5) + c) * 65536.0).clamp(-FAR, FAR) as i64;
                let dt = (ax * 65536.0).clamp(-FAR / 65536.0, FAR / 65536.0) as i64;
                let mut t = t0.wrapping_add(dt.wrapping_mul((s - a) as i64));
                let top = ((table.len() - 1) as i64) << 16;
                let (out, tp) = (sc.px.as_mut_ptr() as *mut u32, table.as_ptr());
                for i in s..e {
                    // Within the table, and within sc.px, which room(n) made n long.
                    unsafe { out.add(i).write_unaligned(*tp.add(((t.max(0).min(top) + 32768) >> 16) as usize)) };
                    t = t.wrapping_add(dt);
                }
            }
            // This band's own row.
            let drow = unsafe { dout.slice((y * w + bx0 + s) * 4, (e - s) * 4) };
            let m = mdata.map(|m| &m[y * w + bx0 + s..y * w + bx0 + e]);
            row(blend, drow, &sc.px[s * 4..e * 4], Some(&k[s..e]), 255, m);
        }
    }
}
