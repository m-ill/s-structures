// Validate the unrounded sum. The legacy combined RSA row clamps the ratio
// to 1 and cannot reveal an invalid excess. A direct integrator acts on the
// full system, so it need not retain a participating mode in this direction.
export const PARTICIPATION_CEILING = 1 + 1e-7;
export const NEGLIGIBLE_PARTICIPATION = 1e-12;
export function directionalMass(analysis, direction, {direct = false} = {}) {
  const index = ['x','y','z'].indexOf(direction);
  const totalMass = analysis.mass?.total?.[index];
  if (!Number.isFinite(totalMass) || totalMass <= 0) return {reason:'DYNAMIC_DIRECTIONAL_MASS_MISSING'};
  let participatingMassRatio = 0;
  for (const mode of analysis.modes || []) {
    const value = mode?.participation?.[direction]?.massRatio;
    if (!Number.isFinite(value) || value < 0) return {reason:'DYNAMIC_MASS_PARTICIPATION_INVALID'};
    participatingMassRatio += value;
  }
  if (participatingMassRatio > PARTICIPATION_CEILING) return {reason:'DYNAMIC_MASS_PARTICIPATION_INVALID'};
  if (!direct && participatingMassRatio === 0) return {reason:'DYNAMIC_NO_PARTICIPATING_MODE'};
  if (!direct && participatingMassRatio <= NEGLIGIBLE_PARTICIPATION) return {reason:'DYNAMIC_PARTICIPATION_NEGLIGIBLE'};
  return {direction,totalMass,participatingMassRatio};
}
