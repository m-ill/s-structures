// Resolve the execution plan before loading any analysis engine. The production
// adapters re-export these identifiers for existing callers.
export const PRODUCTION_ELASTIC_BACKEND_ID = 'p9-elastic-cpu-production-v1';
export const PRODUCTION_ELASTIC_HYBRID_BACKEND_ID = 'p9-elastic-webgpu-hybrid-candidate-v1';
export const PRODUCTION_EIGEN_BACKEND_ID = 'p9-eigen-cpu-f64-production-v1';

export function isProductionElasticBackendId(value) {
  return [PRODUCTION_ELASTIC_BACKEND_ID, PRODUCTION_ELASTIC_HYBRID_BACKEND_ID].includes(String(value || ''));
}

export function isProductionEigenBackendId(value) {
  return String(value || '') === PRODUCTION_EIGEN_BACKEND_ID;
}

// A Worker can receive CANCEL while resolving a module. Check the request
// again before entering any solver or creating its resources.
export async function loadAnalysisModule(load, context) {
  context?.throwIfCancelled?.();
  let module;
  try {
    module = await load();
  } catch (cause) {
    // Failed imports may stay cached. Retire the Worker, so that an explicit
    // follow-up can retry on a fresh module graph without changing solvers.
    throw Object.assign(new Error('해석 모듈을 불러올 수 없습니다. 연결 상태를 확인한 뒤 다시 실행하세요.', { cause }),
      { code: 'COMPUTE_WORKER_MODULE_LOAD_FAILED' });
  }
  context?.throwIfCancelled?.();
  return module;
}
