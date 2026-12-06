//! A bot's character drawn as a plush toy: its body a soft dome in its
//! colour, lit from the top left, with fur standing off its edge and a
//! fine nap over it; its markings dyed into that fur, its ears sewn on
//! behind, and what it wears (a crown, a halo, a sprout) in materials of
//! their own. Every part is a distance field in the avatar's 64-unit box,
//! so its light and its fur come out of its own shape at any size. The
//! face is stitched on over it (face.rs), and drawn apart while the bot
//! works, so its eyes can look round and blink.
//!
//! The plugin's QuickJS took over a second for a large one; this takes a
//! few milliseconds. Built as plush.wasm beside the plugin (README.md).

use std::f64::consts::PI;

mod face;
use face::Face;

/// The body's middle, in the 64-unit box.
const CX: f64 = 32.0;
const CY: f64 = 37.0;

// ---- Distance fields: positive inside, in units ----

fn smoothstep(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// A shape round the body's middle by its radius at each angle.
fn radial(x: f64, y: f64, r_of: &dyn Fn(f64) -> f64) -> f64 {
    let r = x.hypot(y);
    let t = y.atan2(x);
    let e = 0.01;
    let rt = r_of(t);
    let dr = (r_of(t + e) - r_of(t - e)) / (2.0 * e);
    // The slope's correction matters at the edge; toward the middle, where every angle meets, it'd tear the field.
    (rt - r) / (1.0 + (dr / r.max(rt * 0.7)).powi(2)).sqrt()
}

fn ellipse_r(t: f64, a: f64, b: f64) -> f64 {
    1.0 / (t.cos() / a).hypot(t.sin() / b)
}

fn super_r(t: f64, a: f64, b: f64, n: f64) -> f64 {
    ((t.cos() / a).abs().powf(n) + (t.sin() / b).abs().powf(n)).powf(-1.0 / n)
}

/// Inside an ellipse about cx, cy, turned by rot (iq's approximation).
fn ellipse(x: f64, y: f64, cx: f64, cy: f64, a: f64, b: f64, rot: f64) -> f64 {
    let (mut dx, mut dy) = (x - cx, y - cy);
    if rot != 0.0 {
        let (s, c) = rot.sin_cos();
        let (rx, ry) = (c * dx + s * dy, -s * dx + c * dy);
        dx = rx;
        dy = ry;
    }
    let k0 = (dx / a).hypot(dy / b);
    let k1 = (dx / (a * a)).hypot(dy / (b * b));
    if k1 < 1e-6 {
        a.min(b)
    } else {
        -(k0 * (k0 - 1.0)) / k1
    }
}

fn circle(x: f64, y: f64, cx: f64, cy: f64, r: f64) -> f64 {
    r - (x - cx).hypot(y - cy)
}

/// A capsule from a to b, of radius r tapering to r2.
fn capsule(x: f64, y: f64, ax: f64, ay: f64, bx: f64, by: f64, r: f64, r2: f64) -> f64 {
    let (px, py, vx, vy) = (x - ax, y - ay, bx - ax, by - ay);
    let h = ((px * vx + py * vy) / (vx * vx + vy * vy)).clamp(0.0, 1.0);
    r + (r2 - r) * h - (px - vx * h).hypot(py - vy * h)
}

/// A triangle wound clockwise on the screen, grown round by k.
fn triangle(x: f64, y: f64, p: [(f64, f64); 3], k: f64) -> f64 {
    let mut d = f64::INFINITY;
    let mut inside = true;
    for i in 0..3 {
        let (ax, ay) = p[i];
        let (bx, by) = p[(i + 1) % 3];
        let (ex, ey, wx, wy) = (bx - ax, by - ay, x - ax, y - ay);
        let h = ((wx * ex + wy * ey) / (ex * ex + ey * ey)).clamp(0.0, 1.0);
        d = d.min((wx - ex * h).hypot(wy - ey * h));
        if ex * wy - ey * wx < 0.0 {
            inside = false;
        }
    }
    (if inside { d } else { -d }) + k
}

/// Two shapes joined, the seam between them filled smoothly by k.
fn join(a: f64, b: f64, k: f64) -> f64 {
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.max(b) + h * h * k * 0.25
}

/// The smaller of two distances, its corner rounded by k: no crease down its bisector.
fn soft(a: f64, b: f64, k: f64) -> f64 {
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}

// ---- Bodies ----

/// A body's top (y from the middle), its eyes' line, half their gap, and its half width there.
const METRICS: [[f64; 4]; 13] = [
    [-18.5, -1.5, 6.6, 19.0],  // orb
    [-20.0, -4.0, 5.8, 15.0],  // bean
    [-17.5, -1.5, 6.8, 18.5],  // squircle
    [-18.0, -1.5, 6.6, 18.5],  // blob
    [-19.0, -3.0, 6.2, 17.5],  // ghost
    [-19.5, -1.0, 6.2, 17.0],  // flower
    [-20.5, 0.0, 5.4, 14.0],   // star
    [-19.0, -1.5, 6.6, 19.0],  // hex
    [-19.0, 3.0, 6.0, 16.0],   // drop
    [-19.0, 0.0, 6.8, 19.5],   // cloud
    [-20.0, -1.0, 6.2, 17.0],  // clover
    [-12.0, 1.5, 7.2, 21.0],   // pebble
    [-20.0, 4.0, 5.4, 12.0],   // triangle
];

fn body(shape: u32, x: f64, y: f64) -> f64 {
    match shape {
        1 => radial(x, y, &|t| super_r(t, 15.5, 20.0, 2.4)),
        2 => radial(x, y, &|t| super_r(t, 18.5, 17.5, 4.2)),
        3 => radial(x, y, &|t| 18.8 * (1.0 + 0.075 * (2.0 * t + 0.6).cos() + 0.05 * (3.0 * t + 2.1).cos() + 0.03 * (5.0 * t + 0.4).cos())),
        4 => {
            if y < -1.5 {
                17.5 - x.hypot(y + 1.5)
            } else {
                let hem = 17.6 - 2.4 * (0.5 + 0.5 * (x * 2.0 * PI / 11.7).cos());
                soft(17.5 - x.abs(), hem - y, 5.0)
            }
        }
        5 => radial(x, y, &|t| 17.2 + 2.6 * (6.0 * (t + PI / 2.0)).cos()),
        6 => radial(x, y - 1.5, &|t| 13.2 + 9.0 * ((1.0 + (5.0 * (t + PI / 2.0)).cos()) / 2.0).powf(1.4)),
        7 => {
            // A hexagon of flat top and bottom, its corners rounded by 6.
            let k = [-0.866025404, 0.5, 0.577350269];
            let (mut px, mut py) = (x.abs(), y.abs());
            let d = 2.0 * (k[0] * px + k[1] * py).min(0.0);
            px -= d * k[0];
            py -= d * k[1];
            let r = 13.0;
            px -= px.clamp(-k[2] * r, k[2] * r);
            py -= r;
            6.0 - px.hypot(py) * py.signum()
        }
        8 => {
            let c = circle(x, y, 0.0, 4.0, 16.5);
            if y >= 4.0 {
                c
            } else {
                // Narrowing to a soft point at the top.
                let s = ((y + 19.0) / 23.0).clamp(0.0, 1.0);
                let w = 16.5 * (s * PI / 2.0).sin().powf(1.25);
                (w - x.abs()).min((y + 19.0) * 1.2).max(c.min(0.0)) * (0.75 + 0.25 * s)
            }
        }
        9 => radial(x, y, &|t| ellipse_r(t, 20.0, 17.0) + 2.3 * (5.0 * (t + PI / 2.0)).cos() * smoothstep(0.35, -0.7, t.sin())),
        10 => radial(x, y, &|t| 16.6 + 3.4 * (4.0 * t).cos()),
        11 => radial(x, y - 3.0, &|t| ellipse_r(t, 21.5, 15.0)),
        12 => triangle(x, y, [(0.0, -16.0), (17.5, 15.5), (-17.5, 15.5)], 5.0),
        _ => radial(x, y, &|t| ellipse_r(t, 19.5, 18.5)),
    }
}

fn marking(m: u32, shape: u32, x: f64, y: f64) -> f64 {
    let [top, e, g, half] = METRICS[shape as usize];
    match m {
        // A penguin's face: round each eye, joined, and down its front.
        1 => join(join(ellipse(x, y, -g + 0.4, e + 1.0, 7.4, 7.2, 0.0), ellipse(x, y, g - 0.4, e + 1.0, 7.4, 7.2, 0.0), 3.0), ellipse(x, y, 0.0, e + 13.0, 12.5, 12.5, 0.0), 4.0),
        // Low on its front, as wide as its body takes: under its eyes with room for a mouth between.
        2 => {
            let rx = (half * 0.6).min(11.0);
            ellipse(x, y, 0.0, e + 14.5, rx, rx * 0.86, 0.0)
        }
        3 => ellipse(x, y, 0.0, e + 7.5, 8.2, 5.8, 0.0),
        4 => ellipse(x, y, -g, e + 0.6, 4.6, 5.8, 0.35).max(ellipse(x, y, g, e + 0.6, 4.6, 5.8, -0.35)),
        5 => capsule(x, y, 0.0, top - 4.0, 0.0, e - 6.0, 2.7, 2.7),
        6 => circle(x, y, -11.0, e + 11.0, 3.2).max(circle(x, y, 12.0, e + 7.0, 2.6)).max(circle(x, y, 9.5, e + 15.0, 2.0)).max(circle(x, y, -8.0, e - 10.0, 2.1)),
        _ => -1e9,
    }
}

// ---- Parts and their materials ----

type Rgb = [f64; 3];

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Body,
    Back,
    Front,
}

#[derive(Clone, Copy)]
struct Part {
    /// Which of the avatar's pieces (see sdf).
    id: u32,
    kind: Kind,
    color: Rgb,
    fur: f64,
    gloss: f64,
    round: f64,
    dyed: Option<Rgb>,
}

struct Look {
    shape: u32,
    accessory: u32,
    marking: u32,
    base: Rgb,
    tone: Rgb,
    inner: Rgb,
    leaf: Rgb,
}

const GOLD: Rgb = [0.905, 0.479, 0.042];
const IVORY: Rgb = [0.879, 0.791, 0.624];
const RUBY: Rgb = [0.783, 0.064, 0.074];

fn mix(a: Rgb, b: Rgb, t: f64) -> Rgb {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/// Piece ids: 0 the body; 10 and up what it wears, by accessory and piece.
fn parts(l: &Look) -> Vec<Part> {
    let deep = mix(l.base, [0.0; 3], 0.35);
    let p = |id, kind, color, fur, gloss, round, dyed| Part { id, kind, color, fur, gloss, round, dyed };
    let mut v = Vec::with_capacity(4);
    match l.accessory {
        1 => {
            v.push(p(11, Kind::Back, deep, 0.0, 0.3, 1.2, None));
            v.push(p(12, Kind::Front, mix(l.base, [1.0; 3], 0.15), 0.0, 0.9, 3.3, None));
        }
        2 => {
            v.push(p(21, Kind::Back, l.leaf, 0.0, 0.15, 1.0, None));
            v.push(p(22, Kind::Front, l.leaf, 0.0, 0.2, 2.4, None));
        }
        3 => v.push(p(31, Kind::Back, l.base, 1.0, 0.0, 4.0, Some(l.inner))),
        4 => v.push(p(41, Kind::Back, l.base, 1.0, 0.0, 4.5, Some(l.inner))),
        5 => v.push(p(51, Kind::Front, GOLD, 0.0, 1.0, 1.5, None)),
        6 => v.push(p(61, Kind::Back, IVORY, 0.0, 0.55, 2.4, None)),
        7 => v.push(p(71, Kind::Front, GOLD, 0.0, 1.0, 1.6, Some(RUBY))),
        8 => v.push(p(81, Kind::Front, GOLD, 0.0, 0.8, 2.0, None)),
        _ => {}
    }
    let marked = if l.marking > 0 { Some(l.tone) } else { None };
    v.push(p(0, Kind::Body, l.base, 1.0, 0.0, 9.0, marked));
    // Back to front.
    v.sort_by_key(|q| match q.kind {
        Kind::Back => 0,
        Kind::Body => 1,
        Kind::Front => 2,
    });
    v
}

/// Piece id's distance at x, y from the body's middle, and where it's dyed its second colour.
fn sdf(id: u32, l: &Look, x: f64, y: f64) -> f64 {
    let [t, _, _, half] = METRICS[l.shape as usize];
    let h = half.min(18.0);
    match id {
        0 => body(l.shape, x, y),
        11 => capsule(x, y, 0.0, t + 4.0, 0.0, t - 6.0, 1.15, 1.15),
        12 => circle(x, y, 0.0, t - 8.5, 3.3),
        21 => capsule(x, y, 0.0, t + 3.0, 0.0, t - 4.5, 1.0, 1.0),
        22 => ellipse(x, y, -4.6, t - 6.5, 5.2, 2.6, -0.5).max(ellipse(x, y, 4.6, t - 7.2, 5.2, 2.6, 0.5)),
        31 => triangle(x, y, [(-h + 1.0, t + 9.0), (-h + 4.0, t - 6.5), (-h + 13.0, t + 2.5)], 2.2).max(triangle(x, y, [(h - 13.0, t + 2.5), (h - 4.0, t - 6.5), (h - 1.0, t + 9.0)], 2.2)),
        41 => circle(x, y, -h + 3.5, t + 4.0, 6.4).max(circle(x, y, h - 3.5, t + 4.0, 6.4)),
        51 => 1.5 - ellipse(x, y, 0.0, t - 6.0, 11.5, 3.4, 0.0).abs(),
        61 => capsule(x, y, -8.5, t + 5.0, -13.5, t - 6.0, 3.4, 1.1).max(capsule(x, y, 8.5, t + 5.0, 13.5, t - 6.0, 3.4, 1.1)),
        71 => {
            // Sits on the head: its band over the top.
            let t = t + 2.5;
            let band = (9.0 - x.abs()).min((y - (t - 3.5)).min(t + 2.0 - y));
            let spike = |cx: f64, top: f64| triangle(x, y, [(cx - 4.0, t - 2.0), (cx, top), (cx + 4.0, t - 2.0)], 0.6);
            join(spike(-6.0, t - 10.5).max(spike(0.0, t - 12.5)).max(spike(6.0, t - 10.5)), band, 1.2) - 0.4
        }
        81 => radial(x - h + 1.0, y - t + 1.0, &|u| 2.0 + 5.2 * (2.0 * u).cos().abs().powi(5)),
        _ => -1e9,
    }
}

fn dye(id: u32, l: &Look, x: f64, y: f64) -> f64 {
    let [t, _, _, half] = METRICS[l.shape as usize];
    let h = half.min(18.0);
    match id {
        0 => marking(l.marking, l.shape, x, y),
        31 => triangle(x, y, [(-h + 3.6, t + 6.0), (-h + 5.0, t - 2.8), (-h + 10.5, t + 3.0)], 1.2).max(triangle(x, y, [(h - 10.5, t + 3.0), (h - 5.0, t - 2.8), (h - 3.6, t + 6.0)], 1.2)),
        41 => circle(x, y, -h + 3.5, t + 4.0, 3.4).max(circle(x, y, h - 3.5, t + 4.0, 3.4)),
        71 => {
            let t = t + 2.5;
            circle(x, y, 0.0, t - 1.0, 1.5).max(circle(x, y, -5.0, t - 0.6, 1.1)).max(circle(x, y, 5.0, t - 0.6, 1.1))
        }
        _ => -1e9,
    }
}

// ---- Noise ----

fn hash(x: i32, y: i32) -> f64 {
    let mut h = x.wrapping_mul(374761393).wrapping_add(y.wrapping_mul(668265263));
    h = (h ^ ((h as u32) >> 13) as i32).wrapping_mul(1274126177);
    ((h ^ ((h as u32) >> 16) as i32) as u32) as f64 / 4294967296.0
}

/// Value noise from 0 to 1, x wrapping round at wrap.
fn noise(x: f64, y: f64, wrap: i32) -> f64 {
    let (xf, yf) = (x.floor(), y.floor());
    let (fx, fy) = (x - xf, y - yf);
    let (u, v) = (fx * fx * (3.0 - 2.0 * fx), fy * fy * (3.0 - 2.0 * fy));
    let x0 = (xf as i64).rem_euclid(wrap as i64) as i32;
    let x1 = (x0 + 1) % wrap;
    let yi = yf as i32;
    let (a, b, c, d) = (hash(x0, yi), hash(x1, yi), hash(x0, yi + 1), hash(x1, yi + 1));
    a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

// ---- Drawing ----

fn rgb_of(n: u32) -> Rgb {
    let lin = |c: f64| if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) };
    [lin(((n >> 16) & 255) as f64 / 255.0), lin(((n >> 8) & 255) as f64 / 255.0), lin((n & 255) as f64 / 255.0)]
}

fn srgb(c: f64) -> u8 {
    let c = c.clamp(0.0, 1.0);
    let v = if c <= 0.0031308 { c * 12.92 } else { 1.055 * c.powf(1.0 / 2.4) - 0.055 };
    (v * 255.0).round() as u8
}

/// The parts as RGBA pixels, size a side, not premultiplied; the box's middle at unit (CX, fy), zoom pixels-per-unit over size/64. A tile (r, g, b, its radius a fraction of the box) is laid first, when given.
fn rasterize(l: &Look, size: usize, zoom: f64, fy: f64, tile: Option<(Rgb, f64)>, face: &Face, layers: u32) -> Vec<u8> {
    let k = size as f64 / 64.0 * zoom;
    let mut out = vec![0f32; size * size * 4];
    if let Some((c, frac)) = tile {
        let r = size as f64 * frac;
        let m = size as f64 / 2.0;
        for j in 0..size {
            for i in 0..size {
                let d = r - (i as f64 + 0.5 - m).hypot(j as f64 + 0.5 - m);
                let a = (d + 0.5).clamp(0.0, 1.0);
                if a > 0.0 {
                    let o = (j * size + i) * 4;
                    out[o] = c[0] as f32;
                    out[o + 1] = c[1] as f32;
                    out[o + 2] = c[2] as f32;
                    out[o + 3] = a as f32;
                }
            }
        }
    }
    let g = size + 2;
    let mut grid = vec![0f64; g * g];
    // Strands round the body: one about each pixel of its edge, as long as a unit and a half.
    let strands = ((2.0 * PI * 19.0 * k / 1.1).round() as i32).max(24);
    let fur = (1.15 * k).max(0.8);
    let ox = CX - 32.0 / zoom;
    let oy = fy - 32.0 / zoom;
    let light = {
        let v = [-0.42f64, -0.62, 0.66];
        let n = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
        [v[0] / n, v[1] / n, v[2] / n]
    };
    let half_z = light[2] + 1.0;
    let half_l = (light[0] * light[0] + light[1] * light[1] + half_z * half_z).sqrt();
    let body_parts = if layers & 1 != 0 { parts(l) } else { Vec::new() };
    for p in body_parts {
        for j in 0..g {
            for i in 0..g {
                let x = ox + (i as f64 - 0.5) / k;
                let y = oy + (j as f64 - 0.5) / k;
                grid[j * g + i] = sdf(p.id, l, x - CX, y - CY);
            }
        }
        let w = p.round;
        let height = |d: f64| {
            let t = (d / w).clamp(0.0, 1.0);
            w * (1.0 - (1.0 - t) * (1.0 - t)).sqrt()
        };
        for j in 0..size {
            for i in 0..size {
                let c = (j + 1) * g + (i + 1);
                let d = grid[c];
                let dpx = d * k;
                if dpx < -fur - 1.0 {
                    continue;
                }
                let x = ox + (i as f64 + 0.5) / k - CX;
                let y = oy + (j as f64 + 0.5) / k - CY;
                let mut n = 0.5;
                let cover;
                if p.fur > 0.0 {
                    let ang = y.atan2(x) / (2.0 * PI) + 0.5;
                    let u = ang * strands as f64;
                    n = noise(u, dpx.abs() / 2.6, strands) * 0.7 + noise(u * 2.1, dpx.abs() / 1.4 + 17.0, strands * 2) * 0.3;
                    // Inside, away from the edge, the nap lies every way: strands round the middle would meet in a star there.
                    let inner = smoothstep(3.0 * k, 7.0 * k, dpx);
                    if inner > 0.0 {
                        let iso = noise(x * k / 1.1 + 91.0, y * k / 1.1, 1 << 20) * 0.65 + noise(x * k / 0.6, y * k / 0.6 + 53.0, 1 << 20) * 0.35;
                        n += (iso - n) * inner;
                    }
                    cover = (dpx + 0.5 + fur * p.fur * (n - 0.42) * 1.5).clamp(0.0, 1.0);
                } else {
                    cover = (dpx + 0.5).clamp(0.0, 1.0);
                }
                if cover <= 0.0 {
                    continue;
                }
                // Its normal, from its height's slope, toward the eye.
                let hx = (height(grid[c + 1]) - height(grid[c - 1])) * (k / 2.0);
                let hy = (height(grid[c + g]) - height(grid[c - g])) * (k / 2.0);
                let (mut nx, mut ny, mut nz) = (-hx, -hy, 1.0);
                if d <= 0.5 / k {
                    // At and past the edge, facing out.
                    let m = hx.hypot(hy);
                    let m = if m > 0.0 { m } else { 1.0 };
                    nx = -hx / m;
                    ny = -hy / m;
                    nz = 0.15;
                }
                let nl = (nx * nx + ny * ny + nz * nz).sqrt();
                nx /= nl;
                ny /= nl;
                nz /= nl;
                let mut col = p.color;
                if let Some(dyed) = p.dyed {
                    let jitter = if p.fur > 0.0 { (n - 0.5) * 1.8 * (k * 0.6).max(1.0) } else { 0.0 };
                    let t = (dye(p.id, l, x, y) * k + jitter + 0.5).clamp(0.0, 1.0);
                    if t > 0.0 {
                        col = mix(col, dyed, t);
                    }
                }
                let ndl = nx * light[0] + ny * light[1] + nz * light[2];
                // Half-Lambert: cloth's light wraps round it, its shade never black.
                let mut li = 0.3 + 0.8 * (ndl * 0.5 + 0.5).powf(1.7);
                // Round as a whole: lighter toward the light, its foot in its own shade.
                li *= 1.0 + 0.26 * (-(x * 0.55 + y * 0.8) / 19.0).clamp(-1.0, 1.0);
                li *= 1.0 - 0.24 * smoothstep(0.0, 22.0, y);
                let (mut r, mut gg, mut bb) = (col[0] * li, col[1] * li, col[2] * li);
                // Darker, it's deeper in colour too: a shade isn't grey.
                let sat = (1.0 - li).max(0.0) * 0.35;
                let lu = 0.2126 * r + 0.7152 * gg + 0.0722 * bb;
                r += (r - lu) * sat;
                gg += (gg - lu) * sat;
                bb += (bb - lu) * sat;
                if p.fur > 0.0 {
                    // The nap: strands catch the light at its edge, a fine grain over it.
                    let rim = (1.0 - nz).powf(3.0) * 0.07 * n;
                    let grain = 1.0 + (n - 0.5) * (0.07 + 0.3 * (1.0 - nz));
                    let sheen = mix(col, [1.0; 3], 0.5);
                    r = r * grain + sheen[0] * rim;
                    gg = gg * grain + sheen[1] * rim;
                    bb = bb * grain + sheen[2] * rim;
                }
                if p.gloss > 0.0 {
                    // A highlight, where the light glances off it to the eye.
                    let nh = ((nx * light[0] + ny * light[1] + nz * half_z) / half_l).max(0.0);
                    let s = nh.powi(40) * p.gloss * 0.9 + nh.powi(6) * p.gloss * 0.12;
                    r += s;
                    gg += s;
                    bb += s;
                }
                // Over what's drawn already.
                let o = (j * size + i) * 4;
                let a = cover as f32;
                let ia = out[o + 3] * (1.0 - a);
                let na = a + ia;
                out[o] = (r as f32 * a + out[o] * ia) / na;
                out[o + 1] = (gg as f32 * a + out[o + 1] * ia) / na;
                out[o + 2] = (bb as f32 * a + out[o + 2] * ia) / na;
                out[o + 3] = na;
            }
        }
    }
    // The face, stitched on: its rest (layer 2) and its eyes (layer 4).
    let marks: Vec<_> = face::marks(face, l.shape).into_iter().filter(|m| layers & if m.eyes { 4 } else { 2 } != 0).collect();
    if !marks.is_empty() {
        for j in 0..size {
            for i in 0..size {
                let x = ox + (i as f64 + 0.5) / k - CX;
                let y = oy + (j as f64 + 0.5) / k - CY;
                let o = (j * size + i) * 4;
                for m in &marks {
                    let Some((c, a)) = m.at(x, y, k) else { continue };
                    let a = a as f32;
                    let ia = out[o + 3] * (1.0 - a);
                    let na = a + ia;
                    out[o] = (c[0] as f32 * a + out[o] * ia) / na;
                    out[o + 1] = (c[1] as f32 * a + out[o + 1] * ia) / na;
                    out[o + 2] = (c[2] as f32 * a + out[o + 2] * ia) / na;
                    out[o + 3] = na;
                }
            }
        }
    }
    let mut px = vec![0u8; size * size * 4];
    for i in 0..size * size {
        let a = out[i * 4 + 3];
        if a <= 0.002 {
            continue;
        }
        px[i * 4] = srgb(out[i * 4] as f64);
        px[i * 4 + 1] = srgb(out[i * 4 + 1] as f64);
        px[i * 4 + 2] = srgb(out[i * 4 + 2] as f64);
        px[i * 4 + 3] = (a * 255.0).round() as u8;
    }
    px
}

// ---- PNG ----

/// w×h RGBA pixels as a PNG.
fn png(rgba: &[u8], w: usize, h: usize) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut e = png::Encoder::new(&mut out, w as u32, h as u32);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.set_compression(png::Compression::Fast);
        e.set_filter(png::FilterType::Paeth);
        e.set_adaptive_filter(png::AdaptiveFilterType::Adaptive);
        let mut wr = e.write_header().expect("a header");
        wr.write_image_data(rgba).expect("the pixels");
    }
    out
}

// ---- The silhouette, as an SVG path ----

/// Its outline (body and what it wears) in the box, in rows: each run of a row inside it a rectangle, its ends where the edge crosses.
fn silhouette(l: &Look, face: &Face, zoom: f64, fy: f64, rows: usize) -> String {
    use std::fmt::Write;
    let ps = parts(l);
    let cut: Vec<_> = face::marks(face, l.shape).into_iter().filter(|m| m.ink).collect();
    let at = |bx: f64, by: f64| {
        let (x, y) = (CX + (bx - 32.0) / zoom - CX, fy + (by - 32.0) / zoom - CY);
        let d = ps.iter().map(|p| sdf(p.id, l, x, y)).fold(f64::NEG_INFINITY, f64::max);
        // Its eyes cut out of it.
        if d > 0.0 && cut.iter().any(|m| m.inside(x, y)) {
            -0.01
        } else {
            d
        }
    };
    let mut s = String::new();
    let step = 0.25;
    let h = 64.0 / rows as f64;
    for j in 0..rows {
        let y = (j as f64 + 0.5) * h;
        let mut x = 0.0;
        let mut prev = at(x, y);
        let mut start: Option<f64> = if prev > 0.0 { Some(0.0) } else { None };
        while x < 64.0 {
            let nx = x + step;
            let v = at(nx, y);
            if (prev > 0.0) != (v > 0.0) {
                let cross = x + step * prev / (prev - v);
                match start.take() {
                    None => start = Some(cross),
                    Some(a) => {
                        let _ = write!(s, "M{:.1} {:.1}H{:.1}V{:.1}H{:.1}Z", a, j as f64 * h, cross, (j + 1) as f64 * h, a);
                    }
                }
            }
            prev = v;
            x = nx;
        }
        if let Some(a) = start {
            let _ = write!(s, "M{:.1} {:.1}H64V{:.1}H{:.1}Z", a, j as f64 * h, (j + 1) as f64 * h, a);
        }
    }
    s
}

// ---- What the plugin calls ----

static mut OUT: Vec<u8> = Vec::new();

fn give(v: Vec<u8>) -> i32 {
    let n = v.len() as i32;
    unsafe {
        OUT = v;
    }
    n
}

/// Where the last result is: read its length's bytes from here.
#[no_mangle]
pub extern "C" fn out() -> u32 {
    unsafe { (*std::ptr::addr_of!(OUT)).as_ptr() as u32 }
}

/// A body's measure: 0 its top, 1 its eyes' line (y from its middle), 2 half its eyes' gap, 3 its half width.
#[no_mangle]
pub extern "C" fn metric(shape: u32, which: u32) -> f64 {
    METRICS[(shape as usize).min(12)][(which as usize).min(3)]
}

fn look(shape: u32, accessory: u32, marking: u32, base: u32, tone: u32, inner: u32, leaf: u32) -> Look {
    Look { shape: shape.min(12), accessory: accessory.min(8), marking: marking.min(6), base: rgb_of(base), tone: rgb_of(tone), inner: rgb_of(inner), leaf: rgb_of(leaf) }
}

fn face_of(l: &Look, face: u32, nose: u32, mood: u32, warm: u32) -> Face {
    // Eyes take the colour of what they're on: the body, or markings round them.
    let under = if l.marking == 1 || l.marking == 4 { l.tone } else { l.base };
    let light = 0.2126 * under[0] + 0.7152 * under[1] + 0.0722 * under[2] < 0.07;
    Face { face, nose, mood, light, warm: warm != 0 }
}

/// The character as a PNG of size pixels a side (at out()), its length returned. face, nose: the plugin's lists' indexes; mood: 1 worried, 2 asleep; warm: its colour wants a deeper beak. layers: 1 its body, 2 its face's rest, 4 its eyes. tile: 0xRRGGBB to lay it on a circle of that colour, or -1.
#[no_mangle]
pub extern "C" fn render(shape: u32, accessory: u32, marking: u32, base: u32, tone: u32, inner: u32, leaf: u32, face: u32, nose: u32, mood: u32, warm: u32, layers: u32, size: u32, zoom: f64, fy: f64, tile: i32) -> i32 {
    let l = look(shape, accessory, marking, base, tone, inner, leaf);
    let f = face_of(&l, face, nose, mood, warm);
    let size = (size as usize).clamp(8, 1024);
    let t = if tile >= 0 { Some((rgb_of(tile as u32), 0.5)) } else { None };
    let px = rasterize(&l, size, zoom, fy, t, &f, layers);
    give(png(&px, size, size))
}

/// The character's silhouette, its eyes cut out, as an SVG path's d (at out()), its length returned.
#[no_mangle]
pub extern "C" fn outline(shape: u32, accessory: u32, face: u32, zoom: f64, fy: f64, rows: u32) -> i32 {
    let l = look(shape, accessory, 0, 0, 0, 0, 0);
    let f = Face { face, nose: 0, mood: 0, light: false, warm: false };
    give(silhouette(&l, &f, zoom, fy, (rows as usize).clamp(16, 256)).into_bytes())
}
