// The worker writes one SVG, then reads the returned PNG before its next call.
use resvg::{tiny_skia, usvg};
use std::cell::RefCell;
const LIMIT: usize = 65536;
thread_local! {
    static INPUT: RefCell<[u8; LIMIT]> = const { RefCell::new([0; LIMIT]) };
    static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[no_mangle]
pub extern "C" fn input() -> *mut u8 {
    INPUT.with(|v| v.borrow_mut().as_mut_ptr())
}
#[no_mangle]
pub extern "C" fn output() -> *const u8 {
    OUTPUT.with(|v| v.borrow().as_ptr())
}
#[no_mangle]
pub extern "C" fn render(len: usize, size: usize) -> usize {
    if len > LIMIT || !(64..=384).contains(&size) {
        return 0;
    }
    INPUT.with(|src| {
        OUTPUT.with(|dest| {
            let mut png = dest.borrow_mut();
            png.clear();
            if draw(&src.borrow()[..len], size, &mut png).is_some() {
                png.len()
            } else {
                0
            }
        })
    })
}

/// The whole character as one picture, for where only a picture goes (an
/// Ember post's avatar): its layers, each an SVG of the same 310 frame,
/// separated by a zero byte; the first, its body, shaded as `render` shades
/// it, the rest (face, outfit) drawn over it as they are.
#[no_mangle]
pub extern "C" fn compose(len: usize, size: usize) -> usize {
    if len > LIMIT || !(64..=384).contains(&size) {
        return 0;
    }
    INPUT.with(|src| {
        OUTPUT.with(|dest| {
            let mut png = dest.borrow_mut();
            png.clear();
            if layered(&src.borrow()[..len], size, &mut png).is_some() {
                png.len()
            } else {
                0
            }
        })
    })
}

fn tree(svg: &[u8]) -> Option<usvg::Tree> {
    usvg::Tree::from_str(std::str::from_utf8(svg).ok()?, &usvg::Options::default()).ok()
}

#[derive(Clone, Copy)]
enum Finish {
    Plush,
    Matte,
    Glossy,
    Jelly,
    Knit,
    Felt,
    Metallic,
    Translucent,
}

// Only the root of a material SVG has a finish. Keep face and eye
// overlays untouched, including when composing a small thread portrait.
fn finish(svg: &[u8]) -> Option<Finish> {
    let root = std::str::from_utf8(svg.split(|&x| x == b'>').next()?).ok()?;
    match root.split_once("data-finish=\"")?.1.split('"').next()? {
        "Knit" => Some(Finish::Knit),
        "Felt" => Some(Finish::Felt),
        "Metallic" => Some(Finish::Metallic),
        "Translucent" => Some(Finish::Translucent),
        "Matte" => Some(Finish::Matte),
        "Jelly" => Some(Finish::Jelly),
        "Glossy" => Some(Finish::Glossy),
        "Plush" => Some(Finish::Plush),
        _ => None,
    }
}

fn shaded(
    tree: &usvg::Tree,
    at: tiny_skia::Transform,
    n: usize,
    f: Finish,
) -> Option<tiny_skia::Pixmap> {
    let mut pix = tiny_skia::Pixmap::new(n as u32, n as u32)?;
    resvg::render(tree, at, &mut pix.as_mut());
    shade(pix.data_mut(), n, f);
    // shade leaves straight alpha. Restore premultiplication before compositing.
    for p in pix.data_mut().chunks_exact_mut(4) {
        let a = p[3] as u32;
        for c in &mut p[..3] {
            *c = (*c as u32 * a / 255) as u8;
        }
    }
    Some(pix)
}
fn layered(input: &[u8], n: usize, png: &mut Vec<u8>) -> Option<()> {
    let mut layers = input.split(|&b| b == 0).filter(|l| !l.is_empty());
    let first = layers.next()?;
    let body = tree(first)?;
    let scale = n as f32 / 310.;
    let at = tiny_skia::Transform::from_scale(scale, scale);
    let mut pix = shaded(&body, at, n, finish(first).unwrap_or(Finish::Plush))?;
    for layer in layers {
        let svg = tree(layer)?;
        if let Some(f) = finish(layer) {
            let cloth = shaded(&svg, at, n, f)?;
            let mut paint = tiny_skia::PixmapPaint::default();
            if std::str::from_utf8(layer).ok()?.contains("data-behind=") {
                paint.blend_mode = tiny_skia::BlendMode::DestinationOver;
            }
            pix.draw_pixmap(
                0,
                0,
                cloth.as_ref(),
                &paint,
                tiny_skia::Transform::identity(),
                None,
            );
        } else {
            resvg::render(&svg, at, &mut pix.as_mut());
        }
    }
    let mut data = pix.take();
    for p in data.chunks_exact_mut(4) {
        let a = p[3] as u32;
        if a > 0 {
            for c in &mut p[..3] {
                *c = (*c as u32 * 255 / a).min(255) as u8;
            }
        }
    }
    let mut encoder = png::Encoder::new(png, n as u32, n as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_compression(png::Compression::Fast);
    encoder.write_header().ok()?.write_image_data(&data).ok()?;
    Some(())
}

fn draw(svg: &[u8], n: usize, png: &mut Vec<u8>) -> Option<()> {
    let tree =
        usvg::Tree::from_str(std::str::from_utf8(svg).ok()?, &usvg::Options::default()).ok()?;
    let mut pix = tiny_skia::Pixmap::new(n as u32, n as u32)?;
    let scale = n as f32 / 310.;
    resvg::render(
        &tree,
        tiny_skia::Transform::from_scale(scale, scale),
        &mut pix.as_mut(),
    );
    let mut data = pix.take();
    shade(&mut data, n, finish(svg).unwrap_or(Finish::Plush));
    let mut encoder = png::Encoder::new(png, n as u32, n as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_compression(png::Compression::Fast);
    encoder.write_header().ok()?.write_image_data(&data).ok()?;
    Some(())
}

// Estimate depth from the silhouette. Two distance passes and a summed area
// table give a smooth lighting normal at every pixel in linear time.
fn shade(data: &mut [u8], n: usize, finish: Finish) {
    let mut depth: Vec<f32> = data
        .chunks_exact(4)
        .map(|p| if p[3] > 120 { n as f32 } else { 0. })
        .collect();
    let len = n * n;
    for reverse in [false, true] {
        for i in n + 1..len - n - 1 {
            let (k, side, above) = if reverse {
                (len - 1 - i, len - i, len - 1 - i + n)
            } else {
                (i, i - 1, i - n)
            };
            if depth[k] > 0. {
                depth[k] = depth[k]
                    .min(1. + depth[side].min(depth[above]))
                    .min(std::f32::consts::SQRT_2 + depth[above - 1].min(depth[above + 1]));
            }
        }
    }
    let pitch = n + 1;
    let mut sums = vec![0.; pitch * pitch];
    for y in 0..n {
        let mut row = 0.;
        for x in 0..n {
            row += depth[y * n + x];
            sums[(y + 1) * pitch + x + 1] = sums[y * pitch + x + 1] + row;
        }
    }
    let r = (n as f32 * 0.034).round() as usize;
    let avg = |x: usize, y: usize| {
        let (a, b) = (x.saturating_sub(r), (x + r).min(n));
        let (u, v) = (y.saturating_sub(r) * pitch, (y + r).min(n) * pitch);
        (sums[v + b] - sums[v + a] - sums[u + b] + sums[u + a]) / (4 * r * r) as f32
    };
    let mut seed = 4171u32;
    let mut rand = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        seed as f32 / 4294967296.
    };
    let unit = 310. / (112. * n as f32);
    for (k, pixel) in data.chunks_exact_mut(4).enumerate() {
        let alpha = pixel[3] as f32;
        if alpha == 0. {
            continue;
        }
        let (x, y) = (k % n, k / n);
        let nx = (avg(x + 2, y) - avg(x.saturating_sub(2), y)) * 0.25;
        let ny = (avg(x, y + 2) - avg(x, y.saturating_sub(2))) * 0.25;
        let edge = (-8. * depth[k] * unit).exp();
        let facing =
            ((0.5 * n as f32 - x as f32) * 0.45 + (0.5 * n as f32 - y as f32) * 0.86) * unit;
        let light =
            0.034 + 0.244 * facing + (nx * 0.52 + ny * 0.82) * (0.105 + 0.095 * edge) - 0.17 * edge;
        let fleck = (rand() + rand() + rand() - 1.5) * 17.;
        // Pattern coordinates belong to the cloth. No clock or frame-dependent
        // noise, even on animated cuffs and wings.
        let (light, fleck) = match finish {
            Finish::Matte => (light * 0.35, fleck * 0.18),
            Finish::Glossy | Finish::Jelly => {
                let sheen = (1. - 3.2 * ((nx - 0.44).powi(2) + (ny - 0.76).powi(2)))
                    .max(0.)
                    .powi(3);
                let rim = if matches!(finish, Finish::Jelly) {
                    pixel[3] = (alpha * (0.8 + 0.2 * edge)) as u8;
                    edge * 0.42
                } else {
                    0.
                };
                (light + sheen * 0.58 + rim, fleck * 0.09)
            }
            Finish::Plush => (light, fleck),
            Finish::Felt => (light * 0.64, fleck * 0.46),
            Finish::Knit => {
                let u = x as f32 * 310. / n as f32;
                let v = y as f32 * 310. / n as f32;
                let rib = (u % 6. - 3.).abs();
                let stitch = (v + rib * 0.84) % 5.;
                (
                    light
                        + if rib > 2.3 || stitch < 1. {
                            -0.115
                        } else if stitch < 2. {
                            0.08
                        } else {
                            0.
                        },
                    fleck * 0.8,
                )
            }
            Finish::Metallic => {
                let reflection = (1. - (ny + 0.27 * nx - 0.23).abs() * 5.).max(0.);
                (light * 1.35 + reflection * 0.51 - edge * 0.2, fleck * 0.15)
            }
            Finish::Translucent => {
                pixel[3] = (alpha * (0.62 + 0.38 * edge)) as u8;
                (light * 0.64 + edge * 0.46 + 0.07, fleck * 0.15)
            }
        };
        for (c, q) in pixel.iter_mut().zip([0.77, 0.96, 0.61]) {
            // tiny-skia is premultiplied, PNG is straight alpha.
            let v = *c as f32 * 255. / alpha;
            *c = (v * (1. + light.min(0.) * q) + (255. - v) * light.max(0.) * 0.79 + fleck) as u8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn worker_contract() {
        let svg=br#"<svg xmlns="http://www.w3.org/2000/svg" width="310" height="310"><circle cx="155" cy="155" r="90" fill="red"/></svg>"#;
        INPUT.with(|v| v.borrow_mut()[..svg.len()].copy_from_slice(svg));
        assert_eq!(render(LIMIT + 1, 128), 0);
        assert_eq!(render(svg.len(), 385), 0);
        assert_eq!(render(2, 128), 0);
        assert!(render(svg.len(), 128) > 0);
        OUTPUT.with(|v| {
            let png = v.borrow();
            let mut reader = png::Decoder::new(&png[..]).read_info().unwrap();
            let mut bytes = vec![0; reader.output_buffer_size()];
            reader.next_frame(&mut bytes).unwrap();
            assert_eq!(bytes[3], 0);
            assert_eq!(bytes[(64 * 128 + 64) * 4 + 3], 255);
        });
    }

    #[test]
    fn compose_draws_layers_over_the_shaded_body() {
        let body = br#"<svg xmlns="http://www.w3.org/2000/svg" width="310" height="310"><circle cx="155" cy="155" r="90" fill="red"/></svg>"#;
        let eye = br#"<svg xmlns="http://www.w3.org/2000/svg" width="310" height="310"><rect x="145" y="145" width="20" height="20" fill="blue"/></svg>"#;
        let input = [&body[..], &[0], &eye[..]].concat();
        INPUT.with(|v| v.borrow_mut()[..input.len()].copy_from_slice(&input));
        assert_eq!(compose(input.len(), 63), 0);
        assert!(compose(input.len(), 128) > 0);
        OUTPUT.with(|v| {
            let png = v.borrow();
            let mut reader = png::Decoder::new(&png[..]).read_info().unwrap();
            let mut bytes = vec![0; reader.output_buffer_size()];
            reader.next_frame(&mut bytes).unwrap();
            let px = |x: usize, y: usize| &bytes[(y * 128 + x) * 4..(y * 128 + x) * 4 + 4];
            assert_eq!(px(0, 0)[3], 0);
            // The eye, drawn as it is, over the body.
            assert_eq!(px(64, 64), &[0, 0, 255, 255]);
            // The body, shaded: red, never the eye's blue.
            let b = px(64, 40);
            assert!(b[0] > b[2] && b[3] == 255);
        });
    }
}
