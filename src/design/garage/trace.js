import { garageRows,category,controls } from './summary.js';

const key=r=>({id:r.id,mark:r.mark,kind:category(r),level:r.level,status:r.status});
const add=(m,k,v)=>{
  if (!m.has(k)) m.set(k,new Set());
  m.get(k).add(v);
};

// Recover geometric support connectivity from the condensed node map. The
// graph is a route through the structure, not a partition of global forces.
export function connectGarage(mesh,v) {
  const down=new Map(),base=new Map(),on=new Map();
  for (const e of mesh.edges) {
    if (e.kind==='column'||e.kind==='wall') add(down,e.j,e.owner);
    else if (e.kind==='beam') for (const i of [e.i,e.j]) add(on,i,e.owner);
  }
  for (const f of v.foundations.rows) for (const s of f.sourceActions) add(base,s.id,f.id);
  for (const r of [...v.members,...v.walls]) {
    const a=mesh.items.get(r.id), b=r.kind==='beam';
    const nodes=b?[a.i,a.j]:a.edges.filter(e=>e.kind!=='collector').map(e=>e.i);
    const ids=new Set(r.footings??[]);
    for (const i of nodes) {
      for (const k of base.get(mesh.nodes[i].id)??[]) ids.add(k);
      const columns=down.get(i);
      for (const k of columns??[]) ids.add(k);
      if (!columns?.size&&!mesh.nodes[i].fixed) for (const k of on.get(i)??[]) ids.add(k);
    }
    for (const k of r.supports??[]) if (k) ids.add(k);
    ids.delete(r.id);
    r.routes=[...ids];
  }
}

export function garageFocus(v) {
  const row=v.panels.find(x=>!x.ground&&x.material==='HCS')??v.members[0]??v.walls[0];
  return {memberId:row.id,comboId:'service',end:'i'};
}
export function garageTrace(v,{memberId,comboId='service',end='i',supportId}) {
  const list=garageRows(v),index=new Map(list.map(r=>[r.id,r])),start=index.get(memberId);
  if (!start) throw new Error('PROJECT_CHECK_IN_REVISION');
  if (!['i','j'].includes(end)||!Object.hasOwn(v.scope.factors,comboId)) throw new Error('PROJECT_COMBO_LINK');
  const next=r=>[...new Set(r.paths?[...r.paths].sort((a,b)=>b.area-a.area).map(p=>p.id):r.routes??[r.support,r.owner])].filter(k=>index.has(k));
  const queue=[[memberId]],seen=new Set([memberId]),found=[];
  let path;
  for (let p=0;p<queue.length;p++) {
    const chain=queue[p], r=index.get(chain.at(-1));
    if (category(r)==='foundation') {
      found.push(r.id);
      if (!path&&(!supportId||supportId===r.id)) path=chain;
      continue;
    }
    const links=next(r);
    if (p===0&&end==='j') links.reverse();
    for (const id of links) if (!seen.has(id)) {seen.add(id);queue.push([...chain,id]);}
  }
  if (supportId&&!path) throw new Error('PROJECT_SUPPORT_PATH');
  const chain=path??queue.at(-1);
  const around=list.filter(r=>next(r).includes(memberId));
  const rows=chain.map(k=>index.get(k)),foot=path?rows.at(-1):null;
  return {memberId,comboId,end,runId:v.id,start,rows,controls:controls(start),
    path:{steps:rows.map(key),base:foot?.id??null,reachable:found,alternatives:next(start)},
    sources:around.map(key),footing:foot?.cases[comboId]};
}

export function garageReadout(result,selection,{revision,memberId,comboId,end,supportId,offset,limit}) {
  const v=result[selection], rows=garageRows(v);
  const info={ok:true,revision:v.id,projectStatus:result.projectStatus,designTransferAllowed:false,digest:result.digest,
    selection,decision:result.decision,counts:v.summary.counts,summary:v.summary,
    base:result.base.summary,trial:result.trial?.summary,entityCount:rows.length,
    combinations:Object.keys(v.scope.factors),targets:rows.slice(offset,offset+limit).map(key),
    journalCount:result.changes.length,journal:result.changes.slice(offset,offset+limit),
    original:v.demand.summary,worksheet:result.reference.summary};
  const studies=result.studies;
  if(studies)info.diagnostics={revision:studies.revision,adopted:false,designTransferAllowed:false,
    spans:studies.spans.length,released:studies.pins?.rows.length??0,strands:studies.strands.length,
    boundaries:studies.boundary.reduce((n,s)=>n+s.variants.length,0)};
  if (memberId||comboId||end||supportId) {
    if (!revision) throw new Error('PROJECT_REVISION_REQUIRED');
    const t=garageTrace(v,{memberId:memberId??garageFocus(v).memberId,comboId,end,supportId});
    const {start:s,footing:p}=t;
    if(studies){
      const span=studies.spans.find(q=>q.memberIds.includes(s.id)),pin=studies.pins?.rows.find(q=>q.id===s.id);
      const strand=studies.strands.find(q=>q.id===s.id),boundary=studies.boundary.find(q=>q.id===s.id);
      Object.assign(info.diagnostics,{
        span:span&&{id:span.id,page:span.page,count:span.count,matched:span.matched,fields:span.fields},
        releasedBeam:pin&&{id:pin.id,before:pin.before,after:pin.after},
        strand:strand&&{id:strand.id,page:strand.page,changesCount:strand.changesCount,base:strand.base,study:strand.study,holds:strand.holds},
        boundary:boundary&&{id:boundary.id,variantCount:boundary.variants.length,variants:boundary.variants.slice(offset,offset+limit)
          .map(({id,label,status,k,points,edgePoints,meanAbs,medianRelative,holds})=>({id,label,status,k,points,edgePoints,meanAbs,medianRelative,holds}))}
      });
    }
    const reactions=p?.piles??[],scope=v.scope.factors[t.comboId];
    const index=t.rows.at(-1),arm=p?.lineRestraint,layers=index?.layerStudy;
    const order=v=>({firstLayer:v.firstLayer,depthXmm:v.dx,depthYmm:v.dy,status:v.status,
      failures:v.failures.length,incomplete:v.incomplete.length,peaks:v.peaks});
    info.trace={memberId:t.memberId,comboId:t.comboId,path:t.path,controls:t.controls.slice(offset,offset+limit),
      rowCount:t.controls.length,contributors:t.sources.slice(offset,offset+limit),
      start:key(s),factors:scope,pourLevel:v.scope.stageLevels?.[t.comboId],detail:s.detail,referencePage:s.page,
      holds:s.holds.slice(offset,offset+limit),holdCount:s.holds.length,
      contributorCount:t.sources.length,
      floor:s.paths&&{area:s.area,values:s.load?.values,localLive:s.load?.designLive,spanM:s.spanM,
        pathCount:s.paths.length,paths:s.paths.slice(offset,offset+limit)},
      foundation:p&&{id:index.id,N:p.N,Mx:p.Mx,My:p.My,max:p.max,min:p.min,status:p.status,
        inputN:p.input?.N,factoredWeight:p.factoredWeight,unit:'kN, kN·m, mm',
        method:p.method,count:index.count,calculated:reactions.length,
        layers:layers&&{scope:'strength-envelope',cases:layers.cases,assumed:layers.assumed,
          base:order(layers.base),alternative:order(layers.alternative),additional:layers.additional.length,
          adopted:false,designTransferAllowed:false},
        requiresRestraint:arm&&{requiredMx:arm.requiredMx,requiredMy:arm.requiredMy},
        coordinateSystem:index.kind==='cap'?'cap-local':'project',
        reactions:reactions.slice(offset,offset+limit).map(({x,y,reaction},i)=>({number:offset+i+1,x,y,reaction}))}};
  }
  return structuredClone(info);
}
