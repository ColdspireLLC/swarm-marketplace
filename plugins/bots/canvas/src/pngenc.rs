//! A picture's PNG, made on the module's threads: unpremultiplied, each
//! row Paeth-filtered, and deflated as fdeflate deflates it (one block, a
//! fixed code tuned for filtered rows, runs of zeros as matches a byte
//! back), by bands of rows each into a bit stream of its own, joined
//! after. Its tables are fdeflate's (MIT or Apache-2.0, fdeflate 0.3.7).

use crate::par;

const LENGTHS: [u8; 286] = [
    2, 3, 4, 5, 5, 6, 6, 7, 7, 7, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 10, 10, 10, 10, 10, 10, 10,
    10, 10, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 11, 11, 11, 11, 11, 11, 11,
    11, 11, 11, 10, 11, 10, 10, 10, 10, 10, 10, 10, 10, 10, 9, 9, 9, 9, 9, 8, 9, 8, 8, 8, 8, 8, 7,
    7, 7, 6, 6, 6, 5, 4, 3, 12, 12, 12, 9, 9, 11, 10, 11, 11, 10, 11, 11, 11, 11, 11, 11, 12, 11,
    12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 9,
];
const LENGTH_TO_SYMBOL: [u16; 256] = [
    257, 258, 259, 260, 261, 262, 263, 264, 265, 265, 266, 266, 267, 267, 268, 268, 269, 269, 269,
    269, 270, 270, 270, 270, 271, 271, 271, 271, 272, 272, 272, 272, 273, 273, 273, 273, 273, 273,
    273, 273, 274, 274, 274, 274, 274, 274, 274, 274, 275, 275, 275, 275, 275, 275, 275, 275, 276,
    276, 276, 276, 276, 276, 276, 276, 277, 277, 277, 277, 277, 277, 277, 277, 277, 277, 277, 277,
    277, 277, 277, 277, 278, 278, 278, 278, 278, 278, 278, 278, 278, 278, 278, 278, 278, 278, 278,
    278, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 279, 280, 280,
    280, 280, 280, 280, 280, 280, 280, 280, 280, 280, 280, 280, 280, 280, 281, 281, 281, 281, 281,
    281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281, 281,
    281, 281, 281, 281, 281, 281, 281, 281, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282,
    282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282, 282,
    282, 282, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283,
    283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 283, 284, 284, 284, 284,
    284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284, 284,
    284, 284, 284, 284, 284, 284, 284, 284, 285,
];
const LENGTH_TO_LEN_EXTRA: [u8; 256] = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2,
    3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
    4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
    5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
    5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
    5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
    5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 0,
];
/// The stream's start: zlib's two bytes, then the block's header, which
/// gives the code above (53 bytes and 5 bits).
const HEADER: [u8; 54] = [
    120, 1, 237, 192, 3, 160, 36, 89, 150, 198, 241, 255, 119, 238, 141, 200, 204, 167, 114, 75, 99, 174, 109, 219, 182, 109, 219, 182, 109, 219, 182, 109, 105, 140, 158, 150, 74, 175, 158, 50, 51, 34, 238, 249, 118, 183, 106, 122, 166, 135, 59, 107, 213, 15,
];

const fn codes() -> [u16; 286] {
    let mut codes = [0u16; 286];
    let mut code = 0u32;
    let mut len = 1;
    while len <= 16 {
        let mut i = 0;
        while i < 286 {
            if LENGTHS[i] == len {
                codes[i] = (code as u16).reverse_bits() >> (16 - len);
                code += 1;
            }
            i += 1;
        }
        code <<= 1;
        len += 1;
    }
    codes
}
const CODES: [u16; 286] = codes();

/// Bits, least significant first, into whole 64-bit words, and those left.
struct Bits {
    words: Vec<u64>,
    buffer: u64,
    n: u32,
}

impl Bits {
    fn new(cap: usize) -> Self {
        Bits { words: Vec::with_capacity(cap), buffer: 0, n: 0 }
    }
    #[inline(always)]
    fn put(&mut self, bits: u64, n: u32) {
        if n == 0 {
            return;
        }
        self.buffer |= bits << self.n;
        self.n += n;
        if self.n >= 64 {
            self.words.push(self.buffer);
            self.n -= 64;
            self.buffer = bits.checked_shr(n - self.n).unwrap_or(0);
        }
    }
    /// Another's bits after these.
    fn append(&mut self, o: &Bits) {
        for &w in &o.words {
            self.put(w, 64);
        }
        self.put(o.buffer, o.n);
    }
    #[inline(always)]
    fn sym(&mut self, s: usize) {
        self.put(CODES[s] as u64, LENGTHS[s] as u32);
    }
    fn run(&mut self, mut run: u32) {
        self.sym(0);
        run -= 1;
        while run >= 258 {
            self.put(CODES[285] as u64, LENGTHS[285] as u32 + 1);
            run -= 258;
        }
        if run > 4 {
            let sym = LENGTH_TO_SYMBOL[run as usize - 3] as usize;
            self.sym(sym);
            let extra = LENGTH_TO_LEN_EXTRA[run as usize - 3] as u32;
            self.put(((run - 3) & ((1 << extra) - 1)) as u64, extra + 1);
        } else {
            self.put(0, run * LENGTHS[0] as u32);
        }
    }
    /// data's codes, as fdeflate's Compressor writes them.
    fn data(&mut self, data: &[u8]) {
        let mut run = 0u32;
        let mut chunks = data.chunks_exact(8);
        for chunk in &mut chunks {
            let word = u64::from_le_bytes(chunk.try_into().unwrap());
            if word == 0 {
                run += 8;
                continue;
            } else if run > 0 {
                let extra = word.trailing_zeros() / 8;
                self.run(run + extra);
                run = 0;
                if extra > 0 {
                    run = word.leading_zeros() / 8;
                    for &b in &chunk[extra as usize..8 - run as usize] {
                        self.sym(b as usize);
                    }
                    continue;
                }
            }
            let start = word.leading_zeros() / 8;
            if start > 0 {
                for &b in &chunk[..8 - start as usize] {
                    self.sym(b as usize);
                }
                run = start;
                continue;
            }
            for half in [&chunk[..4], &chunk[4..]] {
                let (mut bits, mut n) = (0u64, 0u32);
                for &b in half {
                    bits |= (CODES[b as usize] as u64) << n;
                    n += LENGTHS[b as usize] as u32;
                }
                self.put(bits, n);
            }
        }
        if run > 0 {
            self.run(run);
        }
        for &b in chunks.remainder() {
            self.sym(b as usize);
        }
    }
}

/// Adler-32 of two runs from theirs, the second len bytes long (zlib's adler32_combine).
fn adler_combine(a: u32, b: u32, len: usize) -> u32 {
    const M: u64 = 65521;
    let rem = (len as u64) % M;
    let (a1, a2) = ((a & 0xffff) as u64, (a >> 16) as u64);
    let (b1, b2) = ((b & 0xffff) as u64, (b >> 16) as u64);
    let s1 = (a1 + b1 + M - 1) % M;
    // a's first sum carried over b's bytes, less b's own start of 1 as many times.
    let s2 = (a2 + b2 + rem * a1 + M - rem) % M;
    ((s2 as u32) << 16) | s1 as u32
}

fn adler(data: &[u8]) -> u32 {
    let mut h = simd_adler32::Adler32::new();
    h.write(data);
    h.finish()
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let at = out.len();
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc(&out[at..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

/// CRC-32 of data, its parts on the module's threads.
fn crc(data: &[u8]) -> u32 {
    const PART: usize = 64 << 10;
    let k = data.len().div_ceil(PART).max(1);
    let mut hs: Vec<crc32fast::Hasher> = (0..k).map(|_| crc32fast::Hasher::new()).collect();
    let o = par::Out::new(&mut hs);
    par::each(k, &|i| unsafe { o.at(i) }.update(&data[i * PART..((i + 1) * PART).min(data.len())]));
    let mut all = crc32fast::Hasher::new();
    for h in hs {
        all.combine(&h);
    }
    all.finalize()
}

/// The PNG of w × h premultiplied RGBA pixels.
pub fn encode(w: usize, h: usize, px: &[u8]) -> Vec<u8> {
    let stride = w * 4;
    // Each band: its rows filtered, their adler and length, and their codes.
    let bands = h.div_ceil(16).clamp(1, 64);
    let per = h.div_ceil(bands);
    let mut parts: Vec<(u32, usize, Bits)> = (0..bands).map(|_| (1, 0, Bits::new(0))).collect();
    let o = par::Out::new(&mut parts);
    par::each(bands, &|b| {
        let (y0, y1) = (b * per, ((b + 1) * per).min(h));
        if y0 >= y1 {
            return;
        }
        let straight = |y: usize, row: &mut [u8]| {
            row.copy_from_slice(&px[y * stride..(y + 1) * stride]);
            for p in row.chunks_exact_mut(4) {
                let a = p[3] as u32;
                if a > 0 && a < 255 {
                    for c in &mut p[..3] {
                        *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
                    }
                }
            }
        };
        let mut prev = vec![0u8; stride];
        let mut cur = vec![0u8; stride];
        if y0 > 0 {
            straight(y0 - 1, &mut prev);
        }
        let mut filtered = vec![0u8; (y1 - y0) * (stride + 1)];
        for y in y0..y1 {
            straight(y, &mut cur);
            let f = &mut filtered[(y - y0) * (stride + 1)..(y - y0 + 1) * (stride + 1)];
            f[0] = 4;
            for i in 0..stride {
                let (a, up, c) = if i >= 4 { (cur[i - 4] as i16, prev[i] as i16, prev[i - 4] as i16) } else { (0, prev[i] as i16, 0) };
                let p = a + up - c;
                let (pa, pb, pc) = ((p - a).abs(), (p - up).abs(), (p - c).abs());
                let pred = if pa <= pb && pa <= pc { a } else if pb <= pc { up } else { c };
                f[i + 1] = cur[i].wrapping_sub(pred as u8);
            }
            std::mem::swap(&mut prev, &mut cur);
        }
        let mut bits = Bits::new(filtered.len() / 10);
        bits.data(&filtered);
        unsafe { *o.at(b) = (adler(&filtered), filtered.len(), bits) };
    });
    // The stream: its header, each band's codes in turn, the block's end, and the whole's adler.
    let mut s = Bits::new(px.len() / 12);
    for &b in &HEADER[..53] {
        s.put(b as u64, 8);
    }
    s.put(HEADER[53] as u64, 5);
    let mut sum = 1u32;
    for (a, len, bits) in &parts {
        s.append(bits);
        sum = adler_combine(sum, *a, *len);
    }
    s.sym(256);
    let mut z: Vec<u8> = Vec::with_capacity(s.words.len() * 8 + 16);
    for w in &s.words {
        z.extend_from_slice(&w.to_le_bytes());
    }
    z.extend_from_slice(&s.buffer.to_le_bytes()[..s.n.div_ceil(8) as usize]);
    z.extend_from_slice(&sum.to_be_bytes());
    let mut out = Vec::with_capacity(z.len() + 64);
    out.extend_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&(w as u32).to_be_bytes());
    ihdr.extend_from_slice(&(h as u32).to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}
