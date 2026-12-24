// Additional physical trials of the public frame. They are never selected or
// issued. Use RUN from tools/rc31.mjs and a fresh output directory.
// node tools/elastic/rc34-restraint-trial.mjs RUN P|T|W|J0|S40|C675 NEW_DIRECTORY [WORKERS]
import {Worker} from 'node:worker_threads';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {validateModel} from '../../src/core/model.js';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash,solveRc31Combo} from '../../src/design/rc31/analysis.js';
import {reviewFrame} from '../../src/design/rc31/review.js';
import {finishRc31,rc31Csv} from '../../src/design/rc31/workflow.js';
import {withShortFrameAnalysis} from '../../src/design/rc/shortFrameProof.js';
import {auditDirectReferences} from '../../src/design/rc31/linearActions.js';
import {validateFirstOrder} from '../../src/design/rc31/linearWorkflow.js';
import {physicalResponse} from '../../src/design/rc31/rc34Workflow.js';

const trials={
 C675:{hash:'9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3',columnWidth:.675,beams:{
  BX10:{B:260,H:820,fck:40},
  BX11:{B:260,H:820,fck:40},
  BX12:{B:260,H:820,fck:40},
  BY100:{B:260,H:665,fck:40},
  BY110:{B:260,H:665,fck:40},
  BY101:{B:260,H:665,fck:40},
  BY111:{B:260,H:665,fck:40},
  BX20:{B:274,H:820,fck:40},
  BX21:{B:274,H:820,fck:40},
  BX22:{B:274,H:820,fck:40},
  BY200:{B:265,H:665,fck:40},
  BY210:{B:265,H:665,fck:40},
  BY201:{B:265,H:665,fck:40},
  BY211:{B:265,H:665,fck:40},
  BX30:{B:274,H:840,fck:40},
  BX31:{B:274,H:840,fck:40},
  BX32:{B:274,H:840,fck:40},
  BY300:{B:266,H:680,fck:40},
  BY310:{B:266,H:680,fck:40},
  BY301:{B:266,H:680,fck:40},
  BY311:{B:266,H:680,fck:40}
 }},
 S40:{hash:'8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358',beams:{
  BX10:{B:260,H:819,fck:40},
  BX12:{B:260,H:819,fck:40},
  BX11:{B:260,H:819,fck:40},
  BX20:{B:272,H:820,fck:40},
  BX22:{B:272,H:820,fck:40},
  BX21:{B:272,H:820,fck:40},
  BX30:{B:274,H:840,fck:40},
  BX32:{B:274,H:840,fck:40},
  BX31:{B:274,H:840,fck:40},
  BY100:{B:260,H:665,fck:40},
  BY110:{B:260,H:665,fck:40},
  BY101:{B:260,H:665,fck:40},
  BY111:{B:260,H:665,fck:40},
  BY200:{B:265,H:665,fck:40},
  BY210:{B:265,H:665,fck:40},
  BY201:{B:265,H:665,fck:40},
  BY211:{B:265,H:665,fck:40},
  BY300:{B:266,H:682,fck:40},
  BY310:{B:266,H:682,fck:40},
  BY301:{B:266,H:682,fck:40},
  BY311:{B:266,H:682,fck:40}
 }},
 J0:{hash:'82f3e48e7b7191d62195992bb160cd5d05d78dc68d135e3ede722cbf81b4acda',beams:{
  BX10:{B:274,H:829,fck:30},
  BX12:{B:274,H:829,fck:30},
  BX11:{B:274,H:829,fck:30},
  BX20:{B:262,H:813,fck:30},
  BX22:{B:262,H:813,fck:30},
  BX21:{B:262,H:813,fck:30},
  BX30:{B:262,H:839,fck:40},
  BX32:{B:262,H:839,fck:40},
  BX31:{B:262,H:839,fck:40},
  BY100:{B:260,H:669,fck:30},
  BY110:{B:260,H:669,fck:30},
  BY101:{B:260,H:669,fck:40},
  BY111:{B:260,H:669,fck:40},
  BY200:{B:260,H:664,fck:30},
  BY210:{B:260,H:664,fck:30},
  BY201:{B:260,H:664,fck:40},
  BY211:{B:260,H:664,fck:40},
  BY300:{B:266,H:681,fck:30},
  BY310:{B:266,H:681,fck:30},
  BY301:{B:266,H:681,fck:30},
  BY311:{B:266,H:681,fck:30}
 }},
 P:{hash:'11108a4337a04f6b585beb53ad72f0762f226cd2c0ecd7186ca42ec53288f97d',beams:{
  BX20:{B:260,H:810},
  BX21:{B:260,H:810},
  BX22:{B:260,H:810},
  BY100:{B:260,H:670,fck:30},
  BY101:{B:260,H:670},
  BY110:{B:260,H:670,fck:30},
  BY111:{B:260,H:670},
  BY200:{B:260,H:680,fck:30},
  BY210:{B:260,H:680,fck:30}
 }},
 T:{hash:'c32254a2d2e8b5941e947f7a53d9b0887ead7a9eb1ed0c5ba2344ad607897372',beams:{
  BX10:{B:270,H:840,fck:40},
  BX11:{B:270,H:840,fck:40},
  BX12:{B:270,H:840,fck:40},
  BX30:{B:270,H:840,fck:40},
  BX31:{B:270,H:840,fck:40},
  BX32:{B:270,H:840,fck:40},
  BX20:{B:260,H:840,fck:30},
  BX21:{B:260,H:840,fck:30},
  BX22:{B:260,H:840,fck:30},
  BY100:{B:260,H:680,fck:30},
  BY110:{B:260,H:680,fck:30},
  BY200:{B:260,H:680,fck:30},
  BY210:{B:260,H:680,fck:30},
  BY101:{B:260,H:680,fck:36},
  BY111:{B:260,H:680,fck:36}
 }},
 W:{hash:'bbc152135fae54cb14c02106d0c8261d75d01be22a1f3ebd2f8312449734ca8e',beams:{
  BX10:{B:260,H:840,fck:30},
  BX11:{B:260,H:840,fck:30},
  BX12:{B:260,H:840,fck:30},
  BX20:{B:260,H:840,fck:30},
  BX21:{B:260,H:840,fck:30},
  BX22:{B:260,H:840,fck:30},
  BY100:{B:260,H:680,fck:30},
  BY110:{B:260,H:680,fck:30},
  BY200:{B:260,H:680,fck:30},
  BY210:{B:260,H:680,fck:30},
  BY300:{B:260,H:680,fck:30},
  BY301:{B:260,H:680,fck:30},
  BY310:{B:260,H:680,fck:30},
  BY311:{B:260,H:680,fck:30}
 }}
};
const [source,key,out,n='1',...rest]=process.argv.slice(2),count=Number(n);
if(!source||!Object.hasOwn(trials,key)||!out||rest.length||!Number.isInteger(count)||count<1||count>8)
 throw Error('Expect RUN TRIAL NEW_DIRECTORY [WORKERS=1..8]');
const read=file=>JSON.parse(fs.readFileSync(path.join(source,file)));
const input=read('review.json'),original=finishRc31(input.before,input.trial);
assert.equal(original.selected,'trial');
assert.equal(original.disposition,'NG');
validateFirstOrder(original,read('first-order.json'));
const origin=read('detail-review.json');
assert.equal(origin.selected,false);
assert.equal(origin.designTransferAllowed,false);
assert.equal(origin.baselineHash,original.trial.sourceHash);
assert.equal(frameHash(createRc31Model(origin.proposed)),origin.sourceHash);
assert.equal(origin.sourceHash,'5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948');
const model=createRc31Model({...origin.proposed,
 columnWidth:trials[key].columnWidth??origin.proposed.columnWidth,beamDimensions:trials[key].beams});
const valid=validateModel(model);
assert.ok(valid.ok,JSON.stringify(valid.errors));
const sourceHash=frameHash(model);
assert.equal(sourceHash,trials[key].hash);
const book=createProductBook(model,{fixtureVersion:'rc34-column-study-v1',title:'3층 RC 추가 상세 시험안 · 미채택'});
assert.equal(frameHash(extractProductModel(JSON.stringify(book))),sourceHash);
fs.mkdirSync(out);
const write=(f,x)=>fs.writeFileSync(path.join(out,f),typeof x==='string'?x:JSON.stringify(x),{flag:'wx'});
write('test-book.json',book);
const queue=model.loadCombinations.map(c=>c.id),sets={},workers=new Set();
function worker(id){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('../../tools/rc31.mjs',import.meta.url),{workerData:{model,id}});
  workers.add(w);
  w.once('message',resolve);w.once('error',reject);
  w.once('exit',code=>{workers.delete(w);reject(Error('RC34_WORKER_EXIT '+code+' '+id));});
 });
}
const onProgress=msg=>console.error(JSON.stringify(msg));
async function consume(){
 while(queue.length){
  const id=queue.shift();
  sets[id]=await(count===1?solveRc31Combo(model,id):worker(id));
  assert.equal(sourceHash,frameHash(model));onProgress({id,done:Object.keys(sets).length});
 }
}
try{await Promise.all(Array.from({length:count},consume));}finally{await Promise.all([...workers].map(w=>w.terminate()));}
const ordered=Object.fromEntries(model.loadCombinations.map(c=>[c.id,sets[c.id]]));
write('physical.json',Object.fromEntries(model.loadCombinations.map(({id})=>[id,physicalResponse(model,ordered[id])])));
const direct=await reviewFrame(model,ordered,{onProgress});
write('direct.json',direct);
write('direct.csv',rc31Csv(direct));
const linear=await withShortFrameAnalysis(model,{pass:'detail',profileHash:direct.responses[0].profileHash,onProgress},
 byCombo=>reviewFrame(model,byCombo,{onProgress}));
linear.referenceAudit=auditDirectReferences(direct,linear);
write('linear.json',linear);
write('linear.csv',rc31Csv(linear));
console.log(direct.summary.counts,linear.summary.counts,sourceHash);
