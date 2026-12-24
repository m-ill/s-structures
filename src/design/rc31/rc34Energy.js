import {endMoment} from './rc34EndMoment.js';
import {matMul} from '../../solver/linear3dElement.js';
import {localCompressionGeometricStiffness12} from '../../solver/geometricStiffness.js';
import {constrainedFrame} from './rc34Redistribution.js';

function need(ok){if(!ok)throw Error('RC34_ENERGY_INPUT');}
const matrix=n=>Array.from({length:n},()=>new Float64Array(n));

// For K positive definite and G positive semidefinite, a K - G is
// positive definite iff a > lambda_max in G u = lambda K u. Bisection
// avoids relying on the overlap of an initial vector with a sway mode.
export function energyIndex(K,G){
 const n=K.length,L=matrix(n);
 need(n>0&&G.length===n);
 for(const m of [K,G])for(const [i,row] of m.entries()){
  need(row.length===n&&row.every((v,j)=>Number.isFinite(v)&&Math.abs(v-m[j][i])<=1e-7));
 }
 function positive(a,elastic=false){
  for(let i=0;i<n;i++){
   const r=L[i];
   for(let j=0;j<=i;j++){
    const t=L[j];
    let v=a*K[i][j]-(elastic?0:G[i][j]);
    for(let k=0;k<j;k++)v-=r[k]*t[k];
    if(i===j){
     if(!(v>0))return false;
     r[j]=Math.sqrt(v);
    }else r[j]=v/t[j];
   }
  }
  return true;
 }
 need(positive(1,true));
 let lo=0,hi=1;
 while(!positive(hi)){hi*=2;need(hi<1e9);}
 for(let i=0;i<43;i++){
  const m=(lo+hi)/2;
  if(positive(m))hi=m;else lo=m;
 }
 const stable=positive(1)&&hi<1;
 return {rho:hi,bracket:hi-lo,amplification:stable?1/(1-hi):null,stable};
}

export function energyStudy(model,direct,linear){
 const {K,elements}=constrainedFrame(model);
 const columns=elements.filter(e=>e.col).map(e=>{
  need(e.shear.enabled&&e.shear.phiY>0&&e.shear.phiZ>0);
  const g=localCompressionGeometricStiffness12(1,e.L,e.shear);
  return {id:e.m.id,block:matMul(e.bt,matMul(g,e.B))};
 });
 need(K.length===63&&columns.length===18&&direct.sourceHash===linear.sourceHash);
 function solve(response){
  const forces=new Map(response.forces.map(f=>[f.id,-f.N]));
  need(forces.size===39&&elements.every(e=>Number.isFinite(forces.get(e.m.id))&&
   (e.col?forces.get(e.m.id)>0:Math.abs(forces.get(e.m.id))<1e-8)));
  const G=matrix(K.length);
  for(const {id,block} of columns){
   const Pu=forces.get(id);
   for(let i=0;i<G.length;i++)for(let j=0;j<G.length;j++)G[i][j]+=Pu*block[i][j];
  }
  return energyIndex(K,G);
 }
 const rows=[];
 for(const [i,combo] of model.loadCombinations.entries()){
  if(combo.type!=='strength')continue;
  const v=direct.responses[i],w=linear.responses[i];
  need(v.id===combo.id&&v.id===w.id);
  rows.push({comboId:combo.id,linear:solve(w),direct:solve(v)});
 }
 need(rows.length===18);
 const all=rows.flatMap(r=>[r.linear,r.direct]),stable=all.every(v=>v.stable);
 return {sourceHash:linear.sourceHash,rows,designTransferAllowed:false,
  scope:'Fixed axial forces, one consistent Timoshenko element per member. Elastic energy norm only. No local moment bound.',
  summary:{dofs:K.length,solutions:all.length,stable,maxRho:Math.max(...all.map(v=>v.rho)),
   maxAmplification:stable?Math.max(...all.map(v=>v.amplification)):null}};
}

// Keep the two KDS 14 20 20 4.4.5 routes separate. Do not turn a
// zero-over-zero expression into a measured Q.
export function restraintRows(direct,linear){
 const moments=direct.rows.filter(v=>v.checkId==='rc-stability'&&v.entityId.startsWith('C')&&v.moments?.length);
 const rows=linear.screen.stories.map(s=>{
  const {comboId,level,axis,q,envelope}=s;
  const group=moments.filter(m=>m.comboId===comboId&&m.entityId.startsWith('C'+level));
  const ends=group.flatMap(r=>r.moments.find(m=>m.axis===(axis==='X'?'Mz':'My')).diagnostic.ends
   .map(p=>({id:r.entityId,x:p.x,first:p.firstOrder,second:p.secondOrder,
    extra:Math.abs(p.secondOrder)-1.05*Math.abs(p.firstOrder)})));
  const above=ends.filter(p=>endMoment(p.first,p.second,1.05).exceeds);
  need(ends.length===12&&Number.isFinite(envelope)&&envelope>0&&
   (s.shear===0?q===null:Number.isFinite(q)&&q>0));
  return {comboId,level,axis,q,observed:q!==null,pattern:s.governingPattern,envelope,
   aboveFive:above.length,exceptions:above,byEnd:!above.length,byQ:q===null?null:q<=.05,byPattern:envelope<=.05};
 });
 const exceptions=rows.reduce((n,r)=>n+r.aboveFive,0);
 need(rows.length===108&&exceptions===linear.referenceAudit.aboveFivePercent);
 return {rows,summary:{axes:rows.length,observed:rows.filter(r=>r.observed).length,
  ends:12*rows.length,exceptions,noShearExceptions:rows.filter(r=>!r.observed).reduce((n,r)=>n+r.aboveFive,0),
  requiresPattern:rows.filter(r=>!r.byEnd&&r.byQ!==true).length,
  patternLimitMet:rows.every(r=>r.byQ!==false&&r.byPattern)},designTransferAllowed:false,methodReviewRequired:true};
}
