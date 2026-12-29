// Synthetic C39 only. Coordinates mm, force kN, moment kN m, stress MPa.
// Run at the S-Structures repository root. Writes no source file.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cage39,cageStations39,columns39,cageCheck39} from '../../src/design/rc39/cage.js';
import {kdsStressBlock} from '../../src/design/rc/kdsStrength.js';
import {sectionStressBlockResponse} from '../../src/design/rc/providedSection.js';
const [file,...extra]=process.argv.slice(2);
assert.ok(file&&!extra.length,'rc39-material.mjs <actions/raw.json>');
const raw=JSON.parse(readFileSync(file,'utf8'));
assert.equal(raw.schema,'C39');
assert.equal(raw.source,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
const {sqrt,abs,hypot,max,min,PI,cos}=Math;
const sum=(a,f)=>a.reduce((s,r)=>s+f(r),0);
const ruler=cage39(),B=900,di=437,fy=500,phi=.75;
const {Aoh,ph,credit}=ruler;
const S=Aoh-5*ph,p=ph+10*PI,Av=credit.projectedMinimum,one=198.6;
const y=columns39().map(r=>({x:450+r.y,A:r.area})).sort((a,b)=>a.x-b.x);
const z=y[0].x+5/9;
const M0=17*B*z*z+sum(y,r=>r.A*max(400*(z-r.x+5),500*(r.x+5-z)));
const a=raw.rows.map(r=>{
 const f=Number(r.id[1]),P=r.Pu,t=r.T*1e6,L=r.L;
 const V=max(r.Vu,2*(M0+1000*P*(450-z))/1e6/L);
 return {f,P,t,L,V,Vu:r.Vu,nominal:r.Ve,key:[r.id,r.i,r.route,r.axis].join('/'),tau:t*p/(1.7*S*S),q:t/(phi*fy*.85*S)};
});
assert(a.every(r=>r.t>=0&&r.P>0));
assert.equal(a.length,7200);assert.equal(new Set(a.map(r=>r.key)).size,a.length);
const stations=cageStations39(true);
const dense=[100,0,0];
for(const [i,h] of stations.entries())if(i>0&&h.floor>=2){
 const l=stations[i-1];
 if(l.zone==='shaft'||h.zone==='shaft')dense[h.floor-1]=max(dense[h.floor-1],h.z-l.z+10);
}
const panels=[1,2,3].map(f=>stations.filter(h=>h.floor===f&&h.zone==='panel').map(h=>h.z));
const spans=panels.slice(1).map((zs,i)=>zs[0]-panels[i].at(-1));
assert.deepEqual(spans,[2311.5,2310]);
assert.ok(spans.every((l,i)=>abs(dense[i+1]-l/33-10)<1e-8));
const floors=[1,2,3].map(f=>a.filter(r=>r.f===f));
function inv(r,V0=r.V,s=100,d=di,F=40){
 const {tau,q}=r,Q=V0*1000,x=phi*2*min(8.4,sqrt(F))/3,u=sqrt(x*x-tau*tau);
 const fS=4*((Q/(B*d))**2+tau**2),vmax=.2*(1-F/250)*F;
 const dS=Q/(B*u),dV=Q/(phi*vmax*B),dF=Q/(phi*fy*(Av/s-q));
 const zS=Q/u,zV=Q/(phi*vmax),zA=max(zS,zV),qA=Q/(phi*fy*d)+q;
 const b0=zA/d,bSquare=13+sqrt(13**2+2*zA);
 const sFlow=Av/qA;
 const vS=hypot(Q/(B*d),tau)/x,vF=s/sFlow,vR=Q/(phi*fy*d*(Av/s-q));
 const vmaxR=Q/(phi*vmax*B*d),vTotal=max(vS,vF,vR,vmaxR,4*s/d,q*s/(2*one));
 return {fS,dS,dV,dF,dAll:max(dS,dV,dF,4*s),b0,bSquare,bSquareAll:max(bSquare,2*(dF+13)),
   sFlow,AvReq:s*qA,vS,vF,vR,vmaxR,vTotal,exceeds:+(vTotal>1),pureExceeds:+(max(vmaxR,4*s/d,Q*s/(phi*fy*d*Av))>1),pureRatio:max(vmaxR,4*s/d,Q*s/(phi*fy*d*Av))};
}
function extrema(rows,fn){
 const t=rows.map(fn),ret={};
 for(const k of Object.keys(t[0]))ret[k]=k==='exceeds'||k==='pureExceeds'?sum(t,r=>r[k]):(k==='sFlow'?min:max)(...t.map(r=>r[k]));
 return ret;
}
function frozen(rows,F=40,d=di,s=100,source='V'){return extrema(rows,r=>inv(r,r[source],s,d,F));}
function round(k,v){return typeof v==='number'?Math.round(v*1e7)/1e7:v}
const labels=new Map();
for(const row of raw.rows){
 assert.ok(/^C[1-3][01][012]$/.test(row.id)&&Number.isInteger(row.i)&&row.i>=0&&row.i<100);
 assert.ok(['direct','sway'].includes(row.route)&&['X','Y'].includes(row.axis));
 assert.ok([row.Pu,row.T,row.L,row.Vu,row.Ve].every(Number.isFinite));
 assert.ok(row.Pu>0&&row.T>=0&&row.Vu>=0&&row.Ve>=row.Vu);
 const {i,id,Pu,delta,signedV,endMom:[m0,m1]}=row,f=Number(id[1]);
 const h=f===1?3.6:3;
 assert.ok([m0,m1,signedV,delta].every(Number.isFinite));
 assert.ok(abs(m1-m0+Pu*delta-h*signedV)<1e-6&&abs(abs(signedV)-row.Vu)<1e-6);
 assert.ok(abs([3.2525,2.28,2.25][f-1]-row.L)<1e-8&&abs(row.d-568.16998646)<1e-6);
 const threshold=phi*sqrt(40)/12*(B**3/4)*sqrt(1+3*Pu*1000/(B*B*sqrt(40)));
 assert.ok(row.T*1e6<threshold&&abs(row.T*1e6/threshold-row.threshold)<1e-10);
 const key=JSON.stringify([row.combo,row.e]);
 assert.ok(row.combo&&[0,.05,-.05].includes(row.e)&&(!labels.has(i)||labels.get(i)===key));
 labels.set(i,key);
}
assert.equal(new Set(labels.values()).size,100);
const out={source:raw.source,status:'REVIEW_REQUIRED',adopted:false,designTransferAllowed:false,
 fabricationApproved:false,sourceRowsReclassified:0,loadModelUpdated:false,Av,S,p,dense,round:[]};
for(const [i,rows]of floors.entries()){
 const base=frozen(rows),nom=frozen(rows,40,di,100,'nominal'),tight=frozen(rows,40,di,dense[i]);
 const peak=rows.reduce((p,r)=>inv(r).vS>inv(p).vS?r:p);
 out.round.push({story:i+1,peak,base,nom,tight,measured:frozen(rows,40,450,dense[i])});
}
assert(abs(out.round[1].base.vS-1.260532)<1e-6);
assert.deepEqual(out.round.map(t=>t.base.exceeds),[0,2400,2400]);
// Parallel stress field. x is the depth from compression edge. Concrete
// force K*c kN, centroid lambda*c. Rectangular blocks at KDS table values,
// analytical integral of the parabolic-rectangular law between table values.
function profile(fc,explicit=false){
 const props=kdsStressBlock(fc);
 const par=explicit||props.kind==='parabolic-linear';
 const e=props.epscu,G=e*200000,r=(.002+(fc-40)/100000)/e;
 const n=min(2,1.2+1.5*((100-fc)/60)**4);
 const k0=par?1-r/(n+1):props.beta,lambda=par?(.5-r*(1-r)/(n+1)-r*r/(n+2))/k0:props.beta/2;
 const sig=fc*(par?.85:props.alpha),K=B*sig*k0/1000;
 const limit=par?1:props.beta;
 const conc=par?(x,c)=>x>=c?0:sig*(1-max(0,1-(1-x/c)/r)**n):(x,c)=>x<=limit*c?sig:0;
 const stress=(x,c,fy)=>max(-400,min(fy,G*(x/c-1)))+conc(x,c);
 function equilibrium(P,fy=500,shift=0){
  let lo=70,hi=150;
  for(let i=0;i<39;i++){
   const c=(lo+hi)/2;
   let force=K*c;
   for(const {x,A}of y)force-=A*stress(x+shift,c,fy)/1000;
   if(force<P)lo=c;else hi=c;
  }
  const c=(lo+hi)/2;
  let force=K*c,Q=450*P-lambda*K*c*c,Ad=0,Sd=0;
  for(const b of y){
   const x=b.x+shift,q=b.A*stress(x,c,fy)/1000;
   force-=q;Q+=q*x;
   if(x>c){Ad+=b.A;Sd+=b.A*x}
  }
  assert(abs(force-P)<1.e-6&&c>70&&c<150);
  if(par)assert(G*(1-(y[0].x-5)/c)<400&&sig*n/r<G);
  else assert(limit*c<y[0].x-5);
  return {c,M:Q/1000,d:Sd/Ad};
 }
 function envelope(P){
  const lo=equilibrium(P,500,-5),hi=equilibrium(P,500,5),plain=equilibrium(P),nom=equilibrium(P,400);
  let best=Infinity;
  // Equilibrium transfer to any z. Each c lies between the all-shallow
  // and all-deep roots. For each bar take a rectangular stress-lever
  // interval product; the envelope never subtracts a favourable error.
  for(const z of [118.4,123.4,128.4,lambda*(lo.c+hi.c)]){
   const c=min(hi.c,max(lo.c,z/(2*lambda)));
   let M=P*(450-z)+K*c*(z-lambda*c);
   for(const {x,A} of y){
    const a=x-5,b=x+5,L=stress(a,hi.c,500),H=stress(b,lo.c,500);
    assert(H>=L);
    M+=A*max((a-z)*L,(a-z)*H,(b-z)*L,(b-z)*H)/1000;
   }
   best=min(best,M/1000);
  }
  assert(best+1e-7>=max(plain.M,hi.M,lo.M));
  return {lo,hi,plain,nom,best};
 }
 return {K,lambda,limit,G,par,envelope,stress,equilibrium};
}
function response(fc,rows,explicit=false,ss=dense[rows[0].f-1]){
 const law=profile(fc,explicit),cache=new Map(),f=rows[0].f;
 let maxS=0,maxUpper=0,minPitch=Infinity,minUpperPitch=Infinity,lowS=0,cmin=1e3,cmax=0,c400=0,over=0,overNom=0,overBox=0;
 let minD=0,minMeas=0,critical=null,maxV=0,maxVN=0,maxVup=0,dT=1e3,dN=1e3,pair=0,all=0,upAll=0;
 for(const r of rows){
  if(!cache.has(r.P))cache.set(r.P,law.envelope(r.P));
  const g=cache.get(r.P);
  if(fc===40)assert(abs(2*g.plain.M/r.L-r.nominal)<.0001);
  const v=2*g.plain.M/r.L,u=2*g.best/r.L,v5=2*g.hi.M/r.L;
  assert.ok(min(v,u,v5)>=r.Vu);
  const q=inv(r,v,ss,di,fc),up=inv(r,u,ss,di,fc),q5=inv(r,v5,ss,di,fc);
  if(up.vS>maxUpper)critical=r.key;
  minD=max(minD,up.dAll);minMeas=max(minMeas,inv(r,u,ss,445,fc).vTotal);
  maxS=max(maxS,q.vS);maxUpper=max(maxUpper,up.vS);lowS=max(lowS,q5.vS);
  maxVN=max(maxVN,v);maxV=max(maxV,v5);maxVup=max(maxVup,u);
  minPitch=min(minPitch,q.sFlow);minUpperPitch=min(minUpperPitch,up.sFlow);
  cmin=min(cmin,g.lo.c);cmax=max(cmax,g.hi.c);c400=max(c400,g.nom.c);
  dT=min(dT,g.plain.d);dN=min(dN,g.nom.d);
  over+=Number(q.vS>1);overNom+=Number(q.vTotal>1);overBox+=Number(up.vTotal>1);
  all=max(all,q.vTotal);upAll=max(upAll,up.vTotal);
  pair=max(pair,u-v);
 }
 return {fc,f,cmin,cmax,c400,dT,dN,maxVN,maxV,maxVup,maxS,lowS,maxUpper,minD,minMeas,critical,minPitch,minUpperPitch,over,overNom,overBox,all,upAll,pair};
}
// Confinement, same core and 5 projected legs as the C39 panel geometry.
const cageTest=cageCheck39(),conf=cageTest.confinement;
const ah=conf.projectedMinimum,coef=max(.09,.3*(B*B/conf.adverseCore-1))*conf.bc/fy;
const maxPitch=fc=>ah/(coef*fc),maxF=s=>ah/(coef*s);
const maxTie=(fc,ss)=>ss*fc*coef;
const lower=(V,x)=>V.map(q=>q[x]);
const aSupport=26.66666666666667,dy=31.8;
const ahMin=conf.bc*.09/fy;
const fcPanel=maxF(141),fcShaft=maxF(100);
const fcNoTol=maxF(2*dy+2*aSupport);
out.core={ah,coef,hx:conf.hx,limit:conf.pitchLimit,bc:conf.bc,area:conf.adverseCore,
  fcPanel,fcShaft,fcNoTol,fcMeasured:maxF(138),fcGap:maxF(2*dy+2*(aSupport+10)),
  maxF4:Av/(coef*141),Asteel:sum(y,b=>b.A),Bmax:sqrt(sum(y,b=>b.A)/.01),
  absoluteMaxF:ruler.actualAsh/(ahMin*141),fcFixed:out.round[1].base.fS};
for(const o of out.round){
 const i=o.story-1,rows=floors[i],minP=min(...rows.map(r=>r.P)),L=rows[0].L*1000;
 const bmin=450-(minP+.4*6351.8)/24.48;
 const v=rows.map(r=>{const t=inv(r,r.V,dense[i],di,fcPanel);
   return {ratio:t.vTotal,stress:t.vS}});
 const tol=out.round[i].base.dAll;
 o.depth={lowD:tol,maxD:L/4,minNominal:tol+13,maxNominal:L/4-13,minP,
  minPForAllFourExcluded:24.48*118.4-6351.8*.4,notExcludedByNecessaryOnly:sum(rows,r=>+(r.P>=24.48*118.4-6351.8*.4)),
  outerAbsForAllFourCompression:bmin,outerAbsAdverse5:bmin+5,
  maxOuterCentreByD13:450-45.25-15.9-2*6.35-12.7-10-80/3,
  capAtFcPanel:max(...lower(v,'ratio')),countAtFcPanel:sum(v,r=>+(r.ratio>1)),
  clearNeededFor40:max(...rows.map(r=>L*inv(r).dS/di))};
}
out.layout=[];
for(const i of [1,2])for(const n of [33,34,35]){
 const l=spans[i-1],span=l/n;
 const loss=span-dy-aSupport;
 out.layout.push({story:i+1,n,l,span,minClear:span-10-dy,lowLossLimit:loss,hi:span+10});
}
out.resolved=[];
for(const fc of [40,48,50,60,64,65,66,67,68,69,70,70.56,75,80,90]){
 const item={fc,smax:maxPitch(fc),panel141:maxTie(fc,141),shaft100:maxTie(fc,100),
  pier100:maxPitch(fc)>=100,panel:maxPitch(fc)>=141,
  fixed:floors.slice(1).map((rows,i)=>frozen(rows,fc,di,dense[i+1]).vTotal),
  rerun:floors.slice(1).map(rows=>response(fc,rows))};
 out.resolved.push(item);
}
function threshold(i,key,l,r,sign){
 const t=f=>response(f,[out.round[i].peak],true)[key]-1;
 assert(sign*t(l)>0&&sign*t(r)<0);
 for(let it=0;it<33;it++){
  const c=(l+r)/2;
  if(sign*t(c)>0)l=c;else r=c;
 }
 const f=(l+r)/2;
 const bound=response(f,floors[i],true);
 assert(abs(bound[key]-1)<1e-8);
 return {f,i:i+1,key,sFlow:bound.minUpperPitch};
}
out.intersections=[
 threshold(1,'maxS',65,69,1),threshold(1,'maxUpper',69,69.999,1),threshold(1,'maxUpper',75,79, -1),
 threshold(1,'minMeas',65,69,1),threshold(2,'maxS',61,65,1),threshold(2,'maxUpper',64,67,1)];
out.seventy=out.resolved.find(r=>r.fc===70);
const diff=2*one*cos(credit.slopeLimit)**2, seven=ah+diff;
out.alt={seven,sevenMax141:seven/(141*coef),sevenMax138:seven/(138*coef),Ah70exact138:maxTie(70,138),
  d19scaledProjection:ah*286.5/one,
  dc19:min(45.25-5-(19.1-15.9)/2,45.25),
  clearD19:2*19.1+2*15.9+2*80/3+20,
  first:cageTest.pitch.first,firstFloorSmin:2*cageTest.pitch.first+10,firstFloorSmax70:maxPitch(70)-10,
  firstFloorMaxPos70:(maxPitch(70)-20)/2-15.9/2-5,
  ld1:out.round[0].peak.L*1000/6,ld2:2280/6,ld3:2250/6};
for(const h of out.layout)h.maxIncrease=out.seventy.rerun[h.story-2].minUpperPitch-h.span;
out.alt.sixtySeven=out.resolved.find(r=>r.fc===67);
const s70=[100,78.5,80];
out.alt.keep437={fc:70,pitch:s70,shaft6:ah+diff/2,panel8:ah+3*diff/2,
  minLegsPanel:Math.ceil(maxTie(70,141)/one),minLegsShaft1:Math.ceil(maxTie(70,100)/one),
  sixLegsAt100:out.seventy.shaft100<=ah+diff/2,existingFiveAt100:out.seventy.shaft100<=ah,
  rerun:floors.map((rows,i)=>response(70,rows,false,s70[i]))};
assert(out.alt.keep437.rerun.every(x=>x.upAll<1));
out.fixedD437=out.round.map(r=>r.base.exceeds);
assert.deepEqual(out.round.map(r=>r.tight.pureExceeds),[0,0,0]);
assert.deepEqual(out.round.map(r=>r.tight.exceeds),[0,2400,2400]);
assert(abs(out.round[1].base.fS-63.5576833)<1.e-6);
assert(abs(maxF(141)-48.3596684)<1.e-6);
const [second,third]=out.seventy.rerun;
assert.deepEqual([second.overBox,second.overNom,third.overBox,third.overNom],[408,32,0,0]);
assert(second.maxUpper<1&&second.upAll>1&&second.minUpperPitch<dense[1]);
assert(!out.seventy.panel&&!out.seventy.pier100&&out.seventy.fixed.every(v=>v<1));
assert(out.layout.filter(x=>x.n===34).every(x=>x.minClear<80/3));
assert(out.resolved.find(x=>x.fc===80).rerun[0].maxUpper>1);
assert(out.resolved.find(x=>x.fc===90).rerun[0].maxS>1);
// Independent implementation check against the application's polygon
// quadrature. Section equilibrium does not rerun stiffness or response.
let checks=0,axialError=0,momentError=0;
for(const F of [40,50,60,64,67,70,70.56,75,80,90])for(const j of [1,2]){
 const {P}=out.round[j].peak;
 for(const shift of [-5,0,5]){
  const {c,M}=profile(F).equilibrium(P,500,shift);
  const bars=columns39().map(b=>({area:b.area/1e6,y:(b.y+shift)/1000,z:b.z/1000}));
  const r=sectionStressBlockResponse({B:.9,H:.9},bars,{fc:F,fy:500,Es:200000},
    kdsStressBlock(F),PI,c/1000);
  axialError=max(axialError,abs(r.N+P));momentError=max(momentError,abs(abs(r.Mz)-M));checks++;
 }
}
assert(axialError<.01&&momentError<.01);
out.crosscheck={checks,axialError,momentError};
console.log(JSON.stringify(out,round,2));
