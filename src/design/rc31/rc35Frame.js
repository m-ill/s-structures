// Fixed RC34 example only. Reduced coordinates on each floor are ux, uy,
// rz at the first physical node, followed by uz, rx, ry at its six joints.
import {materialOf,sectionOf} from '../../core/catalogs.js';
import {localK12,matVec} from '../../solver/linear3dElement.js';
import {localCompressionGeometricStiffness12} from '../../solver/geometricStiffness.js';
import {constrainedFrame} from './rc34Redistribution.js';
import {require35 as need} from './rc35Models.js';

const abs=Math.abs;
export const vector=n=>new Float64Array(n);
export const matrix=n=>Array.from({length:n},()=>vector(n));
export const rest=Array.from({length:63},(_,i)=>i).filter(i=>i%21>=3);
export function combine(a,b,f=1){return a.map((x,i)=>x+f*b[i]);}
export function norm(a){return Math.max(...a.map(v=>abs(v)));}
export function add(a,b,f=1){
 for(let i=0;i<a.length;i++)a[i]+=f*b[i];
}

// Symmetric positive definite systems only. No artificial restraints or
// diagonal shifts. Check the residual against the unmodified equations.
export function factor35(K,indices=K.map((_,i)=>i)){
 const n=indices.length,L=matrix(n);
 for(let i=0;i<n;i++){
  const a=indices[i];
  for(let j=0;j<=i;j++){
   const b=indices[j];
   let t=K[a][b];
   need(Number.isFinite(t)&&abs(K[b][a]-t)<=1e-8*(1+abs(t)),'ASYMMETRY');
   for(let k=0;k<j;k++)t-=L[i][k]*L[j][k];
   if(i===j){
    need(t>1e-12*abs(K[a][a]),'NONPOSITIVE_STIFFNESS');
    L[i][j]=Math.sqrt(t);
   }else L[i][j]=t/L[j][j];
  }
 }
 return b=>{
  const u=vector(K.length);
  for(let i=0;i<n;i++){
   let s=b[indices[i]];
   for(let j=0;j<i;j++)s-=L[i][j]*u[indices[j]];
   u[indices[i]]=s/L[i][i];
  }
  for(let i=n-1;i>=0;i--){
   let s=u[indices[i]];
   for(let j=i+1;j<n;j++)s-=L[j][i]*u[indices[j]];
   u[indices[i]]=s/L[i][i];
  }
  const residual=combine(matVec(K,u),b,-1);
  need(indices.every(i=>abs(residual[i])<=1e-8*(1+abs(b[i]))),'SOLVE_RESIDUAL');
  return u;
 };
}

// Condense the internal displacement and rotation of two consecutive
// Timoshenko segments in one bending plane (Schur complement).
function join(a,b){
 const A=a[2][2]+b[0][0],B=a[2][3]+b[0][1],D=a[3][3]+b[1][1],det=A*D-B*B;
 need(A>0&&det>0,'INTERNAL_STABILITY');
 const c=matrix(4);
 const x=[a[0][2],a[1][2],b[2][0],b[3][0]];
 const y=[a[0][3],a[1][3],b[2][1],b[3][1]];
 for(let i=0;i<4;i++)for(let j=0;j<=i;j++){
  const v=i<2?a[i][j]:j>=2?b[i][j]:0;
  c[i][j]=c[j][i]=v-((D*x[i]-B*y[i])*x[j]+(A*y[i]-B*x[i])*y[j])/det;
 }
 return c;
}

function columnK(e,P,n,paths){
 // Positive compression. No transverse member loads or internal axial
 // point loads on these columns. The actual axial force is constant.
 const {E,G,A,Iy,Iz,J}=e.properties,L=e.L/n;
 const shear={enabled:true,phiY:e.shear.phiY*n*n,phiZ:e.shear.phiZ*n*n};
 const k=localK12(E,G,A,Iy,Iz,J,L,shear.phiY,shear.phiZ);
 const kg=localCompressionGeometricStiffness12(P,L,shear);
 const total=localK12(E,G,A,Iy,Iz,J,e.L,e.shear.phiY,e.shear.phiZ);
 for(const ids of [[1,5,7,11],[2,4,8,10]]){
  const seg=ids.map(i=>ids.map(j=>k[i][j]-kg[i][j]));
  let full=seg;
  const parts=[null,seg];
  for(let t=1;t<n;t++){full=join(full,seg);parts.push(full);}
  if(paths)paths.push({ids,parts});
  for(const [i,r]of ids.entries())for(const [j,c]of ids.entries())total[r][c]=full[i][j];
 }
 return total;
}

// Recover interior bending moments at the actual subelement ends. These
// coordinates must not be treated as physical column ends in the 5% test.
export function columnMoments(e,direct){
 const paths=[],n=direct.divisions,end=direct.end.get(e.m.id);
 columnK(e,end[0],n,paths);
 const local=matVec(e.B,direct.u),moments={};
 for(const {ids,parts}of paths){
  const z=ids[1]===5,s=z?1:-1,axis=z?'Mz':'My';
  const values=Array(n+1),[u,r,y,a]=ids.map(i=>local[i]);
  values[n]=s*end[ids[3]];
  let right=[y,a];
  const b=parts[1];
  for(let i=n-1;i>0;i--){
   const left=parts[i];
   const A=left[2][2]+b[0][0],B=left[2][3]+b[0][1],D=left[3][3]+b[1][1],det=A*D-B*B;
   const rhs=j=>-left[2+j][0]*u-left[2+j][1]*r-b[j][2]*right[0]-b[j][3]*right[1];
   const x=rhs(0),v=rhs(1);
   right=[(D*x-B*v)/det,(A*v-B*x)/det];
   values[i]=s*matVec(left,[u,r,...right])[3];
  }
  values[0]=-s*end[ids[1]];
  need(values.every(Number.isFinite),'INTERIOR_MOMENT');
  moments[axis]=values;
 }
 return moments;
}

function tangent(frame,forces,n){
 const K=frame.K.map(r=>Float64Array.from(r)),mod=new Map();
 for(const e of frame.columns){
  const P=forces.get(e.m.id)[0];
  need(P>0&&Number.isFinite(P),'AXIAL_LOAD');
  const k=columnK(e,P,n),kb=Array.from({length:12},()=>vector(63));
  // B is sparse and fixed. Replace K0 by the condensed K(P) only on
  // the affected terms. The RC floors prevent axial strain in beams.
  for(let i=0;i<12;i++)for(let j=0;j<12;j++)if(k[i][j])
   for(const [a,t]of e.sparse[j])kb[i][a]+=k[i][j]*t;
  for(let i=0;i<12;i++)for(const [r,t]of e.sparse[i])
   for(let j=0;j<63;j++)K[r][j]+=t*(kb[i][j]-e.kb[i][j]);
  mod.set(e.m.id,kb);
 }
 return {solve:factor35(K),mod};
}

export function frame35(model){
 const f=constrainedFrame(model);
 const columns=f.elements.filter(e=>e.col),beams=f.elements.filter(e=>!e.col);
 const map=new Map(),slots=new Map();
 for(const [i,floor]of model.diaphragms.entries()){
  const center=f.nodes.get(floor.nodeIds[0]);
  for(const [j,id]of floor.nodeIds.entries()){
   const n=f.nodes.get(id),d=21*i;
   map.set(id,{d,z:d+3+3*j,dx:n.x-center.x,dy:n.y-center.y});
  }
 }
 for(const e of f.elements){
  const s=sectionOf(model,e.m.secId),m=materialOf(model,e.m.matId),scale=e.col?.70:.35;
  const {E,G}=m;
  e.properties={E,G,A:s.A,Iy:s.Iy*scale,Iz:s.Iz*scale,J:s.J};
  e.sparse=e.B.map(r=>r.flatMap((v,i)=>v?[[i,v]]:[]));
  need(e.shear.enabled&&e.shear.phiY>0&&e.shear.phiZ>0,'SHEAR_STIFFNESS');
  slots.set(e.m.id,e);
 }
 return {...f,map,slots,columns,beams,free:factor35(f.K),locked:factor35(f.K,rest)};
}

export function motion(frame,u,id){
 const a=frame.map.get(id);
 if(!a){
  need(frame.nodes.get(id)?.support==='fixed','BASE');
  return [0,0,0];
 }
 return [u[a.d]-a.dy*u[a.d+2],u[a.d+1]+a.dx*u[a.d+2],u[a.d+2]];
}

function loads(frame,{model,combo}){
 const vertical=vector(63),lateral=vector(63),wind=[],fixed=new Map(),udl=new Map();
 for(const l of model.loads){
  const factor=combo.factors[l.case];
  if(!factor)continue;
  const sign=l.dir.startsWith('-')?-1:1;
  if(l.type==='nodal'){
   const a=frame.map.get(l.node),p=sign*factor*l.P;
   const n=frame.nodes.get(l.node);
   if(l.dir==='-z'){
    if(a)vertical[a.z]+=p;
    else need(n.support==='fixed','BASE_LOAD');
   }else{
    const j='xy'.indexOf(l.dir[1]);
    need(a&&j>=0,'LATERAL');
    lateral[a.d+j]+=p;
    lateral[a.d+2]+=p*(j?a.dx:-a.dy);
    wind.push({p,z:n.z,j});
   }
  }else{
   need(l.type==='udl'&&l.dir==='-z'&&l.member.startsWith('B'),'UDL');
   udl.set(l.member,(udl.get(l.member)??0)+factor*l.w);
  }
 }
 for(const e of frame.beams){
  const w=udl.get(e.m.id),b=vector(12);
  need(w>0,'GRAVITY');
  b[1]=b[7]=w*e.L/2;b[5]=w*e.L**2/12;b[11]=-b[5];
  add(vertical,matVec(e.bt,b),-1);
  fixed.set(e.m.id,b);
 }
 return {vertical,lateral,wind,fixed,udl,all:combine(vertical,lateral)};
}

function recover(frame,u,fixed,mod){
 const end=new Map(),balance=vector(63);
 for(const e of frame.elements){
  const v=matVec(mod?.get(e.m.id)??e.kb,u);
  add(balance,matVec(e.bt,v));
  if(fixed?.has(e.m.id))add(v,fixed.get(e.m.id));
  need(abs(v[0]+v[6])<1e-7&&(e.col?v[0]>0||!fixed:abs(v[0])<1e-8),'AXIAL_COMPATIBILITY');
  end.set(e.m.id,v);
 }
 return {u,end,balance};
}

export function solve35(frame,input,n=8){
 need([1,2,3,4,6,8,12,16].includes(n),'MESH');
 const loads35=loads(frame,input),{all,fixed,lateral}=loads35;
 const F=fn=>recover(frame,fn(all),fixed);
 const first=F(frame.free),locked=F(frame.locked);
 const horizontal=recover(frame,frame.free(lateral));
 const release=combine(all,locked.balance,-1);
 need(norm(first.balance.map((x,i)=>x-all[i]))<1e-7&&rest.every(i=>abs(release[i])<1e-7),'BALANCE');
 const sway=recover(frame,frame.free(release));
 need(norm(combine(combine(first.u,locked.u,-1),sway.u,-1))<1e-10,'RELEASE_DISPLACEMENT');
 for(const [id,r]of first.end)
  need(norm(combine(combine(r,locked.end.get(id),-1),sway.end.get(id),-1))<1e-7,'RELEASE_ACTION');
 let prev=first,direct=null;
 for(let i=1;i<=12;i++){
  const {solve,mod}=tangent(frame,prev.end,n);
  const next=recover(frame,solve(all),fixed,mod);
  const axialResidual=Math.max(...frame.columns.map(({m})=>abs(next.end.get(m.id)[0]-prev.end.get(m.id)[0])));
  if(axialResidual<1e-8){
   need(norm(combine(next.balance,all,-1))<1e-7,'SECOND_EQUILIBRIUM');
   direct={...next,iterations:i,axialResidual,divisions:n};
   break;
  }
  prev=next;
 }
 need(direct,'NONCONVERGENCE');
 return {first,locked,sway,horizontal,direct,loads:loads35,release};
}
