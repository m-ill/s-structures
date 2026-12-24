import {runRc31,RC31_REQUEST,RC33_REQUEST} from '../design/rc31/workflow.js';
import {runShortFrameStudy} from '../design/rc31/linearWorkflow.js';
import {solveRc31Combo} from '../design/rc31/analysis.js';
import {rc31Report} from '../report/danb/rc31Report.js';

// The worker never receives the active document or writes to its history.
self.onmessage=async event=>{
 const input=event.data;
 try{
  if(input?.type==='combo'){
   self.postMessage({set:await solveRc31Combo(input.model,input.id)});
   return;
  }
  if(![RC31_REQUEST,RC33_REQUEST].some(r=>JSON.stringify(input)===JSON.stringify(r)))throw Error('RC31_REQUEST_INVALID');
  const concurrency=Math.max(1,Math.min(3,Math.floor((navigator.hardwareConcurrency||2)/4)));
  const solve=(model,id)=>new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./rc31Worker.js',import.meta.url),{type:'module'});
   worker.onmessage=e=>{worker.terminate();if(e.data.error)reject(Error(e.data.error));else resolve(e.data.set);};
   worker.onerror=()=>{worker.terminate();reject(Error('RC31_COMBO_WORKER '+id));};
   worker.postMessage({type:'combo',model,id});
  });
  const onProgress=progress=>self.postMessage({progress});
  const packet=await runRc31({concurrency,solve:concurrency>1?solve:solveRc31Combo,onProgress});
  const study=input.firstOrderStudy?await runShortFrameStudy(packet,{onProgress}):null;
  const report=rc31Report(packet,study);
  self.postMessage({packet,report,study});
 }catch(error){self.postMessage({error:error.message||'RC31_RUN_FAILED'});}
};
