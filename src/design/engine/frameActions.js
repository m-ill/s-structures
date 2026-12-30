import {memberForceFromRecovery} from '../../solver/memberForceField.js';
import {normalizedQuadraticRoots} from '../../core/normalizedQuadraticRoots.js';
import {materialOf,sectionOf} from '../../core/catalogs.js';
import {hWarpingPeakCuts} from './steelWarping.js';
import {steelAllowables} from '../steel.js';
import {ensure} from './frameInput.js';
import {deepLoadShape} from './deepActions.js';

const channels=['N','Vy','Vz','Tq','My','Mz'];
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));

// With positive member allowables this interaction is the maximum of
// eight signed cubics. Opposite sign triples have the same stationary
// points. Check four derivative quadratics, including axial gradients.
// Only one peak per cell is needed; its six forces are recovered together.
function addInteractionPeak(at,a,b,f,cuts,d,{Pa,May,Maz}) {
 if([d.N,d.My,d.Mz].filter(v=>v.some(c=>c!==0)).length<2)return;
 const ratio=r=>Math.abs(r.N)/Pa+Math.abs(r.My)/May+Math.abs(r.Mz)/Maz;
 let peak=Math.max(ratio(f[0]),ratio(f[3])),x=null;
 for(const y of [-1,1])for(const z of [-1,1]){
  const df=d.N.map((v,i)=>v/Pa+y*d.My[i]/May+z*d.Mz[i]/Maz);
  for(const t of normalizedQuadraticRoots(...df))if(t>0&&t<1){
   const p=a+(b-a)*t,value=ratio(at(p));
   if(value>peak){peak=value;x=p;}
  }
 }
 if(x===null)return;
 // Preserve an existing station near the same peak, without coalescing
 // jumps, changing component extrema or discarding a newly crossed limit.
 const tol=128*Number.EPSILON*Math.max(1,Math.abs(a),Math.abs(b));
 for(const p of cuts)if(p>=a&&p<=b&&Math.abs(x-p)<=tol){
  const old=ratio(at(p));
  if((peak<=1||old>1)&&peak-old<=128*Number.EPSILON*Math.max(1,peak))return;
 }
 cuts.add(x);
}

// Uniform, triangular and trapezoidal loads give at most cubic resultants
// between breaks. Differentiate the cubic in a *normalized* cell. Each root
// selects one cut at which all six components are then recovered together.
function addExtrema(input,a,b,cuts,allow) {
 const at=x=>memberForceFromRecovery(input,x,x===b?'left':'right');
 const f=[at(a),at(a+(b-a)/3),at(b-(b-a)/3),at(b)];
 const derivatives={};
 for(const k of channels){
  const [p,q,r,s]=f.map(row=>row[k]);
  const d1=q-p,d2=(r-q)-d1,d3=((s-r)-(r-q))-d2;
  derivatives[k]=[13.5*d3,9*(d2-d3),3*d1-1.5*d2+d3];
  for(const t of normalizedQuadraticRoots(...derivatives[k]))
   if(t>0&&t<1)cuts.add(a+(b-a)*t);
 }
 if(allow)addInteractionPeak(at,a,b,f,cuts,derivatives,allow);
}

export function frameDemands(row,result,comboId,comboType,model) {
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
 let allow=null;
 if(!row.fc&&comboType==='service'){
  ensure(model&&row.materialId&&row.sectionId,'FRAME_FORCE_SOURCE',row.id);
  const values=steelAllowables(materialOf(model,row.materialId),sectionOf(model,row.sectionId));
  // Missing or invalid allowables are reported by evaluateSteel.
  if([values.Pa,values.May,values.Maz].every(v=>Number.isFinite(v)&&v>0))allow=values;
 }
 const points=[...boundaries].sort((a,b)=>a-b);
 for(let i=1;i<points.length;i++)addExtrema(input,points[i-1],points[i],cuts,allow);
 const recover=()=>[...cuts].sort((a,b)=>a-b).flatMap(x=>
  (jumps.has(x)?['left','right']:['point']).map(side=>{
   const f=memberForceFromRecovery(input,x,side);
   ensure(channels.every(k=>Number.isFinite(f[k])),'FRAME_FORCE_INVALID',row.id);
   const {N,Vy,Vz,Tq:T,My,Mz}=f;
   return {comboId,comboType,x,side,N,Vy,Vz,T,My,Mz,signConvention:'solver-native',axes:'member-local',
    ...(x===0&&row.fc&&row.kind==='beam'&&comboType==='strength'?{deepLoadShape:deepLoadShape(input)}:{})};
  }));
 const rows=recover();
 // The same simultaneous forces must be available to every supported
 // warping case, including peaks away from the plotting grid.
 if(row.shape==='H'&&rows.some(d=>Math.abs(d.T)>1e-8)){
  const peaks=hWarpingPeakCuts(row,sectionOf(model,row.sectionId),materialOf(model,row.materialId),rows);
  for(const x of peaks)cuts.add(x);
  if(peaks.length)return recover();
 }
 return rows;
}
