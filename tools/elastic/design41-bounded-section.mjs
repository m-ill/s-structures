// Synthetic simple span. The shallow section fails the service constraint.
// A larger section carries more dead load. Two light cages that pass at
// the original moment then fail, while a third solves both constraints.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {materialOf} from '../../src/core/catalogs.js';
import {stagePracticalDesignInput} from '../../src/modeling/practicalDesignInputs.js';
import {DESIGN_VERSION,runDesign,evaluateSection} from '../../src/design/engine/index.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {beamEndSpacing} from '../../src/design/engine/section.js';
import {designReport} from '../../src/report/danb/designReport.js';
import {alternativeBook,demoRequest} from '../../src/ui/design/project.js';

const span=6.6,live=13.9,limit=1100;
const cage={diameter:19,side:0,tie:10,spacing:85,cover:45};
const beam={b:[380],h:[455,610],top:[3,4],bottom:[3,5],
 ...Object.fromEntries(Object.entries(cage).map(([k,v])=>[k,[v]]))};
const model=createModel();
Object.assign(model.analysisSettings,{includeSelfWeight:false,shearDeformation:false});
model.nodes=[{id:'L',x:0,y:0,z:0,support:'pin'},
 {id:'R',x:span,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
stagePracticalDesignInput(model,{type:'section-record',id:'base',name:'Small section',version:1,
 shape:'RECT',B:beam.b[0],H:beam.h[0],dimensionUnit:'mm',sourceNote:'Synthetic benchmark'},[]);
model.members=[{id:'B',n1:'L',n2:'R',type:'frame',matId:'concrete',secId:'base@1'}];
model.loads=[{id:'q',type:'udl',member:'B',w:live,dir:'-z',case:'L'}];
model.loadCombinations=[{id:'U',name:'ULS',type:'strength',factors:{D:1.2,L:1.6}},
 {id:'S',name:'SLS',type:'service',factors:{D:1,L:1}}];
const request={version:DESIGN_VERSION,model,analysis:{selfWeight:'add'},catalog:{beam},
 seed:{...cage,top:4,bottom:5,fy:400,fyt:400,aggregate:20,tolerance:5},
 settings:{mode:'both',goal:'steel',deflectionLimit:limit,beamEndSpacing:true,crackEnvironment:'dry',
  maxTrials:8,maxIterations:3}};
const r=runDesign(request);
assert.deepEqual(r.before.problems.map(p=>[p.id,p.comboId]),[['service-chord','S']]);

// Enumerate independently of the search. Recover forces once per geometry
// and cross-check both active constraints against simply supported formulas.
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-9*Math.max(1,Math.abs(y)),x+' vs '+y);
const material=materialOf(model,'concrete'),feasible=[];
let layouts=0;
for(const b of beam.b)for(const h of beam.h){
 const frame=analyzeFrame(model,[{id:'B',b,h}],request.analysis);
 const m=frame.members[0],u=m.demands.filter(c=>c.comboId==='U');
 const dead=b*h/1e6*material.density*9.80665,EI=material.E*b*h**3/12e12;
 const moment=(1.2*dead+1.6*live)*span**2/8;
 const mm=1000*5*(dead+live)*span**4/(384*EI);
 close(Math.max(...u.map(d=>d.Mz)),moment);
 close(m.serviceByCombo[0].maxServiceDeflectionMm,mm);
 for(const top of beam.top)for(const bottom of beam.bottom){
  layouts++;
  const s={...request.seed,kind:'beam',length:span,b,h,top,bottom,fc:m.fc};
  const check=evaluateSection(s,u,request.settings);
  if(check.status==='OK'&&beamEndSpacing(s).status==='OK'&&mm<=1000*span/limit)
   feasible.push({b,h,top,bottom,steelKg:check.steelKg,mm,ratio:check.forceRatio});
 }
}
feasible.sort((a,b)=>a.steelKg-b.steelKg);
assert.equal(layouts,request.settings.maxTrials);
assert.equal(feasible.length,2);
const best=feasible[0],{b,h,top,bottom}=r.after.rows[0].spec;
assert.ok(best.steelKg<r.before.summary.rebarKg);
console.log(JSON.stringify({suite:'bounded-section',layouts,feasible:feasible.length,best,
 actual:{b,h,top,bottom,status:r.status,stop:r.stop,solves:r.solves,ng:r.after.summary.ng}}));
{
 assert.equal(r.status,'OK');
 assert.deepEqual(r.after.problems,[]);
 assert.deepEqual([b,h,top,bottom],[best.b,best.h,best.top,best.bottom]);
 close(r.after.summary.rebarKg,best.steelKg);
 assert.equal(r.replayed,true);
}

const info=r.catalogReview;
assert.equal(info.feasible,2);
assert.equal(info.errors,0);
assert.equal(info.checked,8);
assert.equal(info.geometries,2);
assert.equal(info.replaced,true);
assert.equal(info.previousNg,1);
assert.equal(r.stop,'CATALOG_COMPLETE');
assert.equal(r.truncated,false);
assert.ok(alternativeBook(request,r).book);
assert.ok(designReport(r).pages.join('').includes('지정 후보 전체 골조 대조'));
const repeated=runDesign({...request,settings:{...request.settings,compareGoals:true}});
assert.equal(repeated.status,'OK');
assert.equal(repeated.truncated,false);
assert.ok(repeated.comparison.trials.every(t=>t.catalogReview?.checked===8&&t.catalogReview.feasible===2));
assert.equal(repeated.solves,2+repeated.comparison.trials.reduce((sum,t)=>sum+t.solves,0));
const edited=structuredClone(r);
edited.catalogReview.checked--;
assert.throws(()=>designReport(edited),{code:'DESIGN_RESULT_CHANGED'});
for(const maxTrials of [1,3,6]){
 const q=structuredClone(request);
 Object.assign(q.settings,{maxTrials,refineNearby:true});
 const input=structuredClone(q);
 const a=runDesign(q);
 assert.deepEqual(q,input);
 assert.equal(a.truncated,true);
 assert.equal(a.catalogReview.scope,'nearby');
 assert.equal(a.stop,'CATALOG_NEARBY');
 assert.ok(a.catalogReview.checked<=maxTrials);
 assert.equal(a.catalogReview.checked,a.catalogReview.total);
 assert.equal(a.catalogReview.domain.length,1);
 for(const [k,values] of Object.entries(a.catalogReview.domain[0].catalog))
   assert.ok(values.every(v=>q.catalog.beam[k].includes(v)));
 assert.ok(designReport(a).pages.join('').includes('허용 규격 중 일부'));
}
{
 const q=demoRequest();
 assert.throws(()=>runDesign({...q,settings:{...q.settings,refineNearby:'yes'}}),{code:'DESIGN_POLICY_INVALID'});
 assert.throws(()=>runDesign({...q,settings:{mode:'evaluate',refineNearby:true}}),{code:'DESIGN_COMPARISON_SCOPE'});
 q.settings.refineNearby=true;
 const a=runDesign(q),c=a.catalogReview;
 assert.equal(c.scope,'nearby');
 assert.equal(c.enumerated,true);
 assert.equal(c.groups.length,2);
 assert.ok(c.checked>1&&c.checked<=q.settings.maxTrials);
 assert.equal(a.after.rows.filter(r=>r.spec.kind==='column').every(r=>r.spec.top===r.spec.bottom),true);
 assert.equal(a.proof,runDesign(structuredClone(q)).proof);
}
console.log('Finite catalog, reanalysis, report and saved copy passed');
