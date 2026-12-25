// KDS 14 20 20:2022 4.4.1, 4.4.5-7. Policy choices and measured
// results stay separate; the alignment chart is a conditional estimate.
import {require35 as need} from './rc35Models.js';
import {caseSection} from './rc34Magnification.js';

const {abs,min,max,PI}=Math;
const positive=x=>Number.isFinite(x)&&x>0;
const sum=a=>a.reduce((s,b)=>s+b,0);

// AISC 360-16 Commentary Eq C-A-7-2, sidesway permitted. This is an
// analytical idealization and not a prescribed KDS k equation. Multiplying
// through by sin(q)/q avoids the chart's apparent pole (q = pi/2).
export function alignmentK(a,b){
 need([a,b].every(x=>Number.isFinite(x)&&x>=0&&x<1e8),'ALIGNMENT_JOINT');
 if(!a&&!b)return 1;
 const f=q=>(a*b*q*q-36)*Math.sin(q)/q-6*(a+b)*Math.cos(q);
 let lo=0,hi=PI;
 for(let i=0;i<65;i++){
  const mid=(lo+hi)/2;
  if(f(mid)>0)hi=mid;else lo=mid;
 }
 const q=(lo+hi)/2;
 need(q>0&&abs(f(q))<1e-10*(36+6*(a+b)+a*b*q*q),'ALIGNMENT_ROOT');
 return PI/q;
}

export function criticalLoad(EI,k,lu){
 need([EI,k,lu].every(positive)&&k>=1,'CRITICAL_INPUT');
 const Pc=PI**2*EI/(k*lu)**2;
 need(positive(Pc),'CRITICAL_RANGE');
 return Pc;
}

export function effectiveLengths(frame,sections){
 const rows=[];
 function joint(id,direction){
  if(frame.nodes.get(id)?.support==='fixed')return {G:0,depth:0,fixed:true};
  const connected=e=>e.m.n1===id||e.m.n2===id;
  const cols=frame.columns.filter(connected);
  const beams=frame.beams.filter(e=>connected(e)&&e.m.id.startsWith('B'+direction));
  const EI=e=>e.properties.E*e.properties.Iz/e.L;
  const depth=beams.map(e=>sections.get(e.m.id).geometry.H);
  need(cols.length>0&&beams.length>0&&depth.every(h=>h===depth[0]),'LATERAL_SUPPORT');
  const numerator=sum(cols.map(EI)),denominator=sum(beams.map(EI));
  need(positive(numerator)&&positive(denominator),'JOINT_STIFFNESS');
  return {G:numerator/denominator,depth:depth[0],fixed:false,numerator,denominator};
 }
 for(const {m,L}of frame.columns){
  const s=sections.get(m.id),{B,H}=s.geometry,d=s.details[0];
  need(B===H&&d.lateralSustainedRatio===0&&d.serviceSustainedComboId==='D-ONLY','SUSTAINED_SCOPE');
  const EcIg=1000*s.Ec*B**4/12,r=.3*B;
  for(const direction of ['X','Y']){
   const axis=direction==='X'?'Mz':'My',coord=direction==='X'?'y':'z';
   const lower=joint(m.n1,direction),upper=joint(m.n2,direction);
   const k=alignmentK(lower.G,upper.G),lu=L-(lower.depth+upper.depth)/2;
   const Ise=sum(s.bars.map(bar=>bar.nominalArea*bar[coord]**2+bar.nominalArea**2/(4*PI)));
   const EI7=.2*EcIg+1000*s.mat.Es*Ise,EI8=.4*EcIg; // beta_ds = 0
   const pc7=criticalLoad(EI7,k,lu),pc8=criticalLoad(EI8,k,lu);
   const slenderness=k*lu/r,bracedSlenderness=lu/r;
   rows.push({memberId:m.id,story:Number(m.id[1]),direction,axis,lower,upper,k,lu,lc:L,
    r,h:B,EcIg,Ise,EI7,EI8,pc7,pc8,pcCenter:criticalLoad(EI8,k,L),betaDs:0,
    bracedSlenderness,slenderness,shortUnbraced:slenderness<=22});
  }
 }
 need(rows.length===36,'LENGTHS');
 return rows;
}

export function sections35(model){
 return new Map(model.members.map(m=>[m.id,caseSection(model,m)]));
}

// 4.4-3, 4.4-13. A zero shear, including pure torsion, supplies no Q.
// Above 1.5 the Q route cannot supply the design multiplier.
export function qRoute(P,Vu,lc,drift,absoluteShear=abs(Vu)){
 need(positive(P)&&positive(lc)&&Number.isFinite(Vu)&&Number.isFinite(drift)&&drift>=0,'Q_INPUT');
 need(Number.isFinite(absoluteShear)&&absoluteShear>=abs(Vu)-1e-9,'SHEAR_SCALE');
 if(abs(Vu)<=1e-9*(1+absoluteShear))return {Q:null,byQ:null,qFactor:null,qReason:'ZERO_SHEAR'};
 const Q=drift*P/(abs(Vu)*lc);
 need(Number.isFinite(Q),'Q_RANGE');
 const ok=Q<=1/3;
 return {Q,byQ:Q<=.05,qFactor:ok?1/(1-Q):null,
  qReason:ok?null:Q>=1?'Q_DENOMINATOR':'Q_ABOVE_1_5'};
}

// 4.4-5 or 4.4-14. A non-positive denominator never becomes delta=1.
export function amplification(P,Pc,Cm=1){
 need(positive(P)&&positive(Pc)&&positive(Cm)&&Cm<=1,'AMPLIFICATION');
 const denominator=1-P/(.75*Pc);
 if(denominator<=0)return {denominator,delta:null,reason:'NONPOSITIVE_DENOMINATOR'};
 const delta=max(1,Cm/denominator);
 need(positive(delta),'FACTOR_RANGE');
 return {denominator,delta,reason:null};
}

export function bracedMoments(g,P,end,sustained){
 need([P,sustained,g.lu,g.EI8,g.h].every(positive)&&end.length===2&&end.every(Number.isFinite),'BRACED_DATA');
 const [a,b]=end,M2=max(abs(a),abs(b)),M1=Math.sign(a*b)*min(abs(a),abs(b));
 const ratio=M2<=1e-9?null:M1/M2;
 // If both ends are in the roundoff band, use only the minimum of the possible limits for
 // screening, not a fictitious end ratio. No transverse member loads.
 const limit=ratio===null?22:min(40,34-12*ratio);
 const minimum=P*(.015+.03*g.h);
 const Cm=minimum>M2||ratio===null?1:.6+.4*ratio;
 const betaDns=min(1,sustained/P);
 const Pc=criticalLoad(g.EI8/(1+betaDns),1,g.lu);
 const main=amplification(P,Pc,Cm);
 const upper=amplification(P,criticalLoad(g.EI8/2,1,g.lu),Cm);
 const Mc=main.delta===null?null:main.delta*max(M2,minimum);
 return {M1,M2,ratio,limit,shortBraced:g.bracedSlenderness<=limit,
  minimum,minimumGoverns:minimum>M2,Cm,sustained,betaDns,Pc,...main,Mc,deltaUpper:upper.delta,
  exceedsRaw:Mc===null?null:Mc>1.4*M2};
}

// 4.4-12. Explicit signed physical ends. Do not sort end magnitudes
// before separating sidesway, and never magnify a second-order result.
export function amplifiedEnds(ns,ms,delta){
 need(ns.length===2&&ms.length===2&&[...ns,...ms].every(Number.isFinite)&&
  Number.isFinite(delta)&&delta>=1,'SWAY_INPUT');
 const m=ns.map((v,i)=>v+delta*ms[i]);
 need(m.every(Number.isFinite),'SWAY_RANGE');
 return m;
}

export function storyRoute(Q,byEnd){
 need((Q===null||Number.isFinite(Q)&&Q>=0)&&typeof byEnd==='boolean','ROUTE_INPUT');
 const byQ=Q===null?null:Q<=.05;
 return byEnd?(byQ?'BOTH':'ENDS'):byQ?'Q':'SWAY';
}
