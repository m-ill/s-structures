//! P11 resident corotational 3D frame kernel.
//!
//! Mirrors `evaluateEnergy` / `evaluateCondensedElement` of
//! `src/nonlinear/elements/corotationalFrame3d.js` with stack-allocated fixed-size automatic
//! differentiation. Every operation repeats the JS operand order so values, gradients and Hessians
//! agree to rounding with the reference jet path.
//!
//! * Core records (no internal rotations) use second-order `Jet<12>`; jets that depend on a single
//!   nodal rotation are evaluated in `Jet<3>` and embedded, value-only recovery uses `Jet<0>`.
//!   Each entry of a jet operation depends only on the same entries of its operands, so both
//!   reductions are exact.
//! * Condensed records (end releases / series hinges) only consume values and gradients in JS, so
//!   they use first-order `Dual<18>` (12 nodal + up to 6 internal rotations). The first-order part
//!   of a second-order jet is computed by the same expressions, so gradients agree as well.

use std::cell::UnsafeCell;
use std::slice;

const ELEMENT_ABI_VERSION: u32 = 1;
const DOF: usize = 12;
const MAX_INTERNAL: usize = 6;
const CONDENSED: usize = DOF + MAX_INTERNAL;
const ROTATION_LOG_LIMIT: f64 = std::f64::consts::PI - 1e-4;

// Input record (f64 slots).
const IN_BEHAVIOR: usize = 0; // 0 frame, 1 truss
const IN_REFERENCE_LENGTH: usize = 1;
const IN_MINIMUM_LENGTH: usize = 2;
const IN_REFERENCE_MATRIX: usize = 3; // 3x3 row-major, columns are the reference axes
const IN_REFERENCE_AXES: usize = 12; // x, y, z axes
const IN_REFERENCE_JOINT_J: usize = 21;
const IN_OFFSET_I: usize = 24;
const IN_OFFSET_J: usize = 27;
const IN_U: usize = 30;
const IN_INITIAL_STRAIN_FORCE: usize = 42;
const IN_MECHANICAL_JOINT_FORCE: usize = 54;
const IN_LOCAL_STIFFNESS: usize = 66; // 12x12 row-major
const IN_INTERNAL_COUNT: usize = 210; // 0 selects the second-order core record
const IN_INTERNAL_VALUES: usize = 211;
const IN_INTERNAL_END: usize = 217; // 0 = end i, 1 = end j
const IN_INTERNAL_AXIS: usize = 223; // local rotation axis 0..2
const IN_STRIDE: usize = 232;

// Output record (f64 slots).
const OUT_STATUS: usize = 0;
const OUT_SYMMETRY_ERROR: usize = 1;
const OUT_ENERGY: usize = 2;
const OUT_ELASTIC_ENERGY: usize = 3;
const OUT_INITIAL_STRAIN_POTENTIAL: usize = 4;
const OUT_CURRENT_LENGTH: usize = 5;
const OUT_RESISTING_FORCE: usize = 6; // core only
const OUT_TANGENT: usize = 18; // core only, 12x12 row-major
const OUT_DEFORMATION: usize = 162;
const OUT_PHYSICAL_ELASTIC: usize = 174;
const OUT_PHYSICAL_INTERNAL: usize = 186;
const OUT_PHYSICAL_MECHANICAL: usize = 198;
const OUT_PHYSICAL_TOTAL: usize = 210;
const OUT_AXES: usize = 222;
const OUT_CORE_END: usize = 231;
const DUAL_RECORD: usize = 1 + CONDENSED; // value followed by the gradient
const OUT_TOTAL_DUALS: usize = 232; // condensed only, 12 dual records
const OUT_FORCE_DUALS: usize = OUT_TOTAL_DUALS + DOF * DUAL_RECORD; // condensed only
const OUT_STRIDE: usize = OUT_FORCE_DUALS + DOF * DUAL_RECORD;

const STATUS_OK: u32 = 0;
const STATUS_NONFINITE: u32 = 1;
const STATUS_SQRT_DOMAIN: u32 = 2;
const STATUS_DIVISION_BY_ZERO: u32 = 3;
const STATUS_ATAN2_DOMAIN: u32 = 4;
const STATUS_LENGTH_COLLAPSE: u32 = 5;
const STATUS_TRIAD_DEGENERATE: u32 = 6;
const STATUS_ROTATION_LIMIT: u32 = 7;
const STATUS_INVALID_INPUT: u32 = 8;

struct KernelCell(UnsafeCell<KernelState>);

struct KernelState {
    fault: u32,
    scratch: Vec<f64>,
}

// SAFETY: wasm32-unknown-unknown without atomics is single-threaded; exports never re-enter.
unsafe impl Sync for KernelCell {}

static STATE: KernelCell = KernelCell(UnsafeCell::new(KernelState {
    fault: STATUS_OK,
    scratch: Vec::new(),
}));

fn state() -> &'static mut KernelState {
    // SAFETY: see `KernelCell`; each borrow lasts for a single field access.
    unsafe { &mut *STATE.0.get() }
}

fn fault(code: u32) {
    let state = state();
    if state.fault == STATUS_OK {
        state.fault = code;
    }
}

/// Automatic-differentiation scalar. Required methods mirror `secondOrderJet.js` operand order.
trait Ad: Copy {
    fn cst(v: f64) -> Self;
    fn value(&self) -> f64;
    fn add(&self, right: &Self) -> Self;
    fn sub(&self, right: &Self) -> Self;
    fn scale(&self, factor: f64) -> Self;
    /// `self + term * factor` (jetAddScaled), in place.
    fn acc_scaled(&mut self, term: &Self, factor: f64);
    /// `self + left * right` (jetAddProduct), in place.
    fn acc_product(&mut self, left: &Self, right: &Self);
    fn mul(&self, right: &Self) -> Self;
    fn unary(&self, value: f64, first: f64, second: f64) -> Self;
    fn atan2(y: &Self, x: &Self) -> Self;
    fn is_finite(&self) -> bool;

    fn recip(&self) -> Self {
        let v = self.value();
        if v == 0.0 {
            fault(STATUS_DIVISION_BY_ZERO);
        }
        let inverse = 1.0 / v;
        self.unary(inverse, -inverse * inverse, 2.0 * inverse * inverse * inverse)
    }

    fn div(&self, denominator: &Self) -> Self {
        self.mul(&denominator.recip())
    }

    fn sqrt(&self) -> Self {
        let v = self.value();
        if !(v > 0.0) {
            fault(STATUS_SQRT_DOMAIN);
        }
        let root = v.sqrt();
        self.unary(root, 1.0 / (2.0 * root), -1.0 / (4.0 * root.powf(3.0)))
    }

    fn sin(&self) -> Self {
        let v = self.value();
        self.unary(v.sin(), v.cos(), -v.sin())
    }

    fn cos(&self) -> Self {
        let v = self.value();
        self.unary(v.cos(), -v.sin(), -v.cos())
    }
}

/// atan2 partial derivatives exactly as `jetAtan2` scales them.
fn atan2_partials(y: f64, x: f64) -> [f64; 5] {
    if x == 0.0 && y == 0.0 {
        fault(STATUS_ATAN2_DOMAIN);
    }
    let scale = x.abs().max(y.abs());
    let sx = x / scale;
    let sy = y / scale;
    let r2 = sx * sx + sy * sy;
    let inverse_scale = 1.0 / scale;
    let inverse_scale2 = inverse_scale * inverse_scale;
    if !inverse_scale2.is_finite() {
        fault(STATUS_NONFINITE);
    }
    let r4 = r2 * r2;
    [
        sx * inverse_scale / r2,
        -sy * inverse_scale / r2,
        -2.0 * sx * sy * inverse_scale2 / r4,
        2.0 * sx * sy * inverse_scale2 / r4,
        (sy * sy - sx * sx) * inverse_scale2 / r4,
    ]
}

/// Second-order jet over `N` variables.
#[derive(Clone, Copy)]
struct Jet<const N: usize> {
    v: f64,
    g: [f64; N],
    h: [[f64; N]; N],
}

type Jet12 = Jet<DOF>;
type Jet3 = Jet<3>;
type Num = Jet<0>;
type Vec3<T> = [T; 3];
type Mat3<T> = [[T; 3]; 3];

impl<const N: usize> Jet<N> {
    fn var(v: f64, index: usize) -> Self {
        let mut out = Self::cst(v);
        out.g[index] = 1.0;
        out
    }

    /// Embeds a jet over `M` consecutive variables starting at `base` into this variable space.
    fn embed<const M: usize>(input: &Jet<M>, base: usize) -> Self {
        let mut out = Self::cst(input.v);
        for a in 0..M {
            out.g[base + a] = input.g[a];
            for b in 0..M {
                out.h[base + a][base + b] = input.h[a][b];
            }
        }
        out
    }
}

impl<const N: usize> Ad for Jet<N> {
    #[inline(always)]
    fn cst(v: f64) -> Self {
        Self { v, g: [0.0; N], h: [[0.0; N]; N] }
    }

    #[inline(always)]
    fn value(&self) -> f64 {
        self.v
    }

    #[inline(always)]
    fn add(&self, right: &Self) -> Self {
        let mut out = *self;
        out.v = self.v + right.v;
        for i in 0..N {
            out.g[i] = self.g[i] + right.g[i];
        }
        for a in 0..N {
            for b in 0..N {
                out.h[a][b] = self.h[a][b] + right.h[a][b];
            }
        }
        out
    }

    #[inline(always)]
    fn sub(&self, right: &Self) -> Self {
        let mut out = *self;
        out.v = self.v - right.v;
        for i in 0..N {
            out.g[i] = self.g[i] + right.g[i] * -1.0;
        }
        for a in 0..N {
            for b in 0..N {
                out.h[a][b] = self.h[a][b] + right.h[a][b] * -1.0;
            }
        }
        out
    }

    #[inline(always)]
    fn scale(&self, factor: f64) -> Self {
        let mut out = *self;
        out.v = self.v * factor;
        for i in 0..N {
            out.g[i] = self.g[i] * factor;
        }
        for a in 0..N {
            for b in 0..N {
                out.h[a][b] = self.h[a][b] * factor;
            }
        }
        out
    }

    #[inline(always)]
    fn acc_scaled(&mut self, term: &Self, factor: f64) {
        self.v = self.v + term.v * factor;
        for i in 0..N {
            self.g[i] = self.g[i] + term.g[i] * factor;
        }
        for a in 0..N {
            for b in 0..N {
                self.h[a][b] = self.h[a][b] + term.h[a][b] * factor;
            }
        }
    }

    #[inline(always)]
    fn acc_product(&mut self, left: &Self, right: &Self) {
        let lv = left.v;
        let rv = right.v;
        self.v = self.v + lv * rv;
        for i in 0..N {
            self.g[i] = self.g[i] + (left.g[i] * rv + right.g[i] * lv);
        }
        for a in 0..N {
            let la = left.g[a];
            let ra = right.g[a];
            for b in 0..N {
                self.h[a][b] = self.h[a][b]
                    + (left.h[a][b] * rv + right.h[a][b] * lv + la * right.g[b] + ra * left.g[b]);
            }
        }
    }

    #[inline(always)]
    fn mul(&self, right: &Self) -> Self {
        let lv = self.v;
        let rv = right.v;
        let mut out = *self;
        out.v = lv * rv;
        for i in 0..N {
            out.g[i] = self.g[i] * rv + right.g[i] * lv;
        }
        for a in 0..N {
            let la = self.g[a];
            let ra = right.g[a];
            for b in 0..N {
                out.h[a][b] =
                    self.h[a][b] * rv + right.h[a][b] * lv + la * right.g[b] + ra * self.g[b];
            }
        }
        out
    }

    #[inline(always)]
    fn unary(&self, value: f64, first: f64, second: f64) -> Self {
        let mut out = *self;
        out.v = value;
        for i in 0..N {
            out.g[i] = first * self.g[i];
        }
        for a in 0..N {
            let sa = second * self.g[a];
            for b in 0..N {
                out.h[a][b] = first * self.h[a][b] + sa * self.g[b];
            }
        }
        out
    }

    fn atan2(y: &Self, x: &Self) -> Self {
        let [fy, fx, fyy, fxx, fyx] = atan2_partials(y.v, x.v);
        let mut out = Self::cst(y.v.atan2(x.v));
        for i in 0..N {
            out.g[i] = fy * y.g[i] + fx * x.g[i];
        }
        for a in 0..N {
            for b in 0..N {
                out.h[a][b] = fy * y.h[a][b]
                    + fx * x.h[a][b]
                    + fyy * y.g[a] * y.g[b]
                    + fxx * x.g[a] * x.g[b]
                    + fyx * (y.g[a] * x.g[b] + x.g[a] * y.g[b]);
            }
        }
        out
    }

    fn is_finite(&self) -> bool {
        self.v.is_finite()
            && self.g.iter().all(|value| value.is_finite())
            && self.h.iter().all(|row| row.iter().all(|value| value.is_finite()))
    }
}

/// First-order dual number over `N` variables (the gradient part of `Jet<N>`).
#[derive(Clone, Copy)]
struct Dual<const N: usize> {
    v: f64,
    g: [f64; N],
}

type DualC = Dual<CONDENSED>;

impl<const N: usize> Dual<N> {
    fn var(v: f64, index: usize) -> Self {
        let mut out = Self::cst(v);
        out.g[index] = 1.0;
        out
    }
}

impl<const N: usize> Ad for Dual<N> {
    #[inline(always)]
    fn cst(v: f64) -> Self {
        Self { v, g: [0.0; N] }
    }

    #[inline(always)]
    fn value(&self) -> f64 {
        self.v
    }

    #[inline(always)]
    fn add(&self, right: &Self) -> Self {
        let mut out = *self;
        out.v = self.v + right.v;
        for i in 0..N {
            out.g[i] = self.g[i] + right.g[i];
        }
        out
    }

    #[inline(always)]
    fn sub(&self, right: &Self) -> Self {
        let mut out = *self;
        out.v = self.v - right.v;
        for i in 0..N {
            out.g[i] = self.g[i] + right.g[i] * -1.0;
        }
        out
    }

    #[inline(always)]
    fn scale(&self, factor: f64) -> Self {
        let mut out = *self;
        out.v = self.v * factor;
        for i in 0..N {
            out.g[i] = self.g[i] * factor;
        }
        out
    }

    #[inline(always)]
    fn acc_scaled(&mut self, term: &Self, factor: f64) {
        self.v = self.v + term.v * factor;
        for i in 0..N {
            self.g[i] = self.g[i] + term.g[i] * factor;
        }
    }

    #[inline(always)]
    fn acc_product(&mut self, left: &Self, right: &Self) {
        let lv = left.v;
        let rv = right.v;
        self.v = self.v + lv * rv;
        for i in 0..N {
            self.g[i] = self.g[i] + (left.g[i] * rv + right.g[i] * lv);
        }
    }

    #[inline(always)]
    fn mul(&self, right: &Self) -> Self {
        let lv = self.v;
        let rv = right.v;
        let mut out = *self;
        out.v = lv * rv;
        for i in 0..N {
            out.g[i] = self.g[i] * rv + right.g[i] * lv;
        }
        out
    }

    #[inline(always)]
    fn unary(&self, value: f64, first: f64, _second: f64) -> Self {
        let mut out = *self;
        out.v = value;
        for i in 0..N {
            out.g[i] = first * self.g[i];
        }
        out
    }

    fn atan2(y: &Self, x: &Self) -> Self {
        let [fy, fx, _, _, _] = atan2_partials(y.v, x.v);
        let mut out = Self::cst(y.v.atan2(x.v));
        for i in 0..N {
            out.g[i] = fy * y.g[i] + fx * x.g[i];
        }
        out
    }

    fn is_finite(&self) -> bool {
        self.v.is_finite() && self.g.iter().all(|value| value.is_finite())
    }
}

fn dot<T: Ad>(left: &Vec3<T>, right: &Vec3<T>) -> T {
    let mut out = T::cst(0.0);
    for k in 0..3 {
        out.acc_product(&left[k], &right[k]);
    }
    out
}

fn cross<T: Ad>(l: &Vec3<T>, r: &Vec3<T>) -> Vec3<T> {
    [
        l[1].mul(&r[2]).sub(&l[2].mul(&r[1])),
        l[2].mul(&r[0]).sub(&l[0].mul(&r[2])),
        l[0].mul(&r[1]).sub(&l[1].mul(&r[0])),
    ]
}

fn scale_vector<T: Ad>(vector: &Vec3<T>, scalar: &T) -> Vec3<T> {
    [vector[0].mul(scalar), vector[1].mul(scalar), vector[2].mul(scalar)]
}

fn normalize<T: Ad>(vector: &Vec3<T>) -> Vec3<T> {
    // vectorNormalize: v * (1 / |v|); jetDiv(one, x) equals jetReciprocal(x) exactly.
    let inverse = dot(vector, vector).sqrt().recip();
    scale_vector(vector, &inverse)
}

fn norm_value<T: Ad>(vector: &Vec3<T>) -> f64 {
    // Math.hypot semantics for the triad branch tests.
    let a = vector[0].value().abs();
    let b = vector[1].value().abs();
    let c = vector[2].value().abs();
    let largest = a.max(b).max(c);
    if largest == 0.0 || !largest.is_finite() {
        return largest;
    }
    let (x, y, z) = (a / largest, b / largest, c / largest);
    largest * (x * x + y * y + z * z).sqrt()
}

fn mat_mul<T: Ad>(left: &Mat3<T>, right: &Mat3<T>) -> Mat3<T> {
    std::array::from_fn(|i| {
        std::array::from_fn(|j| {
            let mut value = T::cst(0.0);
            for k in 0..3 {
                value.acc_product(&left[i][k], &right[k][j]);
            }
            value
        })
    })
}

fn mat_mul_constant_right<T: Ad>(left: &Mat3<T>, right: &[f64; 9]) -> Mat3<T> {
    std::array::from_fn(|i| {
        std::array::from_fn(|j| {
            let mut value = T::cst(0.0);
            for k in 0..3 {
                value.acc_scaled(&left[i][k], right[k * 3 + j]);
            }
            value
        })
    })
}

fn mat_vec<T: Ad>(matrix: &Mat3<T>, vector: &Vec3<T>) -> Vec3<T> {
    std::array::from_fn(|i| {
        let mut value = T::cst(0.0);
        for k in 0..3 {
            value.acc_product(&matrix[i][k], &vector[k]);
        }
        value
    })
}

/// `matrixVector(matrix, constants)`: jetAddProduct with a constant equals jetAddScaled exactly.
fn mat_vec_constant<T: Ad>(matrix: &Mat3<T>, vector: &[f64]) -> Vec3<T> {
    std::array::from_fn(|i| {
        let mut value = T::cst(0.0);
        for k in 0..3 {
            value.acc_scaled(&matrix[i][k], vector[k]);
        }
        value
    })
}

fn skew<T: Ad>(r: &Vec3<T>) -> Mat3<T> {
    let zero = T::cst(0.0);
    [
        [zero, r[2].scale(-1.0), r[1]],
        [r[2], zero, r[0].scale(-1.0)],
        [r[1].scale(-1.0), r[0], zero],
    ]
}

fn identity_entry<T: Ad>(i: usize, j: usize) -> T {
    T::cst(if i == j { 1.0 } else { 0.0 })
}

fn series<T: Ad>(angle2: &T, c0: f64, c2: f64, c4: f64, c6: f64) -> T {
    let angle4 = angle2.mul(angle2);
    let angle6 = angle4.mul(angle2);
    T::cst(c0)
        .add(&angle2.scale(c2))
        .add(&angle4.scale(c4).add(&angle6.scale(c6)))
}

fn rotation_matrix<T: Ad>(vector: &Vec3<T>) -> Mat3<T> {
    let one = T::cst(1.0);
    let skew = skew(vector);
    let angle2 = dot(vector, vector);
    let (a, b) = if angle2.value() < 1e-8 {
        (
            series(&angle2, 1.0, -1.0 / 6.0, 1.0 / 120.0, -1.0 / 5040.0),
            series(&angle2, 0.5, -1.0 / 24.0, 1.0 / 720.0, -1.0 / 40320.0),
        )
    } else {
        let angle = angle2.sqrt();
        (angle.sin().div(&angle), one.sub(&angle.cos()).div(&angle2))
    };
    let skew2 = mat_mul(&skew, &skew);
    std::array::from_fn(|i| {
        std::array::from_fn(|j| {
            identity_entry::<T>(i, j).add(&a.mul(&skew[i][j]).add(&b.mul(&skew2[i][j])))
        })
    })
}

/// Transpose of the inverse rotation-vector Jacobian (pushForwardGeneralizedMomentJets).
fn push_forward_matrix<T: Ad>(rotation: &Vec3<T>) -> Mat3<T> {
    let angle2 = dot(rotation, rotation);
    let coefficient = if angle2.value() < 1e-8 {
        series(&angle2, 1.0 / 12.0, 1.0 / 720.0, 1.0 / 30240.0, 1.0 / 1209600.0)
    } else {
        let one = T::cst(1.0);
        let angle = angle2.sqrt();
        let numerator = one.add(&angle.cos());
        let denominator = angle.scale(2.0).mul(&angle.sin());
        one.div(&angle2).sub(&numerator.div(&denominator))
    };
    let skew = skew(rotation);
    let skew2 = mat_mul(&skew, &skew);
    std::array::from_fn(|i| {
        std::array::from_fn(|j| {
            identity_entry::<T>(i, j)
                .add(&skew[i][j].scale(0.5).add(&coefficient.mul(&skew2[i][j])))
        })
    })
}

/// Transpose rotation-vector Jacobian (pullBackSpatialMomentJets).
fn pull_back_matrix<T: Ad>(rotation: &Vec3<T>) -> Mat3<T> {
    let angle2 = dot(rotation, rotation);
    let (a, b) = if angle2.value() < 1e-8 {
        (
            series(&angle2, 0.5, -1.0 / 24.0, 1.0 / 720.0, -1.0 / 40320.0),
            series(&angle2, 1.0 / 6.0, -1.0 / 120.0, 1.0 / 5040.0, -1.0 / 362880.0),
        )
    } else {
        let one = T::cst(1.0);
        let angle = angle2.sqrt();
        (
            one.sub(&angle.cos()).div(&angle2),
            angle.sub(&angle.sin()).div(&angle2.mul(&angle)),
        )
    };
    let skew = skew(rotation);
    let skew2 = mat_mul(&skew, &skew);
    std::array::from_fn(|i| {
        std::array::from_fn(|j| {
            identity_entry::<T>(i, j)
                .add(&a.mul(&skew[i][j]).scale(-1.0).add(&b.mul(&skew2[i][j])))
        })
    })
}

fn rotation_log<T: Ad>(matrix: &Mat3<T>) -> Result<Vec3<T>, u32> {
    let trace = matrix[0][0].add(&matrix[1][1].add(&matrix[2][2]));
    let w_argument = T::cst(1.0).add(&trace);
    if !(w_argument.value() > 1e-8) {
        return Err(STATUS_ROTATION_LIMIT);
    }
    let w = w_argument.sqrt().scale(0.5);
    let inverse_denominator = w.scale(4.0).recip();
    let quaternion = [
        matrix[2][1].sub(&matrix[1][2]).mul(&inverse_denominator),
        matrix[0][2].sub(&matrix[2][0]).mul(&inverse_denominator),
        matrix[1][0].sub(&matrix[0][1]).mul(&inverse_denominator),
    ];
    let vector2 = dot(&quaternion, &quaternion);
    let factor = if vector2.value() < 1e-10 {
        let vector4 = vector2.mul(&vector2);
        T::cst(2.0).add(&vector2.scale(1.0 / 3.0).add(&vector4.scale(3.0 / 20.0)))
    } else {
        let vector_norm = vector2.sqrt();
        let angle = T::atan2(&vector_norm, &w).scale(2.0);
        if angle.value().abs() >= ROTATION_LOG_LIMIT {
            return Err(STATUS_ROTATION_LIMIT);
        }
        angle.div(&vector_norm)
    };
    Ok(scale_vector(&quaternion, &factor))
}

/// Current triad from the chord and a preferred (primary) / fallback (secondary) direction.
fn build_triad<T: Ad>(
    e1: &Vec3<T>,
    primary: &Vec3<T>,
    secondary: &Vec3<T>,
) -> Result<(Vec3<T>, Vec3<T>), u32> {
    let project = |direction: &Vec3<T>| -> Vec3<T> {
        let along = scale_vector(e1, &dot(e1, direction));
        std::array::from_fn(|k| direction[k].sub(&along[k]))
    };
    let projected_y = project(primary);
    if norm_value(&projected_y) > 1e-8 {
        let e2 = normalize(&projected_y);
        let e3 = normalize(&cross(e1, &e2));
        let e2 = normalize(&cross(&e3, e1));
        return Ok((e2, e3));
    }
    let projected_z = project(secondary);
    if !(norm_value(&projected_z) > 1e-8) {
        return Err(STATUS_TRIAD_DEGENERATE);
    }
    let e3 = normalize(&projected_z);
    let e2 = normalize(&cross(&e3, e1));
    let e3 = normalize(&cross(e1, &e2));
    Ok((e2, e3))
}

/// Current triad and relative end rotations (truss: reference-direction triad, zero rotations).
#[allow(clippy::type_complexity)]
fn current_frame<T: Ad>(
    input: &[f64],
    e1: &Vec3<T>,
    orientation_i: &Mat3<T>,
    orientation_j: &Mat3<T>,
) -> Result<(Vec3<T>, Vec3<T>, Option<(Vec3<T>, Vec3<T>)>), u32> {
    if input[IN_BEHAVIOR] != 0.0 {
        let axis = |offset: usize| -> Vec3<T> {
            std::array::from_fn(|k| T::cst(input[IN_REFERENCE_AXES + offset + k]))
        };
        let (e2, e3) = build_triad(e1, &axis(3), &axis(6))?;
        return Ok((e2, e3, None));
    }
    let average_y: Vec3<T> = std::array::from_fn(|k| orientation_i[k][1].add(&orientation_j[k][1]));
    let average_z: Vec3<T> = std::array::from_fn(|k| orientation_i[k][2].add(&orientation_j[k][2]));
    let (e2, e3) = build_triad(e1, &average_y, &average_z)?;
    let current_transpose: Mat3<T> = [*e1, e2, e3];
    let rotation_i = rotation_log(&mat_mul(&current_transpose, orientation_i))?;
    let rotation_j = rotation_log(&mat_mul(&current_transpose, orientation_j))?;
    Ok((e2, e3, Some((rotation_i, rotation_j))))
}

fn values<T: Ad>(vector: &Vec3<T>) -> Vec3<Num> {
    [Num::cst(vector[0].value()), Num::cst(vector[1].value()), Num::cst(vector[2].value())]
}

fn matrix_values<T: Ad>(matrix: &Mat3<T>) -> Mat3<Num> {
    std::array::from_fn(|i| std::array::from_fn(|j| Num::cst(matrix[i][j].value())))
}

fn constants<T: Ad>(values: &[f64]) -> Vec3<T> {
    [T::cst(values[0]), T::cst(values[1]), T::cst(values[2])]
}

fn embed_matrix<const M: usize>(matrix: &Mat3<Jet<M>>, base: usize) -> Mat3<Jet12> {
    std::array::from_fn(|i| std::array::from_fn(|j| Jet12::embed(&matrix[i][j], base)))
}

/// physicalLocalEndForceJets: generalized end moments pushed forward through each end rotation.
fn physical_end_force<T: Ad>(generalized: &[T; DOF], push_i: &Mat3<T>, push_j: &Mat3<T>) -> [T; DOF] {
    let mut out = *generalized;
    for (base, matrix) in [(3usize, push_i), (9usize, push_j)] {
        let moment = mat_vec(matrix, &[generalized[base], generalized[base + 1], generalized[base + 2]]);
        out[base..base + 3].copy_from_slice(&moment);
    }
    out
}

/// mechanicalJointToCurrentFaceJets: joint member-load reactions moved to the current faces.
fn mechanical_face_force<T: Ad>(
    input: &[f64],
    rotation_i: &Mat3<T>,
    rotation_j: &Mat3<T>,
    axes: &[Vec3<T>; 3],
) -> [T; DOF] {
    let joint_force = &input[IN_MECHANICAL_JOINT_FORCE..IN_MECHANICAL_JOINT_FORCE + DOF];
    let mut out = [T::cst(0.0); DOF];
    for (base, rotation, offset_slot) in [(0usize, rotation_i, IN_OFFSET_I), (6usize, rotation_j, IN_OFFSET_J)] {
        let force_global = constants::<T>(&joint_force[base..base + 3]);
        let moment_joint = constants::<T>(&joint_force[base + 3..base + 6]);
        let offset = mat_vec(rotation, &constants(&input[offset_slot..offset_slot + 3]));
        let lever = cross(&offset, &force_global);
        let moment_face: Vec3<T> = std::array::from_fn(|k| moment_joint[k].sub(&lever[k]));
        for k in 0..3 {
            out[base + k] = dot(&axes[k], &force_global);
            out[base + 3 + k] = dot(&axes[k], &moment_face);
        }
    }
    out
}

fn symmetry_error(values: &[f64]) -> f64 {
    let mut scale = 0.0f64;
    for value in values {
        scale = scale.max(value.abs());
    }
    if scale == 0.0 {
        return 0.0;
    }
    let mut norm = 0.0;
    let mut difference = 0.0;
    for row in 0..DOF {
        for column in 0..DOF {
            let value = values[row * DOF + column] / scale;
            let transpose = values[column * DOF + row] / scale;
            norm += value * value;
            let delta = value - transpose;
            difference += delta * delta;
        }
    }
    if norm == 0.0 {
        0.0
    } else {
        (difference / norm).sqrt()
    }
}

fn write_values<T: Ad>(out: &mut [f64], offset: usize, source: &[T]) {
    for (slot, value) in out[offset..offset + source.len()].iter_mut().zip(source) {
        *slot = value.value();
    }
}

/// Second-order core: energy gradient/Hessian plus value-only recovery (internal count zero).
fn evaluate_core(input: &[f64], out: &mut [f64]) -> Result<(), u32> {
    let reference_length = input[IN_REFERENCE_LENGTH];
    let minimum_length = input[IN_MINIMUM_LENGTH];
    let reference_matrix: [f64; 9] = std::array::from_fn(|k| input[IN_REFERENCE_MATRIX + k]);
    let u = &input[IN_U..IN_U + DOF];
    let initial_strain = &input[IN_INITIAL_STRAIN_FORCE..IN_INITIAL_STRAIN_FORCE + DOF];
    let joint_force = &input[IN_MECHANICAL_JOINT_FORCE..IN_MECHANICAL_JOINT_FORCE + DOF];
    let stiffness = &input[IN_LOCAL_STIFFNESS..IN_LOCAL_STIFFNESS + DOF * DOF];

    // Nodal rotations depend on three coordinates each: evaluate in Jet3 and embed.
    let nodal = |base: usize| -> Vec3<Jet3> {
        [Jet3::var(u[base], 0), Jet3::var(u[base + 1], 1), Jet3::var(u[base + 2], 2)]
    };
    let rotation_i3 = rotation_matrix(&nodal(3));
    let rotation_j3 = rotation_matrix(&nodal(9));
    let offset_i3 = mat_vec_constant(&rotation_i3, &input[IN_OFFSET_I..IN_OFFSET_I + 3]);
    let offset_j3 = mat_vec_constant(&rotation_j3, &input[IN_OFFSET_J..IN_OFFSET_J + 3]);

    let endpoint_i: Vec3<Jet12> = std::array::from_fn(|k| {
        Jet12::var(u[k], k).add(&Jet12::embed(&offset_i3[k], 3))
    });
    let endpoint_j: Vec3<Jet12> = std::array::from_fn(|k| {
        Jet12::cst(input[IN_REFERENCE_JOINT_J + k])
            .add(&Jet12::var(u[6 + k], 6 + k))
            .add(&Jet12::embed(&offset_j3[k], 9))
    });
    let chord: Vec3<Jet12> = std::array::from_fn(|k| endpoint_j[k].sub(&endpoint_i[k]));
    let current_length = dot(&chord, &chord).sqrt();
    if !(current_length.v > minimum_length) {
        return Err(STATUS_LENGTH_COLLAPSE);
    }
    let e1 = scale_vector(&chord, &current_length.recip());
    // Orientation = R(q) * referenceMatrix; the identity hinge rotation factor is exact.
    let (orientation_i, orientation_j) = if input[IN_BEHAVIOR] != 0.0 {
        let zero = [[Jet12::cst(0.0); 3]; 3];
        (zero, zero)
    } else {
        (
            embed_matrix(&mat_mul_constant_right(&rotation_i3, &reference_matrix), 3),
            embed_matrix(&mat_mul_constant_right(&rotation_j3, &reference_matrix), 9),
        )
    };
    let (e2, e3, local_rotations) = current_frame(input, &e1, &orientation_i, &orientation_j)?;

    // Nonzero deformation components; the remaining entries are exact zero jets.
    let mut deformation: [Option<Jet12>; DOF] = [None; DOF];
    deformation[6] = Some(current_length.sub(&Jet12::cst(reference_length)));
    if let Some((rotation_i, rotation_j)) = &local_rotations {
        for k in 0..3 {
            deformation[3 + k] = Some(rotation_i[k]);
            deformation[9 + k] = Some(rotation_j[k]);
        }
    }

    // constantMatrixVector(localStiffness, deformation): skipped terms add exact zeros.
    let mut local_force = [Num::cst(0.0); DOF];
    let mut elastic_energy = Jet12::cst(0.0);
    for row in 0..DOF {
        let mut force = Jet12::cst(0.0);
        let needs_jet = deformation[row].is_some();
        for column in 0..DOF {
            let coefficient = stiffness[row * DOF + column];
            if coefficient == 0.0 {
                continue;
            }
            if let Some(term) = &deformation[column] {
                if needs_jet {
                    force.acc_scaled(term, coefficient);
                } else {
                    force.v = force.v + term.v * coefficient;
                }
            }
        }
        local_force[row] = Num::cst(force.v);
        if let Some(term) = &deformation[row] {
            elastic_energy.acc_scaled(&term.mul(&force), 0.5);
        }
    }
    let mut initial_strain_potential = Jet12::cst(0.0);
    for index in 0..DOF {
        if let Some(term) = &deformation[index] {
            if initial_strain[index] != 0.0 {
                initial_strain_potential.acc_scaled(term, initial_strain[index]);
            }
        }
    }
    let energy = elastic_energy.add(&initial_strain_potential);
    if !energy.is_finite() {
        return Err(STATUS_NONFINITE);
    }

    // mechanicalJointGeneralizedJets: translational entries are constants, rotational entries
    // depend only on the nodal rotation of their end.
    let mut mechanical = [[0.0f64; DOF]; DOF];
    let mut mechanical_values = [0.0f64; DOF];
    for base in [0usize, 6] {
        mechanical_values[base..base + 3].copy_from_slice(&joint_force[base..base + 3]);
        let moment = &joint_force[base + 3..base + 6];
        if moment.iter().all(|value| *value == 0.0) {
            continue;
        }
        let pulled = mat_vec_constant(&pull_back_matrix(&nodal(base + 3)), moment);
        for k in 0..3 {
            mechanical_values[base + 3 + k] = pulled[k].v;
            for c in 0..3 {
                mechanical[base + 3 + k][base + 3 + c] = pulled[k].g[c];
            }
        }
    }
    let mechanical_zero = joint_force.iter().all(|value| *value == 0.0);

    for row in 0..DOF {
        out[OUT_RESISTING_FORCE + row] = energy.g[row] + mechanical_values[row];
        for column in 0..DOF {
            out[OUT_TANGENT + row * DOF + column] =
                0.5 * (energy.h[row][column] + energy.h[column][row]) + mechanical[row][column];
        }
    }
    out[OUT_SYMMETRY_ERROR] = if mechanical_zero {
        let mut raw = [0.0f64; DOF * DOF];
        for row in 0..DOF {
            raw[row * DOF..(row + 1) * DOF].copy_from_slice(&energy.h[row]);
        }
        symmetry_error(&raw)
    } else {
        symmetry_error(&out[OUT_TANGENT..OUT_TANGENT + DOF * DOF])
    };

    // Value-only recovery.
    let (rotation_i_values, rotation_j_values) = match &local_rotations {
        Some((rotation_i, rotation_j)) => (values(rotation_i), values(rotation_j)),
        None => ([Num::cst(0.0); 3], [Num::cst(0.0); 3]),
    };
    let push_i = push_forward_matrix(&rotation_i_values);
    let push_j = push_forward_matrix(&rotation_j_values);
    let internal_force: [Num; DOF] =
        std::array::from_fn(|index| local_force[index].add(&Num::cst(initial_strain[index])));
    let physical_elastic = physical_end_force(&local_force, &push_i, &push_j);
    let physical_internal = physical_end_force(&internal_force, &push_i, &push_j);
    let axes = [values(&e1), values(&e2), values(&e3)];
    let physical_mechanical =
        mechanical_face_force(input, &matrix_values(&rotation_i3), &matrix_values(&rotation_j3), &axes);
    let physical_total: [Num; DOF] =
        std::array::from_fn(|index| physical_internal[index].add(&physical_mechanical[index]));

    out[OUT_ENERGY] = energy.v;
    out[OUT_ELASTIC_ENERGY] = elastic_energy.v;
    out[OUT_INITIAL_STRAIN_POTENTIAL] = initial_strain_potential.v;
    out[OUT_CURRENT_LENGTH] = current_length.v;
    for index in 0..DOF {
        out[OUT_DEFORMATION + index] = deformation[index].map(|term| term.v).unwrap_or(0.0);
    }
    write_values(out, OUT_PHYSICAL_ELASTIC, &physical_elastic);
    write_values(out, OUT_PHYSICAL_INTERNAL, &physical_internal);
    write_values(out, OUT_PHYSICAL_MECHANICAL, &physical_mechanical);
    write_values(out, OUT_PHYSICAL_TOTAL, &physical_total);
    for (axis, vector) in axes.iter().enumerate() {
        write_values(out, OUT_AXES + axis * 3, vector);
    }
    if out[1..OUT_CORE_END].iter().any(|value| !value.is_finite()) {
        return Err(STATUS_NONFINITE);
    }
    Ok(())
}

/// First-order condensed record: `evaluateInternalJets` member response plus
/// `releasedGlobalInternalForceJets`, over 12 nodal and `count` internal rotation variables.
fn evaluate_condensed(input: &[f64], out: &mut [f64]) -> Result<(), u32> {
    let count = input[IN_INTERNAL_COUNT] as usize;
    if count == 0 || count > MAX_INTERNAL || input[IN_BEHAVIOR] != 0.0 {
        return Err(STATUS_INVALID_INPUT);
    }
    let reference_length = input[IN_REFERENCE_LENGTH];
    let reference_matrix: [f64; 9] = std::array::from_fn(|k| input[IN_REFERENCE_MATRIX + k]);
    let u = &input[IN_U..IN_U + DOF];
    let initial_strain = &input[IN_INITIAL_STRAIN_FORCE..IN_INITIAL_STRAIN_FORCE + DOF];
    let stiffness = &input[IN_LOCAL_STIFFNESS..IN_LOCAL_STIFFNESS + DOF * DOF];

    let q: [DualC; DOF] = std::array::from_fn(|index| DualC::var(u[index], index));
    let nodal_rotation = |base: usize| -> Vec3<DualC> { [q[base], q[base + 1], q[base + 2]] };
    let rotation_i = rotation_matrix(&nodal_rotation(3));
    let rotation_j = rotation_matrix(&nodal_rotation(9));
    let mut hinge_rotation = [[DualC::cst(0.0); 3]; 2];
    for internal in 0..count {
        let end = input[IN_INTERNAL_END + internal] as usize;
        let axis = input[IN_INTERNAL_AXIS + internal] as usize;
        if end > 1 || axis > 2 {
            return Err(STATUS_INVALID_INPUT);
        }
        hinge_rotation[end][axis] = DualC::var(input[IN_INTERNAL_VALUES + internal], DOF + internal);
    }
    let orientation_i = mat_mul(
        &mat_mul_constant_right(&rotation_i, &reference_matrix),
        &rotation_matrix(&hinge_rotation[0]),
    );
    let orientation_j = mat_mul(
        &mat_mul_constant_right(&rotation_j, &reference_matrix),
        &rotation_matrix(&hinge_rotation[1]),
    );

    let offset_i = mat_vec_constant(&rotation_i, &input[IN_OFFSET_I..IN_OFFSET_I + 3]);
    let offset_j = mat_vec_constant(&rotation_j, &input[IN_OFFSET_J..IN_OFFSET_J + 3]);
    let endpoint_i: Vec3<DualC> = std::array::from_fn(|k| q[k].add(&offset_i[k]));
    let endpoint_j: Vec3<DualC> = std::array::from_fn(|k| {
        DualC::cst(input[IN_REFERENCE_JOINT_J + k]).add(&q[6 + k]).add(&offset_j[k])
    });
    let chord: Vec3<DualC> = std::array::from_fn(|k| endpoint_j[k].sub(&endpoint_i[k]));
    let current_length = dot(&chord, &chord).sqrt();
    if !(current_length.v > input[IN_MINIMUM_LENGTH]) {
        return Err(STATUS_LENGTH_COLLAPSE);
    }
    let e1 = scale_vector(&chord, &current_length.recip());
    let (e2, e3, local_rotations) = current_frame(input, &e1, &orientation_i, &orientation_j)?;
    let (local_rotation_i, local_rotation_j) = local_rotations.ok_or(STATUS_INVALID_INPUT)?;

    let zero = DualC::cst(0.0);
    let deformation: [DualC; DOF] = [
        zero, zero, zero,
        local_rotation_i[0], local_rotation_i[1], local_rotation_i[2],
        current_length.sub(&DualC::cst(reference_length)), zero, zero,
        local_rotation_j[0], local_rotation_j[1], local_rotation_j[2],
    ];
    let local_force: [DualC; DOF] = std::array::from_fn(|row| {
        let mut force = DualC::cst(0.0);
        for column in 0..DOF {
            force.acc_scaled(&deformation[column], stiffness[row * DOF + column]);
        }
        force
    });
    let internal_force: [DualC; DOF] =
        std::array::from_fn(|index| local_force[index].add(&DualC::cst(initial_strain[index])));
    let push_i = push_forward_matrix(&local_rotation_i);
    let push_j = push_forward_matrix(&local_rotation_j);
    let mut physical_elastic = physical_end_force(&local_force, &push_i, &push_j);
    let mut physical_internal = physical_end_force(&internal_force, &push_i, &push_j);
    // Condensed ends recover shear from the current-length end moments.
    for force in [&mut physical_elastic, &mut physical_internal] {
        force[1] = force[5].add(&force[11]).div(&current_length);
        force[7] = force[1].scale(-1.0);
        force[2] = force[4].add(&force[10]).div(&current_length).scale(-1.0);
        force[8] = force[2].scale(-1.0);
    }
    let axes = [e1, e2, e3];
    let physical_mechanical = mechanical_face_force(input, &rotation_i, &rotation_j, &axes);
    let physical_total: [DualC; DOF] =
        std::array::from_fn(|index| physical_internal[index].add(&physical_mechanical[index]));
    let mut elastic_energy = DualC::cst(0.0);
    let mut initial_strain_potential = DualC::cst(0.0);
    for index in 0..DOF {
        elastic_energy.acc_scaled(&deformation[index].mul(&local_force[index]), 0.5);
        initial_strain_potential.acc_scaled(&deformation[index], initial_strain[index]);
    }
    let energy = elastic_energy.add(&initial_strain_potential);

    // releasedGlobalInternalForceJets.
    let mut force_global = [DualC::cst(0.0); DOF];
    for (base, rotation, offset_slot) in [(0usize, &rotation_i, IN_OFFSET_I), (6usize, &rotation_j, IN_OFFSET_J)] {
        let to_global = |local: &[DualC]| -> Vec3<DualC> {
            std::array::from_fn(|global_axis| {
                let mut sum = DualC::cst(0.0);
                for local_axis in 0..3 {
                    sum = sum.add(&axes[local_axis][global_axis].mul(&local[local_axis]));
                }
                sum
            })
        };
        let force = to_global(&physical_total[base..base + 3]);
        let moment_at_face = to_global(&physical_total[base + 3..base + 6]);
        let offset = mat_vec(rotation, &constants(&input[offset_slot..offset_slot + 3]));
        let lever = cross(&offset, &force);
        let moment_at_joint: Vec3<DualC> = std::array::from_fn(|k| moment_at_face[k].add(&lever[k]));
        let moment = mat_vec(&pull_back_matrix(&nodal_rotation(base + 3)), &moment_at_joint);
        force_global[base..base + 3].copy_from_slice(&force);
        force_global[base + 3..base + 6].copy_from_slice(&moment);
    }

    out[OUT_SYMMETRY_ERROR] = 0.0;
    out[OUT_ENERGY] = energy.v;
    out[OUT_ELASTIC_ENERGY] = elastic_energy.v;
    out[OUT_INITIAL_STRAIN_POTENTIAL] = initial_strain_potential.v;
    out[OUT_CURRENT_LENGTH] = current_length.v;
    write_values(out, OUT_DEFORMATION, &deformation);
    write_values(out, OUT_PHYSICAL_ELASTIC, &physical_elastic);
    write_values(out, OUT_PHYSICAL_INTERNAL, &physical_internal);
    write_values(out, OUT_PHYSICAL_MECHANICAL, &physical_mechanical);
    write_values(out, OUT_PHYSICAL_TOTAL, &physical_total);
    for (axis, vector) in axes.iter().enumerate() {
        write_values(out, OUT_AXES + axis * 3, vector);
    }
    for (offset, duals) in [(OUT_TOTAL_DUALS, &physical_total), (OUT_FORCE_DUALS, &force_global)] {
        for (row, dual) in duals.iter().enumerate() {
            let record = offset + row * DUAL_RECORD;
            out[record] = dual.v;
            out[record + 1..record + DUAL_RECORD].copy_from_slice(&dual.g);
        }
    }
    if out[1..OUT_STRIDE].iter().any(|value| !value.is_finite()) {
        return Err(STATUS_NONFINITE);
    }
    Ok(())
}

#[no_mangle]
pub extern "C" fn p11_element_abi_version() -> u32 {
    ELEMENT_ABI_VERSION
}

#[no_mangle]
pub extern "C" fn p11_corotational_input_stride() -> u32 {
    IN_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn p11_corotational_output_stride() -> u32 {
    OUT_STRIDE as u32
}

/// Returns a resident scratch buffer holding `capacity` input records followed by `capacity`
/// output records. The buffer only grows, so repeated calls with the same capacity are free.
#[no_mangle]
pub extern "C" fn p11_corotational_scratch(capacity: u32) -> u32 {
    let length = (capacity.max(1) as usize).saturating_mul(IN_STRIDE + OUT_STRIDE);
    let scratch = &mut state().scratch;
    if scratch.len() < length {
        scratch.resize(length, 0.0);
    }
    scratch.as_mut_ptr() as u32
}

/// Evaluates `count` corotational frame records. Each output record carries its own status in
/// slot 0 (0 = ok); the return value is the number of failed records.
///
/// # Safety
/// `inputs` and `outputs` must reference `count` aligned, non-overlapping records of
/// `IN_STRIDE` and `OUT_STRIDE` f64 values in this module's linear memory.
#[no_mangle]
pub unsafe extern "C" fn p11_corotational_eval_batch(
    count: u32,
    inputs: *const f64,
    outputs: *mut f64,
) -> u32 {
    if count == 0 {
        return 0;
    }
    if inputs.is_null() || outputs.is_null() {
        return count;
    }
    let count = count as usize;
    let inputs = slice::from_raw_parts(inputs, count * IN_STRIDE);
    let outputs = slice::from_raw_parts_mut(outputs, count * OUT_STRIDE);
    let mut failures = 0;
    for (input, output) in inputs.chunks_exact(IN_STRIDE).zip(outputs.chunks_exact_mut(OUT_STRIDE)) {
        state().fault = STATUS_OK;
        let result = if input.iter().any(|value| !value.is_finite()) {
            Err(STATUS_INVALID_INPUT)
        } else if input[IN_INTERNAL_COUNT] == 0.0 {
            evaluate_core(input, output)
        } else {
            evaluate_condensed(input, output)
        };
        let mut status = result.err().unwrap_or(STATUS_OK);
        if status == STATUS_OK && state().fault != STATUS_OK {
            status = state().fault;
        }
        output[OUT_STATUS] = status as f64;
        if status != STATUS_OK {
            failures += 1;
        }
    }
    failures
}
