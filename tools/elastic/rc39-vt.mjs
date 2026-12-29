// Section-only bounds for the symmetric C39 reinforcement. Coordinates in
// millimetres, force in kN, moments in kN m and stress in MPa.
import assert from 'node:assert/strict';
import {cage39,columns39} from '../../src/design/rc39/cage.js';
import {kdsStressBlock} from '../../src/design/rc/kdsStrength.js';
const {sqrt,abs,hypot,max,min,PI}=Math;
const ruler=cage39(),B=900,di=437,fy=500,phi=.75;
const {Aoh,ph,credit}=ruler;
const S=Aoh-5*ph,p=ph+10*PI,Av=credit.projectedMinimum,one=198.6;
const y=columns39().map(r=>({x:450+r.y,A:r.area})).sort((a,b)=>a.x-b.x);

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

// Parallel stress field. x is the depth from compression edge. Concrete
// force K*c kN, centroid lambda*c. Rectangular blocks at KDS table values,
// analytical integral of the parabolic-rectangular law between table values.
function profile(fc,explicit=false,delta=5){
 assert(delta>=0&&delta<=5);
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
  const lo=equilibrium(P,500,-delta),hi=equilibrium(P,500,delta),plain=equilibrium(P),nom=equilibrium(P,400);
  let best=Infinity;
  // Equilibrium transfer to any z. Each c lies between the all-shallow
  // and all-deep roots. For each bar take a rectangular stress-lever
  // interval product; the envelope never subtracts a favourable error.
  for(const z of [118.4,123.4,128.4,lambda*(lo.c+hi.c)]){
   const c=min(hi.c,max(lo.c,z/(2*lambda)));
   let M=P*(450-z)+K*c*(z-lambda*c);
   for(const {x,A} of y){
    const a=x-delta,b=x+delta,L=stress(a,hi.c,500),H=stress(b,lo.c,500);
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

export {inv,profile,ruler,B,di,fy,phi,credit,S,p,Av,one,y};
