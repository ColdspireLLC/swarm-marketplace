//! The face, stitched on: eyes (and the brows of one worried), cheeks
//! where it smiles, a nose or a beak. Flat and crisp, as embroidered eyes
//! are, with a glint; each a distance field like the body's, so its edge
//! is as smooth at any size. In two layers: the eyes, which the plugin
//! draws apart to blink and glance while the bot works, and the rest.

use crate::{capsule, circle, ellipse, mix, rgb_of, triangle, Rgb, METRICS};

/// One mark of the face: its shape, its paint, and which layer it's of.
pub struct Mark {
    shape: Shape,
    paint: Paint,
    pub eyes: bool,
    /// Ink cut out of a one-colour mark (Flux's): an eye, a brow.
    pub ink: bool,
}

enum Shape {
    Ellipse(f64, f64, f64, f64),
    Circle(f64, f64, f64),
    /// A rectangle about its middle, its width and height, its corners' radius.
    Round(f64, f64, f64, f64, f64),
    /// A stroke along a circle's arc through three points, of a width.
    Arc { cx: f64, cy: f64, r: f64, a0: f64, span: f64, w: f64, ends: [(f64, f64); 2] },
    Seg(f64, f64, f64, f64, f64),
    Tri([(f64, f64); 3], f64),
}

enum Paint {
    Flat(Rgb, f64),
    /// From the first colour at y0 to the second at y1.
    Down(Rgb, Rgb, f64, f64),
    /// Its colour fading out from its middle: a blush.
    Blush(Rgb, f64),
    /// From the first colour at a point to the second at a radius.
    Ball(Rgb, Rgb, f64, f64, f64),
}

impl Shape {
    /// Its distance inside, in units.
    fn sdf(&self, x: f64, y: f64) -> f64 {
        match *self {
            Shape::Ellipse(cx, cy, a, b) => ellipse(x, y, cx, cy, a, b, 0.0),
            Shape::Circle(cx, cy, r) => circle(x, y, cx, cy, r),
            Shape::Round(cx, cy, w, h, r) => {
                let (qx, qy) = ((x - cx).abs() - w / 2.0 + r, (y - cy).abs() - h / 2.0 + r);
                r - (qx.max(0.0).hypot(qy.max(0.0)) + qx.max(qy).min(0.0))
            }
            Shape::Arc { cx, cy, r, a0, span, w, ends } => {
                let t = (y - cy).atan2(x - cx);
                let along = (t - a0).rem_euclid(2.0 * std::f64::consts::PI);
                if along <= span {
                    w / 2.0 - ((x - cx).hypot(y - cy) - r).abs()
                } else {
                    w / 2.0 - (x - ends[0].0).hypot(y - ends[0].1).min((x - ends[1].0).hypot(y - ends[1].1))
                }
            }
            Shape::Seg(ax, ay, bx, by, w) => capsule(x, y, ax, ay, bx, by, w / 2.0, w / 2.0),
            Shape::Tri(p, k) => triangle(x, y, p, k),
        }
    }
}

/// A stroke along the circle through a, m and b, from a to b by way of m.
fn arc3(a: (f64, f64), m: (f64, f64), b: (f64, f64), w: f64) -> Shape {
    let d = 2.0 * (a.0 * (m.1 - b.1) + m.0 * (b.1 - a.1) + b.0 * (a.1 - m.1));
    let sq = |p: (f64, f64)| p.0 * p.0 + p.1 * p.1;
    let cx = (sq(a) * (m.1 - b.1) + sq(m) * (b.1 - a.1) + sq(b) * (a.1 - m.1)) / d;
    let cy = (sq(a) * (b.0 - m.0) + sq(m) * (a.0 - b.0) + sq(b) * (m.0 - a.0)) / d;
    let r = (a.0 - cx).hypot(a.1 - cy);
    let ang = |p: (f64, f64)| (p.1 - cy).atan2(p.0 - cx);
    let tau = 2.0 * std::f64::consts::PI;
    let (ta, tm, tb) = (ang(a), ang(m), ang(b));
    // Whichever way round passes m.
    let (a0, span) = if (tm - ta).rem_euclid(tau) <= (tb - ta).rem_euclid(tau) { (ta, (tb - ta).rem_euclid(tau)) } else { (tb, (ta - tb).rem_euclid(tau)) };
    Shape::Arc { cx, cy, r, a0, span, w, ends: [a, b] }
}

impl Mark {
    /// Its colour and how much of it at x, y (alpha over its coverage).
    fn paint(&self, x: f64, y: f64) -> (Rgb, f64) {
        match self.paint {
            Paint::Flat(c, a) => (c, a),
            Paint::Down(c0, c1, y0, y1) => (mix(c0, c1, ((y - y0) / (y1 - y0)).clamp(0.0, 1.0)), 1.0),
            Paint::Blush(c, a) => {
                let Shape::Ellipse(cx, cy, rx, ry) = self.shape else { return (c, a) };
                let q = ((x - cx) / rx).hypot((y - cy) / ry).min(1.0);
                (c, a * (1.0 - q) * (1.0 - q))
            }
            Paint::Ball(c0, c1, px, py, r) => (mix(c0, c1, ((x - px).hypot(y - py) / r).clamp(0.0, 1.0)), 1.0),
        }
    }

    /// Its colour and coverage at x, y (units from the body's middle), k pixels a unit.
    pub fn at(&self, x: f64, y: f64, k: f64) -> Option<(Rgb, f64)> {
        let d = self.shape.sdf(x, y);
        let cover = (d * k + 0.5).clamp(0.0, 1.0);
        if cover <= 0.0 {
            return None;
        }
        let (c, a) = self.paint(x, y);
        Some((c, cover * a))
    }

    /// Whether x, y is inside it.
    pub fn inside(&self, x: f64, y: f64) -> bool {
        self.shape.sdf(x, y) > 0.0
    }
}

pub struct Face {
    pub face: u32,
    pub nose: u32,
    /// 1 worried (it needs the user), 2 asleep (its thread is gone).
    pub mood: u32,
    /// What the eyes are on is dark: they're drawn light.
    pub light: bool,
    /// Its colour is an orange's or a yellow's: a beak deeper than its body.
    pub warm: bool,
}

/// The face's marks for a body of shape, back to front.
pub fn marks(f: &Face, shape: u32) -> Vec<Mark> {
    let [_, y, gap, _] = METRICS[shape as usize];
    let (l, r) = (-gap, gap);
    let navy = rgb_of(0x1B1A2E);
    let ink = if f.light { rgb_of(0xF4F2EE) } else { navy };
    let white = rgb_of(0xFFFFFF);
    let sclera = rgb_of(0xFBFAF7);
    let mut m: Vec<Mark> = Vec::new();
    let mut eye = |shape, paint, ink| m.push(Mark { shape, paint, eyes: true, ink });
    let glint = !f.light;
    let oval = |eye: &mut dyn FnMut(Shape, Paint, bool), x: f64| {
        eye(Shape::Ellipse(x, y, 2.55, 3.45), Paint::Flat(ink, 1.0), true);
        if glint {
            eye(Shape::Circle(x + 0.9, y - 1.2, 0.75), Paint::Flat(white, 0.9), false);
        }
    };
    let happy = |x: f64| arc3((x - 2.9, y + 1.0), (x, y - 1.0), (x + 2.9, y + 1.0), 1.9);
    let shut = |x: f64| arc3((x - 2.9, y - 0.2), (x, y + 1.2), (x + 2.9, y - 0.2), 1.8);
    let face = if f.mood == 2 && f.face != 8 && f.face < 9 { 5 } else { f.face };
    match face {
        1 => {
            eye(Shape::Circle(l, y, 2.2), Paint::Flat(ink, 1.0), true);
            eye(Shape::Circle(r, y, 2.2), Paint::Flat(ink, 1.0), true);
        }
        2 => {
            eye(happy(l), Paint::Flat(ink, 1.0), true);
            eye(happy(r), Paint::Flat(ink, 1.0), true);
        }
        4 => {
            oval(&mut eye, l);
            eye(happy(r), Paint::Flat(ink, 1.0), true);
        }
        5 => {
            eye(shut(l), Paint::Flat(ink, 1.0), true);
            eye(shut(r), Paint::Flat(ink, 1.0), true);
        }
        6 => {
            for x in [l, r] {
                eye(Shape::Circle(x, y, 4.3), Paint::Flat(sclera, 1.0), false);
                eye(Shape::Circle(x + 0.6, y + 0.5, 2.3), Paint::Flat(navy, 1.0), true);
                eye(Shape::Circle(x + 1.4, y - 0.6, 0.8), Paint::Flat(white, 1.0), false);
            }
        }
        7 => {
            eye(Shape::Circle(0.0, y, 6.4), Paint::Flat(sclera, 1.0), false);
            eye(Shape::Circle(0.8, y + 0.6, 3.4), Paint::Flat(navy, 1.0), true);
            eye(Shape::Circle(2.0, y - 1.0, 1.2), Paint::Flat(white, 1.0), false);
        }
        8 => {
            let w = (r - l + 9.0).max(10.0);
            eye(Shape::Round(0.0, y, w, 8.8, 4.4), Paint::Down(rgb_of(0x3A3850), rgb_of(0x121120), y - 4.4, y + 4.4), true);
            eye(Shape::Round(0.0, y - 2.6, w - 4.8, 1.6, 0.8), Paint::Flat(white, 0.18), false);
            let tall = if f.mood == 2 { 1.4 } else { 3.0 };
            let cyan = rgb_of(0x7FE7FF);
            eye(Shape::Round(l, y, 5.2, tall, tall / 2.0), Paint::Flat(cyan, 1.0), false);
            eye(Shape::Round(r, y, 5.2, tall, tall / 2.0), Paint::Flat(cyan, 1.0), false);
        }
        9 | 10 | 11 => {}
        _ => {
            oval(&mut eye, l);
            oval(&mut eye, r);
        }
    }
    if f.mood == 1 && f.face < 9 {
        let by = y - match f.face {
            6 => 7.2,
            7 => 9.0,
            8 => 7.0,
            _ => 5.6,
        };
        if f.face == 7 {
            eye(arc3((-5.0, by + 1.0), (0.0, by - 0.7), (5.0, by + 1.0), 1.6), Paint::Flat(ink, 1.0), true);
        } else {
            eye(Shape::Seg(l - 3.0, by + 1.0, l + 2.0, by - 1.2, 1.6), Paint::Flat(ink, 1.0), true);
            eye(Shape::Seg(r - 2.0, by - 1.2, r + 3.0, by + 1.0, 1.6), Paint::Flat(ink, 1.0), true);
        }
    }
    let mut rest = |shape, paint| m.push(Mark { shape, paint, eyes: false, ink: false });
    if matches!(f.face, 2 | 3 | 4) {
        let blush = rgb_of(0xFF6F91);
        rest(Shape::Ellipse(l - 2.6, y + 4.6, 3.6, 2.4), Paint::Blush(blush, 0.55));
        rest(Shape::Ellipse(r + 2.6, y + 4.6, 3.6, 2.4), Paint::Blush(blush, 0.55));
    }
    if f.face == 3 && f.nose == 0 {
        rest(arc3((-2.6, y + 4.4), (0.0, y + 5.6), (2.6, y + 4.4), 1.6), Paint::Flat(ink, 1.0));
    }
    match f.nose {
        1 => {
            let (top, foot) = if f.warm { (rgb_of(0xD9541C), rgb_of(0xA83A10)) } else { (rgb_of(0xFFB547), rgb_of(0xE88A1A)) };
            rest(Shape::Tri([(-2.7, y + 3.6), (2.7, y + 3.6), (0.0, y + 7.4)], 0.6), Paint::Down(top, foot, y + 3.0, y + 8.0));
        }
        2 => {
            rest(Shape::Ellipse(0.0, y + 4.4, 2.2, 1.6), Paint::Flat(ink, 1.0));
            rest(Shape::Ellipse(0.6, y + 3.8, 0.7, 0.45), Paint::Flat(white, 0.7));
        }
        3 => {
            rest(Shape::Tri([(-1.6, y + 3.6), (1.6, y + 3.6), (0.0, y + 5.4)], 0.55), Paint::Flat(rgb_of(0xF27C9B), 1.0));
            rest(arc3((0.0, y + 5.6), (-1.1, y + 6.9), (-2.4, y + 6.8), 1.1), Paint::Flat(ink, 1.0));
            rest(arc3((0.0, y + 5.6), (1.1, y + 6.9), (2.4, y + 6.8), 1.1), Paint::Flat(ink, 1.0));
            for (s, x0, x1) in [(-1.0, l - 8.0, l - 2.6), (1.0, r + 8.0, r + 2.6)] {
                let _ = s;
                rest(Shape::Seg(x0, y + 3.4, x1, y + 4.6, 0.9), Paint::Flat(ink, 0.6));
                rest(Shape::Seg(x0, y + 6.6, x1, y + 6.0, 0.9), Paint::Flat(ink, 0.6));
            }
        }
        4 => {
            rest(Shape::Ellipse(0.0, y + 5.4, 4.6, 3.4), Paint::Ball(rgb_of(0xFFC2D1), rgb_of(0xE98AA6), -0.9, y + 4.2, 5.5));
            rest(Shape::Ellipse(-1.6, y + 5.5, 0.85, 1.2), Paint::Flat(rgb_of(0x8E3B57), 1.0));
            rest(Shape::Ellipse(1.6, y + 5.5, 0.85, 1.2), Paint::Flat(rgb_of(0x8E3B57), 1.0));
        }
        _ => {}
    }
    // The rest goes under the eyes: blush under a wide eye's white.
    m.sort_by_key(|k| k.eyes);
    m
}
