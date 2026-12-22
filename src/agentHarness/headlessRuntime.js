import { readFileSync } from 'node:fs';
import { ANALYSIS_CASE_ENGINE_VERSION } from '../compute/product/analysisCaseEngine.js';
import { sha256Bytes, stableHash } from '../core/stableHash.js';
import { validateModel } from '../core/validation.js';
import { analyzeModel } from '../compute/product/elasticAnalysisWorkflow.js';
import { getSyncWasmSparseBackend } from '../compute/backends/wasmCpuBackend.js';
import { analyzeDynamics } from '../dynamics/modal.js';
import { AGENT_START_GUIDE } from './startContext.js';
import { createElasticFactorSession } from '../compute/elastic/factorSession.js';
import { generateWallOpeningMesh } from '../solver/shell/wallOpeningMesh.js';
import { integrateWallSectionForces } from '../solver/shell/wallSectionCut.js';
import { reviewWallPiersFromSectionDemands } from '../design/rc/wallPierAdapter.js';

export const toolNames = Object.freeze([
  'sstructures_capabilities', 'sstructures_inspect_model', 'sstructures_run_elastic',
  'sstructures_run_modal', 'sstructures_run_design',
  'sstructures_compare_branches', 'sstructures_run_goal_loop', 'sstructures_verify_receipt', 'sstructures_publish_proposal',
  'sstructures_mesh_wall_panels', 'sstructures_review_wall_piers',
  'sstructures_elastic_result', 'sstructures_elastic_response',
]);

export function meshWallPanels({ panelSpec, loads, material }) {
  return generateWallOpeningMesh({ ...panelSpec, loads: loads ?? panelSpec?.loads,
    material: { ...panelSpec?.material, ...material } });
}

export function reviewWallPiers(request) {
  const mesh = meshWallPanels(request);
  if (!mesh.ok) return mesh;
  const session = createElasticFactorSession({ iccgThreshold: Infinity });
  try {
    const analysis = analyzeModel(mesh.model, { factorSession: session, factorGroupKey: mesh.meshHash });
    if (!analysis.ok || !analysis.audit?.ok) return { ok: false, reason: analysis.reason
      || analysis.validation.errors[0]?.code || 'WALL_ANALYSIS_FAILED' };
    const demands = Object.values(analysis.byCombo).flatMap(r => integrateWallSectionForces({
      mesh, elements: r.shellResults, cuts: request.cuts, comboId: r.combo.id }));
    return { ok: true, meshHash: mesh.meshHash, regions: mesh.regions, netArea: mesh.netArea,
      demands, ...reviewWallPiersFromSectionDemands({ demands, wallSpec: request.wallSpec, material: mesh.model.materials[0] }),
      solver: session.snapshot() };
  } catch (error) {
    return { ok: false, reason: error.message };
  } finally {
    session.dispose();
  }
}

export function getAgentCapabilities() {
  try {
    const bytes = readFileSync(new URL('../nonlinear/equilibrium/backends/phase8_solver.wasm', import.meta.url));
    const backend = getSyncWasmSparseBackend();
    const { version, scope, workflow, permissions } = AGENT_START_GUIDE;
    return {
      ok: true, engineVersion: ANALYSIS_CASE_ENGINE_VERSION,
      wasm: { file: 'phase8_solver.wasm', bytes: bytes.length, sha256: sha256Bytes(bytes),
        p10Available: backend?.factorStats().available === true },
      tools: [...toolNames], agentStartGuide: structuredClone({ version, scope, workflow, permissions }),
    };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

export function inspectModel(model) {
  const keys = ['nodes', 'members', 'materials', 'sections', 'loads', 'loadCases', 'loadCombinations', 'analysisCases'];
  const counts = Object.fromEntries(keys.map(key => [key, Array.isArray(model?.[key]) ? model[key].length : 0]));
  let modelHash = null;
  try {
    modelHash = stableHash(model);
    const { ok, errors, warnings } = validateModel(model);
    return { ok, counts, modelHash, errors, warnings, ...(ok ? {} : { reason: 'MODEL_VALIDATION_FAILED' }) };
  } catch (error) {
    return { ok: false, counts, modelHash, reason: error.message, errors: [{ message: error.message }], warnings: [] };
  }
}

function analyze(model, options, allowed, action) {
  const start = performance.now();
  const inspection = inspectModel(model);
  const { modelHash } = inspection;
  try {
    if (!inspection.ok) return { ...inspection, durationMs: performance.now() - start };
    if (!options || typeof options !== 'object' || Array.isArray(options)
        || Object.keys(options).some(key => !allowed.includes(key))) throw new Error('INVALID_OPTIONS');
    const result = action(structuredClone(model), options);
    return { ...result, modelHash, ...(result.ok ? { resultHash: stableHash(result) } : {}),
      durationMs: performance.now() - start };
  } catch (error) {
    return { ok: false, reason: error.message, modelHash, durationMs: performance.now() - start };
  }
}

function checkedStatic(model) {
  const result = analyzeModel(model);
  if (!result.ok || !result.audit?.ok) {
    throw new Error(result.reason || result.validation.errors[0]?.code || result.audit?.status || 'STATIC_ANALYSIS_FAILED');
  }
  return result;
}

export function runElasticAnalysis(model, options = {}) {
  return analyze(model, options, [], copy => {
    copy.analysisSettings = { ...copy.analysisSettings, pDeltaMethod: 'off', includeGeometricStiffness: false,
      responseSpectrum: { enabled: false } };
    const { byCombo, audit } = checkedStatic(copy);
    const combinations = Object.values(byCombo).map(({ combo, reactions, summary }) => ({
      comboId: combo.id, maxDisplacement: summary.maxDisplacement, reactions,
      totalReactionResultant: summary.totalReactionResultant, residualResultant: summary.residualResultant,
      equilibriumStatus: summary.equilibriumStatus, equilibriumResidual: summary.equilibriumResidual,
      solverResidualNorm: summary.solverResidualNorm,
    }));
    return { ok: true, combinations, maxDisplacement: combinations.reduce((v, c) => Math.max(v, c.maxDisplacement), 0),
      maxEquilibriumResidual: audit.maxEquilibriumResidual, maxSolverResidualNorm: audit.maxSolverResidualNorm };
  });
}

export function runModalAnalysis(model, options = {}) {
  const result = analyze(model, options, ['modalModeCount'], (copy, settings) => {
    const count = settings.modalModeCount;
    if (count !== undefined && (!Number.isSafeInteger(count) || count < 1 || count > 2147483647)) throw new Error('INVALID_MODE_COUNT');
    const result = analyzeDynamics(copy, { ...settings, responseSpectrum: { enabled: false } });
    if (!result.ok) throw new Error(result.reason || 'MODAL_ANALYSIS_FAILED');
    return { ok: true, maxResidual: result.eigen.diagnostics.finalMaximumResidual,
      modes: result.modes.map(({ id, period, frequencyHz, participation }) => ({
        id, period, frequencyHz, massParticipationRatio: Object.fromEntries(
          Object.entries(participation).map(([axis, entry]) => [axis, entry.massRatio])),
      })) };
  });
  if (options && Object.keys(options).length) result.modalOptions = structuredClone(options);
  return result;
}

function designRow(row) {
  return { status: row?.status || 'NOT_CHECKED', maxDcRatio: row?.utilization ?? null,
    governingCheck: row?.governingCheck ?? null, governingCombination: row?.comboId ?? null };
}

export function runDesignCheck(model, options = {}) {
  return analyze(model, options, [], copy => {
    const { design, designEligibility } = checkedStatic(copy);
    if (!designEligibility?.eligible) throw new Error(designEligibility?.reason || 'DESIGN_BLOCKED');
    const statusCounts = { OK: 0, NG: 0 };
    const members = copy.members.map(({ id }) => {
      const practical = design.practicalMemberResults[id];
      const concrete = design.concrete.memberResults[id];
      const row = designRow(practical || design.steel.memberResults[id]);
      statusCounts[row.status] = (statusCounts[row.status] || 0) + 1;
      return { memberId: id, ...row, ...(concrete ? { legacyConcreteDiagnostic: designRow(concrete) } : {}) };
    });
    return { ok: true, members, statusCounts, summary: design.summary,
      governingCombination: design.summary.governing?.comboId ?? null };
  });
}
