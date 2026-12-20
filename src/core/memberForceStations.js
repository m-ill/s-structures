// A force tuple belongs to a single solved combination and one station. Envelope
// components can have different origins and cannot form a simultaneous tuple.
const COMPONENTS = ['N', 'Vy', 'Vz', 'Tq', 'My', 'Mz'];
const invalid = code => ({ ok: false, code, designTransferAllowed: false });
const validId = id => typeof id === 'string' && !!id.trim() &&
  !['__proto__', 'constructor', 'prototype'].includes(id);

export function memberForceStations(payload, query = {}, useSecondOrder = false) {
  const { comboId, memberId, offset = 0, limit = 25 } = query || {};
  if (!validId(comboId) || ['ENV', 'ENVELOPE', 'PDELTA_ENVELOPE'].includes(comboId)) {
    return invalid('SINGLE_COMBINATION_REQUIRED');
  }
  if (!validId(memberId)) return invalid('MEMBER_ID_REQUIRED');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return invalid('INVALID_LIMIT');
  if (!Number.isSafeInteger(offset) || offset < 0) return invalid('INVALID_OFFSET');

  const family = useSecondOrder ? payload?.pDelta : payload;
  if (!payload?.ok || !family?.byCombo) return invalid('RESULT_REQUIRED');
  if (!Object.hasOwn(family.byCombo, comboId)) return invalid('COMBINATION_NOT_FOUND');
  const entry = family.byCombo[comboId];
  const result = useSecondOrder ? entry?.result : entry;
  if (!result?.ok || entry?.ok === false || result.isEnvelope ||
      (result.comboId != null && result.comboId !== comboId) ||
      (result.combo?.id != null && result.combo.id !== comboId)) {
    return invalid('COMBINATION_RESULT_UNAVAILABLE');
  }
  if (!Object.hasOwn(result.memberResults || {}, memberId)) return invalid('MEMBER_RESULT_NOT_FOUND');
  const member = result.memberResults[memberId];
  const { xs, stationSides, ax, L } = member || {};
  if ((member?.memberId != null && member.memberId !== memberId) ||
      !Array.isArray(xs) || !xs.length || !Number.isFinite(L) || L <= 0 ||
      !['x', 'y', 'z'].every(key => isVector(ax?.[key])) ||
      COMPONENTS.some(key => !Array.isArray(member[key]) || member[key].length !== xs.length) ||
      (stationSides != null && (!Array.isArray(stationSides) || stationSides.length !== xs.length))) {
    return invalid('MEMBER_FORCE_DATA_INVALID');
  }
  if (offset >= xs.length) return invalid('INVALID_OFFSET');
  const end = Math.min(xs.length, offset + limit);
  const stations = [];
  for (let index = offset; index < end; ++index) {
    const x = xs[index], side = stationSides?.[index] ?? 'point';
    if (!Number.isFinite(x) || x < 0 || x > L + 1e-9 * Math.max(1, L) ||
        (index > 0 && (x < xs[index - 1] || (x === xs[index - 1] &&
          !(stationSides?.[index - 1] === 'left' && side === 'right')))) ||
        !['point', 'left', 'right'].includes(side) ||
        COMPONENTS.some(key => !Number.isFinite(member[key][index]))) {
      return invalid('MEMBER_FORCE_DATA_INVALID');
    }
    const row = { index, x, t: x / L, side };
    for (const key of COMPONENTS) row[key] = member[key][index];
    stations.push(row);
  }
  return {
    ok: true, comboId, memberId, resultId: useSecondOrder ? 'PDELTA:' + comboId : comboId,
    method: useSecondOrder ? family.method || 'legacy' : 'off',
    axes: 'member-local', signConvention: 'solver-native', axialPositive: 'tension',
    quantity: 'section-forces', stationOrigin: 'flexible-i', length: L,
    localAxes: { x: [...ax.x], y: [...ax.y], z: [...ax.z] },
    flexibleStart: coordinates(ax.flexibleStart), flexibleEnd: coordinates(ax.flexibleEnd),
    units: { length: 'm', force: 'kN', moment: 'kN.m' },
    offset, limit, total: xs.length, truncated: end < xs.length, stations,
    // Reading samples conveys no authority to use them as a design package.
    designTransferAllowed: false, referenceOnly: true,
  };
}

function isVector(value) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

function coordinates(point) {
  const xyz = [point?.x, point?.y, point?.z ?? 0];
  return isVector(xyz) ? xyz : null;
}
