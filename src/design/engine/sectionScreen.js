import {dimensions,depths,inputIssue} from './sectionLayout.js';
import {crackScreen} from './sectionCrack.js';
import {layoutLimits} from './sectionDetail.js';
import {deepInputIssue} from './deepActions.js';
import {prepareDeepScreen} from './deepShear.js';

const finite=x=>Number.isFinite(x)&&Math.abs(x)<1e80;
export function validDemand(t,length){
 return typeof t?.comboId==='string'&&!!t.comboId.trim()&&Number.isFinite(t.x)&&t.x>=0&&t.x<=length+1e-9&&
  (t.side===undefined||['point','left','right'].includes(t.side))&&
  (t.signConvention===undefined||t.signConvention==='solver-native')&&
  finite(t.N)&&finite(t.Vy)&&finite(t.Vz)&&finite(t.T)&&finite(t.My)&&finite(t.Mz);
}
const no=(reason,q={})=>({score:null,feasible:false,steelKg:null,concreteM3:null,...q,reason});
const quotient=(x,y)=>y>0&&Number.isFinite(x/y)?x/y:1e9;

// Ordering heuristic only. Precompute the essentials for repeated
// candidate sweeps. No row or estimate from this file grants approval.
export function prepareSectionScreen(demands,options={}){
 if(!Array.isArray(demands)||!demands.length)return ()=>no('CONCURRENT_DEMAND_REQUIRED');
 const rows=[];let end=0,compression=0;
 for(const t of demands){
  if(!validDemand(t,Infinity))return ()=>no('CONCURRENT_DEMAND_REQUIRED');
  end=Math.max(end,t.x);compression=Math.max(compression,-t.N);
  rows.push({N:t.N,Vy:Math.abs(t.Vy),Vz:Math.abs(t.Vz),T:Math.abs(t.T),My:Math.abs(t.My),Mz:t.Mz});
 }
 const deepScreen=prepareDeepScreen(demands.map(t=>({...t})));
 return s=>{
  const g=dimensions(s);
  if(g.reason)return no(g.reason);
  const issue=inputIssue(s)??deepInputIssue(s);
  if(issue||end>s.length+1e-9)return no(issue??'DEMAND_POSITION_INVALID',g.quantity);
  const {b,h,fc,fy,fyt,tolerance:t,aggregate,spacing}=s;
  const ag=b*h,column=s.kind==='column'||compression>=.1*fc*ag/1000;
  const a=layoutLimits(s,g,column),pitch=spacing+2*t;
  const rho=g.area/ag;
  const d=depths(s,g.inset+t);
  const endLimit=options.beamEndSpacing&&s.kind==='beam'?Math.min(d.y/4,8*g.db,24*g.dt,300):Infinity;
  const crack=options.crackEnvironment?crackScreen(s,g,options.crackEnvironment):0;
  const detailRatio=Math.max(crack,quotient(fc>=40?30:40,s.cover-t),quotient(a.minGap,a.gap),quotient(pitch,endLimit),
   quotient(a.minTieGap,a.tieGap),aggregate/a.formLimit,pitch/a.maxSpacing,a.bendSpan/Math.min(b,h),
   g.dt<a.minTie?a.minTie/g.dt:0,g.requiredInset>g.inset?quotient(g.requiredInset,g.inset):0,
   column?Math.max(.01/rho,rho/(s.lapRequired===false?.08:.04)):0);
  if(detailRatio>1||2*(g.inset+t)>=Math.min(b,h))
   return {...g.quantity,score:detailRatio,detailRatio,feasible:false,reason:'SECTION_DETAIL_SCREEN'};
  const root=Math.min(Math.sqrt(fc),8.4);
  const shear=(bw,h,d,legs)=>{
   const Av=legs*g.tie.areaMm2,vc=root*bw*d/6000;
   const vs=Math.min(Av*fyt*d/pitch/1000,.2*(1-fc/250)*fc*bw*d/1000);
   const minAv=Math.max(.0625*Math.sqrt(fc),.35)*bw*pitch/fyt;
   const limit=Math.min(d/2,600)*(vs>root*bw*d/3000?.5:1);
   const r=Math.max(pitch/limit,minAv/Av);
   return (V,N)=>{
    const v=N>64*Number.EPSILON*Math.max(1,fc*ag/1000)?0:.75*vc*(1+Math.max(-N,0)*1000/(14*ag));
    if(V<=v*(h<=250?1:.5))return V?V/v:0;
    return Math.max(V/(v+.75*vs),r);
   };
  };
  const deep=deepScreen(s,g,d);
  const vy=deep?.skip.includes('y')?noShear:shear(b,h,d.y,s.legs??2);
  const vz=deep?.skip.includes('z')?noShear:shear(h,b,d.z,2);
  const pc=.52*(.85*fc*(ag-g.area)+fy*g.area)/1000,pt=.85*g.area*fy/1000;
  const torsion=.75*root/12*(ag/1e6)**2/(2*(b+h)/1000)*1000;
  const bend=(bars,depth,width)=>{
   const force=bars*g.main.areaMm2*fy;
   return .85*force*Math.max(depth*.5,depth-force/(1.7*fc*width))/1e6;
  };
  const top=bend(s.top+s.side*.5,d.y,b),bottom=bend(s.bottom+s.side*.5,d.y,b);
  const weak=bend(s.side+2+(s.top+s.bottom-4)*.125,d.z,h);
  let score=0,limit=deep?.score??0;
  for(const r of rows){
   const n=r.N>0?r.N/pt:-r.N/pc;
   const moment=r.My/weak+Math.abs(r.Mz)/(r.Mz>0?bottom:top);
   const axialFactor=1-3000*r.N/(root*ag);
   limit=Math.max(limit,n,vy(r.Vy,r.N),vz(r.Vz,r.N),
    r.T?quotient(r.T,torsion*Math.sqrt(Math.max(0,axialFactor))):0);
   score=Math.max(score,moment+(r.N>0?n:n*n));
  }
  const skin=s.kind==='beam'&&h>900&&!options.crackEnvironment;
  return {...g.quantity,score:Math.max(score,limit),detailRatio,feasible:limit<=1&&!deep?.reason&&!skin,
   reason:deep?.reason?deep.reason:skin?'BEAM_SKIN_SPACING_REVIEW_REQUIRED':
    limit>1?'SECTION_STRENGTH_SCREEN':null};
 };
}

const noShear=()=>0;

export function screenSection(spec,demands,options){
 return prepareSectionScreen(demands,options)(spec);
}
