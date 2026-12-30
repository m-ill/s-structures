import {memberForceFromRecovery} from '../../solver/memberForceField.js';
import {normalizedQuadraticRoots} from '../../core/normalizedQuadraticRoots.js';
import {ensure} from './frameInput.js';

const channels=['N','Vy','Vz','Tq','My','Mz'];
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));

// Uniform, triangular and trapezoidal loads give at most cubic resultants
// between breaks. Differentiate the cubic in a *normalized* cell. Each root
// selects one cut at which all six components are then recovered together.
function addExtrema(input,a,b,cuts) {
 const at=x=>memberForceFromRecovery(input,x,x===b?'left':'right');
 const f=[at(a),at(a+(b-a)/3),at(b-(b-a)/3),at(b)];
 for(const k of channels){
  const [p,q,r,s]=f.map(row=>row[k]);
  const d1=q-p,d2=(r-q)-d1,d3=((s-r)-(r-q))-d2;
  for(const t of normalizedQuadraticRoots(13.5*d3,9*(d2-d3),3*d1-1.5*d2+d3))
   if(t>0&&t<1)cuts.add(a+(b-a)*t);
 }
}

export function frameDemands(row,result,comboId,comboType) {
 const {forceRecoveryInput:input,L,xs,stationSides}=result;
 ensure(near(L,row.length)&&near(input?.L,L)&&Array.isArray(xs)&&xs.length>1&&
  ['member-force-recovery-v1','member-force-recovery-v2-geometric'].includes(input.version),
  'FRAME_FORCE_SOURCE',row.id);
 const boundaries=new Set([0,L]),jumps=new Set();
 for(const l of input.spanLoads){
  ensure(['point','moment','udl','distributed-linear'].includes(l.type),'FRAME_LOAD_RECOVERY',row.id);
  if(l.type==='udl')continue;
  boundaries.add(l.a);
  if(l.type==='distributed-linear')boundaries.add(l.b);
  else jumps.add(l.a);
 }
 const cuts=new Set(boundaries);
 for(const [i,x] of xs.entries()){
  const f=memberForceFromRecovery(input,x,stationSides?.[i]??'point');
  ensure(channels.every(k=>near(f[k],result[k]?.[i])),'FRAME_FORCE_MISMATCH',{memberId:row.id,comboId,x});
  cuts.add(x);
 }
 const points=[...boundaries].sort((a,b)=>a-b);
 for(let i=1;i<points.length;i++)addExtrema(input,points[i-1],points[i],cuts);
 return [...cuts].sort((a,b)=>a-b).flatMap(x=>
  (jumps.has(x)?['left','right']:['point']).map(side=>{
   const f=memberForceFromRecovery(input,x,side);
   ensure(channels.every(k=>Number.isFinite(f[k])),'FRAME_FORCE_INVALID',row.id);
   const {N,Vy,Vz,Tq:T,My,Mz}=f;
   return {comboId,comboType,x,side,N,Vy,Vz,T,My,Mz,signConvention:'solver-native',axes:'member-local'};
  }));
}

export function freeEnds(model) {
 const counts=new Map(model.nodes.map(n=>[n.id,n.support?2:0]));
 for(const item of [...model.members,...(model.links||[])])
  for(const id of [item.n1,item.n2])counts.set(id,counts.get(id)+1);
 return new Set([...counts].filter(([,n])=>n===1).map(([id])=>id));
}

// Elastic service samples relative to the moving chord. A single free end
// would be hidden by chord subtraction, so retain its displacement relative
// to the connected end's translation. No long-term or cracked-section claim.
export function serviceSample(row,{shape,L},free) {
 ensure(shape?.length>=3&&shape.every(v=>v?.length===3&&v.every(Number.isFinite)),
  'FRAME_SERVICE_SHAPE',row.id);
 const beam=row.kind==='beam',cantilever=free.has(row.n1)!==free.has(row.n2);
 const basis=(beam?'gravity':'horizontal')+(cantilever?'-support':'-chord');
 let mm=-1,x=null;
 for(let i=0;i<shape.length;i++){
  const t=i/(shape.length-1),s=cantilever?Number(free.has(row.n1)):t;
  const u=shape[i].map((v,k)=>v-(1-s)*shape[0][k]-s*shape.at(-1)[k]);
  const d=1000*(beam?Math.abs(u[2]):Math.hypot(u[0],u[1]));
  if(d>mm){mm=d;x=L*t;}
 }
 ensure(Number.isFinite(mm),'FRAME_SERVICE_SHAPE',row.id);
 return {mm,x,basis,samples:shape.length};
}
