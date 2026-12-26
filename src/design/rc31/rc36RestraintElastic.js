// R35 rigid diaphragms. Continuous Timoshenko column tangent, independent
// of the RC35 subelement interpolation. See docs/elastic/RC36-restraint.md.
import {matVec} from '../../solver/linear3dElement.js';
import {factor35,vector,add,combine,norm} from './rc35Frame.js';

const {PI,abs,min,max,sqrt,sin,cos}=Math;
const positive=v=>Number.isFinite(v)&&v>0;
export function require36(ok,code){if(!ok)throw Error('RC36_RESTRAINT_'+code);}

// End coordinates are chord slope d, mean rotation m, and half-difference t.
// Twice potential is T(d-m)^2 - PH d^2 + R t^2. The pole is the first
// instability with all end degrees of freedom held fixed.
export function tangent36(H,EI,S,P){
 require36([H,EI,S].every(positive)&&Number.isFinite(P)&&P>=0,'COLUMN_INPUT');
 const pole=1/(1/S+(H/(2*PI))**2/EI);
 require36(P<pole,'COLUMN_POLE');
 const c=1-P/S,z2=H*H*P/(4*EI*c),z=sqrt(z2),s=z?sin(z)/z:1,b=cos(z);
 const f=z2<.001?1/3-z2*(1/30-z2*(1/840-z2/45360)):(s-b)/z2;
 const T=H*s/(H*H/(4*EI*c)*f+b/S),R=4*EI/H*b/s;
 require36(positive(T)&&Number.isFinite(R)&&z<PI,'COLUMN_STIFFNESS');
 return {T,R,pole};
}

function planes(frame){
 const out=[];
 for(const e of frame.columns)for(const [axis,v,r,sign]of [['Mz',1,5,1],['My',2,4,-1]]){
  const {B,L:H,properties:p,shear}=e,EI=p.E*(v===1?p.Iz:p.Iy);
  const S=p.G*(v===1?shear.shearAreaY:shear.shearAreaZ);
  const ref=tangent36(H,EI,S,0),a=[],b=[],t=[];
  for(let j=0;j<frame.K.length;j++){
   const d=(B[v+6][j]-B[v][j])/H,m=sign*(B[r][j]+B[r+6][j])/2;
   const h=sign*(B[r+6][j]-B[r][j])/2;
   if(d-m)a.push([j,d-m]);
   if(d)b.push([j,d]);
   if(h)t.push([j,h]);
  }
  out.push({id:e.m.id,axis,v,r,sign,H,EI,S,ref,modes:[a,b,t]});
 }
 return out;
}

function assemble(frame,rows,forces,scale=1){
 const K=frame.K.map(row=>Float64Array.from(row)),mods=[];
 for(const row of rows){
  const {H,EI,S,ref,modes,id}=row,P=forces.get(id)*scale;
  const {T,R}=tangent36(H,EI,S,P),coeff=[T-ref.T,-P*H,R-ref.R];
  for(const [i,pairs]of modes.entries()){
   for(const [a,x]of pairs)for(const [b,y]of pairs)K[a][b]+=x*y*coeff[i];
  }
  mods.push({row,coeff});
 }
 return {K,mods};
}

// Unshifted Cholesky test. Bracket the first global instability before any
// internal pole. A failed model check must not be interpreted as buckling.
function stable(K){
 for(let i=0;i<K.length;i++){
  for(let j=0;j<=i;j++){
   let t=K[i][j];
   for(let k=0;k<j;k++)t-=K[i][k]*K[j][k];
   require36(Number.isFinite(t),'PIVOT');
   if(i===j){
    if(t<=0)return false;
    K[i][i]=sqrt(t);
   }else K[i][j]=t/K[j][j];
  }
 }
 return true;
}

function critical(frame,rows,forces){
 const ceiling=min(...rows.map(r=>r.ref.pole/forces.get(r.id)));
 const ok=v=>stable(assemble(frame,rows,forces,v).K);
 let lo=0,hi=ceiling*(1-1e-5);
 require36(positive(hi)&&ok(0)&&!ok(hi),'BRACKET');
 for(let n=0;n<48;n++){
  const mid=(lo+hi)/2;
  if(ok(mid))lo=mid;else hi=mid;
 }
 // Recheck well outside the floating point uncertainty of the root.
 require36(lo>0&&hi/lo-1<1e-10&&ok(lo*(1-1e-6))&&!ok(hi*(1+1e-6)),'ROOT');
 return {multiplier:(lo+hi)/2,firstInternal:ceiling};
}

// Apply one axial force to BOTH planes. Do not add an X and a Y axial
// resistance. The scaled lengths are a sensitivity, never a design k.
export function system36(frame,geometry){
 const rows=planes(frame),pc=new Map(),chart=new Map();
 const geom=geometry.map(g=>{
  const row=rows.find(r=>r.id===g.memberId&&r.axis===g.axis);
  require36(row&&abs(row.EI-.70*g.EcIg)<1e-7&&g.k>=1&&g.betaDs===0,'RIGIDITY');
  const pcFrame=PI**2*row.EI/(g.k*g.lu)**2;
  const id=g.memberId;
  chart.set(id,max(pcFrame,chart.get(id)??0));
  pc.set(id,max(g.pc7,g.pc8,pc.get(id)??0));
  return {...g,pcFrame};
 });
 require36(pc.size===18&&geom.length===36,'PLANES');
 const frameChart=critical(frame,rows,chart),swayChart=critical(frame,rows,pc);
 const fraction=min(1,Math.floor(frameChart.multiplier*1e6)/1e6);
 require36(fraction>0&&stable(assemble(frame,rows,chart,fraction).K),'TRIAL_STABILITY');
 const geometry36=geom.map(g=>{
  const trialK=g.k/sqrt(fraction),trialLength=trialK*g.lu;
  return {...g,trialK,trialLength,trialSlenderness:trialLength/g.r,
   trialPc7:g.pc7*fraction,trialPc8:g.pc8*fraction,trialPcFrame:g.pcFrame*fraction};
 });
 return {rows,geometry:geometry36,stability:{frameChart,swayChart,fraction,
  scale:1/sqrt(fraction),trialAccepted:false}};
}

// Assemble the original load vector from the frozen model. The resulting
// first-order forces are used to validate the source and drive beam transfer.
function loading(frame,{model,combo}){
 const all=vector(63),lateral=vector(63),fixed=new Map(),wind=[];
 for(const item of model.loads){
  const factor=combo.factors[item.case];
  if(!factor)continue;
  if(item.type==='udl'){
   const e=frame.slots.get(item.member),w=item.w*factor;
   require36(e&&!e.col&&item.dir==='-z'&&positive(w),'LINE_LOAD');
   const a=w*e.L/2,b=a*e.L/6;
   const force=[0,a,0,0,0,b,0,a,0,0,0,-b];
   if(!fixed.has(item.member))fixed.set(item.member,vector(12));
   add(fixed.get(item.member),force);
   add(all,matVec(e.bt,force),-1);
   continue;
  }
  const node=frame.nodes.get(item.node),slot=frame.map.get(item.node);
  require36(item.type==='nodal'&&node&&positive(item.P),'POINT_LOAD');
  if(!slot){
   require36(node.support==='fixed'&&item.dir==='-z','SUPPORT_LOAD');
   continue;
  }
  const p=factor*item.P*(item.dir[0]==='-'?-1:1);
  if(item.dir==='-z')all[slot.z]+=p;
  else{
   const j='xy'.indexOf(item.dir[1]);
   require36(j>=0,'LATERAL_LOAD');
   lateral[slot.d+j]+=p;
   lateral[slot.d+2]+=p*(j===0?-slot.dy:slot.dx);
   wind.push({z:node.z,p,j});
  }
 }
 add(all,lateral);
 return {all,lateral,fixed,wind};
}

function recover(frame,u,fixed,mods=[]){
 const end=new Map(),balance=vector(63);
 for(const e of frame.elements)end.set(e.m.id,matVec(e.kb,u));
 for(const {row,coeff}of mods){
  const {id,H,sign,v,r,modes}=row,f=end.get(id);
  const [a,b,t]=modes.map((pairs,i)=>coeff[i]*pairs.reduce((s,[j,x])=>s+x*u[j],0));
  f[v]-=(a+b)/H;f[v+6]+=(a+b)/H;
  f[r]-=sign*(a+t)/2;f[r+6]+=sign*(t-a)/2;
 }
 for(const e of frame.elements){
  const f=end.get(e.m.id);
  add(balance,matVec(e.bt,f));
  if(fixed?.has(e.m.id))add(f,fixed.get(e.m.id));
  require36(abs(f[0]+f[6])<1e-8&&(e.col||abs(f[0])<1e-8),'AXIAL');
 }
 return {u,end,balance};
}

export function initial36(frame,c){
 const loads=loading(frame,c),{all,fixed,lateral}=loads;
 const first=recover(frame,frame.free(all),fixed);
 const locked=recover(frame,frame.locked(all),fixed);
 const horizontal=recover(frame,frame.free(lateral));
 const sway=recover(frame,combine(first.u,locked.u,-1));
 require36(norm(combine(first.balance,all,-1))<1e-7,'FIRST_BALANCE');
 return {first,locked,horizontal,sway,loads};
}

// Start with the reported eight-division axial forces. Re-equilibrate the
// continuous tangent until both force and joint residuals are small.
export function direct36(frame,rows,analysis,source){
 let forces=new Map(source.stories.flatMap(s=>s.columns.map(q=>[q.memberId,q.Pdirect])));
 require36(forces.size===18&&[...forces.values()].every(positive),'AXIAL_SEED');
 const {all,fixed}=analysis.loads;
 for(let n=1;n<=12;n++){
  const {K,mods}=assemble(frame,rows,forces);
  const direct=recover(frame,factor35(K)(all),fixed,mods);
  const next=new Map(frame.columns.map(({m})=>[m.id,direct.end.get(m.id)[0]]));
  const gap=max(...[...forces].map(([k,v])=>abs(v-next.get(k))));
  require36([...next.values()].every(positive)&&norm(combine(direct.balance,all,-1))<1e-7,'SECOND_BALANCE');
  if(gap<1e-9)return {...direct,iterations:n,axialResidual:gap};
  forces=next;
 }
 throw Error('RC36_RESTRAINT_CONVERGENCE');
}
