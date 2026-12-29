// KDS 14 20 80 4.5.5(1), supplemental joint equilibrium screen.
// Units kN and m. Nominal member geometry. No redistribution, sway
// pattern, or cap on a neighbour is credited to the main Ve ledger.
import {need} from './model.js';
import {resistance39} from './bounds.js';
import {recordRatio as add} from '../rc31/rc37Strength.js';
const {max,min,abs}=Math;
const stats=()=>({count:0,over:0,ratio:0,at:null});
const group=()=>Array.from({length:3},stats);
export const transferStats39=()=>({fy400:group(),minus13:group(),allSteel:group(),joint:group(),
 reversalTrial:group(),minimumReverseKN:Infinity,controlledMargin:Infinity,reversed:0,
 peakReverseKN:0,worst:null,applied:false});
const endCap=b=>b.proof.upper/2;

// The same symmetric pair of column bounds is used for both signs.
// Joint capacities J are sums of absolute beam contributions including
// gravity on half the joint and the orthogonal beam's concurrent torque.
function jointBeam(beam,a,b){
 if(beam.axis!==a)return abs(b.T);
 const M=max(...b.g.faces.map(f=>f.intercept))/1e6;
 const w=2*b.gravityReaction/beam.clear;
 return M+.45*max(2*M/beam.clear+b.gravityReaction,b.analysis+.45*w)+w*.45**2/2;
}

export function transfer39(out,members,lookup,where){
 const all=[...members.values()],beams=all.filter(m=>!m.column);
 const links=(id,axis)=>lookup.get(id+'|'+axis).cases[0];
 for(const base of all.filter(m=>m.id.startsWith('C1')))for(const axis of base.axes){
  const posts=[1,2,3].map(i=>members.get('C'+i+base.id.slice(2)));
  const line=posts.map(m=>links(m.id,axis)),M=line.map(endCap);
  const J=posts.map(m=>beams.filter(b=>b.nodes.includes(m.nodes[1])).reduce(
   (s,b)=>s+jointBeam(b,axis,links(b.id,b.axis)),0));
  const L=posts.map(m=>m.clear),b=[0,.695/2,.745/2],h=[b[1],b[2],.755/2];
  const H=[3.6,3,3];
  need(L.every((x,i)=>abs(x+b[i]+h[i]-H[i])<1e-7)&&J.every(x=>x>0),'JOINT_TRANSFER');
  // At the first and roof joints carry the most adverse contribution
  // from the opposite column, even if it reverses the target shear.
  const D=J[0]+M[0]+h[0]*2*M[0]/L[0];
  const U=J[1]+M[2]+b[2]*min(2*M[2]/L[2],(M[2]+J[2])/(L[2]+h[2]));
  const middle=u=>min(2*M[1]/L[1],(M[1]+D)/(L[1]+b[1]),(M[1]+u)/(L[1]+h[1]),(D+u)/H[1]);
  const cap=[2*M[0]/L[0],middle(U),min(2*M[2]/L[2],(M[2]+J[2])/(L[2]+h[2]))];
  // Sign diagnostic only. Do not assign a direction to round-off noise.
  const reversal=abs(line[1].signedV)>=1e-8&&line[1].signedV*line[2].signedV<0?abs(line[2].signedV):0;
  out.reversed+=Number(reversal>1e-8);
  out.peakReverseKN=max(out.peakReverseKN,reversal);
  const upper=r=>J[1]+min(J[2]+3*r,M[2]+b[2]*r);
  for(const [i,t] of line.entries()){
   const {g,proof,axial,analysis,T}=t;
   const mark={...where,member:g.id,axis,Pu:axial,Ve:proof.Ve,T};
   const d=axial<g.faces[0].transition?450:g.d+13;
   need(axial<1000&&abs(g.faces[0].transition-480.112)<1e-6,'FY400_DOMAIN');
   out.controlledMargin=min(out.controlledMargin,axial-max(...g.faces.map(f=>f.tight)));
   // Tensile centroid at nominal fy: the nearest four are all on one
   // row. At c=201 the axial force exceeds 1000 kN even if all eleven
   // deeper bars yield; the fifth steel bar is still tensile here.
   for(const [k,z]of [['fy400',d],['minus13',d-13],['allSteel',437]])
    add(out[k][i],resistance39(g,proof.Ve,T,z).ratio,{...mark,d:z});
   const calc=V=>resistance39(g,max(analysis,V),T,437);
   const bound=calc(cap[i]);
   add(out.joint[i],bound.ratio,{...mark,selected:bound.Ve,limit:bound.limit,J});
   // 15 kN is a sensitivity only. Elastic measurements cannot qualify
   // a plastic shear reversal limit. Account for every sign reversal.
   const trial=i===1?calc(min(cap[i],middle(upper(15)))):bound;
   add(out.reversalTrial[i],trial.ratio,{...mark,selected:trial.Ve});
   if(i===1&&bound.ratio>1){
    const u=max(bound.limit*(L[1]+h[1])-M[1],bound.limit*H[1]-D)-J[1];
    const limit=max((u-J[2])/3,(u-M[2])/b[2]);
    need(bound.limit>=analysis&&Number.isFinite(limit)&&
     abs(middle(upper(limit))-bound.limit)<1e-6,'REVERSAL_LIMIT');
    if(limit<out.minimumReverseKN){
     out.minimumReverseKN=limit;
     out.worst={...mark,limit,J,elasticReverseKN:reversal};
    }
   }
  }
 }
}
