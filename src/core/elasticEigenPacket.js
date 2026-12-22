import { buildAnalysisDomainHashes } from './analysisDomainHashes.js';
import { checkBucklingPreloadInput } from './bucklingPreload.js';
import { materialOf, sectionOf } from './catalogs.js';
import { normalizeGeneralConstraints } from './constraintDefinitions.js';
import { resolveRigidDiaphragms } from './diaphragmGroups.js';
import { rigidDiaphragmIssues } from './rigidDiaphragmValidation.js';
import { PARTICIPATION_CEILING } from './directionalMass.js';
import { elasticDocumentHash } from './elasticDocumentHash.js';
import { geometricBasis, gravityTangentBasis } from './elasticPrestress.js';
import { effectiveSectionMaterial } from './effectiveSectionMaterial.js';
import { resolveMemberShearDeformationSetting } from './shearDeformation.js';
import { stableHash } from './stableHash.js';
import { SIGN_CONVENTION } from './signConvention.js';
import { GLOBAL_BUCKLING_TRACE_VERSION } from '../metadata/numericVersions.js';
import { buildFixedDofs, STRUCTURAL_DOF_KEYS } from '../solver/domain/supportConstraints.js';

// Read only a complete product result. This module neither starts another
// eigenanalysis nor treats a mode shape as a loaded displacement field.
export const EIGEN_PACKET_VERSION = 'sstructures.elastic.eigen.v1';
const modalNormalization = 'mass-normalized';
const bucklingNormalization = 'max-absolute-free-dof-equals-one';
const massUnits = { translation: '1/sqrt(t)', rotation: '1/(m.sqrt(t))' };
const incomplete = 'EIGEN_RESULT_INCOMPLETE', mismatch = 'EIGEN_MODEL_MISMATCH';
const notConverged = 'EIGEN_NOT_CONVERGED', preloadError = 'EIGEN_PRELOAD_UNQUALIFIED';
const wrongVersion = 'EIGEN_RESULT_VERSION_UNSUPPORTED', normalizationError = 'EIGEN_NORMALIZATION_INVALID';
const sourceError = 'EIGEN_SOURCE_MISMATCH', unitsError = 'EIGEN_UNITS_UNSUPPORTED';
const name = v => typeof v === 'string' && !!v.trim();
const count = v => Number.isSafeInteger(v) && v > 0;
const sized = (v, n) => Array.isArray(v) && v.length === n;
const same = (a, b) => sized(a,b.length) && b.every((v,i) => a[i] === v);
function need(test, code = 'EIGEN_RESULT_INVALID') {
  if (!test) throw Object.assign(new Error(code), {code});
}
function finite(v) {
  need(Number.isFinite(v), 'NONFINITE_EIGEN_RESULT');
  return v;
}
function close(a, b, code) {
  need(Math.abs(finite(a) - finite(b)) <= 1e-10 * Math.max(Math.abs(a), Math.abs(b), 1e-14), code);
}
function vector(values, n) {
  need(sized(values,n), incomplete);
  let peak = 0;
  for (const value of values) peak = Math.max(peak, Math.abs(finite(value)));
  return peak;
}
function failure(error) {
  return {ok:false, version:EIGEN_PACKET_VERSION, code:error.code || 'EIGEN_RESULT_INVALID', designTransferAllowed:false};
}
function checkModel(model, p, modal) {
  need(Array.isArray(model?.nodes) && model.nodes.length && Array.isArray(model.members), mismatch);
  for (const system of [model.units,model.unitSystem?.internal].filter(Boolean)) {
    need(system.length === 'm' && system.force === 'kN' && system.moment === 'kN.m'
      && (system.mass == null || system.mass === 't'), unitsError);
  }
  need(model.units || model.unitSystem?.internal, unitsError);
  const nodes = new Map(), members = new Set();
  for (const node of model.nodes) {
    need(name(node?.id) && !nodes.has(node.id), mismatch);
    finite(node.x); finite(node.y); finite(node.z);
    nodes.set(node.id,node);
  }
  for (const member of model.members) {
    need(name(member?.id) && !members.has(member.id) && nodes.has(member.n1) && nodes.has(member.n2), mismatch);
    members.add(member.id);
  }
  const hashes = buildAnalysisDomainHashes(model);
  // Modal assembly sorts the nodes. Global buckling assembles in input order.
  const ids = modal ? p.analysisDomain?.nodeIds : Array.from(nodes.keys());
  need(sized(ids,nodes.size) && new Set(ids).size === nodes.size, mismatch);
  const ordered = Array.from(ids, id => nodes.get(id));
  need(ordered.every(Boolean), mismatch);
  if (modal) {
    const domain = p.analysisDomain;
    need(domain.adapter === 'modal' && domain.adapterHash === p.provenance?.analysisDomain?.adapterHash
      && name(domain.adapterHash) && same(p.provenance.analysisDomain.nodeIds,ids), mismatch);
    const elements = new Set(domain.elementIds);
    for (const id of members) need(elements.has(id), mismatch);
    // Generated members/sections and expanded loads alter the solver's hashes.
    // The workflow identity binds the entire unexpanded input on every read.
    if (elements.size === members.size) {
      for (const key of ['topologyHash','constraintHash','massHash','propertyHash']) need(domain[key] === hashes[key], mismatch);
    }
  }
  const fixed = buildFixedDofs(ordered);
  const general = normalizeGeneralConstraints(model.constraints || [],ordered,{fixedDofs:fixed});
  need(general.ok, mismatch);
  const indices = new Map(ids.map((id,i) => [id,i]));
  need(!rigidDiaphragmIssues(model).length, mismatch);
  const groups = resolveRigidDiaphragms(model,ordered).map(group => group.nodeIds.map(id => indices.get(id)));
  return {nodes:ordered, members, domainHash:hashes.domainHash, loadHash:hashes.loadHash, fixed, equations:general.equations, groups};
}

function checkKinematics(values, view) {
  // Homogeneous perturbations satisfy fixed DOFs and MPCs, even if a static
  // preload had nonzero prescribed displacements. Avoid rebuilding dense K.
  const peak = vector(values,6*view.nodes.length);
  need(peak > 0, normalizationError);
  const tolerance = 1e-9 * peak;
  for (const dof of view.fixed) need(Math.abs(values[dof]) <= tolerance, mismatch);
  for (const equation of view.equations) {
    let expected = 0;
    for (const term of equation.terms) expected += term.coefficient * values[term.fullDof];
    need(Math.abs(values[equation.slave.fullDof] - expected) <= tolerance, mismatch);
  }
  for (const group of view.groups) {
    const ref = group[0], base = values[6*ref+5];
    for (const i of group) {
      const dx = view.nodes[i].x - view.nodes[ref].x, dy = view.nodes[i].y - view.nodes[ref].y;
      need(Math.abs(values[6*i] - values[6*ref] + dy*base) <= tolerance
        && Math.abs(values[6*i+1] - values[6*ref+1] - dx*base) <= tolerance
        && Math.abs(values[6*i+5] - base) <= tolerance, mismatch);
    }
  }
}

function checkEigen(p, modal, model) {
  const e = p.eigen, n = p.modes?.length;
  need(e?.version === 'p9-m6-requested-mode-eigen-v2-relative-metric-rank',wrongVersion);
  need(e.status === 'available' && !e.reason && !p.reason && !p.reasonCode && !p.blocked,notConverged);
  need(Array.isArray(p.modes) && count(n) && e.requestedModeCount === n && e.availableModeCount === n,incomplete);
  const diagnostics = e.diagnostics, trace = e.convergenceTrace;
  const last = Array.isArray(trace) && trace.at(-1);
  need(last && last.availableModeCount === n && sized(last.eigenvalues,n)
    && diagnostics?.requestedModeCount === n && diagnostics.iterationCount === trace.length
    && diagnostics.dimension === (modal ? p.mass?.freeDofCount : p.freeDofCount)
    && count(diagnostics.dimension) && diagnostics.dimension >= n, incomplete);
  const primary = modal ? 'modal-elastic-stiffness' : 'buckling-elastic-stiffness';
  const secondary = modal ? (p.diaphragmAssembly?.applied ? 'modal-generalized-mass' : 'modal-lumped-mass')
    : 'buckling-geometric-stiffness';
  const audit = diagnostics.orthogonality;
  need(diagnostics.primaryOperator?.id === primary && diagnostics.secondaryOperator?.id === secondary
    && audit?.metric === secondary && audit.passed === true && finite(audit.maximumOffDiagonalMac) >= 0
    && audit.maximumOffDiagonalMac <= 1e-8,notConverged);
  const tolerance = modal ? (model.analysisSettings?.modalResidualTolerance || model.analysisSettings?.eigenResidualTolerance || 1e-8)
    : p.residualTolerance;
  need(finite(tolerance) > 0 && finite(last.maximumResidual) >= 0 && last.maximumResidual <= tolerance
    && diagnostics.finalMaximumResidual === last.maximumResidual,notConverged);
  for (let i = 0; i < n; i++) {
    const lambda = finite(p.modes[i]?.eigenvalue);
    need(lambda > 0 && lambda === finite(last.eigenvalues[i])
      && (i === 0 || lambda >= last.eigenvalues[i-1]),notConverged);
  }
  return {modeCount:n, requestedModeCount:e.requestedModeCount, maximumEigenResidual:last.maximumResidual,
    eigenResidualTolerance:tolerance, residualBasis:modal ? 'massless-equilibrium' : 'eigen-equilibrium'};
}

function checkCombo(model, comboId, allowStaticDefaults = false) {
  const records = model.loadCombinations || [];
  const matches = records.filter(c => c.id === comboId);
  need(name(comboId) && (records.length ? matches.length === 1 && matches[0].enabled !== false
    : allowStaticDefaults && ['CO1','SLS1'].includes(comboId)), mismatch);
}

function checkPrestress(p, model, view, summary) {
  const {comboId} = summary;
  const d = p.prestress?.direct, tangent = p.prestress?.tangent;
  checkCombo(model,comboId);
  const c = d?.convergence, r = d?.result;
  need(d?.ok === true && d.method === 'geometric-stiffness-second-order-direct' && d.status === 'converged'
    && d.converged === true && d.reason === 'CONVERGED' && c?.converged === true && c.reason === 'CONVERGED'
    && c.finalLoadFactor === 1 && count(c.loadStepCount)
    && c.completedLoadSteps === c.loadStepCount && d.stability?.stable === true && d.stability.final?.stable === true
    && d.stability.status === 'stable' && r?.ok === true && r.stability?.stable === true
    && r.convergence?.converged === true && r.recovery?.qualified === true
    && d.designEligibility?.eligible === true && r.designEligibility?.eligible === true
    && r.summary?.equilibriumOk === true && r.summary.equilibriumStatus === 'PASS' && finite(r.summary.equilibriumResidual) >= 0
    && r.summary.equilibriumResidual <= finite(r.summary.equilibriumLimit)
    && tangent?.dofCount === 6*model.nodes.length && Array.isArray(tangent.limitationCodes),preloadError);
  const directDomain = d.analysisDomain;
  need(directDomain?.adapter === 'direct-pdelta' && same(directDomain.nodeIds,p.analysisDomain.nodeIds)
    && ['topologyHash','propertyHash','constraintHash'].every(key => directDomain[key] === p.analysisDomain[key]),mismatch);
  need(same(directDomain.elementIds,p.analysisDomain.elementIds),mismatch);
  const basis = gravityTangentBasis(model,comboId,view.loadHash,d,tangent);
  need(basis,preloadError);
  // Older default runs have no compact basis. Their final Direct iteration
  // must independently agree. Never infer an opt-in or a tension exclusion.
  if (Object.hasOwn(p.prestress,'basis')) {
    need(p.prestress.basis && stableHash(p.prestress.basis) === stableHash(basis),preloadError);
  } else need(!basis.elasticGeometricStiffness && !basis.excludedTensionMemberCount
    && p.analysisDomain.domainHash === view.domainHash,preloadError);
  for (const key of ['translationIncrement','rotationIncrement','forceResidual','momentResidual']) {
    need(finite(c.finalNorms?.[key]) >= 0 && c.finalNorms[key] <= finite(c.criteria?.[key]),preloadError);
  }
  const {version,limitationCodes,...fields} = basis;
  Object.assign(summary,fields,{prestressBasisVersion:p.prestress.basis ? version : null});
  return limitationCodes;
}
function checkModalUnits(units) {
  need(units?.length === 'm' && units.mass === 't' && units.period === 's' && units.frequency === 'Hz'
    && units.omega === 'rad/s' && units.eigenvalue === '1/s2' && units.modeVectorTranslation === massUnits.translation
    && units.modeVectorRotation === massUnits.rotation,unitsError);
}
function modalRows(p, model, view, summary) {
  const gravity = p.type === 'prestressed_modal_lumped_mass';
  need(gravity || p.type === 'modal_lumped_mass',wrongVersion);
  need(p.version === (gravity ? 'p10-m7-prestressed-modal-v1' : 'p7-m9-modal-rsa-recovery-v1'),wrongVersion);
  const {mass, condensation, provenance, diaphragmAssembly:assembly} = p;
  const stiffnessBasis = gravity ? 'gravity-tangent-Kt' : 'elastic-Ke';
  const references = gravity ? [summary.comboId] : [];
  need(provenance?.source === (gravity ? 'direct-pdelta-gravity-tangent-and-lumped-mass' : 'assembled-elastic-stiffness-and-lumped-mass')
    && provenance.stiffnessBasis === stiffnessBasis && provenance.normalization === modalNormalization
    && same(provenance.staticCaseReferences,references) && (gravity || (p.prestress == null && summary.comboId === null))
    && p.rsa == null && p.qualification === 'candidate' && p.designBlocked === false && sized(p.designBlockers,0)
    && p.shellFemQualification?.designTransferAllowed !== false,preloadError);
  const limitationCodes = gravity ? checkPrestress(p,model,view,summary) : [];
  checkModalUnits(p.units);
  need(mass?.unit === 't' && mass.dimension === 'mass' && mass.sixDof?.units?.translation === 't'
    && mass.sixDof.units.rotation === 't.m2',unitsError);
  vector(mass.total,3);
  need(mass.source === (mass.massSource ? 'analysisSettings.massSource' : 'node-member-and-shell-mass')
    && mass.sixDof.massSourceUsed === Boolean(mass.massSource)
    && (!mass.massSource || sized(mass.massSource.ignored,0)),incomplete);
  need(mass.total.every(x => x >= 0) && count(mass.modalDofCount) && mass.modalDofCount >= summary.modeCount
    && mass.freeDofCount === mass.modalDofCount + condensation?.residualDofCount
    && condensation.modalDofCount === mass.modalDofCount && condensation.transformationPreserved === true
    && condensation.status === 'available' && condensation.modeChecksPassed === true,notConverged);
  need(assembly?.fullDofCount === 6*view.nodes.length && assembly.diaphragmCount === view.groups.length
    && (assembly.generalConstraintEquationCount || 0) === view.equations.length
    && assembly.applied === Boolean(view.groups.length || view.equations.length)
    && (!assembly.applied || (assembly.status === 'available' && assembly.massConservationPassed)),mismatch);
  const totals = {cumulativeX:0, cumulativeY:0, cumulativeZ:0};
  let maxAbsolute = 0, maxRelative = 0;
  const rows = p.modes.map((mode,i) => {
    const {index, period, omega, frequencyHz, eigenvalue, residualRecovery:r, normalization, participation} = mode;
    need(index === i+1 && mode.id === 'MODE'+index && mode.provenance?.modeId === mode.id
      && mode.provenance.stiffnessBasis === stiffnessBasis && same(mode.provenance.staticCaseReferences,references),incomplete);
    checkModalUnits(mode.units);
    close(omega,Math.sqrt(eigenvalue));
    close(frequencyHz,omega/(2*Math.PI));
    close(period,2*Math.PI/omega);
    need(normalization?.analysis === modalNormalization && mode.provenance.normalization === modalNormalization
      && finite(normalization.generalizedMass) > 0 && finite(normalization.massNormalizationResidual) <= 1e-8,normalizationError);
    close(normalization.massNormalizationResidual,Math.abs(1-normalization.generalizedMass),normalizationError);
    checkKinematics(mode.vector,view);
    need(vector(mode.coordinateVector,assembly.reducedDofCount) > 0,normalizationError);
    need(Object.keys(mode.massNormalizedShape || {}).length === view.nodes.length
      && Object.keys(mode.massNormalizedRotationShape || {}).length === view.nodes.length,incomplete);
    for (const [j,node] of view.nodes.entries()) {
      const u = mode.massNormalizedShape[node.id], rot = mode.massNormalizedRotationShape[node.id];
      vector(u,3); vector(rot,3);
      for (let k = 0; k < 3; k++) {
        need(u[k] === mode.vector[j*6+k] && rot[k] === mode.vector[j*6+3+k],normalizationError);
      }
    }
    need(r?.status === 'available' && r.passed === true && r.residualDofCount === condensation.residualDofCount
      && r.reconstructedDofCount === r.residualDofCount && r.tolerance === 1e-8,notConverged);
    const absolute = finite(r.maxAbsoluteEquilibriumResidual), residual = finite(r.maxRelativeEquilibriumResidual);
    need(absolute >= 0 && residual >= 0 && (absolute <= 1e-9 || residual <= r.tolerance),notConverged);
    maxAbsolute = Math.max(maxAbsolute,absolute); maxRelative = Math.max(maxRelative,residual);
    const row = {mode:index,period,frequencyHz,omega,eigenvalue,residual:r.residualDofCount ? residual : null};
    for (const [j,axis] of ['X','Y','Z'].entries()) {
      const part = participation?.[axis.toLowerCase()];
      close(part?.modalMass,normalization.generalizedMass,normalizationError);
      close(part.generalizedMass,part.modalMass,normalizationError);
      close(part.effectiveMass,finite(part.gamma)**2 * part.modalMass);
      close(part.effectiveModalMass,part.effectiveMass);
      need(finite(part.massRatio) >= 0 && (mass.total[j] > 0 || part.massRatio === 0));
      close(part.massRatio * mass.total[j],part.effectiveMass);
      // The legacy solver stores 0 for 0/0. A missing denominator is
      // distinct from a massive direction in which this mode has zero share.
      if (!mass.total[j]) {
        row['massRatio'+axis] = null;
        totals['cumulative'+axis] = null;
        continue;
      }
      row['massRatio'+axis] = part.massRatio;
      totals['cumulative'+axis] += part.massRatio;
      need(totals['cumulative'+axis] <= PARTICIPATION_CEILING);
    }
    return {...row,...totals};
  });
  need(condensation.maxAbsoluteEquilibriumResidual === maxAbsolute
    && condensation.maxRelativeEquilibriumResidual === maxRelative,notConverged);
  Object.assign(summary,{normalization:modalNormalization, shapeUnits:{...massUnits}, stiffnessBasis,
    preloadBasis:gravity ? 'direct-gravity' : null, comparisonOnly:false, limitationCodes,
    firstPeriod:rows[0].period,firstFrequencyHz:rows[0].frequencyHz, massBasis:mass.source,
    masslessDirections:['x','y','z'].filter((axis,i) => !mass.total[i]), residualDofCount:condensation.residualDofCount,
    totalMassX:mass.total[0],totalMassY:mass.total[1],totalMassZ:mass.total[2], ...totals});
  return rows;
}

function checkShearReview(p,model,geometry,summary) {
  const geo = p.geometricStiffness;
  const required = geometry.timoshenkoConsistentCount > 0;
  const warning = 'TIMOSHENKO_KG_MESH_REFINEMENT_REQUIRED';
  need(geo.limitationCodes.includes(warning) === required && Object.hasOwn(geo,'shearReview') === required,preloadError);
  if (!required) return;
  const review = geo.shearReview;
  need(review && p.limitations?.includes(warning) && ['local-y','local-z'].includes(review.plane)
    && finite(review.criticalLoadFactor) === p.criticalLoadFactor && finite(review.compression) > 0
    && finite(review.shearRigidity) > 0 && finite(review.criticalShearRatio) >= 0
    && finite(review.highestShearRatio) >= review.criticalShearRatio && review.highestShearRatio < 1,preloadError);
  // Recover G As from the project, including custom unit conversions. A
  // numerically self-consistent row for a non-governing plane is insufficient.
  let worst = 0, matched = false;
  const getSec = id => sectionOf(model,id), getMat = id => materialOf(model,id);
  for (const m of model.members) {
    const axial = p.preload.referenceAxialForces[m.id];
    if (!axial || (m.behavior || m.type) === 'truss' || !resolveMemberShearDeformationSetting(model,m).requested) continue;
    const {section,material} = effectiveSectionMaterial(getSec,getMat,m);
    for (const [plane,area] of [['local-y',section.Ay],['local-z',section.Az]]) {
      const ga = finite(material.G * area);
      need(ga > 0,preloadError);
      worst = Math.max(worst,axial/ga);
      if (m.id === review.memberId && plane === review.plane) {
        need(axial === review.compression && ga === review.shearRigidity,preloadError);
        matched = true;
      }
    }
  }
  need(matched,preloadError);
  close(review.compression / review.shearRigidity,worst,preloadError);
  close(review.criticalShearRatio,p.criticalLoadFactor*worst,preloadError);
  close(review.highestShearRatio,p.modes.at(-1).loadFactor*worst,preloadError);
  const {memberId,plane,compression,shearRigidity,criticalLoadFactor,criticalShearRatio,highestShearRatio} = review;
  summary.shearReview = {memberId,plane,compression,shearRigidity,criticalLoadFactor,criticalShearRatio,highestShearRatio};
}

function checkBucklingPreload(p, model, view, summary) {
  const pre = p.preload, q = pre?.qualification, geo = p.geometricStiffness;
  const n = view.members.size;
  const comparisonOnly = p.preloadBasis === 'explicit-reference-forces';
  need(p.comparisonOnly === comparisonOnly && pre?.status === 'available' && pre.hasForceData === true
    && pre.coverageComplete === true && pre.activeMemberCount === n && pre.coveredMemberCount === n
    && sized(pre.missingMemberIds,0) && Object.keys(pre.referenceAxialForces || {}).length === n,preloadError);
  const assumed = new Set(pre.assumedZeroMemberIds || []);
  if (comparisonOnly) {
    need(p.designTransferAllowed === false && p.designBlocked === true && p.designBlockReason === 'BUCKLING_COMPARISON_ONLY'
      && p.qualification === 'preliminary' && p.maturity === 'preliminary' && pre.source === p.preloadBasis
      && pre.combinationId === null && q?.ok === false && q.status === 'comparison-only'
      && same(q.failures,['static-equilibrium-not-solved']) && sized(pre.assumedZeroMemberIds,assumed.size)
      && pre.memberResultCount === n-assumed.size,preloadError);
    for (const id of assumed) need(view.members.has(id) && pre.referenceAxialForces[id] === 0,preloadError);
  } else {
    checkCombo(model,summary.comboId,true);
    need(p.preloadBasis === 'current-model-first-order' && !p.designBlocked && !assumed.size
      && pre.source === 'preload-result' && pre.resultStatus === 'ok' && pre.memberResultCount === n
      && pre.availableCombinationIds?.includes(summary.comboId)
      && q?.version === 'p7-m10-buckling-preload-qualification-v1' && q.ok === true
      && q.status === 'qualified' && q.combinationId === summary.comboId && sized(q.failures,0)
      && ['solved','equilibrium','completeness','audit','recovery','instability','eligibility']
        .every(key => q.checks?.[key] === true),preloadError);
  }
  const compressed = new Set();
  let maximum = 0;
  for (const id of view.members) {
    need(Object.hasOwn(pre.referenceAxialForces,id),mismatch);
    const force = finite(pre.referenceAxialForces[id]);
    need(force >= 0,preloadError);
    if (force > 0) compressed.add(id);
    maximum = Math.max(maximum,force);
  }
  need(compressed.size > 0 && pre.compressionMemberCount === compressed.size && geo?.compressionMemberCount === compressed.size
    && geo.memberCount === compressed.size && geo.tensionMemberCount === 0 && geo.maxAbsAxialForce === maximum
    && sized(p.referenceCompression,compressed.size) && Array.isArray(geo.limitationCodes),preloadError);
  const geometry = geometricBasis(model,geo,compressed);
  need(geo.version === 'p25-geometric-stiffness-coupled-axial-v3',wrongVersion);
  need(geometry && geo.formulation === geometry.geometricStiffnessFormulation,preloadError);
  checkShearReview(p,model,geometry,summary);
  for (const entry of p.referenceCompression) {
    need(compressed.delete(entry?.memberId) && entry.source === pre.source && entry.combinationId === summary.comboId
      && entry.compression === pre.referenceAxialForces[entry.memberId],preloadError);
  }
  Object.assign(summary,{...geometry, comparisonOnly, preloadBasis:p.preloadBasis, compressionMemberCount:geo.compressionMemberCount,
    assumedZeroMemberCount:assumed.size, limitationCodes:[...geo.limitationCodes,...(comparisonOnly ? [p.designBlockReason] : [])]});
}

function bucklingRows(p, model, view, summary) {
  need(p.version === GLOBAL_BUCKLING_TRACE_VERSION && p.method === 'global-frame-sparse-requested-mode-geometric-eigen',wrongVersion);
  need(p.status === 'available' && p.blocked === false && p.availableModeCount === summary.modeCount
    && p.requestedModeCount === summary.modeCount && p.domain?.releaseCompatibility?.ok === true
    && p.freeDofCount === p.domain.freeDofCount && p.domain.geometricMatrixSize === p.freeDofCount
    && p.domain.elasticMatrixSize === p.freeDofCount, incomplete);
  checkBucklingPreload(p,model,view,summary);
  const transform = p.domain.constraintTransformation;
  const ndof = 6*view.nodes.length;
  need(!view.groups.length && Boolean(transform) === Boolean(model.constraints?.length)
    && (!transform || (transform.fullDofCount === ndof && transform.reducedDofCount === p.freeDofCount
      && transform.generalConstraintEquationCount === view.equations.length)),mismatch);
  let maxResidual = 0;
  const rows = p.modes.map((mode,i) => {
    const {loadFactor,residual,converged,modeShape,fullModeShape,dofValues} = mode;
    need(mode.mode === i+1 && finite(loadFactor) === mode.eigenvalue);
    close(finite(mode.inverseEigenvalue)*loadFactor,1);
    need(converged === true && finite(residual) >= 0 && residual <= p.residualTolerance
      && finite(mode.residualAbsolute) >= 0,notConverged);
    maxResidual = Math.max(maxResidual,residual);
    need(mode.normalization === bucklingNormalization,normalizationError);
    close(vector(modeShape,p.freeDofCount),1,normalizationError);
    checkKinematics(fullModeShape,view);
    need(sized(dofValues,transform ? ndof : p.freeDofCount),incomplete);
    let j = 0;
    for (let dof = 0; dof < ndof; dof++) {
      const entry = dofValues[j];
      if (!transform && entry?.dof !== dof) {
        need(fullModeShape[dof] === 0,mismatch);
        continue;
      }
      need(entry?.dof === dof && entry.nodeId === view.nodes[Math.floor(dof/6)].id
        && entry.component === STRUCTURAL_DOF_KEYS[dof%6] && finite(entry.value) === fullModeShape[dof]
        && (transform || entry.value === modeShape[j]), mismatch);
      j++;
    }
    need(j === dofValues.length,incomplete);
    return {mode:i+1,loadFactor,residual,converged};
  });
  const first = p.modes[0], primary = p.primaryMode;
  need(p.criticalLoadFactor === first.loadFactor && p.residual === first.residual
    && primary?.mode === 1 && primary.loadFactor === first.loadFactor && primary.converged === true
    && primary.residual === first.residual && same(primary.fullModeShape,first.fullModeShape)
    && same(primary.modeShape,first.modeShape) && same(p.modeShape,first.modeShape)
    && same(p.fullModeShape,first.fullModeShape),incomplete);
  need(summary.maximumEigenResidual === maxResidual,notConverged);
  Object.assign(summary,{normalization:bucklingNormalization,shapeUnits:{translation:'relative',rotation:'relative'},
    stiffnessBasis:'elastic-Ke-and-compression-Kg',criticalLoadFactor:first.loadFactor});
  return rows;
}

function combo(p,kind) {
  return (kind === 'modal' ? p?.provenance?.gravityCombinationId : p?.preload?.combinationId) ?? null;
}
function checkSavedCase(model,p,source,summary) {
  const matches = (model.analysisCases || []).filter(item => item.id === source.caseId);
  if (!matches.length) return;
  const item = matches[0];
  need(matches.length === 1 && item.kind === source.kind && item.enabled !== false,mismatch);
  const input = {...item.settings,...item.input};
  if (source.kind === 'modal') {
    const requested = Number(input.modalModeCount ?? input.modeCount ?? summary.modeCount);
    const gravity = input.gravityCombinationId || input.gravityComboId || null;
    need(count(requested) && Math.min(requested,p.mass.modalDofCount) === summary.modeCount
      && gravity === source.comboId && (input.prestressed !== true || gravity),mismatch);
    // The product clips the solver request to the count of massive DOFs.
    // The printed request is the saved user setting, before that clipping.
    summary.requestedModeCount = requested;
  } else {
    const basis = checkBucklingPreloadInput(item.settings,item.input,{inputRefs:item.inputRefs});
    need(basis.ok,basis.reason);
    const selected = basis.preloadCombinationId;
    const requested = Math.trunc(Number(input.modeCount ?? input.numberOfModes ?? summary.modeCount));
    need(requested === summary.modeCount && (!selected || selected === source.comboId)
      && (input.referenceAxialForces != null) === summary.comparisonOnly,mismatch);
    if (summary.comparisonOnly) {
      const assumed = new Set(p.preload.assumedZeroMemberIds);
      const forces = input.referenceAxialForces;
      need(Object.keys(forces).length === p.preload.memberResultCount,mismatch);
      for (const [id,value] of Object.entries(forces)) {
        need(!assumed.has(id) && p.preload.referenceAxialForces[id] === value,mismatch);
      }
    }
  }
}
function inspect(p, source, model) {
  const kind = source?.kind, modal = kind === 'modal';
  need(modal || kind === 'buckling',sourceError);
  need(source.source === 'workflow' && source.method === kind && name(source.caseId) && name(source.analysisRunId)
    && name(source.inputHash) && name(source.resultHash) && source.resultId === kind.toUpperCase()+':'+source.caseId,sourceError);
  if (p?.ok !== true || p.status === 'not-applicable' || p.status === 'blocked' || p.status === 'failed') {
    const reason = p?.reasonCode || p?.reason || p?.designBlockReason;
    need(false,typeof reason === 'string' && /^[A-Z][A-Z0-9_]+$/.test(reason) ? reason : 'EIGEN_RESULT_UNAVAILABLE');
  }
  need(!modal || p.status == null || p.status === 'available','EIGEN_RESULT_UNAVAILABLE');
  need(source.comboId === combo(p,kind) && source.modeCount === p.modes?.length,sourceError);
  const view = checkModel(model,p,modal);
  if (source.eigenDomainHash != null) need(source.eigenDomainHash === view.domainHash,mismatch);
  const summary = {method:kind, solverVersion:p.version, axes:'global-XYZ', comboId:source.comboId, nodeCount:view.nodes.length,
    ...checkEigen(p,modal,model)};
  const modes = modal ? modalRows(p,model,view,summary) : bucklingRows(p,model,view,summary);
  checkSavedCase(model,p,source,summary);
  need(source.comparisonOnly == null || source.comparisonOnly === summary.comparisonOnly,sourceError);
  need(summary.limitationCodes.every(name));
  const units = {length:'m', shapeTranslation:summary.shapeUnits.translation, shapeRotation:summary.shapeUnits.rotation,
    residual:'1', ...(modal ? {period:'s', frequency:'Hz', omega:'rad/s', eigenvalue:'1/s2', mass:'t', massRatio:'1'}
      : {loadFactor:'1', eigenvalue:'1'})};
  return {summary,units,modes,nodes:view.nodes,domainHash:view.domainHash};
}

export function eigenCandidates(payload,origin,model) {
  const kind = origin?.kind;
  if (kind !== 'modal' && kind !== 'buckling') return [];
  const source = {...origin, kind, method:kind, comboId:combo(payload,kind),
    resultId:kind.toUpperCase()+':'+origin.caseId, modeCount:payload?.modes?.length || 0};
  try {
    const view = inspect(payload,source,model);
    return [{...source, available:true, comparisonOnly:view.summary.comparisonOnly, eigenDomainHash:view.domainHash}];
  } catch (error) {
    return [{...source,available:false,modeCount:0,code:failure(error).code}];
  }
}

function project(model,p,source,query,document) {
  const {mode=1, channel='summary', offset=0, limit=20} = query;
  need(['summary','shapes','modes'].includes(channel),'INVALID_CHANNEL');
  need(Number.isSafeInteger(offset) && offset >= 0 && count(limit) && limit <= 25,'INVALID_PAGE');
  if (source?.available === false) need(false, source.code || 'EIGEN_RESULT_UNAVAILABLE');
  if (document) need(model?.nodes?.length <= 3000,'REPORT_SCOPE_TOO_LARGE');
  const {summary,units,modes,nodes} = inspect(p,source,model);
  need(count(mode) && mode <= modes.length,'INVALID_MODE');
  const kind = source.kind;
  const base = {ok:true,version:EIGEN_PACKET_VERSION,kind,source:{...source},mode,units,globalAxes:'XYZ',
    globalAxisDirections:{...SIGN_CONVENTION.globalAxes},normalization:summary.normalization,
    stiffnessBasis:summary.stiffnessBasis,preloadBasis:summary.preloadBasis,residualBasis:summary.residualBasis,
    comparisonOnly:summary.comparisonOnly,designTransferAllowed:false};
  const values = kind === 'modal' ? p.modes[mode-1].vector : p.modes[mode-1].fullModeShape;
  function shape({id:nodeId,x,y,z},i) {
    const j = 6*i;
    return {mode,nodeId,x,y,z,ux:values[j],uy:values[j+1],uz:values[j+2],rx:values[j+3],ry:values[j+4],rz:values[j+5]};
  }
  if (document) {
    const packet = {...base,project:String(model.projectName || model.meta?.name || model.name || ''),summary,
      tables:{modes, shapes:nodes.map(shape)}};
    if (model.members.length <= 380) packet.geometry = {members:model.members.map(m => ({from:m.n1,to:m.n2}))};
    packet.documentHash = elasticDocumentHash(packet);
    return packet;
  }
  if (channel === 'summary') return {...base,channel,summary};
  const items = channel === 'modes' ? modes : nodes, total = items.length;
  const part = items.slice(offset,offset+limit);
  const rows = channel === 'shapes' ? part.map((node,i) => shape(node,offset+i)) : part;
  return {...base, channel, rows, page:{offset,limit,total,nextOffset:offset+limit < total ? offset+limit : null}};
}

export function projectEigenResult(model,payload,source,query = {}) {
  try { return project(model,payload,source,query,false); }
  catch (error) { return failure(error); }
}

export function projectEigenDocument(model,payload,source,query = {}) {
  try { return project(model,payload,source,query,true); }
  catch (error) { return failure(error); }
}
