// Fixed public example. Compare concurrent total moments with first-order
// values in the same coordinate convention. No ratio floor, zero-zone
// waiver, force envelope substitution or automatic bracing inference.
import {stableHash} from '../../core/stableHash.js';
import {frameHash} from './analysis.js';
import {studyCases,studyFrame,RC35_FRAMES} from './rc35Models.js';
import {frame35,solve35,combine} from './rc35Frame.js';
import {trace35} from './rc35Intervals.js';
import {arrayMoment} from './rc35Fields.js';
import {sections35,effectiveLengths} from './rc35Limits.js';
import {storyResults,storyEnvelope} from './rc35Stories.js';
import {transferSolver,transfer35} from './rc35Transfer.js';
import {supportChecks} from './rc35Contact.js';
import {fields36} from './rc36Fields.js';
import {endMoment} from './rc34EndMoment.js';
import {require37 as need,trial37,J37} from './rc37Model.js';

const {abs,max,min}=Math;
const routes=['direct','sway'];
const key=r=>[r.member,r.combo,r.offset].join('/');
const routeKey=({member,axis,side,combo,offset})=>[member,axis,side,combo,offset].join('/');
export const blocked37=Object.freeze({designTransferAllowed:false,engineeringQualification:'NOT_ESTABLISHED',
 appliedToModel:false,fabricationApproved:false,sourceRowsReclassified:0});

export function role37(model){
 const links=new Map(model.designDetails.connections.map(t=>[t.nodeId,t]));
 const columns=model.members.filter(m=>m.id.startsWith('C'));
 need(columns.length===18&&links.size===18&&model.members.length===39,'SYSTEM');
 const roles=model.members.map(m=>{
  const column=columns.includes(m),attached=[m.n1,m.n2].map(n=>links.get(n));
  need(m.type==='frame'&&!m.taper&&m.releases?.i==='rigid'&&m.releases?.j==='rigid','RIGID');
  if(!column)need(/^B[XY]/.test(m.id)&&attached.every(t=>t?.restraint==='rigid'&&
    t.memberIds.includes(m.id)&&columns.some(c=>[c.n1,c.n2].includes(t.nodeId)&&
     t.memberIds.includes(c.id))),'RESTRAINT_LINK');
  const faces=attached.map((p,i)=>{
   if(!p){
    need(column&&!i&&model.nodes.find(t=>t.id===m.n1)?.support==='fixed','BASE_FACE');
    return 0;
   }
   need(p.memberIds.includes(m.id)&&p.jointWidth===p.jointDepth&&p.jointWidth>0&&
    p.jointPanelHeight>0,'FACE');
   return (column?p.jointPanelHeight:p.jointWidth)/2;
  });
  return {member:m.id,role:column?'COMPRESSION':'RESTRAINING_BEAM',faces,
   nodes:[m.n1,m.n2],included:true,allPositionsExplicit:column,biaxialExplicit:column};
 });
 return roles;
}

// Keep the sign convention used for physical cuts in rc35Stories. A
// uniform gravity load produces a quadratic Mz even between mesh nodes.
export function moment37(record,axis,x){
 const {first,total,w}=record.fields[axis],L=record.length;
 need(Number.isFinite(x)&&x>=0&&x<=L,'STATION');
 const at=a=>arrayMoment(a,x,L)+w*x*(L-x)/2;
 const one=at(first),two=at(total);
 return {x,one,two,...endMoment(one,two,1.4)};
}
function finiteWitness(row,axis,z){
 const candidates=[(z.start+z.x)/2,(z.x+z.end)/2,(z.start+z.end)/2]
  .map(x=>moment37(row,axis,x)).filter(r=>r.exceeds&&abs(r.one)>r.tolerance);
 const best=candidates.sort((a,b)=>b.extra-a.extra)[0];
 return best?{x:best.x,first:best.one,second:best.two,excess:best.extra}:null;
}

function totals(){
 return {pairs:0,over:0,beams:0,columns:0,overAxes:0,intervals:0,containZero:0,finiteWitnesses:0,
  clear:0,vector:0,ends:0,endOver:0,faces:0,faceOver:0,facesByPair:0,peakOver:0,
  underResolved:0,over5:0,columnEnds:0,largest:null,highestFace:null};
}

function memberRow(m,role,context,method,g,basic,events,track,values,firstForce,state){
 const {memberId:member,length,axes:parts}=m,column=role.role==='COMPRESSION';
 const {comboId:combo,offset}=context;
 const row={combo,offset,member,length,role:role.role,method,fields:{},zones:[],
  lo:role.faces[0],hi:length-role.faces[1],P:state[0],T:-state[3]};
 need(row.hi>row.lo&&(column?min(firstForce[0],state[0])>0:max(abs(firstForce[0]),abs(state[0]))<1e-7),
  'MEMBER_ROLE');
 const key2=method==='direct'?'mesh':'amplified',ref=fields36(m,method);
 const groups=basic?[g.all,g.basic]:[g.all];
 let caught=false,atFace=false;
 for(const v of parts){
  const {axis}=v,r=v[method],total=v[key2],field={first:v.first,total,w:v.udl};
  row.fields[axis]=field;
  const spans=ref[axis];
  for(const a of spans){
   const witness=finiteWitness(row,axis,a);
   const overClear=min(a.end,row.hi)>max(a.start,row.lo);
   const z={axis,...a,witness,overClear};row.zones.push(z);
   for(const t of groups){
    t.intervals++;
    if(a.zero)t.containZero++;
    if(witness)t.finiteWitnesses++;
    if(!t.largest||a.amount>t.largest.excess)t.largest={combo,offset,member,axis,x:a.x,
     first:a.before,second:a.after,excess:a.amount};
   }
  }
  for(const t of groups){
   t.overAxes+=Number(spans.length>0);
   t.peakOver+=Number(r.peakExceeds);
  }
  for(const [i,x] of [row.lo,row.hi].entries()){
   const end=moment37(row,axis,i?length:0),face=moment37(row,axis,x);
   const e={combo,offset,member,axis,side:i?'j':'i',...face};
   if(face.exceeds){events.push(e);atFace=true;}
   if(track.has(routeKey(e)))values.push(e);
   for(const t of groups){
    t.ends++;t.faces++;t.endOver+=Number(end.exceeds);t.faceOver+=Number(face.exceeds);
    if(face.ratio!==null&&face.ratio>(t.highestFace?.ratio??-1))t.highestFace=e;
    if(column){
     t.columnEnds++;
     if(endMoment(end.one,end.two,1.05).exceeds)t.over5++;
    }
   }
  }
  if(spans.length)for(let k=0;k<=8;k++){
   if(moment37(row,axis,k*length/8).exceeds)caught=true;
  }
 }
 row.over=row.zones.length>0;
 row.clear=row.zones.some(z=>z.overClear);
 row.vector=ref.vector.length>0;
 row.endOnlyWouldMiss=row.over&&!parts.some(v=>v[method].ends.some(Boolean));
 for(const t of groups){
  t.pairs++;
  t.vector+=Number(row.vector);t.clear+=Number(row.clear);
  t.facesByPair+=Number(atFace);
  if(row.over){
   t.over++;t[column?'columns':'beams']++;
   if(!caught)t.underResolved++;
  }
 }
 return row;
}

export function compareScope37(original,proposed){
 const map=new Map(proposed.map(t=>[key(t),t]));
 need(original.length===702&&map.size===702,'PAIR_COVERAGE');
 const change={kept:0,added:0,removed:0,clearBoth:0,overlap:0,relocated:0,rows:[]};
 for(const a of original){
  const b=map.get(key(a));
  need(b&&a.length===b.length&&a.role===b.role&&a.method===b.method,'CORRESPONDENCE');
  let type='clearBoth';
  if(a.over&&b.over){
   change.kept++;
   const overlap=a.zones.some(z=>b.zones.some(t=>z.axis===t.axis&&min(t.end,z.end)>max(t.start,z.start)));
   type=overlap?'overlap':'relocated';
  }else if(a.over)type='removed';
  else if(b.over)type='added';
  change[type]++;
  change.rows.push({key:key(a),type});
 }
 return change;
}

export function runScope37(model,options){
 const source=frameHash(model);
 need([RC35_FRAMES.R35,J37].includes(source),'SOURCE');
 return frameScope(model,source,options);
}

// Synthetic three-storey comparison only. Each caller binds its own frozen
// book. Keep the RC37 allowlist intact when testing a redesigned frame.
export function frameScope(model,source,{divisions=8,extended=true,follow=null,observe,progress=()=>{}}={}){
 need(frameHash(model)===source&&[4,8,16].includes(divisions)&&typeof extended==='boolean','SOURCE');
 const roles=role37(model),members=new Map(roles.map(r=>[r.member,r]));
 const frame=frame35(model),sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')},divisions).first;
 const solver=transferSolver(frame),support=supportChecks(model),cases=studyCases(model,extended);
 const basic=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 need(basic.size===18&&cases.length===(extended?100:34),'CASES');
 const selected=extended?cases:cases.filter(c=>!c.offset&&basic.has(c.comboId));
 const group=()=>({all:totals(),basic:totals(),events:[],rechecked:[],ledger:[]});
 const result={direct:group(),sway:group()},stories=[],contact=[];
 const watch=Object.fromEntries(routes.map(k=>[k,new Set((follow?.[k]?.events??[]).map(routeKey))]));
 for(const [i,c] of selected.entries()){
  const {comboId,offset}=c,isBase=offset===0&&basic.has(comboId);
  const a=solve35(frame,c,divisions),st=storyResults(frame,c,geometry,a,dead);
  const transfer=transfer35(frame,solver,a,st),traces=trace35(frame,a,transfer);
  const direct={end:a.direct.end,change:new Map([...a.direct.end].map(([id,v])=>[id,combine(v,a.first.end.get(id),-1)]))};
  if(extended)contact.push({comboId,offset,support:{direct:support.check(c,a.direct),sway:support.check(c,transfer)}});
  stories.push(...st);
  for(const method of routes){
   const g=result[method],state=method==='direct'?direct:transfer;
   const rows=traces.map(t=>memberRow(t,members.get(t.memberId),c,method,g,isBase,g.events,
    watch[method],g.rechecked,a.first.end.get(t.memberId),state.end.get(t.memberId)));
   if(isBase)g.ledger.push(...rows);
   if(observe)observe({source,divisions,extended,c,method,rows,a,state,stories:st,frame,sections,isBase});
  }
  progress(i+1,selected.length,comboId);
 }
 const lengthRows=stories.flatMap(s=>s.columns);
 need(geometry.length===36&&lengthRows.length===36*selected.length,'LENGTH_ROWS');
 const directions=storyEnvelope(stories);
 const lengths={storyDirections:stories.length,observed:stories.filter(t=>t.Q!==null).length,
  qMax:max(...directions.map(s=>s.qMax)),undefinedQ:stories.filter(t=>t.Q===null).length,
  zeroMovementUnexcited:stories.filter(t=>t.route==='NO_EXCITATION').length,
  bracedAssumptionShort:lengthRows.filter(c=>c.braced.shortBraced).length,
  swayEstimateLong:geometry.filter(v=>!v.shortUnbraced).length*selected.length,
  bracingVerified:false,waiverApplied:false,directions};
 for(const method of routes){
  const r=result[method];
  need(r.ledger.length===702&&new Set(r.ledger.map(key)).size===702&&
   r.all.pairs===39*selected.length&&r.all.ends===r.all.pairs*4&&r.all.faces===r.all.ends&&
   r.events.length===r.all.faceOver&&r.rechecked.length===watch[method].size,'INVENTORY');
 }
 need(frameHash(model)===source,'MODEL_CHANGED');
 return {source,divisions,roles,lengths,...result,
  foundation:extended?support.summarize(contact):null,...blocked37};
}

export function scopePair37(progress=()=>{},observe){
 const original=runScope37(studyFrame('R35'),{progress:(i,n,c)=>progress(i,2*n,c)});
 const proposed=runScope37(trial37(),{follow:original,observe,progress:(i,n,c)=>progress(n+i,2*n,c)});
 const change=Object.fromEntries(routes.map(k=>[k,compareScope37(original[k].ledger,proposed[k].ledger)]));
 const identity=stableHash([original.source,proposed.source,original.roles,proposed.roles,original.divisions,
  original.direct.ledger.map(r=>[key(r),r.zones.map(z=>z.axis)]),change.direct.rows]);
 return {schema:'rc37-scope-v1',identity,original,proposed,change,...blocked37};
}
