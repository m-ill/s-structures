import assert from 'node:assert/strict';
import {evaluateKdsSection,createKdsSectionEvaluator,kdsStrengthPhi} from '../../src/design/rc/kdsStrength.js';
import {columnStrainQualified,evaluateSection} from '../../src/design/engine/section.js';
import {runDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {grades,uniaxial,biaxial} from './design42-strain42-reference.mjs';
import {axialCases} from './design42-strain42-axial.mjs';

const close=(a,b,eps=1e-7)=>assert.ok(Math.abs(a-b)<=eps*Math.max(1,Math.abs(b)),a+' vs '+b);
const strainError='MINIMUM_TENSION_STRAIN_NOT_SATISFIED';
const cached=createKdsSectionEvaluator({reuseSaturatedCompression:true});
const cases={uniaxial:0,biaxial:0,multiple:0};
cases.asymmetricAxial=axialCases();
function check(type,ref,grade,delta){
 const {section,bars,material,demand,phi,expected,et,c}=ref;
 const args=[section,bars,material,demand];
 const r=evaluateKdsSection(...args);
 assert.deepEqual(cached(...args),r);
 assert.equal(r.designTransferAllowed,false);
 assert.equal(r.minStrain,grade[2]);
 assert.equal(r.strainBoundary.resolved,true);
 assert.equal(r.strainBoundary.equal,delta===0);
 close(r.minimumTensionStrain,et,2e-15);
 close(r.strainAxis.c,c,2e-13);
 close(r.ratio,.45);
 close(r.phi,phi);
 for(const k of ['N','My','Mz'])close(r.nominal[k],expected[k],3e-7);
 close(r.nominal.N*r.phi,demand.N);
 close(Math.hypot(r.nominal.My,r.nominal.Mz)*r.phi,r.capacity);
 const required=-demand.N<material.fc*section.B*section.H*100;
 assert.equal(r.ductilityRequired,required);
 const fail=required&&delta<0;
 assert.equal(r.status,fail?'NG':'OK');
 assert.equal(r.reason,fail?strainError:null);
 if(type==='multiple'){
  assert.ok(r.rayRecovery.verified>=2);
  close(r.rayRecovery.minStrainPoint.c,c);
 }
 cases[type]++;
}
for(const grade of grades){
 const [fy,ey,min,limit]=grade,phi=e=>kdsStrengthPhi(e,fy,200000);
 assert.equal(phi(-.003),.65);
 assert.equal(phi(ey),.65);
 close(phi((ey+limit)/2),.75,1e-13);
 close(phi(min),.65+.2*(min-ey)/(limit-ey),1e-13);
 close(phi(limit),.85,1e-13);
 assert.equal(phi(limit+.002),.85);
 for(const delta of [-1e-12,0,1e-12]){
  for(const Pu of [0,100,500,1000])check('uniaxial',uniaxial(grade,delta,Pu),grade,delta);
  check('multiple',uniaxial(grade,delta,200,true),grade,delta);
  for(const sy of [-1,1])for(const sz of [-1,1])check('biaxial',biaxial(grade,delta,sy,sz),grade,delta);
 }
}

// The same layout, same role, same force tuple can be evaluated under
// different policies and different sets of factored actions. Share one cache.
const s={kind:'column',b:550,h:620,fc:35,fy:600,fyt:500,cover:50,aggregate:20,tolerance:5,
 diameter:25,top:4,bottom:4,side:3,tie:13,spacing:135,length:3.5};
const low={comboId:'UL',x:.5,side:'point',N:-800,Vy:45,Vz:15,T:0,My:60,Mz:115};
const high={...low,comboId:'UH',N:-1700,My:0,Mz:0};
const limit=1193.5,edge={...low,N:-limit};
const context={},combined={context,columnStrain:'combined',initialColumnQualified:true};
const pm=r=>r.checks.find(k=>k.id==='rc-section-strength');
const call=(rows,options=combined,spec=s)=>{
 const r=evaluateSection(spec,rows,options),a=r.strainAudit;
 assert.equal(a.checked+a.axial+a.unresolved,rows.length*2);
 assert.equal(a.checked,a.required+a.reference);
 assert.equal(a.limitKN,limit);
 assert.equal(r.designTransferAllowed,false);
 assert.deepEqual(JSON.parse(JSON.stringify(a)),a);
 return r;
};
assert.equal(columnStrainQualified(s,[low]),false);
assert.equal(columnStrainQualified(s,[edge]),true);
assert.equal(columnStrainQualified(s,[low,{...high,comboType:'service'}]),false);
assert.equal(columnStrainQualified({...s,kind:'beam'},[high]),false);
assert.equal(columnStrainQualified(s,[]),false);
for(const step of [-1e-8,0,1e-8]){
 const row={...edge,N:-limit-step},r=call([row],{context});
 assert.equal(r.strainAudit.qualified,step>=0);
 assert.equal(pm(r).ductilityRequired,step<0);
 assert.equal(pm(r).status,step<0?'NG':'OK');
}
const prior=call([low,high],{context}),next=call([low,high]);
assert.equal(pm(prior).reason,strainError);
assert.equal(pm(prior).forceRatio<1,true);
assert.equal(prior.strainAudit.failed,2);
assert.equal(next.status,'OK');
assert.equal(next.strainAudit.axial,2);
assert.equal(next.strainAudit.reference,2);
assert.equal(next.strainAudit.formerFailures,2);
const witness=next.strainAudit.governingFormer;
assert.equal(witness.reason,'COMBINED_COLUMN_PM');
assert.equal(witness.at.comboId,low.comboId);
assert.equal(witness.at.state,prior.strainAudit.governing.at.state);
assert.equal(witness.tensionStrain,prior.strainAudit.governing.tensionStrain);
assert.equal(witness.forceCapacity,prior.strainAudit.governing.forceCapacity);
close(witness.nominal.N*witness.phi,low.N);
assert.deepEqual(call([low,high],{context,columnStrain:'conservative'}),prior);
assert.deepEqual(call([low,high],{...combined,context:{}}),next);
assert.equal(call([low,high],{context,columnStrain:'combined'}).strainAudit.failed,2);
assert.equal(call([low,high],{context,columnStrain:'combined'}, {...s,initialColumnQualified:true}).strainAudit.failed,0);
assert.equal(call([low,high],{...combined,initialColumnQualified:false}, {...s,initialColumnQualified:true}).strainAudit.failed,2);
assert.equal(call([low]).strainAudit.failed,2);
assert.equal(call([low,high],{...combined,initialColumnQualified:false}).strainAudit.failed,2);
assert.equal(call([low,high],combined,{...s,initialColumnQualified:false}).strainAudit.failed,2);
assert.equal(call([low,high],combined,{...s,kind:'beam'}).strainAudit.failed,2);
assert.equal(call([low,{...high,comboType:'service'}]).strainAudit.failed,2);
const noise=1e-7*limit;
assert.equal(next.strainAudit.axialNoiseKN,noise);
for(const N of [0,-1e-14,-1e-8,1e-8,-noise,noise,noise*1.01,25]){
 const r=call([{...low,N},high]);
 assert.equal(r.strainAudit.failed,2);
 assert.equal(pm(r).reason,strainError);
 assert.equal(r.strainAudit.governing.at.N,N);
}
const borderline=call([{...low,N:-1.01*noise},high]).strainAudit;
assert.equal(borderline.formerFailures,2);
assert.equal(borderline.governingFormer.at.N,-1.01*noise);
const over=call([{...low,My:6000,Mz:11500},high]);
assert.equal(pm(over).status,'NG');
assert.equal(pm(over).reason,'SECTION_CAPACITY_EXCEEDED');
assert.equal(over.strainAudit.formerFailures,2);
const cap=call([{...low,N:-1e6},high]);
assert.equal(pm(cap).reason,'TIED_AXIAL_CAP_EXCEEDED');
assert.equal(cap.strainAudit.unresolved,2);
assert.equal(cap.strainAudit.checked,0);

// Fixed-action schedule checks use the same policy and never certify a frame.
const schedule=[{...s,id:'C',demands:[low,high],comboIds:['UL','UH']}];
const trial=columnStrain=>runDesign({version:DESIGN_VERSION,actionScope:'strength-cuts-mm-m-kN-MPa',
 schedule,settings:{mode:'evaluate',...columnStrain}});
for(const [settings,status] of [[{},'NG'],[{columnStrain:'combined'},'OK']]){
 const r=trial(settings);
 assert.equal(r.status,status==='OK'?'NOT_CHECKED':'NG');
 assert.equal(r.after.rows[0].status,status);
 assert.ok(r.missing.includes('FRAME_REANALYSIS_REQUIRED'));
 assert.equal(r.after.rows[0].strainAudit.combined,status==='OK');
 assert.equal(r.designTransferAllowed,false);
}
assert.throws(()=>trial({columnStrain:'automatic'}),{code:'DESIGN_COLUMN_POLICY'});
console.log(JSON.stringify({suite:'kds-minimum-strain',ok:true,cases,grades:grades.length}));
