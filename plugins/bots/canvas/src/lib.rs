//! A 2D canvas for the plugin's QuickJS, on tiny-skia: surfaces (an
//! OffscreenCanvas's pixels), paths filled and stroked with a colour, a
//! gradient or a pattern, images drawn, clips, every composite operation
//! the avatars' renderer uses, and pixels read and written. canvas.ts is
//! the canvas API over it; it keeps a context's state (its transform,
//! alpha, styles, clip) and sends each drawing with what it needs.
//!
//! Paths come in as f32s in the input buffer (buf): 0 x y move, 1 x y
//! line, 2 cx cy x y quadratic, 3 c1x c1y c2x c2y x y cubic, 4 close.
//! Colours are premultiplied in the surfaces, as tiny-skia and a browser
//! keep them; read and written as ImageData has them, straight.

mod form;
mod fur;
mod matcap;

use tiny_skia::{
    BlendMode, Color, FillRule, FilterQuality, GradientStop, LineCap, LineJoin, LinearGradient, Mask, Paint, Path, PathBuilder, Pattern, Pixmap, PixmapPaint, Point, RadialGradient, Rect, Shader, SpreadMode, Stroke, StrokeDash, Transform,
};

pub(crate) struct Canvas {
    pub(crate) surfaces: Vec<Option<Pixmap>>,
    masks: Vec<Option<Mask>>,
    input: Vec<u8>,
    out: Vec<u8>,
    paint: Style,
    /// A scratch surface for composite operations that reach past the shape.
    layer: Option<Pixmap>,
}

#[derive(Clone)]
enum Style {
    Solid([f32; 4]),
    Linear { p0: (f32, f32), p1: (f32, f32), stops: Vec<(f32, [f32; 4])> },
    Radial { f: (f32, f32), c: (f32, f32), r0: f32, r: f32, stops: Vec<(f32, [f32; 4])> },
    Pattern { surface: usize, repeat: bool, ts: Transform },
}

static mut CANVAS: Option<Canvas> = None;

pub(crate) fn cv() -> &'static mut Canvas {
    unsafe {
        let c = &mut *std::ptr::addr_of_mut!(CANVAS);
        c.get_or_insert_with(|| Canvas { surfaces: Vec::new(), masks: Vec::new(), input: Vec::new(), out: Vec::new(), paint: Style::Solid([0.0, 0.0, 0.0, 1.0]), layer: None })
    }
}

fn floats(n: usize) -> &'static [f32] {
    let c = cv();
    let n = n.min(c.input.len() / 4);
    unsafe { std::slice::from_raw_parts(c.input.as_ptr() as *const f32, n) }
}

fn doubles(n: usize) -> Vec<f64> {
    cv().input.chunks_exact(8).take(n).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect()
}

fn path_of(f: &[f32]) -> Option<Path> {
    let mut b = PathBuilder::new();
    let mut i = 0;
    while i < f.len() {
        match f[i] as u32 {
            0 if i + 2 < f.len() => {
                b.move_to(f[i + 1], f[i + 2]);
                i += 3;
            }
            1 if i + 2 < f.len() => {
                b.line_to(f[i + 1], f[i + 2]);
                i += 3;
            }
            2 if i + 4 < f.len() => {
                b.quad_to(f[i + 1], f[i + 2], f[i + 3], f[i + 4]);
                i += 5;
            }
            3 if i + 6 < f.len() => {
                b.cubic_to(f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5], f[i + 6]);
                i += 7;
            }
            4 => {
                b.close();
                i += 1;
            }
            _ => break,
        }
    }
    b.finish()
}

fn blend_of(n: u32) -> BlendMode {
    match n {
        1 => BlendMode::SourceIn,
        2 => BlendMode::SourceOut,
        3 => BlendMode::SourceAtop,
        4 => BlendMode::DestinationOver,
        5 => BlendMode::DestinationIn,
        6 => BlendMode::DestinationOut,
        7 => BlendMode::DestinationAtop,
        8 => BlendMode::Plus,
        9 => BlendMode::Source,
        10 => BlendMode::Xor,
        11 => BlendMode::Multiply,
        12 => BlendMode::Screen,
        13 => BlendMode::Overlay,
        14 => BlendMode::Darken,
        15 => BlendMode::Lighten,
        _ => BlendMode::SourceOver,
    }
}

/// The composite operations a canvas applies over its whole surface: outside the shape drawn, they clear (or keep only) what's there.
fn unbounded(n: u32) -> bool {
    matches!(n, 1 | 2 | 5 | 7 | 9)
}

fn quality_of(n: u32) -> FilterQuality {
    match n {
        0 => FilterQuality::Nearest,
        1 => FilterQuality::Bilinear,
        _ => FilterQuality::Bicubic,
    }
}

fn color(c: [f32; 4], alpha: f32) -> Color {
    Color::from_rgba(c[0].clamp(0.0, 1.0), c[1].clamp(0.0, 1.0), c[2].clamp(0.0, 1.0), (c[3] * alpha).clamp(0.0, 1.0)).unwrap_or(Color::TRANSPARENT)
}

fn stops(s: &[(f32, [f32; 4])], alpha: f32, remap: Option<f32>) -> Vec<GradientStop> {
    s.iter()
        .map(|(o, c)| {
            let o = match remap {
                Some(r0) => r0 + o * (1.0 - r0),
                None => *o,
            };
            GradientStop::new(o.clamp(0.0, 1.0), color(*c, alpha))
        })
        .collect()
}

/// The style as tiny-skia's shader, in the drawing's own space (tiny-skia carries it through the drawing's transform), at alpha; None for one that paints nothing.
fn shader<'a>(style: &Style, surfaces: &'a [Option<Pixmap>], ts: Transform, alpha: f32, quality: u32) -> Option<Shader<'a>> {
    match style {
        Style::Solid(c) => Some(Shader::SolidColor(color(*c, alpha))),
        Style::Linear { p0, p1, stops: s } => {
            if s.is_empty() || (p0.0 == p1.0 && p0.1 == p1.1) {
                return None;
            }
            if s.len() == 1 {
                return Some(Shader::SolidColor(color(s[0].1, alpha)));
            }
            LinearGradient::new(Point::from_xy(p0.0, p0.1), Point::from_xy(p1.0, p1.1), stops(s, alpha, None), SpreadMode::Pad, ts)
        }
        Style::Radial { f, c, r0, r, stops: s } => {
            if s.is_empty() || *r <= 0.0 {
                return None;
            }
            if s.len() == 1 {
                return Some(Shader::SolidColor(color(s[0].1, alpha)));
            }
            // A start circle of radius r0 inside the end's: its stops moved out to it (exact when they share a middle).
            let remap = if *r0 > 0.0 && *r0 < *r { Some(r0 / r) } else { None };
            RadialGradient::new(Point::from_xy(f.0, f.1), Point::from_xy(c.0, c.1), *r, stops(s, alpha, remap), SpreadMode::Pad, ts)
        }
        Style::Pattern { surface, repeat, ts: own } => {
            let p = surfaces.get(*surface)?.as_ref()?;
            Some(Pattern::new(p.as_ref(), if *repeat { SpreadMode::Repeat } else { SpreadMode::Pad }, quality_of(quality), alpha, ts.pre_concat(*own)))
        }
    }
}

fn ts_of(a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) -> Transform {
    Transform::from_row(a, b, c, d, e, f)
}

/// Draws with f onto surface dst: straight, or for an unbounded composite operation through a scratch layer laid over the whole surface.
fn draw(dst: usize, blend: u32, clip: i32, f: impl Fn(&mut Pixmap, &[Option<Pixmap>], BlendMode, Option<&Mask>)) {
    let c = cv();
    let Some(Some(mut target)) = c.surfaces.get_mut(dst).map(|s| s.take()) else { return };
    let mask = if clip >= 0 { c.masks.get(clip as usize).and_then(|m| m.as_ref()) } else { None };
    if unbounded(blend) {
        let (w, h) = (target.width(), target.height());
        let mut layer = match c.layer.take() {
            Some(l) if l.width() == w && l.height() == h => l,
            _ => Pixmap::new(w, h).unwrap(),
        };
        layer.fill(Color::TRANSPARENT);
        f(&mut layer, &c.surfaces, BlendMode::SourceOver, None);
        target.draw_pixmap(0, 0, layer.as_ref(), &PixmapPaint { opacity: 1.0, blend_mode: blend_of(blend), quality: FilterQuality::Nearest }, Transform::identity(), mask);
        c.layer = Some(layer);
    } else {
        f(&mut target, &c.surfaces, blend_of(blend), mask);
    }
    c.surfaces[dst] = Some(target);
}

// ---- What canvas.ts calls ----

/// Room for n bytes of input (a path, stops, pixels), and where.
#[no_mangle]
pub extern "C" fn buf(n: u32) -> u32 {
    let c = cv();
    if c.input.len() < n as usize {
        c.input = vec![0; (n as usize).next_power_of_two()];
    }
    c.input.as_ptr() as u32
}

/// Where the last output is (get, png).
#[no_mangle]
pub extern "C" fn out() -> u32 {
    cv().out.as_ptr() as u32
}

/// A new surface, w×h and clear: its id.
#[no_mangle]
pub extern "C" fn surface(w: u32, h: u32) -> i32 {
    let c = cv();
    let p = Pixmap::new(w.max(1), h.max(1));
    if let Some(i) = c.surfaces.iter().position(|s| s.is_none()) {
        c.surfaces[i] = p;
        return i as i32;
    }
    c.surfaces.push(p);
    c.surfaces.len() as i32 - 1
}

/// The surface made w×h, and clear (as a canvas is, resized).
#[no_mangle]
pub extern "C" fn resize(id: u32, w: u32, h: u32) {
    if let Some(s) = cv().surfaces.get_mut(id as usize) {
        *s = Pixmap::new(w.max(1), h.max(1));
    }
}

#[no_mangle]
pub extern "C" fn drop_surface(id: u32) {
    if let Some(s) = cv().surfaces.get_mut(id as usize) {
        *s = None;
    }
}

/// Paints in a colour, straight RGBA from 0 to 1.
#[no_mangle]
pub extern "C" fn solid(r: f32, g: f32, b: f32, a: f32) {
    cv().paint = Style::Solid([r, g, b, a]);
}

fn read_stops(n: u32) -> Vec<(f32, [f32; 4])> {
    floats(n as usize * 5).chunks(5).map(|s| (s[0], [s[1], s[2], s[3], s[4]])).collect()
}

/// Paints in a linear gradient; its n stops in the input, each offset r g b a.
#[no_mangle]
pub extern "C" fn linear(x0: f32, y0: f32, x1: f32, y1: f32, n: u32) {
    cv().paint = Style::Linear { p0: (x0, y0), p1: (x1, y1), stops: read_stops(n) };
}

/// Paints in a radial gradient from circle (x0, y0, r0) to (x1, y1, r1); its n stops in the input.
#[no_mangle]
pub extern "C" fn radial(x0: f32, y0: f32, r0: f32, x1: f32, y1: f32, r1: f32, n: u32) {
    cv().paint = Style::Radial { f: (x0, y0), c: (x1, y1), r0, r: r1, stops: read_stops(n) };
}

/// Paints with a surface, repeated or not, through its own transform.
#[no_mangle]
pub extern "C" fn pattern(surface: u32, repeat: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) {
    cv().paint = Style::Pattern { surface: surface as usize, repeat: repeat != 0, ts: ts_of(a, b, c, d, e, f) };
}

/// Fills the path of n floats (in the input) on dst, by the rule (0 nonzero, 1 evenodd), in the transform, at alpha, through the clip (-1 none).
#[no_mangle]
pub extern "C" fn fill(dst: u32, n: u32, rule: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, alpha: f32, blend: u32, clip: i32, quality: u32) {
    let Some(path) = path_of(floats(n as usize)) else { return };
    let ts = ts_of(a, b, c, d, e, f);
    let style = cv().paint.clone();
    let rule = if rule == 1 { FillRule::EvenOdd } else { FillRule::Winding };
    draw(dst as usize, blend, clip, |p, surfaces, bm, mask| {
        let Some(sh) = shader(&style, surfaces, Transform::identity(), alpha, quality) else { return };
        let paint = Paint { shader: sh, blend_mode: bm, anti_alias: true, force_hq_pipeline: false };
        p.fill_path(&path, &paint, rule, ts, mask);
    });
}

/// Strokes the path of n floats; then nd dash lengths follow it in the input.
#[no_mangle]
pub extern "C" fn stroke(dst: u32, n: u32, width: f32, cap: u32, join: u32, miter: f32, nd: u32, offset: f32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, alpha: f32, blend: u32, clip: i32) {
    let all = floats((n + nd) as usize);
    let Some(path) = path_of(&all[..n as usize]) else { return };
    let dash = if nd >= 2 { StrokeDash::new(all[n as usize..].to_vec(), offset) } else { None };
    let st = Stroke {
        width: width.max(0.0),
        miter_limit: miter,
        line_cap: match cap {
            1 => LineCap::Round,
            2 => LineCap::Square,
            _ => LineCap::Butt,
        },
        line_join: match join {
            1 => LineJoin::Round,
            2 => LineJoin::Bevel,
            _ => LineJoin::Miter,
        },
        dash,
    };
    let ts = ts_of(a, b, c, d, e, f);
    let style = cv().paint.clone();
    draw(dst as usize, blend, clip, |p, surfaces, bm, mask| {
        let Some(sh) = shader(&style, surfaces, Transform::identity(), alpha, 2) else { return };
        let paint = Paint { shader: sh, blend_mode: bm, anti_alias: true, force_hq_pipeline: false };
        p.stroke_path(&path, &paint, &st, ts, mask);
    });
}

/// Draws src's rectangle (sx, sy, sw, sh) into dst's (dx, dy, dw, dh), in the transform.
#[no_mangle]
pub extern "C" fn image(dst: u32, src: u32, sx: f32, sy: f32, sw: f32, sh: f32, dx: f32, dy: f32, dw: f32, dh: f32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, alpha: f32, blend: u32, clip: i32, quality: u32) {
    if sw <= 0.0 || sh <= 0.0 || dw == 0.0 || dh == 0.0 || src == dst {
        return;
    }
    let ts = ts_of(a, b, c, d, e, f);
    let Some(rect) = Rect::from_xywh(dx.min(dx + dw), dy.min(dy + dh), dw.abs(), dh.abs()) else { return };
    // The source's pixels onto the destination's rectangle, in the drawing's space: tiny-skia adds the transform.
    let map = Transform::from_translate(dx, dy).pre_scale(dw / sw, dh / sh).pre_translate(-sx, -sy);
    draw(dst as usize, blend, clip, |p, surfaces, bm, mask| {
        let Some(Some(s)) = surfaces.get(src as usize) else { return };
        let paint = Paint { shader: Pattern::new(s.as_ref(), SpreadMode::Pad, quality_of(quality), alpha, map), blend_mode: bm, anti_alias: true, force_hq_pipeline: false };
        p.fill_rect(rect, &paint, ts, mask);
    });
}

/// A clip: the path of n floats over a w×h surface, within clip base (-1 none): its id.
#[no_mangle]
pub extern "C" fn clip(base: i32, w: u32, h: u32, n: u32, rule: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) -> i32 {
    let cvs = cv();
    let rule = if rule == 1 { FillRule::EvenOdd } else { FillRule::Winding };
    let ts = ts_of(a, b, c, d, e, f);
    let path = path_of(floats(n as usize));
    let mut m = match cvs.masks.get(base.max(0) as usize).and_then(|m| m.as_ref()) {
        Some(m) if base >= 0 && m.width() == w && m.height() == h => m.clone(),
        _ => {
            let mut m = Mask::new(w.max(1), h.max(1)).unwrap();
            if base >= 0 {
                // A clip of another size: start from nothing clipped.
            }
            m.data_mut().fill(255);
            m
        }
    };
    match path {
        Some(p) => m.intersect_path(&p, rule, true, ts),
        // An empty path clips everything away.
        None => m.data_mut().fill(0),
    }
    if let Some(i) = cvs.masks.iter().position(|s| s.is_none()) {
        cvs.masks[i] = Some(m);
        return i as i32;
    }
    cvs.masks.push(Some(m));
    cvs.masks.len() as i32 - 1
}

#[no_mangle]
pub extern "C" fn unclip(id: u32) {
    if let Some(m) = cv().masks.get_mut(id as usize) {
        *m = None;
    }
}

/// The surface's pixels in (x, y, w, h), straight RGBA, at out(): their length.
#[no_mangle]
pub extern "C" fn get(id: u32, x: i32, y: i32, w: u32, h: u32) -> i32 {
    let c = cv();
    let n = (w * h * 4) as usize;
    c.out.clear();
    c.out.resize(n, 0);
    let Some(Some(s)) = c.surfaces.get(id as usize) else { return n as i32 };
    let (sw, shh) = (s.width() as i32, s.height() as i32);
    let data = s.data();
    for j in 0..h as i32 {
        let yy = y + j;
        if yy < 0 || yy >= shh {
            continue;
        }
        for i in 0..w as i32 {
            let xx = x + i;
            if xx < 0 || xx >= sw {
                continue;
            }
            let si = ((yy * sw + xx) * 4) as usize;
            let di = ((j * w as i32 + i) * 4) as usize;
            let a = data[si + 3];
            if a == 0 {
                continue;
            }
            for k in 0..3 {
                c.out[di + k] = ((data[si + k] as u32 * 255 + a as u32 / 2) / a as u32).min(255) as u8;
            }
            c.out[di + 3] = a;
        }
    }
    n as i32
}

/// Straight RGBA pixels from the input, w×h, written into the surface at (x, y): as putImageData, no transform, alpha or composite.
#[no_mangle]
pub extern "C" fn put(id: u32, x: i32, y: i32, w: u32, h: u32) {
    let c = cv();
    let Some(Some(s)) = c.surfaces.get_mut(id as usize) else { return };
    let (sw, shh) = (s.width() as i32, s.height() as i32);
    let src = &c.input;
    let data = s.data_mut();
    for j in 0..h as i32 {
        let yy = y + j;
        if yy < 0 || yy >= shh {
            continue;
        }
        for i in 0..w as i32 {
            let xx = x + i;
            if xx < 0 || xx >= sw {
                continue;
            }
            let si = ((j * w as i32 + i) * 4) as usize;
            if si + 3 >= src.len() {
                return;
            }
            let di = ((yy * sw + xx) * 4) as usize;
            let a = src[si + 3] as u32;
            for k in 0..3 {
                data[di + k] = ((src[si + k] as u32 * a + 127) / 255) as u8;
            }
            data[di + 3] = a as u8;
        }
    }
}

/// The surface as a PNG at out(): its length.
#[no_mangle]
pub extern "C" fn png(id: u32) -> i32 {
    let c = cv();
    let Some(Some(s)) = c.surfaces.get(id as usize) else { return 0 };
    let (w, h) = (s.width(), s.height());
    let mut rgba = s.data().to_vec();
    for px in rgba.chunks_mut(4) {
        let a = px[3] as u32;
        if a > 0 && a < 255 {
            for k in 0..3 {
                px[k] = ((px[k] as u32 * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
    let mut out = Vec::new();
    {
        let mut e = png::Encoder::new(&mut out, w, h);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.set_compression(png::Compression::Fast);
        e.set_filter(png::FilterType::Paeth);
        e.set_adaptive_filter(png::AdaptiveFilterType::Adaptive);
        let mut wr = e.write_header().expect("a header");
        wr.write_image_data(&rgba).expect("the pixels");
    }
    c.out = out;
    c.out.len() as i32
}

/// A plush pile baked, as bot-avatars' furJob does (fur.rs): its form (n,
/// then its sd and h, n×n each) after 13 numbers in the input — n, r, the
/// key's lx and ly, the style's length, density, fuzz, clumps, curl and
/// gravity, the back light's bx and by and the key's front — and its eight
/// surfaces' ids at out(), as i32s: dark, light, glint, back, back_soft,
/// mask, haze, core.
#[no_mangle]
pub extern "C" fn bake_fur() -> i32 {
    let head = floats(13).to_vec();
    let n = head[0] as usize;
    let all = floats(13 + 2 * n * n).to_vec();
    let sd = &all[13..13 + n * n];
    let h = &all[13 + n * n..13 + 2 * n * n];
    let style = fur::Style { length: head[4] as f64, density: head[5] as f64, fuzz: head[6] as f64, clumps: head[7] as f64, curl: head[8] as f64, gravity: head[9] as f64 };
    let ids = fur::bake(n, sd, h, head[1] as usize, head[2] as f64, head[3] as f64, &style, head[10] as f64, head[11] as f64, head[12] as f64);
    let c = cv();
    c.out.clear();
    for id in ids {
        c.out.extend_from_slice(&id.to_le_bytes());
    }
    32
}

/// A matcap made, as bot-avatars' buildMatcap (fabric 0) or
/// buildFabricMatcap (1) does (matcap.rs), from 38 f64s in the input:
/// the colour (linear rgb), the frame's L, V, H, U, W, A, B, D and K, and
/// the material's shadow, highlight, spread, rim, vivid, front, backSoft and
/// sheen (NaN for one not given). Its 64 × 64 × rgb f32s at out(); their
/// bytes' count.
#[no_mangle]
pub extern "C" fn matcap(fabric: u32) -> i32 {
    let f = doubles(38);
    let v3 = |i: usize| [f[i], f[i + 1], f[i + 2]];
    let frame = matcap::Frame { l: v3(3), v: v3(6), h: v3(9), u: v3(12), w: v3(15), a: v3(18), b: v3(21), d: v3(24), k: v3(27) };
    let m = matcap::Material { shadow: f[30], highlight: f[31], spread: f[32], rim: f[33], vivid: f[34], front: f[35], back_soft: f[36], sheen: f[37] };
    let mut out = vec![0f32; matcap::SIZE];
    if fabric != 0 {
        matcap::fabric(&mut out, v3(0), &frame, &m);
    } else {
        matcap::plastic(&mut out, v3(0), &frame, &m);
    }
    let c = cv();
    c.out.clear();
    for v in out {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    (matcap::SIZE * 4) as i32
}

/// A form made, as bot-avatars' buildForm does (form.rs), from an outline's
/// coverage in the input (n × n bytes) at a depth: at out(), its i00 (u16s),
/// its wx, wy and ao (bytes), its sd and its h (f32s), one after another;
/// their bytes' count.
#[no_mangle]
pub extern "C" fn build_form(n: u32, half_depth: f64) -> i32 {
    let n = n as usize;
    let c = cv();
    if n < 4 || c.input.len() < n * n {
        return 0;
    }
    let f = form::build(&c.input[..n * n], n, half_depth);
    c.out.clear();
    for v in &f.i00 {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    c.out.extend_from_slice(&f.wx);
    c.out.extend_from_slice(&f.wy);
    c.out.extend_from_slice(&f.ao);
    for v in f.sd.iter().chain(f.h.iter()) {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    c.out.len() as i32
}

/// A form's outline as a soft mask r pixels a side, as bot-avatars' softMask
/// makes it, from its sd in the input (n × n f32s): a new surface's id.
#[no_mangle]
pub extern "C" fn soft_mask(n: u32, r: u32) -> i32 {
    let (n, r) = (n as usize, r as usize);
    if n < 2 || r == 0 {
        return -1;
    }
    let sd = floats(n * n).to_vec();
    if sd.len() < n * n {
        return -1;
    }
    let px = form::soft_mask(&sd, n, r);
    let id = surface(r as u32, r as u32);
    if let Some(Some(s)) = cv().surfaces.get_mut(id as usize) {
        s.data_mut().copy_from_slice(&px);
    }
    id
}

/// A form's texels shaded from a matcap, as bot-avatars' shadeTexels does:
/// in the input its i00 (n × n u16s), its wx, wy and ao (bytes), the
/// lift's ao (bytes) where lift is 1, then f32s: its sd, the matcap (64 ×
/// 64 × 3), ao_mul (256) and the lift's gain where lift is 1. Straight
/// RGBA at out(), n × n; their bytes' count.
#[no_mangle]
pub extern "C" fn shade_texels(n: u32, lift: u32) -> i32 {
    let n = n as usize;
    let nn = n * n;
    let lifted = lift != 0;
    let c = cv();
    let bytes = 5 * nn + if lifted { nn } else { 0 };
    let nf = nn + 64 * 64 * 3 + 256 + if lifted { nn } else { 0 };
    if c.input.len() < bytes + 4 * nf {
        return 0;
    }
    let i00: Vec<u16> = c.input[..2 * nn].chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
    let (wx, wy, ao) = (&c.input[2 * nn..3 * nn], &c.input[3 * nn..4 * nn], &c.input[4 * nn..5 * nn]);
    let fs: Vec<f32> = c.input[bytes..bytes + 4 * nf].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let (sd, rest) = fs.split_at(nn);
    let (mc, rest) = rest.split_at(64 * 64 * 3);
    let (ao_mul, gain) = rest.split_at(256);
    let px = form::shade(n, &i00, wx, wy, ao, sd, mc, ao_mul, if lifted { Some((&c.input[5 * nn..6 * nn], gain)) } else { None });
    c.out = px;
    c.out.len() as i32
}
