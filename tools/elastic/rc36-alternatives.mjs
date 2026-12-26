// Recalculate the public alternatives and match both sets of independent
// archived coordinates. Raw solver execution is optional and offline.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {validateModel} from '../../src/core/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {ALT36,alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {alternatives36} from '../../src/design/rc31/rc36Alternatives.js';
import {bind36,request36,read36} from '../../src/design/rc31/rc36Results.js';
import {evaluateJointHookAnchorage} from '../../src/design/connection/jointHookAnchorage.js';
import {rc34DetailReview} from '../../src/design/rc31/rc34DetailReview.js';

const eq=assert.deepStrictEqual;
const sha=b=>createHash('sha256').update(b).digest('hex');
const read=name=>readFileSync(new URL('../../verification/evidence/rc36/'+name,import.meta.url));
const proof=Object.freeze({
 ALT715:'4feb7fa9c4e2bb5ca471758c8ccd2ba9afb42bb9deef3d1aa336fdffb0e190d5',
 ALT2:'aad5379e71870fd9217c07f8e326a05cfa6b032bd67130a736c6a19718577292',
 ALT3:'23d4762667231b8bd9e6c0198a67a7cfc27b485ac9077a7a8ac3a5b401e0d682'
});
function book(tag){
 const m=alternative36(tag),valid=validateModel(m);
 assert.ok(valid.ok,JSON.stringify(valid.errors));
 const b=createProductBook(m,{fixtureVersion:'rc34-column-study-v1',title:'3층 RC R36 보 단면 비교 · 미채택'});
 eq(frameHash(extractProductModel(JSON.stringify(b))),ALT36[tag]);
 return b;
}
export function compareCoordinates(rows,bytes,tol){
 const [head,...lines]=bytes.toString('utf8').trim().split(/\r?\n/);
 eq(head,'trial,combo,member,kind,index,startM,endM,area');
 const db=new Map();
 for(const line of lines){
  const fields=line.split(',');
  eq(fields.length,8);
  const [trial,combo,member,kind,index,a,b,area]=fields;
  const id=[trial,combo,member,kind,index,area].join('|');
  assert.ok(!db.has(id)&&a&&b&&Number(a)<Number(b),id);
  db.set(id,[Number(a),Number(b)]);
 }
 eq(rows.length,db.size);
 let worstM=0;
 for(const r of rows){
  const id=[r.trial,r.combo,r.member,r.kind,r.index,r.area].join('|');
  const v=db.get(id);assert.ok(v,id);
  db.delete(id);
  const a=r.startM,b=r.endM;
  assert.ok(Math.max(a,v[0])<Math.min(b,v[1]),'disjoint '+id);
  worstM=Math.max(worstM,Math.abs(v[0]-a),Math.abs(v[1]-b));
 }
 eq(db.size,0);
 assert.ok(worstM<=tol,'coordinate mismatch '+worstM);
 return 1000*worstM;
}
function verifySet(w,z,rows,limited){
 eq([w.component.to,w.clear.to,w.vector.to,w.intervals,w.vectorIntervals,w.five,w.ends],
  [z.memberCases,z.clearSpanCases,z.vectorMembers,z.component,z.vector,z.columnFive,z.allForty]);
 eq(w.intervals+w.vectorIntervals,z.intervals);
 for(const [k,id]of [['component','componentChanges'],['clear','clearChanges'],['vector','vectorChanges']]){
  for(const side of ['added','removed']){
   const keys=rows.filter(r=>side==='added'?r.trial[k]&&!r.R35[k]:!r.trial[k]&&r.R35[k])
    .map(r=>[r.comboId,100*r.offset,r.memberId].join('|')).sort();
   eq(w[k][side],keys.length);
   eq(limited?keys:keys.length,z[id][side]);
  }
 }
}
function verify(name,result){
 const payload=read(name+'-summary.json');
 eq(sha(payload),proof[name]);
 const r=JSON.parse(payload);
 eq([r.schema,r.trial,r.referenceHash,r.sourceHash,r.designTransferAllowed,r.sourceCasesReclassified],
  ['rc36-alternative-v1',name,RC35_FRAMES.R35,ALT36[name],false,0]);
 eq(r.solverVersions,{opensees:'3.8.0',scipy:'1.17.0'});
 const {summary:s,rows,events,intervals}=result;
 for(const k of ['direct','sway']){
  const group=rows.filter(x=>x.method===k);
  verifySet(s.all[k],r[k].extended100,group,false);
  verifySet(s.basis[k],r[k].original18,group.filter(x=>x.base),true);
  for(const [field,key]of [['allFortyKeys','over'],['columnFiveKeys','five']]){
   const keys=events.filter(x=>x.method===k&&x[key])
    .map(x=>[x.comboId,100*x.offset,x.memberId,x.axis,x.end].join('|')).sort();
   eq(keys,r[k][field]);
  }
 }
 const delta={};
 for(const kind of ['opensees','scipy']){
  const bytes=read(name+'-'+kind+'.csv');
  eq(sha(bytes),r.csvSHA256[kind]);
  delta[kind]=compareCoordinates(intervals,bytes,kind==='opensees'?1e-7:6e-6);
 }
 console.log(name,intervals.length,'direct intervals, maximum difference (mm)',delta);
}
function controls(){
 for(const bad of [null,{},'R35','__proto__','ALT-715'])assert.throws(()=>alternative36(bad));
 const rq=request36('alternatives');
 for(const tag of Object.keys(ALT36))assert.throws(()=>read36({...rq,[tag]:RC35_FRAMES.R35}));
 const head='trial,combo,member,kind,index,startM,endM,area\n';
 const v={trial:'A',combo:'K',member:'C100',kind:'Mz',index:1,area:'span',startM:.2,endM:.200001};
 const line='A,K,C100,Mz,1,0.2,0.200001,span';
 assert.throws(()=>compareCoordinates([{...v,startM:v.endM,endM:v.endM+1e-6}],head+line,6e-6),/disjoint/);
 assert.throws(()=>compareCoordinates([v],head+line+'\n'+line,6e-6));
 assert.throws(()=>compareCoordinates([{...v,area:'i'}],head+line,6e-6));
}
function detailCheck(){
 // The earlier uniform even-level routine cannot qualify an odd panel.
 const odd=alternative36('ALT715').designDetails.connections.filter(j=>
  Math.round(j.jointPanelHeight/j.reinforcement.spacing)%2);
 eq(odd.map(j=>j.nodeId).sort(),['N101','N111']);
 assert.ok(odd.every(j=>Math.abs(j.jointPanelHeight/j.reinforcement.spacing-11)<1e-8));
 const m=alternative36('ALT2');
 const a=m.designDetails.connections.flatMap(j=>evaluateJointHookAnchorage(m,j).checks);
 eq(a.length,396);assert.ok(a.every(q=>q.status==='OK'));
 const {candidate:c,sourceHash}=rc34DetailReview(m);
 eq(sourceHash,ALT36.ALT2);
 eq([c.status,c.appliedToModel],['NG',false]);
 eq([c.joints,c.faces,c.schedule,c.columns].map(a=>a.filter(v=>v.status!=='OK').length),[18,6,3,0]);
}

function check(){
 controls();
 const r=bind36('alternatives',alternatives36());
 eq(Object.keys(r.models),Object.keys(proof));
 const overlap=[[420,2223,226,1382],[96,502,28,228],[78,364,4,76]];
 for(const [i,name]of Object.keys(ALT36).entries()){
  book(name);
  const v=r.models[name],s=v.summary;
  eq(['direct','sway'].flatMap(k=>[s.basis[k].overlap,s.all[k].overlap]),overlap[i]);
  eq(s.changes.map(x=>x.memberId).sort(),['C101','C111','C201','C211']);
  eq(s.changes.filter(x=>x.R35.clear).length,2);
  eq(s.basis.direct.component.added,0);
  verify(name,v);
 }
 detailCheck();
 console.log('ALT trial scopes, counts, details and solver records verified');
}
if(import.meta.main){
 const [mode,name,dir,...extra]=process.argv.slice(2);
 assert.ok(!extra.length&&(mode==='--check'&&!name&&!dir||
  mode==='--book'&&Object.hasOwn(ALT36,name)&&dir),'--check | --book ALT715|ALT2|ALT3 NEW_DIRECTORY');
 if(mode==='--book'){
  const b=book(name);
  mkdirSync(dir);
  writeFileSync(join(dir,'test-book.json'),JSON.stringify(b),{flag:'wx'});
  console.log(name,ALT36[name]);
 }else check();
}
