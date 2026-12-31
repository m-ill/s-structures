import { CANONICAL_CONSTRAINT_VERSION } from '../../metadata/numericVersions.js';
export { CANONICAL_CONSTRAINT_VERSION };
import { stableHash } from '../../core/stableHash.js';
import { rigidConstraintHash } from '../../core/rigidDiaphragmValidation.js';
import { buildDiaphragmDofMap } from '../diaphragmDofMap.js';
import {
  STRUCTURAL_DOF_KEYS,
  buildFixedDofs,
  collectPrescribedDofs,
} from './supportConstraints.js';
import { normalizeGeneralConstraints } from '../../core/constraintDefinitions.js';



export function buildConstraintSystem(nodes = [], rigidDiaphragms = [], options = {}) {
  const tolerance = positive(options.tolerance, 1e-11);
  const map = buildDiaphragmDofMap(nodes, rigidDiaphragms);
  if (options.diaphragmIssues?.length) {
    return failed(options.diaphragmIssues[0].code, options.diaphragmIssues, nodes, map);
  }
  const fixedDofs = buildFixedDofs(nodes);
  const general = normalizeGeneralConstraints(options.constraints || [], nodes, { fixedDofs });
  if (!general.ok) return failed(general.reason, general.errors, nodes, map, general);
  const prescribed = collectPrescribedDofs(nodes, fixedDofs);
  if (!prescribed.ok) return failed('PRESCRIBED_DISPLACEMENT_INVALID', prescribed.errors, nodes, map);
  const sparseThreshold = Math.max(1, Number(options.sparseThreshold ?? 512));
  if (!rigidDiaphragms.length && !general.equationCount && map.ncols >= sparseThreshold) {
    return buildSparseUncoupledConstraint(nodes, map, fixedDofs, prescribed);
  }

  const baseTransform = sparseRowsToDense(map.rows, map.ncols);

  const valueByDof = new Map(prescribed.entries.map((entry) => [entry.fullDof, entry.value]));
  const generalRows = general.equations.map((equation) => ({
    fullDof: equation.slave.fullDof,
    coefficients: combineEquation(baseTransform, equation),
    value: equation.d,
    constraintId: equation.constraintId,
    sourceType: equation.sourceType,
  }));
  const supportRows = [...fixedDofs]
    .sort((a, b) => a - b)
    .map((fullDof) => ({
      fullDof,
      coefficients: baseTransform[fullDof].slice(),
      value: valueByDof.get(fullDof) || 0,
    }));
  const constraintRows = [...generalRows, ...supportRows];
  const affine = solveAffineConstraints(
    constraintRows.map((row) => row.coefficients),
    constraintRows.map((row) => row.value),
    map.ncols,
    tolerance,
  );
  if (!affine.ok) {
    return failed('CONSTRAINT_SYSTEM_INCONSISTENT', [{
      code: 'CONSTRAINT_SYSTEM_INCONSISTENT',
      message: 'Support, prescribed displacement, and rigid diaphragm constraints are inconsistent.',
    }], nodes, map);
  }

  const transform = multiply(baseTransform, affine.nullspace);
  const prescribedVector = matrixVector(baseTransform, affine.particular);
  const rows = denseToSparseRows(transform, tolerance);
  const fullDofs = nodes.flatMap((node, nodeIndex) => STRUCTURAL_DOF_KEYS.map((component, componentIndex) => ({
    index: nodeIndex * 6 + componentIndex,
    nodeId: node.id,
    component,
  })));
  const reducedDofs = affine.freeColumns.map((baseColumn, index) => ({
    index,
    baseColumn,
    key: map.columnKeys?.[baseColumn] || `q:${baseColumn}`,
  }));
  const contract = {
    version: CANONICAL_CONSTRAINT_VERSION,
    ok: true,
    fullDofCount: nodes.length * 6,
    baseDofCount: map.ncols,
    reducedDofCount: affine.freeColumns.length,
    diaphragmCount: rigidDiaphragms.length,
    ...(rigidDiaphragms.length && { rigidConstraintHash: rigidConstraintHash(nodes, rigidDiaphragms) }),
    generalConstraintCount: general.constraintCount,
    generalConstraintEquationCount: general.equationCount,
    fullDofs,
    reducedDofs,
    rows,
    transform,
    storage: 'dense-transform-and-sparse-rows',
    prescribed: prescribedVector,
    constrainedFullDofs: constraintRows.map((row) => row.fullDof),
    prescribedEntries: prescribed.entries,
    pivotColumns: affine.pivotColumns,
    freeColumns: affine.freeColumns,
    baseColumnKeys: map.columnKeys || [],
    generalConstraintEquations: general.equations,
  };
  return { ...contract, hash: stableHash(contract).slice(0, 24) };
}

export function expandConstraintDisplacements(constraint, reduced = []) {
  requireConstraint(constraint);
  if (reduced.length !== constraint.reducedDofCount) {
    const error = new RangeError(`Reduced displacement length must be ${constraint.reducedDofCount}.`);
    error.code = 'CONSTRAINT_REDUCED_VECTOR_SIZE';
    throw error;
  }
  const values = finiteVector(reduced, 'reduced displacement');
  if (constraint.storage === 'sparse-rows') {
    return constraint.rows.map((row, index) => (
      row.reduce((sum, [column, coefficient]) => sum + coefficient * values[column], 0)
        + Number(constraint.prescribed[index] || 0)
    ));
  }
  return constraint.transform.map((row, index) => (
    row.reduce((sum, coefficient, column) => sum + coefficient * values[column], 0)
      + Number(constraint.prescribed[index] || 0)
  ));
}

export function reduceConstraintVector(constraint, full = []) {
  requireConstraint(constraint);
  if (full.length !== constraint.fullDofCount) throw sizeError('vector', constraint.fullDofCount, full.length);
  if (constraint.storage === 'sparse-rows') {
    const values = finiteVector(full, 'full vector');
    const reduced = new Array(constraint.reducedDofCount).fill(0);
    constraint.rows.forEach((row, fullIndex) => row.forEach(([reducedIndex, coefficient]) => {
      reduced[reducedIndex] += coefficient * values[fullIndex];
    }));
    return reduced;
  }
  return transposeMatrixVector(constraint.transform, finiteVector(full, 'full vector'));
}

export function reduceConstraintMatrix(constraint, full = []) {
  requireConstraint(constraint);
  if (full.length !== constraint.fullDofCount || full.some((row) => row.length !== constraint.fullDofCount)) {
    throw sizeError('matrix', constraint.fullDofCount, full.length);
  }
  const finite = full.map((row, index) => finiteVector(row, `full matrix row ${index}`, true));
  if (constraint.storage === 'sparse-rows') {
    const reduced = Array.from({ length: constraint.reducedDofCount }, () => new Array(constraint.reducedDofCount).fill(0));
    for (let fullRow = 0; fullRow < finite.length; fullRow += 1) {
      for (let fullColumn = 0; fullColumn < finite.length; fullColumn += 1) {
        const value = finite[fullRow][fullColumn];
        if (!value) continue;
        for (const [reducedRow, rowCoefficient] of constraint.rows[fullRow]) {
          for (const [reducedColumn, columnCoefficient] of constraint.rows[fullColumn]) {
            reduced[reducedRow][reducedColumn] += rowCoefficient * value * columnCoefficient;
          }
        }
      }
    }
    return reduced;
  }
  // A refined frame has thousands of DOFs, with only one or two nonzero
  // coefficients in most transform rows. Keep the original association
  // Tᵀ (K T) and summation order. Never use tolerance-pruned constraint.rows.
  if (finite.length >= 128) {
    const product = reduceThroughSparseTransform(finite, constraint.transform);
    if (product) return product;
  }
  return multiply(transpose(constraint.transform), multiply(finite, constraint.transform));
}

function reduceThroughSparseTransform(full, transform) {
  const n = full.length, m = transform[0].length;
  if (transform.length !== n) return null;
  const indices = [];
  for (const row of transform) {
    if (row.length !== m) return null;
    const cols = [];
    for (let j = 0; j < m; j++) {
      if (!Number.isFinite(row[j])) return null;
      if (row[j] !== 0) cols.push(j);
    }
    if (cols.length > 16) return null;
    indices.push(cols);
  }
  const out = Array.from({length:m}, () => new Array(m).fill(0));
  const temp = new Float64Array(m);
  for (let i = 0; i < n; i++) {
    temp.fill(0);
    const row = full[i];
    if (row.length !== n) return null;
    for (let k = 0; k < n; k++) {
      const value = row[k];
      if (value === 0) continue;
      for (const j of indices[k]) temp[j] += value * transform[k][j];
    }
    // Overflow in the intermediate product must retain the dense path's
    // handling of zero × infinity, including on fully constrained DOFs.
    for (let j = 0; j < m; j++) if (!Number.isFinite(temp[j])) return null;
    for (const k of indices[i]) {
      const target = out[k], coefficient = transform[i][k];
      for (let j = 0; j < m; j++) target[j] += coefficient * temp[j];
    }
  }
  return out;
}

export function constraintRowEntries(constraint, fullDof) {
  requireConstraint(constraint);
  const index = Number(fullDof);
  if (!Number.isInteger(index) || index < 0 || index >= constraint.fullDofCount) {
    throw sizeError('constraint row', constraint.fullDofCount, fullDof);
  }
  if (Array.isArray(constraint.rows?.[index])) return constraint.rows[index];
  return (constraint.transform?.[index] || [])
    .map((coefficient, reducedDof) => [reducedDof, Number(coefficient)])
    .filter((entry) => entry[1] !== 0);
}

function buildSparseUncoupledConstraint(nodes, map, fixedDofs, prescribed) {
  const valueByDof = new Map(prescribed.entries.map((entry) => [entry.fullDof, entry.value]));
  const freeColumns = Array.from({ length: map.ncols }, (_value, index) => index).filter((index) => !fixedDofs.has(index));
  const reducedIndexByFull = new Map(freeColumns.map((fullDof, index) => [fullDof, index]));
  const rows = Array.from({ length: nodes.length * 6 }, (_value, fullDof) => (
    fixedDofs.has(fullDof) ? [] : [[reducedIndexByFull.get(fullDof), 1]]
  ));
  const prescribedVector = Array.from({ length: nodes.length * 6 }, (_value, fullDof) => Number(valueByDof.get(fullDof) || 0));
  const fullDofs = nodes.flatMap((node, nodeIndex) => STRUCTURAL_DOF_KEYS.map((component, componentIndex) => ({
    index: nodeIndex * 6 + componentIndex,
    nodeId: node.id,
    component,
  })));
  const reducedDofs = freeColumns.map((baseColumn, index) => ({
    index,
    baseColumn,
    key: map.columnKeys?.[baseColumn] || `q:${baseColumn}`,
  }));
  const contract = {
    version: CANONICAL_CONSTRAINT_VERSION,
    ok: true,
    fullDofCount: nodes.length * 6,
    baseDofCount: map.ncols,
    reducedDofCount: freeColumns.length,
    diaphragmCount: 0,
    generalConstraintCount: 0,
    generalConstraintEquationCount: 0,
    generalConstraintEquations: [],
    fullDofs,
    reducedDofs,
    rows,
    transform: null,
    storage: 'sparse-rows',
    prescribed: prescribedVector,
    constrainedFullDofs: [...fixedDofs].sort((a, b) => a - b),
    prescribedEntries: prescribed.entries,
    pivotColumns: [...fixedDofs].sort((a, b) => a - b),
    freeColumns,
    baseColumnKeys: map.columnKeys || [],
  };
  return { ...contract, hash: stableHash(contract).slice(0, 24) };
}

function solveAffineConstraints(coefficients, values, columnCount, tolerance) {
  if (!coefficients.length) {
    return {
      ok: true,
      particular: new Array(columnCount).fill(0),
      nullspace: identity(columnCount),
      pivotColumns: [],
      freeColumns: Array.from({ length: columnCount }, (_value, index) => index),
    };
  }
  const rows = coefficients.map((row, index) => [...row.map(Number), Number(values[index] || 0)]);
  const pivotColumns = [];
  let pivotRow = 0;
  for (let column = 0; column < columnCount && pivotRow < rows.length; column += 1) {
    let selected = pivotRow;
    for (let row = pivotRow + 1; row < rows.length; row += 1) {
      if (Math.abs(rows[row][column]) > Math.abs(rows[selected][column])) selected = row;
    }
    if (Math.abs(rows[selected][column]) <= tolerance) continue;
    [rows[pivotRow], rows[selected]] = [rows[selected], rows[pivotRow]];
    const scale = rows[pivotRow][column];
    for (let j = column; j <= columnCount; j += 1) rows[pivotRow][j] /= scale;
    for (let row = 0; row < rows.length; row += 1) {
      if (row === pivotRow) continue;
      const factor = rows[row][column];
      if (Math.abs(factor) <= tolerance) continue;
      for (let j = column; j <= columnCount; j += 1) rows[row][j] -= factor * rows[pivotRow][j];
    }
    pivotColumns.push(column);
    pivotRow += 1;
  }
  for (const row of rows) {
    const coefficientNorm = Math.max(0, ...row.slice(0, columnCount).map(Math.abs));
    if (coefficientNorm <= tolerance && Math.abs(row[columnCount]) > tolerance) return { ok: false };
  }
  const pivotSet = new Set(pivotColumns);
  const freeColumns = Array.from({ length: columnCount }, (_value, index) => index).filter((index) => !pivotSet.has(index));
  const particular = new Array(columnCount).fill(0);
  pivotColumns.forEach((column, row) => { particular[column] = clean(rows[row][columnCount], tolerance); });
  const nullspace = Array.from({ length: columnCount }, () => new Array(freeColumns.length).fill(0));
  freeColumns.forEach((column, freeIndex) => {
    nullspace[column][freeIndex] = 1;
    pivotColumns.forEach((pivot, row) => {
      nullspace[pivot][freeIndex] = clean(-rows[row][column], tolerance);
    });
  });
  return { ok: true, particular, nullspace, pivotColumns, freeColumns };
}

function failed(reason, errors, nodes, map, general = null) {
  return {
    version: CANONICAL_CONSTRAINT_VERSION,
    ok: false,
    reason,
    errors,
    fullDofCount: nodes.length * 6,
    baseDofCount: map.ncols,
    reducedDofCount: 0,
    diaphragmCount: map.diaphragmCount || 0,
    generalConstraintCount: general?.constraintCount || 0,
    generalConstraintEquationCount: general?.equationCount || 0,
  };
}

function combineEquation(baseTransform, equation) {
  const coefficients = baseTransform[equation.slave.fullDof].slice();
  for (const term of equation.terms) {
    const row = baseTransform[term.fullDof];
    for (let column = 0; column < coefficients.length; column += 1) {
      coefficients[column] -= term.coefficient * row[column];
    }
  }
  return coefficients;
}

function sparseRowsToDense(rows, columnCount) {
  return rows.map((row) => {
    const dense = new Array(columnCount).fill(0);
    for (const [column, coefficient] of row || []) dense[column] += Number(coefficient || 0);
    return dense;
  });
}

function denseToSparseRows(matrix, tolerance) {
  return matrix.map((row) => row.flatMap((value, column) => (
    Math.abs(value) > tolerance ? [[column, clean(value, tolerance)]] : []
  )));
}

function multiply(a, b) {
  if (!a.length) return [];
  const columns = b[0]?.length || 0;
  // The transform and assembled stiffness contain many exact zeros. Traverse
  // in the original inner-index order for every entry of Tᵀ(KT). Using the
  // tolerance-pruned constraint.rows here would discard small coefficients.
  const finiteRows = b.map(row => row.every(Number.isFinite));
  return a.map(row => {
    const product = new Array(columns).fill(0);
    for (let index = 0; index < b.length; index += 1) {
      const coefficient = Number(row[index] || 0);
      if (coefficient === 0 && finiteRows[index]) continue;
      const right = b[index];
      for (let column = 0; column < columns; column += 1) {
        product[column] += coefficient * Number(right[column] || 0);
      }
    }
    return product;
  });
}

function matrixVector(matrix, vector) {
  return matrix.map((row) => row.reduce((sum, value, index) => sum + value * Number(vector[index] || 0), 0));
}

function transposeMatrixVector(matrix, vector) {
  const out = new Array(matrix[0]?.length || 0).fill(0);
  // Preserve the row order of Tᵀ v. A dense transform has millions of
  // zero coefficients, but each row multiplies a single finite input.
  matrix.forEach((row, fullIndex) => {
    const value = Number(vector[fullIndex] || 0);
    for (let j = 0; j < row.length; j++) {
      const coefficient = row[j];
      if (coefficient !== 0 && (coefficient !== undefined || j in row))
        out[j] += coefficient * value;
    }
  });
  return out;
}

function transpose(matrix) {
  return Array.from({ length: matrix[0]?.length || 0 }, (_value, column) => matrix.map((row) => row[column]));
}

function identity(size) {
  return Array.from({ length: size }, (_row, i) => Array.from({ length: size }, (_column, j) => (i === j ? 1 : 0)));
}

function requireConstraint(constraint) {
  if (!constraint?.ok || constraint.version !== CANONICAL_CONSTRAINT_VERSION) {
    const error = new TypeError('A valid canonical constraint contract is required.');
    error.code = 'CONSTRAINT_CONTRACT_INVALID';
    throw error;
  }
}

function sizeError(kind, expected, actual) {
  const error = new RangeError(`Full ${kind} size must be ${expected}; received ${actual}.`);
  error.code = 'CONSTRAINT_FULL_SIZE';
  return error;
}

function finiteVector(values, label, matrixRow = false) {
  function checked(value, index) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      const error = new TypeError(`${label}[${index}] must be finite.`);
      error.code = 'CONSTRAINT_VALUE_NONFINITE';
      throw error;
    }
    return number;
  }
  // Use plain arrays only. Custom iterators and array-like inputs retain Array.from.
  if (matrixRow && Array.isArray(values) && Object.getPrototypeOf(values) === Array.prototype
      && !Object.hasOwn(values, Symbol.iterator) && values[Symbol.iterator] === Array.prototype.values) {
    // Read the live length like the native iterator, including holes and coercion effects.
    const out = [];
    for (let i = 0; i < values.length; i += 1) out[i] = checked(values[i], i);
    return out;
  }
  return Array.from(values, checked);
}

function positive(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function clean(value, tolerance) {
  return Math.abs(value) <= tolerance ? 0 : value;
}
