// Evaluate actual concurrent actions at each maximum of |M2|-1.4|M1|.
// These locations are not necessarily the strength-governing positions.
import {memberForceFromRecovery} from '../../solver/memberForceField.js';
import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {evaluateProvidedKdsShear} from '../rc/kdsShear.js';
import {kdsTorsionThreshold} from '../rc/kdsTorsion.js';
import {caseSection} from './rc34Magnification.js';

function need(ok){if(!ok)throw Error('RC34_STATION_SOURCE');}

export function recoveryFor(model,set){
 return Object.fromEntries(model.members.map(({id})=>[id,set.memberResults[id].forceRecoveryInput]));
}

// For the compressed columns, use both physical clear height and the
// minimum no-concrete outer-hoop capacity among 18 seismic shear checks.
// The ordinary deep-beam gate is not a column design procedure.
export function perimeterShear(joints,id,Vy,Vz){
 const checks=['X','Y'].map((axis,i)=>{
  const rows=joints.members.filter(v=>v.member===id&&v.column&&v.axis===axis);
  need(rows.length===1&&rows[0].perimeterMinCapacity>0&&rows[0].cases===18);
  const r=rows[0],ratio=Math.abs(i?Vz:Vy)/r.perimeterMinCapacity;
  const met=ratio<=1&&r.perimeterMaxPitchRatio<=1;
  return {ratio,clear:r.clear,status:met?'OK':'NG',reason:met?null:'COLUMN_OUTER_HOOP_LIMIT'};
 });
 need(checks[0].clear===checks[1].clear);
 return checks;
}

export function intervalActions(model,run,input,joints){
 const rows=[],cases=new Set(),evaluate=createKdsSectionEvaluator();
 const sections=new Map(model.members.map(m=>[m.id,caseSection(model,m)]));
 const column=sections.get('C100').geometry.B;
 const loads=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 for(const {comboId,entityId:memberId,checkId,status,moments} of run.rows){
  if(!loads.has(comboId)||checkId!=='rc-stability'||status!=='NG')continue;
  const s=sections.get(memberId),r=input[comboId][memberId];
  need(s&&r?.version==='member-force-recovery-v3-piecewise'&&Math.abs(s.length-r.L)<1e-10);
  const key=comboId+'|'+memberId,beam=memberId.startsWith('B');
  const panelHeight=id=>Math.max(0,...model.members.filter(v=>v.id.startsWith('B')&&[v.n1,v.n2].includes(id))
   .map(v=>sections.get(v.id).geometry.H));
  const clearLength=beam?s.length-column:s.length-(panelHeight(s.member.n1)+panelHeight(s.member.n2))/2;
  need(!cases.has(key));
  cases.add(key);
  for(const {axis,diagnostic} of moments){
   for(const [i,z] of diagnostic.intervals.entries()){
    const {x,side}=z;
    const force=memberForceFromRecovery(r,x,side),{N,Vy,Vz,Tq:T,My,Mz}=force;
    need([N,Vy,Vz,T,My,Mz].every(Number.isFinite)&&Math.abs(force[axis]-z.secondOrder)<=1e-8&&
     z.maxExcess>0&&x>=z.start&&x<=z.end);
    const demand={N,Vy,Vz,T,My,Mz,x,side,signConvention:'solver-native'};
    const sec=evaluate(s.geometry,s.bars,s.mat,demand);
    const torsion=kdsTorsionThreshold({...s.geometry,fck:s.mat.fc,lambda:1,N,T});
    let y,w;
    const perimeter=!beam&&!!joints;
    if(perimeter){
     [y,w]=perimeterShear(joints,memberId,Vy,Vz);
     need(Math.abs(y.clear-clearLength)<1e-9);
    }else{
     const shear=evaluateProvidedKdsShear(model,s.member,s.details,[demand],undefined,{clearLength});
     y=shear['rc-shear-y'];w=shear['rc-shear-z'];
    }
    const combined=[sec,torsion,y,w],valid=combined.every(c=>Number.isFinite(c?.ratio));
    const met=valid&&combined.every(c=>c.status==='OK'&&c.ratio<=1);
    rows.push({comboId,memberId,axis,index:i+1,start:z.start,end:z.end,firstZeroX:z.firstZeroX,
     firstMoment:z.firstOrder,secondMoment:z.secondOrder,excess:z.maxExcess,
     ...demand,clearLength,shearBasis:perimeter?'COLUMN_TWO_LEGS_VC_ZERO':'ORDINARY_CLEAR_LENGTH',
     section:sec.ratio??null,torsion:torsion.ratio??null,
     shearY:y?.ratio??null,shearZ:w?.ratio??null,met,
     reasons:combined.filter(c=>c?.status!=='OK').map(c=>c?.reason||'NOT_CHECKED').join('|')});
   }
  }
 }
 need(cases.size===run.stability.memberCases&&rows.length===run.stability.intervals&&rows.length>0);
 const peak=k=>Math.max(...rows.map(r=>r[k]??0));
 const computed=rows.filter(r=>['section','shearY','shearZ','torsion'].every(k=>Number.isFinite(r[k]))).length;
 return {rows,sourceHash:run.sourceHash,methodReviewRequired:true,designTransferAllowed:false,
  summary:{cases:cases.size,stations:rows.length,computed,met:rows.filter(r=>r.met).length,
   spanReview:rows.filter(r=>r.reasons.includes('DEEP_MEMBER')).length,section:peak('section'),
   shear:Math.max(peak('shearY'),peak('shearZ')),torsion:peak('torsion')}};
}
