import assert from 'node:assert/strict';
import {once} from 'node:events';
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {createComputeWorkerClient} from '../src/compute/runtime/workerClient.js';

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
