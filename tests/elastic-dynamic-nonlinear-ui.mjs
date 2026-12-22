import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSteelSectionMesh, validateFiberSectionMesh } from '../src/nonlinear/fiber/sectionMesh.js';
import { buildMemberFiberInteraction, createMemberFiberInteractionCacheIdentity } from '../src/nonlinear/fiber/memberInteraction.js';
import { parseNonlinearMotion } from '../src/ui/indexNonlinearMotion.js';
import { nonlinearStopMessage } from '../src/ui/indexNonlinearStatus.js';
import { stageDesignInputCommand, existingNodalMassSummary } from '../src/modeling/designInputCommands.js';
import { buildMassSourceTrace } from '../src/loads/loadsV2.js';
import { resolveDynamicMassSource } from '../src/dynamics/dynamicMassSource.js';

// Hyundai Steel Products Guide, Part 02, H Section, metric KS/JIS '90,
// PDF pages 7–8. Source and restrictions are recorded in docs/elastic/DYNAMICS.md.
const sections = [
  [200, 100, 5.5, 8, 11, 27.16, 1840, 134, 5e-8],
  [300, 150, 6.5, 9, 13, 46.78, 7210, 508, 9e-8],
  [400, 200, 8, 13, 16, 84.12, 23700, 1740, 37e-8],
  [500, 200, 10, 16, 20, 114.2, 47800, 2140, 70e-8],
];
function section([H, B, tw, tf, r, area, Ix, Iy, J]) {
  return {
    id: 'h' + H, type: 'H', version: 1, dims: { H, B, tw, tf },
    name: `H-${H}×${B}×${tw}×${tf}`, A: area / 1e4, Iz: Ix / 1e8, Iy: Iy / 1e8, J,
  };
}
function close(actual, expected, tolerance = 2e-10) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance * Math.abs(expected),
    `${actual} differs from ${expected} by more than ${tolerance} relative`);
}
// Independent closed form. A web and two flanges plus four squares less
// quarter circles; u runs from the flange face towards the section centre.
function closedForm([H, B, tw, tf, r]) {
  const h = H / 2 - tf, b = tw / 2;
  const area = (1 - Math.PI / 4) * r ** 2;
  const q = (5 / 6 - Math.PI / 4) * r ** 3;
  const i = (1 - 5 * Math.PI / 16) * r ** 4;
  return {
    A: (2 * tf * B + tw * (2 * h) + 4 * area) * 1e-6,
    Iz: ((B * H ** 3 - (B - tw) * (2 * h) ** 3) / 12 + 4 * (h * h * area - 2 * h * q + i)) * 1e-12,
    Iy: ((2 * tf * B ** 3 + (2 * h) * tw ** 3) / 12 + 4 * (b * b * area + 2 * b * q + i)) * 1e-12,
  };
}

test('Four legacy H sections use documented fillets and preserve the original catalogue values', () => {
  for (const row of sections) {
    const src = section(row), original = structuredClone(src);
    for (const thickness of [1, 2, 5, 12]) {
      const mesh = buildSteelSectionMesh(src, { refinement: { thickness } });
      assert.equal(validateFiberSectionMesh(mesh).ok, true);
      assert.deepEqual(src, original);
      assert.equal(mesh.sourceSnapshot.J, src.J);
      assert.match(mesh.topology.rootFillet.reference, /^https:\/\/www\.hyundai-steel\.com\//);
      close(mesh.topology.rootFillet.radius, row[4] * 1e-3);
      for (const [key, value] of Object.entries(closedForm(row))) {
        close(mesh.summary[key], value);
        assert.ok(mesh.sourcePropertyAudit.rows[key].relativeError <= 0.005);
      }
      for (const key of ['centroidY', 'centroidZ', 'Iyz']) assert.ok(Math.abs(mesh.summary[key]) < 1e-15);
      for (const f of mesh.fibers.filter(cell => cell.region === 'root-fillet')) {
        assert.ok(f.area > 0);
        assert.ok(f.y >= f.bounds.minY && f.y <= f.bounds.maxY && f.z >= f.bounds.minZ && f.z <= f.bounds.maxZ);
      }
    }
  }
});

test('Nonmatching sections stay sharp or use their own explicit dimension; invalid geometry fails', () => {
  const src = section(sections[1]);
  for (const change of [
    { id: 'custom' }, { name: 'other' }, { version: 2 },
    { source: { db: 'external-table' } }, { A: src.A * 1.01 },
    { Iy: src.Iy * 1.01 }, { Iz: src.Iz * 1.01 }, { dims: { ...src.dims, tw: 6.7 } },
  ]) {
    const mesh = buildSteelSectionMesh({ ...src, ...change });
    assert.equal(mesh.topology.rootFillet, undefined);
  }
  const explicit = r => buildSteelSectionMesh({ ...src, dims: { ...src.dims, r } });
  close(explicit(0).summary.A, 4533e-6);
  close(explicit(9).summary.A, (4533 + (4 - Math.PI) * 81) * 1e-6);
  assert.throws(() => explicit(-5), { code: 'FIBER_GEOMETRY_INVALID_RADIUS' });
  assert.throws(() => explicit(74), { code: 'FIBER_GEOMETRY_OVERLAP' });
  const metre = buildSteelSectionMesh({
    type: 'H', paramsUnits: { length: 'm' }, dims: { H: 0.3, B: 0.15, tw: 0.0065, tf: 0.009, r: 0.013 },
  });
  close(metre.summary.Iz, closedForm(sections[1]).Iz);
});

test('First-yield interaction at all 96 H-section samples agrees with direct fibre stress equilibrium', () => {
  const model = {
    materials: [{ id: 'steel', version: 1, kind: 'steel', E: 205000, G: 79000, Fy: 235, Fu: 400 }],
    sections: sections.map(section),
  };
  for (const src of model.sections) {
    const member = { id: 'M', matId: 'steel', secId: src.id };
    const key = createMemberFiberInteractionCacheIdentity(model, member);
    assert.equal(key.options.sourcePropertyTolerance, 0.005);
    const { mesh, surface } = buildMemberFiberInteraction(model, member);
    assert.equal(surface.validation.ok, true);
    assert.equal(surface.levels.length, 3);
    const sum = (f) => mesh.fibers.reduce((total, cell) => total + cell.area * f(cell), 0);
    const area = sum(() => 1), iy = sum(f => f.z ** 2), iz = sum(f => f.y ** 2);
    for (const level of surface.levels) {
      assert.equal(level.points.length, 8);
      for (const point of level.points) {
        const maxStress = Math.max(...mesh.fibers.map(f => Math.abs(
          level.axialForce / area + point.My * f.z / iy + point.Mz * f.y / iz)));
        close(maxStress, 235e6, 1e-7);
      }
    }
  }
  const copy = structuredClone(model);
  copy.sections[1].Iz *= 1.2;
  assert.throws(() => buildMemberFiberInteraction(copy, { id: 'bad', secId: 'h300', matId: 'steel' }),
    { code: 'FIBER_SOURCE_PROPERTY_MISMATCH' });
});

test('NLTH rejects malformed samples, enforces explicit pairs and keeps exact source length', () => {
  const parse = (text, format = 'values', dt = 0.02) => parseNonlinearMotion({ text, format, dt });
  assert.deepEqual(parse(' \n -2.4e-2  0  .34\n').accelerations, [-0.024, 0, 0.34]);
  assert.deepEqual(parse('1\r\n-2\r\n3').accelerations, [1, -2, 3]);
  for (const input of ['', ' ', '0', '1,typo,3', 'a 2 3', '0,1,', '0.0 2\n0.1 3', '1\n2 3', '1 2 3\n4 5 6']) {
    assert.equal(parse(input).ok, false, input);
  }
  const pairs = parse('0,2.5\n.02,-1\n.04,3', 'pairs');
  assert.deepEqual(pairs.accelerations, [2.5, -1, 3]);
  assert.equal(pairs.dt, 0.02);
  assert.equal(parse('0,1\n0.02,2\n0.041,3', 'pairs').ok, false);
  assert.equal(parse('0.2,1\n0.22,2', 'pairs').ok, false);
  assert.equal(parse('0,1', 'values', '').ok, false);
  assert.equal(parse('1 '.repeat(32001)).code, 'NLTH_GROUND_FILE_LIMIT');
});

test('Explicit existing-node-only registration preserves masses and excludes member, gravity and load sources', () => {
  const command = { type: 'mass-source', id: 'NLTH-NODE-MASS', entries: [],
    includeNodeMass: true, includeMemberMass: false, includeSelfWeight: false, activate: false };
  const register = (model, overrides = {}) => stageDesignInputCommand(model, { ...command, ...overrides }, {}, []);
  const model = {
    nodes: [{ id: 'a', x: 0, y: 0, z: 0, mass: [2,3,4,5,6,7] }, { id: 'b', x: 1, y: 0, z: 0, mass: 1 }],
    members: [{ id: 'm', n1: 'a', n2: 'b', matId: 'steel', secId: 'h300' }],
    loadCases: [{ id: 'D', type: 'dead' }],
    loads: [{ id: 'D1', type: 'nodal', case: 'D', node: 'b', P: 1234, dir: '-z' }],
    analysisSettings: { includeSelfWeight: true, massSource: { id: 'old', includeMemberMass: true } },
  };
  const before = structuredClone(model);
  assert.deepEqual(existingNodalMassSummary(model), { count: 2, totals: [3,4,5,5,6,7] });
  for (const bad of [{ activate: true }, { includeSelfWeight: true }, { includeMemberMass: true }, { includeNodeMass: false }]) {
    assert.throws(() => register(model, bad), { code: 'ARRAY_SIZE_INVALID' });
  }
  for (const mass of [0, null, -1, [1, 2], ['1', 2, 3], [1, 2, NaN], [0, 0, 0, 1, 2, 3]]) {
    assert.throws(() => register({ nodes: [{ id: 'bad', mass }] }));
  }
  register(model);
  const { massSources, ...remaining } = model;
  assert.deepEqual(remaining, before);
  assert.equal(massSources.length, 1);
  assert.throws(() => register(model), { code: 'DUPLICATE_ID' });
  const source = resolveDynamicMassSource(model, { massSourceId: command.id });
  const trace = buildMassSourceTrace(model, source);
  assert.deepEqual(trace.totalMassByDirection, [3,4,5]);
  assert.deepEqual(trace.rows.map(r => r.sources), [['node.mass'], ['node.mass']]);
});

test('An incomplete displacement run shows the actual stopping condition and progress', () => {
  const msg = nonlinearStopMessage({ status: 'failed', resultAvailable: true,
    resultSummary: { terminationReason: 'MINIMUM_DISPLACEMENT_STEP_REACHED', maxControlDisplacement: 0.018175, rejectedStepCount: 16 } });
  assert.match(msg, /최소 변위 증분/);
  assert.match(msg, /18.175 mm/);
  assert.match(msg, /16회/);
});
