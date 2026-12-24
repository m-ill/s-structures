// Aggregate reviews may have several simultaneous blockers, including a
// failed numerical check. Never sum dependency counts as distinct reviews.
export function openItems(run){
 const causes=[],byCheck=new Map(),counts={member:0,footing:0};
 const index=new Map(run.rows.map(r=>[r.comboId+'|'+r.entityId+'|'+r.checkId,r]));
 for(const row of run.rows){
  if(!['rc-code-compliance','foundation-code-compliance'].includes(row.checkId)||!row.incomplete)continue;
  counts[row.checkId.startsWith('rc-')?'member':'footing']++;
  const ids=new Set([...(row.missing??[]),...(row.failed??[])]);
  if(!ids.size)throw Error('RC33_REVIEW_WITHOUT_CAUSE');
  for(const checkId of ids){
   const r=index.get(row.comboId+'|'+row.entityId+'|'+checkId);
   if(!r||r.status==='N_A'||r.status==='OK'&&!r.incomplete&&r.codeStatus==='CLAUSE_APPLIED')
    throw Error('RC33_REVIEW_DEPENDENCY');
   const factor={entityId:row.entityId,comboId:row.comboId,aggregate:row.checkId,checkId,status:r.status,
    missing:!!row.missing?.includes(checkId),failed:r.status==='NG',review:r.review,
    codeStatus:r.codeStatus,reason:r.reason};
   causes.push(factor);
   const group=byCheck.get(checkId)??{checkId,count:0,ng:0,methodReview:0,incomplete:0};
   group.count++;
   if(factor.failed)group.ng++;
   if(r.review)group.methodReview++;
   if(r.incomplete)group.incomplete++;
   byCheck.set(checkId,group);
  }
 }
 if(counts.member+counts.footing!==run.summary.aggregates)throw Error('RC33_REVIEW_COUNT');
 return {counts,causes,groups:[...byCheck.values()].sort((a,b)=>b.count-a.count||a.checkId.localeCompare(b.checkId))};
}

function csv(fields,rows){
 const encode=value=>'"'+String(value??'').replaceAll('"','""')+'"';
 return '\uFEFF'+[fields,...rows.map(r=>fields.map(k=>r[k]))].map(r=>r.map(encode).join(',')).join('\r\n')+'\r\n';
}
export function reviewCsv(packet,study){
 const data=[];
 for(const [method,p] of [['direct',packet],['linear',study]])for(const stage of ['before','trial']){
  if(p?.[stage])for(const c of openItems(p[stage]).causes)data.push({method,stage,...c});
 }
 return csv(['method','stage','entityId','comboId','aggregate','checkId','status','missing','failed','review','codeStatus','reason'],data);
}

export function storyCsv(study){
 const data=[];
 for(const stage of ['before','trial'])for(const r of study[stage].screen.stories){
  data.push({stage,...r,qStatus:r.q===null?'UNDEFINED_ZERO_SHEAR':'OBSERVED',limitQ:study[stage].screen.limitQ});
 }
 return csv(['stage','comboId','level','axis','height','sumPu','shear','drift','gravityDrift','totalDrift','pattern','qStatus','q','limitQ','governingPattern','envelope'],data);
}
