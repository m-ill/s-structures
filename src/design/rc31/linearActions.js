import {endMoment} from './rc34EndMoment.js';
import {sectionOf,materialOf} from '../../core/catalogs.js';
import {localK12,memberAxes,matVec,matTrans,transform12,fixedEndForces3D} from '../../solver/linear3dElement.js';
import {resolveMemberTimoshenko} from '../../solver/timoshenko.js';

// Rebuild full-span end actions without using the refined mesh, including
// fixed-end UDL terms. This binds the drift field to the recorded forces.
export function verifyMemberActions(model,r,combo){
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 for(const [i,m] of model.members.entries()){
  const a=nodes.get(m.n1),b=nodes.get(m.n2),ax=memberAxes(a,b,m.localAxis);
  const mat=materialOf(model,m.matId),s={...sectionOf(model,m.secId)},scale=m.id.startsWith('C')?.7:.35;
  s.Iy*=scale;s.Iz*=scale;
  const t=resolveMemberTimoshenko(model,m,s,mat,ax.L);
  const k=localK12(mat.E,mat.G,s.A,s.Iy,s.Iz,s.J,ax.L,t.phiY,t.phiZ);
  const u=matVec(transform12(ax),[...r.displacements[a.id],...r.displacements[b.id]]);
  const end=matVec(k,u);
  for(const l of model.loads){
   if(l.member!==m.id||!combo.factors[l.case])continue;
   const q=fixedEndForces3D(l,ax,{timoshenko:t});
   for(let j=0;j<12;j++)end[j]+=q[j]*combo.factors[l.case];
  }
  const delta=Math.max(...end.map((v,j)=>Math.abs(v-r.forces[i].end[j])));
  if(!(delta<=1e-6))throw Error('RC33_END_ACTION '+r.id+' '+m.id+' '+delta);
 }
}

// Independently reconstruct the first-order moment polynomial from the new
// linear solution. Here the only member actions are full-span uniform loads,
// so the end shears determine the constant second derivative exactly.
export function auditDirectReferences(direct,run){
 const byCombo=new Map(run.responses.map(r=>[r.id,new Map(r.forces.map(f=>[f.id,f.end]))]));
 let axes=0,comparisons=0,maxDifference=0,roots=0,columnEnds=0,aboveFivePercent=0;
 let governing=null;
 const compare=(value,ref)=>{
  const diff=Math.abs(value-ref);
  if(!Number.isFinite(value)||!Number.isFinite(ref)||diff>1e-7)throw Error('RC33_DIRECT_LINEAR_MISMATCH');
  maxDifference=Math.max(maxDifference,diff);comparisons++;
 };
 for(const row of direct.rows){
  if(row.checkId!=='rc-stability'||row.status==='N_A')continue;
  const end=byCombo.get(row.comboId)?.get(row.entityId);
  if(!end||row.moments?.length!==2)throw Error('RC33_DIRECT_REFERENCES');
  for(const m of row.moments){
   const d=m.diagnostic,L=d.length,y=m.axis==='My',v=y?2:1;
   const a=y?end[4]:-end[5],b=end[v],c=-(b+end[6+v])/(2*L);
   const at=x=>{
    if(!Number.isFinite(x)||x<0||x>L)throw Error('RC33_REFERENCE_LOCATION');
    return a+x*(b+x*c);
   };
   axes++;
   for(const p of [m.control,...d.ends,...d.peakExcesses,...d.intervals])compare(at(p.x),p.firstOrder);
   for(const p of d.intervals)if(p.firstZero){roots++;compare(at(p.firstZeroX),0);}
   const extremum=-b/(2*c),values=[at(0),at(L)];
   if(extremum>0&&extremum<L)values.push(at(extremum));
   for(const p of m.peaks){
    compare(Math.max(0,...values.map(value=>p.sign*value)),p.first.value);
    if(p.first.x!==null)compare(p.sign*at(p.first.x),p.first.value);
   }
   if(row.entityId.startsWith('C'))for(const p of d.ends){
    columnEnds++;
    const first=Math.abs(p.firstOrder),second=Math.abs(p.secondOrder);
    if(endMoment(first,second,1.05).exceeds)aboveFivePercent++;
    if(first>1e-9&&(!governing||second/first>governing.ratio))
     governing={memberId:row.entityId,comboId:row.comboId,axis:m.axis,x:p.x,ratio:second/first};
   }
  }
 }
 if(axes!==1404||columnEnds!==1296)throw Error('RC33_REFERENCE_COVERAGE');
 return {axes,comparisons,roots,maxDifference,columnEnds,aboveFivePercent,governing};
}

// The rigid floor constraint can carry a nonzero in-plane action even with
// zero beam axial strain. Recover nodal residuals, never a collector capacity.
export function floorActions(model,r,combo){
 return floorResultants(model,r,combo,false);
}

// A constrained Rz can transmit a nodal moment when a floor twists. Its
// resultant must balance the torsion from all diaphragm forces.
export function eccentricFloorActions(model,r,combo){
 return floorResultants(model,r,combo,true);
}
function floorResultants(model,r,combo,includeTorque){
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const sums=new Map(model.nodes.map(n=>[n.id,Array(6).fill(0)]));
 for(const [i,m] of model.members.entries()){
  const ax=memberAxes(nodes.get(m.n1),nodes.get(m.n2),m.localAxis);
  const end=matVec(matTrans(transform12(ax)),r.forces[i].end);
  for(const [offset,id] of [[0,m.n1],[6,m.n2]]){
   const v=sums.get(id);
   for(let j=0;j<6;j++)v[j]+=end[offset+j];
  }
 }
 for(const l of model.loads)if(l.type==='nodal'){
  sums.get(l.node)['xyz'.indexOf(l.dir[1])]-=l.P*(combo.factors[l.case]??0)*(l.dir[0]==='+'?1:-1);
 }
 const close=v=>Number.isFinite(v)&&Math.abs(v)<=1e-6;
 for(const a of r.reactions){
  const expected=['rx','ry','rz','rmx','rmy','rmz'].map(k=>a[k]);
  if(sums.get(a.node).some((v,j)=>!close(v-expected[j]))||
     r.displacements[a.node].some(v=>v!==0))throw Error('RC33_SUPPORT_EQUILIBRIUM');
 }
 return model.diaphragms.map((floor,i)=>{
  let x=0,y=0,mz=0;
  const forces=floor.nodeIds.map(node=>{
   const n=nodes.get(node),[fx,fy,fz,mx,my,torque]=sums.get(node);
   if(![fz,mx,my].every(close)||!Number.isFinite(torque)||!includeTorque&&!close(torque))throw Error('RC33_JOINT_EQUILIBRIUM '+node+' '+[fz,mx,my,torque].join('/'));
   x+=fx;y+=fy;mz+=n.x*fy-n.y*fx+(includeTorque?torque:0);
   return includeTorque?{node,fx,fy,torque}:{node,fx,fy};
  });
  if(![x,y,mz].every(close))throw Error('RC33_DIAPHRAGM_EQUILIBRIUM');
  return {comboId:combo.id,level:i+1,forces,maxForce:Math.max(...forces.map(f=>Math.hypot(f.fx,f.fy)))};
 });
}
