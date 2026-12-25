// KDS 14 20 20 4.4.7(5) study. Prescribe the signed column end
// increments; solve beam flexure, torsion and column axial compatibility.
// This is not a second application of geometric stiffness.
import {matVec} from '../../solver/linear3dElement.js';
import {require35 as need} from './rc35Models.js';
import {rest,add,combine,factor35,matrix,vector,norm} from './rc35Frame.js';
import {physicalEnds} from './rc35Stories.js';

const {abs,max}=Math;
function sumInto(K,e,indices){
 for(const i of indices)for(const [a,t]of e.sparse[i])
  for(const b of rest)K[a][b]+=t*e.kb[i][b];
}
export function transferSolver(frame){
 const K=matrix(63);
 for(const e of frame.elements){
  // Do not reintroduce flexural springs at prescribed column ends.
  sumInto(K,e,e.col?[0,6]:Array.from({length:12},(_,i)=>i));
 }
 return factor35(K,rest);
}

export function couple(myI,mzI,myJ,mzJ,L){
 need([myI,mzI,myJ,mzJ,L].every(Number.isFinite)&&L>0,'COUPLE');
 const y=(mzI+mzJ)/L,z=-(myI+myJ)/L;
 return [0,y,z,0,myI,mzI,0,-y,-z,0,myJ,mzJ];
}

export function transfer35(frame,solver,analysis,stories,method='deltaS'){
 const b=vector(63),change=new Map();
 const factors=new Map(stories.map(s=>[s.story+s.direction,s[method]]));
 need(stories.length===6&&factors.size===6&&[...factors.values()].every(n=>Number.isFinite(n)&&n>=1),'SWAY_FACTORS');
 for(const e of frame.columns){
  const id=e.m.id,ms=analysis.sway.end.get(id);
  const x=factors.get(id[1]+'X')-1,y=factors.get(id[1]+'Y')-1;
  const v=couple(y*ms[4],x*ms[5],y*ms[10],x*ms[11],e.L);
  change.set(id,v);add(b,matVec(e.bt,v),-1);
 }
 const u=solver(b),balance=vector(63),base=vector(6),balanced=vector(6);
 const end=new Map(),sumP=[0,0,0];
 let elementError=0;
 function checkGlobal(x,y,z,f){
  add(balanced,[f[0],f[1],f[2],f[3]+y*f[2]-z*f[1],f[4]+z*f[0]-x*f[2],f[5]+x*f[1]-y*f[0]]);
 }
 for(const e of frame.elements){
  const {m,L}=e,id=m.id,elastic=matVec(e.kb,u);
  const v=e.col?change.get(id):elastic;
  if(e.col){
   v[0]=elastic[0];v[6]=elastic[6];
   sumP[Number(id[1])-1]+=v[0];
   if(frame.nodes.get(m.n1).support==='fixed'){
    const f=matVec(e.rt,v).slice(0,6),n=frame.nodes.get(m.n1);
    add(base,f);checkGlobal(n.x,n.y,n.z,f);
   }
  }else change.set(id,v);
  const err=norm([v[0]+v[6],v[1]+v[7],v[2]+v[8],v[3]+v[9],
   v[4]+v[10]-v[8]*L,v[5]+v[11]+v[7]*L]);
  elementError=max(elementError,err);
  const total=combine(analysis.first.end.get(id),v);
  need(e.col?total[0]>0:abs(total[0])<1e-7,'TRANSFER_AXIAL');
  end.set(id,total);
  add(balance,matVec(e.bt,v));
 }
 const floors=frame.map;
 const extra=[];
 for(let i=0;i<3;i++){
  const id=[...floors].find(([,s])=>s.d===21*i)[0],n=frame.nodes.get(id);
  const [fx,fy,rz]=balance.slice(21*i,21*i+3);
  checkGlobal(n.x,n.y,n.z,[fx,fy,0,0,0,rz]);
  extra.push({story:i+1,reference:id,fx,fy,rz});
 }
 const jointError=max(...rest.map(i=>abs(balance[i]))),globalError=norm(balanced);
 // In-plane diaphragm resultants are the implied secondary actions.
 // They are retained, not discarded as if the first-order loads balance.
 need(max(elementError,jointError,globalError,norm(sumP))<1e-7,'TRANSFER_EQUILIBRIUM');
 if(method==='deltaS')for(const s of stories)for(const c of s.columns){
  const a=physicalEnds(end.get(c.memberId),c.axis);
  need(norm(combine(a,c.amplified,-1))<1e-8,'PRESCRIBED_ENDS');
 }
 return {end,change,extra,base:[...base],jointError,globalError,elementError,axialError:norm(sumP)};
}
