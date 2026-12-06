//! Phase 10 persistent-handle ABI: symbolic analysis (canonical CSR, in-house ordering,
//! elimination tree, column counts) and numeric factors (sparse up-looking LDLᵀ for SPD,
//! retained partial-pivot LU for general matrices) live in a WASM-owned handle table so
//! repeated solves and same-pattern refactorizations skip pattern upload and ordering.

use std::cell::UnsafeCell;
use std::collections::BTreeMap;
use std::mem::align_of;
use std::rc::Rc;
use std::slice;

use crate::ordering::{minimum_degree, symmetric_graph};
use crate::{
    finish_residual, lu_factor, lu_solve, matrix_infinity_norm, stable_norm, validate_csr,
    write_diagnostics, Diagnostics, LuFactor, LuTerminal, DIAGNOSTICS_LEN, MATRIX_CLASS_GENERAL,
    MATRIX_CLASS_SPD, STATUS_INVALID_CSR, STATUS_INVALID_DIMENSIONS, STATUS_INVALID_OPTIONS,
    STATUS_NONFINITE_INPUT, STATUS_NONFINITE_SOLUTION, STATUS_NON_POSITIVE_CURVATURE, STATUS_OK,
    STATUS_RESIDUAL_TOLERANCE, STATUS_SINGULAR_PIVOT,
};

const P10_ABI_VERSION: u32 = 3;
const STATUS_NOT_SYMMETRIC: u32 = 10;
const STATUS_INVALID_HANDLE: u32 = 11;
const ORDERING_IDENTITY: u32 = 0;
const ORDERING_MINIMUM_DEGREE: u32 = 1;
const SYMMETRY_TOLERANCE: f64 = 1e-10;
const NONE: u32 = u32::MAX;

struct SymbolicAnalysis {
    dimension: usize,
    nonzeros: usize,
    row_pointer: Vec<u32>,
    column_index: Vec<u32>,
    /// Offset of the transposed entry for each CSR offset, or `NONE`.
    mirror: Vec<u32>,
    /// `permutation[new] = old`.
    permutation: Vec<u32>,
    /// Permuted upper triangle in CSC: column k holds rows i <= k with source CSR offsets.
    upper_pointer: Vec<usize>,
    upper_row: Vec<u32>,
    upper_source: Vec<u32>,
    parent: Vec<u32>,
    /// Column pointers of the strictly lower factor L (from etree column counts).
    l_pointer: Vec<usize>,
    /// Symmetrically permuted full CSR (for retained LU) with source CSR offsets.
    permuted_pointer: Vec<u32>,
    permuted_index: Vec<u32>,
    permuted_source: Vec<u32>,
}

enum Factorization {
    Ldlt {
        l_index: Vec<u32>,
        l_value: Vec<f64>,
        diagonal: Vec<f64>,
    },
    Lu {
        factor: LuFactor,
        permuted_values: Vec<f64>,
    },
}

struct NumericFactor {
    symbolic: Rc<SymbolicAnalysis>,
    matrix_class: u32,
    values: Vec<f64>,
    matrix_norm: f64,
    pivot_min: f64,
    pivot_max: f64,
    factor_nonzeros: usize,
    fill_in_count: usize,
    /// `None` after a failed refactor: the handle stays allocated but solves fail closed.
    factorization: Option<Factorization>,
    failure_status: u32,
}

enum Slot {
    Symbolic(Rc<SymbolicAnalysis>),
    Numeric(NumericFactor),
}

struct Registry {
    next: u32,
    slots: BTreeMap<u32, Slot>,
}

struct RegistryCell(UnsafeCell<Registry>);

// SAFETY: wasm32-unknown-unknown without atomics is single-threaded; exports never re-enter.
unsafe impl Sync for RegistryCell {}

static REGISTRY: RegistryCell = RegistryCell(UnsafeCell::new(Registry {
    next: 1,
    slots: BTreeMap::new(),
}));

fn registry() -> &'static mut Registry {
    // SAFETY: see `RegistryCell`; each export holds this borrow only for its own duration.
    unsafe { &mut *REGISTRY.0.get() }
}

fn insert(slot: Slot) -> u32 {
    let registry = registry();
    // Handles are never reused, so a stale or double-freed handle can never alias a new object.
    if registry.next == NONE {
        return 0;
    }
    let handle = registry.next;
    registry.next += 1;
    registry.slots.insert(handle, slot);
    handle
}

#[no_mangle]
pub extern "C" fn p10_solver_abi_version() -> u32 {
    P10_ABI_VERSION
}

#[no_mangle]
pub extern "C" fn p10_solver_capabilities() -> u32 {
    // Bit 0: persistent symbolic, bit 1: sparse LDLT, bit 2: LU factor reuse,
    // bit 3: numeric refactor, bit 4: in-house ordering.
    0b1_1111
}

#[no_mangle]
/// Validates a canonical CSR pattern, computes the ordering, elimination tree and column counts,
/// and stores them under a new symbolic handle. Returns 0 on failure.
///
/// # Safety
///
/// `row_pointer` must cover `dimension + 1` u32 values and `column_index` `nonzeros` u32 values.
/// `diagnostics_output` is optional (null) or covers `p8_diagnostics_len()` f64 values.
pub unsafe extern "C" fn p10_symbolic_create(
    dimension: u32,
    nonzeros: u32,
    row_pointer: *const u32,
    column_index: *const u32,
    ordering_kind: u32,
    diagnostics_output: *mut f64,
) -> u32 {
    let mut diagnostics = Diagnostics::new();
    let result = unsafe {
        symbolic_create(
            dimension as usize,
            nonzeros as usize,
            row_pointer,
            column_index,
            ordering_kind,
        )
    };
    let handle = match result {
        Ok(symbolic) => {
            diagnostics.status = STATUS_OK;
            diagnostics.finite = true;
            diagnostics.factor_nonzeros = symbolic.l_pointer[symbolic.dimension] + symbolic.dimension;
            diagnostics.fill_in_count = diagnostics
                .factor_nonzeros
                .saturating_sub(symbolic.upper_row.len());
            let handle = insert(Slot::Symbolic(Rc::new(symbolic)));
            if handle == 0 {
                diagnostics.status = STATUS_INVALID_OPTIONS;
            }
            handle
        }
        Err(status) => {
            diagnostics.status = status;
            0
        }
    };
    unsafe { write_optional_diagnostics(diagnostics_output, &diagnostics) };
    handle
}

unsafe fn symbolic_create(
    dimension: usize,
    nonzeros: usize,
    row_pointer: *const u32,
    column_index: *const u32,
    ordering_kind: u32,
) -> Result<SymbolicAnalysis, u32> {
    if dimension == 0 || dimension >= NONE as usize || nonzeros >= NONE as usize {
        return Err(STATUS_INVALID_DIMENSIONS);
    }
    if ordering_kind != ORDERING_IDENTITY && ordering_kind != ORDERING_MINIMUM_DEGREE {
        return Err(STATUS_INVALID_OPTIONS);
    }
    if row_pointer.is_null()
        || column_index.is_null()
        || !(row_pointer as usize).is_multiple_of(align_of::<u32>())
        || !(column_index as usize).is_multiple_of(align_of::<u32>())
    {
        return Err(STATUS_INVALID_CSR);
    }
    let row_pointer = unsafe { slice::from_raw_parts(row_pointer, dimension + 1) };
    let column_index = unsafe { slice::from_raw_parts(column_index, nonzeros) };
    if !validate_csr(dimension, nonzeros, row_pointer, column_index) {
        return Err(STATUS_INVALID_CSR);
    }

    let mut mirror = vec![NONE; nonzeros];
    for row in 0..dimension {
        for offset in row_pointer[row] as usize..row_pointer[row + 1] as usize {
            let column = column_index[offset] as usize;
            let start = row_pointer[column] as usize;
            let end = row_pointer[column + 1] as usize;
            if let Ok(found) = column_index[start..end].binary_search(&(row as u32)) {
                mirror[offset] = (start + found) as u32;
            }
        }
    }

    let permutation: Vec<u32> = if ordering_kind == ORDERING_IDENTITY {
        (0..dimension as u32).collect()
    } else {
        let graph = symmetric_graph(dimension, row_pointer, column_index)
            .ok_or(STATUS_INVALID_DIMENSIONS)?;
        minimum_degree(&graph, dimension)
    };
    if permutation.len() != dimension {
        return Err(STATUS_INVALID_OPTIONS);
    }
    let mut inverse = vec![NONE; dimension];
    for (new, &old) in permutation.iter().enumerate() {
        if inverse[old as usize] != NONE {
            return Err(STATUS_INVALID_OPTIONS);
        }
        inverse[old as usize] = new as u32;
    }

    // Permuted upper triangle (CSC by permuted column).
    let mut upper_pointer = vec![0usize; dimension + 1];
    for row in 0..dimension {
        let permuted_row = inverse[row];
        for &column in &column_index[row_pointer[row] as usize..row_pointer[row + 1] as usize] {
            let permuted_column = inverse[column as usize];
            if permuted_row <= permuted_column {
                upper_pointer[permuted_column as usize + 1] += 1;
            }
        }
    }
    for column in 0..dimension {
        upper_pointer[column + 1] += upper_pointer[column];
    }
    let upper_count = upper_pointer[dimension];
    let mut upper_row = vec![0u32; upper_count];
    let mut upper_source = vec![0u32; upper_count];
    let mut cursor = upper_pointer.clone();
    for row in 0..dimension {
        let permuted_row = inverse[row];
        for offset in row_pointer[row] as usize..row_pointer[row + 1] as usize {
            let permuted_column = inverse[column_index[offset] as usize] as usize;
            if permuted_row as usize <= permuted_column {
                let slot = cursor[permuted_column];
                upper_row[slot] = permuted_row;
                upper_source[slot] = offset as u32;
                cursor[permuted_column] += 1;
            }
        }
    }

    // Elimination tree and column counts of L (Liu / Davis LDL symbolic pass).
    let mut parent = vec![NONE; dimension];
    let mut flag = vec![NONE; dimension];
    let mut column_counts = vec![0usize; dimension];
    for k in 0..dimension {
        flag[k] = k as u32;
        for &row in &upper_row[upper_pointer[k]..upper_pointer[k + 1]] {
            let mut i = row as usize;
            if i >= k {
                continue;
            }
            while flag[i] != k as u32 {
                if parent[i] == NONE {
                    parent[i] = k as u32;
                }
                column_counts[i] += 1;
                flag[i] = k as u32;
                i = parent[i] as usize;
            }
        }
    }
    let mut l_pointer = vec![0usize; dimension + 1];
    for column in 0..dimension {
        l_pointer[column + 1] = l_pointer[column]
            .checked_add(column_counts[column])
            .filter(|&total| total < NONE as usize)
            .ok_or(STATUS_INVALID_DIMENSIONS)?;
    }

    // Symmetrically permuted CSR for the retained general LU path.
    let mut permuted_pointer = vec![0u32; dimension + 1];
    let mut permuted_index = Vec::with_capacity(nonzeros);
    let mut permuted_source = Vec::with_capacity(nonzeros);
    let mut row_entries: Vec<(u32, u32)> = Vec::new();
    for (new_row, &old_row) in permutation.iter().enumerate() {
        let old_row = old_row as usize;
        row_entries.clear();
        for offset in row_pointer[old_row] as usize..row_pointer[old_row + 1] as usize {
            row_entries.push((inverse[column_index[offset] as usize], offset as u32));
        }
        row_entries.sort_unstable();
        for &(column, source) in &row_entries {
            permuted_index.push(column);
            permuted_source.push(source);
        }
        permuted_pointer[new_row + 1] = permuted_index.len() as u32;
    }

    Ok(SymbolicAnalysis {
        dimension,
        nonzeros,
        row_pointer: row_pointer.to_vec(),
        column_index: column_index.to_vec(),
        mirror,
        permutation,
        upper_pointer,
        upper_row,
        upper_source,
        parent,
        l_pointer,
        permuted_pointer,
        permuted_index,
        permuted_source,
    })
}

#[no_mangle]
/// Copies the symbolic permutation (`permutation[new] = old`) into `out_permutation`.
///
/// # Safety
///
/// `out_permutation` must cover the symbolic dimension in u32 values.
pub unsafe extern "C" fn p10_symbolic_permutation(handle: u32, out_permutation: *mut u32) -> u32 {
    let Some(symbolic) = lookup_symbolic(handle) else {
        return STATUS_INVALID_HANDLE;
    };
    if out_permutation.is_null() || !(out_permutation as usize).is_multiple_of(align_of::<u32>()) {
        return STATUS_INVALID_OPTIONS;
    }
    let output = unsafe { slice::from_raw_parts_mut(out_permutation, symbolic.dimension) };
    output.copy_from_slice(&symbolic.permutation);
    STATUS_OK
}

#[no_mangle]
/// Numerically factors `values` (aligned with the symbolic handle's CSR offsets) and returns a
/// numeric handle (0 on failure; diagnostics carry the failure status).
///
/// # Safety
///
/// `values` must cover the symbolic `nonzeros` f64 values. `diagnostics_output` is optional
/// (null) or covers `p8_diagnostics_len()` f64 values.
pub unsafe extern "C" fn p10_numeric_factor(
    symbolic_handle: u32,
    matrix_class: u32,
    values: *const f64,
    pivot_tolerance: f64,
    diagnostics_output: *mut f64,
) -> u32 {
    let mut diagnostics = Diagnostics::new();
    let handle = match lookup_symbolic(symbolic_handle) {
        None => {
            diagnostics.status = STATUS_INVALID_HANDLE;
            0
        }
        Some(symbolic) => {
            let mut numeric = NumericFactor {
                symbolic,
                matrix_class,
                values: Vec::new(),
                matrix_norm: f64::NAN,
                pivot_min: 0.0,
                pivot_max: 0.0,
                factor_nonzeros: 0,
                fill_in_count: 0,
                factorization: None,
                failure_status: STATUS_INVALID_OPTIONS,
            };
            let status = unsafe {
                numeric_update(&mut numeric, values, pivot_tolerance, &mut diagnostics)
            };
            diagnostics.status = status;
            if status == STATUS_OK {
                let handle = insert(Slot::Numeric(numeric));
                if handle == 0 {
                    diagnostics.status = STATUS_INVALID_OPTIONS;
                }
                handle
            } else {
                0
            }
        }
    };
    unsafe { write_optional_diagnostics(diagnostics_output, &diagnostics) };
    handle
}

#[no_mangle]
/// Refactors an existing numeric handle with new values on the same symbolic pattern/ordering.
/// On failure the handle stays allocated but every solve fails closed until a successful refactor.
///
/// # Safety
///
/// Same contract as `p10_numeric_factor`.
pub unsafe extern "C" fn p10_numeric_refactor(
    numeric_handle: u32,
    values: *const f64,
    pivot_tolerance: f64,
    diagnostics_output: *mut f64,
) -> u32 {
    let mut diagnostics = Diagnostics::new();
    let status = match registry().slots.get_mut(&numeric_handle) {
        Some(Slot::Numeric(numeric)) => unsafe {
            numeric_update(numeric, values, pivot_tolerance, &mut diagnostics)
        },
        _ => STATUS_INVALID_HANDLE,
    };
    diagnostics.status = status;
    unsafe { write_optional_diagnostics(diagnostics_output, &diagnostics) };
    status
}

unsafe fn numeric_update(
    numeric: &mut NumericFactor,
    values: *const f64,
    pivot_tolerance: f64,
    diagnostics: &mut Diagnostics,
) -> u32 {
    let status = unsafe { numeric_update_checked(numeric, values, pivot_tolerance, diagnostics) };
    if status != STATUS_OK {
        numeric.factorization = None;
        numeric.failure_status = status;
    }
    status
}

unsafe fn numeric_update_checked(
    numeric: &mut NumericFactor,
    values: *const f64,
    pivot_tolerance: f64,
    diagnostics: &mut Diagnostics,
) -> u32 {
    let symbolic = Rc::clone(&numeric.symbolic);
    if numeric.matrix_class != MATRIX_CLASS_SPD && numeric.matrix_class != MATRIX_CLASS_GENERAL {
        return STATUS_INVALID_OPTIONS;
    }
    if !pivot_tolerance.is_finite() || pivot_tolerance <= 0.0 || pivot_tolerance > 1.0 {
        return STATUS_INVALID_OPTIONS;
    }
    if values.is_null() || !(values as usize).is_multiple_of(align_of::<f64>()) {
        return STATUS_INVALID_CSR;
    }
    let values = unsafe { slice::from_raw_parts(values, symbolic.nonzeros) };
    if values.iter().any(|value| !value.is_finite()) {
        return STATUS_NONFINITE_INPUT;
    }
    let Some(matrix_norm) = matrix_infinity_norm(&symbolic.row_pointer, values) else {
        return STATUS_NONFINITE_INPUT;
    };
    diagnostics.matrix_norm = matrix_norm;
    diagnostics.finite = true;
    let pivot_threshold = pivot_tolerance * matrix_norm.max(f64::MIN_POSITIVE);

    let factorization = if numeric.matrix_class == MATRIX_CLASS_SPD {
        let symmetry_error = symmetry_error(&symbolic, values);
        if !symmetry_error.is_finite() || symmetry_error > SYMMETRY_TOLERANCE {
            diagnostics.finite = symmetry_error.is_finite();
            return STATUS_NOT_SYMMETRIC;
        }
        match ldlt_factor(&symbolic, values, pivot_threshold, diagnostics) {
            Ok(factorization) => factorization,
            Err(status) => return status,
        }
    } else {
        let permuted_values: Vec<f64> = symbolic
            .permuted_source
            .iter()
            .map(|&source| values[source as usize])
            .collect();
        let factor = lu_factor(
            symbolic.dimension,
            &symbolic.permuted_pointer,
            &symbolic.permuted_index,
            &permuted_values,
            pivot_tolerance,
            matrix_norm,
        );
        diagnostics.pivot_min = f64::INFINITY;
        for step in &factor.steps {
            diagnostics.pivot_min = diagnostics.pivot_min.min(step.magnitude);
            diagnostics.pivot_max = diagnostics.pivot_max.max(step.magnitude);
        }
        diagnostics.update_pivot_ratio();
        diagnostics.iterations = factor.steps.len();
        diagnostics.factor_nonzeros = factor.factor_nonzeros;
        diagnostics.fill_in_count = factor.factor_nonzeros.saturating_sub(symbolic.nonzeros);
        let failure = match factor.terminal {
            LuTerminal::None => None,
            LuTerminal::Singular => Some(STATUS_SINGULAR_PIVOT),
            LuTerminal::NonfinitePivot | LuTerminal::NonfiniteElimination => {
                diagnostics.finite = false;
                Some(STATUS_NONFINITE_SOLUTION)
            }
        };
        if let Some(status) = failure {
            diagnostics.failure_index = factor.steps.len().saturating_sub(1) as f64;
            return status;
        }
        Factorization::Lu { factor, permuted_values }
    };

    numeric.values.clear();
    numeric.values.extend_from_slice(values);
    numeric.matrix_norm = matrix_norm;
    numeric.pivot_min = diagnostics.pivot_min;
    numeric.pivot_max = diagnostics.pivot_max;
    numeric.factor_nonzeros = diagnostics.factor_nonzeros;
    numeric.fill_in_count = diagnostics.fill_in_count;
    numeric.factorization = Some(factorization);
    numeric.failure_status = STATUS_OK;
    STATUS_OK
}

/// Relative Frobenius asymmetry, matching the JS adapter's `csrSymmetryError`.
fn symmetry_error(symbolic: &SymbolicAnalysis, values: &[f64]) -> f64 {
    let scale = values.iter().fold(0.0_f64, |scale, value| scale.max(value.abs()));
    if scale == 0.0 {
        return 0.0;
    }
    let mut norm_squared = 0.0;
    let mut difference_squared = 0.0;
    for row in 0..symbolic.dimension {
        for offset in symbolic.row_pointer[row] as usize..symbolic.row_pointer[row + 1] as usize {
            let scaled = values[offset] / scale;
            norm_squared += scaled * scaled;
            if symbolic.column_index[offset] as usize == row {
                continue;
            }
            let mirror = symbolic.mirror[offset];
            let reverse = if mirror == NONE { 0.0 } else { values[mirror as usize] };
            let difference = (values[offset] - reverse) / scale;
            difference_squared +=
                difference * difference * if mirror == NONE { 2.0 } else { 1.0 };
        }
    }
    (difference_squared / norm_squared.max(f64::MIN_POSITIVE)).sqrt()
}

/// Up-looking sparse LDLᵀ: row k of L is the etree reach of column k of the permuted upper
/// triangle, so only structurally nonzero entries are touched.
fn ldlt_factor(
    symbolic: &SymbolicAnalysis,
    values: &[f64],
    pivot_threshold: f64,
    diagnostics: &mut Diagnostics,
) -> Result<Factorization, u32> {
    let n = symbolic.dimension;
    let l_count = symbolic.l_pointer[n];
    let l_pointer = &symbolic.l_pointer;
    let mut l_index = vec![0u32; l_count];
    let mut l_value = vec![0.0; l_count];
    let mut diagonal = vec![0.0; n];
    let mut work = vec![0.0; n];
    let mut pattern = vec![0u32; n];
    let mut flag = vec![NONE; n];
    let mut filled = vec![0usize; n];
    diagnostics.pivot_min = f64::INFINITY;
    diagnostics.factor_nonzeros = l_count + n;
    diagnostics.fill_in_count = (l_count + n).saturating_sub(symbolic.upper_row.len());

    for k in 0..n {
        let mut top = n;
        flag[k] = k as u32;
        for p in symbolic.upper_pointer[k]..symbolic.upper_pointer[k + 1] {
            let mut i = symbolic.upper_row[p] as usize;
            work[i] += values[symbolic.upper_source[p] as usize];
            let mut length = 0;
            while flag[i] != k as u32 {
                pattern[length] = i as u32;
                length += 1;
                flag[i] = k as u32;
                i = symbolic.parent[i] as usize;
            }
            while length > 0 {
                top -= 1;
                length -= 1;
                pattern[top] = pattern[length];
            }
        }
        let mut pivot = work[k];
        work[k] = 0.0;
        for &i in &pattern[top..n] {
            let i = i as usize;
            let yi = work[i];
            work[i] = 0.0;
            let end = l_pointer[i] + filled[i];
            for p in l_pointer[i]..end {
                work[l_index[p] as usize] -= l_value[p] * yi;
            }
            let lki = yi / diagonal[i];
            pivot -= lki * yi;
            l_index[end] = k as u32;
            l_value[end] = lki;
            filled[i] += 1;
        }
        diagnostics.iterations = k + 1;
        if !pivot.is_finite() {
            diagnostics.finite = false;
            diagnostics.failure_index = symbolic.permutation[k] as f64;
            diagnostics.update_pivot_ratio();
            return Err(STATUS_NONFINITE_SOLUTION);
        }
        diagnostics.pivot_min = diagnostics.pivot_min.min(pivot.abs());
        diagnostics.pivot_max = diagnostics.pivot_max.max(pivot.abs());
        if pivot <= 0.0 || pivot <= pivot_threshold {
            diagnostics.failure_index = symbolic.permutation[k] as f64;
            diagnostics.update_pivot_ratio();
            return Err(if pivot <= 0.0 {
                STATUS_NON_POSITIVE_CURVATURE
            } else {
                STATUS_SINGULAR_PIVOT
            });
        }
        diagonal[k] = pivot;
    }
    diagnostics.update_pivot_ratio();
    Ok(Factorization::Ldlt { l_index, l_value, diagonal })
}

#[no_mangle]
/// Solves RHS-major channels with a persistent numeric handle; residuals are measured against
/// the original CSR values kept in the handle. Returns on the first failed channel.
///
/// # Safety
///
/// `rhs`/`solution` must cover `rhs_count * stride` f64 values and `diagnostics_output` must
/// cover `rhs_count * diagnostics_stride` f64 values.
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn p10_solve(
    numeric_handle: u32,
    rhs_count: u32,
    rhs: *const f64,
    rhs_stride: u32,
    solution: *mut f64,
    solution_stride: u32,
    relative_tolerance: f64,
    diagnostics_output: *mut f64,
    diagnostics_stride: u32,
) -> u32 {
    let rhs_count = rhs_count as usize;
    let rhs_stride = rhs_stride as usize;
    let solution_stride = solution_stride as usize;
    let diagnostics_stride = diagnostics_stride as usize;
    if diagnostics_output.is_null()
        || !(diagnostics_output as usize).is_multiple_of(align_of::<f64>())
        || diagnostics_stride < DIAGNOSTICS_LEN
        || rhs_count.checked_mul(diagnostics_stride).is_none()
    {
        return STATUS_INVALID_OPTIONS;
    }
    let Some(Slot::Numeric(numeric)) = registry().slots.get(&numeric_handle) else {
        let mut diagnostics = Diagnostics::new();
        diagnostics.status = STATUS_INVALID_HANDLE;
        if rhs_count > 0 {
            unsafe { write_diagnostics(diagnostics_output, &diagnostics) };
        }
        return STATUS_INVALID_HANDLE;
    };
    let dimension = numeric.symbolic.dimension;
    if rhs_count == 0
        || rhs_stride < dimension
        || solution_stride < dimension
        || rhs.is_null()
        || solution.is_null()
        || !(rhs as usize).is_multiple_of(align_of::<f64>())
        || !(solution as usize).is_multiple_of(align_of::<f64>())
        || rhs_count.checked_mul(rhs_stride).is_none()
        || rhs_count.checked_mul(solution_stride).is_none()
        || !relative_tolerance.is_finite()
        || relative_tolerance <= 0.0
        || relative_tolerance > 1.0
    {
        return STATUS_INVALID_OPTIONS;
    }

    let mut scratch = vec![0.0; dimension];
    let mut permuted_solution = Vec::new();
    for channel in 0..rhs_count {
        let channel_rhs = unsafe { slice::from_raw_parts(rhs.add(channel * rhs_stride), dimension) };
        let channel_solution = unsafe {
            slice::from_raw_parts_mut(solution.add(channel * solution_stride), dimension)
        };
        let mut diagnostics = Diagnostics::new();
        let status = solve_channel(
            numeric,
            channel_rhs,
            channel_solution,
            relative_tolerance,
            &mut scratch,
            &mut permuted_solution,
            &mut diagnostics,
        );
        diagnostics.status = status;
        unsafe {
            write_diagnostics(diagnostics_output.add(channel * diagnostics_stride), &diagnostics)
        };
        if status != STATUS_OK {
            return status;
        }
    }
    STATUS_OK
}

fn solve_channel(
    numeric: &NumericFactor,
    rhs: &[f64],
    solution: &mut [f64],
    relative_tolerance: f64,
    scratch: &mut [f64],
    permuted_solution: &mut Vec<f64>,
    diagnostics: &mut Diagnostics,
) -> u32 {
    let symbolic = &*numeric.symbolic;
    let permutation = &symbolic.permutation;
    solution.fill(0.0);
    let Some(factorization) = numeric.factorization.as_ref() else {
        return numeric.failure_status;
    };
    if rhs.iter().any(|value| !value.is_finite()) {
        return STATUS_NONFINITE_INPUT;
    }
    diagnostics.finite = true;
    diagnostics.rhs_norm = stable_norm(rhs);
    if !diagnostics.rhs_norm.is_finite() {
        diagnostics.finite = false;
        return STATUS_NONFINITE_INPUT;
    }
    diagnostics.matrix_norm = numeric.matrix_norm;
    diagnostics.pivot_min = numeric.pivot_min;
    diagnostics.pivot_max = numeric.pivot_max;
    diagnostics.update_pivot_ratio();
    diagnostics.factor_nonzeros = numeric.factor_nonzeros;
    diagnostics.fill_in_count = numeric.fill_in_count;

    match factorization {
        Factorization::Ldlt { l_index, l_value, diagonal } => {
            let n = symbolic.dimension;
            let l_pointer = &symbolic.l_pointer;
            for (k, &old) in permutation.iter().enumerate() {
                scratch[k] = rhs[old as usize];
            }
            for j in 0..n {
                let xj = scratch[j];
                if xj != 0.0 {
                    for p in l_pointer[j]..l_pointer[j + 1] {
                        scratch[l_index[p] as usize] -= l_value[p] * xj;
                    }
                }
            }
            for j in 0..n {
                scratch[j] /= diagonal[j];
            }
            for j in (0..n).rev() {
                let mut sum = scratch[j];
                for p in l_pointer[j]..l_pointer[j + 1] {
                    sum -= l_value[p] * scratch[l_index[p] as usize];
                }
                scratch[j] = sum;
            }
            for (k, &old) in permutation.iter().enumerate() {
                solution[old as usize] = scratch[k];
            }
            if let Some(index) = solution.iter().position(|value| !value.is_finite()) {
                diagnostics.finite = false;
                diagnostics.failure_index = index as f64;
                return STATUS_NONFINITE_SOLUTION;
            }
        }
        Factorization::Lu { factor, permuted_values } => {
            for (k, &old) in permutation.iter().enumerate() {
                scratch[k] = rhs[old as usize];
            }
            permuted_solution.clear();
            permuted_solution.resize(symbolic.dimension, 0.0);
            let fill_in_count = diagnostics.fill_in_count;
            let status = lu_solve(
                factor,
                &symbolic.permuted_pointer,
                &symbolic.permuted_index,
                permuted_values,
                scratch,
                permuted_solution,
                relative_tolerance,
                diagnostics,
            );
            diagnostics.fill_in_count = fill_in_count;
            if status != STATUS_OK && status != STATUS_RESIDUAL_TOLERANCE {
                return status;
            }
            for (k, &old) in permutation.iter().enumerate() {
                solution[old as usize] = permuted_solution[k];
            }
        }
    }

    let status = finish_residual(
        STATUS_OK,
        &symbolic.row_pointer,
        &symbolic.column_index,
        &numeric.values,
        rhs,
        solution,
        diagnostics,
    );
    if status == STATUS_OK && diagnostics.relative_residual > relative_tolerance {
        STATUS_RESIDUAL_TOLERANCE
    } else {
        status
    }
}

#[no_mangle]
/// Frees a symbolic or numeric handle. Numeric handles keep their symbolic analysis alive
/// independently, so free order does not matter. Unknown or already-freed handles return
/// `STATUS_INVALID_HANDLE` without side effects.
pub extern "C" fn p10_handle_free(handle: u32) -> u32 {
    match registry().slots.remove(&handle) {
        Some(_) => STATUS_OK,
        None => STATUS_INVALID_HANDLE,
    }
}

#[no_mangle]
/// Number of live symbolic plus numeric handles (leak diagnostics).
pub extern "C" fn p10_live_handle_count() -> u32 {
    registry().slots.len() as u32
}

fn lookup_symbolic(handle: u32) -> Option<Rc<SymbolicAnalysis>> {
    match registry().slots.get(&handle) {
        Some(Slot::Symbolic(symbolic)) => Some(Rc::clone(symbolic)),
        _ => None,
    }
}

unsafe fn write_optional_diagnostics(output: *mut f64, diagnostics: &Diagnostics) {
    if !output.is_null() && (output as usize).is_multiple_of(align_of::<f64>()) {
        unsafe { write_diagnostics(output, diagnostics) };
    }
}
