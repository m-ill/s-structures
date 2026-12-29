// The legacy base checker is for the rejected isolated footings and
// accepts no D22 dowels. C40 is a fixed-base superstructure plus a
// SEPARATE mat study. Recompute both complete solutions, including
// steel-dependent length diagnostics. Only share the interval records
// when their full generating force/displacement fields agree exactly.
import assert from 'node:assert/strict';
import {C39,trial39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {trace35} from '../../src/design/rc31/rc35Intervals.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';
import {frameScope,role37} from '../../src/design/rc31/rc37Scope.js';
import {C40} from './rc40-model.mjs';

export function frame40(model,source,{divisions=8,extended=true,observe}={}){
 assert.equal(source,C40);assert.equal(frameHash(model),source);
 const baseline=trial39(),roles=role37(model);
 assert.deepEqual(roles,role37(baseline));
 const frame=frame35(model),sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')},divisions).first;
 const solver=transferSolver(frame),cases=studyCases(model,extended),byKey=new Map();
 for(const c of cases)byKey.set(c.comboId+'/'+c.offset,c);
 assert.equal(cases.length,byKey.size);
 let checked=0,changedEI=0,active;
 const results=frameScope(baseline,C39,{divisions,extended,observe:r=>{
  const {method,rows,isBase}=r;
  const c=byKey.get(r.c.comboId+'/'+r.c.offset);
  assert(c);
  assert.deepEqual(c.combo,r.c.combo);
  if(method==='direct'){
   assert(!active);
   const a=solve35(frame,c,divisions),stories=storyResults(frame,c,geometry,a,dead);
   const sway=transfer35(frame,solver,a,stories);
   assert.deepEqual(a.first.end,r.a.first.end);
   assert.deepEqual(a.first.u,r.a.first.u);
   assert.deepEqual(a.direct.u,r.a.direct.u);
   assert.deepEqual(a.loads.udl,r.a.loads.udl);
   const traces=trace35(frame,a,sway);
   assert.equal(traces.length,rows.length);
   for(let j=0;j<stories.length;j++){
    const s=stories[j],old=r.stories[j];
    assert.equal(s.deltaS,old.deltaS);
    if(s.sumPc7!==old.sumPc7)changedEI++;
   }
   active={a,stories,sway,c,traces};
  }
  const {a,stories,sway,traces}=active;
  assert.equal(c,active.c);
  const state=method==='direct'?a.direct:sway;
  assert.deepEqual(state.end,r.state.end);
  for(const [i,t] of traces.entries()){
   const row=rows[i];
   assert.equal(t.memberId,row.member);
   assert.equal(t.length,row.length);
   for(const v of t.axes)assert.deepEqual(row.fields[v.axis],
    {first:v.first,total:method==='direct'?v.mesh:v.amplified,w:v.udl});
   checked++;
  }
  observe?.({source,divisions,extended,c,method,rows,a,state,stories,frame,sections,isBase});
  if(method==='sway')active=null;
 }});
 assert(!active&&checked===39*2*(extended?100:18)&&changedEI===6*(extended?100:18));
 assert.equal(frameHash(model),source);
 const {direct,sway}=results;
 return {source,direct,sway,checked,changedEI,foundation:null};
}
