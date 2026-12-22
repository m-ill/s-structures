import { rigidDiaphragmIssues } from '../../core/rigidDiaphragmValidation.js';
import { stableHash } from '../../core/stableHash.js';
import { matVec } from '../linear3dElement.js';
import { reduceConstraintVector } from '../domain/constraintSystem.js';

// Apply the same coordinate choice at every load step. Only exact, unloaded,
// zero rows AND columns of the elastic reference may be omitted. In particular
// never prune a tangent mode that goes soft under compression.
export function compactIsolatedCoordinates(seed, F) {
  const source = seed.constraint;
  const matrix = seed.constrainedKt;
  if (!source || !matrix) return { ok: true, constraint: source };
  const isolated = [];
  const retained = [];
  matrix.forEach((row, i) => {
    const unused = row[i] === 0 && row.every(v => v === 0) && matrix.every(other => other[i] === 0);
    (unused ? isolated : retained).push(i);
  });
  if (!isolated.length) return { ok: true, constraint: source };
  const offset = matVec(seed.Kt, source.prescribed);
  const rhs = reduceConstraintVector(source, F.map((v, i) => v - offset[i]));
  const loaded = isolated.find(i => rhs[i] !== 0);
  if (loaded !== undefined) {
    return { ok: false, reason: 'DIRECT_PDELTA_LOADED_ISOLATED_DOF', key: source.reducedDofs[loaded].key };
  }
  const indices = new Map(retained.map((column, i) => [column, i]));
  const reducedDofs = retained.map((index, i) => ({ ...source.reducedDofs[index], index: i }));
  const isolatedKeys = isolated.map(i => source.reducedDofs[i].key);
  const constraint = {
    ...source,
    hash: stableHash({ fullContract: source.hash, isolatedKeys }).slice(0, 24),
    reducedDofCount: retained.length, reducedDofs, isolatedKeys,
    freeColumns: retained.map(i => source.freeColumns[i]),
    rows: source.rows.map(row => row.filter(([j]) => indices.has(j)).map(([j, c]) => [indices.get(j), c])),
    transform: source.transform?.map(row => retained.map(j => row[j])),
  };
  return { ok: true, constraint, matrix: retained.map(i => retained.map(j => matrix[i][j])) };
}

export function directDiaphragmIssues(model) {
  return rigidDiaphragmIssues(model).map(issue => ({ ...issue, code: 'DIRECT_' + issue.code }));
}

// A reduced index is not a node's six-component DOF index.
export function constraintCoordinateKinds(constraint) {
  return constraint.reducedDofs.map(row => {
    const component = row.key.split(':').at(-1);
    return ['rx', 'ry', 'rz', '3', '4', '5'].includes(component) ? 'rotation' : 'translation';
  });
}

export function directMemoryAdmission(model, options = {}) {
  const fullDofs = (model.nodes?.length || 0) * 6;
  // Conservative admission estimate for nested JS matrices, transforms and
  // simultaneous scratch. This is not a measurement of actual heap usage.
  const estimatedBytes = 240 * fullDofs ** 2;
  const maxBytes = options.maxWorkingBytes ?? model.analysisSettings?.maxWorkingBytes ?? 512 * 1024 ** 2;
  return { ok: Number.isFinite(maxBytes) && maxBytes > 0 && estimatedBytes <= maxBytes,
    fullDofs, estimatedBytes, maxBytes, basis: 'conservative-dense-working-set-estimate' };
}
