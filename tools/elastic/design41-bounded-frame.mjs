import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {DESIGN_VERSION as version,runDesign,verifyDesign} from '../../src/design/engine/index.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {verifyProposal} from '../../src/design/engine/proposedModel.js';
const id='G-west',L=7,dead=9.5,ratio=1.4;
// Initial h=500 is outside the three explicitly permitted depths. Its
// heavier dead load makes both admissible proposals appear overstressed.
const weight=h=>.3*h/1000*2.4*9.80665;
function fixture({goal='steel',heights=[475,480,482],mode='native',maxTrials=3,deflectionLimit=360}={}){
 const model=createModel();
 Object.assign(model.analysisSettings,{includeSelfWeight:mode==='native',shearDeformation:false});
 model.loadCases=[{id:'D',name:'dead',type:'dead'}];
 model.loadCombinations=[{id:'U',name:'ultimate',type:'strength',factors:{D:ratio}},{id:'S',name:'service',type:'service',factors:{D:1}}];
 model.nodes=[{id:'i',x:0,y:0,z:0,support:'custom',fix:[true,true,true,true,false,false]},
  {id:'j',x:L,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
 model.members=[{id,n1:'i',n2:'j',type:'frame',matId:'concrete',secId:'rc3050'}];
 model.loads=[{id:'tributary',member:id,type:'udl',case:'D',dir:'-z',w:dead+(mode==='delta'?weight(500):0)}];
 return {version,model,analysis:{selfWeight:mode},catalog:{beam:{b:[300],h:heights,diameter:[19],top:[3],bottom:[3],side:[0],tie:[10],spacing:[150],cover:[45]}},
  settings:{mode:'both',goal,deflectionLimit,maxIterations:3,maxTrials,prices:{concrete:120,rebar:1.2,steel:2}}};
}

function compare(mode,deflectionLimit,expected,shared=false){
 const q=fixture({mode,deflectionLimit});
 if(shared){
  q.model.nodes.push(...q.model.nodes.map(n=>({...n,id:n.id+'2',y:2})));
  q.model.members.push({...q.model.members[0],id:'other',n1:'i2',n2:'j2'});
  q.model.loads.push({...q.model.loads[0],id:'otherLoad',member:'other',w:q.model.loads[0].w-.15});
  q.catalog.beam.b=[300,350];
  q.members=[{id,group:'common',locks:['b']},{id:'other',group:'common'}];
 }
 const rows=[];
 for(const h of q.catalog.beam.h){
  const changes=q.model.members.map(m=>({id:m.id,b:300,h}));
  const frame=analyzeFrame(q.model,changes,q.analysis);
  const ref=runDesign({...q,model:frame.model,settings:{...q.settings,mode:'evaluate'}});
  const first=ref.after.rows.find(m=>m.id===id);
  const c=first.checks.find(c=>c.id==='rc-section-strength');
  assert.ok(ratio*(dead+weight(500))*L**2/8>c.capacity);
  assert.ok(Math.abs(c.demand-ratio*(dead+weight(h))*L**2/8)<1e-8);
  rows.push({h,status:ref.status,kg:ref.after.summary.rebarKg});
 }
 const best=rows.filter(x=>x.status==='OK').sort((a,b)=>a.kg-b.kg)[0];
 assert.equal(best?.h??null,expected);
 const r=runDesign(q);
 verifyDesign(r,q);
 const audit=r.catalogReview;
 assert.equal(audit.total,3);
 assert.equal(audit.checked,3);
 assert.equal(audit.geometries,3);
 assert.equal(audit.enumerated,true);
 assert.equal(audit.conclusive,true);
 assert.equal(audit.feasible,rows.filter(x=>x.status==='OK').length);
 assert.equal(r.truncated,false);
 assert(audit.solves<=audit.geometries);
 const actual=r.status==='OK'?r.after.rows[0].spec.h:null;
 console.log(mode,deflectionLimit,shared?'shared':'single',rows.map(x=>x.h+'='+x.status),r.stop,{expected,actual});
 if(expected===null){
  assert.equal(r.status,'NG');
  assert.equal(alternativeBook(q,r).limit,'UNRESOLVED_CHECKS');
 }else if(actual===expected){
  assert.ok(r.after.rows.every(m=>m.spec.b===300&&m.spec.h===expected));
  assert.ok(Math.abs(r.after.summary.rebarKg-best.kg)<1e-8);
  const {book}=alternativeBook(q,r),copy=importRequest(JSON.parse(JSON.stringify(book)));
  verifyProposal(copy.model,q,r);
  const replay=runDesign(copy);
  assert.equal(replay.status,'OK');
  assert.equal(replay.after.analysis.selfWeight.addedLoads,0);
 }
 return actual===expected;
}
const cases=[compare('native',360,480),compare('delta',1100,482),compare('native',1200,null),compare('native',1100,482,true)];
const capped=runDesign(fixture({maxTrials:2}));
assert.ok(capped.truncated);
assert.ok(capped.history.every(h=>h.search.every(g=>g.exact<=2)));
assert.ok(cases.every(Boolean),'An admissible design was missed by the local shortlist.');

// Distinct groups form a product. Re-evaluate all the combinations,
// without changing the decisions of locked members.
{
 const q=fixture({maxTrials:9,deflectionLimit:1100});
 q.model.nodes.push(...q.model.nodes.map(n=>({...n,id:n.id+'2',y:2})));
 q.model.members.push({...q.model.members[0],id:'other',n1:'i2',n2:'j2'});
 q.model.loads.push({...q.model.loads[0],id:'load2',member:'other',w:8});
 q.members=[{id,group:'G1'},{id:'other',group:'G2'}];
 const r=runDesign(q);
 assert.equal(r.catalogReview.groups.length,2);
 assert.equal(r.catalogReview.total,9);
 assert.equal(r.catalogReview.checked,9);
 assert.equal(r.catalogReview.geometries,9);
 assert.equal(r.status,'OK');
 assert.equal(r.after.rows.find(t=>t.id===id).spec.h,482);
 q.catalog.beam.h.push(500);
 q.members[1].locked=true;
 const locked=runDesign(q);
 assert.equal(locked.catalogReview.total,4);
 assert.equal(locked.after.rows.find(t=>t.id==='other').spec.h,500);
}
// A failing geometry is attempted once. Its three cages are not
// considered feasible and the search cannot be marked complete.
{
 const q=fixture({mode:'delta',heights:[480,500],maxTrials:6});
 q.analysis.beamSlabMm=480;
 q.catalog.beam.top=[3,4,5];
 const r=runDesign(q),v=r.catalogReview;
 assert.equal(v.failedAnalyses,1);
 assert.equal(v.errors,3);
 assert.equal(v.firstError,'FRAME_WEIGHT_BASIS');
 assert.equal(v.checked,3);
 assert.equal(v.enumerated,false);
 assert.equal(v.conclusive,false);
 assert.equal(r.stop,'CATALOG_PARTIAL');
 assert.equal(r.truncated,true);
 assert.equal(r.after.rows[0].spec.h,500);
}
// All layouts visited but a deep member still needs a separate review.
{
 const q=fixture({heights:[480,482]});
 q.members=[{id,clearLength:1.8}];
 const r=runDesign(q);
 assert.equal(r.catalogReview.unchecked,2);
 assert.equal(r.catalogReview.enumerated,true);
 assert.equal(r.catalogReview.conclusive,false);
 assert.equal(r.stop,'CATALOG_INCONCLUSIVE');
 assert.notEqual(r.status,'OK');
 assert.equal(alternativeBook(q,r).limit,'UNRESOLVED_CHECKS');
}
// Do not silently claim an exhaustive solution above the solve budget.
{
 const q=fixture({maxTrials:25,heights:Array.from({length:25},(_,i)=>480+i)});
 const r=runDesign(q);
 assert.equal(r.truncated,true);
 assert.equal(r.stop,'CATALOG_BUDGET');
 assert.equal(r.catalogReview.checked,0);
 assert.equal(r.catalogReview.enumerated,false);
}
console.log('Finite catalog, limits, multiple groups and service checks passed');
