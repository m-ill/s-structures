import { stableHash, cooperativeStableHash } from './stableHash.js';
import {
  buildAnalysisEvidenceSubject,
  validateAnalysisEvidenceAcceptance,
} from './analysisEvidenceAcceptance.js';
import { modelHash } from './modelHash.js';
import { NONLINEAR_CASE_KINDS, getNonlinearCapability, isLegacyNonlinearEngine } from '../nonlinear/capabilities.js';
import { NONLINEAR_RUN_RECORD_VERSION } from './nonlinearRunRecord.js';
import { buildAnalysisDomainHashes } from './analysisDomainHashes.js';

export const ANALYSIS_RUN_RECORD_VERSION = 'p8-m0-analysis-run-record-v2';

export function createAnalysisRunRecord(input) {
  const record = buildRunRecord(input);
  return { ...record, integrityHash: analysisRunRecordIntegrityHash(record) };
}

// Keep the private result snapshot isolated while the UI handles other events.
// Do not accept a caller-supplied digest or publish an unfinished record.
export async function createAnalysisRunRecordAsync(input, options) {
  const record = buildRunRecord(input);
  input = null; // The suspended verifier only needs its own snapshot.
  const integrityHash = await cooperativeStableHash(integritySubject(record), options);
  if (options?.freezeForPublication && record.result) sealPublicationResult(record.result);
  return { ...record, integrityHash };
}

// Only the private clone above can be registered. Object.freeze on a
// caller's top-level result alone says nothing about its nested data.
const sealedResults = new WeakSet();
const nonstandardArrays = new WeakSet();
function sealPublicationResult(result) {
  function seal(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return;
    Object.freeze(value);
    let count = 0;
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      count++;
      seal(value[key]);
    }
    // Some solver arrays carry an extra "issues" field. Project these
    // arrays normally without copying the entire surrounding result.
    if (Array.isArray(value) && count !== value.length) nonstandardArrays.add(value);
  }
  seal(result);
  if (typeof result === 'object') sealedResults.add(result);
}

export function isSealedPublicationResult(result) {
  return sealedResults.has(result);
}

export function hasNonstandardPublicationKeys(array) {
  return nonstandardArrays.has(array);
}

function buildRunRecord({
  model,
  analysisCase = {},
  result = null,
  attemptId = null,
  startedAt = null,
  finishedAt = null,
} = {}) {
  const caseId = String(analysisCase.id || result?.caseId || 'UNSPECIFIED');
  const kind = analysisCase.kind || result?.kind || null;
  const runStatus = result?.ok ? 'ok' : 'failed';
  const runModelHash = modelHash(model || {});
  const caseHash = stableHash(analysisCase || {}).slice(0, 24);
  const domainHashes = buildAnalysisDomainHashes(model || {}, analysisCase || {});
  const engine = clone(result?.engine || (NONLINEAR_CASE_KINDS.has(kind) ? result?.payload?.engine : null) || null);
  const qualificationContext = {
    caseId,
    caseHash,
    domainHash: domainHashes.domainHash,
    engine,
  };
  const qualification = resultQualification(result, runModelHash, qualificationContext);
  const record = {
    version: ANALYSIS_RUN_RECORD_VERSION,
    id: attemptId || `${caseId}:${finishedAt || startedAt || 'unspecified'}`,
    caseId,
    kind,
    nonlinearRunRecordVersion: NONLINEAR_CASE_KINDS.has(kind)
      ? NONLINEAR_RUN_RECORD_VERSION
      : null,
    runStatus,
    qualification,
    designTransferAllowed: runStatus === 'ok' && qualification === 'verified',
    engine,
    modelBound: result?.modelBound ?? result?.payload?.modelBound ?? null,
    designBlocked: result?.designBlocked === true || result?.payload?.designBlocked === true,
    startedAt,
    finishedAt,
    modelHash: runModelHash,
    caseHash,
    domainHashes,
    provenance: buildAnalysisProvenance(model, analysisCase, result),
    warnings: normalizeWarnings(result),
    failure: runStatus === 'failed' ? normalizeFailure(result) : null,
    result: result == null ? null : clone(result),
  };
  return record;
}

export function createAnalysisRunStore(input = {}) {
  return {
    version: ANALYSIS_RUN_RECORD_VERSION,
    attempts: Object.fromEntries(Object.entries(input.attempts || {}).map(([id, rows]) => [id, (rows || []).map(clone)])),
    lastSuccessful: Object.fromEntries(Object.entries(input.lastSuccessful || {}).map(([id, row]) => [id, clone(row)])),
  };
}

export function appendAnalysisRun(store, record, { immutableInputs = false } = {}) {
  const next = immutableInputs ? {version:ANALYSIS_RUN_RECORD_VERSION,
    attempts:Object.fromEntries(Object.entries(store.attempts||{}).map(([id,rows])=>[id,[...rows]])),
    lastSuccessful:{...store.lastSuccessful}} : createAnalysisRunStore(store);
  const caseId = String(record?.caseId || 'UNSPECIFIED');
  next.attempts[caseId] ||= [];
  next.attempts[caseId].push(immutableInputs ? record : clone(record));
  if (record?.runStatus === 'ok') next.lastSuccessful[caseId] = immutableInputs ? record : clone(record);
  return next;
}

export function buildAnalysisProvenance(model = {}, analysisCase = {}, result = {}) {
  const comboId = analysisCase.settings?.comboId || result?.combo?.id || result?.comboId || null;
  const combo = (model.loadCombinations || []).find((item) => item.id === comboId) || null;
  return {
    schemaVersion: model.schemaVersion ?? null,
    units: clone(model.units || null),
    unitSystem: clone(model.unitSystem || null),
    projectSetup: clone(model.projectSetup || null),
    designBasis: clone(model.designBasis || null),
    sourceRegistry: clone(model.sourceRegistry || []),
    materials: (model.materials || []).map(librarySnapshot),
    sections: (model.sections || []).map(librarySnapshot),
    analysisCase: clone(analysisCase),
    analysisSettings: clone(model.analysisSettings || {}),
    analysisCriteria: clone(model.analysisCriteria || {}),
    combination: clone(combo),
    solver: clone(result?.solver || result?.summary?.solver || null),
    engine: clone(result?.engine || (NONLINEAR_CASE_KINDS.has(analysisCase.kind) ? result?.payload?.engine : null) || null),
    routing: clone(result?.routing || (NONLINEAR_CASE_KINDS.has(analysisCase.kind) ? result?.payload?.routing : null) || null),
    convergence: clone(result?.convergence || result?.summary?.convergence || null),
  };
}

export function analysisRunCanTransferToDesign(record, current = null) {
  if (record?.runStatus !== 'ok' || record?.qualification !== 'verified' || record?.designTransferAllowed !== true) return false;
  if (record?.integrityHash !== analysisRunRecordIntegrityHash(record)) return false;
  if (resultQualification(record.result, record.modelHash, {
    caseId: record.caseId,
    caseHash: record.caseHash,
    domainHash: record.domainHashes?.domainHash,
    engine: record.engine,
  }) !== 'verified') return false;
  const currentHash = currentModelHash(current);
  return currentHash == null || currentHash === record.modelHash;
}

export function analysisRunRecordIntegrityHash(record = {}) {
  return stableHash(integritySubject(record));
}

function integritySubject(record) {
  return {
    version: record.version ?? null,
    id: record.id ?? null,
    caseId: record.caseId ?? null,
    kind: record.kind ?? null,
    nonlinearRunRecordVersion: record.nonlinearRunRecordVersion ?? null,
    runStatus: record.runStatus ?? null,
    qualification: record.qualification ?? null,
    designTransferAllowed: record.designTransferAllowed === true,
    engine: record.engine ?? null,
    modelBound: record.modelBound ?? null,
    designBlocked: record.designBlocked === true,
    startedAt: record.startedAt ?? null,
    finishedAt: record.finishedAt ?? null,
    modelHash: record.modelHash ?? null,
    caseHash: record.caseHash ?? null,
    domainHashes: record.domainHashes ?? null,
    warnings: record.warnings ?? [],
    failure: record.failure ?? null,
    result: record.result ?? null,
  };
}

function resultQualification(result, expectedModelHash, context = {}) {
  const status = String(result?.status || '').toLowerCase();
  const requested = String(result?.qualification || '').toLowerCase();
  const engineId = result?.engine?.id || context.engine?.id || null;
  const capability = getNonlinearCapability(engineId);
  if (requested === 'legacy-preliminary' || isLegacyNonlinearEngine(engineId)) return 'legacy-preliminary';
  if (status === 'unsupported' || requested === 'unsupported') return 'unsupported';
  if (status === 'blocked' || requested === 'blocked') return 'blocked';
  if (isPreliminary(result) || status === 'review-required') return 'preliminary';
  if (!result?.ok) return 'invalid';
  if (capability?.qualificationCeiling && capability.qualificationCeiling !== 'verified') {
    return capability.qualificationCeiling;
  }
  if (hasAcceptedAnalysisEvidence(result, expectedModelHash, context)) return 'verified';
  return 'candidate';
}

function isPreliminary(result) {
  return result?.review?.productionReady === false
    || result?.payload?.review?.productionReady === false
    || result?.designBlocked === true
    || result?.payload?.designBlocked === true;
}

function hasAcceptedAnalysisEvidence(result, expectedModelHash, context = {}) {
  const evidence = result?.analysisEvidence
    || result?.verificationEvidence
    || result?.resultEvidence?.analysis
    || result?.resultEvidence?.verification
    || null;
  if (!evidence) return false;
  const subject = buildAnalysisEvidenceSubject({
    modelHash: expectedModelHash,
    caseId: context.caseId,
    caseHash: context.caseHash,
    domainHash: context.domainHash,
    engine: context.engine,
  });
  return validateAnalysisEvidenceAcceptance(evidence, subject).ok;
}

function currentModelHash(current) {
  if (current == null) return null;
  if (typeof current === 'string') return current;
  if (typeof current.currentModelHash === 'string') return current.currentModelHash;
  if (typeof current.modelHash === 'string' && Object.keys(current).every((key) => key === 'modelHash')) return current.modelHash;
  return modelHash(current.currentModel || current.model || current);
}

function normalizeWarnings(result) {
  return (result?.warnings || result?.validation?.warnings || []).map((item) => typeof item === 'string' ? { code: item, message: item } : clone(item));
}

function normalizeFailure(result) {
  return {
    code: result?.reason || result?.code || 'ANALYSIS_FAILED',
    message: result?.message || result?.error?.message || null,
  };
}

function librarySnapshot(item = {}) {
  return {
    id: item.id || null,
    version: item.version ?? 1,
    name: item.name || null,
    designation: item.designation || item.grade?.designation || null,
    source: clone(item.source || null),
    elastic: clone(item.elastic || null),
    strength: clone(item.strength || null),
    properties: clone(item.properties || null),
  };
}

function clone(value) {
  if (value == null) return value;
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}
