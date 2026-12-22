import {
  COMPUTE_JOB_EVENT_TYPES,
  COMPUTE_WORKER_PROTOCOL_VERSION,
  collectComputeTransferables,
  createComputeCancelRequest,
  createComputeDisposeRequest,
  createComputeStartRequest,
  isComputeTerminalEvent,
} from './protocol.js';

export const COMPUTE_WORKER_CLIENT_VERSION = 'p9-compute-worker-client-v1';
const NODE_IDLE_DISPOSE_MS = 1000;

export class ComputeJobError extends Error {
  constructor(code, message, detail = {}) {
    super(message || code || 'Compute job failed.');
    this.name = 'ComputeJobError';
    this.code = code || 'COMPUTE_JOB_FAILED';
    this.requestId = detail.requestId || null;
    this.runId = detail.runId || null;
    this.details = detail.details || null;
  }
}

export class ComputeJobCancelledError extends ComputeJobError {
  constructor(message = {}) {
    super('CANCELLED', 'Compute job was cancelled at a committed boundary.', {
      requestId: message.requestId,
      runId: message.runId,
      details: {
        committedBoundary: message.committedBoundary || 0,
        discardedUncommitted: message.discardedUncommitted === true,
      },
    });
    this.name = 'ComputeJobCancelledError';
    this.committedBoundary = message.committedBoundary || 0;
  }
}

export class ComputeWorkerClient {
  constructor(options = {}) {
    this.version = COMPUTE_WORKER_CLIENT_VERSION;
    this._options = options;
    this._worker = options.worker || createWorker(options);
    if (!this._worker || typeof this._worker.postMessage !== 'function') throw new ComputeJobError('COMPUTE_WORKER_UNAVAILABLE', 'A valid Worker is required.');
    this._counter = 0;
    this._active = null;
    this._cancelRequests = new Map();
    this._disposed = false;
    this._failed = false;
    this._detach = attachListeners(this._worker, (message) => this._onMessage(message),
      (error) => this._onFailure(error), (code) => this._onExit(code));
    // An injected native Worker may already have emitted its final event.
    if (this._worker.threadId === -1) this._onExit(null);
  }

  get failed() {
    return this._failed === true;
  }

  get activeRunId() {
    return this._active?.runId || null;
  }

  start(plan, operationId, payload = null, options = {}) {
    if (this._disposed) return Promise.reject(new ComputeJobError('COMPUTE_CLIENT_DISPOSED', 'Compute client is disposed.'));
    if (this.failed) return Promise.reject(this._failure);
    if (this._active) return Promise.reject(new ComputeJobError('COMPUTE_RUN_ACTIVE', 'A compute run is already active.'));
    const request = createComputeStartRequest({
      requestId: options.requestId || this._nextId('request'), plan, operationId, payload,
    });
    const { requestId, runId } = request;
    if (!requestId) return Promise.reject(new ComputeJobError('COMPUTE_REQUEST_ID_REQUIRED', 'requestId is required.', request));
    const deferred = createDeferred();
    const promise = deferred.promise;
    Object.defineProperties(promise, {
      requestId: { value: requestId, enumerable: true },
      runId: { value: runId, enumerable: true },
      cancel: { value: () => this.cancel(runId), enumerable: false },
    });
    this._active = {
      requestId,
      runId,
      deferred,
      requestIds: new Set([requestId]),
      lastSequence: -1,
      progressSequence: 0,
      terminal: false,
      onProgress: typeof options.onProgress === 'function' ? options.onProgress : null,
    };
    try {
      this._post(request, options.transfer);
    } catch (error) {
      this._active = null;
      deferred.reject(runtimeError(error, request));
    }
    return promise;
  }

  cancel(runId = this.activeRunId, options = {}) {
    if (this._disposed) return Promise.reject(new ComputeJobError('COMPUTE_CLIENT_DISPOSED', 'Compute client is disposed.'));
    if (this.failed) return Promise.reject(this._failure);
    if (!runId) return Promise.reject(new ComputeJobError('COMPUTE_RUN_MISSING', 'No active run is available.'));
    const request = createComputeCancelRequest({ requestId: options.requestId || this._nextId('cancel'), runId });
    const { requestId } = request;
    if (!requestId) return Promise.reject(new ComputeJobError('COMPUTE_REQUEST_ID_REQUIRED', 'requestId is required.', request));
    const active = this._active;
    if (!active || request.runId !== active.runId) {
      return Promise.reject(new ComputeJobError('COMPUTE_RUN_STALE', 'runId is not active.', request));
    }
    if (active.requestIds.has(requestId)) {
      return Promise.reject(new ComputeJobError('COMPUTE_REQUEST_DUPLICATE', 'requestId is in use.', request));
    }
    const deferred = createDeferred();
    active.requestIds.add(requestId);
    this._cancelRequests.set(requestId, deferred);
    try {
      this._post(request, false);
    } catch (error) {
      active.requestIds.delete(requestId);
      this._cancelRequests.delete(requestId);
      deferred.reject(runtimeError(error, request));
    }
    return deferred.promise;
  }

  dispose() {
    if (this._disposed) return this._disposal;
    this._disposed = true;
    if (this._exited) {
      this._disposal = Promise.resolve();
      return this._disposal;
    }
    const requestId = this._nextId('dispose');
    const request = createComputeDisposeRequest({ requestId, runId: this.activeRunId });
    const NodeWorker = globalThis.process?.getBuiltinModule?.('node:worker_threads')?.Worker;
    if (!this._active && !this._cancelRequests.size && !this._failed
        && NodeWorker && this._worker instanceof NodeWorker && this._worker.threadId > 0) {
      this._disposal = disposeIdleNodeWorker(this._worker, request).finally(() => this._detachListeners());
      return this._disposal;
    }
    // Browsers and active or failed workers retain immediate containment.
    try {
      this._post(request, false);
    } catch {
      // Worker termination below is the final containment path.
    }
    const error = new ComputeJobError('COMPUTE_CLIENT_DISPOSED', 'Compute client is disposed.');
    if (this._active) this._active.deferred.reject(error);
    for (const deferred of this._cancelRequests.values()) deferred.reject(error);
    this._active = null;
    this._cancelRequests.clear();
    // Keep the Node error listener until an asynchronous termination settles.
    try {
      const stopped = this._worker.terminate?.();
      if (stopped?.then) this._disposal = Promise.resolve(stopped).finally(() => this._detachListeners());
      else {
        this._detachListeners();
        this._disposal = stopped;
      }
    } catch (error) {
      this._detachListeners();
      this._disposal = Promise.reject(runtimeError(error, request));
    }
    return this._disposal;
  }

  _detachListeners() {
    this._detach?.();
    this._detach = null;
  }

  _post(message, transferOption) {
    const transferables = transferOption === false
      ? []
      : collectComputeTransferables(message, Array.isArray(transferOption) ? transferOption : []);
    this._worker.postMessage(message, transferables);
  }

  _onMessage(raw) {
    if (this._disposed || this.failed) return;
    const message = raw?.protocolVersion ? raw : raw?.data;
    if (!message || message.protocolVersion !== COMPUTE_WORKER_PROTOCOL_VERSION) return;
    const active = this._active;
    if (!active || message.runId !== active.runId) return;
    const cancel = this._cancelRequests.get(message.requestId);
    if (cancel && message.type === COMPUTE_JOB_EVENT_TYPES.error) {
      this._cancelRequests.delete(message.requestId);
      cancel.reject(errorFromMessage(message));
      return;
    }
    if (message.type === COMPUTE_JOB_EVENT_TYPES.cancelAcknowledged) {
      if (!cancel || (message.runRequestId != null && message.runRequestId !== active.requestId)) return;
      if (!this._recordSequence(active, message)) return;
      this._cancelRequests.delete(message.requestId);
      cancel.resolve(message);
      return;
    }
    if (message.requestId !== active.requestId) return;
    if (message.type === COMPUTE_JOB_EVENT_TYPES.error && (message.phase === 'dispose'
        || ['COMPUTE_WORKER_DISPOSED', 'COMPUTE_WORKER_MODULE_LOAD_FAILED'].includes(message.code || message.error?.code))) {
      this._onFailure(errorFromMessage(message));
      return;
    }
    if (message.type === COMPUTE_JOB_EVENT_TYPES.error && message.sequence == null) {
      this._finish('reject', errorFromMessage(message));
      return;
    }
    if (!this._recordSequence(active, message)) return;
    if (message.type === COMPUTE_JOB_EVENT_TYPES.progress) {
      if (!Number.isInteger(message.progressSequence) || message.progressSequence <= active.progressSequence) {
        this._finish('reject', new ComputeJobError('COMPUTE_PROGRESS_SEQUENCE_INVALID', 'Progress sequence is not monotonic.', message));
        return;
      }
      active.progressSequence = message.progressSequence;
      active.onProgress?.(message.progress, message);
      this._options.onProgress?.(message.progress, message);
      return;
    }
    if (!isComputeTerminalEvent(message)) return;
    if (active.terminal) {
      this._finish('reject', new ComputeJobError('COMPUTE_TERMINAL_DUPLICATE', 'Multiple terminal events were received.', message));
      return;
    }
    active.terminal = true;
    if (message.type === COMPUTE_JOB_EVENT_TYPES.result) this._finish('resolve', this._options.returnEnvelope ? message : message.result);
    else if (message.type === COMPUTE_JOB_EVENT_TYPES.cancelled) this._finish('reject', new ComputeJobCancelledError(message));
    else this._finish('reject', errorFromMessage(message));
  }

  _recordSequence(active, message) {
    if (!Number.isInteger(message.sequence) || message.sequence <= active.lastSequence) {
      this._finish('reject', new ComputeJobError('COMPUTE_EVENT_SEQUENCE_INVALID', 'Worker event sequence is invalid.', message));
      return false;
    }
    active.lastSequence = message.sequence;
    return true;
  }

  _finish(action, value) {
    const active = this._active;
    if (!active) return;
    this._active = null;
    for (const [requestId, deferred] of this._cancelRequests) {
      this._cancelRequests.delete(requestId);
      deferred.reject(new ComputeJobError('COMPUTE_CANCEL_NOT_ACKNOWLEDGED', 'Run ended before cancel acknowledgement.', { requestId, runId: active.runId }));
    }
    active.deferred[action](value);
  }

  _onExit(code) {
    this._exited = true;
    this._detachListeners();
    if (this._disposed || this.failed) return;
    this._onFailure(new ComputeJobError('COMPUTE_WORKER_EXIT_FAILED',
      code == null ? 'Worker already exited.' : 'Unexpected Worker exit with code ' + code,
      { requestId: this._active?.requestId, runId: this.activeRunId, details: { exitCode: code } }));
  }

  _onFailure(error) {
    if (this.failed) return;
    this._failed = true;
    const converted = runtimeError(error, this._active || {});
    this._failure = converted;
    for (const [requestId, deferred] of this._cancelRequests) {
      deferred.reject(new ComputeJobError(converted.code, converted.message,
        { requestId, runId: this.activeRunId, details: converted.details }));
    }
    this._cancelRequests.clear();
    if (this._active) this._finish('reject', converted);
    this._options.onError?.(converted);
  }

  _nextId(prefix) {
    this._counter += 1;
    return prefix + '-' + this._counter;
  }
}

function disposeIdleNodeWorker(worker, request) {
  const { promise, resolve, reject } = createDeferred();
  let acknowledged = false;
  let terminating = false;
  function terminate(error) {
    if (terminating) return;
    terminating = true;
    try {
      Promise.resolve(worker.terminate()).then(code => error ? reject(error) : resolve(code), reject);
    } catch (failure) {
      reject(failure);
    }
  }
  function onMessage(message) {
    if (message?.protocolVersion !== COMPUTE_WORKER_PROTOCOL_VERSION || message.requestId !== request.requestId) return;
    if (message.type === COMPUTE_JOB_EVENT_TYPES.error) terminate(errorFromMessage(message));
    if (message.type === COMPUTE_JOB_EVENT_TYPES.disposed) {
      acknowledged = message.runId === null && message.activeRunCancelled === false;
    }
  }
  function onFailure(error) {
    terminate(runtimeError(error, request));
  }
  function onExit(code) {
    if (terminating) return;
    if (code !== 0) reject(new ComputeJobError('COMPUTE_WORKER_EXIT_FAILED', 'Worker exited with code ' + code, request));
    else if (!acknowledged) reject(new ComputeJobError('COMPUTE_DISPOSE_NOT_ACKNOWLEDGED', 'Missing idle disposal acknowledgement.', request));
    else resolve(code);
  }
  // The deadline covers both the acknowledgement and native exit. A stalled
  // port or a remaining timer must not leave a Worker alive indefinitely.
  const timer = setTimeout(terminate, NODE_IDLE_DISPOSE_MS);
  worker.on('message', onMessage);
  worker.on('error', onFailure);
  worker.on('messageerror', onFailure);
  worker.on('exit', onExit);
  try {
    worker.postMessage(request);
  } catch (error) {
    onFailure(error);
  }
  return promise.finally(() => {
    clearTimeout(timer);
    worker.off('message', onMessage);
    worker.off('error', onFailure);
    worker.off('messageerror', onFailure);
    worker.off('exit', onExit);
  });
}

export function createComputeWorkerClient(options = {}) {
  return new ComputeWorkerClient(options);
}

function createWorker(options) {
  const url = options.workerUrl || new URL('./analysisWorker.js', import.meta.url);
  const workerOptions = { type: 'module', name: 's-structures-compute-worker', ...(options.workerOptions || {}) };
  if (typeof options.workerFactory === 'function') return options.workerFactory(url, workerOptions);
  if (typeof Worker === 'undefined') throw new ComputeJobError('COMPUTE_WORKER_UNAVAILABLE', 'Global Worker is unavailable; inject workerFactory.');
  return new Worker(url, workerOptions);
}

function attachListeners(worker, onMessage, onFailure, onExit) {
  if (typeof worker.addEventListener === 'function') {
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onFailure);
    worker.addEventListener('messageerror', onFailure);
    return () => {
      worker.removeEventListener?.('message', onMessage);
      worker.removeEventListener?.('error', onFailure);
      worker.removeEventListener?.('messageerror', onFailure);
    };
  }
  if (typeof worker.on === 'function') {
    worker.on('message', onMessage);
    worker.on('error', onFailure);
    worker.on('messageerror', onFailure);
    worker.on('exit', onExit);
    return () => {
      const off = typeof worker.off === 'function' ? worker.off.bind(worker) : worker.removeListener?.bind(worker);
      off?.('message', onMessage);
      off?.('error', onFailure);
      off?.('messageerror', onFailure);
      off?.('exit', onExit);
    };
  }
  throw new ComputeJobError('COMPUTE_WORKER_EVENT_API_UNAVAILABLE', 'Worker has no supported event API.');
}

function errorFromMessage(message) {
  return new ComputeJobError(message.code || message.error?.code, message.message || message.error?.message, {
    requestId: message.requestId,
    runId: message.runId,
    details: message.error?.details,
  });
}

function runtimeError(error, detail) {
  return error instanceof ComputeJobError
    ? error
    : new ComputeJobError(error?.code || 'COMPUTE_WORKER_FAILURE', error?.message || String(error), detail);
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}
