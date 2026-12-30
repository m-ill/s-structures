import assert from 'node:assert/strict';
import {evaluateSection,runDesign,verifyDesign,DESIGN_VERSION as version} from '../../src/design/engine/index.js';
import {prepareSectionScreen} from '../../src/design/engine/sectionScreen.js';
import {dimensions,depths} from '../../src/design/engine/sectionLayout.js';
import {deepCases,deepLoadShape} from '../../src/design/engine/deepActions.js';
import {deepShear} from '../../src/design/engine/deepShear.js';
import {proposedModel,verifyProposal} from '../../src/design/engine/proposedModel.js';
import {reviewRequest} from '../../src/design/engine/stored.js';
import {beam,declaration,loadCuts,nativeRequest,compareNative,close} from './design42-deep42-reference.mjs';

const uniform=loadCuts({w:60}),cant=loadCuts({w:60,cant:true});
const cdecl={...declaration,load:'cantilever-uniform'};
const mid={...declaration,load:'midpoint',loadMm:200};
const section=(s={},demands=uniform,deepBeam=declaration)=>evaluateSection({...beam,deepBeam,...s},demands);
const get=(v,id='rc-shear-y')=>v.checks.find(c=>c.id===id);
const check=(...args)=>get(section(...args));
const failed=(r,reason)=>{assert.equal(r.status,'NG');assert(r.deepBeam.failed.includes('DEEP_'+reason),reason);};
const missing=(r,reason)=>{assert.equal(r.status,'NOT_CHECKED');assert.equal(r.reason,'DEEP_'+reason);};

let native=0;
for(const axis of ['y','z'])for(const load of ['uniform','cantilever-uniform','point','midpoint'])
 for(const negative of [false,true]){
  const q=nativeRequest(axis,load,negative),saved=structuredClone(q),r=runDesign(q);
  assert.deepEqual(q,saved);
  verifyDesign(JSON.parse(JSON.stringify(r)),q);
  assert.equal(r.designTransferAllowed,false);
  assert.equal(r.status,'OK');
  const row=r.after.rows[0],c=get(row,'rc-shear-'+axis);
  compareNative(c,row.spec.fc);
  if(axis==='y'&&load==='uniform'&&negative){
   const model=proposedModel(q,r);
   verifyProposal(model,q,r);
   const reopened=reviewRequest(model);
   assert.deepEqual(reopened.members,q.members);
   assert.equal(runDesign(reopened).status,'OK');
   assert.notEqual(model.designDetails.reinforcement[0].shearScope,'ordinary-prismatic-no-opening');
  }
  native++;
 }

{
 const q=nativeRequest('y','midpoint');
 q.analysis.selfWeight='add';
 missing(get(runDesign(q).after.rows[0]),'MIXED_LOAD_MODEL_REQUIRED');
 const f=nativeRequest('y','uniform',true);
 delete f.members[0].deepBeam.loadedFace;
 missing(get(runDesign(f).after.rows[0]),'LOAD_SHAPE_REQUIRED');
 for(const bad of [{anchor:true},{loadedFace:'auto'},{web:'unknown'},{supportMm:NaN},{loadMm:10},
  {axis:'x'},{developmentMm:0},{supportMm:2500},{approved:true}]){
  const input=nativeRequest('y','uniform');
  Object.assign(input.members[0].deepBeam,bad);
  assert.throws(()=>runDesign(input),e=>['DESIGN_DEEP_INVALID','DESIGN_DEEP_SPAN'].includes(e.code));
 }
 assert.equal(deepLoadShape({L:1,spanLoads:[{type:'distributed-linear'}]}),'other');
 assert.equal(deepLoadShape({L:1,spanLoads:[{type:'udl',shape:'asc',q:[0,-5,0]}]}),'other');
}

// Geometry alone triggers diagnostics, not a fictitious strength.
{
 const s={...beam,clearLength:2.4,length:4,h:600};
 const f=loadCuts({L:4,w:60}),r=get(evaluateSection(s,f));
 missing(r,'LOAD_PATH_REQUIRED');
 assert.equal(r.capacity,null);
 assert.equal(r.deepBeam.trigger,'clear-span');
 assert.equal(r.deepBeam.stm,null);
 assert.equal(get(evaluateSection({...s,clearLength:2.400001},f)).deepBeam,undefined);
 const un=get(evaluateSection({...beam,b:800},uniform),'rc-shear-z');
 assert.equal(un.reason,'DEEP_AXIS_UNLOADED');
 assert.equal(un.deepBeam.inactive,true);
 const short=get(evaluateSection({...s,kind:'column'},f));
 missing(short,'MEMBER_REQUIRES_SEPARATE_RULE');
 const high=check({fc:90});
 close(high.deepBeam.phiLimitKN,.625*8.4*400*high.deepBeam.depthMm/1000);
 assert.equal(high.deepBeam.stm.betaS,.60);
}
{
 const load={...declaration,load:'point',loadMm:150};
 const zone=(x)=>get(section({length:6},loadCuts({P:120,L:6,a:x}),load),'rc-deep-zone-y');
 const inside=zone(1.7);
 assert(inside.deepBeam.unresolved.includes('DEEP_ZONE_TRANSFER_REQUIRED'));
 assert.equal(inside.deepBeam.trigger,'point-zone');
 assert.equal(zone(1.70001),undefined);
 assert(get(evaluateSection({...beam,length:6},loadCuts({P:120,L:6,a:.5})),'rc-deep-zone-y'));
}

// A propped end, a mixed load or a synthetic change to one cut must
// never be repurposed as a simple two-bearing mechanism.
{
 const point=loadCuts({P:320,L:2,a:1,R:100});
 missing(check({length:2},point,mid),'END_MOMENT_UNSUPPORTED');
 const mixed=loadCuts({P:1,w:100});
 missing(check({},mixed,{...mid,loadMm:1600}),'MIXED_LOAD_MODEL_REQUIRED');
 missing(check({},uniform.filter((_,i)=>i%2===0)),'CUTS_REQUIRED');
 missing(check({},uniform.map((r,i)=>i===1?{...r,Mz:r.Mz+1}:r)),'EQUILIBRIUM_REQUIRED');
 missing(check({},uniform.map(r=>({...r,N:10}))),'MULTIAXIAL_ACTIONS');
 missing(check({},uniform.map(r=>({...r,T:.01}))),'MULTIAXIAL_ACTIONS');
 missing(check({},uniform.map(r=>({...r,Vz:1}))),'MULTIAXIAL_ACTIONS');
 missing(check({},cant.map((r,i)=>i===4?{...r,Mz:1}:r),cdecl),'END_MOMENT_UNSUPPORTED');
 missing(check({},loadCuts({P:125,a:.18}),{...mid,load:'point'}),'PLATES_OVERLAP');
 missing(check({},loadCuts({P:125,a:.8}),mid),'LOAD_SHAPE_REQUIRED');
 const away={...beam,deepBeam:declaration},g=dimensions(away),d=depths(away,g.inset);
 const cases=deepCases(away,uniform).cases,errors=[];
 deepShear(away,{...g,main:{areaMm2:NaN}},cases,g.inset,d,90,c=>errors.push(c));
 assert.equal(errors.length,2);
 for(const error of errors)missing(error,'NONFINITE');
}

{
 const r=check({},cant,cdecl),t=r.deepBeam.stm;
 close(t.armMm,1350);close(t.faceArmMm,1250);close(t.tipAvailableMm,800);
 close(t.tieKN*t.leverMm/1000,187.5+150*.1);
 const reverse=cant.map(r=>({...r,Vy:-r.Vy,Mz:-r.Mz}));
 const flipped=check({top:5,bottom:4},reverse,{...cdecl,loadedFace:'negative'}).deepBeam.stm;
 assert.equal(flipped.tieBars,4);assert.equal(flipped.tieFace,'negative');
 const down=check({top:5,bottom:4},cant,cdecl).deepBeam.stm;
 assert.equal(down.tieBars,5);assert.equal(down.tieFace,'positive');
 const f=check({},loadCuts({w:5000}));
 for(const reason of ['SHEAR_BOUND_EXCEEDED','TIE_CAPACITY','STRUT_CAPACITY','NODE_CAPACITY'])failed(f,reason);
 failed(check({top:2,bottom:2,diameter:10}),'MINIMUM_FLEXURE');
}
{
 const {developmentMm,...absent}=declaration;
 missing(check({},uniform,absent),'DEVELOPMENT_REQUIRED');
 failed(check({},uniform,{...declaration,developmentMm:240}),'DEVELOPMENT_SHORT');
 const unresolved=section({side:0},uniform,absent);
 assert.equal(unresolved.status,'NG');assert(unresolved.incomplete);
 failed(get(unresolved),'HORIZONTAL_AREA');
 assert(unresolved.problems.some(p=>p.reason==='DEEP_DEVELOPMENT_REQUIRED'));
 failed(check({spacing:180}),'VERTICAL_SPACING');
 failed(check({spacing:155,tie:10}),'VERTICAL_AREA');
 failed(check({side:2}),'HORIZONTAL_SPACING');
 failed(check({fy:600}),'HORIZONTAL_GRADE');
 const alt={...declaration,web:'crossing'};
 missing(check({fc:50},uniform,alt),'CROSSING_VERIFICATION_REQUIRED');
 const dense=check({spacing:75},uniform,alt);
 assert.equal(dense.status,'OK');assert(dense.deepBeam.stm.crossing>=.003);
 const small=check({length:1.6},loadCuts({L:1.6,w:20}),alt);
 failed(small,'CROSSING_ANGLE');failed(small,'CROSSING_PITCH');
 assert.equal(small.deepBeam.stm.betaS,.60);
 const hot={fy:600,spacing:75};
 failed(check(hot,uniform,alt),'HIGH_STRENGTH_CONFINEMENT');
 const conf=check(hot,uniform,{...alt,anchor:'matching-hoops'});
 assert.equal(conf.status,'OK');
 const t=conf.deepBeam.stm;
 close(t.Ktr,40*253.4/(85*7));
 close(t.confinement,Math.min((t.cMm+t.Ktr)/19.1,2.5));
 assert.equal(t.topBar,false);
 close(t.requiredMm,Math.max(300,.9*19.1*600*.8/(Math.sqrt(30)*t.confinement)));
}
{
 const q=nativeRequest('y','uniform');
 q.seed.spacing=175;
 q.settings={...q.settings,mode:'reinforcement',goal:'steel',maxTrials:4};
 q.catalog={beam:{spacing:[75,90,125,175]}};
 q.members[0].locks=['top','bottom','side','tie','diameter','cover'];
 const r=runDesign(q);
 verifyDesign(r,q);
 assert.equal(get(r.before.rows[0]).status,'NG');assert.equal(get(r.after.rows[0]).status,'OK');
 assert.equal(r.status,'OK');assert.deepEqual(r.changed,['B']);
 const copy=structuredClone(uniform),screen=prepareSectionScreen(copy);
 const good={...beam,deepBeam:declaration};
 assert(screen(good).feasible);
 copy[0].Vy=999;
 assert(screen(good).feasible);
 assert(!screen({...good,spacing:200}).feasible);
 const spec={...beam,id:'B',demands:uniform,comboIds:['U']};
 const fixed={version,actionScope:'strength-cuts-mm-m-kN-MPa',settings:{mode:'evaluate'},
  schedule:[spec],members:[{id:'B',deepBeam:declaration}]};
 const alternative=runDesign(fixed);
 assert.equal(alternative.status,'NOT_CHECKED');
 assert.equal(get(alternative.after.rows[0]).deepBeam.source,'declared-actions');
}
console.log(JSON.stringify({suite:'deep42',native,ok:true}));
