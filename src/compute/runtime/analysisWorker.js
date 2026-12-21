import { createCurrentAnalysisExecutor } from '../adapters/analysisAdapters.js';
import {
  createProductionElasticExecutor,
  isProductionElasticBackendId,
} from '../adapters/elasticProductionAdapter.js';
import {
  createProductionEigenExecutor,
  isProductionEigenBackendId,
} from '../adapters/eigenProductionAdapter.js';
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
  const current = createCurrentAnalysisExecutor();
  const productionElastic = createProductionElasticExecutor();
  const productionEigen = createProductionEigenExecutor();
  return function executeAnalysisJob(job, context) {
    if (isProductionElasticBackendId(job.operation?.backendId)) return productionElastic(job, context);
    if (isProductionEigenBackendId(job.operation?.backendId)) return productionEigen(job, context);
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
