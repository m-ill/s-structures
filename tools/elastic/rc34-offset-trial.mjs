// Re-run the 16 factored eccentric cases used by the isolated foundation
// sensitivity. Retain all member fields, independent of any report selection.
// node tools/elastic/rc34-offset-trial.mjs BOOK NEW_DIRECTORY [WORKERS]
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {validateModel} from '../../src/core/model.js';
import {frameHash,solveRc31Combo} from '../../src/design/rc31/analysis.js';
import {recoveryFor} from '../../src/design/rc31/rc34Cuts.js';
import {baseSeismic} from '../../src/design/rc31/rc34BaseSeismic.js';
import {physicalResponse} from '../../src/design/rc31/rc34Workflow.js';
import {evaluateRefinedDirectStability} from '../../src/design/rc/refinedDirectStability.js';

const [path,out,n='1',...extra]=process.argv.slice(2),concurrency=Number(n);
if(!path||!out||extra.length||!Number.isInteger(concurrency)||concurrency<1||concurrency>8)
 throw Error('Expect BOOK NEW_DIRECTORY [WORKERS=1..8]');
const model=extractProductModel(readFileSync(path,'utf8'));
assert.ok(validateModel(model).ok);
const baseline=frameHash(model);
assert.ok([
 '8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358',
 '9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3',
 '82f3e48e7b7191d62195992bb160cd5d05d78dc68d135e3ede722cbf81b4acda',
 '5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948',
 '11108a4337a04f6b585beb53ad72f0762f226cd2c0ecd7186ca42ec53288f97d',
 'c32254a2d2e8b5941e947f7a53d9b0887ead7a9eb1ed0c5ba2344ad607897372',
 'bbc152135fae54cb14c02106d0c8261d75d01be22a1f3ebd2f8312449734ca8e',
].includes(baseline),'unknown input');
mkdirSync(out);
const save=(file,value)=>writeFileSync(join(out,file+'.json'),JSON.stringify(value)+'\n',{flag:'wx'});
const workers=new Set();
function worker(model,id){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('../rc31.mjs',import.meta.url),{workerData:{model,id}});
  workers.add(w);
  w.once('message',resolve);
  w.once('error',reject);
  w.once('exit',code=>{workers.delete(w);reject(Error('RC34_WORKER_EXIT '+code+' '+id));});
 });
}
const index=new Map();
async function solve(m,id){
 const sourceHash=frameHash(m);
 const set=await (concurrency===1?solveRc31Combo(m,id):worker(m,id));
 assert.equal(frameHash(m),sourceHash);
 assert.equal(set.combo.id,id);
 assert.ok(set.ok&&set.secondOrderTrace.converged&&set.stiffnessProvenance.frameRefinement.converged);
 const rows=m.members.map(member=>{
  const details=m.designDetails.reinforcement.filter(d=>d.memberId===member.id);
  const check=evaluateRefinedDirectStability(m,member,details,set);
  assert.ok(['OK','NG'].includes(check.status)&&!check.incomplete&&!check.designTransferAllowed,
   id+' '+member.id+' '+check.reason+' '+check.incompleteReasons.join(','));
  const moments=Object.entries(check.momentComparison.axes).map(([axis,a])=>({
   axis,control:a.governing,peaks:a.peaks,diagnostic:a.diagnostic
  }));
  assert.deepEqual(moments.map(m=>m.axis),['My','Mz']);
  return {entityId:member.id,status:check.status,moments};
 });
 const key=id+'-'+sourceHash;
 assert.match(key,/^[A-Z0-9-]+-[0-9a-f]{64}$/);
 assert.ok(!index.has(key));
 index.set(key,rows.length);
 save(key,{sourceHash,comboId:id,physical:physicalResponse(m,set),rows,recovery:recoveryFor(m,set),designTransferAllowed:false});
 return set;
}
try{
 const report=await baseSeismic(model,{solve,concurrency,onProgress:r=>console.error(JSON.stringify(r))});
 assert.ok(frameHash(model)===baseline&&report.sourceHash===baseline&&index.size===16);
 for(const r of report.rows)assert.equal(index.get(r.comboId+'-'+r.sourceHash),39);
 save('offsets',report);
}finally{
 await Promise.all([...workers].map(w=>w.terminate()));
}
