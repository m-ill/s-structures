// Independent search paths for a synthetic uniformly loaded RC beam.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {stableHash} from '../../src/core/stableHash.js';
import {DESIGN_VERSION as version,runDesign,verifyDesign} from '../../src/design/engine/index.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {verifyProposal} from '../../src/design/engine/proposedModel.js';

const L=6,id='beam-17';
const prices={concrete:125,rebar:1,steel:1.5};
function fixture(goal='cost',w=12){
 const model=createModel();
 Object.assign(model.analysisSettings,{includeSelfWeight:true,shearDeformation:false});
 model.nodes=[{id:'a',x:0,y:0,z:0,support:'custom',fix:[true,true,true,true,false,false]},
  {id:'b',x:L,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
 model.members=[{id,n1:'a',n2:'b',type:'frame',matId:'concrete',secId:'rc3050'}];
 model.loadCases=[{id:'D',name:'dead',type:'dead'}];
 model.loads=[{id:'p',type:'udl',member:id,case:'D',dir:'-z',w}];
 model.loadCombinations=[{id:'D1',name:'factored',type:'strength',factors:{D:1.4}},
  {id:'D2',name:'working',type:'service',factors:{D:1}}];
 return {version,model,analysis:{selfWeight:'native'},members:[{id,locks:['b','tie','cover']}],
  catalog:{beam:{b:[250,300],h:[400,450,500,550,600],diameter:[16,19,22],top:[2,3],
   bottom:[2,3,4],side:[0],spacing:[100,125,150]}},
  settings:{goal,prices:{...prices},compareGoals:true,maxIterations:1,maxTrials:2,deflectionLimit:360}};
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9*Math.max(1,Math.abs(b)),a+' vs '+b);
const targets=g=>[...new Set([g,'balanced','concrete','steel'])];

// Independent lexicographic objective using the original project quantities.
function score(goal,q,base){
 const {rebarKg,steelKg,concreteM3:v}=q,m=rebarKg+steelKg;
 if(goal==='steel')return [m,v];
 if(goal==='concrete')return [v,m];
 const cost=prices.concrete*v+prices.rebar*rebarKg+prices.steel*steelKg;
 const balance=(m/(base.rebarKg+base.steelKg)+v/base.concreteM3)/2;
 return [goal==='cost'?cost:balance,m,v];
}
function lower(a,b){
 for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>1e-9)return a[i]<b[i];
 return false;
}

function standalone(q,goal){
 const input=structuredClone(q);
 delete input.settings.compareGoals;
 input.settings.goal=goal;
 const r=runDesign(input);
 verifyDesign(r,input);
 assert.equal(r.comparison,undefined);
 assert.ok(r.history.length<=input.settings.maxIterations);
 assert.ok(r.history.every(h=>h.search.every(s=>s.exact<=input.settings.maxTrials)));
 const row=r.after.rows[0],s=row.spec;
 assert.deepEqual([row.id,s.b,s.tie,s.cover],[id,300,10,45]);
 assert.ok(input.catalog.beam.h.includes(s.h));
 close(r.after.summary.concreteM3,.3*L*s.h/1000);
 if(input.model.members.length>1){
  assert.deepEqual(r.after.rows[1].spec,r.before.rows[1].spec);
  close(r.after.summary.steelKg,L*7850*.004678);
 }
 if(input.settings.deflectionLimit!==null){
  const EI=22.7e6*.3*(s.h/1000)**3/12;
  const w=input.model.loads[0].w+.3*s.h/1000*2.4*9.80665;
  const c=row.checks.find(t=>t.id==='service-chord');
  assert.equal(c.at.comboId,'D2');
  close(c.demand,1000*5*w*L**4/(384*EI));
  close(c.capacity,L*1000/input.settings.deflectionLimit);
  if(r.status==='OK')assert.ok(c.demand<=c.capacity);
 }
 return r;
}

function reopen(q,r){
 const {book,limit}=alternativeBook(q,r);
 if(r.status!=='OK'){
  assert.equal(limit,'UNRESOLVED_CHECKS');
  assert.equal(book,undefined);
  return;
 }
 assert.equal(book.version,2);
 const input=importRequest(JSON.parse(JSON.stringify(book)));
 verifyProposal(input.model,q,r);
 assert.equal(input.settings.mode,'evaluate');
 assert.equal(input.settings.compareGoals,undefined);
 assert.equal(input.settings.goal,q.settings.goal);
 assert.equal(input.settings.deflectionLimit,q.settings.deflectionLimit);
 const copy=runDesign(input);
 assert.equal(copy.comparison,undefined);
 assert.equal(copy.status,'OK');
 assert.equal(copy.after.rows.length,r.after.rows.length);
 for(const [i,row] of r.after.rows.entries())for(const key of ['id','bars','quantities','actionHash','serviceHash'])
  assert.deepEqual(copy.after.rows[i][key],row[key]);
}

function check(q){
 const original=structuredClone(q),goal=q.settings.goal,goals=targets(goal);
 const alone=new Map(goals.map(g=>[g,standalone(q,g)]));
 const progress=[];
 const r=runDesign(q,{onProgress:p=>{if(p.phase==='path')progress.push(p.goal);}});
 assert.deepEqual(q,original);
 verifyDesign(JSON.parse(JSON.stringify(r)),q);
 assert.equal(r.replayed,true);
 assert.equal(r.designTransferAllowed,false);
 assert.equal(r.settings.goal,goal);
 const {requested,chosen,trials}=r.comparison;
 assert.equal(requested,goal);
 assert.equal(trials.length,goal==='cost'?4:3);
 assert.deepEqual(progress,goals);
 assert.deepEqual(trials.map(t=>t.goal),goals);
 assert.deepEqual(r.before,alone.get(goal).before);
 assert.equal(r.truncated,trials.some(t=>t.truncated));
 assert.equal(r.solves,2+trials.reduce((sum,t)=>sum+t.solves,0));
 let best=null,winner=goal;
 for(const t of trials){
  const a=alone.get(t.goal),s=a.after.summary;
  const own=score(t.goal,s,r.before.summary),wanted=score(goal,s,r.before.summary);
  close(t.searchScore,own[0]);close(t.searchScore,s.objective);
  close(t.summary.objective,wanted[0]);
  assert.deepEqual({...t.summary,objective:s.objective},s);
  assert.equal(t.layoutHash,stableHash(a.after.rows.map(row=>row.spec)));
  assert.equal(t.eligible,a.status==='OK');
  assert.equal(t.stop,a.stop);
  assert.equal(t.truncated,a.truncated);
  assert.equal(t.solves,a.solves-1);
  if(a.status==='OK'&&(!best||lower(wanted,best))){best=wanted;winner=t.goal;}
 }
 assert.equal(chosen,winner);
 assert.deepEqual(trials.filter(t=>t.selected).map(t=>t.goal),[winner]);
 const selected=alone.get(winner);
 assert.equal(r.status,selected.status);
 assert.equal(r.stop,selected.stop);
 assert.deepEqual(r.history,selected.history);
 assert.deepEqual(r.changed,selected.changed);
 // No actions, quantities or checks may be borrowed from another path.
 assert.deepEqual(trials.find(t=>t.selected).summary,r.after.summary);
 assert.deepEqual({...r.after,summary:selected.after.summary},selected.after);
 reopen(q,r);
 return r;
}

for(const goal of ['steel','balanced','concrete','cost']){
 const q=fixture(goal);
 if(goal!=='cost')delete q.settings.prices;
 const r=check(q);
 assert.equal(r.status,'OK');
 assert.ok(r.truncated);
 assert.ok(new Set(r.comparison.trials.map(t=>t.layoutHash)).size>1);
}
// Tight service limit. The cost search retains its starting beam, while a
// deeper beam found by the steel search is cheaper at the same unit prices.
{
 const q=fixture(),m=q.model;
 // Include a locked steel beam with a different unit price from rebar.
 m.nodes.push(...m.nodes.map(n=>({...n,id:n.id+'s',y:3})));
 m.members.push({id:'girder-2',n1:'as',n2:'bs',type:'frame',matId:'steel',secId:'h300'});
 m.loads.push({...m.loads[0],id:'p2',member:'girder-2',w:2.5});
 q.members.push({id:'girder-2',locked:true});
 Object.assign(q.settings,{maxTrials:1,deflectionLimit:1300});
 const r=check(q);
 assert.equal(r.comparison.chosen,'steel');
 assert.ok(r.comparison.trials.every(t=>t.eligible));
 assert.ok(r.after.summary.objective<r.comparison.trials[0].summary.objective);
 const changed=structuredClone(r);
 changed.comparison.trials[0].searchScore++;
 assert.throws(()=>verifyDesign(changed,q),{code:'DESIGN_RESULT_CHANGED'});
 delete q.settings.compareGoals;
 assert.throws(()=>verifyDesign(r,q),{code:'DESIGN_INPUT_CHANGED'});
}
// A cheaper invalid path cannot override the only feasible one.
{
 const r=check(fixture('cost',18)),{trials,chosen}=r.comparison;
 assert.equal(chosen,'concrete');
 assert.equal(trials.filter(t=>t.eligible).length,1);
 assert.ok(trials[0].summary.ng>0&&trials[0].summary.objective<r.after.summary.objective);
}
for(const status of ['NG','NOT_CHECKED']){
 const q=fixture('steel',status==='NG'?60:12);
 if(status==='NOT_CHECKED')q.settings.deflectionLimit=null;
 const r=check(q);
 assert.equal(r.status,status);
 assert.equal(r.comparison.chosen,'steel');
 assert.ok(r.comparison.trials.every(t=>!t.eligible));
}
{
 const q=fixture('balanced');
 q.members[0].locked=true;
 const r=check(q);
 assert.deepEqual(r.changed,[]);
 assert.equal(r.stop,'LOCKED');
 assert.equal(r.comparison.chosen,'balanced');
 q.settings.compareGoals=false;
 assert.equal(runDesign(q).comparison,undefined);
}
for(const value of [0,1,null,'true',[]]){
 const q=fixture();q.settings.compareGoals=value;
 assert.throws(()=>runDesign(q),{code:'DESIGN_POLICY_INVALID'});
}
const evaluate=fixture();
evaluate.settings.mode='evaluate';
assert.throws(()=>runDesign(evaluate),{code:'DESIGN_COMPARISON_SCOPE'});
assert.throws(()=>runDesign({version,schedule:[],actionScope:'strength-cuts-mm-m-kN-MPa',
 settings:{compareGoals:true}}),{code:'DESIGN_COMPARISON_SCOPE'});
const unpriced=fixture();
delete unpriced.settings.prices.steel;
assert.throws(()=>runDesign(unpriced),{code:'DESIGN_PRICE_REQUIRED'});
console.log('Goal comparisons, independent path scores and saved copies passed');
