// Optional local replay. Extract only the DOF, support and member-end values
// used by rc31-independent.py. No original project file or result is rewritten.
// Usage: node tools/elastic/rc33-direct-sets.mjs RUN NEW_DIRECTORY [DETAIL_TRIAL]
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {frameHash,solveRc31Combo} from '../../src/design/rc31/analysis.js';
import {response} from '../../src/design/rc31/frameResponse.js';
import {finishRc31} from '../../src/design/rc31/workflow.js';

const [run,out,alternative,...rest]=process.argv.slice(2);
if(!run||!out||rest.length)throw Error('Expected RUN NEW_DIRECTORY [DETAIL_TRIAL]');
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file)));
const raw=read(run,'review.json'),pair=finishRc31(raw.before,raw.trial);
assert.equal(pair.selected,'trial');
assert.equal(pair.designTransferAllowed,false);
const inputs=[['before',run,'before-book.json',pair.before],['trial',run,'selected-book.json',pair.trial]];
if(alternative){
 const trial=read(alternative,'result.json'),direct=read(alternative,'direct.json');
 assert.ok(!trial.selected&&!trial.designTransferAllowed&&!direct.designTransferAllowed);
 assert.equal(trial.baselineHash,pair.trial.sourceHash);
 assert.equal(trial.sourceHash,direct.sourceHash);
 inputs.push(['alternative',alternative,'test-book.json',direct]);
}
const models=inputs.map(([name,base,file,result])=>{
 const model=extractProductModel(read(base,file));
 assert.equal(frameHash(model),result.sourceHash);
 assert.deepEqual(model.loadCombinations.map(c=>c.id),result.comboIds);
 assert.deepEqual(result.responses.map(r=>r.id),result.comboIds);
 assert.equal(model.nodes.length,24);
 assert.equal(model.members.length,39);
 assert.equal(new Set(result.comboIds).size,21);
 assert.ok(result.comboIds.every(id=>/^[A-Z][A-Z0-9-]*$/.test(id)));
 return {name,model,result};
});
const vector=(values,count)=>{
 const v=Array.from(values);
 assert.equal(v.length,count);
 assert.ok(v.every(Number.isFinite));
 return v;
};
const summary={schema:'rc33-direct-endpoints-v1',stages:{},designTransferAllowed:false};
const save=(filename,obj)=>{
 const bytes=JSON.stringify(obj)+'\n';
 fs.writeFileSync(filename,bytes,{flag:'wx'});
 return {bytes:Buffer.byteLength(bytes),sha256:createHash('sha256').update(bytes).digest('hex')};
};
fs.mkdirSync(out);
for(const {name,model,result} of models){
 const dir=path.join(out,name);
 fs.mkdirSync(dir);
 const files={};
 summary.stages[name]={sourceHash:result.sourceHash,files};
 for(const ref of result.responses){
  const set=await solveRc31Combo(model,ref.id);
  const copy=response(model,set);
  // Compare at export precision, including all envelope components.
  assert.deepEqual(JSON.parse(JSON.stringify(copy)),ref);
  assert.equal(set.method,'direct');
  const p=set.stiffnessProvenance;
  assert.equal(p.sourceModelHash,result.sourceHash);
  const disp=Object.fromEntries(model.nodes.map(({id})=>[id,vector(set.disp[id],6)]));
  const reactions=Object.fromEntries(copy.reactions.map(({node,...r})=>[node,r]));
  const memberResults=Object.fromEntries(model.members.map(({id})=>
   [id,{end:vector(set.memberResults[id].end,12)}]));
  const values={combo:set.combo,method:set.method,disp,reactions,memberResults,
   stiffnessProvenance:{sourceModelHash:p.sourceModelHash,frameRefinement:{divisions:p.frameRefinement.divisions}}};
  files[ref.id]=save(path.join(dir,ref.id+'.json'),values);
  console.log(name,Object.keys(files).length,'/',result.responses.length,ref.id);
 }
 assert.equal(frameHash(model),result.sourceHash);
}
save(path.join(out,'endpoints.json'),summary);
