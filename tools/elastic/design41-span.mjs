// Mesh refinement, opposite local axes and stiff/elastic supports.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {runDesign,DESIGN_VERSION as version} from '../../src/design/engine/index.js';
import {proposalLimit} from '../../src/design/engine/proposedModel.js';
import {designReport} from '../../src/report/danb/designReport.js';

function check({n=2,overhang=false,interior={},centerOnly=false,reverse=false,limit=360}={}) {
  const model=createModel(),L=overhang?7:14;
  Object.assign(model.analysisSettings,{includeSelfWeight:true,shearDeformation:false});
  model.nodes=Array.from({length:n+1},(_,i)=>({id:'J'+i,x:i*L/n,y:0,z:0,
    ...(i===0?{support:overhang?'fixed':'pin'}:i===n?overhang?{}:
      {support:'custom',fix:[false,true,true,false,false,false]}:centerOnly&&i!==n/2?{}:interior)}));
  model.members=Array.from({length:n},(_,i)=>{
    const flip=reverse&&i%2===0;
    return {id:'M'+i,n1:'J'+(flip?i+1:i),n2:'J'+(flip?i:i+1),
      matId:'concrete',type:'frame',secId:'rc3050'};
  });
  if(reverse)model.members.reverse();
  model.loads=model.members.map(m=>({id:'Q'+m.id,member:m.id,type:'udl',dir:'-z',case:'L',w:overhang ? .2 : 2.2}));
  model.loadCombinations=[{id:'U',name:'U',type:'strength',factors:{D:1.25,L:1.5}},
    {id:'S',name:'S',type:'service',factors:{D:1,L:1}}];
  return runDesign({version,model,settings:{mode:'evaluate',deflectionLimit:limit},seed:{diameter:25}});
}
const service=r=>r.after.rows.map(row=>row.checks.find(c=>c.id==='service-chord'));
const EI=22.7e6*.3*.5**3/12;
for(const overhang of [false,true]){
 const L=overhang?7:14,limit=overhang?500:360;
 const w=2.4*9.80665*.3*.5+(overhang ? .2 : 2.2);
 const exact=1000*w*L**4/EI*(overhang?1/8:5/384);
 for(const n of [1,2,4])for(const reverse of [true,false]){
  const r=check({n,overhang,limit,reverse}),rows=service(r);
  assert.equal(rows.length,n);
  assert(rows.every(c=>Math.abs(c.capacity-L*1000/limit)<1e-10));
  assert(rows.every(c=>c.at.basis===(overhang?'gravity-support':'gravity-chord')));
  assert(Math.abs(Math.max(...rows.map(c=>c.demand))-exact)<1e-7);
  assert.equal(r.status,'NG');
  assert.equal(proposalLimit(r),'UNRESOLVED_CHECKS');
  if(n>1){
   assert(rows.every(c=>c.at.span.length===L));
   assert.deepEqual([rows[0].at.span.n1,rows[0].at.span.n2].sort(),['J0','J'+n]);
   assert(designReport(r).pages.join('').includes('연속 측정 구간'));
  }
 }
}
// A true vertical restraint cuts a span. Lateral restraint alone does not.
const lateral=check({interior:{support:'custom',fix:[false,true,false,false,false,false]}});
assert(service(lateral).every(c=>c.at.span.length===14));
const cut=check({interior:{support:'roller'}});
assert(service(cut).every(c=>!c.at.span&&c.capacity===7000/360&&c.status==='OK'));
const flexible=check({interior:{support:'spring',spring:{kz:10}}});
assert(flexible.after.rows.every(row=>row.checks.some(c=>c.id==='service-support'&&c.status==='NOT_CHECKED')));
assert.equal(proposalLimit(flexible),'UNRESOLVED_CHECKS');
for(const reverse of [true,false]){
 const r=check({n:4,reverse,centerOnly:true,interior:{support:'spring',spring:{kz:10}}});
 assert(service(r).every(c=>c.at.span.length===7));
 assert.equal(r.after.problems.filter(p=>p.id==='service-support'&&p.status==='NOT_CHECKED').length,4);
 assert.equal(proposalLimit(r),'UNRESOLVED_CHECKS');
}
console.log('Full-span beam service checks passed');
