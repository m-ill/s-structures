import {garageFocus,garageTrace,garageReadout} from '../garage/trace.js';
import {buildFixedDofs} from '../../solver/domain/supportConstraints.js';
import {governing,rollup} from './scope.js';
import {support,requireProject as ensure,select} from './contract.js';
import {projectImpacts,stiffnessChanges} from './impacts.js';
import {selectedRevision} from './workflow.js';

// A route is a connected, non-rising path, never an attribution of the entire
// support reaction to one beam. Retain every incident action along that path.
export function projectPath(model,memberId,end,preferred){
 const nodes=new Map(model.nodes.map(n=>[n.id,n])),links=new Map(model.nodes.map(n=>[n.id,[]]));
 const member=model.members.find(m=>m.id===memberId);
 ensure(member&&['i','j'].includes(end),'PROJECT_MEMBER',memberId);
 const start=end==='i'?member.n1:member.n2;
 for(const m of model.members){
  for(const [a,b] of [[m.n1,m.n2],[m.n2,m.n1]]){
   const drop=nodes.get(a).z-nodes.get(b).z;
   // An incoming horizontal member does not carry this path back to its
   // opposite end. An upper column end can still lead down that column.
   if(m===member&&drop<=1e-9)continue;
   if(drop>=-1e-9)links.get(a).push({memberId:m.id,from:a,to:b,drop});
  }
 }
 const fixed=buildFixedDofs(model.nodes);
 const vertical=new Set(model.nodes.filter((n,i)=>fixed.has(i*6+2)||
  n.support==='spring'&&n.spring?.kz>0).map(n=>n.id));
 const queue=[start],parents=new Map([[start,null]]),supports=[],partial=[];
 for(let i=0;i<queue.length;i++){
  const node=queue[i];
  if(support(nodes.get(node))){
   if(vertical.has(node)){supports.push(node);continue;}
   // A lateral restraint can give a reaction and still transfer gravity
   // through the members below. Keep its reaction available for inspection.
   partial.push(node);
  }
  for(const step of links.get(node).sort((a,b)=>b.drop-a.drop))if(!parents.has(step.to)){
   parents.set(step.to,step);
   queue.push(step.to);
  }
 }
 supports.push(...partial);
 const base=preferred||supports[0]||null,steps=[];
 ensure(!preferred||supports.includes(preferred),'PROJECT_UNREACHABLE_SUPPORT',preferred);
 for(let id=base;id&&parents.get(id);id=parents.get(id).from)steps.unshift(parents.get(id));
 return {start,end,base,supports,steps};
}
// Row navigation is a fresh choice. Do not inherit the previous end or
// footing. For joints prefer an incoming column, then an incident beam.
export function focusFromRow(model,row){
 const {category,entityId,comboId}=row;
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 if(category==='foundation'||category==='connection'){
  const id=entityId.slice(entityId.indexOf(':')+1);
  const level=nodes.get(id)?.z;
  const rank=m=>{
   const dz=nodes.get(m.n1===id?m.n2:m.n1).z-level;
   return dz>1e-9?0:dz< -1e-9?2:1;
  };
  const m=model.members.filter(a=>a.n1===id||a.n2===id).sort((a,b)=>rank(a)-rank(b))[0];
  ensure(m,'PROJECT_NODE_REQUIRED',id);
  return {memberId:m.id,comboId,end:m.n1===id?'i':'j',...(category==='foundation'?{supportId:id}:{})};
 }
 const m=model.members.find(a=>a.id===entityId);
 ensure(m,'PROJECT_MEMBER',entityId);
 const a=nodes.get(m.n1),b=nodes.get(m.n2);
 const length=Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
 const station=Number.isFinite(row.x)?row.x:row.concurrentDemand?.x;
 const end=Number.isFinite(station)?station>length/2?'j':'i':b.z<a.z?'j':'i';
 return {memberId:entityId,comboId,end};
}
export const changedMarks=journal=>[...new Set(journal.flatMap(c=>
 c.kind==='member'?[c.memberId]:c.kind==='anchorage'?[c.memberId,c.detailId]:[c.detailId]).filter(Boolean))];

export function focusMember(revision,journal=[]){
 if(revision.kind==='garage')return garageFocus(revision);
 const {model,rows}=revision;
 const z=new Map(model.nodes.map(n=>[n.id,n.z]));
 const beams=model.members.filter(m=>Math.abs(z.get(m.n1)-z.get(m.n2))<1e-8);
 const m=beams.find(b=>journal.some(r=>r.memberId===b.id&&r.kind==='member'))||beams[0]||model.members[0];
 const choices=rows.filter(r=>r.entityId===m.id&&r.checkId==='rc-section-strength'&&r.status!=='N_A');
 const comboId=governing(choices)?.comboId??revision.traces[0].id;
 let end=z.get(m.n2)<z.get(m.n1)?'j':'i';
 const other=end==='i'?'j':'i';
 if(!projectPath(model,m.id,end).base&&projectPath(model,m.id,other).base)end=other;
 return {memberId:m.id,comboId,end};
}
export function projectTrace(revision,{memberId,comboId,end='i',supportId}){
 if(revision.kind==='garage')return garageTrace(revision,{memberId,comboId,end,supportId});
 const combo=revision.traces.find(c=>c.id===comboId);
 ensure(combo,'PROJECT_COMBO_LINK',comboId);
 const path=projectPath(revision.model,memberId,end,supportId);
 const ids=[path.start,...path.steps.map(s=>s.to)],group=new Set([memberId,...path.steps.map(s=>s.memberId)]);
 const nodes=ids.map(id=>combo.nodes.find(n=>n.nodeId===id));
 const footing=combo.foundations.find(f=>f.nodeId===path.base)??null;
 const members=combo.members.filter(m=>group.has(m.id));
 const entities=new Set([...group,...ids.map(id=>'joint:'+id),...footing?[footing.entityId]:[]]);
 const rows=revision.rows.filter(r=>entities.has(r.entityId)&&r.comboId===comboId);
 const controls=[];
 const source=revision.rows.filter(r=>r.entityId===memberId&&!rollup(r)&&r.status!=='N_A');
 for(const k of new Set(source.map(r=>r.checkId)))controls.push(governing(source.filter(r=>r.checkId===k)));
 return {comboId,runId:combo.runId,memberId,path,nodes,members,footing,rows,controls};
}
const indicators=r=>({revision:r.id,modelHash:r.modelHash,method:r.method,loads:select(r.ledger,'mode basisHash dead above mass ex ey wx wy baseOrigin patterns reference externalReference externalCases nativeSelfWeight legacyWeight'),
 ...select(r.summary,'total counts pending unresolved review aggregates'),issues:r.issues.slice(0,8)});
function excludedLocks(result,offset,limit){
 const ids=result.search?.excludedLocks??[];
 return {count:ids.length,ids:ids.slice(offset,offset+limit)};
}
export function projectReadout(result,selection,{revision,comboId,memberId,end,supportId,offset=0,limit=12}={}){
 const current=selectedRevision(result,selection);
 if(revision)ensure(revision===current.id,'PROJECT_REVIEW_STALE');
 ensure(Number.isInteger(offset)&&offset>=0&&Number.isInteger(limit)&&limit>=1&&limit<=30,'PROJECT_PAGE_RANGE');
 if(current.kind==='garage')return garageReadout(result,selection,{revision,comboId,memberId,end,supportId,offset,limit});
 const {comparison:c}=result;
 const impacts=projectImpacts(result),sections=stiffnessChanges(result);
 const info={ok:true,digest:result.digest,projectStatus:result.projectStatus,designTransferAllowed:false,
  context:structuredClone(result.context),selection,decision:result.decision,...indicators(current),base:indicators(result.base),
  trial:result.trial?indicators(result.trial):null,loadRevision:result.loadRevision?indicators(result.loadRevision):null,
  attempts:result.search?.attempts?.map(a=>select(a,'stage id counts pending regressions improved selected concerns'))??[],
  excludedLocks:excludedLocks(result,offset,limit),
  momentReviewCount:impacts.filter(r=>r.axes?.length).length,
  impactCount:impacts.length,impacts:impacts.slice(offset,offset+limit),stiffnessCount:sections.length,
  uncrackedKNm2:sections.slice(offset,offset+limit),comparison:c?{regressions:c.regressions.length,
   improved:c.improved.length,deferred:c.deferred.length,worse:c.worse.length,loadsChanged:c.loadsChanged}:null,
  issues:[...current.issues,...result.issues].slice(0,16),issueCount:current.issues.length+result.issues.length,journalCount:result.journal.length,
  journal:result.journal.slice(offset,offset+limit).map(i=>({...select(i,'kind memberId detailId fields reason'),
   ...Object.fromEntries(['before','after'].map(k=>[k,select(i[k],'version B H barSize sideBarSize topCount bottomCount yCount zCount sectionId bottomSpacingB bottomSpacingL')]))})),
  combinations:current.traces.map(c=>c.id),entityCount:current.summary.entities.length,
  targets:current.summary.entities.slice(offset,offset+limit)};
 if(memberId||comboId||end||supportId){
  ensure(revision,'PROJECT_REVISION_REQUIRED');
  const args=focusMember(current,result.journal);
  const trace=projectTrace(current,{memberId:memberId??args.memberId,comboId:comboId??args.comboId,end:end??args.end,supportId});
  info.trace={...select(trace,'comboId runId memberId path footing'),controls:trace.controls,
   joint:trace.nodes[0],rowCount:trace.rows.length,rows:trace.rows.slice(offset,offset+limit)};
 }
 return structuredClone(info);
}
