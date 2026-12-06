//! P12 resident flat-shell kernel.
//!
//! Mirrors `qm6MembraneLocal`, `mitc4PlateLocal`, `embedMembrane24`, `embedPlate24`,
//! `recoverMembraneStress` and `recoverMitc4PlateResult` of
//! `src/solver/shell/shellElementMath.js` with stack-allocated fixed-size matrices. Every product
//! repeats the JS loop order (including the zero-skip of `multiply`) and every scalar expression
//! repeats the JS operand order, so the 24x24 stiffness matrices agree bit for bit with the
//! reference path. Values that JS derives through `Math.pow` (`thickness ** 3 / 12`) arrive
//! precomputed in the input record so no libm routine can diverge from V8.
//!
//! The local frame (`buildShellLocalFrame`) is built in JS and passed in; the kernel only
//! evaluates success paths. Any non-OK status sends the caller back to the JS builders, which
//! own the fail-closed reason codes.

use std::cell::UnsafeCell;
use std::slice;

const SHELL_ABI_VERSION: u32 = 1;

// Stiffness input record (f64 slots).
const IN_MODE: usize = 0; // 0 membrane (QM6), 1 plate (MITC4), 2 flat shell (QM6 + MITC4)
const IN_E: usize = 1;
const IN_NU_MEMBRANE: usize = 2;
const IN_NU_PLATE: usize = 3;
const IN_THICKNESS: usize = 4;
const IN_DRILLING_ALPHA: usize = 5;
const IN_SHEAR_FACTOR: usize = 6;
const IN_BENDING_SCALE: usize = 7; // thickness ** 3 / 12 evaluated in JS
const IN_CHARACTERISTIC_LENGTH: usize = 8;
const IN_E1: usize = 9;
const IN_E2: usize = 12;
const IN_NORMAL: usize = 15;
const IN_PROJECTED: usize = 18; // x, y, d per node
const IN_STRIDE: usize = 32;

// Stiffness output record (f64 slots).
const OUT_STATUS: usize = 0;
const OUT_SYMMETRY_ERROR: usize = 1;
const OUT_DRILLING_PENALTY_MODULUS: usize = 2;
const OUT_DRILLING_MAX_ABS: usize = 3;
const OUT_DRILLING_RATIO: usize = 4;
const OUT_MEMBRANE_SYMMETRY_ERROR: usize = 5; // flat shell only
const OUT_PLATE_SYMMETRY_ERROR: usize = 6; // flat shell only
const OUT_INTERNAL_OPERATOR: usize = 7; // 4x8 row-major, membrane and flat shell
const OUT_MATRIX: usize = 40; // 24x24 row-major
const OUT_MEMBRANE_MATRIX: usize = OUT_MATRIX + 576; // flat shell only
const OUT_PLATE_MATRIX: usize = OUT_MEMBRANE_MATRIX + 576; // flat shell only
const OUT_STRIDE: usize = OUT_PLATE_MATRIX + 576;

// Recovery input record (f64 slots).
const RIN_MODE: usize = 0; // 0 membrane stress, 1 plate moments
const RIN_E: usize = 1;
const RIN_NU: usize = 2;
const RIN_SHEAR_THICKNESS: usize = 3;
const RIN_SHEAR_FACTOR: usize = 4;
const RIN_BENDING_SCALE: usize = 5;
const RIN_XI: usize = 6;
const RIN_ETA: usize = 7;
const RIN_HAS_INTERNAL_OPERATOR: usize = 8;
const RIN_PROJECTED: usize = 9; // x, y per node
const RIN_DISPLACEMENT: usize = 17; // 8 membrane or 12 plate local values
const RIN_INTERNAL_OPERATOR: usize = 29; // 4x8 row-major
const RIN_STRIDE: usize = 64;

// Recovery output record (f64 slots).
const ROUT_STATUS: usize = 0;
const ROUT_VALUES: usize = 1;
const ROUT_STRIDE: usize = 12;

const STATUS_OK: u32 = 0;
const STATUS_INVALID_INPUT: u32 = 1;
const STATUS_JACOBIAN_NONPOSITIVE: u32 = 2;
const STATUS_CONDENSATION_FAILED: u32 = 3;
const STATUS_STIFFNESS_NONFINITE: u32 = 4;
const STATUS_STIFFNESS_DEGENERATE: u32 = 5;

struct KernelCell(UnsafeCell<KernelState>);

struct KernelState {
    scratch: Vec<f64>,
    recover_scratch: Vec<f64>,
}

// SAFETY: wasm32-unknown-unknown without atomics is single-threaded; exports never re-enter.
unsafe impl Sync for KernelCell {}

static STATE: KernelCell = KernelCell(UnsafeCell::new(KernelState {
    scratch: Vec::new(),
    recover_scratch: Vec::new(),
}));

fn state() -> &'static mut KernelState {
    // SAFETY: see `KernelCell`; each borrow lasts for a single field access.
    unsafe { &mut *STATE.0.get() }
}

type Mat<const R: usize, const C: usize> = [[f64; C]; R];
type Mat24 = Mat<24, 24>;

/// `multiply` of shellElementMath.js, including the skip of zero left-hand entries.
fn multiply<const R: usize, const K: usize, const C: usize>(a: &Mat<R, K>, b: &Mat<K, C>) -> Mat<R, C> {
    let mut out = [[0.0; C]; R];
    for i in 0..R {
        for k in 0..K {
            let value = a[i][k];
            if value == 0.0 {
                continue;
            }
            for j in 0..C {
                out[i][j] += value * b[k][j];
            }
        }
    }
    out
}

fn transpose<const R: usize, const C: usize>(a: &Mat<R, C>) -> Mat<C, R> {
    let mut out = [[0.0; R]; C];
    for i in 0..R {
        for j in 0..C {
            out[j][i] = a[i][j];
        }
    }
    out
}

/// `addProduct(target, left, D, right, scale)`: target += left^T (D right) * scale.
fn add_product<const S: usize, const N: usize, const M: usize>(
    target: &mut Mat<N, M>,
    left: &Mat<S, N>,
    d: &Mat<S, S>,
    right: &Mat<S, M>,
    scale: f64,
) {
    let value = multiply(&transpose(left), &multiply(d, right));
    for i in 0..N {
        for j in 0..M {
            target[i][j] += value[i][j] * scale;
        }
    }
}

/// `multiplyVector`: dense row reduction starting from zero, no zero skip.
fn multiply_vector<const R: usize, const C: usize>(a: &Mat<R, C>, vector: &[f64; C]) -> [f64; R] {
    let mut out = [0.0; R];
    for i in 0..R {
        let mut sum = 0.0;
        for j in 0..C {
            sum += a[i][j] * vector[j];
        }
        out[i] = sum;
    }
    out
}

/// `embed(local, T) = T^T (local T)`.
fn congruence<const N: usize>(local: &Mat<N, N>, transform: &Mat<N, 24>) -> Mat24 {
    multiply(&transpose(transform), &multiply(local, transform))
}

fn add_matrices<const R: usize, const C: usize>(a: &Mat<R, C>, b: &Mat<R, C>) -> Mat<R, C> {
    let mut out = [[0.0; C]; R];
    for i in 0..R {
        for j in 0..C {
            out[i][j] = a[i][j] + b[i][j];
        }
    }
    out
}

fn max_abs<const R: usize, const C: usize>(a: &Mat<R, C>) -> f64 {
    let mut max = 0.0f64;
    for row in a {
        for value in row {
            max = js_max(max, value.abs());
        }
    }
    max
}

/// `Math.max` for two operands (NaN-propagating).
fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else {
        b
    }
}

fn is_finite_matrix<const R: usize, const C: usize>(a: &Mat<R, C>) -> bool {
    a.iter().all(|row| row.iter().all(|value| value.is_finite()))
}

fn symmetry_error(a: &Mat24) -> f64 {
    let mut error = 0.0f64;
    for i in 0..24 {
        for j in 0..24 {
            error = js_max(error, (a[i][j] - a[j][i]).abs());
        }
    }
    error / js_max(1.0, max_abs(a))
}

fn dof_length_scaled_frobenius_norm24(matrix: &Mat24, characteristic_length: f64) -> f64 {
    let length = js_max(1e-12, if characteristic_length.is_nan() { 0.0 } else { characteristic_length });
    let mut sum_squares = 0.0;
    for row in 0..24 {
        let row_scale = if row % 6 < 3 { 1.0 } else { 1.0 / length };
        for column in 0..24 {
            let column_scale = if column % 6 < 3 { 1.0 } else { 1.0 / length };
            let value = matrix[row][column] * row_scale * column_scale;
            sum_squares += value * value;
        }
    }
    sum_squares.sqrt()
}

fn plane_stress_matrix(e: f64, nu: f64) -> Mat<3, 3> {
    let scale = e / (1.0 - nu * nu);
    [
        [scale, scale * nu, 0.0],
        [scale * nu, scale, 0.0],
        [0.0, 0.0, scale * (1.0 - nu) / 2.0],
    ]
}

fn plate_bending_matrix(e: f64, nu: f64, bending_scale: f64) -> Mat<3, 3> {
    let mut d = plane_stress_matrix(e, nu);
    for row in d.iter_mut() {
        for value in row.iter_mut() {
            *value *= bending_scale;
        }
    }
    d
}

fn transverse_shear_matrix(e: f64, nu: f64, thickness: f64, shear_factor: f64) -> Mat<2, 2> {
    let g = e / (2.0 * (1.0 + nu));
    let value = shear_factor * g * thickness;
    [[value, 0.0], [0.0, value]]
}

fn gauss() -> [f64; 2] {
    let root = 3.0f64.sqrt();
    [-1.0 / root, 1.0 / root]
}

struct Geometry {
    x: [f64; 4],
    y: [f64; 4],
    d: [f64; 4],
    e1: [f64; 3],
    e2: [f64; 3],
    normal: [f64; 3],
    characteristic_length: f64,
}

impl Geometry {
    fn read(input: &[f64]) -> Self {
        let vector = |offset: usize| [input[offset], input[offset + 1], input[offset + 2]];
        let mut geometry = Geometry {
            x: [0.0; 4],
            y: [0.0; 4],
            d: [0.0; 4],
            e1: vector(IN_E1),
            e2: vector(IN_E2),
            normal: vector(IN_NORMAL),
            characteristic_length: input[IN_CHARACTERISTIC_LENGTH],
        };
        for node in 0..4 {
            geometry.x[node] = input[IN_PROJECTED + node * 3];
            geometry.y[node] = input[IN_PROJECTED + node * 3 + 1];
            geometry.d[node] = input[IN_PROJECTED + node * 3 + 2];
        }
        geometry
    }
}

struct Shape {
    n: [f64; 4],
    dndx: [f64; 4],
    dndy: [f64; 4],
    dndxi: [f64; 4],
    dndeta: [f64; 4],
    det_j: f64,
    inverse_jacobian: Mat<2, 2>,
}

fn q4_shape(x: &[f64; 4], y: &[f64; 4], xi: f64, eta: f64) -> Result<Shape, u32> {
    let n = [
        (1.0 - xi) * (1.0 - eta) / 4.0,
        (1.0 + xi) * (1.0 - eta) / 4.0,
        (1.0 + xi) * (1.0 + eta) / 4.0,
        (1.0 - xi) * (1.0 + eta) / 4.0,
    ];
    let dndxi = [-(1.0 - eta) / 4.0, (1.0 - eta) / 4.0, (1.0 + eta) / 4.0, -(1.0 + eta) / 4.0];
    let dndeta = [-(1.0 - xi) / 4.0, -(1.0 + xi) / 4.0, (1.0 + xi) / 4.0, (1.0 - xi) / 4.0];
    let mut j = [[0.0f64; 2]; 2];
    for i in 0..4 {
        j[0][0] += dndxi[i] * x[i];
        j[0][1] += dndxi[i] * y[i];
        j[1][0] += dndeta[i] * x[i];
        j[1][1] += dndeta[i] * y[i];
    }
    let det_j = j[0][0] * j[1][1] - j[0][1] * j[1][0];
    if !(det_j > 1e-14) {
        return Err(STATUS_JACOBIAN_NONPOSITIVE);
    }
    let inverse_jacobian = [
        [j[1][1] / det_j, -j[0][1] / det_j],
        [-j[1][0] / det_j, j[0][0] / det_j],
    ];
    let mut dndx = [0.0; 4];
    let mut dndy = [0.0; 4];
    for i in 0..4 {
        dndx[i] = inverse_jacobian[0][0] * dndxi[i] + inverse_jacobian[0][1] * dndeta[i];
        dndy[i] = inverse_jacobian[1][0] * dndxi[i] + inverse_jacobian[1][1] * dndeta[i];
    }
    Ok(Shape { n, dndx, dndy, dndxi, dndeta, det_j, inverse_jacobian })
}

fn corner_jacobians(x: &[f64; 4], y: &[f64; 4]) -> Result<(), u32> {
    for (xi, eta) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
        q4_shape(x, y, xi, eta)?;
    }
    Ok(())
}

fn membrane_b(shape: &Shape) -> Mat<3, 8> {
    let mut b = [[0.0; 8]; 3];
    for i in 0..4 {
        b[0][i * 2] = shape.dndx[i];
        b[1][i * 2 + 1] = shape.dndy[i];
        b[2][i * 2] = shape.dndy[i];
        b[2][i * 2 + 1] = shape.dndx[i];
    }
    b
}

fn incompatible_b(inverse_jacobian: &Mat<2, 2>, xi: f64, eta: f64, scale: f64) -> Mat<3, 4> {
    let natural = [[-2.0 * xi, 0.0], [0.0, -2.0 * eta]];
    let mut gradients = [[0.0; 2]; 2];
    for (gradient, [a, b]) in gradients.iter_mut().zip(natural) {
        gradient[0] = inverse_jacobian[0][0] * a + inverse_jacobian[0][1] * b;
        gradient[1] = inverse_jacobian[1][0] * a + inverse_jacobian[1][1] * b;
    }
    let mut out = [[0.0; 4]; 3];
    for i in 0..2 {
        out[0][i] = gradients[i][0];
        out[2][i] = gradients[i][1];
        out[1][i + 2] = gradients[i][1];
        out[2][i + 2] = gradients[i][0];
    }
    for row in out.iter_mut() {
        for value in row.iter_mut() {
            *value *= scale;
        }
    }
    out
}

/// Gauss-Jordan inverse with partial pivoting (`invert` of shellElementMath.js).
fn invert4(a: &Mat<4, 4>) -> Option<Mat<4, 4>> {
    let mut augmented = [[0.0f64; 8]; 4];
    for i in 0..4 {
        augmented[i][..4].copy_from_slice(&a[i]);
        augmented[i][4 + i] = 1.0;
    }
    for col in 0..4 {
        let mut pivot = col;
        for row in col + 1..4 {
            if augmented[row][col].abs() > augmented[pivot][col].abs() {
                pivot = row;
            }
        }
        if augmented[pivot][col].abs() < 1e-14 {
            return None;
        }
        augmented.swap(col, pivot);
        let divisor = augmented[col][col];
        for j in 0..8 {
            augmented[col][j] /= divisor;
        }
        for row in 0..4 {
            if row != col {
                let factor = augmented[row][col];
                for j in 0..8 {
                    augmented[row][j] -= factor * augmented[col][j];
                }
            }
        }
    }
    let mut out = [[0.0; 4]; 4];
    for i in 0..4 {
        out[i].copy_from_slice(&augmented[i][4..]);
    }
    Some(out)
}

struct MembraneLocal {
    matrix: Mat<8, 8>,
    internal_operator: Mat<4, 8>,
}

fn qm6_membrane_local(g: &Geometry, e: f64, nu: f64, thickness: f64) -> Result<MembraneLocal, u32> {
    let d = plane_stress_matrix(e, nu);
    let mut kuu = [[0.0; 8]; 8];
    let mut kua = [[0.0; 4]; 8];
    let mut kaa = [[0.0; 4]; 4];
    let center = q4_shape(&g.x, &g.y, 0.0, 0.0)?;
    corner_jacobians(&g.x, &g.y)?;
    let points = gauss();
    for xi in points {
        for eta in points {
            let shape = q4_shape(&g.x, &g.y, xi, eta)?;
            let b = membrane_b(&shape);
            let ba = incompatible_b(&center.inverse_jacobian, xi, eta, center.det_j / shape.det_j);
            add_product(&mut kuu, &b, &d, &b, thickness * shape.det_j);
            add_product(&mut kua, &b, &d, &ba, thickness * shape.det_j);
            add_product(&mut kaa, &ba, &d, &ba, thickness * shape.det_j);
        }
    }
    let inverse = invert4(&kaa).ok_or(STATUS_CONDENSATION_FAILED)?;
    let kua_t = transpose(&kua);
    let correction = multiply(&multiply(&kua, &inverse), &kua_t);
    let mut internal_operator = multiply(&inverse, &kua_t);
    for row in internal_operator.iter_mut() {
        for value in row.iter_mut() {
            *value *= -1.0;
        }
    }
    let mut matrix = [[0.0; 8]; 8];
    for i in 0..8 {
        for j in 0..8 {
            matrix[i][j] = kuu[i][j] - correction[i][j];
        }
    }
    Ok(MembraneLocal { matrix, internal_operator })
}

struct MembraneEmbedded {
    matrix: Mat24,
    penalty_modulus: f64,
    drilling_max_abs: f64,
    drilling_ratio: f64,
}

fn embed_membrane24(
    local: &Mat<8, 8>,
    g: &Geometry,
    drilling_alpha: f64,
    e: f64,
    nu: f64,
    thickness: f64,
) -> Result<MembraneEmbedded, u32> {
    let mut t = [[0.0; 24]; 8];
    let mut drilling_transform = [[0.0; 24]; 12];
    for node in 0..4 {
        // Number(frame.projected[node].d || 0): -0 and NaN collapse to +0.
        let offset = if g.d[node] == 0.0 || g.d[node].is_nan() { 0.0 } else { g.d[node] };
        for axis in 0..3 {
            t[node * 2][node * 6 + axis] = g.e1[axis];
            t[node * 2 + 1][node * 6 + axis] = g.e2[axis];
            t[node * 2][node * 6 + 3 + axis] = -offset * g.e2[axis];
            t[node * 2 + 1][node * 6 + 3 + axis] = offset * g.e1[axis];

            drilling_transform[node * 3][node * 6 + axis] = g.e1[axis];
            drilling_transform[node * 3 + 1][node * 6 + axis] = g.e2[axis];
            drilling_transform[node * 3][node * 6 + 3 + axis] = -offset * g.e2[axis];
            drilling_transform[node * 3 + 1][node * 6 + 3 + axis] = offset * g.e1[axis];
            drilling_transform[node * 3 + 2][node * 6 + 3 + axis] = g.normal[axis];
        }
    }
    let membrane_matrix = congruence(local, &t);
    let shear_membrane_stiffness = if e.is_finite() && e > 0.0
        && nu.is_finite() && nu > -1.0
        && thickness.is_finite() && thickness > 0.0
    {
        e * thickness / (2.0 * (1.0 + nu))
    } else {
        js_max(1.0, max_abs(local))
    };
    let alpha = if drilling_alpha.is_finite() && drilling_alpha > 0.0 { drilling_alpha } else { 1e-5 };
    let penalty_modulus = alpha * shear_membrane_stiffness;
    let penalty = [[penalty_modulus]];
    let mut local_drilling = [[0.0; 12]; 12];
    let points = gauss();
    for xi in points {
        for eta in points {
            let shape = q4_shape(&g.x, &g.y, xi, eta)?;
            let mut b = [[0.0; 12]; 1];
            for node in 0..4 {
                b[0][node * 3] = 0.5 * shape.dndy[node];
                b[0][node * 3 + 1] = -0.5 * shape.dndx[node];
                b[0][node * 3 + 2] = shape.n[node];
            }
            add_product(&mut local_drilling, &b, &penalty, &b, shape.det_j);
        }
    }
    let drilling_matrix = congruence(&local_drilling, &drilling_transform);
    let matrix = add_matrices(&membrane_matrix, &drilling_matrix);
    let membrane_scale = dof_length_scaled_frobenius_norm24(&membrane_matrix, g.characteristic_length);
    let drilling_scale = dof_length_scaled_frobenius_norm24(&drilling_matrix, g.characteristic_length);
    if !is_finite_matrix(&matrix) || !membrane_scale.is_finite() || !drilling_scale.is_finite() {
        return Err(STATUS_STIFFNESS_NONFINITE);
    }
    if !(membrane_scale > 0.0) {
        return Err(STATUS_STIFFNESS_DEGENERATE);
    }
    Ok(MembraneEmbedded {
        matrix,
        penalty_modulus,
        drilling_max_abs: max_abs(&drilling_matrix),
        drilling_ratio: drilling_scale / membrane_scale,
    })
}

fn mitc4_bending_b(shape: &Shape) -> Mat<3, 12> {
    let mut b = [[0.0; 12]; 3];
    for i in 0..4 {
        b[0][i * 3 + 2] = shape.dndx[i];
        b[1][i * 3 + 1] = -shape.dndy[i];
        b[2][i * 3 + 1] = -shape.dndx[i];
        b[2][i * 3 + 2] = shape.dndy[i];
    }
    b
}

/// Covariant transverse-shear rows sampled at the four MITC4 tying points.
struct TyingRows {
    bottom: [f64; 12],
    top: [f64; 12],
    left: [f64; 12],
    right: [f64; 12],
}

fn covariant_shear_row(shape: &Shape, x: &[f64; 4], y: &[f64; 4], along_xi: bool) -> [f64; 12] {
    let natural = if along_xi { &shape.dndxi } else { &shape.dndeta };
    let mut dx = 0.0;
    let mut dy = 0.0;
    for i in 0..4 {
        dx += natural[i] * x[i];
        dy += natural[i] * y[i];
    }
    let mut row = [0.0; 12];
    for i in 0..4 {
        row[i * 3] = natural[i];
        row[i * 3 + 1] = -dy * shape.n[i];
        row[i * 3 + 2] = dx * shape.n[i];
    }
    row
}

fn tying_rows(x: &[f64; 4], y: &[f64; 4]) -> Result<TyingRows, u32> {
    let xi_bottom = q4_shape(x, y, 0.0, -1.0)?;
    let xi_top = q4_shape(x, y, 0.0, 1.0)?;
    let eta_left = q4_shape(x, y, -1.0, 0.0)?;
    let eta_right = q4_shape(x, y, 1.0, 0.0)?;
    Ok(TyingRows {
        bottom: covariant_shear_row(&xi_bottom, x, y, true),
        top: covariant_shear_row(&xi_top, x, y, true),
        left: covariant_shear_row(&eta_left, x, y, false),
        right: covariant_shear_row(&eta_right, x, y, false),
    })
}

fn mitc4_shear_b(tying: &TyingRows, shape: &Shape, xi: f64, eta: f64) -> Mat<2, 12> {
    let mut covariant = [[0.0; 12]; 2];
    for column in 0..12 {
        covariant[0][column] = (1.0 - eta) * tying.bottom[column] / 2.0 + (1.0 + eta) * tying.top[column] / 2.0;
        covariant[1][column] = (1.0 - xi) * tying.left[column] / 2.0 + (1.0 + xi) * tying.right[column] / 2.0;
    }
    multiply(&shape.inverse_jacobian, &covariant)
}

fn mitc4_plate_local(
    g: &Geometry,
    e: f64,
    nu: f64,
    thickness: f64,
    shear_factor: f64,
    bending_scale: f64,
) -> Result<Mat<12, 12>, u32> {
    let db = plate_bending_matrix(e, nu, bending_scale);
    let ds = transverse_shear_matrix(e, nu, thickness, shear_factor);
    let mut bending = [[0.0; 12]; 12];
    let mut shear = [[0.0; 12]; 12];
    corner_jacobians(&g.x, &g.y)?;
    let points = gauss();
    for xi in points {
        for eta in points {
            let shape = q4_shape(&g.x, &g.y, xi, eta)?;
            let bb = mitc4_bending_b(&shape);
            let tying = tying_rows(&g.x, &g.y)?;
            let bs = mitc4_shear_b(&tying, &shape, xi, eta);
            add_product(&mut bending, &bb, &db, &bb, shape.det_j);
            add_product(&mut shear, &bs, &ds, &bs, shape.det_j);
        }
    }
    Ok(add_matrices(&bending, &shear))
}

fn embed_plate24(local: &Mat<12, 12>, g: &Geometry) -> Mat24 {
    let mut t = [[0.0; 24]; 12];
    for node in 0..4 {
        for axis in 0..3 {
            t[node * 3][node * 6 + axis] = g.normal[axis];
            t[node * 3 + 1][node * 6 + 3 + axis] = g.e1[axis];
            t[node * 3 + 2][node * 6 + 3 + axis] = g.e2[axis];
        }
    }
    congruence(local, &t)
}

fn write_matrix(out: &mut [f64], matrix: &Mat24) {
    for (row, target) in matrix.iter().zip(out.chunks_exact_mut(24)) {
        target.copy_from_slice(row);
    }
}

fn evaluate_membrane(input: &[f64], g: &Geometry, out: &mut [f64]) -> Result<Mat24, u32> {
    let e = input[IN_E];
    let nu = input[IN_NU_MEMBRANE];
    let thickness = input[IN_THICKNESS];
    let local = qm6_membrane_local(g, e, nu, thickness)?;
    let embedded = embed_membrane24(&local.matrix, g, input[IN_DRILLING_ALPHA], e, nu, thickness)?;
    out[OUT_DRILLING_PENALTY_MODULUS] = embedded.penalty_modulus;
    out[OUT_DRILLING_MAX_ABS] = embedded.drilling_max_abs;
    out[OUT_DRILLING_RATIO] = embedded.drilling_ratio;
    for (row, target) in local
        .internal_operator
        .iter()
        .zip(out[OUT_INTERNAL_OPERATOR..OUT_MATRIX].chunks_exact_mut(8))
    {
        target.copy_from_slice(row);
    }
    Ok(embedded.matrix)
}

fn evaluate_plate(input: &[f64], g: &Geometry) -> Result<Mat24, u32> {
    let local = mitc4_plate_local(
        g,
        input[IN_E],
        input[IN_NU_PLATE],
        input[IN_THICKNESS],
        input[IN_SHEAR_FACTOR],
        input[IN_BENDING_SCALE],
    )?;
    let embedded = embed_plate24(&local, g);
    if !is_finite_matrix(&local) || !is_finite_matrix(&embedded) {
        return Err(STATUS_STIFFNESS_NONFINITE);
    }
    Ok(embedded)
}

fn evaluate_record(input: &[f64], out: &mut [f64]) -> Result<(), u32> {
    if input.iter().any(|value| !value.is_finite()) {
        return Err(STATUS_INVALID_INPUT);
    }
    // Slots a mode does not write must not carry values from an earlier record.
    out[1..OUT_MATRIX].fill(0.0);
    let g = Geometry::read(input);
    let mode = input[IN_MODE];
    let matrix = if mode == 0.0 {
        evaluate_membrane(input, &g, out)?
    } else if mode == 1.0 {
        evaluate_plate(input, &g)?
    } else if mode == 2.0 {
        let membrane = evaluate_membrane(input, &g, out)?;
        let plate = evaluate_plate(input, &g)?;
        out[OUT_MEMBRANE_SYMMETRY_ERROR] = symmetry_error(&membrane);
        out[OUT_PLATE_SYMMETRY_ERROR] = symmetry_error(&plate);
        write_matrix(&mut out[OUT_MEMBRANE_MATRIX..OUT_PLATE_MATRIX], &membrane);
        write_matrix(&mut out[OUT_PLATE_MATRIX..OUT_STRIDE], &plate);
        add_matrices(&membrane, &plate)
    } else {
        return Err(STATUS_INVALID_INPUT);
    };
    out[OUT_SYMMETRY_ERROR] = symmetry_error(&matrix);
    write_matrix(&mut out[OUT_MATRIX..OUT_MEMBRANE_MATRIX], &matrix);
    if !is_finite_matrix(&matrix) || out[1..OUT_MATRIX].iter().any(|value| !value.is_finite()) {
        return Err(STATUS_STIFFNESS_NONFINITE);
    }
    Ok(())
}

fn recover_membrane(input: &[f64], x: &[f64; 4], y: &[f64; 4], out: &mut [f64]) -> Result<(), u32> {
    let xi = input[RIN_XI];
    let eta = input[RIN_ETA];
    let shape = q4_shape(x, y, xi, eta)?;
    let mut displacement = [0.0; 8];
    displacement.copy_from_slice(&input[RIN_DISPLACEMENT..RIN_DISPLACEMENT + 8]);
    let mut strain = multiply_vector(&membrane_b(&shape), &displacement);
    let mut parameters = [0.0; 4];
    if input[RIN_HAS_INTERNAL_OPERATOR] != 0.0 {
        let center = q4_shape(x, y, 0.0, 0.0)?;
        let mut operator = [[0.0; 8]; 4];
        for (row, source) in operator.iter_mut().zip(input[RIN_INTERNAL_OPERATOR..RIN_INTERNAL_OPERATOR + 32].chunks_exact(8)) {
            row.copy_from_slice(source);
        }
        parameters = multiply_vector(&operator, &displacement);
        let enhanced = multiply_vector(
            &incompatible_b(&center.inverse_jacobian, xi, eta, center.det_j / shape.det_j),
            &parameters,
        );
        for component in 0..3 {
            strain[component] += enhanced[component];
        }
    }
    let stress = multiply_vector(&plane_stress_matrix(input[RIN_E], input[RIN_NU]), &strain);
    let values = &mut out[ROUT_VALUES..];
    values[..3].copy_from_slice(&strain);
    values[3..6].copy_from_slice(&stress);
    values[6..10].copy_from_slice(&parameters);
    Ok(())
}

fn recover_plate(input: &[f64], x: &[f64; 4], y: &[f64; 4], out: &mut [f64]) -> Result<(), u32> {
    let xi = input[RIN_XI];
    let eta = input[RIN_ETA];
    let shape = q4_shape(x, y, xi, eta)?;
    let tying = tying_rows(x, y)?;
    let mut displacement = [0.0; 12];
    displacement.copy_from_slice(&input[RIN_DISPLACEMENT..RIN_DISPLACEMENT + 12]);
    let curvature = multiply_vector(&mitc4_bending_b(&shape), &displacement);
    let shear_strain = multiply_vector(&mitc4_shear_b(&tying, &shape, xi, eta), &displacement);
    let e = input[RIN_E];
    let nu = input[RIN_NU];
    let moment = multiply_vector(&plate_bending_matrix(e, nu, input[RIN_BENDING_SCALE]), &curvature);
    let shear = multiply_vector(
        &transverse_shear_matrix(e, nu, input[RIN_SHEAR_THICKNESS], input[RIN_SHEAR_FACTOR]),
        &shear_strain,
    );
    let values = &mut out[ROUT_VALUES..];
    values[..3].copy_from_slice(&curvature);
    values[3..6].copy_from_slice(&moment);
    values[6..8].copy_from_slice(&shear_strain);
    values[8..10].copy_from_slice(&shear);
    Ok(())
}

fn recover_record(input: &[f64], out: &mut [f64]) -> Result<(), u32> {
    if input.iter().any(|value| !value.is_finite()) {
        return Err(STATUS_INVALID_INPUT);
    }
    out[ROUT_VALUES..ROUT_STRIDE].fill(0.0);
    let mut x = [0.0; 4];
    let mut y = [0.0; 4];
    for node in 0..4 {
        x[node] = input[RIN_PROJECTED + node * 2];
        y[node] = input[RIN_PROJECTED + node * 2 + 1];
    }
    let mode = input[RIN_MODE];
    if mode == 0.0 {
        recover_membrane(input, &x, &y, out)?;
    } else if mode == 1.0 {
        recover_plate(input, &x, &y, out)?;
    } else {
        return Err(STATUS_INVALID_INPUT);
    }
    if out[ROUT_VALUES..ROUT_STRIDE].iter().any(|value| !value.is_finite()) {
        return Err(STATUS_STIFFNESS_NONFINITE);
    }
    Ok(())
}

fn grow(scratch: &mut Vec<f64>, capacity: u32, record: usize) -> u32 {
    let length = (capacity.max(1) as usize).saturating_mul(record);
    if scratch.len() < length {
        scratch.resize(length, 0.0);
    }
    scratch.as_mut_ptr() as u32
}

#[no_mangle]
pub extern "C" fn p12_shell_abi_version() -> u32 {
    SHELL_ABI_VERSION
}

#[no_mangle]
pub extern "C" fn p12_shell_input_stride() -> u32 {
    IN_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn p12_shell_output_stride() -> u32 {
    OUT_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn p12_shell_recover_input_stride() -> u32 {
    RIN_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn p12_shell_recover_output_stride() -> u32 {
    ROUT_STRIDE as u32
}

/// Returns a resident scratch buffer holding `capacity` stiffness input records followed by
/// `capacity` output records. The buffer only grows, so repeated calls with the same capacity
/// are free.
#[no_mangle]
pub extern "C" fn p12_shell_scratch(capacity: u32) -> u32 {
    grow(&mut state().scratch, capacity, IN_STRIDE + OUT_STRIDE)
}

/// Resident scratch for `capacity` recovery input records followed by their output records.
#[no_mangle]
pub extern "C" fn p12_shell_recover_scratch(capacity: u32) -> u32 {
    grow(&mut state().recover_scratch, capacity, RIN_STRIDE + ROUT_STRIDE)
}

/// Evaluates `count` shell stiffness records. Each output record carries its own status in slot
/// 0 (0 = ok); the return value is the number of failed records.
///
/// # Safety
/// `inputs` and `outputs` must reference `count` aligned, non-overlapping records of
/// `IN_STRIDE` and `OUT_STRIDE` f64 values in this module's linear memory.
#[no_mangle]
pub unsafe extern "C" fn p12_shell_eval_batch(count: u32, inputs: *const f64, outputs: *mut f64) -> u32 {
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
        let status = evaluate_record(input, output).err().unwrap_or(STATUS_OK);
        output[OUT_STATUS] = status as f64;
        if status != STATUS_OK {
            failures += 1;
        }
    }
    failures
}

/// Recovers membrane stresses or plate moments/shears for `count` records at the requested
/// natural coordinates. Statuses follow `p12_shell_eval_batch`.
///
/// # Safety
/// `inputs` and `outputs` must reference `count` aligned, non-overlapping records of
/// `RIN_STRIDE` and `ROUT_STRIDE` f64 values in this module's linear memory.
#[no_mangle]
pub unsafe extern "C" fn p12_shell_recover_stress_batch(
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
    let inputs = slice::from_raw_parts(inputs, count * RIN_STRIDE);
    let outputs = slice::from_raw_parts_mut(outputs, count * ROUT_STRIDE);
    let mut failures = 0;
    for (input, output) in inputs.chunks_exact(RIN_STRIDE).zip(outputs.chunks_exact_mut(ROUT_STRIDE)) {
        let status = recover_record(input, output).err().unwrap_or(STATUS_OK);
        output[ROUT_STATUS] = status as f64;
        if status != STATUS_OK {
            failures += 1;
        }
    }
    failures
}
