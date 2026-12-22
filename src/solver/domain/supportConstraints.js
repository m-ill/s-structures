export const SUPPORT_CONSTRAINT_VERSION = 'p8-m1-support-constraint-v1';
export const STRUCTURAL_DOF_KEYS = Object.freeze(['ux', 'uy', 'uz', 'rx', 'ry', 'rz']);
export const LEGACY_SETTLEMENT_KEYS = Object.freeze(['kx', 'ky', 'kz', 'krx', 'kry', 'krz']);

// An explicit boundary condition adds a restraint. A settlement moves an
// existing restraint (or spring base). Never let one record mask the other.
export function supportMotionIssue(node) {
  if (node.prescribed == null && node.prescribedDisplacement == null && node.settlement == null) return null;
  const explicit = node.prescribedDisplacement ?? node.prescribed;
  const settlement = node.settlement;
  const fail = (code, message, component) => ({ code, message, nodeId: node.id, component });
  if ((node.prescribed != null && node.prescribedDisplacement != null)
    || (explicit != null && settlement != null && node.support !== 'spring')) {
    return fail('PRESCRIBED_DISPLACEMENT_CONFLICT',
      'Use one displacement record per node. A spring base settlement is independent.');
  }
  for (const [values, isSettlement] of [[explicit, false], [settlement, true]]) {
    if (values == null) continue;
    if (!record(values) || !Object.keys(values).length) {
      return fail('INVALID_PRESCRIBED_DISPLACEMENT', 'A displacement record must contain at least one structural DOF.');
    }
    const used = new Set();
    for (const [key, value] of Object.entries(values)) {
      const i = Math.max(STRUCTURAL_DOF_KEYS.indexOf(key), LEGACY_SETTLEMENT_KEYS.indexOf(key));
      if (i < 0 || used.has(i)) {
        return fail('INVALID_PRESCRIBED_DISPLACEMENT', 'Displacements must use unique structural DOFs.', key);
      }
      if (!Number.isFinite(value)) return issue('NONFINITE_PRESCRIBED_DISPLACEMENT', node.id, key, value);
      used.add(i);
      if (!isSettlement) continue;
      if (node.support === 'spring') {
        if (value !== 0 && !(Number(node.spring?.[LEGACY_SETTLEMENT_KEYS[i]]) > 0)) {
          return fail('SPRING_SETTLEMENT_WITHOUT_STIFFNESS', 'A spring settlement requires positive stiffness in the same direction.', key);
        }
      } else if (!buildFixedDofs([node]).has(i)) {
        return fail('PRESCRIBED_DISPLACEMENT_DOF_NOT_RESTRAINED',
          'Settlement requires fixed or spring support, or a restrained DOF on a pin, roller or custom support.', key);
      }
    }
  }
  return null;
}

export function buildFixedDofs(nodes = []) {
  const fixedDofs = new Set();
  nodes.forEach((node, nodeIndex) => {
    const base = nodeIndex * 6;
    if (node.support === 'fixed') {
      for (let component = 0; component < 6; component += 1) fixedDofs.add(base + component);
    } else if (node.support === 'pin') {
      fixedDofs.add(base);
      fixedDofs.add(base + 1);
      fixedDofs.add(base + 2);
    } else if (node.support === 'roller') {
      fixedDofs.add(base + 2);
    } else if (node.support === 'custom' && Array.isArray(node.fix)) {
      node.fix.slice(0, 6).forEach((isFixed, component) => {
        if (isFixed) fixedDofs.add(base + component);
      });
    }
  });
  return fixedDofs;
}

export function collectPrescribedDofs(nodes = [], fixedDofs = buildFixedDofs(nodes)) {
  const entries = [];
  const errors = [];
  nodes.forEach((node, nodeIndex) => {
    const invalid = supportMotionIssue(node);
    if (invalid) {
      errors.push(invalid);
      return;
    }
    const explicit = record(node.prescribedDisplacement)
      ? node.prescribedDisplacement
      : record(node.prescribed) ? node.prescribed : null;
    const settlement = node.support === 'spring' ? null : (record(node.settlement) ? node.settlement : null);
    const source = explicit || settlement;
    if (!source) return;
    STRUCTURAL_DOF_KEYS.forEach((key, component) => {
      const legacyKey = LEGACY_SETTLEMENT_KEYS[component];
      if (!Object.hasOwn(source, key) && !Object.hasOwn(source, legacyKey)) return;
      const fullDof = nodeIndex * 6 + component;
      const value = Number(source[key] ?? source[legacyKey]);
      if (!Number.isFinite(value)) {
        errors.push(issue('NONFINITE_PRESCRIBED_DISPLACEMENT', node.id, key, source[key] ?? source[legacyKey]));
        return;
      }
      if (!explicit && !fixedDofs.has(fullDof)) {
        errors.push(issue('PRESCRIBED_DISPLACEMENT_DOF_NOT_RESTRAINED', node.id, key, value));
        return;
      }
      fixedDofs.add(fullDof);
      entries.push({ nodeId: node.id, component: key, fullDof, value, source: explicit ? 'prescribed' : 'settlement' });
    });
  });
  entries.sort((a, b) => a.fullDof - b.fullDof);
  return { ok: errors.length === 0, entries, errors };
}

function issue(code, nodeId, component, value) {
  return {
    code,
    nodeId,
    component,
    value,
    message: `${nodeId}.${component} has invalid prescribed displacement data.`,
  };
}

function record(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
