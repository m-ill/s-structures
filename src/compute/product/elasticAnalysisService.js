import { DEFAULT_RESOURCE_BUDGETS } from '../../core/resourceBudget.js';
import { createAnalysisExecutionPlan } from '../execution/executionPlan.js';
import { createComputeWorkerClient } from '../runtime/workerClient.js';
import { prepareAnalysisContracts } from '../adapters/analysisAdapters.js';
import {
  PRODUCTION_ELASTIC_OPERATION,
  createProductionElasticComputeBackend,
  isElasticAutoGpuProfileEligible,
} from '../adapters/elasticProductionAdapter.js';

export const ELASTIC_ANALYSIS_SERVICE_VERSION = 'p9-m3-elastic-analysis-service-v1';

export function createElasticAnalysisService(options = {}) {
  const client = options.client || createComputeWorkerClient(options.worker || {});
  const backend = options.backend || createProductionElasticComputeBackend();
  const hybridBackend = options.hybridBackend || createProductionElasticComputeBackend({ executionTarget: 'gpu' });
  const backends = options.backends || [backend, hybridBackend];
  let sequence = 0;
  let disposed = false;

  return Object.freeze({
    version: ELASTIC_ANALYSIS_SERVICE_VERSION,
    run,
    runCombination,
    cancel,
    dispose,
    get failed() {
      return client.failed === true;
    },
    get activeRunId() {
      return client.activeRunId;
    },
  });

  function run(model, runOptions = {}) {
    if (disposed) return Promise.reject(serviceError('ELASTIC_SERVICE_DISPOSED', 'Elastic analysis service is disposed.'));
    const comboId = runOptions.settings?.comboId;
    if (comboId && comboId !== 'ENVELOPE') {
      const combo = model.loadCombinations?.find(row => row.id === comboId);
      if (!combo) return Promise.reject(serviceError('ELASTIC_COMBINATION_NOT_FOUND', `Load combination ${comboId} was not found.`));
      model = { ...model, loadCombinations: [combo] };
      runOptions = { ...runOptions, retainDetailedCombinations: true };
    }
    const estimatedWorkingBytes = estimateElasticWorkingBytes(model, runOptions);
    const maxWorkingBytes=runOptions.maxWorkingBytes??DEFAULT_RESOURCE_BUDGETS.workerAdmissionBytes;
    if(!Number.isFinite(maxWorkingBytes)||maxWorkingBytes<=0||estimatedWorkingBytes>maxWorkingBytes) return Promise.reject(serviceError('ELASTIC_WORKING_SET_BUDGET_EXCEEDED',`Estimated working set ${estimatedWorkingBytes} exceeds ${maxWorkingBytes} bytes.`));
    const contracts = prepareAnalysisContracts(model, runOptions.contractOptions);
    const runId = String(runOptions.runId || `elastic-${Date.now()}-${++sequence}`);
    const caseId = String(runOptions.caseId || model?.meta?.id || 'elastic-static');
    const computeTarget = String(runOptions.computeTarget || 'cpu').toLowerCase();
    const planBackends = selectPlanBackends(backends, computeTarget, model, runOptions.computeProfile);
    const plan = createAnalysisExecutionPlan({
      runId,
      caseId,
      domainHash: contracts.domain.domainHash,
      workloadClass: runOptions.workloadClass || inferWorkloadClass(model),
      userPolicy: computeTarget,
      gpuEnabled: planBackends.some((candidate) => candidate.executionTarget === 'gpu')
        || runOptions.gpuEnabled === true,
      backends: planBackends,
      operations: [{
        id: 'elastic-static',
        kind: PRODUCTION_ELASTIC_OPERATION,
        matrixClass: 'spd',
        production: true,
        estimatedBytes: Number(runOptions.estimatedBytes || 0),
      }],
      settings: runOptions.settings || {},
    });
    const pending = client.start(plan, 'elastic-static', {
      model,
      settings: runOptions.settings || {},
      contractOptions: runOptions.contractOptions,
      expectedDomainHash: contracts.domain.domainHash,
      maxFactorBytes: runOptions.maxFactorBytes,
      retainDetailedCombinations: runOptions.retainDetailedCombinations,
      detailedStationRowLimit: runOptions.detailedStationRowLimit,
      computeTarget,
      computeProfile: runOptions.computeProfile,
      hybridOptions: runOptions.hybridOptions,
    }, {
      onProgress: runOptions.onProgress,
      requestId: runOptions.requestId,
    });
    // Preserve the async progress contract. A listener may cancel via the
    // promise returned below, and a rejected duplicate never owns this run.
    const onProgress = runOptions.onProgress;
    if (pending.runId === runId && typeof onProgress === 'function') queueMicrotask(() => {
      if (client.activeRunId === runId) {
        onProgress({ stage: 'elastic-plan-dispatched', value: 0.025, caseId, message: '해석 계획 전송 완료' });
      }
    });
    return pending;
  }

  function runCombination(model, comboId, runOptions = {}) {
    const combo = (model?.loadCombinations || []).find((item) => item.id === comboId);
    if (!combo) return Promise.reject(serviceError('ELASTIC_COMBINATION_NOT_FOUND', `Load combination ${comboId} was not found.`));
    return run({ ...model, loadCombinations: [combo] }, {
      ...runOptions,
      caseId: runOptions.caseId || comboId,
      retainDetailedCombinations: true,
    });
  }

  function cancel(runId = client.activeRunId) {
    return client.cancel(runId);
  }

  function dispose() {
    if (disposed) return undefined;
    disposed = true;
    return client.dispose();
  }
}

function selectPlanBackends(backends, computeTarget, model, profile) {
  if (computeTarget !== 'auto') return backends;
  const gpuEligible = isElasticAutoGpuProfileEligible(model, profile || {});
  return backends.filter((candidate) => (
    gpuEligible
      ? candidate.executionTarget === 'gpu'
      : candidate.executionTarget !== 'gpu'
  ));
}

export function estimateElasticWorkingBytes(model, options = {}) {
  const dofs = (model.nodes?.length || 0) * 6;
  const denseBytes = 240 * dofs * dofs;
  const settings = { ...model.analysisSettings, ...options.settings };
  const solver = settings.solver || settings.linearSolver;
  const shells = model.shells || [];
  // Pure linear quad plates have element-local 24x24 blocks and CSC assembly.
  // Keep the dense admission bound for paths with other allocations.
  if (dofs < (settings.sparseThreshold ?? 256) || solver === 'dense' || settings.useSparseSolver === false
      || settings.pDeltaMethod !== 'off' || model.loadCombinations?.length !== 1
      || model.members?.length || model.constraints?.length || model.diaphragms?.length
      || model.slabs?.length || model.links?.length || !shells.length
      || !shells.every(shell => shell.formulation === 'plate' && shell.nodeIds?.length === 4)) return denseBytes;
  const factorBudget = options.maxFactorBytes ?? 512 * 1024 ** 2;
  if (!Number.isFinite(factorBudget) || factorBudget <= 0) return denseBytes;
  // Budget the original per-entry storage allowance for all local contributions
  // (before duplicates are merged), nodal workspace, and the sparse factor arena.
  const sparseBytes = 240 * (shells.length * 24 ** 2 + dofs) + factorBudget;
  return Math.min(denseBytes, sparseBytes);
}

function inferWorkloadClass(model = {}) {
  const dof = (model.nodes?.length || 0) * 6;
  if (dof <= 1200) return 'S';
  if (dof <= 20000) return 'M';
  return 'L';
}

function serviceError(code, message) {
  return Object.assign(new Error(message), { code });
}
