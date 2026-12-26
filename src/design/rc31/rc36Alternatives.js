// Compare complete member/combination sets. Losing an exceedance on a
// whole member does not imply that it was in the clear span, or that a
// different component, route, detail or load condition also improved.
import {ALT36,alternative36} from './rc36AltModels.js';
import {RC35_FRAMES,studyFrame,studyCases} from './rc35Models.js';
import {frameHash} from './analysis.js';
import {frame35,solve35} from './rc35Frame.js';
import {sections35,effectiveLengths} from './rc35Limits.js';
import {transferSolver} from './rc35Transfer.js';
import {supportChecks} from './rc35Contact.js';
import {seismicMembers} from './rc34SeismicJointSection.js';
import {solveTrial36} from './rc36Trial.js';
import {fields36,require36 as need} from './rc36Fields.js';
import {sweep36} from './rc36Sweep.js';

const methods=['direct','sway'];
const kinds=['My','Mz','vector'];
const by=fn=>Object.fromEntries(methods.map(k=>[k,fn(k)]));
const key=r=>[r.comboId,r.offset,r.memberId,r.method].join('|');
function faces(model,frame){
 const joints=new Map(model.designDetails.connections.map(j=>[j.nodeId,j]));
 const spans=new Map();
 for(const [id,{column,clear}]of seismicMembers(model)){
  const {m,L}=frame.slots.get(id);
  const face=node=>{
   if(frame.nodes.get(node).support==='fixed')return 0;
   const j=joints.get(node);
   return (column?j.jointPanelHeight:j.jointWidth)/2;
  };
  const start=face(m.n1),end=L-face(m.n2);
  need(Math.abs(end-start-clear)<1e-10,'ALT_SPAN');
  spans.set(id,{start,end});
 }
 return spans;
}
function snapshot(name,model,progress){
 const frame=frame35(model),solver=transferSolver(frame);
 const geometry=effectiveLengths(frame,sections35(model));
 const combo=model.loadCombinations.find(q=>q.id==='D-ONLY');
 const dead=solve35(frame,{model,combo}).first;
 const support=supportChecks(model),spans=faces(model,frame);
 const map=new Map(),intervals=[];
 const records=studyCases(model,true).map((c,i)=>{
  const {analysis,transfer,members,stories}=solveTrial36({frame,solver,geometry,dead},c);
  const {comboId,offset}=c;
  for(const m of members)for(const method of methods){
   const memberId=m.memberId;
   const span=spans.get(memberId),zones=fields36(m,method);
   const cuts=[...zones.My,...zones.Mz];
   const clear=cuts.some(v=>v.start<span.end&&v.end>span.start);
   const {first,second,amplified}=m.axes[1];
   const r={comboId,offset,method,memberId,base:i<18,component:cuts.length>0,
    clear,vector:zones.vector.length>0,count:cuts.length,cuts:{My:zones.My,Mz:zones.Mz},
    first,after:method==='direct'?second:amplified};
   need(!map.has(key(r))&&(!r.base||offset===0),'ALT_CASE');
   map.set(key(r),r);
   if(i>=18||method!=='direct'||name==='R35')continue;
   for(const kind of kinds)for(const [j,v]of zones[kind].entries()){
    const area=v.end<=span.start?'i':v.start>=span.end?'j':
     v.start>=span.start&&v.end<=span.end?'span':'cross';
    intervals.push({trial:name,combo:comboId,member:memberId,kind,index:j+1,startM:v.start,endM:v.end,area});
   }
  }
  progress(comboId,offset);
  return {comboId,offset,stories,members,
   support:{direct:support.check(c,analysis.direct),sway:support.check(c,transfer)}};
 });
 const sweep=sweep36(records),foundation=support.summarize(records);
 need(map.size===7800&&foundation.groundVerified===false,'ALT_COVERAGE');
 const sourceHash=frameHash(model);
 need(sourceHash===(name==='R35'?RC35_FRAMES.R35:ALT36[name]),'ALT_HASH');
 return {name,map,intervals,sweep,foundation,sourceHash};
}
function compare(reference,model){
 const {map,sweep,foundation,sourceHash}=model;
 const changes=[],rows=[];
 for(const [id,r] of reference.map){
  const v=map.get(id);
  need(v&&r.base===v.base,'ALT_MATCH');
  const {comboId,method,memberId,offset,base}=r;
  const project=w=>({component:w.component,clear:w.clear,vector:w.vector,intervals:w.count});
  const overlap=['My','Mz'].some(axis=>r.cuts[axis].some(a=>v.cuts[axis].some(b=>
   Math.max(a.start,b.start)<Math.min(a.end,b.end))));
  const cell={comboId,offset,memberId,method,base,R35:project(r),trial:project(v),overlap};
  rows.push(cell);
  if(base&&method==='direct'&&r.component!==v.component){
   changes.push({...cell,R35Mz:[...r.first,...r.after],trialMz:[...v.first,...v.after]});
  }
 }
 const entry=(k,limited)=>{
  const ix=limited?'basis':'all';
  const group=rows.filter(r=>r.method===k&&(!limited||r.base));
  const count=fn=>group.reduce((t,v)=>t+Number(fn(v)),0);
  const diff=field=>{
   const from=count(x=>x.R35[field]),to=count(x=>x.trial[field]);
   const removed=count(x=>x.R35[field]&&!x.trial[field]),added=count(x=>!x.R35[field]&&x.trial[field]);
   need(from-removed+added===to,'ALT_DELTA');
   return {from,to,removed,added};
  };
  const component=diff('component'),clear=diff('clear'),vector=diff('vector');
  const {cases,intervals,zeroes,vectorCases,vectorIntervals,five,ends,peakOver,worstColumn}=sweep[ix][k];
  need(cases===component.to&&component.from===reference.sweep[ix][k].cases&&
   vectorCases===vector.to&&vector.from===reference.sweep[ix][k].vectorCases&&
   group.length===(limited?702:3900)&&group.reduce((n,r)=>n+r.trial.intervals,0)===intervals,'ALT_SCOPE');
  const common=count(x=>x.R35.component&&x.trial.component);
  const overlap=count(x=>x.overlap);
  need(common>=overlap,'ALT_OVERLAP');
  return {component,clear,vector,common,overlap,intervals,zeroes,vectorIntervals,five,ends,peakOver,maxColumn:worstColumn.ratio};
 };
 const summary={sourceHash,basis:by(k=>entry(k,true)),all:by(k=>entry(k,false)),
  partial:by(k=>foundation[k].partial),maxPressure:by(k=>foundation[k].maxPressure),
  centeredWidth:foundation.sensitivity?.B??null,adverseWidth:foundation.shifted?.B??null,
  stability:sweep.stability,changes};
 return {summary,rows,events:sweep.events,intervals:model.intervals};
}

export function alternatives36(progress=()=>{}){
 let completed=0;
 const total=(Object.keys(ALT36).length+1)*100;
 const tick=(comboId,offset)=>progress(++completed,total,comboId,offset);
 const ref=snapshot('R35',studyFrame('R35'),tick);
 const models=Object.fromEntries(Object.keys(ALT36).map(tag=>[tag,compare(ref,snapshot(tag,alternative36(tag),tick))]));
 need(completed===total,'ALT_PROGRESS');
 return {schema:'rc36-alternatives-v1',sourceHash:RC35_FRAMES.R35,models,
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',sourceRowsReclassified:0,
  appliedToModel:false,designTransferAllowed:false,fabricationApproved:false,groundVerified:false,
  bracingAccepted:false,kAccepted:false};
}
