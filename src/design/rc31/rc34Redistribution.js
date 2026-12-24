// Elastic sensitivity. Self-balanced column-end couples with a full 3-D
// rigid-floor solve. These are trial initial forces, not extra building loads
// or a code requirement to redistribute a minimum member eccentricity.
import {sectionOf,materialOf} from '../../core/catalogs.js';
import {localK12,memberAxes,matMul,matVec,matTrans,transform12,solveLinear} from '../../solver/linear3dElement.js';
import {resolveMemberTimoshenko} from '../../solver/timoshenko.js';
import {kdsTorsionThreshold} from '../rc/kdsTorsion.js';
import {evaluateProvidedKdsShear} from '../rc/kdsShear.js';
import {createKdsSectionEvaluator} from '../rc/kdsStrength.js';
import {perimeterShear} from './rc34Cuts.js';
import {caseSection,envelope} from './rc34Magnification.js';

const vec=n=>Array(n).fill(0);
const matrix=(n,k)=>Array.from({length:n},()=>vec(k));
const absolute=arr=>arr.reduce((t,v)=>t+Math.abs(v),0);
const need=ok=>{if(!ok)throw Error('RC34_TRANSFER_EQUILIBRIUM');};

export function constrainedFrame(model){
 const nodes=new Map(model.nodes.map(n=>[n.id,n])),map=new Map();
 const K=matrix(63,63),modes=[],elements=[];
 for(const n of model.nodes)if(n.support==='fixed')map.set(n.id,matrix(6,63));
 // Use the first physical joint on each floor as the rotation reference.
 for(const [level,floor] of model.diaphragms.entries()){
  const i=21*level,centre=nodes.get(floor.nodeIds[0]);
  for(const [j,id] of floor.nodeIds.entries()){
   const n=nodes.get(id),t=matrix(6,63);
   t[0][i]=t[1][i+1]=t[5][i+2]=1;
   t[0][i+2]=centre.y-n.y;t[1][i+2]=n.x-centre.x;
   for(let d=2;d<=4;d++)t[d][i+1+3*j+d]=1;
   need(!map.has(id)&&n.z===centre.z);
   map.set(id,t);
  }
 }
 for(const m of model.members){
  const col=m.id.startsWith('C'),scale=col?.7:.35;
  const ax=memberAxes(nodes.get(m.n1),nodes.get(m.n2),m.localAxis);
  const s={...sectionOf(model,m.secId)},mat=materialOf(model,m.matId);
  s.Iy*=scale;s.Iz*=scale;
  const t=resolveMemberTimoshenko(model,m,s,mat,ax.L);
  const k=localK12(mat.E,mat.G,s.A,s.Iy,s.Iz,s.J,ax.L,t.phiY,t.phiZ);
  const R=transform12(ax),B=matMul(R,[...map.get(m.n1),...map.get(m.n2)]);
  const kb=matMul(k,B),bt=matTrans(B),stiffness=matMul(bt,kb);
  for(let i=0;i<63;i++)for(let j=0;j<63;j++)K[i][j]+=stiffness[i][j];
  const element={m,col,B,kb,bt,rt:matTrans(R),L:ax.L,shear:t,coeff:[]};
  elements.push(element);
  if(col)for(const [axis,rotation,shear,sign] of [['My',4,2,-1],['Mz',5,1,1]])for(const end of [0,6]){
   const force=vec(12);
   force[rotation+end]=1;
   force[shear]=sign/ax.L;force[6+shear]=-force[shear];
   modes.push({id:m.id,axis,force,load:matVec(bt,force).map(v=>-v)});
  }
 }
 need(map.size===24&&elements.length===39&&modes.length===72);
 return {K,nodes,elements,modes};
}

function influences(model){
 const {K,nodes,elements,modes}=constrainedFrame(model);
 const free=[],support=[];
 for(const mode of modes){
  const u=solveLinear(K,mode.load,{sparseThreshold:128});
  need(u&&u.length===63&&u.every(Number.isFinite));
  const balance=vec(63),base=vec(6);
  for(const e of elements){
   const f=matVec(e.kb,u);
   if(e.m.id===mode.id)for(let j=0;j<12;j++)f[j]+=mode.force[j];
   e.coeff.push(f);
   matVec(e.bt,f).forEach((v,i)=>balance[i]+=v);
   const n=nodes.get(e.m.n1);
   if(n.support!=='fixed')continue;
   const p=matVec(e.rt,f);
   for(let i=0;i<6;i++)base[i]+=p[i];
   base[3]+=n.y*p[2]-n.z*p[1];
   base[4]+=n.z*p[0]-n.x*p[2];
   base[5]+=n.x*p[1]-n.y*p[0];
  }
  free.push(Math.max(...balance.map(Math.abs)));
  support.push(Math.max(...base.map(Math.abs)));
 }
 return {elements,modes,free,support};
}

// For a given sign of the base moment, between consecutive increment
// zeroes the exact upper bound is a signed quadratic plus a straight line.
export function worstBeamMoment(end,terms,L){
 const a=-end[5],b=end[1],c=-(end[1]+end[7])/(2*L);
 const lines=terms.map(t=>[-t[5],t[1]]);
 const boundaries=lines.map(([a,b])=>-a/b).filter(x=>x>0&&x<L);
 const cuts=[0,...new Set(boundaries.sort((a,b)=>a-b)),L];
 const points=[...cuts];
 if(c)for(let i=1;i<cuts.length;i++){
  const lo=cuts[i-1],hi=cuts[i],mid=(lo+hi)/2;
  const slope=lines.reduce((v,[a,b])=>v+b*Math.sign(a+b*mid),0);
  for(const sign of [-1,1]){
   const x=-(b+sign*slope)/(2*c);
   if(x>lo&&x<hi)points.push(x);
  }
 }
 const value=x=>Math.abs(a+x*(b+c*x))+absolute(lines.map(([p,s])=>p+s*x));
 return points.map(x=>({x,Mz:value(x)})).reduce((p,q)=>p.Mz>=q.Mz?p:q);
}

function columnEnvelope(evaluate,joints,s,ref,other,local,terms){
 const {member:m}=s;
 need(m.id===other.id);
 const variation=k=>absolute(terms.map(row=>row[k]));
 const at=k=>Math.abs(ref.end[k])+variation(k);
 const peak=(k,name)=>Math.max(at(k),at(k+6),Math.abs(other[name]));
 const change=variation(0);
 const low=Math.min(-other.N,-ref.N-change),high=Math.max(-other.N,-ref.N+change);
 const My=Math.max(peak(4,'My'),local.axes.My.Mc),Mz=Math.max(peak(5,'Mz'),local.axes.Mz.Mc);
 const Vy=peak(1,'Vy'),Vz=peak(2,'Vz'),T=peak(3,'Tq');
 need(low>0&&high>=low&&[My,Mz,Vy,Vz,T,change].every(Number.isFinite));
 const sections=[low,high].map(p=>envelope(evaluate,s,-p,My,Mz));
 const shear=perimeterShear(joints,m.id,Vy,Vz);
 const torsion=kdsTorsionThreshold({...s.geometry,fck:s.mat.fc,lambda:1,N:-low,T});
 const met=torsion.status==='OK'&&sections.every(r=>r.met)&&shear.every(r=>r?.status==='OK'&&Number.isFinite(r.ratio)&&r.ratio<=1);
 return {comboId:local.comboId,memberId:m.id,change,low,high,My,Mz,Vy,Vz,T,met,torsionRatio:torsion.ratio,clear:shear[0].clear,
  sectionRatio:Math.max(...sections.map(s=>s.maxRatio)),shearY:shear[0]?.ratio??null,shearZ:shear[1]?.ratio??null};
}

export function redistribution(model,linear,local,direct,joints){
 need(linear.sourceHash===local.sourceHash&&direct.sourceHash===local.sourceHash);
 const {elements,modes,free,support}=influences(model);
 const evaluate=createKdsSectionEvaluator();
 const rows=[],columns=[];
 let freeResidual=0,baseResidual=0;
 for(const [i,c] of model.loadCombinations.entries()){
  if(c.type!=='strength')continue;
  const values=linear.responses[i];
  const actions=new Map(local.rows.filter(r=>r.comboId===c.id).map(r=>[r.memberId,r]));
  const scale=modes.map(({id,axis})=>{
   const a=actions.get(id).axes[axis];
   need(a.status==='OK'&&a.Mc>=a.M2);
   return a.Mc-a.M2;
  });
  const bound=v=>absolute(scale.map((s,i)=>s*v[i]));
  freeResidual=Math.max(freeResidual,bound(free));
  baseResidual=Math.max(baseResidual,bound(support));
  for(const [j,e] of elements.entries()){
   const m=e.m,ref=values.forces[j],f=ref.end;
   need(m.id===ref.id);
   const s=caseSection(model,m),L=s.length;
   const terms=e.coeff.map((p,i)=>p.map(v=>v*scale[i]));
   if(e.col){
    need(direct.responses[i].id===c.id);
    columns.push(columnEnvelope(evaluate,joints,s,ref,direct.responses[i].forces[j],actions.get(m.id),terms));
    continue;
   }
   need(terms.every(v=>Math.abs(v[5]+v[11]+L*v[7])<=1e-8));
   const peak=j=>Math.abs(f[j])+absolute(terms.map(row=>row[j]));
   const pair=j=>Math.max(peak(j),peak(j+6));
   const {Mz,x}=worstBeamMoment(f,terms,L);
   const N=pair(0),Vy=pair(1),Vz=pair(2),My=pair(4),T=pair(3);
   need(N<=1e-8&&[Vy,Vz,My,Mz,T].every(Number.isFinite));
   const torsion=kdsTorsionThreshold({...s.geometry,fck:s.mat.fc,lambda:1,N:0,T});
   const section=envelope(evaluate,s,0,My,Mz);
   const clearLength=actions.get(m.id).clear;
   const demand=section.signs.map(p=>({N:0,My:p.My,Mz:p.Mz,Vy,Vz,T,x:0,side:'right',signConvention:'solver-native'}));
   const sh=evaluateProvidedKdsShear(model,m,s.details,demand,undefined,{clearLength});
   const shear=['y','z'].map(k=>sh['rc-shear-'+k]);
   const met=clearLength>4*s.geometry.H&&section.met&&torsion.status==='OK'&&
    shear.every(r=>r?.status==='OK'&&Number.isFinite(r.ratio)&&r.ratio<=1);
   rows.push({comboId:c.id,memberId:m.id,Vy,Vz,My,Mz,T,x,threshold:torsion.threshold,
    torsionRatio:torsion.ratio,sectionRatio:section.maxRatio,shearY:shear[0]?.ratio??null,shearZ:shear[1]?.ratio??null,
    met,duplicateTransferExceeded:actions.get(m.id).fullIncrement.T>=torsion.threshold});
  }
 }
 need(rows.length===378&&columns.length===324&&freeResidual<1e-8&&baseResidual<1e-8);
 return {sourceHash:linear.sourceHash,rows,columns,designTransferAllowed:false,methodReviewRequired:true,
  scope:'elastic initial column actions only, independent component envelopes, no repeated magnification',
  summary:{dofs:63,unitActions:modes.length,cases:rows.length,met:rows.filter(r=>r.met).length,
   torsionExceeded:rows.filter(r=>r.torsionRatio>=1).length,
   duplicateTransferExceeded:rows.filter(r=>r.duplicateTransferExceeded).length,
   peakTorsion:rows.reduce((p,q)=>p.torsionRatio>=q.torsionRatio?p:q),
   columnCases:columns.length,columnMet:columns.filter(r=>r.met).length,
   maxColumn:Math.max(...columns.map(r=>r.sectionRatio)),maxAxialChange:Math.max(...columns.map(r=>r.change)),
   maxSection:Math.max(...rows.map(r=>r.sectionRatio)),freeResidual,baseResidual}};
}
