import { isProductionElasticBackendId, isProductionEigenBackendId, loadAnalysisModule } from '../adapters/analysisModules.js';
import { createComputeWorkerCore } from './workerCore.js';
import { COMPUTE_JOB_EVENT_TYPES } from './protocol.js';

export const COMPUTE_ANALYSIS_WORKER_VERSION = 'p9-compute-analysis-worker-v1';

export function attachComputeAnalysisWorker(endpoint, options = {}) {
  if (!endpoint) return null;
  const nodePort = globalThis.process?.getBuiltinModule?.('node:worker_threads')?.parentPort === endpoint;
  const core = createComputeWorkerCore({
    executor: options.executor || createComputeAnalysisExecutor(),
    postMessage(message, transferables) {
      endpoint.postMessage(message, transferables);
      // An idle Node Worker can drain its event loop after acknowledging disposal.
      if (nodePort && message.type === COMPUTE_JOB_EVENT_TYPES.disposed && message.activeRunCancelled === false) {
        endpoint.close();
      }
    },
    yieldControl: options.yieldControl,
  });
  const handle = (event) => core.handleMessage(event?.data ?? event);
  if (typeof endpoint.addEventListener === 'function') endpoint.addEventListener('message', handle);
  else if (typeof endpoint.on === 'function') endpoint.on('message', handle);
  else endpoint.onmessage = handle;
  return Object.freeze({ core, handle });
}

export function createComputeAnalysisExecutor() {
  let elastic, eigen, current;
  return async function executeAnalysisJob(job, context) {
    const id = job.operation?.backendId;
    context?.throwIfCancelled?.();
    if (isProductionElasticBackendId(id)) {
      // Receipt precedes the first module load. Contract validation and solving
      // remain separate measured stages, including any module load latency.
      context?.reportProgress?.({ value: 0.027, stage: 'elastic-input-received', message: '해석 입력 수신 완료 · 해석기 준비 중' });
      if (!elastic) {
        const adapter = await loadAnalysisModule(() => import('../adapters/elasticProductionAdapter.js'), context);
        elastic = adapter.createProductionElasticExecutor();
      }
      return elastic(job, context);
    }
    if (isProductionEigenBackendId(id)) {
      if (!eigen) {
        const adapter = await loadAnalysisModule(() => import('../adapters/eigenProductionAdapter.js'), context);
        eigen = adapter.createProductionEigenExecutor();
      }
      return eigen(job, context);
    }
    if (!current) {
      const adapter = await loadAnalysisModule(() => import('../adapters/analysisAdapters.js'), context);
      current = adapter.createCurrentAnalysisExecutor();
    }
    return current(job, context);
  };
}

export async function resolveComputeWorkerEndpoint() {
  if (typeof self !== 'undefined' && typeof self.postMessage === 'function' && typeof document === 'undefined') return self;
  if (typeof process !== 'undefined' && process.versions?.node) {
    try {
      const { parentPort, isMainThread } = await import('node:worker_threads');
      if (!isMainThread && parentPort) return parentPort;
    } catch {
      return null;
    }
  }
  return null;
}

export const computeAnalysisWorkerReady = resolveComputeWorkerEndpoint()
  .then((endpoint) => attachComputeAnalysisWorker(endpoint));
