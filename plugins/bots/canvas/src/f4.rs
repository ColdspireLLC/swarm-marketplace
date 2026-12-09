//! Four f32s at once: WebAssembly's SIMD where it's built for it, plain
//! arrays elsewhere (the native tests). The bake's per-pixel passes take
//! four pixels a step with it, their arithmetic written as one pixel's.

use std::ops::{Add, Div, Mul, Neg, Sub};

#[cfg(target_arch = "wasm32")]
use core::arch::wasm32::*;

#[derive(Clone, Copy)]
pub struct F4(#[cfg(target_arch = "wasm32")] v128, #[cfg(not(target_arch = "wasm32"))] [f32; 4]);

/// Four lanes' yes or no.
#[derive(Clone, Copy)]
pub struct M4(#[cfg(target_arch = "wasm32")] v128, #[cfg(not(target_arch = "wasm32"))] [bool; 4]);

#[cfg(target_arch = "wasm32")]
impl F4 {
    #[inline(always)]
    pub fn splat(v: f32) -> F4 {
        F4(f32x4_splat(v))
    }
    #[inline(always)]
    pub fn new(a: [f32; 4]) -> F4 {
        F4(f32x4(a[0], a[1], a[2], a[3]))
    }
    /// Four in a row from s[i].
    #[inline(always)]
    pub fn load(s: &[f32], i: usize) -> F4 {
        assert!(i + 4 <= s.len());
        F4(unsafe { v128_load(s.as_ptr().add(i) as *const v128) })
    }
    #[inline(always)]
    pub fn lanes(self) -> [f32; 4] {
        [f32x4_extract_lane::<0>(self.0), f32x4_extract_lane::<1>(self.0), f32x4_extract_lane::<2>(self.0), f32x4_extract_lane::<3>(self.0)]
    }
    #[inline(always)]
    pub fn sqrt(self) -> F4 {
        F4(f32x4_sqrt(self.0))
    }
    #[inline(always)]
    pub fn min(self, o: F4) -> F4 {
        F4(f32x4_pmin(o.0, self.0))
    }
    #[inline(always)]
    pub fn max(self, o: F4) -> F4 {
        F4(f32x4_pmax(o.0, self.0))
    }
    #[inline(always)]
    pub fn floor(self) -> F4 {
        F4(f32x4_floor(self.0))
    }
    #[inline(always)]
    pub fn trunc(self) -> F4 {
        F4(f32x4_trunc(self.0))
    }
    #[inline(always)]
    pub fn lt(self, o: F4) -> M4 {
        M4(f32x4_lt(self.0, o.0))
    }
    #[inline(always)]
    pub fn le(self, o: F4) -> M4 {
        M4(f32x4_le(self.0, o.0))
    }
    #[inline(always)]
    pub fn gt(self, o: F4) -> M4 {
        M4(f32x4_gt(self.0, o.0))
    }
    #[inline(always)]
    pub fn ge(self, o: F4) -> M4 {
        M4(f32x4_ge(self.0, o.0))
    }
}

#[cfg(target_arch = "wasm32")]
impl M4 {
    /// a where yes, b where no.
    #[inline(always)]
    pub fn pick(self, a: F4, b: F4) -> F4 {
        F4(v128_bitselect(a.0, b.0, self.0))
    }
    #[inline(always)]
    pub fn and(self, o: M4) -> M4 {
        M4(v128_and(self.0, o.0))
    }
    #[inline(always)]
    pub fn any(self) -> bool {
        v128_any_true(self.0)
    }
    #[inline(always)]
    pub fn lanes(self) -> [bool; 4] {
        let b = i32x4_bitmask(self.0);
        [b & 1 != 0, b & 2 != 0, b & 4 != 0, b & 8 != 0]
    }
}

#[cfg(target_arch = "wasm32")]
macro_rules! op {
    ($t:ident, $f:ident, $w:ident) => {
        impl $t for F4 {
            type Output = F4;
            #[inline(always)]
            fn $f(self, o: F4) -> F4 {
                F4($w(self.0, o.0))
            }
        }
    };
}
#[cfg(target_arch = "wasm32")]
op!(Add, add, f32x4_add);
#[cfg(target_arch = "wasm32")]
op!(Sub, sub, f32x4_sub);
#[cfg(target_arch = "wasm32")]
op!(Mul, mul, f32x4_mul);
#[cfg(target_arch = "wasm32")]
op!(Div, div, f32x4_div);
#[cfg(target_arch = "wasm32")]
impl Neg for F4 {
    type Output = F4;
    #[inline(always)]
    fn neg(self) -> F4 {
        F4(f32x4_neg(self.0))
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl F4 {
    pub fn splat(v: f32) -> F4 {
        F4([v; 4])
    }
    pub fn new(a: [f32; 4]) -> F4 {
        F4(a)
    }
    pub fn load(s: &[f32], i: usize) -> F4 {
        F4([s[i], s[i + 1], s[i + 2], s[i + 3]])
    }
    pub fn lanes(self) -> [f32; 4] {
        self.0
    }
    fn map(self, f: impl Fn(f32) -> f32) -> F4 {
        F4(self.0.map(f))
    }
    fn zip(self, o: F4, f: impl Fn(f32, f32) -> f32) -> F4 {
        F4([f(self.0[0], o.0[0]), f(self.0[1], o.0[1]), f(self.0[2], o.0[2]), f(self.0[3], o.0[3])])
    }
    fn cmp(self, o: F4, f: impl Fn(f32, f32) -> bool) -> M4 {
        M4([f(self.0[0], o.0[0]), f(self.0[1], o.0[1]), f(self.0[2], o.0[2]), f(self.0[3], o.0[3])])
    }
    pub fn sqrt(self) -> F4 {
        self.map(f32::sqrt)
    }
    // As wasm's pmin/pmax: the other where they don't compare.
    pub fn min(self, o: F4) -> F4 {
        self.zip(o, |a, b| if b < a { b } else { a })
    }
    pub fn max(self, o: F4) -> F4 {
        self.zip(o, |a, b| if a < b { b } else { a })
    }
    pub fn floor(self) -> F4 {
        self.map(f32::floor)
    }
    pub fn trunc(self) -> F4 {
        self.map(f32::trunc)
    }
    pub fn lt(self, o: F4) -> M4 {
        self.cmp(o, |a, b| a < b)
    }
    pub fn le(self, o: F4) -> M4 {
        self.cmp(o, |a, b| a <= b)
    }
    pub fn gt(self, o: F4) -> M4 {
        self.cmp(o, |a, b| a > b)
    }
    pub fn ge(self, o: F4) -> M4 {
        self.cmp(o, |a, b| a >= b)
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl M4 {
    pub fn pick(self, a: F4, b: F4) -> F4 {
        F4([0, 1, 2, 3].map(|j| if self.0[j] { a.0[j] } else { b.0[j] }))
    }
    pub fn and(self, o: M4) -> M4 {
        M4([0, 1, 2, 3].map(|j| self.0[j] && o.0[j]))
    }
    pub fn any(self) -> bool {
        self.0.iter().any(|&b| b)
    }
    pub fn lanes(self) -> [bool; 4] {
        self.0
    }
}

#[cfg(not(target_arch = "wasm32"))]
macro_rules! op {
    ($t:ident, $f:ident, $o:tt) => {
        impl $t for F4 {
            type Output = F4;
            fn $f(self, o: F4) -> F4 {
                self.zip(o, |a, b| a $o b)
            }
        }
    };
}
#[cfg(not(target_arch = "wasm32"))]
op!(Add, add, +);
#[cfg(not(target_arch = "wasm32"))]
op!(Sub, sub, -);
#[cfg(not(target_arch = "wasm32"))]
op!(Mul, mul, *);
#[cfg(not(target_arch = "wasm32"))]
op!(Div, div, /);
#[cfg(not(target_arch = "wasm32"))]
impl Neg for F4 {
    type Output = F4;
    fn neg(self) -> F4 {
        self.map(|a| -a)
    }
}

// A number on either side, as a lane of each.
macro_rules! scalar {
    ($t:ident, $f:ident) => {
        impl $t<f32> for F4 {
            type Output = F4;
            #[inline(always)]
            fn $f(self, o: f32) -> F4 {
                $t::$f(self, F4::splat(o))
            }
        }
        impl $t<F4> for f32 {
            type Output = F4;
            #[inline(always)]
            fn $f(self, o: F4) -> F4 {
                $t::$f(F4::splat(self), o)
            }
        }
    };
}
scalar!(Add, add);
scalar!(Sub, sub);
scalar!(Mul, mul);
scalar!(Div, div);

impl F4 {
    /// Within lo and hi.
    #[inline(always)]
    pub fn clamp(self, lo: f32, hi: f32) -> F4 {
        self.max(F4::splat(lo)).min(F4::splat(hi))
    }
    /// Each lane of f(j).
    #[inline(always)]
    pub fn from_fn(f: impl Fn(usize) -> f32) -> F4 {
        F4::new([f(0), f(1), f(2), f(3)])
    }
}

/// fur.rs' smooth, four at once.
#[inline(always)]
pub fn smooth(a: f32, b: f32, v: F4) -> F4 {
    let t = ((v - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
