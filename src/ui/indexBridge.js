import {installWorkspaceUx} from './workspaceUx.js';
import {installInputLoadDisplay} from './indexLoadDisplay.js';
import { updatedElasticSettings } from '../core/shearDeformation.js';
import { installNativeLayers } from '../viewer/nativeLayers.js';
import { createGeometryPatchService, GEOMETRY_PATCH_VERSION } from '../modeling/geometryPatchService.js';
import { readMemberForces } from './memberForceQuery.js';
import { createElasticAccess } from '../compute/product/elasticAccess.js';
import { elasticReportPage } from '../report/danb/elasticReport.js';
import { installElasticDesk } from './elasticDesk.js';
import { resolveNativeVisualContext } from './nativeCombo.js';
import {createNativeCanvasResult} from './nativeCanvasResult.js';
import {prepareRcSpliceMemberMesh} from '../compute/product/rcSpliceMemberMesh.js';
import {createRcSpliceExecution} from '../compute/product/rcSpliceExecution.js';
import {evaluateSpliceElasticTransfer} from '../compute/product/spliceTransferService.js';
import {createRcServiceWorkflow} from '../compute/product/rcServiceWorkflow.js';
import {createPracticalResultCache} from '../compute/product/practicalResultCache.js';
import { checkpointStagingBytes, createWorkflowCheckpointRepository } from '../compute/product/workflowCheckpoint.js';
import { getDesignModules } from '../metadata/designModuleCapabilities.js';
import { getDesignRuleCatalog } from '../metadata/designRuleCatalog.js';
import { getDesignInputSchema, getDesignRecords } from '../modeling/practicalDesignInputs.js';
import { createBrowserReviewPdfExporter } from '../report/phase22/browserReviewPdf.js';
import { createBrowserMemoryDiagnostics } from '../compute/telemetry/browserMemory.js';
import { runWithBoundedWorkerCancellation } from '../compute/product/boundedWorkerCancellation.js';
import { createProductBook, extractProductModel, installIndexNativePersistence } from './indexNativePersistence.js';
import { createResourceBudget, retainedBytes } from '../core/resourceBudget.js';
import { selectStaticResult, latestDisplayResult, resultCanDisplay } from './resultSelectionProjection.js';
import { createResultPreparationBuilders } from '../compute/product/resultPreparationBuilders.js';
import { createWorkflowInputIdentity, sameWorkflowInput } from '../core/workflowIdentity.js';
import { stableHash } from '../core/stableHash.js';
import { resolveMemberLibrary } from '../materials/registry.js';
import { createWorkflowResultStore } from '../compute/product/workflowResults.js';
import { createElasticReviewService } from '../compute/product/elasticReviewService.js';
import { installIndexDesignReview } from './indexDesignReview.js';
import { installResultViewCache, COMPUTED_RESULT_VIEWS } from './resultViewCache.js';
import { createDesignInputService } from '../modeling/designInputService.js';
import { createDesignDependencyIdentity } from '../core/designDependencyIdentity.js';
import { createPracticalWorkflowService } from '../compute/product/practicalWorkflowService.js';
import { createDrawingExportService,loadBundledDrawingFont } from '../report/phase24/drawingExportService.js';
import { installIndexDesignInput } from './indexDesignInput.js';
import { migrateToCurrent, migrateToV3, validateModel as validateCoreModel } from '../core/model.js';
import { installWebMcp } from './webmcp/register.js';
import { buildStorySummary } from '../core/storySummary.js';
import { buildStoryMassSummary } from '../core/storyMassSummary.js';
import { buildDiaphragmSummary } from '../core/diaphragmSummary.js';
import { buildMemberReleaseSummary } from '../core/memberReleaseSummary.js';
import { buildKdsLoadStandardAudit, getKdsLoadStandardRegistry as getCoreKdsLoadStandardRegistry, summarizeKdsLoadCombinationCoverage, summarizeKdsLoadCombinationRules } from '../core/kdsLoadCombinations.js';
import { applyDesignBasisLoads as applyDesignBasisLoadsToModel, buildDesignBasisInputState, buildEccentricStoryLoadDistribution, estimateModelLoads } from '../design/loadEstimation.js';
import { buildDesignDemandPackage } from '../design/designDemandPackage.js';
import { analyzeLegacyUiSnapshot, runLegacyUiPushover } from '../compute/product/legacyUiCompatibility.js';
import { createAnalysisCase, normalizeAnalysisCase } from '../core/analysisCase.js';
import { runAnalysisCase as runCoreAnalysisCase, runAnalysisCaseAsync as runCoreAnalysisCaseAsync, runAnalysisCases as runCoreAnalysisCases, normalizeAnalysisCaseSettings, createAnalysisCaseResult } from './analysisRunners.js';
import { createAnalysisProductService } from '../compute/product/analysisProductService.js';
import { createElasticAnalysisService } from '../compute/product/elasticAnalysisService.js';
import { responseSpectrumPayload } from '../compute/product/eigenCasePayload.js';
import { createEigenAnalysisService } from '../compute/product/eigenAnalysisService.js';
import { createNonlinearProductService } from '../nonlinear/product/jobManager.js';
import { nonlinearProductModelHash } from '../nonlinear/product/preflight.js';
import { ensurePhase7AnalysisState, findPhase7AnalysisRun, getPhase7AnalysisRunStore, getPhase7LatestAttempts, phase7DesignTransferDecision, phase7ModelHash, stagePhase7AnalysisAttempt, recordPhase7AnalysisAttempt } from './phase7AnalysisRecords.js';
import { installIndexResultsPanel } from './indexResultsPanel.js';
import { installIndexPushoverPanel } from './indexPushoverPanel.js';
import { buildIndexResultVisuals } from './indexResultVisuals.js';
import { installIndexResultOverlay } from './indexResultOverlay.js';
import { installIndexNativeRibbon } from './indexNativeRibbon.js';
import { installIndexNativeResultControls } from './indexNativeResultControls.js';
import { installIndexNativeModeler } from './indexNativeModeler.js';
import { installIndexNativeAgentControls } from './indexNativeAgentControls.js';
import { installIndexNativeAdvancedAnalysis } from './indexNativeAdvancedAnalysis.js';
import { installIndexAnalysisCenter, markAnalysisCenterCasesStale } from './indexAnalysisCenter.js';
import { installIndexFloatingPanels } from './indexFloatingPanels.js';
import { installIndexProductHardening } from './indexProductHardening.js';
import { installIndexAgentCommandBridge } from './indexAgentCommandBridge.js';
import { installIndexRuntimeAdapter } from './indexRuntimeAdapter.js';
import { installElasticSetupWorkflow } from './indexElasticSetupWorkflow.js';
import { installElasticResultPopup } from './indexElasticResultPopup.js';
import { installNonlinearWorkflow } from './indexNonlinearWorkflow.js';
import { installNonlinearResultPopup } from './indexNonlinearResultPopup.js';
import { installIndexPhase13ElasticWorkspace } from './indexPhase13ElasticWorkspace.js';
import { buildPhase13ModelCheck } from '../modeling/phase13ModelCheck.js';
import { buildAgentManifest } from './agentManifest.js';
import { normalizeIndexResult } from './indexResultCompatibility.js';
import { decorateAgentControls, listAgentControls } from './indexAgentControlsDom.js';
import { applyKdsLoadCombinationsToModel, availableAgentActions, createIndexAgentApi } from './indexAgentApi.js';
import { installCalculationPackageMenuHook, installDetailedReportMenuHook } from './indexReportHooks.js';
import { createReportExportWorkflow, installReportExportUi } from './indexReportExportWorkflow.js';
import {getReportRuntimeQualification} from '../report/reportContract.js';









































































export const INDEX_BRIDGE_VERSION = 'p9-m10-index-engine-bridge';
export const INDEX_SYNC_ANALYSIS_DEPRECATION = Object.freeze({
  code: 'SYNC_PRODUCT_ANALYSIS_DEPRECATED',
  status: 'retained-approved-compatibility',
  reviewedAtMilestone: 'P9-M10',
  removalGate: 'PUBLIC_API_BREAK_APPROVAL_REQUIRED',
  message: 'Synchronous analysis execution is compatibility-only. Use startAnalysisRun/status/result.',
});
export { INDEX_LEGACY_RESULT_SHAPE_VERSION, normalizeIndexResult } from './indexResultCompatibility.js';
export { decorateAgentControls, listAgentControls } from './indexAgentControlsDom.js';
export { createIndexAgentApi } from './indexAgentApi.js';

export function analyzeForIndex(inputModel, options = {}) {
  const model = migrateToV3(inputModel);
  const result = analyzeLegacyUiSnapshot(model);
  return normalizeIndexResult(
    result,
    { requestedAt: options.requestedAt || new Date().toISOString() },
    { bridgeVersion: INDEX_BRIDGE_VERSION },
  );
}

export function validateForIndex(inputModel) {
  return validateCoreModel(migrateToV3(inputModel));
}

export function installIndexEngineBridge(target = globalThis) {
  if (!target || target.__SStructuresIndexBridgeInstalled) {
    return target?.SStructuresEngine || null;
  }

  const legacy = {
    analyzeModel: typeof target.analyzeModel === 'function' ? target.analyzeModel : null,
    validateModel: typeof target.validateModel === 'function' ? target.validateModel : null,
    installedAt: new Date().toISOString(),
  };

  ensurePhase7AnalysisState(target);
  let lastResult = null;
  let lastResultIdentity = null;
  // Published case results power the native canvas too. Do not expose that
  // alias as a second, unbound calculation if a later case attempt fails.
  const catalogPayloads = new WeakSet();
  let designInputResultsStale = false;
  const previousActiveResult = target.activeResult;
  if (typeof previousActiveResult === 'function') {
    target.activeResult = (...args) => {
      const selection = target.SStructuresResultSelection?.getState?.();
      if (selection?.activeCaseId) {
        const selected = latestDisplayResult(target, selection.activeCaseId);
        if ((designInputResultsStale && !selected?.restored) || !resultCanDisplay(selected) || selected.kind !== 'static') return null;
        return selectStaticResult(selected.payload, selection.selectedComboId || selected.settings?.comboId).result;
      }
      return designInputResultsStale ? null : previousActiveResult.apply(target, args);
    };
  }
  const resourceBudget = createResourceBudget();
  target.SStructuresResourceBudget = resourceBudget;
  const workflowResults = createWorkflowResultStore({budget:resourceBudget});
  const nativeCanvasResult=createNativeCanvasResult({runtime:target.SStructuresNativeRuntime,budget:resourceBudget});
  function syncNativeCanvas(){
    const selection=target.SStructuresResultSelection?.getState?.();
    if(!selection?.activeCaseId){nativeCanvasResult.clear();return;}
    const record=latestDisplayResult(target,selection.activeCaseId);
    const metadata=record?.runRecordId?bridge.getWorkflowAnalysisMetadata(record.runRecordId):null;
    nativeCanvasResult.sync(record,selection.selectedComboId,!!metadata?.ok&&!metadata.stale&&(!designInputResultsStale||record?.restored));
  }
  const checkpoints=createWorkflowCheckpointRepository({indexedDB:target.indexedDB,storage:target.SStructuresCheckpointStorage,budget:resourceBudget});
  let checkpointBusy=false,runtimeDisposed=false,checkpointGeneration=0;
  function assertCheckpointProject(projectId) {
    const bound=new URLSearchParams(target.location?.search||'').get('project');
    if(bound&&bound!==projectId)throw Object.assign(new Error('CHECKPOINT_PROJECT_MISMATCH'),{code:'CHECKPOINT_PROJECT_MISMATCH'});
  }
  // Storage reads may span a project replacement, an edit, or a complete job.
  // Recheck the live destination before replacing any part of it.
  function checkpointTarget(projectId, restoring, before, isCurrent) {
    const fail = code => { throw Object.assign(new Error(code),{code}); };
    const changed = restoring ? 'CHECKPOINT_RESTORE_REQUIRES_EMPTY_RUNTIME' : 'UNSAVED_RESULTS';
    if (runtimeDisposed) fail('RUNTIME_DISPOSED');
    assertCheckpointProject(projectId);
    if (isCurrent !== undefined && (typeof isCurrent !== 'function' || isCurrent() !== true)) fail('CHECKPOINT_SESSION_CHANGED');
    const model = bridge.getCurrentModel();
    const {sessionId,modelId} = target.SStructuresSelection?.session() || {};
    if (before && (before.generation !== checkpointGeneration || before.model !== model ||
        before.sessionId !== sessionId || before.modelId !== modelId)) fail('CHECKPOINT_SESSION_CHANGED');
    const catalog = workflowResults.getResourceState();
    const jobs = [...(analysisProductService?.listJobs() || []), ...(nonlinearProductService?.listJobs({model}) || [])];
    const jobState = JSON.stringify(jobs.map(({id,status})=>[id,status]));
    if (jobs.some(job=>['running','queued'].includes(job.status))) fail(restoring ? changed : 'ANALYSIS_BUSY');
    if (restoring && (catalog.analyses || catalog.designs)) fail(changed);
    if (before && (before.jobState !== jobState || before.analyses !== catalog.analyses || before.designs !== catalog.designs)) fail(changed);
    if (!restoring) {
      const selection = target.SStructuresResultSelection?.getState?.();
      if (selection?.activeCaseId || selection?.activeResultId) fail('PINNED_RESULT');
    }
    const inputHash = bridge.getWorkflowInputIdentity({model}).inputHash;
    const modelHash = stableHash(model);
    if (before && (before.inputHash !== inputHash || before.modelHash !== modelHash)) fail(restoring ? 'STALE_INPUT' : changed);
    const revision = target.__SStructuresResultRevision || 0;
    if (before && before.revision !== revision) fail(changed);
    if (restoring && (designInputs.hasRetainedState() || geometry.hasRetainedState() ||
        practicalWorkflow.hasRetainedState() || rcServiceWorkflow.hasRetainedState() ||
        rcSpliceExecution.hasRetainedState())) fail(changed);
    return {model,sessionId,modelId,generation:checkpointGeneration,inputHash,modelHash,jobState,revision,
      analyses:catalog.analyses,designs:catalog.designs};
  }
  target.SStructuresWorkflowResults = workflowResults;
  function requireLastResult() {
    if (!lastResult) throw Object.assign(new Error('Run analysis before preparing a result view.'), { code: 'RESULT_REQUIRED' });
    if (lastResultIdentity !== bridge.getWorkflowInputIdentity().inputHash) throw Object.assign(new Error('Analysis input changed.'), { code: 'STALE_INPUT' });
    return structuredClone(lastResult);
  }
  let nonlinearProductService = null;
  let analysisProductService = null;
  let elasticProductService = null;
  let eigenProductService = null;
  const bridge = {
    getDesignModules,
    getDesignRuleCatalog,
    getDesignInputSchema,
    getDesignRecords:args=>getDesignRecords(bridge.getCurrentModel(),args),
    getRcSpliceMemberMesh:args=>{
      if(args.inputHash!==bridge.getWorkflowInputIdentity().inputHash)throw Object.assign(Error('STALE_INPUT'),{code:'STALE_INPUT'});
      const result=prepareRcSpliceMemberMesh(bridge.getCurrentModel(),args);
      if(args.inputHash!==bridge.getWorkflowInputIdentity().inputHash)throw Object.assign(Error('STALE_INPUT'),{code:'STALE_INPUT'});
      return {ok:true,...result,inputHash:args.inputHash};
    },
    evaluateSpliceElasticTransfer:args=>{
      if(args.inputHash!==bridge.getWorkflowInputIdentity().inputHash)throw Object.assign(new Error('STALE_INPUT'),{code:'STALE_INPUT'});
      const result=evaluateSpliceElasticTransfer(bridge.getCurrentModel(),args);
      if(args.inputHash!==bridge.getWorkflowInputIdentity().inputHash)throw Object.assign(new Error('STALE_INPUT'),{code:'STALE_INPUT'});
      return {...result,inputHash:args.inputHash};
    },
    version: INDEX_BRIDGE_VERSION,
    legacy,
    analyzeModel(model, options) {
      const result = analyzeForIndex(model, options);
      resourceBudget.reserve('native-last-analysis',retainedBytes(result));
      lastResult = result;
      lastResultIdentity = bridge.getWorkflowInputIdentity({ model }).inputHash;
      designInputResultsStale = false;
      const staleNotice = target.document?.getElementById?.('ssDesignInputStale');
      if (staleNotice) staleNotice.hidden = true;
      target.__SStructuresResultRevision = (target.__SStructuresResultRevision || 0) + 1;
      return lastResult;
    },
    validateModel: validateForIndex,
    migrateToV3,
    getLastResult() {
      if (!lastResult || lastResultIdentity !== bridge.getWorkflowInputIdentity().inputHash) return null;
      return structuredClone(lastResult);
    },
    getWorkflowInputIdentity(input = {}) {
      const model = input.model || bridge.getCurrentModel();
      const analysisCase = input.analysisCase || (input.caseId ? (model.analysisCases || []).find(row => row.id === input.caseId) : null);
      return createWorkflowInputIdentity({ model, analysisCase, settings: input.settings,
        designSettings: input.designSettings, build: target.SStructuresBuildIdentity || null,
        rulePack: target.SStructuresRulePackIdentity || null,
        library: resolveMemberLibrary(model) });
    },
    getWorkflowAnalysisResult(analysisRunId) {
      const record = workflowResults.getAnalysisMetadata(analysisRunId);
      if (!record.ok) return record;
      return workflowResults.getAnalysis(analysisRunId, bridge.getWorkflowInputIdentity({ caseId: record.caseId }));
    },
    getDesignDependencies() {return createDesignDependencyIdentity(bridge.getCurrentModel(),bridge.getWorkflowInputIdentity());},
    listDesignAnalysisSources(){return workflowResults.listAnalysisMetadata().filter(r=>r.kind==='static').map(r=>({analysisRunId:r.analysisRunId,caseId:r.caseId,comboId:r.legacyRecord?.provenance?.combination?.id,method:r.legacyRecord?.provenance?.analysisCase?.settings?.pDeltaMethod||'off',stale:!sameWorkflowInput(r.identity,bridge.getWorkflowInputIdentity({caseId:r.caseId})),executionStatus:r.executionStatus,derived:!!r.derivation}));},
    reuseDesignAnalysis({analysisRunId,inputHash}) {
      if(inputHash!==bridge.getWorkflowInputIdentity().inputHash)throw Object.assign(new Error('STALE_INPUT'),{code:'STALE_INPUT'});
      const record=workflowResults.getAnalysisMetadata(analysisRunId);if(!record.ok)return record;
      const result=workflowResults.reuseAnalysis(analysisRunId,bridge.getWorkflowInputIdentity({caseId:record.caseId}),bridge.getCurrentModel());
      if(!result.ok)return result;
      target.__SStructuresResultRevision=(target.__SStructuresResultRevision||0)+1;
      return {ok:true,analysisRunId:result.analysisRunId,identity:result.identity,derivation:result.derivation||null,designTransferAllowed:false};
    },
    getWorkflowAnalysisMetadata(analysisRunId) {
      const record=workflowResults.getAnalysisMetadata(analysisRunId);
      return record.ok?{...record,stale:!sameWorkflowInput(record.identity,bridge.getWorkflowInputIdentity({caseId:record.caseId}))}:record;
    },
    getDesignReviewContext() {
      const inputIdentity = bridge.getWorkflowInputIdentity();
      return { inputIdentity, designRuns: workflowResults.listDesignRuns(inputIdentity) };
    },
    getDesignReviewMetadata:id=>workflowResults.getDesignMetadata(id,bridge.getWorkflowInputIdentity()),
    getWorkflowAnalysisSlice(analysisRunId,query) {
      const record=workflowResults.getAnalysisMetadata(analysisRunId);if(!record.ok)return record;
      return workflowResults.getAnalysisSlice(analysisRunId,bridge.getWorkflowInputIdentity({caseId:record.caseId}),query);
    },
    getMemberForces(input) {
      target.SStructuresSelection?.checkProject();
      const session = target.SStructuresSelection?.session();
      return readMemberForces(bridge, input, { workflowResults, lastResult, lastResultIdentity, session });
    },
    getResultVisuals(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      const visual = resolveNativeVisualContext(target, bridge.getLastResult(), options);
      if (!visual.analysis) throw Object.assign(new Error('Current analysis result required.'), {code:'RESULT_REQUIRED'});
      return buildIndexResultVisuals(model, visual.analysis, visual.options);
    },
    getReport(options = {}) { return resultBuilders.getReport(options); },
    getDetailedReport(options = {}) { return resultBuilders.getDetailedReport(options); },
    getCalculationPackage(options = {}) { return resultBuilders.getCalculationPackage(options); },
    getPhase13ModelCheck() {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      const integrated = target.SStructuresPhase13Workspace?.getModelCheckSnapshot?.();
      if (integrated) return integrated;
      const check = buildPhase13ModelCheck(model);
      return cloneValue({
        version: 'p13-m2-model-check-surface-v1',
        projectId: model.meta?.id || model.meta?.projectId || model.id || 'LOCAL-PROJECT',
        revisionId: model.meta?.revisionId || null,
        modelHash: check.modelHash,
        ok: check.ok,
        summary: check.summary,
        issues: check.issues,
        waivers: [],
      });
    },
    getPhase13IssueWaivers() {
      return cloneValue(bridge.getPhase13ModelCheck()?.waivers || []);
    },
    getPhase13MilestoneSnapshot() {
      return cloneValue(target.SStructuresPhase13Workspace?.getMilestoneSnapshot?.() || null);
    },
    getKdsLoadCombinationCoverage(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return summarizeKdsLoadCombinationCoverage(model, options);
    },
    getKdsLoadCombinationRules(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return summarizeKdsLoadCombinationRules(model, options);
    },
    getKdsLoadStandardRegistry() {
      return getCoreKdsLoadStandardRegistry();
    },
    getKdsLoadStandardAudit(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildKdsLoadStandardAudit(model, options);
    },
    getCombinationEnvelopeContract(options = {}) { return resultBuilders.getCombinationEnvelopeContract(options); },
    getDesignBasisLoadEstimation(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return model.loadEstimation || estimateModelLoads(model, options.designBasis || options, { generateLoads: false });
    },
    getDesignBasisInput(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildDesignBasisInputState(model, options.designBasis || options);
    },
    getRcDetailingReport(options = {}) { return resultBuilders.getRcDetailingReport(options); },
    getSteelDetailingReport(options = {}) { return resultBuilders.getSteelDetailingReport(options); },
    getConnectionFoundationReport(options = {}) { return resultBuilders.getConnectionFoundationReport(options); },
    getMemberDesignTraceReport(options = {}) { return resultBuilders.getMemberDesignTraceReport(options); },
    getDesignDemandPackage(options = {}) { return resultBuilders.getDesignDemandPackage(options); },
    getPracticePlatformReadiness(options = {}) { return resultBuilders.getPracticePlatformReadiness(options); },
    getPracticeValidationReport(options = {}) { return resultBuilders.getPracticeValidationReport(options); },
    getPilotProjectValidation(options = {}) { return resultBuilders.getPilotProjectValidation(options); },
    getServiceabilityDriftReport(options = {}) { return resultBuilders.getServiceabilityDriftReport(options); },
    getAdvancedElasticTrace(options = {}) { return resultBuilders.getAdvancedElasticTrace(options); },
    getResultPostprocessing(options = {}) { return resultBuilders.getResultPostprocessing(options); },
    getStorySummary() {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildStorySummary(model);
    },
    getStoryMassSummary() {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildStoryMassSummary(model);
    },
    getEccentricStoryLoadDistribution(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildEccentricStoryLoadDistribution(model, options);
    },
    getMemberReleaseSummary() {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildMemberReleaseSummary(model);
    },
    getMemberReleaseBenchmark(options = {}) { return resultBuilders.getMemberReleaseBenchmark(options); },
    getDiaphragmSummary() {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return buildDiaphragmSummary(model);
    },
    getRigidDiaphragmBenchmark(options = {}) { return resultBuilders.getRigidDiaphragmBenchmark(options); },
    applyDesignBasisLoads(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      const estimation = applyDesignBasisLoadsToModel(model, options.designBasis || options, options);
      bridge.analyzeModel(model);
      if (typeof target?.reanalyze === 'function') target.reanalyze(true);
      return estimation;
    },
    applyKdsLoadCombinations(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      const applied = applyKdsLoadCombinationsToModel(target, bridge, model, options);
      bridge.analyzeModel(model);
      return applied;
    },
    runPushover(options = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      return target.SStructuresPushoverPanel?.run?.(options) || runLegacyUiPushover(model, options);
    },
    getAnalysisCases() {
      const model = bridge.getCurrentModel();
      return model?.analysisCases || [];
    },
    setElasticFrameOptions({ inputHash, shear, geometry } = {}) {
      const model = bridge.getCurrentModel();
      if (!model || !inputHash || bridge.getWorkflowInputIdentity({model}).inputHash !== inputHash) {
        throw new Error('모델이 바뀌었습니다. 현재 모델을 다시 읽은 뒤 적용하세요.');
      }
      if (target.__SStructuresElasticBatchState?.running ||
        model.analysisCases?.some(row=>['running','queued','cancelling'].includes(row.status))) {
        throw new Error('해석이 끝난 뒤 적용하세요.');
      }
      const settings = updatedElasticSettings(model, shear, geometry);
      if (JSON.stringify(model.analysisSettings ?? {}) === JSON.stringify(settings)) return false;
      // Check identity construction before the one model write. Do not start a
      // solve in the background or continue displaying the old envelope.
      bridge.getWorkflowInputIdentity({model:{...model, analysisSettings:settings}});
      model.analysisSettings = settings;
      markAnalysisCenterCasesStale(target, bridge, 'elastic-frame-options-changed');
      target.SStructuresNativeRuntime?.clearAnalysisView?.();
      invalidateInputResults({}, 'analysis-case');
      return true;
    },
    addAnalysisCase(input = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      model.analysisCases ||= [];
      const analysisCase = createAnalysisCase(input, model.analysisCases);
      model.analysisCases.push(analysisCase);
      invalidateInputResults({}, 'analysis-case');
      return analysisCase;
    },
    updateAnalysisCase(id, patch = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      model.analysisCases ||= [];
      const index = model.analysisCases.findIndex((item) => item.id === id);
      if (index < 0) return null;
      const before = bridge.getWorkflowInputIdentity().inputHash;
      model.analysisCases[index] = normalizeAnalysisCase({ ...model.analysisCases[index], ...patch }, index);
      if (before !== bridge.getWorkflowInputIdentity().inputHash) invalidateInputResults({}, 'analysis-case');
      return model.analysisCases[index];
    },
    deleteAnalysisCase(id) {
      const model = bridge.getCurrentModel();
      if (!model?.analysisCases) return null;
      const index = model.analysisCases.findIndex((item) => item.id === id);
      if (index < 0) return null;
      const [removed] = model.analysisCases.splice(index, 1);
      if (target.__SStructuresAnalysisResults) delete target.__SStructuresAnalysisResults[id];
      invalidateInputResults({}, 'analysis-case');
      return removed;
    },
    runAnalysisCase(input = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      const analysisCase = resolveAnalysisCase(model, input);
      const result = runCoreAnalysisCase(model, analysisCase, { bridge });
      return { ...storeAnalysisResult(target, model, analysisCase, result), deprecation: INDEX_SYNC_ANALYSIS_DEPRECATION };
    },
    async runAnalysisCaseAsync(input = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return null;
      const analysisCase = resolveAnalysisCase(model, input);
      const job = bridge.startAnalysisRun({ ...input, model, analysisCase });
      await bridge.getProductAnalysisService().wait(job.id);
      // The case cache intentionally retains a prior success after a failed
      // attempt. An explicit run must report only its own result.
      return bridge.getAnalysisRunResult(job.id);
    },
    runAnalysisCases(input = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return [];
      const cases = Array.isArray(input) ? input : (input.cases || model.analysisCases || []);
      const results = runCoreAnalysisCases(model, cases, { bridge });
      return results.map((result) => {
        const analysisCase = (model.analysisCases || []).find((item) => item.id === result.caseId) || { id: result.caseId, kind: result.kind };
        return { ...storeAnalysisResult(target, model, analysisCase, result), deprecation: INDEX_SYNC_ANALYSIS_DEPRECATION };
      });
    },
    async runAnalysisCasesAsync(input = {}) {
      const model = bridge.getCurrentModel();
      if (!model) return [];
      const cases = Array.isArray(input) ? input : (input.cases || model.analysisCases || []);
      const jobs = [];
      for (const analysisCase of cases) {
        const job = bridge.startAnalysisRun({ ...input, model, analysisCase });
        jobs.push(job);
        await bridge.getProductAnalysisService().wait(job.id);
      }
      return jobs.map(job => bridge.getAnalysisRunResult(job.id));
    },
    getProductAnalysisService() {
      if (!analysisProductService) {
        analysisProductService = createAnalysisProductService({
          budget:resourceBudget,
          getModel: () => bridge.getCurrentModel(),
          nonlinearService: bridge.getNonlinearProductService(),
          normalizeSettings: normalizeAnalysisCaseSettings,
          captureInputIdentity: ({ model, analysisCase }) => bridge.getWorkflowInputIdentity({
            model, analysisCase: (model.analysisCases || []).find(row => row.id === analysisCase.id) || analysisCase,
          }),
          caseRunner: async (model, analysisCase, executionOptions = {}) => {
            if (analysisCase.kind === 'static' && typeof Worker !== 'undefined') {
              if (elasticProductService?.failed) {
                const failed = elasticProductService;
                elasticProductService = null;
                await failed.dispose();
                if (runtimeDisposed || executionOptions.signal?.aborted) {
                  throw Object.assign(new Error('Analysis cancelled during Worker cleanup.'), {code: 'CANCELLED'});
                }
              }
              elasticProductService ||= createElasticAnalysisService();
              const settings = normalizeAnalysisCaseSettings(analysisCase.kind, analysisCase.settings, analysisCase.input, analysisCase);
              const runId = executionOptions.plan?.runId;
              const service=elasticProductService;
                const completed = await runWithBoundedWorkerCancellation({
                  signal:executionOptions.signal,cancel:()=>service.cancel(runId),
                  dispose:()=>{if(elasticProductService===service)elasticProductService=null;return service.dispose();},
                  run:()=>service.run(model, {
                  runId,
                  caseId: analysisCase.id,
                  computeTarget: executionOptions.computeTarget,
                  settings,
                  onProgress: executionOptions.onProgress,
                })});
                return createAnalysisCaseResult(analysisCase, completed.result, settings);
            }
            if (['modal', 'responseSpectrum'].includes(analysisCase.kind) && typeof Worker !== 'undefined') {
              if (eigenProductService?.failed) {
                const failed = eigenProductService;
                eigenProductService = null;
                await failed.dispose();
                if (runtimeDisposed || executionOptions.signal?.aborted) {
                  throw Object.assign(new Error('Analysis cancelled during Worker cleanup.'), {code: 'CANCELLED'});
                }
              }
              eigenProductService ||= createEigenAnalysisService();
              const settings = normalizeAnalysisCaseSettings(analysisCase.kind, analysisCase.settings, analysisCase.input, analysisCase);
              const workerSettings = analysisCase.kind === 'responseSpectrum'
                ? { ...settings, responseSpectrum: settings.spectrum }
                : { ...settings, responseSpectrum: { enabled: false } };
              const runId = executionOptions.plan?.runId;
              const service=eigenProductService;
                const completed = await runWithBoundedWorkerCancellation({
                  signal:executionOptions.signal,cancel:()=>service.cancel(runId),
                  dispose:()=>{if(eigenProductService===service)eigenProductService=null;return service.dispose();},
                  run:()=>service.runModalRsa(model, {
                  runId,
                  caseId: analysisCase.id,
                  computeTarget: executionOptions.computeTarget,
                  settings: workerSettings,
                  onProgress: executionOptions.onProgress,
                })});
                const payload = analysisCase.kind === 'responseSpectrum'
                  ? responseSpectrumPayload(completed.result,settings) : completed.result;
                return createAnalysisCaseResult(analysisCase, payload, settings);
            }
            return runCoreAnalysisCaseAsync(model, analysisCase, { bridge, ...executionOptions });
          },
          prepareIsolatedPublication({ model, analysisCase, result, inputIdentity, signal, onProgress }) {
            return stagePhase7AnalysisAttempt(target, model, analysisCase, result, {
              workflowInputIdentity: inputIdentity, signal, onProgress,
            });
          },
          async onPublishResult({ model, analysisCase, result, inputIdentity, prepared }) {
            const currentModel = bridge.getCurrentModel() || model;
            const currentIdentity = bridge.getWorkflowInputIdentity({ model: currentModel, caseId: analysisCase.id });
            const current = currentIdentity.inputHash === inputIdentity?.inputHash;
            if (!current) {
              const row = (currentModel.analysisCases || []).find(item => item.id === analysisCase.id);
              if (row) { row.status = 'stale'; row.staleReason = 'input-changed-during-run'; }
            }
            const stored = storeAnalysisResult(target, model, analysisCase, result, {
              prepared, workflowInputIdentity: inputIdentity, stateModel: current ? currentModel : model,
            });
            if(current && stored.ok && analysisCase.kind==='static') {
              lastResult=stored.payload;
              if (lastResult && typeof lastResult==='object') catalogPayloads.add(lastResult);
              lastResultIdentity=bridge.getWorkflowInputIdentity().inputHash;
              resourceBudget.release('native-last-analysis');
              designInputResultsStale = false;
              const notice = target.document?.getElementById?.('ssDesignInputStale');
              if (notice) notice.hidden = true;
              const status = target.document?.getElementById?.('statusTxt');
              if (status) status.textContent = `${analysisCase.name || analysisCase.id} · 해석 완료 · 설계 검토 필요`;
              target.__SStructuresResultRevision = (target.__SStructuresResultRevision || 0) + 1;
              syncNativeCanvas();
              target.SStructuresSelection?.afterAnalysis();
              target.draw?.();
            }
            target.SStructuresWebMcp?.render?.();
            return {result:stored,catalogOwnsResult:true};
          },
        });
        target.SStructuresAnalysisProductService = analysisProductService;
      }
      return analysisProductService;
    },
    getAnalysisCapabilities(input = {}) {
      return bridge.getProductAnalysisService().getCapabilities(input);
    },
    validateAnalysisRun(input = {}) {
      return bridge.getProductAnalysisService().validate(input);
    },
    planAnalysisRun(input = {}) {
      return bridge.getProductAnalysisService().plan(input);
    },
    startAnalysisRun(input = {}) {
      return bridge.getProductAnalysisService().start(input);
    },
    cancelAnalysisRun(jobId) {
      return bridge.getProductAnalysisService().cancel(jobId);
    },
    pauseAnalysisRun(jobId) {
      return bridge.getProductAnalysisService().pause(jobId);
    },
    resumeAnalysisRun(jobId, input = {}) {
      return bridge.getProductAnalysisService().resume(jobId, input);
    },
    retryAnalysisRun(jobId, input = {}) {
      return bridge.getProductAnalysisService().retry(jobId, input);
    },
    getAnalysisRunStatus(jobId) {
      return bridge.getProductAnalysisService().getStatus(jobId);
    },
    listAnalysisRuns(input = {}) {
      return bridge.getProductAnalysisService().listJobs(input);
    },
    getAnalysisRunResult(jobId) {
      return bridge.getProductAnalysisService().getResult(jobId);
    },
    getAnalysisResultSlice(jobId, query = {}) {
      return bridge.getProductAnalysisService().getResultSlice(jobId, query);
    },
    getAnalysisRunReport(jobId, input = {}) {
      return bridge.getProductAnalysisService().getReport(jobId, input);
    },
    exportAnalysisTelemetry(jobId, input = {}) {
      return bridge.getProductAnalysisService().exportTelemetry(jobId, input);
    },
    getNonlinearProductService() {
      if (!nonlinearProductService) {
        nonlinearProductService = createNonlinearProductService({
          budget:resourceBudget,
          getModel: () => prepareNonlinearProductModel(bridge.getCurrentModel()),
          getBuildIdentity: () => target.SStructuresBuildIdentity || { unbound: true, sessionScope: 'current-page-only' },
          getRunRecords: () => getPhase7AnalysisRunStore(target),
          requireWorker: Boolean(target.document),
          onReplaceModel(nextModel, currentModel) {
            replaceModelContents(bridge.getCurrentModel() || currentModel, nextModel);
            bridge.markAnalysisCasesStale('nonlinear-properties-changed');
            resourceBudget.release('native-last-analysis');
            lastResult = null;
            lastResultIdentity = null;
            designInputResultsStale = true;
            nativeCanvasResult.clear();
            target.SStructuresSelection?.refreshModel({}, 'nonlinear');
            target.__SStructuresResultRevision = (target.__SStructuresResultRevision || 0) + 1;
            target.SStructuresAnalysisCenter?.refresh?.();
            target.draw?.();
          },
          onPublishResult({ job, model, analysisCase, result }) {
            const currentModel = bridge.getCurrentModel();
            const recordModel = currentModel && nonlinearProductModelHash(currentModel) === job.modelHash
              ? currentModel
              : model;
            const published = storeAnalysisResult(target, recordModel, analysisCase, result);
            return {
              ok: true,
              caseId: published.caseId || analysisCase.id,
              runRecordId: published.runRecordId || null,
              status: published.status || null,
              qualification: published.qualification || null,
              designBlocked: published.designBlocked === true,
            };
          },
        });
        target.SStructuresNonlinearProductService = nonlinearProductService;
      }
      return nonlinearProductService;
    },
    validateProductionNonlinearCase(input = {}) {
      const model = prepareNonlinearProductModel(bridge.getCurrentModel());
      return bridge.getNonlinearProductService().validate({ ...input, model });
    },
    createProductionNonlinearCase(input = {}) {
      const model = prepareNonlinearProductModel(bridge.getCurrentModel(), true);
      if (!model) return null;
      const analysisCase = bridge.getNonlinearProductService().createCase({ model, analysisCase: input });
      upsertAnalysisCase(model, analysisCase);
      target.SStructuresAnalysisCenter?.refresh?.();
      return analysisCase;
    },
    previewNonlinearAssignments(input = {}) {
      const model = prepareNonlinearProductModel(bridge.getCurrentModel());
      return bridge.getNonlinearProductService().previewAssignments({ ...input, model });
    },
    applyNonlinearAssignments(changeSet, input = {}) {
      const model = prepareNonlinearProductModel(bridge.getCurrentModel());
      return bridge.getNonlinearProductService().applyAssignments(changeSet, { ...input, model });
    },
    startNonlinearRun(input = {}) {
      const model = prepareNonlinearProductModel(bridge.getCurrentModel(), true);
      if (!model) return null;
      let analysisCase = input.analysisCase || null;
      if (!analysisCase && input.caseId) analysisCase = (model.analysisCases || []).find((row) => row.id === input.caseId) || null;
      if (!analysisCase) analysisCase = bridge.createProductionNonlinearCase(input);
      else upsertAnalysisCase(model, analysisCase);
      return bridge.getNonlinearProductService().start({ ...input, model, analysisCase });
    },
    pauseNonlinearRun(jobId) {
      return bridge.getNonlinearProductService().pause(jobId);
    },
    cancelNonlinearRun(jobId) {
      return bridge.getNonlinearProductService().cancel(jobId);
    },
    resumeNonlinearRun(jobId, input = {}) {
      return bridge.getNonlinearProductService().resume(jobId, input);
    },
    retryNonlinearRun(jobId, input = {}) {
      return bridge.getNonlinearProductService().retry(jobId, input);
    },
    getNonlinearRunStatus(jobId, input = {}) {
      return bridge.getNonlinearProductService().getStatus(jobId, input);
    },
    listNonlinearRuns(input = {}) {
      return bridge.getNonlinearProductService().listJobs(input);
    },
    getNonlinearRunGraph(input = {}) {
      return bridge.getNonlinearProductService().getRunGraph(input);
    },
    getNonlinearResult(jobId) {
      return bridge.getNonlinearProductService().getResult(jobId);
    },
    getNonlinearResultSlice(jobId, query = {}) {
      return bridge.getNonlinearProductService().getResultSlice(jobId, query);
    },
    exportNonlinearHistory(jobId, input = {}) {
      return bridge.getNonlinearProductService().exportHistory(jobId, input);
    },
    explainNonlinearFailure(jobId) {
      return bridge.getNonlinearProductService().explainFailure(jobId);
    },
    getNonlinearReport(jobId, input = {}) {
      return bridge.getNonlinearProductService().getReport(jobId, input);
    },
    getAnalysisResults() {
      return target.__SStructuresAnalysisResults || {};
    },
    getAnalysisCaseResult(id, options = {}) {
      if (options.latestAttempt || options.attempt === 'latest') {
        return (target.__SStructuresAnalysisLatestAttempts || {})[id] || null;
      }
      if (options.runRecordId || options.recordId) {
        const record = findPhase7AnalysisRun(target, options);
        return record ? {
          ...record.result,
          runRecordId: record.id,
          qualification: record.qualification,
          designTransferAllowed: record.designTransferAllowed,
          analysisProvenance: record.provenance,
        } : null;
      }
      return (target.__SStructuresAnalysisResults || {})[id] || null;
    },
    getAnalysisLatestAttempts() {
      return getPhase7LatestAttempts(target);
    },
    getAnalysisLatestAttempt(id) {
      return (target.__SStructuresAnalysisLatestAttempts || {})[id] || null;
    },
    getAnalysisRunStore() {
      return getPhase7AnalysisRunStore(target);
    },
    getAnalysisRunRecord(input = {}) {
      return findPhase7AnalysisRun(target, input);
    },
    getResultSelectionStore() {
      return target.SStructuresResultSelection;
    },
    getResultSelection() {
      return target.SStructuresResultSelection?.getState?.() || null;
    },
    setResultSelection(patch = {}, source = 'bridge') {
      return target.SStructuresResultSelection?.set?.(patch, source) || null;
    },
    selectResultEntity(type, id, source = 'bridge') {
      return target.SStructuresResultSelection?.selectEntity?.(type, id, source) || null;
    },
    canTransferAnalysisResultToDesign(input = {}) {
      return phase7DesignTransferDecision(target, input);
    },
    transferAnalysisResultToDesign(input = {}) {
      const decision = phase7DesignTransferDecision(target, input);
      if (!decision.allowed) return { ...decision, changed: false, demandPackage: null };
      const model = bridge.getCurrentModel();
      if (!model) return { ok: false, allowed: false, changed: false, code: 'MODEL_NOT_AVAILABLE', demandPackage: null };
      const sourceResult = decision.record.result?.payload || decision.record.result;
      const demandPackage = buildDesignDemandPackage(model, sourceResult, {
        ...(input.options || input),
        analysisRunRecord: decision.record,
      });
      if (demandPackage.designBlocked) return {
        ...decision, ok: false, allowed: false, changed: false,
        code: demandPackage.code, demandPackage: null,
      };
      return {
        ...decision,
        ok: true,
        changed: false,
        runRecordId: decision.record.id,
        demandPackage,
      };
    },
    markAnalysisCasesStale(reason = 'model-changed') {
      const changed = markAnalysisCenterCasesStale(target, bridge, reason);
      target.SStructuresAnalysisCenter?.refresh?.();
      target.SStructuresPhase13Workspace?.refresh?.();
      return changed;
    },
    getCapabilities() {
      return buildAgentManifest({
        bridgeVersion: INDEX_BRIDGE_VERSION,
        availableActions: availableAgentActions(),
        controls: target.document ? listAgentControls(target.document) : [],
      });
    },
    getRuntimeDiagnostics() {
      return target.SStructuresRuntimeAdapter?.getDiagnostics?.() || null;
    },
    getCurrentModel() {
      const model=typeof target.model === 'function' ? target.model() : null;
      if(!runtimeDisposed)resourceBudget.reserve('live-model',retainedBytes(model));
      return model;
    },
    getAgentState() {
      return target.__SStructuresAgentState || null;
    },
    reanalyze() {
      if (typeof target.reanalyze === 'function') target.reanalyze(true);
      return lastResult;
    },
  };

  const resultBuilders = createResultPreparationBuilders({ getModel: () => bridge.getCurrentModel(), getAnalysis: requireLastResult, getReportOptions: options => withAnalysisResults(target, options),
    decorateReport: value => attachPhase13MilestonesToReport(attachPhase13ModelCheckToReport(value, bridge.getPhase13ModelCheck()), bridge.getPhase13MilestoneSnapshot()),
    transferDesign: options => { const transfer = bridge.transferAnalysisResultToDesign(options); return transfer.ok ? transfer.demandPackage : transfer; }, });
  installResultViewCache(bridge, COMPUTED_RESULT_VIEWS, () => ({ inputHash: stableHash({
    input: bridge.getWorkflowInputIdentity().inputHash, revision: target.__SStructuresResultRevision || 0,
  }) }), { budget:target.SStructuresResourceBudget, getModelKey: () => bridge.getCurrentModel(), getInputIdentity: () => bridge.getWorkflowInputIdentity(), inputBuilders: { getElasticExpansionTrace: resultBuilders.getElasticExpansionTrace, getLoadsV2Trace: resultBuilders.getLoadsV2Trace } });
  target.analyzeModel = bridge.analyzeModel;
  target.validateModel = bridge.validateModel;
  const elasticAccess = createElasticAccess({
    bridge, catalog:workflowResults, budget:resourceBudget,
    session:()=>{target.SStructuresSelection?.checkProject();return target.SStructuresSelection?.session() || {};},
    native:hash=>lastResultIdentity === hash && !designInputResultsStale && !catalogPayloads.has(lastResult)
      ? {result:lastResult,revision:target.__SStructuresResultRevision || 0} : null,
  });
  Object.assign(bridge,{
    getElasticContext:elasticAccess.context, getElasticResult:elasticAccess.read,
    computeElasticResponse:elasticAccess.dynamic,
    getElasticReportPage:query=>elasticReportPage(elasticAccess.document(query),query),
  });
  target.SStructuresEngine = bridge;
  const subscribeCanvas = () => target.SStructuresResultSelection.subscribe((next, previous) => {
    // Changing the highlighted entity must never discard the current legacy solve.
    if (next.activeCaseId !== previous.activeCaseId || next.activeResultId !== previous.activeResultId
        || next.selectedComboId !== previous.selectedComboId || next.inputHash !== previous.inputHash) {
      if (next.activeCaseId || previous.activeCaseId) syncNativeCanvas();
      target.SStructuresSelection?.syncProperties();
      target.draw?.();
    }
  });
  let unsubscribeNativeCanvas = subscribeCanvas();
  bridge.resetModelDisplay = () => {
    checkpointGeneration++;
    // A different document can have identical input hashes, entity IDs and case IDs.
    // Retire the previous page's runs, including pending worker publications.
    elasticReview.dispose();
    analysisProductService?.resetProject();
    nonlinearProductService?.resetProject();
    workflowResults.dispose();
    sharedPracticalCache.clear();
    for (const service of [drawingExporter, practicalWorkflow, rcServiceWorkflow, rcSpliceExecution]) {
      service.dispose();
      service.resume();
    }
    resourceBudget.release('legacy-run-catalog');
    lastResult = lastResultIdentity = null;
    resourceBudget.release('native-last-analysis');
    nativeCanvasResult.clear();
    target.__SStructuresAnalysisResults = {};
    target.__SStructuresAnalysisLatestAttempts = {};
    delete target.__SStructuresAnalysisRunStore;
    ensurePhase7AnalysisState(target);
    target.__SStructuresResultRevision = (target.__SStructuresResultRevision || 0) + 1;
    bridge.clearResultViews();
    target.SStructuresAgent?.clearResultViews?.();
    delete target.__SStructuresElasticBatchState;
    target.SStructuresAnalysisCenter?.resetProject?.();
  };
  const inputOptions = {
    getSession: () => target.SStructuresSelection?.session(),
    budget:resourceBudget,
    getModel: () => bridge.getCurrentModel(),
    getIdentity: model => bridge.getWorkflowInputIdentity({ model }),
    onCommitted: receipt => invalidateInputResults(receipt, receipt.version === GEOMETRY_PATCH_VERSION ? 'geometry' : 'input'),
  };
  function invalidateInputResults(receipt, source) {
    resourceBudget.release('native-last-analysis');
    lastResult = null;
    lastResultIdentity = null;
    designInputResultsStale = true;
    nativeCanvasResult.clear();
    target.__SStructuresResultRevision = (target.__SStructuresResultRevision || 0) + 1;
    target.SStructuresSelection?.refreshModel(receipt, source);
    target.SStructuresResultSelection?.set?.({ activeCaseId: null, activeResultId: null, selectedComboId: null, inputHash: null, modeOrStep: null }, 'design-input-changed');
    target.SStructuresElasticResultPopup?.refresh?.();
    target.SStructuresResultsPanel?.render?.();
    target.SStructuresResultVisuals?.render?.();
    target.SStructuresPhase13Workspace?.refresh?.();
    target.SStructuresAnalysisCenter?.refresh?.();
    target.draw?.();
    const status = target.document?.getElementById?.('statusTxt');
    if (status) status.textContent = source === 'analysis-case' ? '해석 케이스 변경 · 해석 재실행 필요' : '설계 입력 변경 · 해석 재실행 필요';
    const notice = target.document?.getElementById?.('ssDesignInputStale');
    if (notice) notice.hidden = false;
    target.SStructuresWebMcp?.render?.();
  }
  const designInputs = createDesignInputService(inputOptions);
  const geometry = createGeometryPatchService({
    ...inputOptions,
    showPreview: preview => bridge.nativeLayers?.showLayer({
      owner:'geometry', id:'preview', draftId:preview.id, sessionId:preview.sessionId, modelId:preview.modelId,
      inputHash:preview.sourceIdentity.inputHash, geometry:preview.geometry,
    }),
    retireDraft: id => bridge.nativeLayers?.retireDraft(id),
  });
  bridge.matchesGeometryDraft = geometry.matchesDraft;
  bridge.previewGeometryPatch = geometry.preview;
  bridge.applyGeometryPatch = geometry.apply;
  bridge.undoGeometryPatch = geometry.undo;
  bridge.discardGeometryPatch = geometry.discard;
  bridge.getDesignInputContext = designInputs.getContext;
  bridge.previewDesignInputChanges = designInputs.preview;
  bridge.applyDesignInputChanges = designInputs.apply;
  bridge.undoDesignInputChanges = designInputs.undo;
  bridge.redoDesignInputChanges = designInputs.redo;
  const sharedPracticalCache=createPracticalResultCache(resourceBudget);
  const rcSpliceExecution=createRcSpliceExecution({bridge,budget:resourceBudget});
  bridge.solveRcSpliceInterval=rcSpliceExecution.run;
  bridge.releaseRcSpliceModelResult=rcSpliceExecution.release;
  bridge.getRcSpliceSourceMetadata=rcSpliceExecution.metadata;
  bridge.readRcSpliceCombination=rcSpliceExecution.readCombination;
  bridge.getRcSpliceMemberForceSource=rcSpliceExecution.memberSource;
  bridge.getRcSpliceModelResult=rcSpliceExecution.query;
  bridge.solveRcSpliceModel=args=>rcSpliceExecution.run(args,'model');
  bridge.cancelRcSpliceInterval=rcSpliceExecution.cancel;
  const rcServiceWorkflow=createRcServiceWorkflow({bridge,budget:resourceBudget});
  bridge.runRcServiceIteration=rcServiceWorkflow.run;
  bridge.getRcServiceIteration=rcServiceWorkflow.get;
  bridge.composeRcServiceStages=rcServiceWorkflow.composeStages;
  bridge.getRcServiceIterationDetail=rcServiceWorkflow.detail;
  bridge.getRcServiceBarForces=rcServiceWorkflow.barForces;
  bridge.cancelRcServiceIteration=rcServiceWorkflow.cancel;
  bridge.releaseRcServiceIteration=rcServiceWorkflow.release;
  bridge.getRcServiceIterationMetadata=rcServiceWorkflow.metadata;
  bridge.readRcServiceIterationCombination=rcServiceWorkflow.readCombination;
  const practicalWorkflow=createPracticalWorkflowService({bridge,budget:resourceBudget,sharedPracticalCache});
  bridge.evaluatePracticalDesign=practicalWorkflow.evaluate;
  bridge.cancelPracticalDesignEvaluation=practicalWorkflow.cancelEvaluation;
  bridge.releasePracticalDesignEvaluation=practicalWorkflow.releaseEvaluation;
  bridge.getPracticalDesignEvaluation=practicalWorkflow.getEvaluation;
  bridge.getPracticalDesignCheck=practicalWorkflow.getCheckDetail;
  bridge.planDesignCandidates=practicalWorkflow.planCandidates;
  bridge.releaseDesignCandidates=practicalWorkflow.releaseCandidates;
  bridge.startDesignCandidates=practicalWorkflow.startCandidates;
  bridge.resumeDesignCandidates=practicalWorkflow.resumeCandidates;
  bridge.getDesignCandidateJob=practicalWorkflow.getCandidateJob;
  bridge.getDesignCandidateDetail=practicalWorkflow.getCandidateDetail;
  bridge.getDesignCandidateBasis=practicalWorkflow.getCandidateBasis;
  bridge.cancelDesignCandidates=practicalWorkflow.cancelCandidates;
  bridge.applyDesignCandidate=practicalWorkflow.applyCandidate;
  bridge.applyDesignCandidateAndReview=practicalWorkflow.applyCandidateAndReview;
  bridge.openGlobalDesignIteration=practicalWorkflow.openGlobalIteration;
  bridge.submitGlobalDesignIteration=practicalWorkflow.submitGlobalIteration;
  bridge.getGlobalDesignIteration=practicalWorkflow.getGlobalIteration;
  bridge.getProjectDesignReview=args=>target.SStructuresProjectDesign?.inspect(args)??{ok:false,code:'PROJECT_REVIEW_REQUIRED'};
  bridge.getPracticalDesignSnapshot=practicalWorkflow.readSnapshot;
  bridge.getPracticalDesignContext=()=>({...practicalWorkflow.getContext(),rcServiceIterations:rcServiceWorkflow.context(),rcSpliceInterval:rcSpliceExecution.context(),sharedResultCache:sharedPracticalCache.snapshot(),sources:bridge.listDesignAnalysisSources().slice(-30)});
  const drawingExporter=createDrawingExportService({bridge,workflow:practicalWorkflow,budget:resourceBudget,loadFont:target.SStructuresLoadDrawingFont||loadBundledDrawingFont});
  bridge.exportDesignDrawings=drawingExporter.exportDrawing;
  bridge.getDesignDrawingArtifact=drawingExporter.getArtifact;
  bridge.releaseDesignDrawingArtifact=drawingExporter.releaseArtifact;
  bridge.listDesignDrawingArtifacts=drawingExporter.listArtifacts;
  bridge.cancelDesignDrawingExport=drawingExporter.cancel;
  target.SStructuresReportExportWorkflow ||= createReportExportWorkflow({
    transport: target.sStructuresReportExport,
    openArtifact: target.SStructuresOpenReportArtifact,
  });
  const browserPdfExporter=createBrowserReviewPdfExporter(target,resourceBudget);
  const elasticReview = createElasticReviewService({ bridge, store: workflowResults,budget:resourceBudget,browserPdfExporter,sharedPracticalCache,
    reportExportWorkflow: target.SStructuresReportExportWorkflow,
    getPdfContext: () => ({ sourceRevision:target.SStructuresSourceRevision||null,buildIdentity:target.SStructuresBuildIdentity||null,figureManifest: target.SStructuresFigureManifest || null,
      qualification: getReportRuntimeQualification(target) }),
  });
  // BFCache restores the existing window. Suspend work while hidden and
  // reattach controls once, after the previous workers have finished closing.
  const cachePause = Symbol('page-cache');
  let pausedPage = null;
  target.addEventListener?.('pagehide', event => {
    if (!event?.persisted) return bridge.disposeRuntime();
    if (runtimeDisposed && !pausedPage) return;
    pausedPage = { closed: pausedPage?.closed || bridge.disposeRuntime(cachePause) };
    return pausedPage.closed;
  });
  target.addEventListener?.('pageshow', async event => {
    const page = pausedPage;
    if (!event?.persisted || !page) return;
    await page.closed;
    if (page !== pausedPage) return;
    pausedPage = null;
    analysisProductService = elasticProductService = eigenProductService = nonlinearProductService = null;
    runtimeDisposed = false;
    practicalWorkflow.resume();
    rcServiceWorkflow.resume();
    rcSpliceExecution.resume();
    drawingExporter.resume();
    unsubscribeNativeCanvas = subscribeCanvas();
    if (target.SStructuresNativeRuntime?.getViewport) bridge.nativeLayers = installNativeLayers(target, bridge);
    elasticAccess.resume();
    if (target.document) bridge.elasticDesk = installElasticDesk(target, elasticAccess);
  });
  Object.assign(bridge, {
    async saveWorkflowCheckpoint({projectId}={}) {
      if(checkpointBusy)throw Object.assign(new Error('CHECKPOINT_BUSY'),{code:'CHECKPOINT_BUSY'});
      checkpointBusy=true;
      try {
        const model=bridge.getCurrentModel(),key=projectId||model.projectId||model.meta?.projectId||model.meta?.id;
        resourceBudget.reserve('checkpoint-staging',retainedBytes(model)*3+65536);
        assertCheckpointProject(key);
        const bundle={inputModel:structuredClone(model),modelBook:createProductBook(model),inputIdentity:bridge.getWorkflowInputIdentity(),inputHistory:designInputs.exportState(),catalog:workflowResults.exportState({shareImmutable:true}),reports:elasticReview.exportState({shareImmutable:true}),practical:practicalWorkflow.exportState(),rcService:rcServiceWorkflow.exportState(),rcSplice:rcSpliceExecution.exportState(),
          interruptedJobs:analysisProductService?analysisProductService.listJobs().filter(job=>['running','queued'].includes(job.status)).map(job=>({id:job.id,caseId:job.caseId,status:'interrupted',resume:'rerun-required'})):[]};
        resourceBudget.reserve('checkpoint-staging',checkpointStagingBytes(bundle));
        return await checkpoints.save(key,bundle);
      } finally {checkpointBusy=false;resourceBudget.release('checkpoint-staging');}
    },
    async releaseCheckpointedResults({projectId}={}) {
      if(checkpointBusy)throw Object.assign(new Error('CHECKPOINT_BUSY'),{code:'CHECKPOINT_BUSY'});
      checkpointBusy=true;
      try {
        const before = checkpointTarget(projectId,false);
        const saved=await checkpoints.matches(projectId,{catalog:workflowResults.exportState({shareImmutable:true}),reports:elasticReview.exportState({shareImmutable:true}),practical:practicalWorkflow.exportState(),rcService:rcServiceWorkflow.exportState(),rcSplice:rcSpliceExecution.exportState(),inputHistory:designInputs.exportState()});
        if(!saved.matches)throw Object.assign(new Error('UNSAVED_RESULTS'),{code:'UNSAVED_RESULTS'});
        checkpointTarget(projectId,false,before);
        await bridge.disposeRuntime();
        analysisProductService=null;elasticProductService=null;eigenProductService=null;nonlinearProductService=null;runtimeDisposed=false;
        return {ok:true,projectId,checkpointSha256:saved.sha256,released:true,restoreRequired:true};
      } finally {checkpointBusy=false;}
    },
    getWorkflowCheckpoint:({projectId})=>{assertCheckpointProject(projectId);return checkpoints.inspect(projectId);},
    async restoreWorkflowCheckpoint({projectId}={}, {isCurrent}={}) {
      if(checkpointBusy)throw Object.assign(new Error('CHECKPOINT_BUSY'),{code:'CHECKPOINT_BUSY'});
      checkpointBusy=true;
      let rollback;
      try {
        const before = checkpointTarget(projectId,true,null,isCurrent);
        const current = before.model;
        resourceBudget.reserve('checkpoint-staging',retainedBytes(current)*2+65536);
        const saved=await checkpoints.read(projectId),bundle=saved.bundle;
        let restored=extractProductModel(bundle.modelBook);
        if(bundle.inputModel) {
          if(stableHash(extractProductModel(bundle.inputModel))!==stableHash(restored)||bridge.getWorkflowInputIdentity({model:bundle.inputModel}).modelHash!==bundle.inputIdentity.modelHash)throw Object.assign(new Error('CHECKPOINT_INPUT_MODEL_MISMATCH'),{code:'CHECKPOINT_INPUT_MODEL_MISMATCH'});
          restored=bundle.inputModel;
        }
        // The replacement clones the incoming fields. Preserve references to
        // the old fields only for the synchronous apply/rollback interval.
        checkpointTarget(projectId,true,before,isCurrent);
        rollback = {current,fields:{...current},results:target.__SStructuresAnalysisResults,
          attempts:target.__SStructuresAnalysisLatestAttempts,lastResult,lastResultIdentity,designInputResultsStale};
        replaceModelContents(current,restored);
        // Synchronous ownership transfer: restore stores retain these same objects.
        checkpoints.releaseRead();
        workflowResults.restoreState(bundle.catalog,{shareImmutable:true});
        sharedPracticalCache.clear();rcServiceWorkflow.restoreState(bundle.rcService);rcSpliceExecution.restoreState(bundle.rcSplice);practicalWorkflow.restoreState(bundle.practical);drawingExporter.resume();
        target.SStructuresSelection?.replaceModel({restored:true});
        designInputs.restoreState(bundle.inputHistory);
        elasticReview.restoreState(bundle.reports,{shareImmutable:true});
        target.__SStructuresAnalysisResults={};
        target.__SStructuresAnalysisLatestAttempts={};
        for(const row of bundle.catalog.analyses) {
          const stale=!sameWorkflowInput(row.identity,bridge.getWorkflowInputIdentity({caseId:row.caseId}));
          const published=Object.freeze({...row.result,restored:true,runRecordId:row.analysisRunId,designTransferAllowed:false,
            ...(stale?{status:'stale',ok:false}:{})});
          target.__SStructuresAnalysisLatestAttempts[row.caseId]=published;
          target.__SStructuresAnalysisResults[row.caseId]=published;
        }
        for(const interrupted of bundle.interruptedJobs||[]){const row=current.analysisCases?.find(c=>c.id===interrupted.caseId);if(row)row.status='interrupted';}
        // Keep the legacy solve charged while rollback still references it.
        lastResult=null;lastResultIdentity=null;designInputResultsStale=true;nativeCanvasResult.clear();
        bridge.clearResultViews();target.SStructuresAgent?.clearResultViews?.();target.SStructuresResultSelection?.reset?.();
        const comboSelect=target.document?.getElementById?.('comboSel');
        if(comboSelect&&target.document?.createElement){
          comboSelect.replaceChildren();
          for(const combo of current.loadCombinations||[]){const option=target.document.createElement('option');option.value=combo.id;option.textContent=combo.name||combo.id;comboSelect.appendChild(option);}
        }
        bridge.designReviewPanel?.adoptReview?.(bundle.reports.at(-1)?.[0]);
        target.SStructuresAnalysisCenter?.refresh?.();target.draw?.();
        const status=target.document?.getElementById?.('statusTxt');
        if(status){status.textContent='저장 결과 복원 완료 · 해석 케이스에서 결과를 선택하세요.';status.removeAttribute?.('title');status.removeAttribute?.('aria-label');}
        const restoredState={ok:true,projectId,sha256:saved.sha256,designRunIds:bundle.reports.map(([id])=>id),inputIdentity:bridge.getWorkflowInputIdentity(),interruptedJobs:bundle.interruptedJobs||[],designTransferAllowed:false};
        // Only retire the old reservation after rendering and identity checks
        // succeed. A reentrant solve would have replaced the same owner.
        if(!lastResult)resourceBudget.release('native-last-analysis');
        return restoredState;
      } catch(error){
        if (!rollback) throw error;
        for (const key of Object.keys(rollback.current)) delete rollback.current[key];
        Object.assign(rollback.current,rollback.fields);
        workflowResults.dispose();elasticReview.dispose();designInputs.dispose();
        for (const service of [practicalWorkflow,rcServiceWorkflow,rcSpliceExecution,drawingExporter]) {
          service.dispose();service.resume();
        }
        target.__SStructuresAnalysisResults=rollback.results;
        target.__SStructuresAnalysisLatestAttempts=rollback.attempts;
        ({lastResult,lastResultIdentity,designInputResultsStale}=rollback);
        resourceBudget.reserve('live-model',retainedBytes(rollback.current));
        target.SStructuresResultSelection?.reset?.();
        throw error;
      }
      finally {checkpointBusy=false;resourceBudget.release('checkpoint-staging');checkpoints.releaseRead();}
    },
    getResourceBudget:()=>resourceBudget,
    getResourceState:()=>resourceBudget.snapshot(),
    getRuntimeResources:createBrowserMemoryDiagnostics(target,()=>resourceBudget.snapshot()),
    async disposeRuntime(reason) {
      if (reason !== cachePause) pausedPage = null;
      checkpointGeneration++;
      browserPdfExporter.dispose();
      runtimeDisposed=true;
      unsubscribeNativeCanvas?.();
      unsubscribeNativeCanvas = null;
      if (reason === cachePause) elasticAccess.suspend();
      else elasticAccess.dispose();
      bridge.elasticDesk?.dispose();
      bridge.elasticDesk = null;
      analysisProductService?.dispose();
      await Promise.allSettled([elasticProductService?.dispose(),eigenProductService?.dispose(),nonlinearProductService?.dispose?.()]);
      sharedPracticalCache.clear();drawingExporter.dispose();practicalWorkflow.dispose();rcServiceWorkflow.dispose();rcSpliceExecution.dispose();elasticReview.dispose();workflowResults.dispose();designInputs.dispose();bridge.clearResultViews();target.SStructuresAgent?.clearResultViews?.();
      target.__SStructuresAnalysisResults={};target.__SStructuresAnalysisLatestAttempts={};delete target.__SStructuresAnalysisRunStore;
      lastResult=null;lastResultIdentity=null;designInputResultsStale=true;
      nativeCanvasResult.dispose();
      geometry.dispose();
      bridge.nativeLayers?.dispose();
      resourceBudget.release('native-last-analysis');resourceBudget.release('legacy-run-catalog');resourceBudget.release('live-model');
      target.SStructuresResultSelection?.reset?.();
      return resourceBudget.snapshot();
    },
    cancelElasticWorkflow: elasticReview.cancelWorkflow,
    planElasticWorkflow: elasticReview.planWorkflow, runElasticWorkflow: elasticReview.runWorkflow,
    planDesignReview: elasticReview.planReview, startDesignReview: elasticReview.startReview, startDesignReviewAsync: elasticReview.startReviewAsync, cancelDesignReview: elasticReview.cancelReview, getDesignReviewExecution: elasticReview.getReviewExecution,
    getDesignReview: elasticReview.getReview, createDesignReviewReport: elasticReview.createReport,
    getDesignReviewReport: elasticReview.getReport, getDesignReviewArtifact: elasticReview.getArtifact, getDesignReviewExportCapability: elasticReview.getExportCapability,
    exportDesignReviewPdf: elasticReview.exportPdf,
  });
  target.SStructuresAgent = createIndexAgentApi(target, bridge, {
    bridgeVersion: INDEX_BRIDGE_VERSION,
    analyzeForIndex,
    reportExportWorkflow: target.SStructuresReportExportWorkflow,
  });
  target.__SStructuresIndexBridgeInstalled = true;
  bridge.experimentalUi = isExperimentalIndexUiEnabled(target);

  if (target.document) {
    bridge.runtimeAdapter = installIndexRuntimeAdapter(target, { bridge });
    if (target.SStructuresNativeRuntime?.getViewport) bridge.nativeLayers = installNativeLayers(target, bridge);
    bridge.elasticDesk = installElasticDesk(target, elasticAccess);
    bridge.nativeRibbon = installIndexNativeRibbon(target, { bridge });
    bridge.nativeResultControls = installIndexNativeResultControls(target, { bridge });
    bridge.nativeModeler = installIndexNativeModeler(target, { bridge });
    bridge.nativePersistence = installIndexNativePersistence(target, { bridge });
    bridge.nativeAgentControls = installIndexNativeAgentControls(target, {
      bridge, getNativeAnalysis: hash => lastResultIdentity === hash ? lastResult : null,
    });
    bridge.nativeAdvancedAnalysis = installIndexNativeAdvancedAnalysis(target, { bridge });
    bridge.analysisCenter = installIndexAnalysisCenter(target, { bridge });
    bridge.elasticSetupWorkflow = installElasticSetupWorkflow(target, { bridge });
    bridge.designInputPanel = installIndexDesignInput(target, bridge);
    bridge.designReviewPanel = installIndexDesignReview(target, bridge);
    bridge.floatingPanels = installIndexFloatingPanels(target);
    bridge.elasticResultPopup = installElasticResultPopup(target, { bridge });
    bridge.nonlinearResultPopup = installNonlinearResultPopup(target, { bridge });
    bridge.nonlinearWorkflow = installNonlinearWorkflow(target, { bridge });
    bridge.phase13ElasticWorkspace = installIndexPhase13ElasticWorkspace(target, { bridge });
    bridge.productHardening = installIndexProductHardening(target, { bridge });
    bridge.agentCommandBridge = installIndexAgentCommandBridge(target, target.SStructuresAgent);
    bridge.webmcp = installWebMcp(target, bridge);
    bridge.detailedReportMenu = installDetailedReportMenuHook(target, bridge);
    bridge.calculationPackageMenu = installCalculationPackageMenuHook(target, bridge);
    bridge.reportExportUi = installReportExportUi(
      target,
      target.SStructuresReportExportWorkflow,
      () => {
        if (target.SStructuresReportExportInputProvider) return target.SStructuresReportExportInputProvider();
        const model = bridge.getCurrentModel();
        const calculationPackage = model ? bridge.prepareResultView('getCalculationPackage') : null;
        const snapshot = calculationPackage?.data?.reportSnapshot || null;
        return {
          projectId: model?.meta?.id || model?.id || 'PROJECT',
          projectName: model?.meta?.name || model?.meta?.id || model?.id || 'PROJECT',
          snapshot,
          currentReportSnapshotHash: snapshot?.reportSnapshotHash || null,
          figureManifest: target.SStructuresFigureManifest || null,
          qualification: getReportRuntimeQualification(target),
          sourceRevision: target.SStructuresSourceRevision || null,
        };
      },
    );
    decorateAgentControls(target.document);
    bridge.workspaceUx = installWorkspaceUx(target, bridge);
    installInputLoadDisplay(target);
    if (bridge.experimentalUi) {
      bridge.resultsPanel = installIndexResultsPanel(target, bridge);
      bridge.resultOverlay = installIndexResultOverlay(target, bridge);
      bridge.pushoverPanel = installIndexPushoverPanel(target, bridge, {
        runPushover: (model, options) => runLegacyUiPushover(model, options),
      });
    } else {
      bridge.resultsPanel = null;
      bridge.resultOverlay = null;
      bridge.pushoverPanel = null;
    }
    queueMicrotask(() => {
      try {
        if (typeof target.reanalyze === 'function') target.reanalyze(true);
      } catch (error) {
        console.warn('[S-Structures] Engine bridge reanalysis failed.', error);
      }
    });
  }

  return bridge;
}

export function isExperimentalIndexUiEnabled(target = globalThis) {
  const search = String(target?.location?.search || '');
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return (
    target?.S_STRUCTURES_EXPERIMENTAL_UI === true ||
    params.get('engine_ui') === '1' ||
    params.get('experimental_ui') === '1' ||
    params.get('legacy_engine_panels') === '1'
  );
}

function resolveAnalysisCase(model, input = {}) {
  if (typeof input === 'string') {
    const found = (model.analysisCases || []).find((item) => item.id === input);
    if (!found) throw new Error(`Analysis case not found: ${input}`);
    return found;
  }
  const id = input.id || input.caseId;
  if (id) {
    const found = (model.analysisCases || []).find((item) => item.id === id);
    if (found) return { ...found, ...(input.patch || {}) };
  }
  return normalizeAnalysisCase(input.analysisCase || input);
}

function upsertAnalysisCase(model, analysisCase) {
  model.analysisCases ||= [];
  const index = model.analysisCases.findIndex((row) => row.id === analysisCase.id);
  if (index >= 0) model.analysisCases[index] = normalizeAnalysisCase(analysisCase, index);
  else model.analysisCases.push(normalizeAnalysisCase(analysisCase, model.analysisCases.length));
  return model.analysisCases[index >= 0 ? index : model.analysisCases.length - 1];
}

function replaceModelContents(target, source) {
  for (const key of Object.keys(target || {})) delete target[key];
  Object.assign(target, typeof structuredClone === 'function' ? structuredClone(source) : JSON.parse(JSON.stringify(source)));
  return target;
}

function prepareNonlinearProductModel(model, mutate = false) {
  if (!model || typeof model !== 'object') return null;
  const migrated = migrateToCurrent(model);
  const missingCollection = NONLINEAR_PRODUCT_MODEL_COLLECTIONS.some((key) => !Array.isArray(model[key]));
  if (model.schemaVersion !== migrated.schemaVersion || !model.unitSystem || missingCollection) {
    if (!mutate) return migrated;
    replaceModelContents(model, migrated);
  }
  return model;
}

const NONLINEAR_PRODUCT_MODEL_COLLECTIONS = Object.freeze([
  'analysisCases',
  'analysisStates',
  'diaphragms',
  'hingeProperties',
  'linkProperties',
  'massSources',
  'nonlinearMaterials',
  'nonlinearSections',
  'sourceRegistry',
  'timeHistoryFunctions',
]);

function storeAnalysisResult(target, model, analysisCase, result, options = {}) {
  const recorded = options.prepared ? options.prepared() : recordPhase7AnalysisAttempt(target, model, analysisCase, result, options);
  model = options.stateModel || model;
  const published = recorded.result;
  const row = (model.analysisCases || []).find((item) => item.id === result.caseId);
  const status = analysisCaseStatus(published);
  if (row) {
    row.status = status;
    row.lastRun = {
      at: published.completedAt,
      status: published.status,
      summary: published.summary,
      resultKey: recorded.record.id,
      qualification: recorded.record.qualification,
      engineId: recorded.record.engine?.id || published.engine?.id || null,
      modelBound: recorded.record.modelBound,
      designBlocked: recorded.record.designBlocked === true,
      designTransferAllowed: recorded.record.designTransferAllowed,
      retainedSuccessfulResult: Boolean(recorded.retainedResult),
    };
  } else if (analysisCase?.id) {
    model.analysisCases ||= [];
    model.analysisCases.push({
      ...analysisCase,
      status,
      lastRun: {
        at: published.completedAt,
        status: published.status,
        summary: published.summary,
        resultKey: recorded.record.id,
        qualification: recorded.record.qualification,
        engineId: recorded.record.engine?.id || published.engine?.id || null,
        modelBound: recorded.record.modelBound,
        designBlocked: recorded.record.designBlocked === true,
        designTransferAllowed: recorded.record.designTransferAllowed,
        retainedSuccessfulResult: Boolean(recorded.retainedResult),
      },
    });
  }
  target.SStructuresAnalysisCenter?.refresh?.();
  // Selection listeners ran while the case still carried its previous status.
  target.SStructuresElasticResultPopup?.refresh?.();
  return published;
}

function attachPhase13ModelCheckToReport(report, snapshot) {
  if (!report || !snapshot) return report;
  const section = renderPhase13ModelCheckReportSection(snapshot);
  const html = String(report.html || '');
  const injected = html.includes('</main>')
    ? html.replace('</main>', `${section}</main>`)
    : html.includes('</body>')
      ? html.replace('</body>', `${section}</body>`)
      : `${html}${section}`;
  return {
    ...report,
    html: injected,
    data: {
      ...(report.data || {}),
      phase13ModelCheck: cloneValue(snapshot),
    },
  };
}

function attachPhase13MilestonesToReport(report, snapshot) {
  if (!report || !snapshot) return report;
  const gate = snapshot.releaseGate || {};
  const milestoneRows = Object.entries(snapshot.milestones || {}).map(([id, row]) => `<tr><td>${escapeReportHtml(id)}</td><td>${escapeReportHtml(row.status)}</td></tr>`).join('');
  const gateRows = (gate.checks || []).map((row) => `<tr><td>${escapeReportHtml(row.id)}</td><td>${escapeReportHtml(row.status)}</td><td>${escapeReportHtml(row.label)}</td></tr>`).join('');
  const section = `<section data-section="phase13-milestones" style="margin:20px 0">
    <h2>Phase 13 Milestone &amp; Release Gate</h2>
    <p>Workflow release <strong>${gate.workflowReleaseQualified ? 'PASS' : 'BLOCKED'}</strong> · Final design transfer <strong>${gate.finalDesignTransferAllowed ? 'ALLOWED' : 'BLOCKED'}</strong> · Shell design transfer <strong>BLOCKED</strong></p>
    <table><thead><tr><th>Milestone</th><th>Status</th></tr></thead><tbody>${milestoneRows}</tbody></table>
    <table><thead><tr><th>Gate</th><th>Status</th><th>Label</th></tr></thead><tbody>${gateRows}</tbody></table>
  </section>`;
  const html = String(report.html || '');
  const injected = html.includes('</main>') ? html.replace('</main>', `${section}</main>`) : html.includes('</body>') ? html.replace('</body>', `${section}</body>`) : `${html}${section}`;
  return { ...report, html: injected, data: { ...(report.data || {}), phase13Milestones: cloneValue(snapshot) } };
}

function renderPhase13ModelCheckReportSection(snapshot) {
  const rows = (snapshot.issues || []).slice(0, 100).map((issue) => `
    <tr data-phase13-issue-id="${escapeReportHtml(issue.issueId)}">
      <td><code>${escapeReportHtml(issue.issueId)}</code></td>
      <td>${escapeReportHtml(issue.severity)}</td>
      <td>${escapeReportHtml(issue.code)}</td>
      <td>${escapeReportHtml(issue.waiverStatus)}</td>
      <td>${escapeReportHtml(issue.message)}</td>
    </tr>`).join('');
  return `<section data-section="phase13-model-check" style="margin:20px 0">
    <h2>Phase 13 Model Check</h2>
    <p>Model hash <code>${escapeReportHtml(snapshot.modelHash)}</code> · Blocker ${Number(snapshot.summary?.blockers || 0)} · Warning ${Number(snapshot.summary?.warnings || 0)} · Waived ${Number(snapshot.summary?.waived || 0)}</p>
    <table><thead><tr><th>Issue ID</th><th>Severity</th><th>Code</th><th>Waiver</th><th>Message</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No model check issues.</td></tr>'}</tbody></table>
  </section>`;
}

function escapeReportHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function cloneValue(value) {
  return value == null ? value : (typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)));
}

function withAnalysisResults(target, options = {}) {
  const currentModel = target.SStructuresEngine?.getCurrentModel?.()
    || (typeof target.model === 'function' ? target.model() : null);
  return {
    ...options,
    analysisResults: options.analysisResults || options.analysisCaseResults || target.__SStructuresAnalysisResults || {},
    analysisRunStore: options.analysisRunStore || getPhase7AnalysisRunStore(target),
    analysisLatestAttempts: options.analysisLatestAttempts || getPhase7LatestAttempts(target),
    resultSelection: options.resultSelection || target.SStructuresResultSelection?.getState?.() || null,
    currentModelHash: options.currentModelHash || (currentModel ? phase7ModelHash(currentModel) : null),
  };
}

function analysisCaseStatus(result = {}) {
  if (result.status === 'failed') return 'failed';
  if (['review-required', 'preliminary', 'designBlocked', 'unsupported'].includes(result.status)) return result.status;
  if (result.designBlocked === true || result.payload?.designBlocked === true) return 'designBlocked';
  if (['preliminary', 'legacy-preliminary'].includes(result.qualification)) return 'preliminary';
  return 'ok';
}

if (typeof window !== 'undefined') {
  try {
    installIndexEngineBridge(window);
    window.SStructuresStartup?.ready();
  } catch (error) {
    window.SStructuresStartup?.fail();
    throw error;
  }
}
