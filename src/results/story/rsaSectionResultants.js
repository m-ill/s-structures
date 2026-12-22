// Signed nodal inertia wrenches are transported to each cut *before* modal
// combination. The existing P7 lateral-force lever arm remains a separate trace.
const version = 'elastic-rsa-story-section-v1';
const fields = ['Fx', 'Fy', 'Fz', 'Mx', 'My', 'Mz'];

export function sectionReview(units, reason = null) {
  const force = units.storyShear;
  const moment = units.overturning;
  return {
    version,
    status: reason ? 'unsupported' : 'available',
    designBlocked: true,
    reviewOnly: true,
    reason: reason || 'RSA_STORY_SECTION_REVIEW_ONLY',
    source: reason ? null : 'verified-signed-modal-inertia-force-vector',
    reference: 'upper-floor geometric center projected onto the story base, global XYZ',
    signConvention: 'sum of signed inertia loads above the cut, right-hand (p - reference) x F + M per mode, unsigned component peaks after combination',
    units: { referencePoint: units.height, Fx: force, Fy: force, Fz: force, Mx: moment, My: moment, Mz: moment },
  };
}

export function sectionInputStatus(directions, units, model, rsa) {
  const moment = units.overturning;
  const force = units.storyShear;
  const length = units.height;
  if (typeof moment !== 'string' || moment.replace(/[·*]/g, '.') !== force + '.' + length
    || (rsa.units?.moment !== undefined && rsa.units.moment !== moment)
    || (model.units?.length !== undefined && model.units.length !== length)
    || (model.units?.force !== undefined && model.units.force !== force)) return 'RSA_STORY_SECTION_UNITS_MISMATCH';
  for (const { responses } of directions) {
    for (const response of responses) {
      if (!response.inertiaForceVector) return 'RSA_STORY_SECTION_RAW_SIX_DOF_UNAVAILABLE';
      const rows = response.nodalInertiaForces ?? response.inertiaForces;
      if (rows.some((row) => (row.unit !== undefined && row.unit !== force)
        || (row.rotationalUnit !== undefined && row.rotationalUnit !== moment)
        || (row.dimension !== undefined && row.dimension !== 'force')
        || (row.rotationalDimension !== undefined && row.rotationalDimension !== 'moment'))) {
        return 'RSA_STORY_SECTION_UNITS_MISMATCH';
      }
    }
  }
  return null;
}

function addAt(cut, point, force, moment, reference) {
  const dx = (point.x ?? 0) - reference.x;
  const dy = (point.y ?? 0) - reference.y;
  const dz = (point.z ?? 0) - reference.z;
  cut.force[0] += force[0];
  cut.force[1] += force[1];
  cut.force[2] += force[2];
  cut.moment[0] += moment[0] + dy * force[2] - dz * force[1];
  cut.moment[1] += moment[1] + dz * force[0] - dx * force[2];
  cut.moment[2] += moment[2] + dx * force[1] - dy * force[0];
}

// One roof-to-base pass per mode. Transport the already accumulated upper
// resultant once, including the horizontal offset between successive cuts.
export function modalSectionCuts(stories, nodeById, responseMap, effects) {
  const cuts = new Array(stories.length);
  for (let i = stories.length - 1; i >= 0; i -= 1) {
    const referencePoint = { ...effects[i].center, z: stories[i].baseZ };
    const cut = { referencePoint, force: [0, 0, 0], moment: [0, 0, 0] };
    const above = cuts[i + 1];
    if (above) addAt(cut, above.referencePoint, above.force, above.moment, referencePoint);
    for (const id of stories[i].nodeIds) {
      const row = responseMap.force.get(id);
      addAt(cut, nodeById.get(id), row.translation, row.rotation, referencePoint);
    }
    cuts[i] = cut;
  }
  return cuts;
}

export function combinedSection(cuts, index, combine, scaleFactor) {
  const beforeValue = {};
  const result = {
    referencePoint: cuts[0][index].referencePoint,
    designBlocked: true,
    reviewOnly: true,
    scaleFactor,
    beforeValue,
  };
  for (const [component, key] of fields.entries()) {
    const quantity = component < 3 ? 'force' : 'moment';
    beforeValue[key] = combine((mode) => cuts[mode][index][quantity][component % 3]);
    result[key] = beforeValue[key] * scaleFactor;
  }
  return result;
}
