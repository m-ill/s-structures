import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {createComputeWorkerClient} from '../src/compute/runtime/workerClient.js';
import {createComputeWorkerCore} from '../src/compute/runtime/workerCore.js';
import {createComputeStartRequest,createComputeCancelRequest,isComputeTerminalEvent} from '../src/compute/runtime/protocol.js';
import {createAnalysisExecutionPlan} from '../src/compute/execution/executionPlan.js';
import {p9M1Backend} from './helpers/p9M1Fixture.mjs';

function startRequest(runId) {
  const plan = createAnalysisExecutionPlan({
    runId,caseId:'cleanup',domainHash:'a'.repeat(64),backends:[p9M1Backend()],
    operations:[{id:'batch',kind:'elementBatch'}],userPolicy:'cpu',
  });
  return createComputeStartRequest({requestId:'start-'+runId,plan,operationId:'batch'});
}

async function checkTerminalOrder(mode,expected,code) {
  const cleaning = Promise.withResolvers(), resume = Promise.withResolvers();
  const events = [];
  let ledger, atTerminal, next, lateCancel, releases = 0;
  const core = createComputeWorkerCore({
    async executor(job,context) {
      if (context.runId==='next') return 'recovered';
      ledger = context.resourceLedger;
      const token = ledger.register({async dispose() {
        releases++;
        cleaning.resolve();
        await resume.promise;
        if (mode==='dispose-error' || mode==='both-errors') throw new Error('cleanup sentinel');
      }});
      if (mode==='success') await ledger.release(token);
      if (mode==='failure' || mode==='both-errors') {
        throw Object.assign(new Error('execution sentinel'),{code:'TEST_EXECUTION'});
      }
      return 'first';
    },
    postMessage(message) {
      events.push(message);
      if (message.requestId==='start-first' && isComputeTerminalEvent(message)) {
        atTerminal = {active:core.activeRunId,disposed:ledger.snapshot().disposed};
        // A terminal listener can immediately submit work on the very same endpoint.
        next = core.handleMessage(startRequest('next'));
        lateCancel = cancel('after-terminal');
      }
    },
  });
  const cancel = requestId=>core.handleMessage(createComputeCancelRequest({requestId,runId:'first'}));
  const first = core.handleMessage(startRequest('first'));
  if (mode==='cancel' || mode==='dispose-error') {
    const a = cancel('cancel-1'), b = cancel('cancel-2');
    assert.equal((await a).alreadyRequested,false);
    assert.equal((await b).alreadyRequested,true);
  }
  await cleaning.promise;
  assert.equal(core.activeRunId,'first');
  assert.equal(events.some(isComputeTerminalEvent),false,mode+' signalled before cleanup');
  if (mode==='failure') {
    assert.equal((await core.handleMessage(startRequest('early'))).code,'COMPUTE_RUN_ACTIVE');
    assert.equal((await cancel('during-cleanup')).code,'COMPUTE_RUN_STALE');
  }
  resume.resolve();
  const status = await first;
  assert.deepEqual(atTerminal,{active:null,disposed:true},mode);
  // A rejected disposer leaves resource ownership unknown. Only teardown is safe.
  const unsafe = mode==='dispose-error' || mode==='both-errors';
  assert.equal(core.disposed,unsafe);
  assert.deepEqual(await next,unsafe
    ? {ok:false,code:'COMPUTE_WORKER_DISPOSED'}
    : {ok:true,result:'recovered'});
  assert.equal((await lateCancel).code,'COMPUTE_RUN_STALE');
  assert.equal(core.activeRunId,null);
  assert.equal(releases,1);
  const terminals = events.filter(m=>m.requestId==='start-first' && isComputeTerminalEvent(m));
  assert.deepEqual(terminals.map(m=>m.type),[expected]);
  assert.equal(status.code,code);
  if (expected==='RESULT') assert.equal(terminals[0].resourceLedger.disposed,true);
  if (expected==='CANCELLED') assert.equal(terminals[0].cancelRequestId,'cancel-1');
  if (expected==='ERROR') assert.equal(terminals[0].error.code,code);
  if (mode==='dispose-error' || mode==='both-errors') {
    assert.equal(terminals[0].phase,'dispose');
    assert.match(terminals[0].error.message,/cleanup sentinel/);
    if (mode==='both-errors') assert.equal(terminals[0].error.details.executionError.code,'TEST_EXECUTION');
  }
}

async function checkCancellationRequests() {
  const worker = new EventEmitter(), requests = [];
  worker.postMessage = request=>{
    if (request.requestId==='throw') throw new Error('cancel post failed');
    requests.push(request);
  };
  const client = createComputeWorkerClient({worker});
  await assert.rejects(client.start({runId:'live'},'batch',null,{requestId:' '}),{code:'COMPUTE_REQUEST_ID_REQUIRED'});
  const task = client.start({runId:'live'},'batch');
  await assert.rejects(client.cancel('live',{requestId:' '}),{code:'COMPUTE_REQUEST_ID_REQUIRED'});
  await assert.rejects(client.cancel('live',{requestId:'throw'}),/cancel post failed/);
  await assert.rejects(client.cancel('old'),{code:'COMPUTE_RUN_STALE'});
  const first = client.cancel('live',{requestId:'pending'});
  for (const requestId of ['pending',task.requestId]) {
    await assert.rejects(client.cancel('live',{requestId}),{code:'COMPUTE_REQUEST_DUPLICATE'});
  }
  assert.equal(requests.length,2);
  const ack = {...requests[1],type:'CANCEL_ACKNOWLEDGED',runRequestId:task.requestId,sequence:1};
  worker.emit('message',{...ack,runId:'old',sequence:98});
  worker.emit('message',{...ack,runRequestId:'old',sequence:99});
  worker.emit('message',ack);
  worker.emit('message',ack);
  assert.equal((await first).sequence,1);
  await assert.rejects(client.cancel('live',{requestId:'pending'}),{code:'COMPUTE_REQUEST_DUPLICATE'});
  const refused = client.cancel('live');
  worker.emit('message',{...requests.at(-1),type:'ERROR',code:'COMPUTE_RUN_STALE',sequence:null});
  await assert.rejects(refused,{code:'COMPUTE_RUN_STALE'});
  worker.emit('message',{...requests[0],type:'RESULT',sequence:2,result:'done'});
  assert.equal(await task,'done');
  assert.equal(client.failed,false);
  await client.dispose();
  assert.deepEqual(worker.eventNames(),[]);
}

async function checkFailureCleanup() {
  for (const sync of [false,true]) {
    const worker = new EventEmitter(), requests = [];
    worker.postMessage = request=>requests.push(request);
    worker.terminate = ()=>{
      const failure = new Error('termination failed');
      if (sync) throw failure;
      return Promise.reject(failure);
    };
    const client = createComputeWorkerClient({worker});
    const pending = client.start({runId:'cleanup'},'batch');
    worker.emit('message',{...requests[0],type:'ERROR',phase:'dispose',sequence:1,
      error:{code:'RESOURCE_DISPOSE_FAILED',message:'cleanup failed'}});
    await assert.rejects(pending,{code:'RESOURCE_DISPOSE_FAILED'});
    assert.equal(client.failed,true);
    await assert.rejects(client.start({runId:'next'},'batch'),{code:'RESOURCE_DISPOSE_FAILED'});
    const closing = client.dispose();
    assert.equal(client.dispose(),closing);
    await assert.rejects(closing,/termination failed/);
    assert.deepEqual(worker.eventNames(),[]);
  }
}

if (!isMainThread && workerData==='analysis') {
  const {computeAnalysisWorkerReady} = await import('../src/compute/runtime/analysisWorker.js');
  await computeAnalysisWorkerReady;
  parentPort.postMessage({type:'READY'});
} else if (!isMainThread) {
  // Isolated native endpoints for the failure and fallback paths.
  parentPort.on('message',request=>{
    if (request.type==='START' && workerData==='run-error') {
      throw Object.assign(new Error('active Worker failure'),{code:'TEST_ACTIVE_FAILURE'});
    }
    if (request.type==='START' && workerData.startsWith('exit-')) {
      process.exitCode = workerData==='exit-zero' ? 0 : 17;
      parentPort.close();
      return;
    }
    if (request.type!=='DISPOSE') return;
    if (workerData==='active') return;
    if (workerData==='error') throw Object.assign(new Error('test Worker failure'),{code:'TEST_WORKER_ERROR'});
    const message = {...request,type:'DISPOSED',activeRunCancelled:false};
    if (workerData==='wrong-id') message.requestId = 'wrong';
    parentPort.postMessage(message);
    if (workerData!=='stalled') parentPort.close();
  });
  parentPort.postMessage({type:'READY'});
} else {
  await checkCancellationRequests();
  await checkFailureCleanup();
  await checkTerminalOrder('cancel','CANCELLED','CANCELLED');
  await checkTerminalOrder('failure','ERROR','TEST_EXECUTION');
  await checkTerminalOrder('success','RESULT');
  await checkTerminalOrder('unbalanced','ERROR','RESOURCE_LEDGER_UNBALANCED');
  await checkTerminalOrder('dispose-error','ERROR','RESOURCE_DISPOSE_FAILED');
  await checkTerminalOrder('both-errors','ERROR','RESOURCE_DISPOSE_FAILED');

  class ObservedWorker extends Worker {
    forced = 0;
    terminate() { this.forced++; return super.terminate(); }
  }

  async function checkWorker(mode, check) {
    const worker = new ObservedWorker(new URL(import.meta.url),{type:'module',workerData:mode});
    const events = [], errors = [];
    const observe = message=>events.push(message);
    try {
      // Measure an already idle endpoint independently of cold module loading.
      const [ready] = await once(worker,'message',{signal:AbortSignal.timeout(10000)});
      assert.equal(ready.type,'READY');
      worker.on('message',observe);
      worker.once('exit',code=>events.push({type:'EXIT',code}));
      const client = createComputeWorkerClient({worker,onError:error=>errors.push(error)});
      await check({client,worker,events,errors});
      assert.equal(worker.threadId,-1,'settlement must wait for native exit');
      worker.off('message',observe);
      for (const event of ['message','error','messageerror','exit']) {
        assert.equal(worker.listenerCount(event),0,mode+' leaked '+event+' listener');
      }
    } finally {
      if (worker.threadId!==-1) await worker.terminate();
    }
  }

  for (const mode of ['exit-zero','exit-nonzero','run-error']) {
    await checkWorker(mode,async({client,worker,errors})=>{
      const exit = new Promise(resolve=>worker.once('exit',resolve));
      const code = mode==='run-error' ? 'TEST_ACTIVE_FAILURE' : 'COMPUTE_WORKER_EXIT_FAILED';
      const task = client.start({runId:'active'},'test');
      const pending = [task,client.cancel()].map(p=>assert.rejects(p,{code}));
      const exitCode = await exit;
      await Promise.all(pending);
      assert.equal(errors.length,1,'error followed by exit reports once');
      if (mode!=='run-error') assert.equal(errors[0].details.exitCode,exitCode);
      assert.equal(client.failed,true);
      assert.equal(client.activeRunId,null);
      await assert.rejects(client.start({runId:'late'},'test'),{code});
      await assert.rejects(client.cancel('late'),{code});
      await client.dispose();
      assert.equal(worker.forced,0,'no redundant termination after exit');
      const closed = createComputeWorkerClient({worker});
      assert.equal(closed.failed,true,'already-closed endpoint is unusable');
      await assert.rejects(closed.start({runId:'late'},'test'),{code:'COMPUTE_WORKER_EXIT_FAILED'});
      await closed.dispose();
    });
  }

  await checkWorker('analysis',async({client,worker,events,errors})=>{
    const closed = client.dispose();
    assert.equal(client.dispose(),closed,'concurrent disposals share one exit promise');
    assert.equal(await closed,0);
    assert.equal(client.failed,false);
    assert.equal(worker.forced,0);
    assert.deepEqual(events.map(e=>e.type),['DISPOSED','EXIT']);
    assert.equal(events[0].activeRunCancelled,false);
    assert.equal(events[0].runId,null);
    assert.equal(events[1].code,0);
    assert.deepEqual(errors,[]);
    await assert.rejects(client.start({runId:'late'},'test'),{code:'COMPUTE_CLIENT_DISPOSED'});
    await assert.rejects(client.cancel('late'),{code:'COMPUTE_CLIENT_DISPOSED'});
  });

  await checkWorker('stalled',async({client,worker,events})=>{
    await client.dispose();
    assert.equal(worker.forced,1,'an acknowledgement without an exit must trigger termination');
    assert.deepEqual(events.map(e=>e.type),['DISPOSED','EXIT']);
  });

  await checkWorker('wrong-id',async({client,worker})=>{
    await assert.rejects(client.dispose(),{code:'COMPUTE_DISPOSE_NOT_ACKNOWLEDGED'});
    assert.equal(worker.forced,0,'the mismatched endpoint already exited');
  });

  await checkWorker('error',async({client,errors})=>{
    await assert.rejects(client.dispose(),/test Worker failure/);
    assert.equal(errors.length,1);
    assert.match(errors[0].message,/test Worker failure/);
  });

  await checkWorker('post-error',async({client,worker})=>{
    worker.postMessage = ()=>{ throw new Error('test post failure'); };
    await assert.rejects(client.dispose(),/test post failure/);
    assert.equal(worker.forced,1,'a failed request must still shut down the Worker');
  });

  await checkWorker('active',async({client,worker})=>{
    const task = client.start({runId:'active'},'test');
    const pending = [task,client.cancel()].map(p=>assert.rejects(p,{code:'COMPUTE_CLIENT_DISPOSED'}));
    const stopped = client.dispose();
    assert.equal(worker.forced,1,'active Worker disposal must initiate immediate termination');
    await Promise.all([...pending,stopped]);
  });

  const browser = {
    listeners:new Set(),requests:[],forced:0,
    addEventListener(type,listener){this.listeners.add(listener);},
    removeEventListener(type,listener){this.listeners.delete(listener);},
    postMessage(request){this.requests.push(request.type);},
    terminate(){this.forced++;},
  };
  const client = createComputeWorkerClient({worker:browser});
  assert.equal(client.dispose(),undefined);
  client.dispose();
  assert.equal(browser.forced,1);
  assert.deepEqual(browser.requests,['DISPOSE']);
  assert.equal(browser.listeners.size,0);
  console.log('PASS native idle disposal acknowledgement and exit, forced fallback, errors, active and browser cleanup');
}

if (isMainThread) {
  const {installIndexEngineBridge} = await import('../src/ui/indexBridge.js');
  const {p9M1CantileverModel} = await import('./helpers/p9M1Fixture.mjs');
  async function checkBridgeRecovery(kind, exitCode) {
    const workers = [], prior = Object.getOwnPropertyDescriptor(globalThis,'Worker');
    const caseId = 'recover-'+kind+'-'+exitCode;
    const operation = kind==='static' ? 'elastic-static' : 'modalRsa';
    const model = p9M1CantileverModel();
    model.nodes[1].mass = [10,10,10];
    model.analysisSettings.includeSelfWeight = false;
    model.analysisCases = [{id:caseId,name:caseId,kind,enabled:true,
      settings:kind==='static' ? {pDeltaMethod:'off',comboId:'C1'} : {modalModeCount:3}}];
    const target = {model:()=>model,location:{search:''}};
    async function bounded(promise) {
      let timer;
      try {
        return await Promise.race([promise,new Promise((_,reject)=>{
          timer = setTimeout(()=>reject(new Error('Bridge timeout '+caseId)),10000);
        })]);
      } finally {clearTimeout(timer);}
    }
    try {
      globalThis.Worker = class extends Worker {
        constructor(url,options) {
          // The first real Node worker exits on START. The next one runs the production module.
          const first = !workers.length;
          super(first ? new URL(import.meta.url) : url, first
            ? {...options,workerData:exitCode===0 ? 'exit-zero' : 'exit-nonzero'} : options);
          workers.push(this);
          this.starts = [];
          this.once('exit',code=>{this.exitCode = code;});
          this.on('message',event=>{if (event.type==='DISPOSED') this.ack = event;});
        }
        terminate() {this.forced = true; return super.terminate();}
        postMessage(message,...rest) {
          if (message.type==='START') this.starts.push(message.operationId);
          return super.postMessage(message,...rest);
        }
      };
      const bridge = installIndexEngineBridge(target);
      try {
        const service = bridge.getProductAnalysisService();
        const run = ()=>bridge.startAnalysisRun({caseId,computeTarget:'cpu'});
        const first = run();
        const failed = await bounded(service.wait(first.id));
        assert.equal(failed.status,'failed',caseId);
        assert.equal(failed.error.code,'COMPUTE_WORKER_EXIT_FAILED',caseId);
        assert.equal(failed.resultAvailable,false);
        assert.equal(bridge.getAnalysisRunResult(first.id),null);
        assert.equal(bridge.getAnalysisCaseResult(caseId),null);
        assert.equal(target.SStructuresWorkflowResults.listAnalysisMetadata().length,0);
        assert.equal(bridge.listAnalysisRuns().length,1);
        assert.deepEqual(workers.map(w=>w.starts),[[operation]],'no automatic retry');
        assert.equal(workers[0].exitCode,exitCode);
        assert.equal(workers[0].threadId,-1);

        const second = run();
        const recovered = await bounded(service.wait(second.id));
        const saved = bridge.getAnalysisCaseResult(caseId);
        assert.notEqual(second.id,first.id);
        assert.equal(recovered.status,'completed',caseId);
        assert.equal(recovered.resultAvailable,true);
        assert.equal(bridge.getAnalysisRunResult(first.id),null);
        assert.equal(bridge.getAnalysisRunResult(second.id).ok,true);
        assert.equal(bridge.listAnalysisRuns().length,2);
        assert.equal(target.SStructuresWorkflowResults.listAnalysisMetadata().length,1);
        assert.equal(saved.kind,kind);
        assert.equal(saved.ok,true);
        assert.equal(saved.payload.ok,true);
        if (kind==='static') assert.equal(saved.payload.byCombo.C1.ok,true);
        else assert.equal(saved.payload.modes.length,3);
        assert.deepEqual(workers.map(w=>w.starts),[[operation],[operation]]);
        assert.ok(workers[1].threadId>0);
      } finally {await bounded(bridge.disposeRuntime());}
      assert.equal(workers.length,2);
      assert.equal(workers[1].ack.activeRunCancelled,false);
      assert.equal(workers[1].exitCode,0);
      assert.equal(workers[1].threadId,-1);
      assert.ok(!workers[1].forced);
      assert.equal(bridge.getResourceState().totalBytes,0);
    } finally {
      if (prior) Object.defineProperty(globalThis,'Worker',prior);
      else delete globalThis.Worker;
      await Promise.all(workers.filter(w=>w.threadId!==-1).map(w=>w.terminate()));
    }
  }
  for (const kind of ['static','modal']) for (const code of [0,17]) await checkBridgeRecovery(kind,code);
  console.log('PASS: static and modal bridge recovery after worker exits 0 and 17');
}

if (isMainThread) {
  const {p9M1CantileverModel} = await import('./helpers/p9M1Fixture.mjs');
  const {createElasticAnalysisService} = await import('../src/compute/product/elasticAnalysisService.js');
  const {createEigenAnalysisService} = await import('../src/compute/product/eigenAnalysisService.js');
  const entry = new URL('../src/compute/runtime/analysisWorker.js',import.meta.url).href;
  const shared = ['dynamics/modal.js','dynamics/globalBuckling.js'];
  const watch = [...shared,'elasticProductionAdapter.js','eigenProductionAdapter.js',
    'elasticAnalysisWorkflow.js','productionPushover.js','productionNlth.js',
    'webgpu/index.js','hybridElasticSession.js','hybridPDelta.js'];
  // The first two workers only observe module loads. The third denies one adapter
  // inside this isolated Node loader to exercise a real rejected dynamic import.
  const bootstrap = `
    import {registerHooks} from 'node:module';
    import {parentPort,workerData} from 'node:worker_threads';
    const startup = [];
    let ready = false;
    registerHooks({load(url,context,nextLoad) {
      const loaded = workerData.watch.find(path=>url.endsWith('/'+path));
      if (loaded && loaded===workerData.deny) throw new Error('Unavailable adapter in worker test');
      const result = nextLoad(url,context);
      if (loaded && ready) parentPort.postMessage({loaded});
      else if (loaded) startup.push(loaded);
      return result;
    }});
    const {computeAnalysisWorkerReady} = await import(workerData.entry);
    await computeAnalysisWorkerReady;
    ready = true;
    parentPort.postMessage({startup});
  `;
  for (const [kind,deny] of [['static'],['modal'],['static','elasticProductionAdapter.js']]) {
    const model = p9M1CantileverModel();
    model.nodes[1].mass = [10,10,10];
    model.analysisSettings.includeSelfWeight = false;
    const worker = new Worker(new URL('data:text/javascript,'+encodeURIComponent(bootstrap)),
      {workerData:{entry,watch,deny}});
    const timeout = setTimeout(()=>worker.terminate(),10000);
    try {
      const [initial] = await once(worker,'message',{signal:AbortSignal.timeout(10000)});
      assert.deepEqual(initial.startup,[],'idle analysis worker must not import solvers');
      const loaded = [], events = [], receipt = [];
      worker.on('message',event=>{
        if (event.loaded) {loaded.push(event.loaded); events.push('LOAD');}
        if (event.progress?.stage==='elastic-input-received') receipt.push({type:events.at(-1),loads:loaded.length});
        if (event.type && event.type!=='PROGRESS') events.push(event.type);
      });
      const client = createComputeWorkerClient({worker});
      const service = kind==='static' ? createElasticAnalysisService({client}) : createEigenAnalysisService({client});
      const run = ()=>kind==='static'
        ? service.run(model,{settings:{comboId:'C1',pDeltaMethod:'off'}})
        : service.runModalRsa(model,{settings:{modalModeCount:3}});
      if (deny) {
        const failure = {code:'COMPUTE_WORKER_MODULE_LOAD_FAILED'};
        await assert.rejects(run(),failure);
        assert.equal(client.failed,true);
        assert.deepEqual(receipt,[{type:'ACCEPTED',loads:0}]);
        assert.equal(service.failed,true);
        await assert.rejects(run(),failure);
        assert.deepEqual(events,['ACCEPTED','ERROR'],'no fallback or resubmission');
        await service.dispose();
        assert.equal(worker.threadId,-1);
        continue;
      }
      const pending = run();
      const [,ack] = await Promise.all([assert.rejects(pending,{code:'CANCELLED'}),service.cancel()]);
      assert.equal(ack.accepted,true);
      const {result} = await run();
      if (kind==='static') assert.equal(result.byCombo.C1.ok,true);
      else assert.equal(result.modes.length,3);
      // Static workflows also reference shared modal and buckling helpers.
      const allowed = kind==='static'
        ? ['elasticProductionAdapter.js','elasticAnalysisWorkflow.js',...shared]
        : ['eigenProductionAdapter.js',...shared];
      if (kind==='static') {
        assert.equal(receipt.length,2);
        assert.deepEqual(receipt[0],{type:'ACCEPTED',loads:0});
      } else assert.equal(receipt.length,0);
      assert.ok(loaded.includes(allowed[0]));
      assert.ok(loaded.every(path=>allowed.includes(path)),kind+' loaded '+loaded);
      assert.equal(await service.dispose(),0);
      assert.equal(worker.threadId,-1);
      assert.equal(events[0],'ACCEPTED','acknowledge before loading an adapter');
      assert.deepEqual(events.filter(e=>e!=='LOAD'),
        ['ACCEPTED','CANCEL_ACKNOWLEDGED','CANCELLED','ACCEPTED','RESULT','DISPOSED']);
    } finally {
      clearTimeout(timeout);
      if (worker.threadId!==-1) await worker.terminate();
    }
  }
  console.log('PASS worker lazy loading, cancellation, reuse and unavailable adapter');
}
