import assert from 'node:assert/strict';
import { createModel } from '../src/index.js';
import { runAnalysisCase } from '../src/ui/analysisRunners.js';
import { createElasticAccess, eigenElasticReport, elasticCaseReport, elasticReportPage, EIGEN_PACKET_VERSION,
  DANB_TEMPLATE, ELASTIC_QUERY_CHANNELS, standaloneReport } from '../src/elastic.js';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { createWorkflowInputIdentity } from '../src/core/workflowIdentity.js';
import { createWorkflowResultStore } from '../src/compute/product/workflowResults.js';
import { createWebMcpTools } from '../src/ui/webmcp/tools.js';

const model=createModel({
  nodes:[{id:'B',x:0,y:0,z:0,support:'fixed'},{id:'A',x:0,y:0,z:4,mass:[10,10,10]}],
  members:[{id:'C1',type:'frame',n1:'B',n2:'A',matId:'steel',secId:'h300'}],
  loadCases:[{id:'D',type:'dead',name:'고정'}],
  loadCombinations:[{id:'G',type:'service',name:'선행',factors:{D:1}}],
  loads:[{id:'P',type:'nodal',node:'A',P:100,dir:'-z',case:'D'}],
  analysisSettings:{includeSelfWeight:false,modalModeCount:3,responseSpectrum:{enabled:false}},
  analysisCases:[
    {id:'M',name:'일반',kind:'modal',settings:{modalModeCount:3}},
    {id:'MG',name:'초기하중',kind:'modal',settings:{modalModeCount:3,prestressed:true,gravityCombinationId:'G'}},
    {id:'B1',name:'좌굴',kind:'buckling',settings:{modeCount:2,preloadCombinationId:'G'}},
    {id:'D1',name:'정적',kind:'static',settings:{comboId:'G',pDeltaMethod:'off'}},
  ].map(row=>({...row,status:'ok'})),
});
model.projectName='기준층 <script>alert(1)</script> & "B"';
const snapshot=structuredClone(model);
const budget=createResourceBudget();
const catalog=createWorkflowResultStore({budget});
const sessionData={sessionId:'session',modelId:'building'};
const bridge={
  getCurrentModel:()=>model, getResourceBudget:()=>budget,
  getWorkflowInputIdentity:({caseId}={})=>createWorkflowInputIdentity({model,
    analysisCase:model.analysisCases.find(row=>row.id===caseId)}),
};
const access=createElasticAccess({bridge,catalog,budget,session:()=>({...sessionData}),native:()=>null});
for (const item of model.analysisCases) {
  const result=runAnalysisCase(model,item);
  assert.ok(['ok','preliminary'].includes(result.status),item.id+' '+result.status+' '+result.payload?.reason);
  catalog.recordAnalysis({id:'RUN-'+item.id,kind:item.kind,caseId:item.id,runStatus:'ok',result},
    bridge.getWorkflowInputIdentity({caseId:item.id}));
}
const agent={getElasticContext:access.context, getElasticResult:access.read,
  getElasticReportPage:q=>elasticReportPage(access.document(q),q)};
const tools=createWebMcpTools({agent,bridge});
const call=(name,args)=>tools.find(t=>t.name===name).execute(args);
const read=args=>call('read_elastic_result',args);
const sheet=args=>call('get_elastic_report_page',args);
const ctx=await call('get_elastic_context',{limit:2});
assert.deepEqual(ctx.channels,ELASTIC_QUERY_CHANNELS);
assert.equal(ctx.page.total,4);
const all=[...ctx.sources,...(await call('get_elastic_context',{offset:ctx.page.nextOffset})).sources];
assert.equal(new Set(all.map(s=>s.sourceId)).size,4);
const docs=new Map();
for (const source of all) {
  assert.ok(source.available,source.caseId+' '+source.code);
  const {sourceId,method,caseId,modeCount}=source;
  if (method==='off') {
    assert.equal((await sheet({sourceId,mode:1})).code,'INVALID_MODE');
    assert.equal((await read({sourceId,channel:'shapes'})).code,'INVALID_CHANNEL');
    continue;
  }
  assert.equal(source.source,'workflow');
  assert.ok(modeCount>=2);
  const overview=await read({sourceId,channel:'summary'});
  assert.equal(overview.version,EIGEN_PACKET_VERSION);
  assert.equal(overview.designTransferAllowed,false);
  assert.equal(overview.mode,1);
  assert.equal(overview.summary.modeCount,modeCount);
  const q={sourceId,mode:2};
  const doc=access.document(q);
  assert.equal(doc.kind,method);
  assert.equal(doc.mode,2);
  assert.equal(doc.tables.shapes.length,2);
  assert.ok(doc.tables.shapes.every(row=>row.mode===2));
  const byId=Object.fromEntries(doc.tables.shapes.map(r=>[r.nodeId,r]));
  assert.equal(byId.A.z,4);
  assert.equal(byId.B.z,0);
  assert.equal(Math.hypot(byId.B.ux,byId.B.uy,byId.B.uz,byId.B.rx,byId.B.ry,byId.B.rz),0);
  const other=access.document({sourceId});
  assert.notEqual(doc.documentHash,other.documentHash);
  docs.set(caseId,doc);
  const report=elasticCaseReport(doc);
  assert.equal(report.template,DANB_TEMPLATE);
  const extra=doc.summary.limitationCodes.length>0;
  if (extra) assert.match(report.pages[1],/추가 검토 항목/);
  assert.equal(report.pages.length,(method==='modal'?5:4)+(extra?1:0));
  assert.match(report.pages[0],/제2모드/);
  assert.match(report.pages[0],/고유방정식 잔차/);
  assert.match(report.pages[0],/상대 모드 형상/);
  assert.match(report.pages[0],/&lt;script&gt;/);
  assert.doesNotMatch(report.pages.join(''),/<script>|\b(?:undefined|NaN|Infinity)\b/);
  assert.equal(report.pages.join(''),eigenElasticReport(doc).pages.join(''));
  assert.throws(()=>eigenElasticReport({...doc,mode:1}),/EIGEN_REPORT_REQUIRED/);
  for (const [i,html] of report.pages.entries()) {
    const result=await sheet({...q,page:i+1});
    assert.equal(result.documentHash,doc.documentHash);
    assert.equal(result.html,html);
    assert.equal(result.pageCount,report.pages.length);
    assert.equal(result.designTransferAllowed,false);
    assert.ok(JSON.stringify(result).length<48000);
  }
  const html=await standaloneReport(report);
  assert.ok(html.includes(report.pages[0]) && html.includes(report.pages.at(-1)));
  assert.doesNotMatch(html,/<script|<iframe|@import|url\(["']?https?:/i);
  for (const channel of ['modes','shapes']) {
    const r=await read({...q,channel,limit:1,offset:1});
    assert.equal(r.page.total,doc.tables[channel].length);
    assert.deepEqual(r.rows,[doc.tables[channel][1]]);
  }
  assert.equal((await read({...q,channel:'nodes'})).code,'INVALID_CHANNEL');
  assert.equal((await read({...q,channel:'summary',memberId:'C1'})).code,'INVALID_MEMBER');
  assert.equal((await sheet({...q,memberId:'C1'})).code,'INVALID_MEMBER');
  assert.equal((await sheet({...q,page:report.pages.length+1})).code,'INVALID_PAGE');
  assert.equal((await sheet({...q,mode:modeCount+1})).code,'INVALID_MODE');
  await assert.rejects(read({...q,channel:'shapes',mode:0}),{code:'INVALID_INPUT'});
  await assert.rejects(sheet({...q,mode:1.5}),{code:'INVALID_INPUT'});
  for (const prop of ['caseId','kind','analysisRunId','resultHash','eigenDomainHash','comboId','method']) {
    assert.equal(access.read({...q,[prop]:'unrelated'}).code,'ELASTIC_SOURCE_MISMATCH');
  }
  const row=model.analysisCases.find(r=>r.id===caseId);
  for(const status of ['stale','failed','cancelled','interrupted','blocked','running']) {
    row.status=status;
    assert.equal((await sheet(q)).code,'ELASTIC_SOURCE_STALE',status);
  }
  row.status='ok';
  row.lastRun={resultKey:'unrelated'};
  assert.equal(access.document(q).code,'ELASTIC_SOURCE_STALE');
  row.lastRun=null;
  assert.equal(access.document(q).documentHash,doc.documentHash);
}
assert.equal(docs.size,3);
assert.equal(docs.get('MG').summary.comboId,'G');
assert.equal(docs.get('M').summary.comboId,null);
assert.ok(docs.get('MG').summary.firstPeriod>docs.get('M').summary.firstPeriod);
assert.equal(docs.get('B1').summary.comparisonOnly,false);
assert.equal(docs.get('B1').summary.preloadBasis,'current-model-first-order');
assert.deepEqual(model,snapshot);
sessionData.sessionId='new-session';
for(const [id,doc] of docs) {
  assert.equal(access.read(doc.source).code,'ELASTIC_SOURCE_STALE');
  const {sourceId}=access.context().sources.find(s=>s.caseId===id);
  assert.equal(access.document({sourceId,mode:doc.mode}).documentHash,doc.documentHash);
}
model.loads[0].P=500;
assert.equal(access.context().sources.length,0);
tools.dispose?.();
access.dispose();
catalog.dispose();
assert.equal(budget.snapshot().totalBytes,0);
console.log('PASS modal, gravity-tangent and buckling read handles, WebMCP, DANB reports and invalidation');
