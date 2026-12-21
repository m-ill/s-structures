// Reconstructed structural test input, versioned independently of RUN-001 and
// pilot-r5. The original Product Book is not part of this repository.
// Sources: docs/archive/phase21/PILOT_RETEST_REPORT.md, docs/reviews/
// RC_AUTODESIGN_GAP_20260911.md and the archived phase21-pilot-review.json
// (member stations, IDs, load patterns). Inferred load allocation, dimensions
// and effective seismic weight below are test assumptions, not code criteria.
import { createModel } from '../../src/core/model.js';
import { createProductBook } from '../../src/ui/indexNativePersistence.js';

export const RECONSTRUCTION = 'p21-browser-reconstruction-v1';
const height = [0, 3.6, 3, 3];
const z = [0, 3.6, 6.6, 9.6];
const n = (level, x, y) => `N${level}${x}${y}`;
const spanX = 4.6, spanY = 3.4;
const floorArea = 36; // Nominal 5 x 7.2 m plan including slab overhang.
const columnWeight = 0.4 * 0.4 * 24;
const beamWeight = 0.3 * (0.5 - 0.15) * 24; // Slab already counted in floor dead load.
const slab = [0, 8, 8, 6];
const levels = [1, 2, 3];

export function reconstructionBook() {
  const m = createModel();
  m.meta = {projectId: 'P21-RECONSTRUCTION-V1'};
  m.analysisSettings.includeSelfWeight = false;
  m.loadCases = Object.entries({
    D: 'dead', L: 'live', S: 'snow', EX: 'seismic', EY: 'seismic', WX: 'wind', WY: 'wind',
  }).map(([id, type]) => ({id, name: id, type}));
  m.massSources = [{id: 'MS-D', name: 'Explicit dead load', version: 1,
    includeNodeMass: false, includeMemberMass: false,
    components: [{caseId: 'D', factor: 1}], combos: []}];
  m.nodes = [];
  m.members = [];
  m.loads = [];
  m.diaphragms = [];
  const member = (id, n1, n2, secId) => m.members.push({id, n1, n2, type: 'frame', matId: 'concrete', secId});
  const load = (name, data) => m.loads.push({id: `P${m.loads.length + 1}`, case: name, ...data});
  const weights = levels.map(k => floorArea * slab[k] + (3 * spanX + 4 * spanY) * beamWeight
    + 6 * columnWeight * (height[k] + (height[k + 1] || 0)) / 2);
  // Lump half each column at its ends. Weight applied to the fixed base does
  // contribute to D reactions, but not to the three elevated floor masses.
  const baseShear = 0.15 * weights.reduce((s, w) => s + w, 0);
  const weightedHeight = weights.reduce((s, w, i) => s + w * z[i + 1], 0);
  for (const k of [0, ...levels]) {
    const nodeIds = [];
    const earthquake = k && baseShear * weights[k - 1] * z[k] / weightedHeight;
    for (const i of [0, 1]) for (const j of [0, 1, 2]) {
      const id = n(k, i, j);
      m.nodes.push({id, x: i * spanX, y: j * spanY, z: z[k], ...(k ? {} : {support: 'fixed'})});
      nodeIds.push(id);
      if (!k) continue;
      const lower = n(k - 1, i, j);
      member(`C${k}${i}${j}`, lower, id, 'rcsq400');
      for (const node of [lower, id]) {
        load('D', {type: 'nodal', node, dir: '-z', P: height[k] * columnWeight / 2});
      }
      for (const [name, dir, force] of [
        ['WX', '+x', 7.2 * height[k]], ['WY', '+y', 5 * height[k]],
        ['EX', '+x', earthquake], ['EY', '+y', earthquake],
      ]) load(name, {type: 'nodal', node: id, dir, P: force / 6});
    }
    if (!k) continue;
    m.diaphragms.push({id: `F${k}`, type: 'rigid', nodeIds});
    // Distribute each floor's tributary area 1:2:1 to the three X beams.
    for (const j of [0, 1, 2]) {
      const id = `BX${k}${j}`, width = floorArea * (j === 1 ? 0.5 : 0.25) / spanX;
      member(id, n(k, 0, j), n(k, 1, j), 'rc3050');
      load('D', {type: 'udl', member: id, dir: '-z', w: beamWeight + slab[k] * width});
      // SLS-G minus D gives equal end reactions of 18, 18 and 9 kN
      // on each occupied floor. The tributary areas are 9, 18 and 9 m².
      const variablePressure = k === 3 ? 1 : [4, 2, 2][j];
      load(k === 3 ? 'S' : 'L', {type: 'udl', member: id, dir: '-z', w: variablePressure * width});
    }
    for (const i of [0, 1]) for (const j of [0, 1]) {
      const id = `BY${k}${i}${j}`;
      member(id, n(k, i, j), n(k, i, j + 1), 'rc3050');
      load('D', {type: 'udl', member: id, dir: '-z', w: beamWeight});
    }
  }
  const factors = {
    'D-ONLY': {D: 1}, 'SLS-G': {D: 1, L: 1, S: 1},
    'ULS-G1': {D: 1.4}, 'ULS-G2': {D: 1.2, L: 1.6, S: 0.5},
  };
  for (const lateral of ['EX', 'EY', 'WX', 'WY']) for (const [suffix, sign] of [['P', 1], ['N', -1]]) {
    factors[`MAX-${lateral}-${suffix}`] = {D: 1.2, L: 1, ...(lateral.startsWith('W') ? {S: 0.5} : {}), [lateral]: sign};
    factors[`MIN-${lateral}-${suffix}`] = {D: 0.9, [lateral]: sign};
  }
  m.loadCombinations = Object.keys(factors).sort().map(id => ({
    id, name: id, type: ['SLS-G', 'D-ONLY'].includes(id) ? 'service' : 'strength', factors: factors[id],
  }));
  m.analysisCases = m.loadCombinations.map(({id}) => ({
    id: `A-${id}`, name: id, kind: 'static', settings: {comboId: id, pDeltaMethod: 'off'},
  }));
  for (const axis of ['X', 'Y']) m.analysisCases.push({
    id: `A-DIRECT-${axis}`, name: `Direct ${axis}`, kind: 'static',
    settings: {comboId: `MAX-E${axis}-P`, pDeltaMethod: 'direct'},
  });
  // Fixed fixture timestamp makes the serialized Book reproducible.
  return createProductBook(m, {fixtureVersion: RECONSTRUCTION,
    title: RECONSTRUCTION, savedAt: '2026-12-21T00:00:00.000Z'});
}
