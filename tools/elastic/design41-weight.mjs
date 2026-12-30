// A synthetic simply supported RC beam. The only variable is its depth.
// Freezing the old weight would reject a workable lighter section.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {stableHash} from '../../src/core/stableHash.js';
import {DESIGN_VERSION as version,runDesign,verifyDesign,evaluateSection} from '../../src/design/engine/index.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {verifyProposal} from '../../src/design/engine/proposedModel.js';

const id='G-west',group='west span',L=7,dead=9.5,factor=1.4;
const seed={fy:400,fyt:400,diameter:19,top:3,bottom:3,side:0,tie:10,spacing:150,cover:45,tolerance:5,aggregate:20};
const weight=h=>.3*h/1000*2.4*9.80665;
const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(b)),a+' vs '+b);
const strength=r=>r.checks.find(c=>c.id==='rc-section-strength');
const trials=r=>r.history.flatMap(h=>h.attempts.filter(a=>a.phase==='weight'));

function fixture({goal='steel',heights=[475,480,500],mode='native',maxTrials=2}={}){
 const model=createModel();
 Object.assign(model.analysisSettings,{includeSelfWeight:mode==='native',shearDeformation:false});
 model.loadCases=[{id:'D',name:'dead',type:'dead'}];
 model.loadCombinations=[{id:'U',name:'ultimate',type:'strength',factors:{D:factor}},
  {id:'S',name:'service',type:'service',factors:{D:1}}];
 model.nodes=[{id:'i',x:0,y:0,z:0,support:'custom',fix:[true,true,true,true,false,false]},
  {id:'j',x:L,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
 model.members=[{id,n1:'i',n2:'j',type:'frame',matId:'concrete',secId:'rc3050'}];
 model.loads=[{id:'tributary',member:id,type:'udl',case:'D',dir:'-z',w:dead+(mode==='delta'?weight(500):0)}];
 return {version,model,seed:{...seed},members:[{id,group,locks:['b']}],analysis:{selfWeight:mode},
  catalog:{beam:{b:[300,350],h:heights}},
  settings:{mode:'section',goal,maxIterations:1,maxTrials,prices:{concrete:120,rebar:1.2,steel:2}}};
}

// Independent support and midspan actions, passed directly to the section
// kernel. The service reference is the exact Euler-Bernoulli UDL solution.
function reference(h,loadedDepth=h){
 const w=factor*(dead+weight(loadedDepth));
 const cuts=[0,L/2,L].map(x=>({comboId:'U',x,N:0,Vy:w*(x-L/2),Vz:0,T:0,My:0,Mz:w*x*(L-x)/2}));
 return evaluateSection({id,kind:'beam',b:300,h,fc:24,length:L,...seed},cuts);
}

function run(q){
 const original=structuredClone(q),r=runDesign(q);
 assert.deepEqual(q,original);
 verifyDesign(JSON.parse(JSON.stringify(r)),original);
 assert.equal(r.sourceHash,stableHash(original));
 assert.equal(r.designTransferAllowed,false);
 assert.equal(r.replayed,true);
 assert.ok(r.history.every(h=>h.search.every(g=>g.exact<=q.settings.maxTrials)));
 assert.ok(trials(r).length<=Math.min(q.settings.maxTrials,2));
 for(const t of trials(r)){
  assert.deepEqual(t.groups,[group]);
  const h=t.change.h;
  assert.ok(t.localPeak>1&&t.reason&&t.resize&&t.change.b===300);
  assert.ok(q.catalog.beam.h.includes(h));
  close(t.localPeak,strength(reference(h,500)).ratio);
  close(t.actualPeak,strength(reference(h)).ratio);
  close(t.deltaKN,L*(weight(h)-weight(500)));
 }
 return r;
}

function verifyChoice(q,r,h){
 const {before,after}=r,row=after.rows[0],s=row.spec,old=before.summary,a=after.summary;
 assert.equal(r.status,'OK');
 assert.equal(a.ng+a.unchecked,0);
 assert.deepEqual(r.changed,[id]);
 assert.deepEqual([s.id,s.b,s.h,row.group],[id,300,h,group]);
 assert.notEqual(row.actionHash,before.rows[0].actionHash);
 assert.notEqual(row.serviceHash,before.rows[0].serviceHash);
 assert.equal(trials(r).filter(t=>t.accept).length,1);
 assert.equal(trials(r).find(t=>t.accept).change.h,h);
 const w=dead+weight(h),EI=22.7e6*.3*(h/1000)**3/12;
 close(after.analysis.selfWeight.deltaKN,L*(weight(h)-weight(500)));
 close(after.analysis.combinations.find(c=>c.comboId==='U').reaction[2],factor*w*L);
 close(strength(row).demand,factor*w*L**2/8);
 close(strength(row).ratio,strength(reference(h)).ratio);
 close(row.checks.find(c=>c.id==='service-chord').demand,1000*5*w*L**4/(384*EI));
 // Only the two vertical D10 tie legs change in length, 0.56 kg/m.
 const mass=old.rebarKg-Math.ceil(1000*L/seed.spacing)*.56*2*(500-h)/1000,volume=.3*h*L/1000;
 close(a.rebarKg,mass);close(a.concreteM3,volume);assert.equal(a.steelKg,0);
 const scores={steel:mass,concrete:volume,cost:120*volume+1.2*mass,
  balanced:(volume/old.concreteM3+mass/old.rebarKg)/2};
 close(a.objective,scores[q.settings.goal]);
 const {book}=alternativeBook(q,r);
 assert.equal(book.version,2);
 const copy=importRequest(JSON.parse(JSON.stringify(book)));
 verifyProposal(copy.model,q,r);
 const reopened=runDesign(copy);
 assert.equal(reopened.status,'OK');
 assert.equal(reopened.settings.goal,q.settings.goal);
 assert.equal(reopened.after.analysis.selfWeight.addedLoads,0);
 for(const k of ['id','actionHash','serviceHash','quantities','bars'])assert.deepEqual(reopened.after.rows[0][k],row[k]);
}

for(const h of [475,480,482]){
 assert.equal(strength(reference(h,500)).status,'NG');
 assert.equal(reference(h).status,h===475?'NG':'OK');
}
for(const [goal,mode] of [['steel','native'],['balanced','delta'],['cost','add'],['concrete','native']]){
 const q=fixture({goal,mode});
 if(goal==='cost'){
  q.settings.mode='both';
  q.members[0].locks.push('diameter','top','bottom','side','tie','spacing','cover');
 }
 const r=run(q);
 assert.equal(r.solves,4);
 assert.equal(trials(r).length,2);
 verifyChoice(q,r,480);
 if(goal==='steel'){
  assert.equal(runDesign(structuredClone(q)).proof,r.proof);
  const altered=structuredClone(r);
  trials(altered)[0].actualPeak=0;
  assert.throws(()=>verifyDesign(altered,q),{code:'DESIGN_RESULT_CHANGED'});
 }
}
// Both pass after reanalysis. Keep just the lower objective.
{
 const q=fixture({heights:[480,482,500]}),r=run(q);
 assert.equal(trials(r).length,2);
 assert.equal(trials(r).find(t=>!t.accept).reason,'BETTER_ALTERNATIVE');
 verifyChoice(q,r,480);
}
// A real strength failure and a new service failure must both roll back.
for(const h of [475,480]){
 const q=fixture({heights:[h,500]});
 if(h===480)q.settings.deflectionLimit=1150;
 const r=run(q);
 assert.equal(r.status,'OK');
 assert.equal(trials(r).length,1);
 const [trial]=trials(r);
 assert.equal(trial.accept,false);
 assert.equal(trial.reason,'NEW_PROBLEM');
 assert.equal(trial.problem.id,h===475?'rc-section-strength':'service-chord');
 assert.equal(trial.problem.comboId,h===475?'U':'S');
 assert.deepEqual(r.changed,[]);
 assert.deepEqual(r.after,r.before);
}
for(const maxTrials of [1,8]){
 const r=run(fixture({heights:[475,478,479,480,481,482,500],maxTrials}));
 assert.equal(trials(r).length,Math.min(maxTrials,2));
 if(maxTrials===1)assert.equal(r.truncated,true);
}
for(const change of [
 q=>q.members[0].locks.push('h'),q=>q.members[0].locked=true,q=>q.settings.mode='evaluate',
 q=>q.settings.deflectionLimit=null,q=>q.model.loadCombinations.pop()
]){
 const q=fixture();change(q);
 const r=run(q);
 assert.deepEqual(trials(r),[]);
 assert.deepEqual(r.changed,[]);
 assert.deepEqual(r.after,r.before);
}
// Three independently adjustable spans and a locked fourth span.
// The two global re-solves share the same starting layout.
{
 const q=fixture({heights:[480,500],maxTrials:1});
 for(let i=1;i<=3;i++){
  const sibling=id+'-'+i;
  q.model.nodes.push(...q.model.nodes.slice(0,2).map(n=>({...n,id:n.id+i,y:4*i})));
  q.model.members.push({...q.model.members[0],id:sibling,n1:'i'+i,n2:'j'+i});
  q.model.loads.push({...q.model.loads[0],id:'load-'+i,member:sibling});
  q.members.push({id:sibling,group:'span-'+i,locked:i===3,locks:['b']});
 }
 const r=runDesign(q),audit=trials(r);
 verifyDesign(r,q);
 assert.equal(r.status,'OK');
 assert.equal(r.history[0].search.filter(g=>g.weightCandidates===1).length,3);
 assert.equal(audit.length,2);
 assert.equal(r.solves,4);
 assert.equal(new Set(audit.map(t=>t.groups[0])).size,2);
 assert.equal(audit.filter(t=>t.accept).length,1);
 for(const t of audit)close(t.deltaKN,L*(weight(480)-weight(500)));
 assert.equal(r.changed.length,1);
 assert.equal(r.after.rows.find(row=>row.id===id+'-3').spec.h,500);
 assert.equal(r.after.rows.filter(row=>row.spec.h===480).length,1);
}
console.log('Self-weight candidate reanalysis, bounds, rollback and saved copies passed');
