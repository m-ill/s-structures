import { buildFixedDofs } from '../solver/domain/supportConstraints.js';

// A displayable trace has one physical observation point throughout the
// record. Scalar sums of modal coordinates and reduced vectors have no such
// meaning, even when the stored length unit happens to be metres.
// v1 indexed the unsorted input nodes with an index from the sorted solver
// domain. A stored v1 label can therefore identify the wrong support.
export const LINEAR_THA_POINT_VERSION = 'linear-tha-response-point-v2';
const components = ['displacement','velocity','acceleration','absoluteAcceleration','groundAcceleration'];

export function isLinearThaPoint(point) {
  return point?.version === LINEAR_THA_POINT_VERSION
    && typeof point.nodeId === 'string' && point.nodeId.length > 0
    && ['x', 'y', 'z'].includes(point.direction)
    && point.component === 'u' + point.direction
    && Number.isSafeInteger(point.dof) && point.dof >= 0 && point.dof % 6 === ['x','y','z'].indexOf(point.direction)
    && point.basis === 'relative-to-ground'
    && ['m', 'mm', 'cm', 'ft', 'in'].includes(point.displacementUnit);
}

// Scan all integration steps, before any plotting or table window. In a tie
// retain the earliest step and preserve the sign of the governing value.
export function linearThaExtrema(rows, component) {
  const read = component === 'groundAcceleration'
    ? row => row.groundAcceleration : row => row.response?.[component];
  let minimum, maximum, absolutePeak;
  for (const row of rows) {
    const value = read(row);
    if (!Number.isFinite(value)) return null;
    if (!minimum || value < read(minimum)) minimum = row;
    if (!maximum || value > read(maximum)) maximum = row;
    if (!absolutePeak || Math.abs(value) > Math.abs(read(absolutePeak))) absolutePeak = row;
  }
  if (!absolutePeak) return null;
  const snapshot = row => ({step:row.step,time:row.time,value:read(row)});
  return {minimum:snapshot(minimum), maximum:snapshot(maximum), absolutePeak:snapshot(absolutePeak)};
}

export function linearThaResponsePeaks(rows) {
  return Object.fromEntries(components.map(key => [key,linearThaExtrema(rows,key)]));
}

export function linearThaResponsePoint(payload, model = null) {
  const point = payload?.responsePoint;
  const order = payload?.responseNodeIds;
  if (!isLinearThaPoint(point) || point.direction !== payload.direction
    || payload.energy?.qualified !== true || payload.responseScope !== 'fixed-relative-node-component'
    || !['modal','direct'].includes(payload.integration)
    || !Array.isArray(order) || order[Math.floor(point.dof / 6)] !== point.nodeId
    || new Set(order).size !== order.length
    || !Array.isArray(payload.rows) || payload.rows.length < 2
    || payload.rows.length !== payload.record?.sampleCount) return null;
  if (model) {
    if (model.nodes?.length !== order.length) return null;
    const byId = new Map(model.nodes.map(node => [node.id,node]));
    if (order.some(id => !byId.has(id))
      || buildFixedDofs([byId.get(point.nodeId)]).has(point.dof%6)) return null;
  }
  const length = point.displacementUnit;
  const units = payload.units;
  if (units?.time !== 's' || units?.displacement !== length || units?.velocity !== length + '/s'
    || units?.relativeAcceleration !== length + '/s^2' || units?.absoluteAcceleration !== length + '/s^2'
    || units?.groundAcceleration !== length + '/s^2') return null;
  const dt = payload.time?.dt;
  if (!Number.isFinite(dt) || dt <= 0) return null;
  for (let i = 0; i < payload.rows.length; i++) {
    const row = payload.rows[i];
    if (row?.step !== i || !Number.isFinite(row.time) || row.time !== i * dt
      || !Number.isFinite(row.groundAcceleration) || !Number.isFinite(row.response?.displacement)
      || !Number.isFinite(row.response.velocity) || !Number.isFinite(row.response.acceleration)
      || row.response.absoluteAcceleration !== row.response.acceleration + row.groundAcceleration) return null;
    const displacement = payload.integration === 'direct' ? row.fullDisplacement?.[point.dof] : row.displacement;
    if (displacement !== row.response.displacement) return null;
  }
  for (const component of components) {
    const measured = linearThaExtrema(payload.rows,component), saved = payload.responsePeaks?.[component];
    if (!measured || !saved) return null;
    for (const key of ['minimum','maximum','absolutePeak']) {
      if (saved[key]?.step !== measured[key].step || saved[key].time !== measured[key].time
        || saved[key].value !== measured[key].value) return null;
    }
  }
  return payload.maxDisplacement === Math.abs(payload.responsePeaks.displacement.absolutePeak.value) ? point : null;
}

export function formatLinearThaPeak(point, value) {
  if (!isLinearThaPoint(point) || !Number.isFinite(value) || value < 0) return '-';
  return point.nodeId + ' ' + point.component + ' ' + Number(value.toPrecision(7)) + ' ' + point.displacementUnit;
}
