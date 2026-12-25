// Check a simultaneous action vector without interchanging member axes,
// combination IDs or the elastic demand and the plastic mechanism.
import assert from 'node:assert/strict';
import {createKdsSectionEvaluator} from '../../src/design/rc/kdsStrength.js';
import {evaluateProvidedKdsShear} from '../../src/design/rc/kdsShear.js';
import {kdsTorsionThreshold} from '../../src/design/rc/kdsTorsion.js';
import {sectionProbe,seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';

export function checkConcurrentSections(origin){
 const evaluate=createKdsSectionEvaluator(),probe=sectionProbe();
 const sections=seismicMembers(origin);
 return (model,member,combo,s,x,side,f,observeSection)=>{
  const m=sections.get(member),{N,Vy,Vz,Tq:T,My,Mz}=f;
  assert.ok(m&&combo?.type==='strength'&&s.member.id===member);
  assert.ok([x,N,Vy,Vz,T,My,Mz].every(Number.isFinite)&&x>=-1e-10&&x<=s.length+1e-10);
  const signed={N,Vy,Vz,T,My,Mz,x,side,signConvention:'solver-native'};
  const section=evaluate(s.geometry,s.bars,s.mat,signed);
  if(observeSection)observeSection(section);
  const torsion=kdsTorsionThreshold({...s.geometry,fck:s.mat.fc,lambda:1,N,T});
  let y,w,basis;
  if(m.column){
   // Reserve only the outer two legs and set Vc=0. The plastic mechanism
   // check remains a separate demand, not the elastic force at this cut.
   const sec=probe(m,N);
   [y,w]=['X','Y'].map((dir,j)=>{
    const {perimeter:g}=jointShearTrial(m,dir,combo,f,sec[dir],null);
    assert.ok(g.capacity>0&&g.spacingRatio<=1&&m.tie.legs===2);
    const ratio=Math.abs(j?Vz:Vy)/g.capacity;
    return {ratio,status:ratio<=1?'OK':'NG'};
   });
   basis='COLUMN_TWO_LEGS_VC_ZERO';
  }else{
   const shear=evaluateProvidedKdsShear(model,s.member,s.details,[signed],undefined,{clearLength:m.clear});
   y=shear['rc-shear-y'];w=shear['rc-shear-z'];basis='ORDINARY_CLEAR_LENGTH';
  }
  const checks=[section,torsion,y,w];
  assert.ok(checks.every(c=>Number.isFinite(c?.ratio)));
  return {section:section.ratio,torsion:torsion.ratio,shearY:y.ratio,shearZ:w.ratio,basis,
   met:checks.every(c=>c.status==='OK'&&c.ratio<=1)};
 };
}
