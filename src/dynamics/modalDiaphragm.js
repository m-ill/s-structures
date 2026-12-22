import { cscToCsr } from '../compute/sparse/matrix.js';
import {
  addMutableSparseValue,
  createMutableSparseAccumulator,
  finalizeMutableSparseAccumulator,
} from '../compute/sparse/assembly.js';
import { resolveRigidDiaphragms } from '../core/diaphragmGroups.js';
import { buildDiaphragmDofMap } from '../solver/diaphragmDofMap.js';
import { resolveReducedDofConstraints } from '../solver/diaphragmFixedDofs.js';
import { reduceSystem } from '../solver/diaphragmReduce.js';
import { buildConstraintSystem, reduceConstraintMatrix } from '../solver/domain/constraintSystem.js';
import { buildDiaphragmMassAudit } from './mass6dof.js';

export const MODAL_DIAPHRAGM_VERSION = 'p7-modal-rigid-diaphragm-v1';

export function buildModalConstraintDomain(model, system, mass, groups = resolveRigidDiaphragms(model, model.nodes || [])) {
  const constraints = model.constraints || [];
  if (!groups.length && !constraints.length) {
    return {
      version: MODAL_DIAPHRAGM_VERSION,
      applied: false,
      groups: [],
      system,
      massMatrix: null,
      massAudit: null,
      expandVector: (vector) => vector.slice(),
      summary: {
        version: MODAL_DIAPHRAGM_VERSION,
        status: 'not-applicable',
        applied: false,
        diaphragmCount: 0,
        fullDofCount: system.ndof,
        reducedDofCount: system.ndof,
      },
    };
  }


  const diaphragmMap = buildDiaphragmDofMap(model.nodes || [], groups);
  const supportReduction = resolveReducedDofConstraints(system.fixedDofs, diaphragmMap);
  // A restrained horizontal translation away from the diaphragm center can
  // couple translation and rotation. A set of fixed columns cannot represent
  // that equation, so use the same affine transformation as a general MPC.
  if (constraints.length || !supportReduction.ok) {
    const contract = buildConstraintSystem(model.nodes || [], groups, { constraints });
    if (!contract.ok) {
      return {
        version: MODAL_DIAPHRAGM_VERSION,
        applied: false,
        ok: false,
        reason: contract.reason,
        errors: contract.errors || [],
      };
    }
    const fixedDofs = new Set();
    const K = system.K.format === 'csc'
      ? reduceSparseStiffness(system.K, contract.rows, contract.reducedDofCount, contract.transform)
      : reduceConstraintMatrix(contract, system.K);
    fixIsolatedDofs(K, fixedDofs);
    const free = [];
    for (let dof = 0; dof < contract.reducedDofCount; dof += 1) {
      if (!fixedDofs.has(dof)) free.push(dof);
    }
    const map = {
      rows: contract.rows,
      ncols: contract.reducedDofCount,
      columnKeys: contract.reducedDofs.map((row) => row.key),
    };
    const massMatrix = reduceDiagonalMass(mass, map, K.format === 'csc');
    // The polar inertia about the floor center belongs to the free floor.
    // Additional supports change its pivot and generalized inertia.
    const auditMap = groups.length ? diaphragmMap : map;
    const auditMass = groups.length ? reduceDiagonalMass(mass, auditMap, K.format === 'csc') : massMatrix;
    const massAudit = buildDiaphragmMassAudit({ nodes: model.nodes || [], groups, mass, map:auditMap, reducedMass:auditMass });
    return {
      version: MODAL_DIAPHRAGM_VERSION,
      applied: true,
      groups,
      map,
      constraintContract: contract,
      isolatedCoordinates: Array.from(fixedDofs),
      system: { ...system, K, free, fixedDofs, ndof: contract.reducedDofCount, diaphragmMap: map },
      massMatrix,
      massAudit,
      expandVector: (vector) => map.rows.map((row) => row.reduce(
        (sum, [column, coefficient]) => sum + coefficient * (vector[column] || 0),
        0,
      )),
      summary: {
        version: MODAL_DIAPHRAGM_VERSION,
        status: 'available',
        applied: true,
        method: 'exact-affine-constraint-transformation',
        diaphragmCount: groups.length,
        diaphragmIds: groups.map((group) => group.id),
        generalConstraintCount: constraints.length,
        generalConstraintEquationCount: contract.generalConstraintEquationCount,
        ...(groups.length ? {massAuditBasis:'diaphragm-before-support-and-mpc-reduction'} : {}),
        fullDofCount: system.ndof,
        reducedDofCount: contract.reducedDofCount,
        freeDofCount: free.length,
        massReduction: 'transpose(T)-M-T',
        massAuditHash: massAudit.auditHash,
        massConservationPassed: massAudit.passed,
        stiffnessReduction: 'transpose(T)-K-T',
      },
    };
  }

  const map = diaphragmMap;
  const K = system.K.format === 'csc'
    ? reduceSparseStiffness(system.K, map.rows, map.ncols)
    : reduceSystem(system.K, new Array(system.ndof).fill(0), map).K;
  const fixedDofs = new Set(supportReduction.fixedDofs);
  fixIsolatedDofs(K, fixedDofs);
  const free = [];
  for (let dof = 0; dof < map.ncols; dof += 1) {
    if (!fixedDofs.has(dof)) free.push(dof);
  }
  const reducedSystem = {
    ...system,
    K,
    free,
    fixedDofs,
    ndof: map.ncols,
    diaphragmMap: map,
  };

  const massMatrix = reduceDiagonalMass(mass, map, K.format === 'csc');
  const massAudit = buildDiaphragmMassAudit({ nodes: model.nodes || [], groups, mass, map, reducedMass: massMatrix });
  return {
    version: MODAL_DIAPHRAGM_VERSION,
    applied: true,
    groups,
    map,
    system: reducedSystem,
    isolatedCoordinates: Array.from(fixedDofs).filter((i) => !supportReduction.fixedDofs.has(i)),
    massMatrix,
    massAudit,
    expandVector: (vector) => map.rows.map((row) => row.reduce(
      (sum, [column, coefficient]) => sum + coefficient * (vector[column] || 0),
      0,
    )),
    summary: {
      version: MODAL_DIAPHRAGM_VERSION,
      status: 'available',
      applied: true,
      method: 'exact-constraint-transformation',
      diaphragmCount: groups.length,
      diaphragmIds: groups.map((group) => group.id),
      fullDofCount: system.ndof,
      reducedDofCount: map.ncols,
      freeDofCount: free.length,
      massReduction: 'transpose(T)-M-T',
      massAuditHash: massAudit.auditHash,
      massConservationPassed: massAudit.passed,
      stiffnessReduction: 'transpose(T)-K-T',
    },
  };
}

function reduceSparseStiffness(K, rows, size, transform) {
  const reduced = createMutableSparseAccumulator(size);
  const csr = cscToCsr(K);
  // The affine contract computes T' * (K * T). Keep its unrounded coefficients
  // and product order, including when several full DOFs share a coordinate.
  const terms = transform
    ? transform.map((row) => row.flatMap((value, i) => value ? [[i, value]] : []))
    : rows;
  for (let i = 0; i < rows.length; i += 1) {
    if (!terms[i].length) continue;
    const productRow = transform ? new Map() : null;
    for (let p = csr.rowPtr[i]; p < csr.rowPtr[i + 1]; p += 1) {
      const value = csr.values[p];
      for (const [column, cb] of terms[csr.colIdx[p]]) {
        if (productRow) {
          productRow.set(column, (productRow.get(column) || 0) + value * cb);
        } else {
          for (const [row, ca] of terms[i]) addMutableSparseValue(reduced, row, column, ca * value * cb);
        }
      }
    }
    if (productRow) {
      for (const [row, ca] of terms[i]) {
        for (const [column, value] of productRow) addMutableSparseValue(reduced, row, column, ca * value);
      }
    }
  }
  return finalizeMutableSparseAccumulator(reduced);
}

function reduceDiagonalMass(mass, map, sparse) {
  const accumulator = sparse ? createMutableSparseAccumulator(map.ncols) : null;
  const out = sparse ? null : Array.from({ length: map.ncols }, () => new Array(map.ncols).fill(0));
  for (let fullDof = 0; fullDof < map.rows.length; fullDof += 1) {
    const value = Number(mass[fullDof]) || 0;
    if (!(value > 0)) continue;
    for (const [row, rowCoefficient] of map.rows[fullDof]) {
      for (const [column, columnCoefficient] of map.rows[fullDof]) {
        const term = rowCoefficient * value * columnCoefficient;
        if (sparse) addMutableSparseValue(accumulator, row, column, term);
        else out[row][column] += term;
      }
    }
  }
  return sparse ? finalizeMutableSparseAccumulator(accumulator) : out;
}

function fixIsolatedDofs(K, fixedDofs) {
  if (K.format === 'csc') {
    const maxima = new Float64Array(K.rowCount);
    let scale = 1;
    for (let i = 0; i < K.nnz; i += 1) {
      const value = Math.abs(K.values[i]);
      maxima[K.rowIdx[i]] = Math.max(maxima[K.rowIdx[i]], value);
      scale = Math.max(scale, value);
    }
    maxima.forEach((value, dof) => {
      if (value <= scale * 1e-14) fixedDofs.add(dof);
    });
    return;
  }
  const scale = Math.max(1, ...K.map((row) => Math.max(0, ...row.map((value) => Math.abs(value)))));
  const tolerance = scale * 1e-14;
  for (let dof = 0; dof < K.length; dof += 1) {
    if (K[dof].every((value) => Math.abs(value) <= tolerance)) fixedDofs.add(dof);
  }
}
