// Keep one signed, simultaneous 6-vector per end. Forces are kN, moments kN m.
// The checks below use global nodal axes and the same reference as the solver.
import {memberAxes} from '../../core/memberAxes.js';
import {requiresOffsetAwareDesign} from '../../core/memberDesignGeometry.js';
import {createSelfWeightLoads} from '../../solver/linear3dPost.js';
import {resolveLoadDirection} from '../../loads/fixedEnd/common.js';
import {resolveMomentDirection} from '../../loads/momentDirection.js';
import {jointConstraintActions} from '../connection/jointConstraintActions.js';
import {concurrentMemberDemands} from '../evaluation/practicalEvaluation.js';
import {requireProject as ensure,select,support,factorHash} from './contract.js';

export const axes=['N','Vy','Vz','T','My','Mz'];
const zero=()=>[0,0,0,0,0,0];
const sum=(x,y)=>x.map((v,k)=>v+y[k]);
const neg=x=>x.map(v=>-v);
const max=x=>Math.max(...x.map(Math.abs));
function at({x,y,z},[a,b,c,d,e,f]){return [a,b,c,d+y*c-z*b,e+z*a-x*c,f+x*b-y*a];}
function rotated(ax,u){
 return u.map((_,i)=>['x','y','z'].reduce((v,a,k)=>v+ax[a][i%3]*u[k+(i<3?0:3)],0));
}
export const reactionOf=r=>['rx','ry','rz','rmx','rmy','rmz'].map(k=>r[k]);
function vector(values,tag){
 const v=values?.length===6?Array.from(values):null;
 ensure(v?.every(Number.isFinite),'PROJECT_VECTOR',tag);
 return v;
}
export function sameVector(a,b,tag,scale=1){
 const u=vector(a,tag),v=vector(b,tag);
 ensure(u.every((x,i)=>Math.abs(x-v[i])<=1e-7*Math.max(1,Array.isArray(scale)?scale[i]:scale,Math.abs(x),Math.abs(v[i]))),
  'PROJECT_TRANSFER_MISMATCH',tag);
}

function memberSummary(m,set,index){
 const r=set.memberResults[m.id],id=set.combo.id;
 const cuts=concurrentMemberDemands(m.id,id,r);
 ensure(cuts.length,'PROJECT_STATIONS',{id,member:m.id});
 const important=new Set([0,cuts.length-1]);
 // Keep actual samples for the diagram, including both sides of a jump.
 // This selection affects presentation only. Design always uses all cuts.
 for(let i=0;i<=24;i++)important.add(Math.round(i*(cuts.length-1)/24));
 for(let i=1;i<cuts.length;i++)if(cuts[i].x===cuts[i-1].x){important.add(i-1);important.add(i);}
 for(const key of axes){
  let high=0,low=0;
  for(let i=1;i<cuts.length;i++){
   if(cuts[i][key]>cuts[high][key])high=i;
   if(cuts[i][key]<cuts[low][key])low=i;
  }
  important.add(high);important.add(low);
 }
 const raw=r.structuralEnd||r.end;
 for(const [offset,n] of [[0,m.n1],[6,m.n2]]){
  const local=vector(raw?.slice(offset,offset+6),m.id);
  const end=r.globalEquilibriumEnd??r.offset?.jointEndGlobal;
  const global=vector(end?.slice(offset,offset+6)??rotated(r.ax,local),m.id);
  if(!r.offset?.applied&&!r.foundation?.enabled&&!r.globalEquilibriumEnd)
   sameVector(global,rotated(r.ax,local),m.id);
  index.get(n).actions.push({memberId:m.id,end:offset?'j':'i',global,
   source:r.globalEquilibriumEnd?'equilibrium':r.offset?.applied?'offset':'rotated'});
 }
 return {id:m.id,length:r.ax.L,stations:cuts.length,
  cuts:[...important].sort((a,b)=>a-b).map(i=>select(cuts[i],'station x side N Vy Vz T My Mz'))};
}

// Use two-point quadrature on the declared length. This reproduces force and
// first moment for linear intensity, including a zero-force nonzero couple.
// It is independent of end-force recovery and the solver's closed forms.
function samples(l,L){
 if(l.type==='nodal'||l.type==='nmoment')return [[0,l.type==='nodal'?l.P:l.M]];
 if(l.type==='point'||l.type==='mmoment'){
  if(l.t!=null&&l.at!=null&&l.t!==l.at)return null;
  const x=l.type==='point'?l.t:l.at;
  return Number.isFinite(x)&&x>=0&&x<=1?[[x,l.type==='point'?l.P:l.M]]:null;
 }
 let from=l.from,to=l.to,q0=l.w,q1=l.w;
 if(l.type==='udl'){
  if((from??0)!==0||(to??1)!==1)return null;
  from=0;to=1;
  if(l.shape==='asc')q0=0;
  else if(l.shape==='desc')q1=0;
  else if((l.shape??'uniform')!=='uniform')return null;
 }else if(l.type==='trapezoid'){q0=l.w1;q1=l.w2;}
 else if(l.type!=='udl-partial'||(l.shape??'uniform')!=='uniform')return null;
 if(![from,to,q0,q1].every(Number.isFinite)||from<0||to>1||from>=to)return null;
 const span=to-from;
 return [-1,1].map(sign=>{
  const s=(1+sign/Math.sqrt(3))/2;
  return [from+span*s,((1-s)*q0+s*q1)*L*span/2];
 });
}

function modelLoads(model,set,index,origin){
 let total=zero();
 const unverifiedLoadIds=[];
 const loads=model.analysisSettings.includeSelfWeight?[...model.loads,...createSelfWeightLoads(model)]:model.loads;
 const members=new Map(model.members.map(m=>[m.id,m]));
 for(const l of loads){
  const factor=set.combo.factors[l.case];
  if(!factor)continue;
  const node=l.type==='nodal'||l.type==='nmoment',moment=l.type==='nmoment'||l.type==='mmoment';
  const m=node?null:members.get(l.member);
  const a=index.get(node?l.node:m?.n1)?.point,b=node?a:index.get(m?.n2)?.point;
  if(!a||!b||(!node&&!m)||(m&&(m.taper||requiresOffsetAwareDesign(m)||set.memberResults[m.id].offset?.applied))){
   unverifiedLoadIds.push(l.id);continue;
  }
  const ax=node?null:memberAxes(a,b,m.localAxis);
  const dir=moment?resolveMomentDirection(l,ax):resolveLoadDirection(l,ax);
  const terms=samples(l,ax?.L);
  if(!dir.ok||!terms||!terms.every(([,v])=>Number.isFinite(v))){
   unverifiedLoadIds.push(l.id);continue;
  }
  for(const [s,magnitude] of terms){
   const p=Object.fromEntries(['x','y','z'].map(k=>{
    const start=a[k]??0;
    return [k,start-origin[k]+((b[k]??0)-start)*s];
   }));
   const force=zero();
   dir.global.forEach((v,k)=>force[k+(moment?3:0)]=v*magnitude*factor);
   total=sum(total,at(p,vector(force,l.id)));
   if(node){
    const n=index.get(l.node);
    n.direct=sum(n.direct,force);
   }
  }
 }
 return {check:unverifiedLoadIds.length?null:total,unverifiedLoadIds};
}

export function balance(model,set){
 const s=set.summary,id=set.combo.id;
 const load=vector(s.totalLoadResultant,id),reaction=vector(s.totalReactionResultant,id);
 const index=new Map(model.nodes.map(n=>[n.id,{nodeId:n.id,point:n,actions:[],direct:zero(),
  displacement:vector(set.disp[n.id],n.id)}]));
 const members=model.members.map(m=>memberSummary(m,set,index));
 const [x,y,z]=s.referencePoint,origin={x,y,z};
 const {check,unverifiedLoadIds}=modelLoads(model,set,index,origin);
 let maxForce=0,maxMoment=0,total=zero();
 const supported=!model.links?.length&&!model.shells?.length&&!model.slabs?.some(r=>r.type==='shell')&&
  !model.members.some(m=>set.memberResults[m.id].foundation?.enabled);
 // A long moment arm must not increase the tolerance for a force.
 if(supported&&check)sameVector(check,load,id);
 let verified=supported;
 for(const n of index.values()){
  const p=n.point,key=p.id,raw=set.reactions[key];
  n.reaction=raw?vector(reactionOf(raw),key):null;
  if(n.reaction)total=sum(total,at({x:p.x-x,y:p.y-y,z:(p.z??0)-z},n.reaction));
  const constraints=jointConstraintActions(model,key,set);
  n.constraint=constraints.global;
  if(constraints.global&&supported){
   n.external=sum(sum(n.direct,n.constraint),n.reaction??zero());
   n.residual=sum(n.actions.reduce((a,b)=>sum(a,b.global),zero()),neg(n.external));
   maxForce=Math.max(maxForce,max(n.residual.slice(0,3)));
   maxMoment=Math.max(maxMoment,max(n.residual.slice(3)));
   const scale=n.actions.reduce((a,r)=>a.map((v,k)=>Math.max(v,Math.abs(r.global[k]))),n.external.map(Math.abs));
   sameVector(n.residual,zero(),[id,key],scale);
  }else verified=false;
  if(support(p))ensure(n.reaction,'PROJECT_REACTION',key);
  delete n.point;
 }
 if(supported)sameVector(total,reaction,id);
 const refinement=set.stiffnessProvenance?.frameRefinement;
 return {id,type:set.combo.type,factors:set.combo.factors,factorHash:factorHash(set.combo),load,reaction,
  origin,checkedLoad:!!check&&supported,unverifiedLoadIds,checkedNodes:verified,
  maxForce:verified?maxForce:null,maxMoment:verified?maxMoment:null,
  equilibrium:s.equilibriumResidual,limit:s.equilibriumLimit,maxMm:s.maxDisplacement*1000,
  iterations:set.secondOrderTrace?.iterations??set.convergence?.iterationCount??null,
  refinement:refinement?select(refinement,'divisions converged maximumNormalizedChange'):null,
  nodes:[...index.values()],members};
}
