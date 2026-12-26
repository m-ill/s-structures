// R36 is an additional verification of the frozen R35 example. No frame,
// bracing, effective length, or design is selected by these calculations.
import {endMoment} from './rc34EndMoment.js';
import {amplification,amplifiedEnds,criticalLoad} from './rc35Limits.js';
import {require36 as need} from './rc36RestraintElastic.js';
import {setup36,replay36,member36,slender36} from './rc36RestraintChecks.js';

const {abs,max,min}=Math;
const sum=(a,f)=>a.reduce((t,x)=>t+f(x),0);
const count=(a,f)=>sum(a,x=>f(x)?1:0);
const peak=(a,k)=>a.reduce((v,r)=>max(v,r[k]),0);
const maxAbs=a=>max(...a.map(abs));
const storyKeys=['directFive','swayFive','continuousFive','commonFive','directFiveMismatch',
 'trialFive','trial7Five','directCancellation','swayCancellation','directIntervals','swayIntervals'];
const five=(a,b)=>a.map((v,j)=>endMoment(v,b[j],1.05).exceeds);
const same=(a,b)=>a.every((v,i)=>abs(v-b[i])<1e-8);

function axis36(base,s,c,g,m){
 const {first,direct,locked,sway,amplified,P,Pdirect,memberId,axis,braced:b}=c;
 const screen=slender36(g,first);
 need(screen.shortBraced===b.shortBraced&&screen.longSway===!g.shortUnbraced&&
  abs(screen.bracedLimit-b.limit)<1e-9,'SCREEN');
 const {trial,trial7,continuous,directIntervals,swayIntervals,trialIntervals}=m;
 need(same(trial,amplifiedEnds(locked,sway,s.trialS))&&
  same(trial7,amplifiedEnds(locked,sway,s.trialS7)),'TRIAL_TRANSFER');
 const flags={direct:five(first,direct),sway:five(first,amplified),continuous:five(first,continuous),
  trial:five(first,trial),trial7:five(first,trial7)};
 const n=f=>count([0,1],f),checks={};
 for(const [key,values]of Object.entries(flags))checks[key+'Five']=n(i=>values[i]);
 const opposite=i=>locked[i]*sway[i]<0;
 // The braced check is conditional, not an extra multiplier on top of
 // direct second-order actions or on the magnified sway moments.
 const ns7=amplification(P,criticalLoad(g.EI7/(1+b.betaDns),1,g.lu),b.Cm);
 need(ns7.delta!==null&&b.delta!==null,'BRACED_DENOMINATOR');
 return {...base,memberId,axis,P,Pdirect,first,direct,locked,sway,amplified,continuous,
  trial,trial7,unexcited:s.unexcited,Vu:s.Vu,Q:s.Q,deltaQ:s.qFactor,
  k:g.k,lu:g.lu,r:g.r,slenderness:g.slenderness,trialK:g.trialK,trialSlenderness:g.trialSlenderness,
  rootM:m.rootM,atRoot:m.atRoot,rootExceeds:m.rootExceeds,
  ...screen,betaDns:b.betaDns,Cm:b.Cm,minimum:b.minimum,minimumGoverns:b.minimumGoverns,
  deltaNs:b.delta,deltaNs7:ns7.delta,Mc:b.Mc,Mc7:ns7.delta*max(b.minimum,b.M2),
  deltaS:s.deltaS,deltaS7:s.deltaS7,trialDelta:s.trialS,trialDelta7:s.trialS7,
  flags,...checks,commonFive:n(i=>flags.direct[i]&&flags.sway[i]),
  directFiveMismatch:n(i=>flags.direct[i]!==flags.continuous[i]),
  directCancellation:n(i=>opposite(i)&&flags.direct[i]),swayCancellation:n(i=>opposite(i)&&flags.sway[i]),
  msMax:maxAbs(sway),directChange:maxAbs(first.map((x,i)=>x-direct[i])),
  swayChange:maxAbs(first.map((x,i)=>x-amplified[i])),directIntervals,swayIntervals,trialIntervals};
}

function story36(base,s,axes){
 const {Vu,Q,sumPu,sumPc,sumPc7,delta0,deltaGravity,deltaTotal,deltaS,deltaS7,
  qFactor,byQ,byEnd,unexcited,route,height,slabEdge,edgeQ,qReason}=s;
 need(axes.length===6&&axes.every(a=>a.P>0&&a.Pdirect>0)&&
  (Vu===0?Q===null&&byQ===null&&qFactor===null:
   Number.isFinite(Q)&&abs(Q-sumPu*delta0/(abs(Vu)*height))<1e-11&&byQ===(Q<=.05)),'Q');
 const totals=Object.fromEntries(storyKeys.map(k=>[k,sum(axes,r=>r[k])]));
 return {...base,Vu,Q,qReason,sumPu,sumPc,sumPc7,delta0,deltaGravity,deltaTotal,height,slabEdge,edgeQ,
  deltaS,deltaS7,trialDelta:s.trialS,trialDelta7:s.trialS7,qFactor,byQ,byEnd,unexcited,
  sourceRoute:route,checkedRoute:'SWAY_4.4-14',...totals,msMax:peak(axes,'msMax'),
  directChange:peak(axes,'directChange'),swayChange:peak(axes,'swayChange'),
  rootExceeds:count(axes,r=>r.rootExceeds),
  longSway:count(axes,r=>r.longSway),shortBraced:count(axes,r=>r.shortBraced)};
}

function rollup(rows){
 const quiet=rows.filter(s=>s.unexcited);
 const totals=Object.fromEntries(storyKeys.map(k=>[k,sum(rows,r=>r[k])]));
 return {...totals,qAvailable:count(rows,r=>r.Q!==null),qUnavailable:count(rows,r=>r.Q===null),
  qAboveLimit:count(rows,r=>r.byQ===false),qMax:peak(rows.filter(r=>r.Q!==null),'Q'),
  unexcited:quiet.length,unexcitedCalculated:count(quiet,r=>r.deltaS>=1&&r.deltaS7>=1),
  rootExceeds:sum(rows,r=>r.rootExceeds),unexcitedRootExceeds:sum(quiet,r=>r.rootExceeds),
  unexcitedAxes:6*quiet.length,unexcitedDirectIntervals:sum(quiet,r=>r.directIntervals),
  unexcitedSwayIntervals:sum(quiet,r=>r.swayIntervals),
  unexcitedMsMax:peak(quiet,'msMax'),unexcitedDirectChange:peak(quiet,'directChange'),
  unexcitedSwayChange:peak(quiet,'swayChange'),zeroShearHorizontal:count(rows,r=>r.Q===null&&r.delta0>1e-10),
  zeroShearCombined:count(rows,r=>r.Q===null&&r.deltaTotal>1e-10),
  longSway:sum(rows,r=>r.longSway),shortBraced:sum(rows,r=>r.shortBraced),
  deltaMax:peak(rows,'deltaS'),delta7Max:peak(rows,'deltaS7'),
  trialDeltaMax:peak(rows,'trialDelta'),trialDelta7Max:peak(rows,'trialDelta7')};
}

export function restraint36(review){
 const system=setup36(review),{geometry,stability}=system;
 const geos=new Map(geometry.map(g=>[g.memberId+g.axis,g]));
 const stories=[],axes=[],trialEndEvents=[];
 let directGapMax=0,firstGapMax=0,stationGapMax=0,trialIntervals=0,trialZeroes=0,trial7Ends14=0;
 for(const [index,c]of review.cases.entries()){
  const replay=replay36(system,c,index),members=new Map();
  const {comboId,offset,group}=c,id={index,comboId,offset,group};
  for(const [i,m]of c.members.entries()){
   for(const [j,a]of member36(system,replay,m,i).entries()){
    const {memberId,axis}=a;
    members.set(memberId+axis,a);
    firstGapMax=max(firstGapMax,a.firstGap);directGapMax=max(directGapMax,a.directGap);
    stationGapMax=max(stationGapMax,a.stationGap);
    trialIntervals+=a.trialIntervals;trialZeroes+=a.trialZeroes;
    for(const k of [0,1]){
     if(a.trial7Ends[k])trial7Ends14++;
     if(a.trialEnds[k])trialEndEvents.push({...id,memberId,axis,end:k?'j':'i',
      first:m.axes[j].first[k],direct:m.axes[j].second[k],amplified:m.axes[j].amplified[k],
      trial:a.trial[k],trial7:a.trial7[k]});
    }
   }
  }
  for(const s of replay.trial){
   const base={...id,story:s.story,direction:s.direction};
   const rows=s.columns.map(q=>{
    const key=q.memberId+q.axis;
    return axis36(base,s,q,geos.get(key),members.get(key));
   });
   axes.push(...rows);
   stories.push(story36(base,s,rows));
  }
 }
 const byStory=[];
 for(const story of [1,2,3])for(const direction of ['X','Y']){
  const all=stories.filter(s=>s.story===story&&s.direction===direction);
  need(all.length===100,'DIRECTION');
  byStory.push({story,direction,cases:all.length,...rollup(all)});
 }
 const low=k=>min(...geometry.map(g=>g[k]));
 const summary={cases:review.cases.length,storyDirections:stories.length,columnAxes:axes.length,
  columnEnds:2*axes.length,memberEnds:review.cases.length*39*4,...rollup(stories),
  kMin:low('k'),kMax:peak(geometry,'k'),slendernessMin:low('slenderness'),
  slendernessMax:peak(geometry,'slenderness'),trialKMin:low('trialK'),trialKMax:peak(geometry,'trialK'),
  trialSlendernessMin:low('trialSlenderness'),trialSlendernessMax:peak(geometry,'trialSlenderness'),
  deltaNsMax:peak(axes,'deltaNs'),deltaNs7Max:peak(axes,'deltaNs7'),
  minimumGoverns:count(axes,a=>a.minimumGoverns),trialEnds14:trialEndEvents.length,trial7Ends14,
  trialIntervals,trialZeroes,firstGapMax,directGapMax,stationGapMax};
 const src=review.summary;
 need(summary.columnAxes===3600&&summary.storyDirections===600&&summary.directFiveMismatch===0&&
  summary.qAvailable===src.qCount&&summary.qUnavailable===src.qUnavailable&&summary.directFive===src.five&&
  summary.unexcited===src.unexcited&&summary.shortBraced===src.shortBraced&&
  summary.minimumGoverns===src.minimumGoverns&&abs(summary.deltaMax-src.deltaMax)<1e-11,'SUMMARY');
 return {schema:'rc36-restraint-v1',trial:'R35',sourceHash:review.sourceHash,
  summary,byStory,stories,axes,geometry,stability,trialEndEvents,
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',bracingAccepted:false,
  kAccepted:false,sourceRowsReclassified:0,designTransferAllowed:false,
  fabricationApproved:false,groundVerified:false};
}

export {restraintCsv36} from './rc36RestraintCsv.js';
