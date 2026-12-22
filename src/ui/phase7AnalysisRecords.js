import { retainedBytes } from '../core/resourceBudget.js';
import {
  analysisRunCanTransferToDesign,
  appendAnalysisRun,
  createAnalysisRunRecord,
  createAnalysisRunRecordAsync,
  createAnalysisRunStore,
} from '../core/analysisRunRecord.js';
import { resolveMaterialRecord, resolveSectionRecord } from '../materials/registry.js';
import { modelHash } from '../core/modelHash.js';
import { requiresElasticReanalysis } from '../core/elasticDemandSources.js';
import { createResultSelectionStore } from './resultSelectionStore.js';

export const PHASE7_ANALYSIS_RECORDS_VERSION = 'p7-m11-analysis-record-integration-v1';

export function ensurePhase7AnalysisState(target = globalThis, initialSelection = {}) {
  if (!target.__SStructuresAnalysisRunStore) {
    target.__SStructuresAnalysisRunStore = deepFreeze(createAnalysisRunStore());
  }
  target.__SStructuresAnalysisLatestAttempts ||= {};
  target.__SStructuresAnalysisResults ||= {};
  if (!target.SStructuresResultSelection) {
    target.SStructuresResultSelection = createResultSelectionStore(initialSelection);
  }
  target.SStructuresResultSelectionStore ||= target.SStructuresResultSelection;
  return {
    runStore: target.__SStructuresAnalysisRunStore,
    resultSelection: target.SStructuresResultSelection,
  };
}

function attemptInput(target, model, analysisCase, result, options) {
  ensurePhase7AnalysisState(target);
  const caseId = String(result?.caseId || analysisCase?.id || 'UNSPECIFIED');
  const normalizedResult = normalizeAttemptResult(result);
  const sequence = Number(target.__SStructuresAnalysisAttemptSequence || 0) + 1;
  target.__SStructuresAnalysisAttemptSequence = sequence;
  const attemptId = options.attemptId
    || result?.attemptId
    || `${caseId}:${result?.completedAt || options.finishedAt || 'unspecified'}:${sequence}`;
  return {
    model: analysisModelSnapshot(model),
    analysisCase,
    result: normalizedResult,
    attemptId,
    startedAt: result?.startedAt || options.startedAt || null,
    finishedAt: result?.completedAt || options.finishedAt || null,
  };
}

function finishRecord(mutableRecord, model, result) {
  mutableRecord.provenance = {
    ...mutableRecord.provenance,
    ...referencedLibraryProvenance(model),
    resultQualification: {
      value: mutableRecord.qualification,
      source: 'analysis-run-record',
      requestedValue: result?.qualification || null,
    },
  };
  return deepFreeze(mutableRecord);
}

export function recordPhase7AnalysisAttempt(target, model, analysisCase, result, options = {}) {
  const input = attemptInput(target, model, analysisCase, result, options);
  const record = finishRecord(createAnalysisRunRecord(input), model, result);
  const {caseId} = record;
  return publishAttempt(target, record, options, () => {
    if (target.SStructuresWorkflowResults && target.SStructuresEngine?.getWorkflowInputIdentity) {
      const persistedCase = (model.analysisCases || []).find(row => row.id === caseId) || analysisCase;
      const identity = options.workflowInputIdentity || target.SStructuresEngine.getWorkflowInputIdentity({model, analysisCase:persistedCase});
      target.SStructuresWorkflowResults.recordAnalysis(record, identity, {shareImmutable:true,model});
    }
  });
}

// UI and WebMCP must never see a partial result. Check cancellation and the
// active project again before the synchronous catalog/selection handoff.
export async function preparePhase7AnalysisAttempt(target, model, analysisCase, result, options) {
  return (await stagePhase7AnalysisAttempt(target, model, analysisCase, result, options)).commit;
}

// Capture the runner's graph once, before yielding. The job and the catalog
// must use the same verified snapshot, including aliases and Set members.
export async function stagePhase7AnalysisAttempt(target, model, analysisCase, result, options) {
  const {signal, onProgress, workflowInputIdentity} = options;
  const labels = {
    'analysis-integrity': '해석 기록 확인',
    'analysis-result': '원본 결과 확인',
    'analysis-projection': '비교용 결과 확인',
  };
  let previous = '', lastBytes = 0;
  function progress(stage, bytes) {
    if (stage !== previous || bytes - lastBytes >= 2 * 1024 * 1024) {
      previous = stage;
      lastBytes = bytes;
      const amount = bytes >= 1024 ** 2 ? ' · ' + Math.floor(bytes / 1024 ** 2) + ' MiB' : '';
      onProgress({stage, bytes, message: labels[stage] + amount});
      signal.throwIfAborted();
    }
  }
  const requested = { qualification: result?.qualification };
  const pending = createAnalysisRunRecordAsync(attemptInput(target, model, analysisCase, result, options), {
    signal, freezeForPublication: true, onBytes: bytes => progress('analysis-integrity', bytes),
  });
  result = null; // The private record now owns the result data.
  const mutable = await pending;
  const record = finishRecord(mutable, model, requested);
  const commit = await target.SStructuresWorkflowResults.prepareAnalysis(
    record, workflowInputIdentity, {model, signal, progress});
  return {
    result: record.result,
    commit() {
      signal.throwIfAborted();
      return publishAttempt(target, record, options, commit);
    },
  };
}

function publishAttempt(target, record, options, commit) {
  const {caseId} = record;
  const previousSuccessful = target.__SStructuresAnalysisRunStore.lastSuccessful?.[caseId] || null;
  const previousPublished = target.__SStructuresAnalysisResults[caseId] || null;
  const nextStore = deepFreeze(appendAnalysisRun(target.__SStructuresAnalysisRunStore, record, {immutableInputs:true}));
  // Reserve the legacy metadata before publishing either catalog. If the
  // second reservation fails, neither a new revision nor a ghost run remains.
  const owner = 'legacy-run-catalog', budget = target.SStructuresResourceBudget;
  const previousBytes = budget?.snapshot().owners[owner];
  if (budget) {
    const metadata = Object.entries(nextStore.attempts).map(([id, rows]) =>
      [id, rows.map(({result, ...rest}) => rest)]);
    budget.reserve(owner, retainedBytes(Object.fromEntries(metadata)));
  }
  try { commit(); } catch (error) {
    if (previousBytes != null) budget.reserve(owner, previousBytes);
    else budget?.release(owner);
    throw error;
  }
  target.__SStructuresResultRevision = (target.__SStructuresResultRevision || 0) + 1;
  target.__SStructuresAnalysisRunStore = nextStore;
  const publishedResult = deepFreeze({
    ...record.result,
    ok: record.runStatus === 'ok',
    qualification: record.qualification,
    designTransferAllowed: record.designTransferAllowed,
    runRecordId: record.id,
    analysisProvenance: clone(record.provenance),
  });
  target.__SStructuresAnalysisLatestAttempts[caseId] = publishedResult;

  let retainedResult = null;
  if (record.runStatus === 'ok') target.__SStructuresAnalysisResults[caseId] = publishedResult;
  else if (previousSuccessful || successfulPublishedResult(previousPublished)) {
    retainedResult = previousPublished || resultFromRecord(previousSuccessful);
  }
  else target.__SStructuresAnalysisResults[caseId] = publishedResult;

  if (record.runStatus === 'ok') {
    target.SStructuresResultSelection.set({ activeCaseId: caseId, activeResultId: record.id, selectedComboId: null, inputHash: options.workflowInputIdentity?.inputHash || null }, 'analysis-run');
  } else {
    target.SStructuresResultSelection.set({
      activeCaseId: caseId,
      activeResultId: null, selectedComboId: null,
    }, 'analysis-run-failed');
  }
  return { version: PHASE7_ANALYSIS_RECORDS_VERSION, result: publishedResult, record, retainedResult, previousSuccessful };
}

export function getPhase7AnalysisRunStore(target = globalThis) {
  ensurePhase7AnalysisState(target);
  return clone(target.__SStructuresAnalysisRunStore);
}

export function getPhase7LatestAttempts(target = globalThis) {
  ensurePhase7AnalysisState(target);
  return clone(target.__SStructuresAnalysisLatestAttempts);
}

export function findPhase7AnalysisRun(target = globalThis, input = {}) {
  ensurePhase7AnalysisState(target);
  const store = target.__SStructuresAnalysisRunStore;
  const stringCaseId = typeof input === 'string' && store.attempts?.[input] ? input : null;
  const recordId = typeof input === 'string' && !stringCaseId ? input : input.runRecordId || input.recordId;
  if (recordId) {
    for (const rows of Object.values(store.attempts || {})) {
      const found = rows.find((record) => record.id === recordId);
      if (found) return clone(found);
    }
    return null;
  }
  const caseId = stringCaseId || (typeof input === 'string' ? input : input.analysisCaseId || input.caseId);
  if (!caseId) return null;
  if (input.latestAttempt || input.attempt === 'latest') {
    const attempts = store.attempts?.[caseId] || [];
    return attempts.length ? clone(attempts[attempts.length - 1]) : null;
  }
  return clone(store.lastSuccessful?.[caseId] || null);
}

export function phase7DesignTransferDecision(target = globalThis, input = {}) {
  const record = input?.record?.runStatus ? clone(input.record) : findPhase7AnalysisRun(target, input);
  if (!record) {
    return { ok: false, allowed: false, code: 'ANALYSIS_RUN_RECORD_NOT_FOUND', record: null };
  }
  const currentModel = resolveCurrentModel(target, input);
  const currentModelHash = currentModel == null ? null : phase7ModelHash(currentModel);
  const recordEligible = analysisRunCanTransferToDesign(record);
  const currentModelMatches = currentModelHash == null || currentModelHash === record.modelHash;
  const payload = record.result?.payload || record.result;
  const staleReactions = recordEligible && currentModelMatches
    && requiresElasticReanalysis(currentModel || payload?.model, payload);
  const allowed = recordEligible && currentModelMatches && !staleReactions;
  const code = allowed
    ? null
    : recordEligible && !currentModelMatches
      ? 'ANALYSIS_RESULT_MODEL_CHANGED'
      : staleReactions ? 'ELASTIC_REANALYSIS_REQUIRED' : 'ANALYSIS_RESULT_NOT_VERIFIED';
  return {
    ok: allowed,
    allowed,
    code,
    record,
    qualification: record.qualification,
    runStatus: record.runStatus,
    modelHash: record.modelHash,
    currentModelHash,
    currentModelMatches,
    message: allowed
      ? null
      : code === 'ANALYSIS_RESULT_MODEL_CHANGED'
        ? 'Design transfer requires the current model to match the immutable analysis run record.'
        : staleReactions
          ? 'Reanalyze the model to recover support reactions separately from constraint actions.'
          : `Design transfer requires a successful verified result; received ${record.runStatus}/${record.qualification}.`,
  };
}

export function phase7ModelHash(model = {}) {
  return modelHash(analysisModelSnapshot(model));
}

function normalizeAttemptResult(result = {}) {
  const status = normalizedStatus(result.status);
  const designBlocked = result.designBlocked === true || result.payload?.designBlocked === true;
  const ok = result.ok === true || (result.ok !== false && status !== 'failed');
  let qualification = normalizedQualification(result.qualification);
  if (!qualification && (
    status === 'review-required'
    || designBlocked
    || result.review?.productionReady === false
    || result.payload?.review?.productionReady === false
  )) qualification = 'preliminary';
  const publishedStatus = status === 'failed'
    ? 'failed'
    : status && status !== 'ok'
      ? status
      : designBlocked
        ? 'designBlocked'
        : qualification === 'preliminary'
          ? 'preliminary'
          : status || 'ok';
  const normalized = {
    ...result, // createAnalysisRunRecord takes an isolated snapshot.
    status: publishedStatus,
    ok,
    designBlocked,
  };
  if (qualification) normalized.qualification = qualification;
  else delete normalized.qualification;
  return normalized;
}

function resultFromRecord(record) {
  return record?.result ? deepFreeze({
    ...clone(record.result),
    qualification: record.qualification,
    designTransferAllowed: record.designTransferAllowed,
    runRecordId: record.id,
    analysisProvenance: clone(record.provenance),
  }) : null;
}

function referencedLibraryProvenance(model = {}) {
  const materialRefs = [...new Set((model.members || []).map((member) => member.matId).filter(Boolean))];
  const sectionRefs = [...new Set((model.members || []).map((member) => member.secId).filter(Boolean))];
  return {
    referencedMaterials: materialRefs.map((reference) => libraryReferenceSnapshot(reference, resolveMaterialRecord(model, reference))),
    referencedSections: sectionRefs.map((reference) => libraryReferenceSnapshot(reference, resolveSectionRecord(model, reference))),
  };
}

function libraryReferenceSnapshot(reference, record) {
  return {
    reference,
    resolved: record ? `${record.id}@${record.version || 1}` : null,
    id: record?.id || null,
    version: record?.version || null,
    source: clone(record?.source || null),
    elastic: clone(record?.elastic || null),
    strength: clone(record?.strength || null),
    properties: clone(record?.properties || null),
    unresolved: !record,
  };
}

function successfulPublishedResult(result) {
  return Boolean(result && result.status !== 'failed' && result.ok !== false);
}

function resolveCurrentModel(target, input = {}) {
  if (Object.prototype.hasOwnProperty.call(input, 'currentModel')) return input.currentModel;
  if (typeof target?.SStructuresEngine?.getCurrentModel === 'function') return target.SStructuresEngine.getCurrentModel();
  if (typeof target?.model === 'function') return target.model();
  return null;
}

function analysisModelSnapshot(model = {}) {
  const snapshot = clone(model) || {};
  if (Array.isArray(snapshot.analysisCases)) {
    snapshot.analysisCases = snapshot.analysisCases.map((item) => {
      const next = { ...item };
      delete next.status;
      delete next.lastRun;
      delete next.staleReason;
      return next;
    });
  }
  return snapshot;
}

function normalizedQualification(value) {
  const qualification = String(value || '').trim().toLowerCase();
  return ['verified', 'candidate', 'preliminary', 'legacy-preliminary', 'implemented', 'blocked', 'unsupported', 'invalid'].includes(qualification)
    ? qualification
    : null;
}

function normalizedStatus(value) {
  const status = String(value || '').trim();
  if (!status) return '';
  const lower = status.toLowerCase();
  if (lower === 'designblocked' || lower === 'design-blocked') return 'designBlocked';
  return lower;
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function clone(value) {
  if (value == null) return value;
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}
