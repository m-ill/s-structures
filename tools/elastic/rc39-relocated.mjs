// C39, 40 MPa. Independent action and strength replay for the first
// hoop study. The bar shifts are not changes to the reference Book.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {trial39,C39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
import {sectionMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {rc34JointBounds} from '../../src/design/rc31/rc34SeismicJoint.js';
import {recordRatio,sectionTotals,sectionsAt} from '../../src/design/rc31/rc37Strength.js';
import {createKdsSectionEvaluator} from '../../src/design/rc/kdsStrength.js';
import {kdsFlexuralMinimum} from '../../src/design/rc/kdsDetailing.js';
import {beamHoop39} from '../../src/design/rc39/anchor.js';
import {geometry39,reserve39,resistance39} from '../../src/design/rc39/bounds.js';
import {validateModel} from '../../src/core/model.js';
const {abs,sign,max,min,PI}=Math;
const shifts=[0,5.8,4.5],errors=[.2,.5,.5];
const nominal=[.09,.07,.07];
const close=(a,b)=>assert(abs(a-b)<1e-7, [a,b].join(' vs '));

function shiftedModel(){
 const model=trial39();
 assert.equal(frameHash(model),C39);
 let count=0;
 for(const r of model.designDetails.reinforcement){
  const id=r.memberId;
  if(id[0]==='C'){
   // Scalar upper bound for the shaft only. Separate elevation checks.
   r.stirrups.spacing=nominal[Number(id[1])-1];
  }else{
   const i=Number(id[2])-1;
   for(const b of r.bars)if(abs(b.y)>.25){
    close(b.diameter,.0127);
    b.y=sign(b.y)*Math.round((abs(b.y)*1000-shifts[i])*100)/100000;
    if(i>0)count++;
   }
  }
 }
 assert.equal(count,56);
 assert(validateModel(model).ok);
 return model;
}

// If a D13 were tensile, c could not exceed the largest near-face
// depth. At that depth the other near bar has at most 2e relative
// shift. Minimise every other bar's stress independently and omit the
// displaced concrete deduction. Negative force excludes that case at N=0.
function nearRow(m,g,side,e){
 const c=g.x0+e;
 const bars=m.bars.map(b=>({x:(m.H/2+side*b.y)*1000,A:b.area*1e6})).sort((a,b)=>a.x-b.x);
 const force=bars.slice(2).reduce((s,b)=>{
  const shift=b.A<150?e:5;
  return s+b.A*min(500,max(-400,660*((b.x-shift)/c-1)));
 },0);
 close(bars[1].x,g.x0);
 close(bars[0].A,126.7);close(bars[1].A,126.7);
 assert(c<bars[2].x-5);
 return (27.2*1000*m.B*c+126.7*660*2*e/c-force)/1000;
}
export function beamBounds(m){
 const g=geometry39(m,m.axis),i=Number(m.id[2])-1;
 const old=beamHoop39(m.axis,i+1),h=old.h-2*shifts[i];
 // Only the second and third storeys shift. There Wc equals Ws.
 const Aoh=old.Aoh-2*old.w*shifts[i],ph=old.ph-4*shifts[i];
 close(Aoh,(old.w-(m.axis==='X'&&i===0?6.4:0))*h-(4-PI)*old.R**2);
 const S=Aoh-5*ph,p=ph+10*PI;
 const test=error=>max(...g.faces.map(f=>nearRow(m,f,f.sign,error)));
 const threshold=test(errors[i]);
 assert(threshold<0&&S>0&&ph>0);
 return {...g,Aoh,ph,S,p,threshold,unrestricted:test(5),counterexample:test(1)};
}
export function relocated39(){
 const model=shiftedModel(),source=frameHash(model);
 const members=sectionMembers(model,'D16'),probe=sectionProbe(),check=createKdsSectionEvaluator();
 const geometry=new Map(),groups=[],previous=sectionMembers(trial39(),'D16');
 for(const m of members.values()){
  if(m.column){
   const original=previous.get(m.id);
   assert.deepEqual(m.bars,original.bars);
   assert(m.tie.spacing<=original.tie.spacing);
   for(const axis of m.axes)geometry.set(m.id+'|'+axis,geometry39(original,axis));
  }else{
   const g=beamBounds(m),cap=probe(m,0)[m.axis];
   geometry.set(m.id,g);
   const minimum=kdsFlexuralMinimum({B:m.B,H:m.H,fck:m.fc,lambda:1,designMomentCapacity:cap.minDesign});
   assert.equal(minimum.status,'OK');
   if(!groups.some(r=>r.id.slice(0,3)===m.id.slice(0,3))){
    groups.push({id:m.id,threshold:g.threshold,at1:g.counterexample,at5:g.unrestricted,
     d:g.d,S:g.S,p:g.p,minimum:minimum.ratio,phiMn:cap.minDesign});
   }
  }
 }
 const routes={direct:sectionTotals(),sway:sectionTotals()},seen=new Set();
 const frame=frameScope(model,source,{observe:({method,c,state,rows,sections,a,isBase})=>{
  const totals=routes[method],lookup=new Map(),key=method+'/'+c.comboId+'/'+c.offset;
  assert(!seen.has(key));seen.add(key);
  for(const r of rows){
   const id=r.member,m=members.get(id),v=state.end.get(id);
   const f={N:-v[0],Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:-v[3]};
   const where={id,method,combo:c.comboId,e:c.offset};
   close((m.column?0:a.loads.udl.get(id))*r.length-v[1],v[7]);close(-v[3],v[9]);
   const sec=probe(m,m.column?f.N:0);
   for(const axis of m.axes){
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],null);
    // Keep the adverse C39 shaft pitch bound of 100 mm for the
    // unchanged column reinforcement. Panel shear uses that Ve envelope.
    const g=geometry.get(m.column?id+'|'+axis:id);
    const b=reserve39(g,{...t,clear:m.clear},m.column?-f.N:0,f.Tq);
    lookup.set(id+'|'+axis,{cases:[{...t,Ve:b.Ve}]});
    if(m.column){
     recordRatio(totals.columnShear,b.ratio,where);
     continue;
    }
    const full=resistance39({...g,s:g.st},b.Ve,f.Tq,g.d);
    recordRatio(totals.beamShear,b.ratio,where);
    recordRatio(totals.torsion,t.torsion.ratio,where);
    recordRatio(totals.sensitivity,full.ratio,where);
   }
   sectionsAt(r,sections.get(id),check,totals,where,isBase);
  }
  const panels=rc34JointBounds(model,members,lookup);
  assert.equal(panels.length,36);
  for(const {node,axis,panel,relation}of panels){
   const at={node,axis,method,combo:c.comboId,e:c.offset};
   recordRatio(totals.panel,panel.ratio,at);
   recordRatio(totals.hierarchy,relation.ratio,at);
  }
 }});
 assert.equal(seen.size,200);
 const counts=[frame.direct,frame.sway].map(v=>[v.basic.over,v.all.over,v.all.intervals,v.all.endOver,v.all.faceOver,v.all.over5]);
 assert.deepEqual(counts,[[686,3796,6302,0,0,0],[432,2636,3770,0,0,0]]);
 const peak=k=>max(...Object.values(routes).map(v=>v[k].ratio));
 const total=(k,name='count')=>Object.values(routes).reduce((n,v)=>n+v[k][name],0);
 const keys=['sections','columns','beams','atFaces','critical','nonzero','beamShear','columnShear',
  'sensitivity','torsion','panel','hierarchy'];
 const checks=Object.fromEntries(keys.map(k=>[k,{rows:total(k),ratio:peak(k),over:total(k,'over')}]));
 assert.deepEqual([total('sections'),total('beamShear'),total('columnShear'),total('panel')],
  [66224,4200,7200,7200]);
 assert.equal(total('sections','failures'),0);
 assert(keys.every(k=>total(k,'over')===0));
 assert.equal(source,'bb1792c378bdbaa1c1fc85971344d1dca3e2eaf15a808a53204cba9b9bdb8aed');
 return {basis:C39,source,shifts,errors,groups,counts,checks,adopted:false,fabricationApproved:false,
  sourceRowsReclassified:0,designTransferAllowed:false,status:'REVIEW_REQUIRED',
  groundVerified:false,engineeringQualification:'NOT_ESTABLISHED'};
}
if(import.meta.main){
 const [mode,...rest]=process.argv.slice(2);
 assert(!rest.length&&(!mode||mode==='--check'));
 const report=JSON.stringify(relocated39(),(_k,v)=>{
  if(typeof v!=='number')return v;
  assert(Number.isFinite(v));
  return Number(v.toFixed(6));
 });
 if(mode)assert.equal(report,readFileSync(new URL('../../verification/evidence/rc39/relocated.json',import.meta.url),'utf8').trim());
 console.log(report);
}
