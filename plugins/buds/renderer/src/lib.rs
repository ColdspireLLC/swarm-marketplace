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
    shade(&mut data, n);
    let mut encoder = png::Encoder::new(png, n as u32, n as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_compression(png::Compression::Fast);
    encoder.write_header().ok()?.write_image_data(&data).ok()?;
    Some(())
}

// Estimate depth from the silhouette. Two distance passes and a summed area
// table give a smooth lighting normal at every pixel in linear time.
fn shade(data: &mut [u8], n: usize) {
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
}
