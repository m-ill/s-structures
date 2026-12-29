// RC39 units inside this module are mm, N, MPa. Frame interface uses
// kN, kN m and m. This is a sufficient envelope, not a material model.
import {need,detail39} from './model.js';
import {cage39} from './cage.js';
import {beamSchedule39,beamHoop39} from './anchor.js';
import {kdsStressBlock} from '../rc/kdsStrength.js';

const {abs,max,min,sqrt,hypot,PI}=Math;
const sum=(list,fn)=>list.reduce((s,v)=>s+fn(v),0);
const tol=5;
const ksi=x=>min(500,max(-400,660*x));

// If any near row bar were tensile, c <= x0 + delta of that bar.
// Drop replacement concrete, replace every other depth by its smallest
// possible value at this delta, restore zero stress on the witness bar.
// The derivative lower bound proves delta = +5 is worst even on the
// partially yielded branches. No monotonicity of the *solved* c assumed.
function cutoff(B,x0,bars,face,r,delta=tol){
 const c=x0+delta,Amin=min(...face.map(b=>b.A));
 const slope=27.2*B-660*r*sum(face,b=>b.A)/(x0-tol)**2;
 need(slope>0&&660*r/(x0-tol)<400,'CUTOFF_DOMAIN');
 return (27.2*B*c-sum(bars,b=>b.A*ksi((b.x+delta-r)/c-1))-Amin*660*r/c)/1000;
}

function faceBound(m,axis,sign){
 const B=m.B*1000,H=m.H*1000,other=m.column&&axis==='Y';
 const bars=m.bars.map(b=>({x:H/2+sign*1000*(other?-b.z:b.y),A:b.area*1e6})).sort((a,b)=>a.x-b.x);
 const x0=bars[0].x,face=bars.filter(b=>b.x-x0<1e-6),rest=bars.slice(face.length);
 need(x0>tol&&face.length===(m.column?4:2)&&rest[0].x-x0>2*tol&&bars.at(-1).x+tol<H,'ORDER');
 const r=m.column?2:10;
 const threshold=cutoff(B,x0,bars,face,r);
 // Tensile subset is a suffix in actual depth, so dropping any further
 // compression bars cannot reduce its area-weighted mean. 13 is total
 // adverse depth allowance, inclusive of the +/-5 final displacement.
 const d=sum(rest,b=>b.A*b.x)/sum(rest,b=>b.A)-13;
 // Axial equilibrium transfers the moment to a fixed depth z, chosen
 // to balance the two caps of the outermost row. Compression concrete
 // gives at most 34 B a (z-a/2) <= 17 B z². For x <= a the replacement
 // correction +34 stays inside the steel stress interval [-400,500].
 const z=x0+tol/9;
 const intercept=17*B*z*z+sum(bars,b=>b.A*max(400*(z-b.x+tol),500*(b.x+tol-z)));
 const tight=cutoff(B,x0,bars,face,r,4);
 // Alternative classification ONLY. At c=x0 all deeper bars yield
 // in tension at fy=400 and no steel displaces block concrete.
 const transition=m.column?(27.2*B*x0-400*sum(rest,b=>b.A))/1000:null;
 if(m.column)need(rest.every(b=>660*(b.x/x0-1)>400)&&abs(face.at(-1).x-x0)<1e-8,'TENSION_TRANSITION');
 return {sign,x0,z,d,threshold,tight,transition,free:cutoff(B,x0,bars,face,10),intercept,lever:H/2-z};
}

export function geometry39(m,axis){
 const {column,fc,fy,Es,fyt,tie}=m,law=kdsStressBlock(fc);
 need(fc===40&&fy===400&&Es===200000&&law.alpha===.85&&law.beta===.8&&law.epscu===.0033&&
  fyt===500&&m.axes.includes(axis)&&(!column||m.B===m.H),'LAW');
 const faces=[-1,1].map(sign=>faceBound(m,axis,sign));
 const cage=column?cage39():beamHoop39(axis,Number(m.id[2]));
 const {Aoh,ph}=cage;
 // S and p are acceptance criteria on the completed closed path. They
 // are NOT guaranteed by a displacement bound on a deformed free wire.
 const S=Aoh-tol*ph,p=ph+2*PI*tol,one=tie.area*1e6;
 const Av=column?cage.credit.projectedMinimum:2*one;
 const pitch=column?cage.clearPitch:beamSchedule39(axis,detail39.colB).s;
 const s=pitch+2*tol,st=column?s:s+11;
 const d=min(...faces.map(f=>f.d));
 const B=m.B*1000;
 const maxVs=.2*(1-fc/250)*fc*B*d;
 const minAv=max(.35,sqrt(fc)/16)*B*s/fyt;
 const pitchLimit=min(d/4,300);
 need(abs(tie.spacing*1000-pitch)<1e-6&&S>0&&Av>=2*one-1e-7&&d>0,'HOOP');
 return {id:m.id,axis,column,B,faces,Aoh,ph,S,p,d,one,Av,s,st,fyt,pitchLimit,maxVs,minAv,
  threshold:max(...faces.map(f=>f.threshold)),free:max(...faces.map(f=>f.free))};
}

export function reserve39(g,t,Pu,T){
 const {faces,d,threshold}=g;
 need(t.torsion.neglectPermitted,'THRESHOLD');
 need(Number.isFinite(Pu)&&Pu>=0&&Pu>threshold,'DEPTH_UNPROVED');
 const upper=sum(faces,f=>(f.intercept+Pu*1000*f.lever)/1e6);
 const span=t.clear;
 const Ve=max(t.analysis,upper/span+t.gravityReaction);
 need(upper>=t.section.sumMpr-1e-6&&Ve>=t.Ve-1e-6&&d<=1000*t.section.d+1e-6,'ENVELOPE');
 return {...resistance39(g,Ve,T,d),upper,Ve,d,elastic:resistance39(g,t.analysis,T,d).stress,
  depthMargin:Pu-threshold};
}

export function resistance39(g,Ve,T,d){
 const {S,p,one,Av,B,fyt,s,st}=g;
 const maxVs=.2*(1-40/250)*40*B*d;
 const pitchLimit=min(d/4,300);
 const torque=abs(T)*1e6;
 const tau=torque*p/(1.7*S*S);
 const stress=V=>hypot(1000*V/(B*d),tau)/(.75*2*sqrt(40)/3);
 const VSteel=Ve*1000*s/(.75*fyt*d),At=torque*st/(1.7*.75*fyt*S);
 const capacity=steel=>.75*min(maxVs,steel*fyt*d/s)/1000;
 const residual=capacity(Av-2*At);
 need(residual>0,'TORSION_SCOPE');
 const pair=At/one,flow=(VSteel+2*At)/Av,combined=stress(Ve);
 const closedOnly=(VSteel+2*At)/(2*one);
 const spacing=st/pitchLimit;
 const shear=max(Ve/capacity(Av),g.minAv/Av,spacing);
 const ratio=max(combined,flow,pair,Ve/residual,shear);
 need([ratio,closedOnly,Ve,d].every(Number.isFinite)&&d>0,'FINITE');
 return {ratio,shear,stress:combined,pair,flow,closedOnly,spacing,residual:Ve/residual,
  capacity:capacity(Av),residualKN:residual,d,Ve,VSteel,At,tau,
  limit:min(residual,B*d/1000*sqrt((.75*2*sqrt(40)/3)**2-tau**2)),longitudinal:At/st*p*fyt/400};
}
