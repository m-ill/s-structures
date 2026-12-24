// Usage: node tools/rc31.mjs <new-output-folder> [workers=1] [request.json]
// No network, external data or active S-Structures document is accessed.
import {isMainThread, Worker, parentPort, workerData} from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {stableHash} from '../src/core/stableHash.js';
import {RC31_REQUEST,RC33_REQUEST,RC34_REQUEST} from '../src/design/rc31/workflow.js';
import {runRcPilot} from '../src/design/rc31/rc34Workflow.js';
import {rc31Files} from '../src/design/rc31/exports.js';
import {solveRc31Combo} from '../src/design/rc31/analysis.js';
import {standaloneReport} from '../src/report/danb/reportKit.js';

export async function writeResults(packet,out,study,detail){
 const {rc31Report}=await import('../src/report/danb/rc31Report.js');
 const report=rc31Report(packet,study,detail),html=await standaloneReport(report);
 const chosen=packet[packet.selected];
 const summary={version:packet.version,selected:packet.selected,disposition:packet.disposition,
  sourceHash:chosen.sourceHash,completed:true,designTransferAllowed:false,
  engineeringQualification:packet.engineeringQualification,
  before:packet.before.summary,trial:packet.trial?.summary??null,changes:packet.changes.map(c=>({
   area:c.area,patch:c.patch,checks:c.checks,entities:c.entities,triggerCount:c.triggers.length
  })),resolvedCount:packet.comparison?.resolved.length??0,regressionCount:packet.comparison?.regressions.length??0,
  stability:{before:packet.before.stability,selected:chosen.stability},
  report:{template:report.template,pages:report.pages.length},coverage:chosen.coverage};
 const save=(name,content)=>fs.writeFileSync(path.join(out,name),content,{flag:'wx'});
 if(study){
  const {maxQ,maxEnvelope,maxSlenderness,observed,undefinedQ,eligible}=study[packet.selected].screen;
  summary.firstOrder={version:study.version,digest:study.digest,maxQ,maxEnvelope,maxSlenderness,
   observed,undefinedQ,eligible,before:study.before.summary,trial:study.trial.summary,
   resolved:study.comparison.resolved.length,regressions:study.comparison.regressions.length,
   diaphragmCollectorTransfer:study.diaphragmCollectorTransfer,designTransferAllowed:false};
 }
 if(detail)summary.candidate={version:detail.version,sourceHash:detail.sourceHash,digest:detail.digest,selected:false,
  disposition:detail.disposition,engineeringQualification:detail.engineeringQualification,designTransferAllowed:false,...detail.summary};
 for(const [name,make] of rc31Files(packet,study,detail))save(name,make());
 save('danb.html',html);
 save('summary.json',JSON.stringify(summary,null,2)+'\n');
 return summary;
}

async function main([dir,parallel='1',request,...extra]){
 const concurrency=Number(parallel);
 if(!dir||extra.length||!Number.isInteger(concurrency)||concurrency<1||concurrency>8)
  throw Error('Usage: node tools/rc31.mjs <new-output-folder> [workers: 1..8] [request.json]');
 const input=request?JSON.parse(fs.readFileSync(request,'utf8')):RC34_REQUEST;
 if(![RC31_REQUEST,RC33_REQUEST,RC34_REQUEST].some(r=>stableHash(input)===stableHash(r)))
  throw Error('RC31_REQUEST_INVALID');
 const out=path.resolve(dir),workers=new Set();
 fs.mkdirSync(out,{recursive:false});
 const solve=(model,id)=>new Promise((resolve,reject)=>{
  const worker=new Worker(new URL(import.meta.url),{workerData:{model,id}});
  workers.add(worker);
  worker.once('message',resolve);
  worker.once('error',reject);
  worker.once('exit',code=>{workers.delete(worker);reject(Error('RC31_WORKER_EXIT '+code+' '+id));});
 });
 try{
  const onProgress=event=>console.error(JSON.stringify(event));
  const {packet:data,study,detail}=await runRcPilot(input,{concurrency,solve:concurrency===1?solveRc31Combo:solve,onProgress});
  const summary=await writeResults(data,out,study,detail);
  console.log(JSON.stringify({out,disposition:summary.disposition,selected:summary.selected,report:summary.report,
   candidate:detail?.summary.pending,counts:data[data.selected].summary.counts,firstOrder:study?.[data.selected].summary.counts,designTransferAllowed:false}));
 }finally{for(const worker of workers)await worker.terminate();}
}

if(!isMainThread){
 parentPort.postMessage(await solveRc31Combo(workerData.model,workerData.id));
}else if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 await main(process.argv.slice(2));
}
