//! bot-avatars' surface painter for what the bots wear (mesh.ts'
//! paintLayers and its materials), in Rust: a hat's dozens of strips, each
//! its outline and a gradient of the light along it, worked out and filled
//! here in one call where QuickJS took milliseconds over them. Kept to the
//! original's arithmetic, in f64 in its order, and its colours as the
//! canvas has them (rounded to bytes, then as f32s).

/// A material: a normal (view space) to a colour, as mesh.ts' are.
enum Material {
    Felt { l: [f64; 3], base: [f64; 3], k: f64 },
    Velvet { l: [f64; 3], base: [f64; 3], sheen: [f64; 3] },
    Paper { l: [f64; 3], h: [f64; 3], base: [f64; 3] },
    Plastic { l: [f64; 3], h: [f64; 3], base: [f64; 3], gloss: f64 },
    Satin { l: [f64; 3], h: [f64; 3], base: [f64; 3], deep: [f64; 3], sheen: [f64; 3] },
    Metal { l: [f64; 3], h: [f64; 3], tint: [f64; 3], dark: [f64; 3], glint: [f64; 3] },
    Pearl { l: [f64; 3], h: [f64; 3] },
    Gem { l: [f64; 3], h: [f64; 3], deep: [f64; 3], clear: [f64; 3] },
}

const WHITE: [f64; 3] = [255.0, 255.0, 255.0];

fn clamp01(x: f64) -> f64 {
    if x < 0.0 {
        0.0
    } else if x > 1.0 {
        1.0
    } else {
        x
    }
}
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn mix(a: [f64; 3], b: [f64; 3], t: f64) -> [f64; 3] {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}
fn scale(a: [f64; 3], k: f64) -> [f64; 3] {
    [a[0] * k, a[1] * k, a[2] * k]
}

impl Material {
    /// From its kind and numbers, as mesh.ts tags each (its `mat`).
    fn of(kind: u32, p: &[f64]) -> Option<Material> {
        let v = |i: usize| [p[i], p[i + 1], p[i + 2]];
        Some(match kind {
            1 if p.len() >= 7 => Material::Felt { l: v(0), base: v(3), k: p[6] },
            2 if p.len() >= 6 => Material::Velvet { l: v(0), base: v(3), sheen: mix(v(3), WHITE, 0.3) },
            3 if p.len() >= 9 => Material::Paper { l: v(0), h: v(3), base: v(6) },
            4 if p.len() >= 10 => Material::Plastic { l: v(0), h: v(3), base: v(6), gloss: p[9] },
            5 if p.len() >= 9 => Material::Satin { l: v(0), h: v(3), base: v(6), deep: scale(v(6), 0.42), sheen: mix(v(6), WHITE, 0.55) },
            6 if p.len() >= 15 => Material::Metal { l: v(0), h: v(3), tint: v(6), dark: v(9), glint: v(12) },
            7 if p.len() >= 6 => Material::Pearl { l: v(0), h: v(3) },
            8 if p.len() >= 9 => Material::Gem { l: v(0), h: v(3), deep: scale(v(6), 0.22), clear: mix(v(6), WHITE, 0.3) },
            _ => return None,
        })
    }

    fn shade(&self, n: [f64; 3]) -> [f64; 3] {
        match *self {
            Material::Felt { l, base, k } => {
                let nl = dot(n, l);
                let dif = clamp01((nl + 0.4) / 1.4).powf(1.35);
                let graze = (1.0 - clamp01(n[2])).powf(2.0);
                let lit = (0.22 + 0.95 * dif + 0.22 * graze * clamp01(nl + 0.6)) * k;
                let floor = 26.0 * dif * k;
                [base[0] * lit + floor, base[1] * lit + floor, base[2] * lit + floor * 1.05]
            }
            Material::Velvet { l, base, sheen } => {
                let nl = dot(n, l);
                let dif = clamp01((nl + 0.3) / 1.3);
                let graze = (1.0 - clamp01(n[2])).powf(1.6);
                mix(scale(base, 0.2 + 0.7 * dif), sheen, 0.6 * graze * (0.4 + 0.6 * dif))
            }
            Material::Paper { l, h, base } => {
                let dif = clamp01((dot(n, l) + 0.2) / 1.2);
                let spec = clamp01(dot(n, h)).powf(22.0) * 0.3;
                mix(scale(base, 0.36 + 0.7 * dif), WHITE, spec)
            }
            Material::Plastic { l, h, base, gloss } => {
                let dif = clamp01((dot(n, l) + 0.25) / 1.25);
                let nh = clamp01(dot(n, h));
                let spec = (nh.powf(16.0) * 0.2 + nh.powf(80.0) * 0.6) * gloss;
                let rim = (1.0 - clamp01(n[2])).powf(3.0) * 0.14 * gloss;
                mix(scale(base, 0.28 + 0.78 * dif), WHITE, clamp01(spec + rim))
            }
            Material::Satin { l, h, base, deep, sheen } => {
                let dif = clamp01((dot(n, l) + 0.35) / 1.35);
                let nh = clamp01(dot(n, h));
                let s = nh.powf(6.0) * 0.5 + nh.powf(40.0) * 0.35;
                mix(mix(deep, base, dif), sheen, clamp01(s))
            }
            Material::Metal { l, h, tint, dark, glint } => {
                let rz = 2.0 * n[2] * n[2] - 1.0;
                let ry = 2.0 * n[2] * n[1];
                let up = -ry;
                let sky = clamp01(0.45 + up * 0.85 + rz * 0.1);
                let horizon = (-((up + 0.12) / 0.16).powf(2.0)).exp() * 0.55;
                let nl = clamp01(dot(n, l));
                let c = mix(dark, tint, clamp01(0.1 + sky * 0.72 + nl * 0.3));
                let spec = clamp01(dot(n, h)).powf(70.0) + horizon * 0.4;
                mix(c, glint, clamp01(spec))
            }
            Material::Pearl { l, h } => {
                let dif = clamp01((dot(n, l) + 0.4) / 1.4);
                let base = mix([238.0, 228.0, 228.0], [212.0, 222.0, 242.0], 1.0 - clamp01(n[2]));
                mix(scale(base, 0.62 + 0.42 * dif), WHITE, clamp01(dot(n, h)).powf(40.0) * 0.8)
            }
            Material::Gem { l, h, deep, clear } => {
                let c = mix(deep, clear, clamp01(clamp01(n[2]) * 0.75 + dot(n, l) * 0.4));
                mix(c, WHITE, clamp01(dot(n, h)).powf(24.0) * 0.95)
            }
        }
    }
}

/// A material, and whether it's lit from either side: a normal facing away
/// turned to face the viewer first (a crown's flat points).
struct Shader {
    mat: Material,
    both: bool,
}

impl Shader {
    fn shade(&self, n: [f64; 3]) -> [f64; 3] {
        self.mat.shade(if self.both && n[2] < 0.0 { [-n[0], -n[1], -n[2]] } else { n })
    }
}

/// A mesh as a frame sees it (mesh.ts' Proj).
struct Part {
    nu: usize,
    nv: usize,
    closed: bool,
    x: Vec<f64>,
    y: Vec<f64>,
    n: Option<Vec<f64>>,
    f: Vec<f64>,
    cd: Vec<f64>,
}

struct Layer {
    mat: Shader,
    cull: bool,
    flat: bool,
    bias: f64,
    /// Which cells it keeps by depth: 0 all, 1 those d ≥ 0, -1 those d < 0.
    keep: i32,
    parts: Vec<Part>,
}

/// A strip to fill: its depth, layer, part, row, columns and cells.
struct Piece {
    d: f64,
    l: usize,
    p: usize,
    j: usize,
    cols: Vec<usize>,
    cells: Vec<usize>,
}

/// One strip's fill: its outline (x, y pairs, a closed polygon) and its
/// colour, or its gradient's line and stops (offset, r, g, b of 0–1).
pub struct Strip {
    pub outline: Vec<(f32, f32)>,
    pub line: Option<[f32; 4]>,
    pub stops: Vec<(f32, [f32; 4])>,
}

/// The layers from their numbers (see canvas.ts' paintLayers), or None
/// where they aren't whole.
fn read(f: &[f64]) -> Option<(f64, Vec<Layer>)> {
    let mut i = 0;
    let mut next = |n: usize| -> Option<&[f64]> {
        let s = f.get(i..i + n)?;
        i += n;
        Some(s)
    };
    let h = next(2)?;
    let (px, nl) = (h[0], h[1] as usize);
    let mut layers = Vec::with_capacity(nl);
    for _ in 0..nl {
        let h = next(2)?;
        let (kind, np) = (h[0] as u32, h[1] as usize);
        let mat = Shader { mat: Material::of(kind % 100, next(np)?)?, both: kind >= 100 };
        let h = next(5)?;
        let (cull, flat, bias, keep, nparts) = (h[0] != 0.0, h[1] != 0.0, h[2], h[3] as i32, h[4] as usize);
        let mut parts = Vec::with_capacity(nparts);
        for _ in 0..nparts {
            let h = next(4)?;
            let (nu, nv, closed, has_n) = (h[0] as usize, h[1] as usize, h[2] != 0.0, h[3] != 0.0);
            let (nn, nc) = ((nu + 1) * (nv + 1), nu * nv);
            let x = next(nn)?.to_vec();
            let y = next(nn)?.to_vec();
            let n = if has_n { Some(next(nn * 3)?.to_vec()) } else { None };
            let fv = next(nc * 3)?.to_vec();
            let cd = next(nc)?.to_vec();
            parts.push(Part { nu, nv, closed, x, y, n, f: fv, cd });
        }
        layers.push(Layer { mat, cull, flat, bias, keep, parts });
    }
    Some((px, layers))
}

fn norm(v: [f64; 3]) -> [f64; 3] {
    let l = v[0].hypot(v[1]).hypot(v[2]);
    let l = if l != 0.0 && !l.is_nan() { l } else { 1.0 };
    [v[0] / l, v[1] / l, v[2] / l]
}

/// Is the run of column midpoints s..=e one way along its chord.
fn monotone(mx: &[f64], my: &[f64], s: usize, e: usize) -> bool {
    let (ax, ay) = (mx[e] - mx[s], my[e] - my[s]);
    let mut prev = f64::NEG_INFINITY;
    for k in s..=e {
        let t = (mx[k] - mx[s]) * ax + (my[k] - my[s]) * ay;
        if t < prev - 1e-9 {
            return false;
        }
        prev = t;
    }
    true
}

/// A colour as the canvas has it from css(): each channel rounded to a byte, of 1.
fn canvas_colour(c: [f64; 3]) -> [f32; 4] {
    let b = |v: f64| (if v < 0.0 { 0.0 } else if v > 255.0 { 255.0 } else { (v + 0.5).floor() }) / 255.0;
    [b(c[0]) as f32, b(c[1]) as f32, b(c[2]) as f32, 1.0]
}

/// mesh.ts' paintLayers, worked out: the strips to fill, back to front,
/// and the corners painted (for an outline), from the layers' numbers.
pub fn paint_layers(f: &[f64]) -> Option<(Vec<Strip>, Vec<f64>)> {
    let (px, layers) = read(f)?;
    let mut pieces: Vec<Piece> = Vec::new();
    let mut corners: Vec<f64> = Vec::new();
    for (li, l) in layers.iter().enumerate() {
        for (pi, pt) in l.parts.iter().enumerate() {
            let (nu, nv, w) = (pt.nu, pt.nv, pt.nu + 1);
            let (f, cd, x, y) = (&pt.f, &pt.cd, &pt.x, &pt.y);
            let vis = |c: usize| (!l.cull || f[c * 3 + 2] > -0.04) && (l.keep == 0 || (l.keep > 0) == (cd[c] >= 0.0));
            for j in 0..nv {
                if l.flat {
                    for i in 0..nu {
                        let c = j * nu + i;
                        if !vis(c) {
                            continue;
                        }
                        pieces.push(Piece { d: cd[c] + l.bias, l: li, p: pi, j, cols: vec![i, i + 1], cells: vec![c] });
                        corners.extend_from_slice(&[x[j * w + i], y[j * w + i], x[(j + 1) * w + i + 1], y[(j + 1) * w + i + 1]]);
                    }
                    continue;
                }
                // The row's visible runs, joined across the seam of a closed grid.
                let mut runs: Vec<Vec<usize>> = Vec::new();
                let mut open = false;
                for i in 0..nu {
                    if vis(j * nu + i) {
                        if !open {
                            runs.push(Vec::new());
                            open = true;
                        }
                        runs.last_mut().unwrap().push(i);
                    } else {
                        open = false;
                    }
                }
                if pt.closed && runs.len() > 1 && runs[0][0] == 0 && *runs.last().unwrap().last().unwrap() == nu - 1 {
                    let mut last = runs.pop().unwrap();
                    last.extend_from_slice(&runs[0]);
                    runs[0] = last;
                }
                for run in &runs {
                    let mut cols = run.clone();
                    cols.push(run[run.len() - 1] + 1);
                    let (mut mx, mut my) = (Vec::with_capacity(cols.len()), Vec::with_capacity(cols.len()));
                    for k in 0..cols.len() {
                        let t = j * w + cols[k];
                        let b = t + w;
                        mx.push((x[t] + x[b]) / 2.0);
                        my.push((y[t] + y[b]) / 2.0);
                        if k == 0 || k == cols.len() - 1 {
                            corners.extend_from_slice(&[x[t], y[t], x[b], y[b]]);
                        } else if j == 0 {
                            corners.extend_from_slice(&[x[t], y[t]]);
                        } else if j == nv - 1 {
                            corners.extend_from_slice(&[x[b], y[b]]);
                        }
                    }
                    // Split where the row turns back on itself on screen.
                    let mut s = 0;
                    while s < cols.len() - 1 {
                        let mut e = s + 1;
                        while e + 1 < cols.len() && monotone(&mx, &my, s, e + 1) {
                            e += 1;
                        }
                        let mut dd = 0.0;
                        for k in s..e {
                            dd += cd[j * nu + run[k]];
                        }
                        pieces.push(Piece { d: dd / (e - s) as f64 + l.bias, l: li, p: pi, j, cols: cols[s..=e].to_vec(), cells: run[s..e].to_vec() });
                        s = e;
                    }
                }
            }
        }
    }
    // Back to front, as a stable sort by depth.
    pieces.sort_by(|a, b| {
        let d = a.d - b.d;
        if d < 0.0 {
            std::cmp::Ordering::Less
        } else if d > 0.0 {
            std::cmp::Ordering::Greater
        } else {
            std::cmp::Ordering::Equal
        }
    });
    let grow = 0.5 / px;
    let mut strips = Vec::with_capacity(pieces.len());
    for pc in &pieces {
        let (l, pt) = (&layers[pc.l], &layers[pc.l].parts[pc.p]);
        let (x, y, n, f, w) = (&pt.x, &pt.y, &pt.n, &pt.f, pt.nu + 1);
        let (j, cols, cells) = (pc.j, &pc.cols, &pc.cells);
        let nc = cols.len();
        let (t0, tn) = (j * w + cols[0], j * w + cols[nc - 1]);
        let ax = (x[tn] + x[tn + w]) / 2.0 - (x[t0] + x[t0 + w]) / 2.0;
        let ay = (y[tn] + y[tn + w]) / 2.0 - (y[t0] + y[t0 + w]) / 2.0;
        let al = ax.hypot(ay);
        let (ux, uy) = if al > 1e-9 { (ax / al, ay / al) } else { (0.0, 0.0) };
        let (mut top, mut bottom) = (Vec::with_capacity(nc), Vec::with_capacity(nc));
        for k in 0..nc {
            let t = j * w + cols[k];
            let b = t + w;
            let (mut dx, mut dy) = (x[t] - x[b], y[t] - y[b]);
            let dl = dx.hypot(dy);
            if dl > 1e-9 {
                dx /= dl;
                dy /= dl;
            } else {
                dx = 0.0;
                dy = 0.0;
            }
            let e = if k == 0 { -grow } else if k == nc - 1 { grow } else { 0.0 };
            top.push(((x[t] + dx * grow + ux * e) as f32, (y[t] + dy * grow + uy * e) as f32));
            bottom.push(((x[b] - dx * grow + ux * e) as f32, (y[b] - dy * grow + uy * e) as f32));
        }
        let colour = |k: usize| -> [f64; 3] {
            if let (Some(n), false) = (n, l.flat) {
                let t = (j * w + cols[k]) * 3;
                let b = t + w * 3;
                return l.mat.shade(norm([n[t] + n[b], n[t + 1] + n[b + 1], n[t + 2] + n[b + 2]]));
            }
            let c0 = cells[(k as i64 - 1).clamp(0, cells.len() as i64 - 1) as usize] * 3;
            let c1 = cells[k.min(cells.len() - 1)] * 3;
            l.mat.shade(if l.flat { [f[c1], f[c1 + 1], f[c1 + 2]] } else { norm([f[c0] + f[c1], f[c0 + 1] + f[c1 + 1], f[c0 + 2] + f[c1 + 2]]) })
        };
        let mut outline = top;
        outline.extend(bottom.into_iter().rev());
        if l.flat || al < 1e-6 {
            strips.push(Strip { outline, line: None, stops: vec![(0.0, canvas_colour(colour(0)))] });
            continue;
        }
        let (m0x, m0y) = ((x[t0] + x[t0 + w]) / 2.0, (y[t0] + y[t0 + w]) / 2.0);
        let line = [m0x as f32, m0y as f32, ((x[tn] + x[tn + w]) / 2.0) as f32, ((y[tn] + y[tn + w]) / 2.0) as f32];
        let mut stops = Vec::new();
        let mut last: Option<[f64; 3]> = None;
        for k in 0..nc {
            let c = colour(k);
            if let Some(lc) = last {
                if k < nc - 1 && (c[0] - lc[0]).abs() + (c[1] - lc[1]).abs() + (c[2] - lc[2]).abs() < 5.0 {
                    continue;
                }
            }
            let t = j * w + cols[k];
            let off = (((x[t] + x[t + w]) / 2.0 - m0x) * ax + ((y[t] + y[t + w]) / 2.0 - m0y) * ay) / (al * al);
            stops.push(((if off < 0.0 { 0.0 } else if off > 1.0 { 1.0 } else { off }) as f32, canvas_colour(c)));
            last = Some(c);
        }
        strips.push(Strip { outline, line: Some(line), stops });
    }
    Some((strips, corners))
}
