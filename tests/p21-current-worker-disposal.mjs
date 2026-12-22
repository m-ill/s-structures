import assert from 'node:assert/strict';
import {once} from 'node:events';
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

if (!isMainThread && workerData==='analysis') {
  const {computeAnalysisWorkerReady} = await import('../src/compute/runtime/analysisWorker.js');
  await computeAnalysisWorkerReady;
  parentPort.postMessage({type:'READY'});
} else if (!isMainThread) {
  // Isolated native endpoints for the failure and fallback paths.
  parentPort.on('message',request=>{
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

  await checkWorker('analysis',async({client,worker,events,errors})=>{
    const closed = client.dispose();
    assert.equal(client.dispose(),closed,'concurrent disposals share one exit promise');
    assert.equal(await closed,0);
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
