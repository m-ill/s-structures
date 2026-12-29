// C39 only. Conditional load path, not a limit on plastic redistribution.
// Units kN and m in the frame, N and mm for the bar and section checks.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {C39,trial39} from '../../src/design/rc39/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {sectionMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {geometry39,resistance39} from '../../src/design/rc39/bounds.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35,factor35,add,vector,matrix,norm} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {transfer35,transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {localK12,matVec,matMul} from '../../src/solver/linear3dElement.js';
import {localCompressionGeometricStiffness12} from '../../src/solver/geometricStiffness.js';

const {abs,max,min,sqrt,hypot}=Math;
const list=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
const sum=(a,fn)=>a.reduce((s,v,i)=>s+fn(v,i),0);
const plus=(p,q,k=1)=>p.map((x,i)=>x+k*q[i]);
const prod=(a,b)=>sum(a,(t,i)=>t*b[i]);
const near=(x,y=0,t=1e-7)=>assert(abs(x-y)<t,JSON.stringify({x,y,t}));
const zero=(x,t)=>near(norm(x),0,t);
const source='960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb';
const d=437,offset=.45;

// Unlike the sequential condensation in the frame analysis, eliminate
// all midpoints in balanced pairs. Save the interpolation at each split.
function condensed(e,P){
 const L=e.L/8,{E,G,A,Iy,Iz,J}=e.properties;
 const shear={enabled:true,phiY:64*e.shear.phiY,phiZ:64*e.shear.phiZ};
 const kg=localCompressionGeometricStiffness12(P,L,shear);
 let K=localK12(E,G,A,Iy,Iz,J,L,shear.phiY,shear.phiZ).map((r,i)=>plus(r,kg[i],-1));
 const levels=[];
 for(let i=0;i<3;i++){
  const solve=factor35(list(6,a=>list(6,b=>K[a][b]+K[a+6][b+6])));
  const A=list(12,a=>list(6,b=>a<6?K[a][b+6]:K[a][b]));
  const X=A.map(v=>solve(v).map(x=>-x));
  levels.unshift(list(6,a=>list(12,b=>X[b][a])));
  K=list(12,a=>list(12,b=>((a<6)===(b<6)?K[a][b]:0)+prod(A[a],X[b])));
 }
 return {kb:matMul(K,e.B),levels};
}

// S = x_i + x_j for signed end actions at the faces. Changes of
// (S/clear) are circulations on the 2-by-3 grid at fixed column Pu.
// Each row gives a beam's coefficients for the two cell circulations.
const cycles=[[1,0],[-1,1],[0,-1],[-1,0],[0,-1],[1,0],[0,1]];
function loadsForBeam(e,state,M){
 const v=state.end.get(e.m.id),a=offset,L=e.L,l=L-2*a,w=(v[1]+v[7])/L;
 const x=v[5]-a*v[1]+w*a*a/2,y=v[11]+a*v[7]-w*a*a/2;
 near(x+y,l*(v[1]-v[7])/2);
 zero([v[0],v[2],v[3]+v[9],v[4],v[6],v[8],v[10]]);
 assert(w>0&&max(abs(x),abs(y))<M);
 const base=plus(e.B[1],e.B[7],-1);
 const r=plus(base,plus(e.B[5],e.B[11]),a).map(v=>v/l);
 return {x,y,M,l,S:x+y,Q:[5,11].map(i=>plus(r,e.B[i]).map(v=>-v))};
}

function polygon(rows){
 // Intersections with S=0 are essential: each objective also kinks
 // at the switch between the active i and j face bounds.
 const limits=rows.map(({l,M,S},i)=>({a:cycles[i][0]*l,b:cycles[i][1]*l,
  cuts:[-2*M-S,-S,2*M-S]}));
 const points=[];
 for(let i=0;i<7;i++)for(let j=0;j<i;j++){
  const u=limits[i],v=limits[j],D=u.a*v.b-v.a*u.b;
  if(!D)continue;
  for(const r of u.cuts)for(const s of v.cuts){
   const x=(r*v.b-s*u.b)/D,y=(s*u.a-r*v.a)/D;
   const S=rows.map((z,k)=>z.S+limits[k].a*x+limits[k].b*y);
   if(S.some((t,k)=>abs(t)>2*rows[k].M+1e-8))continue;
   const centre=[],radius=[];
   S.forEach((t,k)=>{
    centre.push(t/2-(rows[k].x+rows[k].y)/2);
    radius.push(max(0,rows[k].M-abs(t)/2));
   });
   points.push({centre,radius});
  }
 }
 assert(points.length>=3);
 return {points,diff:rows.map(r=>(r.y-r.x)/2)};
}

// Exact maximum absolute affine response over the three independent
// floor polytopes. 0 = reference, 1..42 = increments at beam faces.
// 43 = unit change in the full vector of imposed horizontal loads.
function support(floors){
 return v=>{
  let hi=v[0],lo=-v[0];
  for(let j=0;j<3;j++){
   const {points,diff}=floors[j],c=vector(7),w=vector(7);
   let shift=0,p=-Infinity,q=-Infinity;
   for(let i=0;i<7;i++){
    const k=1+j*14+2*i,a=v[k],b=v[k+1];
    c[i]=a+b;w[i]=abs(a-b);shift+=(a-b)*diff[i];
   }
   for(const {centre,radius} of points){
    let s=0,t=0;
    for(let i=0;i<7;i++){s+=c[i]*centre[i];t+=w[i]*radius[i];}
    p=max(p,s+t);q=max(q,t-s);
   }
   hi+=shift+p;lo+=q-shift;
  }
  const value=max(hi,lo);
  assert(Number.isFinite(value)&&value+1e-7>=abs(v[0]));
  return value;
 };
}

function beamOrder(frame){
 const items=[];
 for(let i=1;i<=3;i++){
  const names=[...list(3,k=>'BX'+i+k),...list(4,k=>'BY'+i+(k>>1)+(k%2))];
  const group=names.map(id=>frame.slots.get(id));
  for(let p=0;p<2;p++){
   const balance=vector(63);
   group.forEach((e,j)=>add(balance,plus(e.B[1],e.B[7],-1),cycles[j][p]));
   zero(balance);
  }
  items.push(...group);
 }
 return items;
}
function condensedCase(frame,beams,geometry,state,applied,route){
 const direct=route==='direct',K=matrix(63),balance=vector(63);
 for(const e of frame.elements){
  const v=state.end.get(e.m.id);
  add(balance,matVec(e.bt,v));
  if(e.col)continue;
  // Keep the physical GJ/L torsional spring and remove beam bending.
  for(const i of [3,9])for(const [r,f] of e.sparse[i])add(K[r],e.kb[i],f);
 }
 // Keep the secondary floor actions of the magnified solution. In the
 // direct solution use the global load, with P-delta already in K.
 const ext=Float64Array.from(applied.lateral);
 if(!direct)for(const {story,fx,fy,rz} of state.extra){
  const d=(story-1)*21;
  ext[d]+=fx;ext[d+1]+=fy;ext[d+2]+=rz;
 }
 // Applied vertical joint forces exclude beam fixed-end loads.
 const full=plus(ext,applied.vertical);
 for(const e of beams)add(full,matVec(e.bt,applied.fixed.get(e.m.id)));
 const err=norm(plus(balance,full,-1));
 near(err);
 const posts=frame.columns.map(e=>{
  const v=state.end.get(e.m.id),P=v[0];
  const {kb,levels}=direct?condensed(e,P):{kb:e.kb,levels:null};
  if(direct)zero(plus(v,matVec(kb,state.u),-1),1e-6);
  for(let i=0;i<12;i++)for(const [r,f] of e.sparse[i])add(K[r],kb[i],f);
  return {e,v,P,kb,levels};
 });
 const rows=beams.map(e=>loadsForBeam(e,state,
  max(...geometry.get(e.m.id).faces.map(f=>f.intercept))/1e6));
 const floors=list(3,i=>polygon(rows.slice(i*7,i*7+7)));
 const bound=support(floors),solve=factor35(K);
 const rhs=[...rows.flatMap(z=>z.Q),applied.lateral],sol=rhs.map(solve);
 const cols=(A,base)=>A.map((row,i)=>[base[i],...sol.map(u=>prod(row,u))]);
 // Check all vertical reaction constraints for every circulation. A free
 // change of a single face moment alone does not preserve column Pu.
 for(const p of posts){
  const {e,kb,v,P}=p,F=cols(kb,v);
  const U=cols(e.B,direct?matVec(e.B,state.u):vector(12));
  const axial=F[0].slice();axial[0]=0;
  near(bound(axial));
  for(const [r,s,k] of [[5,1,1],[4,2,-1]]){
   const moment=plus(F[r],F[r+6]);
   const correction=plus(U[s+6],U[s],-1);
   zero(plus(plus(moment,F[s],-k*e.L),correction,direct?k*P:0));
  }
  for(const i of [0,1,2,3])zero(plus(F[i],F[i+6]));
  p.F=F;p.U=U;
 }
 const torque=beams.map(e=>cols([e.kb[3]],[state.end.get(e.m.id)[3]])[0]);
 // Explicitly balance all floor FX,FY,MZ resultants of each increment.
 // Floor Rz includes both column twist and eccentric shears.
 let residual=0;
 for(let i=0;i<3;i++)for(let k=21*i;k<21*i+3;k++){
  const s=vector(44);
  for(const p of posts)for(let j=0;j<12;j++)if(p.e.B[j][k])add(s,p.F[j],p.e.B[j][k]);
  residual=max(residual,abs(s[0]-ext[k]),abs(s[43]-applied.lateral[k]),norm(s.slice(1,43)));
 }
 near(residual);
 return {posts,bound,torque,err,residual,rows};
}

// Bound the gap to the full column chord. For each subelement the
// displacement relative to its chord is a cubic Hermite polynomial.
// The endpoint slope corrections are bounded by the largest rotation
// relative to the chord, since phi>=0. |h10|+|h11| <= 1/4.
function eccentricity({levels,U,e},bound){
 if(!levels)return 0;
 let points=[U.slice(0,6),U.slice(6)];
 for(const split of levels){
  const next=[points[0]];
  for(let j=1;j<points.length;j++){
   next.push(matMul(split,[...points[j-1],...points[j]]),points[j]);
  }
  points=next;
 }
 const l=e.L/8;
 let mm=0;
 for(const [s,r,sign] of [[1,5,1],[2,4,-1]]){
  const slope=plus(points[8][s],points[0][s],-1);
  let chord=0,rot=0;
  for(let j=1;j<=8;j++){
   const x=points[j-1],y=points[j];
   chord=max(chord,bound(plus(plus(y[s],points[0][s],-1),slope,-j/8)));
   const q=plus(y[s],x[s],-1);
   for(const t of [x,y])rot=max(rot,bound(plus(t[r],q,-sign/l)));
  }
  mm+=chord+rot*l/4;
 }
 return mm;
}

// Separate nominal uniaxial strength landmarks, not design allowables.
function capacity(P,bars,fy){
 let lo=90,hi=150,M,N;
 for(let i=0;i<45;i++){
  const c=(lo+hi)/2,a=.8*c;
  N=34*a*900;M=N*(450-a/2);
  for(const {x,A} of bars){
   const f=A*(max(-fy,min(400,660*(1-x/c)))-(x<=a?34:0));
   N+=f;M+=f*(450-x);
  }
  if(N<P*1000)lo=c;else hi=c;
 }
 near(N/1000,P);
 return M/1e6;
}
// Diagnostic first tensile yield in a transformed, cracked section.
// Local axes are reflected/swapped into alpha in [0,1/2]. Plane strain
// and a linear concrete compression law without any concrete tension.
// The interval scan covers c and alpha, not just sampled neutral axes.
function firstYield(bars,eps){
 const E=30008,Es=200000,n=1024,dc=.5;
 const area=sum(bars,b=>b.A),I=sum(bars,b=>b.A*(b.x-450)**2);
 near(area,8650);near(sum(bars,b=>b.A*(b.x-450)*(b.y-450)),0,1e-5);
 near(sum(bars,b=>b.A*(b.y-450)**2),I,1e-5);
 for(const key of ['x','y'])near(sum(bars,b=>b.A*b[key]),450*area);
 let yieldMoment=Infinity,stress=0,nearAxis=Infinity,oblique=Infinity;
 for(let j=0;j<n;j++){
  const a=(j+.5)/(2*n),b=1-a,err=900/(4*n);
  const C=c=>(c**3-max(0,c-a*900)**3)/(6*a*b);
  const Q=c=>(c**4-max(0,c-a*900)**4)/(24*(a*b)**2)-900*max(0,c-a*900)**3/(6*a*b);
  const ranges=bars.map(({x,y,A})=>{
   const z=a*x+b*y,r=abs(x-y)/(4*n);
   return {A,z,lo:z-r-eps,hi:z+r+eps,r,t:x+y-900,Y:y-450};
  });
  for(let c=100;c<305;c+=dc){
   const h=c+dc,low=c-err,high=h+err;
   let replHi=0,replLo=0,loss=0,steel=I,lossY=0,steelY=b*I;
   for(const {A,z,lo,hi,r,t,Y} of ranges){
    const displaced=A*max(0,h-lo);
    replHi+=displaced;replLo+=A*max(0,c-hi);
    loss+=max(0,2*eps-t)*displaced;
    // The nominal steel moment is Es*I*curvature by square symmetry.
    const distance=max(abs(c-z),abs(h-z))+r+eps;
    steel-=A*eps*(abs(t)+2*distance);
    steelY-=A*eps*(abs(Y)+distance);
    lossY+=max(0,eps-Y)*displaced;
   }
   const k0=.002/(776.6+eps-c),k1=.002/(776.6-eps-h);
   const p0=E*(C(low)-replHi)+Es*area*(c-450-eps);
   const p1=E*(C(high)-replLo)+Es*area*(h-450+eps);
   if(c===100)assert(k1*p1<40000);
   if(h===305)assert(k0*p0>600000);
   if(k1*p1<40000||k0*p0>600000)continue;
   // Both C = integral (c-z)+ and Q = integral (x+y)(c-z)+
   // have nonnegative weights. Bound the two terms independently.
   const m=k0*(Es*steel+E*(900*C(low)-Q(high)-loss))/1e6;
   yieldMoment=min(yieldMoment,m);stress=max(stress,E*h*k1);
   if(a<.125){
    const Qy=(high**4-max(0,high-a*900)**4)/(24*a*b*b);
    nearAxis=min(nearAxis,k0*(Es*steelY+E*(450*C(low)-Qy-lossY))/1e6);
   }else oblique=min(oblique,m);
  }
 }
 assert(Number.isFinite(yieldMoment)&&yieldMoment>0&&stress<40);
 return {yieldMoment,stress,nearAxis,oblique};
}

const group=()=>({count:0,shear:0,shearXY:0,twist:0,stress:0,stressXY:0,pair:0,ratio:0,over:0,
 addLongitudinal:0,overThreshold:0,columnMoment:0,extraPDelta:0,
 nominal:Infinity,probable:Infinity,withPerturbation:0,exceedsYield:0,offsetUnproved:0,singleMoment:0,offsetRefined:0,
 beamCount:0,beamTwist:0,beamThreshold:0});
function summarize(totals,post,bound,geo,bars,nominal,perturbed,trace){
 const {F,P,e}=post;
 assert(P>=40&&P<=600);
 const g=geo.get(e.m.id),t=totals[Number(e.m.id[1])-1];
 const m=capacity(P,bars,400),pr=capacity(P,bars,500);
 const torque=bound(F[3]),V=F.slice(1,3).map(bound);
 const id=e.m.id;
 trace(id,'twist',torque,F[3]);
 for(const [i,value] of V.entries())trace(id,'shear',value,F[i+1]);
 for(const i of [4,5,10,11])trace(id,'endMoment',bound(F[i]),F[i]);
 const extra=P*eccentricity(post,bound);
 let both=0,plusLoad=0;
 for(const i of [4,10])for(const sign of [-1,1]){
  const v=plus(F[i],F[i+1],sign),limit=bound(v);
  both=max(both,limit);plusLoad=max(plusLoad,limit+abs(v[43]));
 }
 both+=extra;
 const oneAxis=max(...[4,5,10,11].map(i=>bound(F[i])))+extra;
 t.singleMoment=max(t.singleMoment,oneAxis);
 t.offsetRefined+=Number(oneAxis>=perturbed.nearAxis||both>=perturbed.oblique);
 const check=resistance39(g,max(...V),torque,d);
 const threshold=.75*sqrt(40)/12*(900**4/3600)*sqrt(1+P*1000/(900**2*sqrt(40)/3))/1e6;
 t.count+=2;
 t.shear=max(t.shear,...V);t.shearXY=max(t.shearXY,hypot(...V));
 t.twist=max(t.twist,torque);t.extraPDelta=max(t.extraPDelta,extra);
 t.overThreshold+=Number(torque>=threshold);
 t.addLongitudinal=max(t.addLongitudinal,check.longitudinal);
 t.stressXY=max(t.stressXY,resistance39(g,hypot(...V),torque,d).stress);
 for(const k of ['ratio','pair','stress'])t[k]=max(t[k],check[k]);
 for(const v of V)t.over+=Number(resistance39(g,v,torque,d).ratio>1);
 t.columnMoment=max(t.columnMoment,both);
 t.withPerturbation=max(t.withPerturbation,plusLoad);
 t.nominal=min(t.nominal,m);t.probable=min(t.probable,pr);
 t.exceedsYield+=Number(both>=nominal.yieldMoment);
 t.offsetUnproved+=Number(both>=perturbed.yieldMoment);
}

function main(){
 assert.equal(C39,source);
 const model=trial39(),frame=frame35(model),solver=transferSolver(frame);
 const sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')},8).first;
 const members=sectionMembers(model,'D16'),beams=beamOrder(frame),geo=new Map();
 for(const m of members.values())geo.set(m.id,geometry39(m,m.axes[0]));
 const bars=members.get('C100').bars.map(b=>({x:450+1000*b.y,y:450+1000*b.z,A:b.area*1e6}));
 const nominal=firstYield(bars,0),perturbed=firstYield(bars,5);
 const cases=studyCases(model,true),seen=new Set();
 const result={source,designTransfer:false,conditional:true,d,nominal,perturbed,
  equilibrium:0,diaphragm:0,witness:{},routes:{direct:list(3,group),sway:list(3,group)}};
 for(const c of cases){
  const a=solve35(frame,c,8);
  const sway=transfer35(frame,solver,a,storyResults(frame,c,geometry,a,dead));
  seen.add(c.comboId+'/'+c.offset);
  for(const [route,state] of [['direct',a.direct],['sway',sway]]){
   const set=result.routes[route];
   const {posts,bound,err,residual,torque,rows}=condensedCase(frame,beams,geo,state,a.loads,route);
   result.equilibrium=max(err,result.equilibrium);
   result.diaphragm=max(residual,result.diaphragm);
   const trace=(id,kind,value,objective)=>{
    const floor=id.startsWith('C')?id[1]:id[2];
    const key=route+'/'+floor+'/'+kind;
    if(value>(result.witness[key]?.value??-1))result.witness[key]={
     combo:c.comboId,offset:c.offset,id,value,objective:objective.slice(0,43),
     faces:rows.map(({x,y,M})=>[x,y,M])
    };
   };
   for(const p of posts)summarize(set,p,bound,geo,bars,nominal,perturbed,trace);
   beams.forEach((e,i)=>{
    const {B,H}=members.get(e.m.id),t=set[Math.floor(i/7)];
    const limit=.75*sqrt(40)/12*(B*H)**2/(2*(B+H))*1000;
    const twist=bound(torque[i]);
    trace(e.m.id,'beamTwist',twist,torque[i]);
    t.beamCount++;t.beamTwist=max(t.beamTwist,twist);
    t.beamThreshold+=Number(twist>=limit);
   });
  }
 }
 assert.equal(frameHash(model),source);
 assert.equal(seen.size,100);
 for(const rows of Object.values(result.routes))for(const t of rows){
  assert.equal(t.count,1200);assert.equal(t.beamCount,700);
  assert(t.columnMoment<t.nominal&&t.nominal<t.probable);
  assert(t.beamThreshold===700&&t.overThreshold===600);
  assert(t.stressXY<1&&t.ratio<1&&t.over===0);
  assert(t.offsetRefined===0&&t.exceedsYield===0);
  near(t.ratio,400/437);
 }
 assert.equal(Object.keys(result.witness).length,24);
 // The deliberately enlarged external action cannot inherit the
 // nominal argument; keep the failing perturbation in the evidence.
 // Fix both reference values per path. X1/Y1 now use the realigned
 // cage. Their face bounds change even with unchanged frame loads.
 const peaks={direct:[291.26447461,414.09790721],sway:[291.50974167,413.44004953]};
 for(const [route,t] of Object.entries(result.routes)){
  assert(t[0].withPerturbation>nominal.yieldMoment&&t[2].offsetUnproved>0);
  near(t[1].shear,peaks[route][0],1e-5);
  near(t[1].twist,peaks[route][1],1e-5);
 }
 return result;
}
const [check,flag,file,...other]=process.argv.slice(2);
assert(check==='--check'&&(!flag||(flag==='--output'&&file))&&!other.length);
const result=main();
if(file)writeFileSync(file,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
delete result.witness;
console.log(JSON.stringify(result,null,2));
