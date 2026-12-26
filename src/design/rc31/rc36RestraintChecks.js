// Guard the immutable R35 study. Rebuild only material/geometry, first-order
// actions, and the continuous tangent check. No strength/foundation re-run.
import {RC35_FRAMES,studyFrame,studyCases} from './rc35Models.js';
import {frame35} from './rc35Frame.js';
import {effectiveLengths,sections35} from './rc35Limits.js';
import {group35} from './rc35Envelope.js';
import {scan35} from './rc35Intervals.js';
import {storyResults,physicalEnds} from './rc35Stories.js';
import {transferSolver,transfer35} from './rc35Transfer.js';
import {endMoment} from './rc34EndMoment.js';
import {require36 as need,system36,initial36,direct36} from './rc36RestraintElastic.js';

const {abs,max,min,PI,sin,sqrt}=Math;
const finite=Number.isFinite;
const close=(a,b,tol=1e-9)=>finite(a)&&finite(b)&&abs(a-b)<=tol;
const difference=(a,b)=>max(...a.map((x,i)=>abs(x-b[i])));
function check(actual,expected,key,limit=1e-9){
 if(typeof expected==='number'){
  need(close(actual,expected,limit),key);
 }else if(!expected||typeof expected!=='object'){
  need(actual===expected,key);
 }else{
  const array=Array.isArray(expected);
  need(actual&&typeof actual==='object'&&Array.isArray(actual)===array&&
   (array?actual.length===expected.length:Object.keys(actual).length===Object.keys(expected).length),key);
  for(const [k,v]of Object.entries(expected)){
   need(Object.hasOwn(actual,k),key);
   check(actual[k],v,key,k==='direct'?3e-7:k==='Pdirect'?5e-8:limit);
  }
 }
}

// Signed section moments, not the two nodal force signs. Both zero gives
// an unknown ratio and the lowest possible braced screening limit.
export function slender36(g,ends){
 need([g.lu,g.r,g.k].every(v=>finite(v)&&v>0)&&g.k>=1&&Array.isArray(ends)&&
  ends.length===2&&ends.every(finite),'SLENDERNESS');
 const small=min(...ends.map(abs)),large=max(...ends.map(abs));
 const ratio=large<=1e-9?null:Math.sign(ends[0]*ends[1])*small/large;
 const bracedLimit=ratio===null?22:min(40,34-12*ratio);
 const swaySlenderness=g.k*g.lu/g.r,bracedSlenderness=g.lu/g.r;
 need(finite(swaySlenderness)&&finite(bracedSlenderness),'SLENDERNESS_RANGE');
 return {ratio,bracedLimit,swaySlenderness,bracedSlenderness,
  shortBraced:bracedSlenderness<=bracedLimit,longSway:swaySlenderness>22};
}

function validateGeometry(frame,sections,geometry){
 // Ec = 8500 (fck + 4)^(1/3) MPa, normal-weight concrete fck=40 MPa.
 // Dimensions in m, E in kN/m², I in m⁴. This frame has square columns.
 for(const e of frame.elements){
  const {geometry:{B,H},mat:{fc},Ec}=sections.get(e.m.id),{E,A,Iy,Iz}=e.properties;
  const factor=e.col?.70:.35;
  need(fc===40&&Ec===Math.round(8500*Math.cbrt(fc+4))&&E===1000*Ec&&close(A,B*H)&&
   close(Iy,factor*B**3*H/12)&&close(Iz,factor*B*H**3/12),'SECTION_UNITS');
 }
 for(const g of geometry){
  const x=PI/g.k;
  const phase=x+Math.atan(g.lower.G*x/6)+Math.atan(g.upper.G*x/6);
  need(g.k>=1&&close(phase,PI,1e-11)&&close(g.lu,g.lc-(g.lower.depth+g.upper.depth)/2)&&
   g.lu>0&&close(g.r,.3*g.h)&&g.betaDs===0,'K_LENGTH');
 }
}

export function setup36(r){
 need(r?.schema==='rc35-review-v1'&&r.trial==='R35'&&r.sourceHash===RC35_FRAMES.R35&&
  r.divisions===8&&r.method==='SWAY_STUDY_4.4-14'&&r.status==='REVIEW_REQUIRED'&&
  r.engineeringQualification==='NOT_ESTABLISHED'&&r.designTransferAllowed===false&&
  r.fabricationApproved===false&&r.groundVerified===false&&Array.isArray(r.cases)&&
  r.cases.length===100&&r.summary?.cases===100,'IDENTITY');
 const model=studyFrame('R35'),frame=frame35(model),cases=studyCases(model,true);
 const sections=sections35(model),geometry=effectiveLengths(frame,sections);
 check(r.geometry,geometry,'GEOMETRY');
 check(r.dimensions,[...sections].map(([memberId,s])=>({memberId,...s.geometry})),'DIMENSIONS');
 validateGeometry(frame,sections,geometry);
 const combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 check(combo.factors,{D:1},'DEAD');
 const dead=initial36(frame,{model,combo}).first;
 for(const [i,c]of cases.entries()){
  const v=r.cases[i];
  need(v&&v.group===group35(i)&&v.comboId===c.comboId&&v.offset===c.offset&&
   Array.isArray(v.stories)&&v.stories.length===6&&Array.isArray(v.members)&&v.members.length===39,'CASE');
  check(v.factors,c.combo.factors,'FACTORS',0);
 }
 return {frame,cases,dead,solver:transferSolver(frame),...system36(frame,geometry)};
}

export function replay36(system,source,index){
 const {frame,rows,geometry,dead,cases,solver,stability}=system,c=cases[index];
 const analysis=initial36(frame,c);
 need(source.stories.every(s=>Array.isArray(s?.columns)&&s.columns.length===6&&
  s.columns.every(x=>finite(x?.Pdirect)&&x.Pdirect>0)),'COLUMNS');
 analysis.direct=direct36(frame,rows,analysis,source);
 const actual=storyResults(frame,c,geometry,analysis,dead);
 // This also verifies signed Mns/Ms, sustained loads, zero-shear flags,
 // individual Q eligibility, 5% identities and braced minima.
 check(source.stories,actual,'STORY');
 const trial=source.stories.map(s=>{
  const magnify=pc=>{
   const denominator=1-s.sumPu/(.75*pc*stability.fraction);
   need(finite(denominator)&&denominator>0&&denominator<=1,'TRIAL_DENOMINATOR');
   return 1/denominator;
  };
  return {...s,trialS:magnify(s.sumPc),trialS7:magnify(s.sumPc7)};
 });
 const route=k=>transfer35(frame,solver,analysis,trial,k);
 return {analysis,actual,trial,nominal:route('deltaS'),alt:route('trialS'),alt7:route('trialS7')};
}

// Match every column's eight-division stations to the analytical profile,
// and retain every 1.4 excess, including sections where M1 crosses zero.
function interior(row,end,values,first){
 const {H,EI,S,axis}=row,[i,j]=physicalEnds(end,axis),P=end[0];
 const wave=H*sqrt(P/(EI*(1-P/S)));
 need(wave>0&&wave<PI,'WAVE');
 const moment=u=>(i*sin((1-u)*wave)+j*sin(u*wave))/sin(wave);
 const exact=Array.from({length:9},(_,k)=>moment(k/8));
 check(values,exact,'CROSS_SECTION',3e-7);
 let rootM=null,atRoot=null,rootExceeds=false;
 if(first[0]*first[1]<0&&max(abs(first[0]),abs(first[1]))>1e-9){
  const u=first[0]/(first[0]-first[1]);
  if(u>0&&u<1){
   rootM=u*H;atRoot=moment(u);
   rootExceeds=endMoment((1-u)*first[0]+u*first[1],atRoot,1.4).exceeds;
  }
 }
 return {stationGap:difference(values,exact),rootM,atRoot,rootExceeds};
}

export function member36(system,replay,m,index){
 const {frame,rows}=system,{analysis:a,nominal,alt,alt7}=replay;
 const e=frame.elements[index],id=e.m.id;
 need(m?.memberId===id&&m.length===e.L&&Array.isArray(m.axes)&&m.axes.length===2,'MEMBER');
 return ['My','Mz'].map((axis,j)=>{
  const b=m.axes[j],read=v=>physicalEnds(v.end.get(id),axis);
  const first=read(a.first),second=read(a.direct),amplified=read(nominal);
  const trial=read(alt),trial7=read(alt7);
  const w=!e.col&&axis==='Mz'?2*a.loads.fixed.get(id)[1]/e.L:0;
  need(b?.axis===axis&&close(b.udl,w),'MEMBER_AXIS');
  check(b.first,first,'FIRST');check(b.second,second,'SECOND',3e-7);
  check(b.amplified,amplified,'AMPLIFIED');
  let profile={stationGap:0};
  if(e.col)profile=interior(rows.find(r=>r.id===id&&r.axis===axis),a.direct.end.get(id),b.mesh,b.first);
  else check(b.mesh,b.second,'BEAM_ENDS');
  for(const [kind,moments]of [['direct',b.mesh],['sway',b.amplified]]){
   const result=scan35(e.L,b.first,moments,b.udl),v=b[kind];
   need(v&&result.zones.length===v.intervals&&result.zones.filter(z=>z.zero).length===v.zeroes&&
    result.ends.every((value,i)=>value===v.ends?.[i]),'INTERVAL');
  }
  const scan=scan35(e.L,b.first,trial,b.udl);
  return {memberId:id,axis,firstGap:difference(b.first,first),directGap:difference(b.second,second),
   ...profile,continuous:second,trial,trial7,trialIntervals:scan.zones.length,
   trialZeroes:scan.zones.filter(z=>z.zero).length,trialEnds:scan.ends,
   trial7Ends:b.first.map((v,i)=>endMoment(v,trial7[i],1.4).exceeds),
   directIntervals:b.direct.intervals,swayIntervals:b.sway.intervals};
 });
}
