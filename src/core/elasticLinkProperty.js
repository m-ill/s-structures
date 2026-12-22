// The property registry is shared with nonlinear models. Resolve the actual
// assignment before any linear solver consumes a nominal stiffness vector.
const ELASTIC_TYPES = new Set([
  'link', 'elastic', 'linear', 'linearelastic', 'elasticlink', 'twonodelink',
  'elastic6dof', 'elasticlink6dof', 'linearelastic6dof',
]);

function finite(value) {
  return (typeof value === 'number' || (typeof value === 'string' && value.trim()))
    && Number.isFinite(Number(value));
}

export function resolveElasticLinkProperty(link, registry) {
  const failure = (reason, message) => ({ ok: false, reason, message });
  const reference = link.propertyId || link.linkPropertyId || link.propId;
  const property = link.property || (reference && registry.get(reference));
  if (!property && (reference || !link.stiffness)) {
    return failure('ELASTIC_LINK_PROPERTY_MISSING', 'Elastic link requires a valid property reference or a stiffness vector.');
  }
  if (['blocked', 'unsupported'].includes(property?.qualification)) {
    return failure('ELASTIC_LINK_PROPERTY_BLOCKED', 'The assigned link is marked blocked or unsupported.');
  }
  for (const type of [link.type, property?.type]) {
    if (type && !ELASTIC_TYPES.has(String(type).toLowerCase().replace(/[ _-]/g, ''))) {
      return failure('ELASTIC_LINK_BEHAVIOR_UNSUPPORTED', 'Only linear elastic link properties are supported.');
    }
  }
  const params = property?.parameters || property || {};
  const stiffness = link.stiffness ?? params.stiffness;
  if (!Array.isArray(stiffness) || stiffness.length !== 6
    || Array.from(stiffness).some(value => !finite(value) || Number(value) < 0)) {
    return failure('ELASTIC_LINK_STIFFNESS_INVALID', 'Provide six finite nonnegative link stiffnesses.');
  }
  const betaDeg = link.betaDeg ?? params.betaDeg ?? 0;
  if (!finite(betaDeg)) return failure('ELASTIC_LINK_BETA_INVALID', 'Elastic link betaDeg must be finite.');
  const shearDist = link.shearDist ?? params.shearDist ?? 0.5;
  if (!finite(shearDist) || shearDist < 0 || shearDist > 1) {
    return failure('ELASTIC_LINK_SHEAR_DISTANCE_INVALID', 'Elastic link shearDist must be between zero and one.');
  }
  const nearVerticalTolerance = link.nearVerticalTolerance ?? params.nearVerticalTolerance ?? 1e-8;
  if (!finite(nearVerticalTolerance) || !(nearVerticalTolerance > 0 && nearVerticalTolerance < 1)) {
    return failure('ELASTIC_LINK_TOLERANCE_INVALID', 'Elastic link orientation tolerance must be strictly between zero and one.');
  }
  return { ok: true, propertyId: property?.id || reference || null,
    input: { stiffness, betaDeg, shearDist, nearVerticalTolerance } };
}
