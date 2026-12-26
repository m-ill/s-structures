// Fixed public models. The original 18 centered strength combinations are
// always compared, including members without any over-limit interval.
import {studyCases,studyFrame,RC35_FRAMES} from './rc35Models.js';
import {trialFrame36,RC36_HASH} from './rc36Model.js';
import {seismicMembers} from './rc34SeismicJointSection.js';
import {frame35,solve35} from './rc35Frame.js';
import {effectiveLengths,sections35} from './rc35Limits.js';
import {storyResults} from './rc35Stories.js';
import {transfer35,transferSolver} from './rc35Transfer.js';
import {trace35} from './rc35Intervals.js';
import {arrayMoment} from './rc35Fields.js';
import {endMoment} from './rc34EndMoment.js';
import {fields36,require36 as need} from './rc36Fields.js';

const axes=['My','Mz'],kinds=[...axes,'vector'],routes=['direct','sway'];
const {abs,min,max}=Math;
const width=z=>1000*(z.end-z.start);

export function intersections36(left,right){
 const common=[];
 for(const [i,a]of left.entries())for(const [j,b]of right.entries()){
  const start=max(a.start,b.start),end=min(a.end,b.end);
  if(end>start)common.push({i:i+1,j:j+1,start,end});
 }
 return common;
}

function area({start,end},span){
 if(end<=span.start)return 'i';
 if(start>=span.end)return 'j';
 if(span.start<=start&&end<=span.end)return 'span';
 return 'cross';
}

function state(m,span,method){
 const sets=fields36(m,method);
 for(const axis of kinds){
  let prior=0;
  for(const z of sets[axis]){
   need(prior<=z.start&&z.start<z.end&&z.end<=m.length+1e-10,'BOUNDS');
   prior=z.end;
   z.area=area(z,span);
  }
 }
 const worst=axes.flatMap(axis=>sets[axis].map(z=>({axis,...z})))
  .sort((a,b)=>b.amount-a.amount||(a.axis===b.axis?a.x-b.x:a.axis==='My'?-1:1))[0]??null;
 return {...sets,worst};
}

function inventory(trial,progress){
 const model=trial==='R36'?trialFrame36():studyFrame(trial),frame=frame35(model),solver=transferSolver(frame);
 const detail=seismicMembers(model),geometry=effectiveLengths(frame,sections35(model));
 const panels=new Map(model.designDetails.connections.map(j=>[j.nodeId,j]));
 const combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo}).first;
 const cases=studyCases(model).filter(c=>c.offset===0),out=new Map();
 need(cases.length===18,'NOMINAL_CASES');
 for(const [i,c]of cases.entries()){
  const a=solve35(frame,c);
  const stories=storyResults(frame,c,geometry,a,dead);
  const t=transfer35(frame,solver,a,stories);
  for(const member of trace35(frame,a,t)){
   const {memberId:id,length:L}=member,{m,rt}=frame.slots.get(id);
   const {column,clear}=detail.get(id);
   const face=nodeId=>{
    if(frame.nodes.get(nodeId).support==='fixed')return 0;
    const j=panels.get(nodeId);
    return (column?j.jointPanelHeight:j.jointWidth)/2;
   };
   const span={start:face(m.n1),end:L-face(m.n2)};
   need(abs(span.end-span.start-clear)<1e-10,'SPAN');
   const key=c.comboId+'|'+id;
   need(!out.has(key),'DUPLICATE');
   const reference=JSON.stringify([m.n1,m.n2,rt,L,c.combo.factors,column]);
   out.set(key,{reference,member,column,combo:c.comboId,info:{span,
    direct:state(member,span,'direct'),sway:state(member,span,'sway')}});
  }
  progress(i+1,18,c.comboId,c.offset,trial);
 }
 need(out.size===702,'CASE_SPACE');
 return out;
}

function repeatPoint(member,peak,method){
 if(!peak)return null;
 const {axis,x}=peak,e=member.axes.find(a=>a.axis===axis);
 const get=values=>arrayMoment(values,x,member.length)+e.udl*x*(member.length-x)/2;
 const first=get(e.first),second=get(method==='direct'?e.mesh:e.amplified);
 const {exceeds,extra}=endMoment(first,second,1.4);
 return {axis,x,first,second,exceeds,extra};
}

function compare(a,b,method){
 const left=a.info[method],right=b.info[method];
 const fromDetail=repeatPoint(b.member,left.worst,method);
 const fromTrial=repeatPoint(a.member,right.worst,method);
 const pairs=axis=>intersections36(left[axis],right[axis]).map(v=>({...v,axis,
  area0:area(v,a.info.span),area1:area(v,b.info.span)}));
 const common=axes.flatMap(pairs);
 need(!fromDetail?.exceeds&&!fromTrial?.exceeds||common.length,'OVERLAP');
 return {fromDetail,fromTrial,common,vector:pairs('vector')};
}

function summary(rows,method,trialKey='R35'){
 const any=(f)=>rows.filter(f).length;
 const sums={};
 for(const trial of ['detail',trialKey]){
  const get=r=>r[trial][method];
  const list=rows.flatMap(r=>axes.flatMap(k=>get(r)[k]));
  const vec=rows.flatMap(r=>get(r).vector);
  const clear=z=>z.area==='span'||z.area==='cross';
  sums[trial]={
   cases:any(r=>get(r).worst),columns:any(r=>r.column&&get(r).worst),
   axes:rows.reduce((n,r)=>n+axes.filter(k=>get(r)[k].length).length,0),
   intervals:list.length,firstZero:list.filter(z=>z.zero).length,span:list.filter(clear).length,
   spanCases:any(r=>axes.some(k=>get(r)[k].some(clear))),
   vectorCases:any(r=>get(r).vector.length),vectorIntervals:vec.length,vectorSpan:vec.filter(clear).length,
   vectorColumns:any(r=>r.column&&get(r).vector.length),
   onlyComponent:any(r=>get(r).worst&&!get(r).vector.length),
   widthMm:list.reduce((s,z)=>s+width(z),0),maxExcess:max(0,...list.map(z=>z.amount))
  };
 }
 const c=r=>trialKey==='R35'?r[method]:r.trial[method],d=r=>c(r).fromDetail?.exceeds,b=r=>c(r).fromTrial?.exceeds;
 const shared=rows.flatMap(r=>c(r).common);
 return {...sums,sharedCases:any(r=>c(r).common.length),shared:shared.length,
  sharedVectorCases:any(r=>c(r).vector.length),
  bothClear:shared.filter(z=>z.area0==='span'&&z.area1==='span').length,
  fromDetail:any(d),fromTrial:any(b),both:any(r=>d(r)&&b(r)),
  missed:any(r=>c(r).common.length&&!d(r)&&!b(r)),
  sameAxes:any(r=>axes.every(k=>!!r.detail[method][k].length===!!r[trialKey][method][k].length)),
  sharedMm:shared.reduce((s,z)=>s+width(z),0)};
}

export function compare36(progress=()=>{}){
 const left=inventory('detail',progress),right=inventory('R35',progress),candidate=inventory('R36',progress);
 const rows=[...left.keys()].sort().map(key=>{
  const a=left.get(key),b=right.get(key);
  const c=candidate.get(key);
  need(a.reference===b?.reference&&a.reference===c?.reference,'REFERENCE');
  const {combo,column,member:{memberId,length}}=a;
  return {combo,memberId,column,length,detail:a.info,R35:b.info,R36:c.info,
   direct:compare(a,b,'direct'),sway:compare(a,b,'sway'),
   trial:{direct:compare(a,c,'direct'),sway:compare(a,c,'sway')}};
 });
 return {schema:'rc36-position-v1',sourceHash:{detail:RC35_FRAMES.detail,R35:RC35_FRAMES.R35,R36:RC36_HASH},
  summary:{members:39,combinations:18,rows:rows.length,direct:summary(rows,'direct'),sway:summary(rows,'sway'),
   trial:Object.fromEntries(routes.map(method=>{
    const count=fn=>rows.filter(fn).length;
    const tr=summary(rows,method,'R36');
    return [method,{...tr,
     newlyFlagged:count(r=>!r.detail[method].worst&&r.R36[method].worst),
     cleared:count(r=>r.detail[method].worst&&!r.R36[method].worst)}];
   }))},
  rows,status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',
  designTransferAllowed:false,sourceRowsReclassified:0};
}

export function* intervals36(position,trials=['detail','R35','R36']){
 for(const r of position.rows)for(const trial of trials)for(const method of routes){
  for(const kind of kinds)for(const [j,z]of r[trial][method][kind].entries()){
   yield {trial,combo:r.combo,member:r.memberId,kind,index:j+1,startM:z.start,endM:z.end,area:z.area,
    method,sourceHash:position.sourceHash[trial],zone:z};
  }
 }
}
