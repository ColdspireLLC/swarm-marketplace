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

mod blit;
mod f4;
mod form;
mod fur;
mod matcap;
mod paint;
mod par;
mod pngenc;
mod shape;

/// The allocator: wasi-libc's malloc behind a lock of its own that spins,
/// and before it each thread's own blocks of up to 64 KB, in sizes of
/// powers of two. A helper growing its buffers (a bake's hairs, a band's
/// rows) takes and gives back its own blocks, and never the shared heap's
/// lock: libc's sleeps where another thread holds it (memory.atomic.wait,
/// which Swarm runs as a call out of the module and back), and a growing
/// buffer moved under it, a lock held as it copies, holds every other
/// helper up. Held only for the shared heap, a spin costs less than that.
pub mod alloc {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::cell::UnsafeCell;
    use std::sync::atomic::{AtomicBool, Ordering};

    /// Sizes 16 << c for each class c below CLASSES.
    const CLASSES: usize = 13;
    const LARGEST: usize = 16 << (CLASSES - 1);
    /// The most bytes a thread keeps of each size.
    const KEEP: usize = 64 << 10;

    struct Spun;
    static HELD: AtomicBool = AtomicBool::new(false);

    struct Held;
    impl Held {
        #[inline(always)]
        fn take() -> Held {
            let mut spins = 0u32;
            while HELD.compare_exchange_weak(false, true, Ordering::Acquire, Ordering::Relaxed).is_err() {
                while HELD.load(Ordering::Relaxed) {
                    // A holder the system stopped mid-allocation: the others
                    // give way rather than spin out its time.
                    spins += 1;
                    if spins % 1024 == 0 {
                        std::thread::yield_now();
                    } else {
                        std::hint::spin_loop();
                    }
                }
            }
            Held
        }
    }
    impl Drop for Held {
        #[inline(always)]
        fn drop(&mut self) {
            HELD.store(false, Ordering::Release);
        }
    }

    /// A thread's blocks: of each class, a list through each block's first
    /// bytes, and how many it holds.
    struct Kept {
        first: [*mut u8; CLASSES],
        count: [usize; CLASSES],
    }

    thread_local! {
        static KEPT: UnsafeCell<Kept> = const { UnsafeCell::new(Kept { first: [std::ptr::null_mut(); CLASSES], count: [0; CLASSES] }) };
    }

    /// The class a layout's blocks are of, where it has one.
    #[inline(always)]
    fn class(l: Layout) -> Option<usize> {
        if l.align() > 16 || l.size() > LARGEST {
            return None;
        }
        Some((l.size().max(16).next_power_of_two().trailing_zeros() - 4) as usize)
    }

    #[inline(always)]
    fn block(c: usize) -> Layout {
        unsafe { Layout::from_size_align_unchecked(16 << c, 16) }
    }

    unsafe fn shared_alloc(l: Layout) -> *mut u8 {
        let _h = Held::take();
        System.alloc(l)
    }

    unsafe fn shared_dealloc(p: *mut u8, l: Layout) {
        let _h = Held::take();
        System.dealloc(p, l)
    }

    /// A block of class c: one of the thread's, or the shared heap's.
    #[inline(always)]
    unsafe fn take(c: usize) -> *mut u8 {
        let p = KEPT.with(|k| {
            let k = &mut *k.get();
            let p = k.first[c];
            if !p.is_null() {
                k.first[c] = *(p as *mut *mut u8);
                k.count[c] -= 1;
            }
            p
        });
        if p.is_null() {
            shared_alloc(block(c))
        } else {
            p
        }
    }

    /// A block of class c given back: the thread keeps it, or the shared heap has it.
    #[inline(always)]
    unsafe fn give(p: *mut u8, c: usize) {
        let kept = KEPT.with(|k| {
            let k = &mut *k.get();
            if (k.count[c] + 1) << (c + 4) > KEEP && k.count[c] > 0 {
                return false;
            }
            *(p as *mut *mut u8) = k.first[c];
            k.first[c] = p;
            k.count[c] += 1;
            true
        });
        if !kept {
            shared_dealloc(p, block(c));
        }
    }

    /// The thread's blocks back to the shared heap: a helper's as it ends.
    pub fn flush() {
        KEPT.with(|k| {
            let k = unsafe { &mut *k.get() };
            for c in 0..CLASSES {
                while !k.first[c].is_null() {
                    let p = k.first[c];
                    unsafe {
                        k.first[c] = *(p as *mut *mut u8);
                        shared_dealloc(p, block(c));
                    }
                }
                k.count[c] = 0;
            }
        });
    }

    unsafe impl GlobalAlloc for Spun {
        #[inline]
        unsafe fn alloc(&self, l: Layout) -> *mut u8 {
            match class(l) {
                Some(c) => take(c),
                None => shared_alloc(l),
            }
        }
        #[inline]
        unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
            match class(l) {
                Some(c) => {
                    let p = take(c);
                    if !p.is_null() {
                        p.write_bytes(0, l.size());
                    }
                    p
                }
                None => {
                    let _h = Held::take();
                    System.alloc_zeroed(l)
                }
            }
        }
        #[inline]
        unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
            match class(l) {
                Some(c) => give(p, c),
                None => shared_dealloc(p, l),
            }
        }
        #[inline]
        unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
            let nl = Layout::from_size_align_unchecked(n, l.align());
            match (class(l), class(nl)) {
                // Its block holds n already.
                (Some(a), Some(b)) if a == b => p,
                (None, None) => {
                    let _h = Held::take();
                    System.realloc(p, l, n)
                }
                _ => {
                    let q = self.alloc(nl);
                    if !q.is_null() {
                        std::ptr::copy_nonoverlapping(p, q, l.size().min(n));
                        self.dealloc(p, l);
                    }
                    q
                }
            }
        }
    }

    #[global_allocator]
    static SPUN: Spun = Spun;
}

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
    /// What a path covers, found for a fill drawn by hand (blit.rs), and that drawing's rows.
    cover: Option<Mask>,
    scratch: blit::Scratch,
    /// Paths kept (path_new): a Path2D's, sent once, filled by its id after.
    paths: Vec<Option<Path>>,
    /// What kept paths cover under the transforms they were last filled in
    /// (the same path filled again as it was, in another colour: a body's
    /// slices at each change of its colour), and their bytes all together.
    covered: Vec<Covered>,
    covered_bytes: usize,
    uses: u64,
}

/// A kept path's coverage: its key (its id, its transform's bits, even-odd,
/// the surface's size), and the rows of its box, from y0, the surface's
/// width each.
struct Covered {
    key: (i32, [u32; 6], bool, u32, u32),
    y0: usize,
    rows: Vec<u8>,
    used: u64,
}

/// The most the kept coverage weighs: a few bodies' slices.
const COVERED_MAX: usize = 8 << 20;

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
        c.get_or_insert_with(|| Canvas { surfaces: Vec::new(), masks: Vec::new(), input: Vec::new(), out: Vec::new(), paint: Style::Solid([0.0, 0.0, 0.0, 1.0]), layer: None, cover: None, scratch: blit::Scratch::new(), paths: Vec::new(), covered: Vec::new(), covered_bytes: 0, uses: 0 })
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

/// A path drawn: a kept one's (path_new) where n is below 0, its id -n - 1; else the n floats in the input.
fn path_at(n: i32) -> Option<Path> {
    if n < 0 {
        return cv().paths.get((-n - 1) as usize).and_then(|p| p.clone());
    }
    path_of(floats(n as usize))
}

/// A path kept, of the n floats in the input: its id, which draws it as -id - 1; -1 for an empty one.
#[no_mangle]
pub extern "C" fn path_new(n: u32) -> i32 {
    let Some(p) = path_of(floats(n as usize)) else { return -1 };
    let c = cv();
    if let Some(i) = c.paths.iter().position(|s| s.is_none()) {
        c.paths[i] = Some(p);
        return i as i32;
    }
    c.paths.push(Some(p));
    c.paths.len() as i32 - 1
}

#[no_mangle]
pub extern "C" fn path_drop(id: u32) {
    let c = cv();
    if let Some(p) = c.paths.get_mut(id as usize) {
        *p = None;
    }
    // And what it covered: its id goes to the next path kept.
    let n = -(id as i32) - 1;
    c.covered.retain(|e| e.key.0 != n);
    c.covered_bytes = c.covered.iter().map(|e| e.rows.len()).sum();
}

/// Fills the path of n floats (in the input) on dst, by the rule (0 nonzero, 1 evenodd), in the transform, at alpha, through the clip (-1 none).
#[no_mangle]
pub extern "C" fn fill(dst: u32, n: i32, rule: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, alpha: f32, blend: u32, clip: i32, quality: u32) {
    let Some(path) = path_at(n) else { return };
    let rule = if rule == 1 { FillRule::EvenOdd } else { FillRule::Winding };
    fill_with(dst, n, path, rule, ts_of(a, b, c, d, e, f), alpha, blend, clip, quality);
}

/// Fills path (n its id where kept, else 0) on dst in the paint, as fill does.
#[allow(clippy::too_many_arguments)]
fn fill_with(dst: u32, n: i32, path: Path, rule: FillRule, ts: Transform, alpha: f32, blend: u32, clip: i32, quality: u32) {
    let style = cv().paint.clone();
    if fill_by_hand(dst as usize, n, &path, rule, ts, &style, alpha, blend, clip) {
        return;
    }
    draw(dst as usize, blend, clip, |p, surfaces, bm, mask| {
        let Some(sh) = shader(&style, surfaces, Transform::identity(), alpha, quality) else { return };
        let paint = Paint { shader: sh, blend_mode: bm, anti_alias: true, force_hq_pipeline: false };
        p.fill_path(&path, &paint, rule, ts, mask);
    });
}

/// What a fill by hand fills with: a colour, or a linear gradient's table
/// and line on the device; None where it isn't drawn by hand.
fn ink_of(style: &Style, ts: Transform, alpha: f32) -> Option<blit::Ink> {
    Some(match style {
        Style::Solid(c) => blit::Ink::Solid(blit::pixel(*c, alpha)),
        Style::Linear { p0, p1, stops: s } if s.len() >= 2 && s.windows(2).all(|w| w[0].0 <= w[1].0) => {
            let inv = ts.invert()?;
            let (dx, dy) = ((p1.0 - p0.0) as f64, (p1.1 - p0.1) as f64);
            let len2 = dx * dx + dy * dy;
            if !(len2 > 0.0 && len2.is_finite()) {
                return None;
            }
            // Where a device pixel is along the gradient's line, in the table's steps.
            let k = (blit::STEPS - 1) as f64 / len2;
            blit::Ink::Linear {
                table: blit::table(s, alpha),
                ax: (inv.sx as f64 * dx + inv.ky as f64 * dy) * k,
                ay: (inv.kx as f64 * dx + inv.sy as f64 * dy) * k,
                c: ((inv.tx - p0.0) as f64 * dx + (inv.ty - p0.1) as f64 * dy) * k,
            }
        }
        _ => return None,
    })
}

/// A fill drawn by hand (blit.rs), where tiny-skia draws it slowly: a linear gradient's (its float pipeline, nine times a colour's), or a colour's (by an operation that reaches past the shape, through a layer the surface's size; and by any other, four times as quick, to within rounding of tiny-skia's). tiny-skia finds what the path covers; the rows are composed here. False where it isn't such a fill: nothing is drawn then.
#[allow(clippy::too_many_arguments)]
fn fill_by_hand(dst: usize, n: i32, path: &Path, rule: FillRule, ts: Transform, style: &Style, alpha: f32, blend: u32, clip: i32) -> bool {
    if !blit::handles(blend) {
        return false;
    }
    let Some(ink) = ink_of(style, ts, alpha) else { return false };
    let c = cv();
    let Some(Some(mut target)) = c.surfaces.get_mut(dst).map(|s| s.take()) else { return true };
    let (w, h) = (target.width(), target.height());
    // A kept path filled as it was before: what it covered then.
    let key = (n, [ts.sx, ts.kx, ts.ky, ts.sy, ts.tx, ts.ty].map(f32::to_bits), rule == FillRule::EvenOdd, w, h);
    c.uses += 1;
    let mask = if clip >= 0 { c.masks.get(clip as usize).and_then(|m| m.as_ref()) } else { None };
    let mask = mask.filter(|m| m.width() == w && m.height() == h);
    if n < 0 && (clip < 0 || mask.is_some()) {
        if let Some(e) = c.covered.iter_mut().find(|e| e.key == key) {
            e.used = c.uses;
            let (x0, y0, x1, y1) = device_box(path, ts, w, h);
            blit::fill(&mut c.scratch, &mut target, &e.rows, e.y0, &ink, blend, mask, x0, y0, x1, y1, None);
            c.surfaces[dst] = Some(target);
            return true;
        }
    }
    // What it covers: found already (fill_batch, on the module's threads), or here.
    let pre = unsafe { (*std::ptr::addr_of_mut!(PRE_COVER)).take() }.filter(|m| m.width() == w && m.height() == h);
    let cover = match pre {
        Some(m) => m,
        None => {
            let mut cover = match c.cover.take() {
                Some(m) if m.width() == w && m.height() == h => m,
                _ => Mask::new(w, h).unwrap(),
            };
            cover.data_mut().fill(0);
            cover.fill_path(path, rule, true, ts);
            cover
        }
    };
    if clip >= 0 && mask.is_none() {
        // A clip of another size, or gone: tiny-skia's way.
        c.surfaces[dst] = Some(target);
        c.cover = Some(cover);
        return false;
    }
    let (bx0, by0, bx1, by1) = device_box(path, ts, w, h);
    blit::fill(&mut c.scratch, &mut target, cover.data(), 0, &ink, blend, mask, bx0, by0, bx1, by1, None);
    c.surfaces[dst] = Some(target);
    // A kept path's coverage kept, for when it's filled so again.
    if n < 0 && by0 < by1 {
        let rows = cover.data()[by0 * w as usize..by1 * w as usize].to_vec();
        c.covered_bytes += rows.len();
        c.covered.push(Covered { key, y0: by0, rows, used: c.uses });
        while c.covered_bytes > COVERED_MAX && c.covered.len() > 1 {
            let (i, _) = c.covered.iter().enumerate().min_by_key(|(_, e)| e.used).unwrap();
            c.covered_bytes -= c.covered.swap_remove(i).rows.len();
        }
    }
    c.cover = Some(cover);
    true
}

/// The coverage fill_batch found for the fill being drawn (only on the module's own thread).
static mut PRE_COVER: Option<Mask> = None;

/// A fill queued (canvas.ts' queue): its surface, path (kept, n < 0, or
/// its own n floats, path), rule, transform, alpha, operation, clip,
/// quality and paint.
struct Queued {
    dst: u32,
    n: i32,
    path: Option<Path>,
    rule: FillRule,
    ts: Transform,
    alpha: f32,
    blend: u32,
    clip: i32,
    quality: u32,
    style: Style,
}

/// An image queued: its surface, the source, the source's rectangle and
/// the device's (sx, sy, sw, sh, dx, dy, dw, dh), transform, alpha,
/// operation, clip and quality.
struct QueuedImage {
    dst: u32,
    src: u32,
    r: [f32; 8],
    ts: Transform,
    alpha: f32,
    blend: u32,
    clip: i32,
    quality: u32,
}

enum Op {
    Fill(Queued),
    Image(QueuedImage),
}

impl Op {
    fn dst(&self) -> u32 {
        match self {
            Op::Fill(q) => q.dst,
            Op::Image(m) => m.dst,
        }
    }
}

/// The queue's draws, as canvas.ts queues them: each a fill (0) or an image (1).
fn queued(f: &[f64], count: usize) -> Option<Vec<Op>> {
    let mut at = 0;
    let mut next = |n: usize| -> Option<&[f64]> {
        let s = f.get(at..at + n)?;
        at += n;
        Some(s)
    };
    let mut out = Vec::with_capacity(count);
    for _ in 0..count {
        if next(1)?[0] == 1.0 {
            let h = next(19)?;
            let r = [h[2], h[3], h[4], h[5], h[6], h[7], h[8], h[9]].map(|v| v as f32);
            let ts = ts_of(h[10] as f32, h[11] as f32, h[12] as f32, h[13] as f32, h[14] as f32, h[15] as f32);
            out.push(Op::Image(QueuedImage { dst: h[0] as u32, src: h[1] as u32, r, ts, alpha: h[16] as f32, blend: h[17] as u32, clip: h[18] as i32, quality: 0 }));
            let q = next(1)?[0] as u32;
            if let Some(Op::Image(m)) = out.last_mut() {
                m.quality = q;
            }
            continue;
        }
        let h = next(14)?;
        let ts = ts_of(h[3] as f32, h[4] as f32, h[5] as f32, h[6] as f32, h[7] as f32, h[8] as f32);
        let (dst, n, rule, alpha, blend, clip, quality) = (h[0] as u32, h[1] as i32, if h[2] == 1.0 { FillRule::EvenOdd } else { FillRule::Winding }, h[9] as f32, h[10] as u32, h[11] as i32, h[12] as u32);
        let stops = |next: &mut dyn FnMut(usize) -> Option<Vec<f64>>| -> Option<Vec<(f32, [f32; 4])>> {
            let ns = next(1)?[0] as usize;
            let v = next(5 * ns)?;
            Some(v.chunks_exact(5).map(|s| (s[0] as f32, [s[1] as f32, s[2] as f32, s[3] as f32, s[4] as f32])).collect())
        };
        let mut owned = |k: usize| next(k).map(|s| s.to_vec());
        let style = match h[13] as u32 {
            0 => {
                let c = owned(4)?;
                Style::Solid([c[0] as f32, c[1] as f32, c[2] as f32, c[3] as f32])
            }
            1 => {
                let a = owned(4)?;
                Style::Linear { p0: (a[0] as f32, a[1] as f32), p1: (a[2] as f32, a[3] as f32), stops: stops(&mut owned)? }
            }
            2 => {
                let a = owned(6)?;
                Style::Radial { f: (a[0] as f32, a[1] as f32), c: (a[3] as f32, a[4] as f32), r0: a[2] as f32, r: a[5] as f32, stops: stops(&mut owned)? }
            }
            _ => {
                let a = owned(8)?;
                Style::Pattern { surface: a[0] as usize, repeat: a[1] != 0.0, ts: ts_of(a[2] as f32, a[3] as f32, a[4] as f32, a[5] as f32, a[6] as f32, a[7] as f32) }
            }
        };
        let path = if n > 0 { path_of(&owned(n as usize)?.iter().map(|&v| v as f32).collect::<Vec<f32>>()) } else { path_at(n) };
        out.push(Op::Fill(Queued { dst, n, path, rule, ts, alpha, blend, clip, quality, style }));
    }
    Some(out)
}

/// A kept fill's key in the coverage kept: its path, transform, rule and the surface's size.
fn cover_key(q: &Queued, w: u32, h: u32) -> (i32, [u32; 6], bool, u32, u32) {
    (q.n, [q.ts.sx, q.ts.kx, q.ts.ky, q.ts.sy, q.ts.tx, q.ts.ty].map(f32::to_bits), q.rule == FillRule::EvenOdd, w, h)
}

/// The queue (canvas.ts' draws since canvas.wasm was last called otherwise),
/// in the input: what its fills by hand cover, that isn't kept from
/// before, found at once on the module's threads; then each run of draws
/// on one surface that are all by hand composed band by band (run), the
/// others drawn one by one. The same pixels as each drawn in turn.
#[no_mangle]
pub extern "C" fn fill_batch(count: u32) -> i32 {
    let nums: Vec<f64> = cv().input.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect();
    let Some(ops) = queued(&nums, count as usize) else { return -1 };
    // Which to find ahead: fills by hand whose coverage isn't kept (nor found for one earlier in the queue).
    let c = cv();
    let mut ahead: Vec<(usize, &Path, FillRule, Transform, u32, u32)> = Vec::new();
    let mut keys = Vec::new();
    for (i, op) in ops.iter().enumerate() {
        let Op::Fill(q) = op else { continue };
        let Some(p) = q.path.as_ref() else { continue };
        let by_hand = blit::handles(q.blend) && matches!(&q.style, Style::Solid(_) | Style::Linear { .. });
        let Some(Some(s)) = c.surfaces.get(q.dst as usize) else { continue };
        let (w, h) = (s.width(), s.height());
        if !by_hand {
            continue;
        }
        if q.n < 0 {
            let key = cover_key(q, w, h);
            if c.covered.iter().any(|e| e.key == key) || keys.contains(&key) {
                continue;
            }
            keys.push(key);
        }
        ahead.push((i, p, q.rule, q.ts, w, h));
    }
    let mut found: Vec<Option<Mask>> = (0..ahead.len()).map(|_| None).collect();
    let out = par::Out::new(&mut found);
    par::each(ahead.len(), &|j| {
        let (_, p, rule, ts, w, h) = &ahead[j];
        if let Some(mut m) = Mask::new(*w, *h) {
            m.fill_path(p, *rule, true, *ts);
            unsafe { *out.at(j) = Some(m) };
        }
    });
    let mut found: Vec<(usize, Option<Mask>)> = ahead.iter().map(|a| a.0).zip(found).collect();
    let mut i = 0;
    while i < ops.len() {
        let d = ops[i].dst();
        let mut j = i;
        while j < ops.len() && ops[j].dst() == d && by_hand(&ops[j], j, &found) {
            j += 1;
        }
        if j - i >= 2 && run(&ops[i..j], i, &mut found) {
            i = j;
            continue;
        }
        one(&ops[i], i, &mut found);
        i += 1;
    }
    0
}

/// A draw of the queue as it's drawn alone.
fn one(op: &Op, i: usize, found: &mut [(usize, Option<Mask>)]) {
    match op {
        Op::Fill(q) => {
            let Some(path) = q.path.clone() else { return };
            if let Some(at) = found.iter().position(|f| f.0 == i) {
                unsafe { *std::ptr::addr_of_mut!(PRE_COVER) = found[at].1.take() };
            }
            cv().paint = q.style.clone();
            fill_with(q.dst, q.n, path, q.rule, q.ts, q.alpha, q.blend, q.clip, q.quality);
            unsafe { *std::ptr::addr_of_mut!(PRE_COVER) = None };
        }
        Op::Image(m) => {
            let [sx, sy, sw, sh, dx, dy, dw, dh] = m.r;
            let t = m.ts;
            image(m.dst, m.src, sx, sy, sw, sh, dx, dy, dw, dh, t.sx, t.ky, t.kx, t.sy, t.tx, t.ty, m.alpha, m.blend, m.clip, m.quality);
        }
    }
}

/// Whether a draw of the queue (its i-th) composes by hand in a run: a
/// fill by hand whose coverage is kept or found, or an image by hand of
/// another surface.
fn by_hand(op: &Op, i: usize, found: &[(usize, Option<Mask>)]) -> bool {
    let c = cv();
    let Some(Some(s)) = c.surfaces.get(op.dst() as usize) else { return false };
    let (w, h) = (s.width(), s.height());
    let clip_ok = |clip: i32| clip < 0 || c.masks.get(clip as usize).and_then(|m| m.as_ref()).is_some_and(|m| m.width() == w && m.height() == h);
    match op {
        Op::Fill(q) => {
            q.path.is_some()
                && blit::handles(q.blend)
                && clip_ok(q.clip)
                && ink_of(&q.style, q.ts, q.alpha).is_some()
                && (found.iter().any(|f| f.0 == i && f.1.as_ref().is_some_and(|m| m.width() == w && m.height() == h)) || (q.n < 0 && c.covered.iter().any(|e| e.key == cover_key(q, w, h))))
        }
        Op::Image(m) => {
            let [_, _, sw, sh, _, _, dw, dh] = m.r;
            m.src != m.dst && sw > 0.0 && sh > 0.0 && dw > 0.0 && dh > 0.0 && blit::handles(m.blend) && clip_ok(m.clip) && matches!(c.surfaces.get(m.src as usize), Some(Some(_)))
        }
    }
}

/// A run of the queue's draws on one surface, each by hand (by_hand; the
/// run's first the queue's i-th), composed at once: each band of its rows,
/// on the module's threads, through every draw in turn, each clearing
/// outside its box where its operation reaches past it and composing its
/// rows as it does alone (blit::fill_rows, blit::ImageJob), while the
/// band is in cache, rather than each draw over all of them, a pass and a
/// wait for the threads each. A pixel a later fill of the run covers wholly
/// in an opaque colour is left by the fills before it (hide_of). Coverage
/// found is kept after, as fill_by_hand keeps it. False, with nothing
/// drawn, where it can't be: draw each then.
fn run(list: &[Op], i0: usize, found: &mut [(usize, Option<Mask>)]) -> bool {
    let dst = list[0].dst() as usize;
    let c = cv();
    let Some(Some(mut target)) = c.surfaces.get_mut(dst).map(|s| s.take()) else { return false };
    let (w, h) = (target.width(), target.height());
    let (wu, hu) = (w as usize, h as usize);
    enum Part<'a> {
        Fill { ink: blit::Ink, cover: (&'a [u8], usize), bx: (usize, usize, usize, usize), blend: u32, mask: Option<&'a [u8]>, key: Option<(i32, [u32; 6], bool, u32, u32)>, found: Option<usize> },
        Image(blit::ImageJob<'a>),
    }
    let mut parts: Vec<Part> = Vec::with_capacity(list.len());
    let mut ok = true;
    for (k, op) in list.iter().enumerate() {
        let mask = |clip: i32| if clip >= 0 { c.masks.get(clip as usize).and_then(|m| m.as_ref()) } else { None };
        match op {
            Op::Fill(q) => {
                let (Some(ink), Some(path)) = (ink_of(&q.style, q.ts, q.alpha), q.path.as_ref()) else {
                    ok = false;
                    break;
                };
                let found_at = found.iter().position(|f| f.0 == i0 + k && f.1.as_ref().is_some_and(|m| m.width() == w && m.height() == h));
                let key = (q.n < 0).then(|| cover_key(q, w, h));
                let cover = match found_at {
                    Some(at) => (found[at].1.as_ref().unwrap().data(), 0),
                    None => match key.and_then(|key| c.covered.iter().find(|e| e.key == key)) {
                        Some(e) => (e.rows.as_slice(), e.y0),
                        None => {
                            ok = false;
                            break;
                        }
                    },
                };
                let (x0, y0, x1, y1) = device_box(path, q.ts, w, h);
                parts.push(Part::Fill { ink, cover, bx: (x0.min(wu), y0.min(hu), x1.min(wu), y1.min(hu)), blend: q.blend, mask: mask(q.clip).map(|m| m.data()), key, found: found_at });
            }
            Op::Image(m) => {
                let [sx, sy, sw, sh, dx, dy, dw, dh] = m.r;
                let Some(Some(src)) = c.surfaces.get(m.src as usize) else {
                    ok = false;
                    break;
                };
                match blit::ImageJob::new(wu, hu, src, sx, sy, sw, sh, dx, dy, dw, dh, m.ts, m.alpha, m.blend, mask(m.clip), m.quality) {
                    Some(job) => parts.push(Part::Image(job)),
                    None => {
                        ok = false;
                        break;
                    }
                }
            }
        }
    }
    if !ok {
        drop(parts);
        c.surfaces[dst] = Some(target);
        return false;
    }
    let fills: Vec<(usize, &Queued)> = list.iter().enumerate().filter_map(|(k, op)| if let Op::Fill(q) = op { Some((k, q)) } else { None }).collect();
    let hide = hide_of(&fills, &parts.iter().map(|p| if let Part::Fill { cover, bx, .. } = p { Some((cover.0, cover.1, *bx)) } else { None }).collect::<Vec<_>>(), wu, hu);
    let dout = par::Out::new(target.data_mut());
    par::rows(hu, 1, &|ys| {
        let mut sc = blit::Scratch::new();
        for (k, p) in parts.iter().enumerate() {
            match p {
                Part::Fill { ink, cover, bx: (x0, y0, x1, y1), blend, mask, .. } => {
                    if blit::clears_outside(*blend) {
                        blit::clear_outside_rows(dout, *mask, wu, ys.clone(), *x0, *y0, *x1, *y1);
                    }
                    let rows = ys.start.max(*y0)..ys.end.min(*y1);
                    if x0 < x1 && !rows.is_empty() {
                        blit::fill_rows(&mut sc, dout, wu, rows, cover.0, cover.1, ink, *blend, *mask, *x0, *x1, hide.as_deref().map(|v| (v, (k + 1) as u16)));
                    }
                }
                Part::Image(job) => {
                    job.clear(dout, ys.clone());
                    job.rows(&mut sc, dout, ys.clone());
                }
            }
        }
    });
    // What was found kept, as fill_by_hand keeps it; what was kept used now.
    let marks: Vec<_> = parts.iter().filter_map(|p| if let Part::Fill { key: Some(key), found: f, bx: (_, by0, _, by1), .. } = p { Some((*key, *f, *by0, *by1)) } else { None }).collect();
    drop(parts);
    c.uses += 1;
    let mut kept: Vec<Covered> = Vec::new();
    for (key, f, by0, by1) in marks {
        match f {
            Some(at) => {
                if by0 < by1 {
                    kept.push(Covered { key, y0: by0, rows: found[at].1.as_ref().unwrap().data()[by0 * wu..by1 * wu].to_vec(), used: c.uses });
                }
            }
            None => {
                if let Some(e) = c.covered.iter_mut().find(|e| e.key == key) {
                    e.used = c.uses;
                }
            }
        }
    }
    for e in kept {
        c.covered_bytes += e.rows.len();
        c.covered.push(e);
    }
    while c.covered_bytes > COVERED_MAX && c.covered.len() > 1 {
        let (i, _) = c.covered.iter().enumerate().min_by_key(|(_, e)| e.used).unwrap();
        c.covered_bytes -= c.covered.swap_remove(i).rows.len();
    }
    c.surfaces[dst] = Some(target);
    // The paint left as each fill in turn would leave it.
    if let Some((_, q)) = fills.last() {
        c.paint = q.style.clone();
    }
    true
}

/// Of a run's fills (each with its place in the run), where a later one
/// hides what's drawn before it: each pixel's last fill (its place, from
/// 1) that covers it wholly, in an opaque colour by source-over,
/// unclipped. That fill leaves the pixel its colour, whatever was there: a
/// body's slices, one inside the other, each paint most of the last one's
/// pixels again. covers has each place's coverage (rows of the surface's
/// width from a row) and box where it's a fill. None where no fill hides
/// any.
fn hide_of(fills: &[(usize, &Queued)], covers: &[Option<(&[u8], usize, (usize, usize, usize, usize))>], w: usize, h: usize) -> Option<Vec<u16>> {
    if fills.len() < 2 || covers.len() >= u16::MAX as usize {
        return None;
    }
    let opaque = |q: &Queued| {
        q.blend == blit::SRC_OVER
            && q.clip < 0
            && q.alpha >= 1.0
            && match &q.style {
                Style::Solid(col) => col[3] >= 1.0,
                Style::Linear { stops, .. } => stops.iter().all(|st| st.1[3] >= 1.0),
                _ => false,
            }
    };
    let hiders: Vec<(u16, &[u8], usize, (usize, usize, usize, usize))> = fills.iter().filter(|(_, q)| opaque(q)).filter_map(|&(k, _)| covers[k].map(|(rows, y0, bx)| ((k + 1) as u16, rows, y0, bx))).collect();
    // Worth it only where one hides some draw before it.
    if !hiders.iter().any(|hd| hd.0 > 1) {
        return None;
    }
    let mut v = vec![0u16; w * h];
    let o = par::Out::new(&mut v);
    par::rows(h, 1, &|ys| {
        for &(t, rows, y0, (x0, by0, x1, by1)) in &hiders {
            let have = rows.len() / w;
            for y in ys.start.max(by0).max(y0)..ys.end.min(by1).min(y0 + have) {
                let k = &rows[(y - y0) * w + x0..(y - y0) * w + x1];
                let hv = unsafe { o.slice(y * w + x0, x1 - x0) };
                for (hp, &kp) in hv.iter_mut().zip(k) {
                    if kp == 255 {
                        *hp = t;
                    }
                }
            }
        }
    });
    Some(v)
}

/// A path's box on the device under ts, a pixel wider for its soft edge, within w × h.
fn device_box(path: &Path, ts: Transform, w: u32, h: u32) -> (usize, usize, usize, usize) {
    let b = path.bounds();
    let (mut x0, mut y0, mut x1, mut y1) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
    for (px, py) in [(b.left(), b.top()), (b.right(), b.top()), (b.left(), b.bottom()), (b.right(), b.bottom())] {
        let (qx, qy) = (ts.sx * px + ts.kx * py + ts.tx, ts.ky * px + ts.sy * py + ts.ty);
        x0 = x0.min(qx);
        x1 = x1.max(qx);
        y0 = y0.min(qy);
        y1 = y1.max(qy);
    }
    let lo = |v: f32| (v.floor() - 1.0).max(0.0) as usize;
    let hi = |v: f32, top: u32| ((v.ceil() + 1.0).max(0.0) as usize).min(top as usize);
    (lo(x0), lo(y0), hi(x1, w), hi(y1, h))
}

/// Strokes the path of n floats; then nd dash lengths follow it in the input.
#[no_mangle]
pub extern "C" fn stroke(dst: u32, n: i32, width: f32, cap: u32, join: u32, miter: f32, nd: u32, offset: f32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, alpha: f32, blend: u32, clip: i32) {
    // A kept path's dashes are the whole input; else they follow its floats.
    let at = n.max(0) as usize;
    let all = floats(at + nd as usize);
    let Some(path) = (if n < 0 { path_at(n) } else { path_of(&all[..at]) }) else { return };
    let dash = if nd >= 2 { StrokeDash::new(all[at..].to_vec(), offset) } else { None };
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
    // By hand where it can be (blit.rs): one pass over what it covers.
    if blit::handles(blend) && dw > 0.0 && dh > 0.0 {
        let cvs = cv();
        let Some(Some(mut target)) = cvs.surfaces.get_mut(dst as usize).map(|s| s.take()) else { return };
        let mask = if clip >= 0 { cvs.masks.get(clip as usize).and_then(|m| m.as_ref()) } else { None };
        let done = match cvs.surfaces.get(src as usize) {
            Some(Some(s)) => blit::image(&mut cvs.scratch, &mut target, s, sx, sy, sw, sh, dx, dy, dw, dh, ts, alpha, blend, mask, quality),
            _ => true,
        };
        cvs.surfaces[dst as usize] = Some(target);
        if done {
            return;
        }
    }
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
pub extern "C" fn clip(base: i32, w: u32, h: u32, n: i32, rule: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) -> i32 {
    let path = path_at(n);
    let cvs = cv();
    let rule = if rule == 1 { FillRule::EvenOdd } else { FillRule::Winding };
    let ts = ts_of(a, b, c, d, e, f);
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
    let open = base < 0 || !matches!(cvs.masks.get(base as usize), Some(Some(pm)) if pm.width() == w && pm.height() == h);
    match path {
        // A kept path: what it covers kept, as its fills keep it (fill_by_hand), and taken from the clip as intersect_path takes it.
        Some(p) if n < 0 => {
            let (rows, y0) = kept_cover(n, &p, rule, ts, w, h);
            let (wu, hu) = (w as usize, h as usize);
            let y1 = (y0 + rows.len() / wu).min(hu);
            let md = m.data_mut();
            md[..y0.min(hu) * wu].fill(0);
            md[y1 * wu..].fill(0);
            if y0 < y1 {
                let band = &mut md[y0 * wu..y1 * wu];
                if open {
                    band.copy_from_slice(&rows[..(y1 - y0) * wu]);
                } else {
                    for (a, &b) in band.iter_mut().zip(&rows) {
                        *a = tiny_skia_premultiply(*a, b);
                    }
                }
            }
        }
        Some(p) => m.intersect_path(&p, rule, true, ts),
        // An empty path clips everything away.
        None => m.data_mut().fill(0),
    }
    let cvs = cv();
    if let Some(i) = cvs.masks.iter().position(|s| s.is_none()) {
        cvs.masks[i] = Some(m);
        return i as i32;
    }
    cvs.masks.push(Some(m));
    cvs.masks.len() as i32 - 1
}

/// A clip's value under a path's coverage b, as tiny-skia's Mask::intersect_path takes it (its premultiply_u8).
fn tiny_skia_premultiply(c: u8, a: u8) -> u8 {
    let prod = c as u32 * a as u32 + 128;
    ((prod + (prod >> 8)) >> 8) as u8
}

/// What kept path n covers under ts on a w × h surface (rows of its box, from a row): kept from before, or found now and kept, as fill_by_hand keeps a fill's.
fn kept_cover(n: i32, path: &Path, rule: FillRule, ts: Transform, w: u32, h: u32) -> (Vec<u8>, usize) {
    let c = cv();
    let key = (n, [ts.sx, ts.kx, ts.ky, ts.sy, ts.tx, ts.ty].map(f32::to_bits), rule == FillRule::EvenOdd, w, h);
    c.uses += 1;
    if let Some(e) = c.covered.iter_mut().find(|e| e.key == key) {
        e.used = c.uses;
        return (e.rows.clone(), e.y0);
    }
    let mut cover = Mask::new(w, h).unwrap();
    cover.fill_path(path, rule, true, ts);
    let (_, by0, _, by1) = device_box(path, ts, w, h);
    let rows = if by0 < by1 { cover.data()[by0 * w as usize..by1 * w as usize].to_vec() } else { Vec::new() };
    if by0 < by1 {
        c.covered_bytes += rows.len();
        c.covered.push(Covered { key, y0: by0, rows: rows.clone(), used: c.uses });
        while c.covered_bytes > COVERED_MAX && c.covered.len() > 1 {
            let (i, _) = c.covered.iter().enumerate().min_by_key(|(_, e)| e.used).unwrap();
            c.covered_bytes -= c.covered.swap_remove(i).rows.len();
        }
    }
    (rows, by0)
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
    let out = pngenc::encode(s.width() as usize, s.height() as usize, s.data());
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
    // And its highest point (surfaceAt's top: the most of h, and of 0).
    let top = f.h.iter().fold(0f32, |t, &v| if v > t { v } else { t });
    c.out.extend_from_slice(&top.to_le_bytes());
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

/// The front's colour along its rays, as bot-avatars' raysOf reads it (form.rs): in the input the front's texels (n × n RGBA) then the form's sd (n × n f32s); at out(), f32s; their bytes' count.
#[no_mangle]
pub extern "C" fn rays(n: u32, cx: f64, cy: f64) -> i32 {
    let n = n as usize;
    let nn = n * n;
    let c = cv();
    if n < 2 || c.input.len() < 8 * nn {
        return 0;
    }
    let sd: Vec<f32> = c.input[4 * nn..8 * nn].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let got = form::rays(&c.input[..4 * nn], &sd, n, cx, cy);
    c.out.clear();
    for v in got {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    c.out.len() as i32
}

/// How far a stack of slices drawn on a surface (m × m) misses its outline, as bot-avatars' measureMiss tells (form.rs): the form's sd (n × n f32s) in the input; at out(), two f32s, the cut and the overhang. Their bytes' count.
#[no_mangle]
pub extern "C" fn miss(id: u32, n: u32) -> i32 {
    let n = n as usize;
    let c = cv();
    let Some(Some(s)) = c.surfaces.get(id as usize) else { return 0 };
    let m = s.width() as usize;
    if n < 2 || s.height() as usize != m || c.input.len() < 4 * n * n {
        return 0;
    }
    let sd: Vec<f32> = c.input[..4 * n * n].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let on: Vec<u8> = s.data().chunks_exact(4).map(|p| p[3]).collect();
    let (cut, over) = form::miss(&on, m, &sd, n);
    c.out.clear();
    c.out.extend_from_slice(&cut.to_le_bytes());
    c.out.extend_from_slice(&over.to_le_bytes());
    8
}

/// How far a turned stack misses its outline (bot-avatars' measureMiss,
/// whole): the kept path (path, as fill takes it) filled white, k levels
/// on both sides, onto a fresh m × m surface, through the stretch undone
/// (ia..jf), at u design units a pixel, each level's shift z·(dxs, dys)
/// and its scale about its centre, as the library's fills make it; then
/// missed as miss does. In the input the levels' z, scale, cx and cy (k
/// f32s each), then the form's sd (n × n f32s). The cut and the overhang,
/// f32s, at out(): 8.
#[no_mangle]
pub extern "C" fn miss_stack(path: i32, k: u32, m: u32, n: u32, u: f64, ia: f64, ib: f64, ic: f64, id: f64, ie: f64, jf: f64, dxs: f64, dys: f64) -> i32 {
    let (k, nn) = (k as usize, (n * n) as usize);
    let c = cv();
    if k == 0 || c.input.len() < 16 * k + 4 * nn {
        return 0;
    }
    let f: Vec<f64> = c.input[..16 * k].chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap()) as f64).collect();
    let (z, scale, cx, cy) = (&f[..k], &f[k..2 * k], &f[2 * k..3 * k], &f[3 * k..4 * k]);
    let sd: Vec<u8> = c.input[16 * k..16 * k + 4 * nn].to_vec();
    let mul = |a: [f64; 6], b: [f64; 6]| [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
    let dst = surface(m, m);
    solid(1.0, 1.0, 1.0, 1.0);
    const PAD: f64 = 3.0;
    let mut all: Vec<Transform> = Vec::new();
    for lv in 0..k {
        let zs: &[f64] = if lv > 0 { &[z[lv], -z[lv]] } else { &[0.0] };
        for &zz in zs {
            let mut t = [1.0 / u, 0.0, 0.0, 1.0 / u, PAD / u, PAD / u];
            t = mul(t, [ia, ib, ic, id, ie, jf]);
            t = mul(t, [1.0, 0.0, 0.0, 1.0, zz * dxs, zz * dys]);
            if lv > 0 {
                let sk = scale[lv];
                t = mul(t, [sk, 0.0, 0.0, sk, cx[lv] - sk * cx[0], cy[lv] - sk * cy[0]]);
            }
            all.push(ts_of(t[0] as f32, t[1] as f32, t[2] as f32, t[3] as f32, t[4] as f32, t[5] as f32));
        }
    }
    // What each covers found at once on the module's threads, then each filled in turn as fill fills it.
    let Some(p) = path_at(path) else {
        drop_surface(dst as u32);
        return 0;
    };
    let mut covers: Vec<Option<Mask>> = (0..all.len()).map(|_| None).collect();
    let out = par::Out::new(&mut covers);
    par::each(all.len(), &|j| {
        if let Some(mut mk) = Mask::new(m, m) {
            mk.fill_path(&p, FillRule::Winding, true, all[j]);
            unsafe { *out.at(j) = Some(mk) };
        }
    });
    // Then filled in turn, as a run (each band of rows through every fill, a later one's opaque cover leaving what it hides): as its own path (n 1), its coverage not kept.
    let ops: Vec<Op> = all.iter().map(|&ts| Op::Fill(Queued { dst: dst as u32, n: 1, path: Some(p.clone()), rule: FillRule::Winding, ts, alpha: 1.0, blend: 0, clip: -1, quality: 1, style: Style::Solid([1.0, 1.0, 1.0, 1.0]) })).collect();
    let mut found: Vec<(usize, Option<Mask>)> = covers.into_iter().enumerate().collect();
    if !run(&ops, 0, &mut found) {
        for (i, op) in ops.iter().enumerate() {
            one(op, i, &mut found);
        }
    }
    // As miss reads it.
    let c = cv();
    c.input.clear();
    c.input.extend_from_slice(&sd);
    let r = miss(dst as u32, n);
    drop_surface(dst as u32);
    r
}

/// A form's occlusion without its edge's darkening, as bot-avatars' edgeLift makes it (form.rs): its ao (n × n bytes) then its sd (n × n f32s) in the input; n × n bytes at out(), their count.
#[no_mangle]
pub extern "C" fn edge_lift(n: u32) -> i32 {
    let nn = (n * n) as usize;
    let c = cv();
    if c.input.len() < 5 * nn {
        return 0;
    }
    let sd: Vec<f32> = c.input[nn..5 * nn].chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    c.out = form::lift(&c.input[..nn], &sd);
    // And its weight: 1 where the form is drawn (its ao isn't 0), as f32s.
    let k: Vec<u8> = c.input[..nn].iter().flat_map(|&a| if a != 0 { 1f32 } else { 0f32 }.to_le_bytes()).collect();
    c.out.extend_from_slice(&k);
    nn as i32
}

/// A form's relief (bot-avatars' reliefFor) at k levels cut with exponent
/// q: in the input its h then its sd, n × n f32s each. Its top, then each
/// level's depth, scale, centre x, centre y and inset, as f32s at out():
/// their bytes' count.
#[no_mangle]
pub extern "C" fn relief(n: u32, k: u32, q: f64) -> i32 {
    let (n, k) = (n as usize, k as usize);
    let all = floats(2 * n * n);
    if n < 2 || k < 1 || all.len() < 2 * n * n {
        return -1;
    }
    let (h, sd) = all.split_at(n * n);
    let r = shape::relief(n, h, sd, k, q);
    put_floats(&r)
}

/// A form's rim (bot-avatars' rimOf): in the input its sd, n × n f32s.
/// (x, y, distance in) of each texel on it, as f32s at out().
#[no_mangle]
pub extern "C" fn rim(n: u32) -> i32 {
    let n = n as usize;
    let sd = floats(n * n);
    if n < 2 || sd.len() < n * n {
        return -1;
    }
    let r = shape::rim(n, sd);
    put_floats(&r)
}

/// An outline's coverage's spans (wear.ts' marksFor): in the input its
/// bytes, n × n. The top and bottom of columns c0..=c1, then each row's
/// first and last texel inside, as i16s at out().
#[no_mangle]
pub extern "C" fn spans(n: u32, c0: u32, c1: u32) -> i32 {
    let n = n as usize;
    let c = cv();
    if n < 2 || c.input.len() < n * n {
        return -1;
    }
    let r = shape::spans(n, &c.input[..n * n], c0 as usize, c1 as usize);
    c.out.clear();
    for v in r {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    c.out.len() as i32
}

/// How far a rim reaches in each of n directions (bot-avatars' reach): in
/// the input the directions, (x, y) f64s, then the rim's m f32s. Each
/// reach, an f64, at out().
#[no_mangle]
pub extern "C" fn reaches(n: u32, m: u32) -> i32 {
    let (n, m) = (n as usize, m as usize);
    let c = cv();
    if c.input.len() < 16 * n + 4 * m {
        return -1;
    }
    let dirs = doubles(2 * n);
    let rim: Vec<f32> = c.input[16 * n..16 * n + 4 * m].chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
    let r = shape::reaches(&rim, &dirs);
    c.out.clear();
    for v in r {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    c.out.len() as i32
}

/// Which of a turned body's slices show (bot-avatars' drawPlasticCap's
/// tests, shape.rs' cull): in the input f64s, the turn's 28 numbers, then
/// k levels' z, scale, cx and cy, then the ring's rn points' x, y and d,
/// then the form's sd (nf × nf f32s). At out(), k i8s for the far half and
/// k for the near: 2k bytes.
#[no_mangle]
pub extern "C" fn cull(k: u32, rn: u32, nf: u32, fur: u32, near_test: u32) -> i32 {
    let (k, rn, nf) = (k as usize, rn as usize, nf as usize);
    let nums = 28 + 4 * k + 3 * rn;
    let c = cv();
    if c.input.len() < 8 * nums + 4 * nf * nf {
        return -1;
    }
    let f = doubles(nums);
    let sd: Vec<f32> = c.input[8 * nums..8 * nums + 4 * nf * nf].chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
    let at = |i: usize, n: usize| &f[28 + i..28 + i + n];
    let (z, scale, cx, cy) = (at(0, k), at(k, k), at(2 * k, k), at(3 * k, k));
    let (rx, ry, rd) = (at(4 * k, rn), at(4 * k + rn, rn), at(4 * k + 2 * rn, rn));
    let (far, near) = shape::cull(&f[..28], z, scale, cx, cy, rx, ry, rd, &sd, nf, fur != 0, near_test != 0);
    let c = cv();
    c.out.clear();
    c.out.extend(far.iter().chain(near.iter()).map(|&v| v as u8));
    c.out.len() as i32
}

/// Felt's grain (wear.ts' grainTile), n × n, straight RGBA at out().
#[no_mangle]
pub extern "C" fn grain(n: u32) -> i32 {
    let c = cv();
    c.out = shape::grain(n as usize);
    c.out.len() as i32
}

/// A surface's alpha, a byte a pixel, at out().
/// What kept path n covers of a size × size square under the transform
/// (a…f), as a fill of it in an opaque colour over nothing leaves its
/// alpha (plastic.ts' rasterize, filled white and read): size² bytes at
/// out(), their count. Nothing drawn, so nothing queued need go first.
#[no_mangle]
pub extern "C" fn raster(n: i32, size: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32) -> i32 {
    let Some(p) = path_at(n) else { return -1 };
    let Some(mut m) = Mask::new(size, size) else { return -1 };
    m.fill_path(&p, FillRule::Winding, true, ts_of(a, b, c, d, e, f));
    let cv = cv();
    cv.out.clear();
    cv.out.extend_from_slice(m.data());
    cv.out.len() as i32
}

#[no_mangle]
pub extern "C" fn alpha(id: u32) -> i32 {
    let c = cv();
    let Some(Some(s)) = c.surfaces.get(id as usize) else { return -1 };
    let a: Vec<u8> = s.data().chunks_exact(4).map(|p| p[3]).collect();
    c.out = a;
    c.out.len() as i32
}

fn put_floats(v: &[f32]) -> i32 {
    let c = cv();
    c.out.clear();
    for f in v {
        c.out.extend_from_slice(&f.to_le_bytes());
    }
    c.out.len() as i32
}

/// A worn thing's surfaces painted (bot-avatars' paintLayers, paint.rs) on
/// dst in the transform, at alpha, by the operation, through the clip: in
/// the input their numbers, f64s (canvas.ts' paintLayers lays them out).
/// The corners painted, (x, y) f64s, at out(): their bytes' count; -1
/// where the numbers aren't whole.
#[no_mangle]
pub extern "C" fn paint_layers(dst: u32, a: f32, b: f32, c: f32, d: f32, e: f32, f: f32, alpha: f32, blend: u32, clip: i32, quality: u32) -> i32 {
    let nums: Vec<f64> = cv().input.chunks_exact(8).map(|b| f64::from_le_bytes(b.try_into().unwrap())).collect();
    let Some((strips, corners)) = paint::paint_layers(&nums) else { return -1 };
    let ts = ts_of(a, b, c, d, e, f);
    for s in strips {
        let mut pb = PathBuilder::new();
        pb.move_to(s.outline[0].0, s.outline[0].1);
        for &(x, y) in &s.outline[1..] {
            pb.line_to(x, y);
        }
        pb.close();
        let Some(path) = pb.finish() else { continue };
        cv().paint = match s.line {
            Some([x0, y0, x1, y1]) => Style::Linear { p0: (x0, y0), p1: (x1, y1), stops: s.stops },
            None => Style::Solid(s.stops[0].1),
        };
        fill_with(dst, 0, path, FillRule::Winding, ts, alpha, blend, clip, quality);
    }
    let c = cv();
    c.out.clear();
    for v in corners {
        c.out.extend_from_slice(&v.to_le_bytes());
    }
    c.out.len() as i32
}

/// A pile's layer made a film in one pass (plastic.ts' gapFilm, tipFilm,
/// sheenFilm), each row as the canvas calls it stands for would leave it:
/// src drawn by pre (an operation, blit's, and its alpha) onto a clear
/// row; then a fill of the colour (straight RGBA, 0 to 1) by source-in;
/// then, where over, that drawn over dst's row at its alpha, else dst's row
/// that. Rows at once on the module's threads. False where the two
/// surfaces aren't of one size.
#[no_mangle]
pub extern "C" fn film(dst: u32, src: u32, pre: u32, pre_alpha: f32, r: f32, g: f32, b: f32, a: f32, over: u32, post_alpha: f32) -> i32 {
    let c = cv();
    if dst == src {
        return 0;
    }
    let (Some(Some(sp)), Some(Some(_))) = (c.surfaces.get(src as usize), c.surfaces.get(dst as usize)) else { return 0 };
    let (w, h) = (sp.width() as usize, sp.height() as usize);
    let sdata: &[u8] = unsafe { std::slice::from_raw_parts(sp.data().as_ptr(), sp.data().len()) };
    let Some(Some(dp)) = c.surfaces.get_mut(dst as usize) else { return 0 };
    if dp.width() as usize != w || dp.height() as usize != h {
        return 0;
    }
    let k = |v: f32| (v.clamp(0.0, 1.0) * 255.0 + 0.5) as u32;
    let (kp, kq) = (k(pre_alpha), k(post_alpha));
    let ink = blit::pixel([r, g, b, a], 1.0).to_le_bytes();
    let dout = par::Out::new(dp.data_mut());
    par::rows(h, 1, &|ys| {
        let mut tmp = vec![0u8; w * 4];
        let solid: Vec<u8> = (0..w).flat_map(|_| ink).collect();
        let full = vec![255u8; w];
        for y in ys {
            let srow = &sdata[y * w * 4..(y + 1) * w * 4];
            tmp.fill(0);
            if pre == blit::COPY && kp >= 255 {
                tmp.copy_from_slice(srow);
            } else {
                blit::row(pre, &mut tmp, srow, None, kp, None);
            }
            blit::row(blit::SRC_IN, &mut tmp, &solid, Some(&full), 255, None);
            let drow = unsafe { dout.slice(y * w * 4, w * 4) };
            if over != 0 {
                blit::row(blit::SRC_OVER, drow, &tmp, None, kq, None);
            } else {
                drow.copy_from_slice(&tmp);
            }
        }
    });
    1
}

/// The places of the input's n f64s in their order, ties as they came (a
/// stable sort, as JavaScript's), at out() as u32s: their bytes' count.
#[no_mangle]
pub extern "C" fn order(n: u32) -> i32 {
    let c = cv();
    let n = n as usize;
    let Some(b) = c.input.get(..8 * n) else { return -1 };
    // As (a, b) => a - b compares a sort's numbers: -0 as 0. (NaN has no order there; as 0 here, so the order stays a total one.)
    let v: Vec<f64> = b.chunks_exact(8).map(|q| f64::from_le_bytes(q.try_into().unwrap())).map(|x| if x.is_nan() { 0.0 } else { x + 0.0 }).collect();
    let mut ord: Vec<u32> = (0..n as u32).collect();
    ord.sort_by(|&p, &q| v[p as usize].total_cmp(&v[q as usize]));
    c.out.clear();
    for i in ord {
        c.out.extend_from_slice(&i.to_le_bytes());
    }
    c.out.len() as i32
}

/// At most n of the module's threads helping its own from now (par.rs):
/// those past it end, giving their threads back to the plugin's others.
#[no_mangle]
pub extern "C" fn threads(n: u32) {
    par::set_helpers(n as usize);
}

/// Bytes deflated in parts of PART on the module's threads: the parts'
/// count and the bytes' (u32s), each part's deflated length (u32s), then
/// each part's stream.
const PART: usize = 128 << 10;
fn pack(b: &[u8]) -> Vec<u8> {
    let k = b.len().div_ceil(PART).max(1);
    let mut parts: Vec<Vec<u8>> = vec![Vec::new(); k];
    let o = par::Out::new(&mut parts);
    par::each(k, &|i| unsafe { *o.at(i) = fdeflate::compress_to_vec(&b[i * PART..((i + 1) * PART).min(b.len())]) });
    let mut out = Vec::with_capacity(8 + 4 * k + parts.iter().map(|p| p.len()).sum::<usize>());
    out.extend_from_slice(&(k as u32).to_le_bytes());
    out.extend_from_slice(&(b.len() as u32).to_le_bytes());
    for p in &parts {
        out.extend_from_slice(&(p.len() as u32).to_le_bytes());
    }
    for p in &parts {
        out.extend_from_slice(p);
    }
    out
}

/// What pack packed, its parts inflated on the module's threads; None
/// where the bytes aren't that.
fn unpack(b: &[u8]) -> Option<Vec<u8>> {
    let u = |i: usize| b.get(i..i + 4).map(|v| u32::from_le_bytes(v.try_into().unwrap()) as usize);
    let (k, n) = (u(0)?, u(4)?);
    if k != n.div_ceil(PART).max(1) {
        return None;
    }
    let mut at = 8 + 4 * k;
    let mut spans = Vec::with_capacity(k);
    for i in 0..k {
        let l = u(8 + 4 * i)?;
        spans.push(at..at + l);
        at += l;
    }
    if at != b.len() {
        return None;
    }
    let mut out = vec![0u8; n];
    let o = par::Out::new(&mut out);
    let bad = std::sync::atomic::AtomicBool::new(false);
    par::each(k, &|i| {
        let want = (n - i * PART).min(PART);
        match fdeflate::decompress_to_vec(&b[spans[i].clone()]) {
            Ok(v) if v.len() == want => unsafe { o.slice(i * PART, want) }.copy_from_slice(&v),
            _ => bad.store(true, std::sync::atomic::Ordering::Relaxed),
        }
    });
    (!bad.into_inner()).then_some(out)
}

/// The input's n bytes packed (pack), at out(): its bytes' count.
#[no_mangle]
pub extern "C" fn deflate(n: u32) -> i32 {
    let c = cv();
    let Some(b) = c.input.get(..n as usize) else { return -1 };
    c.out = pack(b);
    c.out.len() as i32
}

/// The input's n bytes unpacked (deflate's), at out(): its bytes' count, -1 where they aren't that.
#[no_mangle]
pub extern "C" fn inflate(n: u32) -> i32 {
    let c = cv();
    let Some(b) = c.input.get(..n as usize) else { return -1 };
    let Some(b) = unpack(b) else { return -1 };
    c.out = b;
    c.out.len() as i32
}

/// Which of a pile's eight surfaces are black (the dark layer, the core):
/// the others are white. Each is a colour at its alpha, so its alpha alone
/// is all of it.
const PILE_BLACK: [bool; 8] = [true, false, false, false, false, false, false, true];

/// A baked pile packed (fur_pack) to be kept and handed to another drawing
/// worker: in the input its eight surfaces' ids (as bake_fur gives them),
/// i32s. At out(): their alphas, one after another, deflated: their bytes'
/// count, -1 where a surface is gone.
#[no_mangle]
pub extern "C" fn fur_pack() -> i32 {
    let c = cv();
    if c.input.len() < 32 {
        return -1;
    }
    let ids: Vec<usize> = c.input[..32].chunks_exact(4).map(|b| i32::from_le_bytes(b.try_into().unwrap()) as usize).collect();
    let mut from = Vec::with_capacity(8);
    let mut n = 0;
    for &id in &ids {
        let Some(Some(s)) = c.surfaces.get(id) else { return -1 };
        from.push((s.data(), n));
        n += s.data().len() / 4;
    }
    // Each surface's alphas on the module's threads.
    let mut alpha = vec![0u8; n];
    let o = par::Out::new(&mut alpha);
    par::each(from.len(), &|k| {
        let (d, at) = from[k];
        for (a, p) in unsafe { o.slice(at, d.len() / 4) }.iter_mut().zip(d.chunks_exact(4)) {
            *a = p[3];
        }
    });
    c.out = pack(&alpha);
    c.out.len() as i32
}

/// A pile unpacked (from fur_pack's bytes, the input) into eight new
/// surfaces, r pixels a side the mask, haze and core, the film's the
/// others: their ids at out(), i32s, as bake_fur gives them; -1 where the
/// bytes aren't a pile of that size.
#[no_mangle]
pub extern "C" fn fur_unpack(r: u32, rb: u32, n: u32) -> i32 {
    let c = cv();
    let Some(b) = c.input.get(..n as usize) else { return -1 };
    let Some(alpha) = unpack(b) else { return -1 };
    let sizes = [rb, rb, rb, rb, rb, r, r, r];
    if alpha.len() != sizes.iter().map(|&w| (w * w) as usize).sum::<usize>() {
        return -1;
    }
    // The surfaces made here, then filled a layer a part on the module's threads.
    let ids: Vec<i32> = sizes.iter().map(|&w| surface(w, w)).collect();
    let mut starts = [0usize; 8];
    for k in 1..8 {
        starts[k] = starts[k - 1] + (sizes[k - 1] * sizes[k - 1]) as usize;
    }
    let outs: Vec<par::Out<u8>> = ids.iter().map(|&id| par::Out::new(cv().surfaces[id as usize].as_mut().expect("a surface just made").data_mut())).collect();
    par::each(8, &|k| {
        let n = (sizes[k] * sizes[k]) as usize;
        let d = unsafe { outs[k].slice(0, n * 4) };
        for (px, &a) in d.chunks_exact_mut(4).zip(&alpha[starts[k]..starts[k] + n]) {
            let v = if PILE_BLACK[k] { 0 } else { a };
            px.copy_from_slice(&[v, v, v, a]);
        }
    });
    let c = cv();
    c.out.clear();
    for id in ids {
        c.out.extend_from_slice(&id.to_le_bytes());
    }
    c.out.len() as i32
}
