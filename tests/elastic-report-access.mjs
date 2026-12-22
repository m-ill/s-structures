import assert from 'node:assert/strict';
import { createModel, analyzeModel } from '../src/index.js';
import { staticElasticReport, standaloneReport, DANB_TEMPLATE, createElasticAccess } from '../src/elastic.js';
import { runElasticQuery } from '../tools/elastic/headless.mjs';
import { createWorkflowResultStore } from '../src/compute/product/workflowResults.js';
import { createWorkflowInputIdentity } from '../src/core/workflowIdentity.js';
import { createResourceBudget } from '../src/core/resourceBudget.js';
import { installIndexEngineBridge } from '../src/ui/indexBridge.js';
import { createWebMcpTools } from '../src/ui/webmcp/tools.js';
import { buildNativeIndexShell, createFakeIndexDocument } from './helpers/fakeIndexDom.mjs';

const model = createModel({
  nodes:[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'e6',x:4,y:0,z:0}],
  members:[{id:'beam1',n1:'A',n2:'e6',type:'frame',matId:'steel',secId:'h300'}],
  loads:[{id:'p',type:'nodal',node:'e6',case:'D',P:8,dir:'-z'}],
  loadCases:[{id:'D',type:'dead',name:'dead'}],
  loadCombinations:[{id:'D1',name:'service',type:'service',factors:{D:1}},
    {id:'D2',name:'reverse',type:'service',factors:{D:-1}}],
  analysisSettings:{includeSelfWeight:false,pDeltaMethod:'direct',responseSpectrum:{enabled:false}},
  analysisCases:[{id:'A1',kind:'static',name:'Gravity',status:'not-run',settings:{comboId:'D1',pDeltaMethod:'off'}}],
});
model.projectName='유한요소 <script>alert("bad")</script> & "Roof"';
const original = structuredClone(model);
const result = analyzeModel(model);
const budget=createResourceBudget();
const catalog=createWorkflowResultStore({budget});
const sessionIds={sessionId:'S1',modelId:'M1'};
const session=()=>({...sessionIds});
const bridge={getCurrentModel:()=>model,getWorkflowInputIdentity:({caseId}={})=>
  createWorkflowInputIdentity({model,analysisCase:model.analysisCases.find(c=>c.id===caseId)})};
let revision=1;
const hash=bridge.getWorkflowInputIdentity().inputHash;
const host=createElasticAccess({bridge,catalog,budget,session,native:h=>h===hash?{result,revision}:null});
const ctx=host.context({limit:2});
assert.equal(ctx.ok,true);
assert.equal(ctx.page.total,4);
assert.equal(ctx.page.nextOffset,2);
const next=host.context({offset:2,limit:2});
const sources=[...ctx.sources,...next.sources];
assert.equal(new Set(sources.map(s=>s.sourceId)).size,4);
assert.ok(sources.every(s=>s.available && s.source==='native'));
assert.equal(host.context({limit:26}).code,'INVALID_PAGE');
assert.equal(host.read({comboId:'ENV'}).code,'ELASTIC_SOURCE_REQUIRED');
for (const src of sources) {
  const q={sourceId:src.sourceId}, sign=src.comboId==='D1'?1:-1;
  assert.equal(host.read({...q,comboId:'ENV'}).code,'ELASTIC_SOURCE_MISMATCH');
  assert.equal(host.read({...q,sessionId:'different'}).code,'ELASTIC_SOURCE_MISMATCH');
  assert.equal(host.read({...q,channel:'members',offset:-1}).code,'INVALID_PAGE');
  const summary=host.read(q);
  assert.equal(summary.summary.equilibrium.status,'PASS');
  assert.equal(summary.designTransferAllowed,false);
  assert.equal(summary.summary.counts.nodes,2);
  assert.equal(summary.summary.maximum.id,'e6');
  const support=host.read({...q,channel:'supports'}).rows[0];
  assert.ok(Math.abs(support.rz-8*sign)<1e-8);
  assert.ok(Math.abs(support.rmy+32*sign)<1e-8);
  const first=host.read({...q,channel:'stations',memberId:'beam1',limit:1});
  assert.equal(first.ok,true,JSON.stringify(first));
  assert.equal(first.page.nextOffset,1);
  const {My,Mz}=first.rows[0];
  assert.ok(Math.abs(Math.hypot(My,Mz)-32)<1e-7);
  assert.ok(Math.abs(Math.abs(My*first.localAxes.y[1]+Mz*first.localAxes.z[1])-32)<1e-7);
  const doc=host.document({...q,memberId:'beam1'});
  assert.equal(doc.ok,true,JSON.stringify(doc.code));
  assert.equal(doc.tables.stations.length,first.page.total);
  assert.deepEqual(doc.tables.nodes.map(n=>n.point),[[0,0,0],[4,0,0]]);
  assert.equal(doc.tables.members[0].absolutePeaks.Mz.value,first.rows[0].Mz);
  assert.equal(doc.tables.members[0].start.My,first.rows[0].My);
  const report=staticElasticReport(doc);
  assert.equal(report.template,DANB_TEMPLATE);
  assert.ok(doc.documentHash && doc.documentHash===report.documentHash);
  assert.notEqual(doc.documentHash,host.document(q).documentHash);
  assert.ok(report.pages.some(page=>page.includes('부재 좌표계')));
  assert.ok(report.pages.some(page=>page.includes('유효단 위치')));
  assert.ok(report.pages.length>=6);
  assert.match(report.pages[0],src.method==='direct'?/Direct P-Δ/:/1차 선형/);
  // The default model uses IDs such as e6. Text extraction must not turn
  // an adjacent node name into a base-10 exponent on the reported value.
  const peakCard=report.pages[0].match(/최대 절점 이동 \(mm\)<\/div><div class="v">([\s\S]*?)<\/div>/);
  assert.ok(peakCard);
  assert.equal(peakCard[1].replace(/<[^>]+>/g,'').trim(),
    String(Number((doc.summary.maximum.magnitude*1000).toPrecision(7))));
  assert.match(report.pages[0],/최대 이동 절점<\/td><td class="v">e6<\/td>/);
  assert.equal(doc.summary.maximum.id,'e6');
  assert.ok(report.pages.every((p,i)=>p.includes('class="pfoot"') && p.includes((i+1)+' / '+report.pages.length)));
  assert.ok(report.pages[0].includes('&lt;script&gt;'));
  if (src===sources[0]) {
    // Formatting may shorten computational noise, never distinct probe
    // locations on the same member. Raw packet coordinates must not change.
    const probes = structuredClone(doc);
    const selected = probes.tables.members.find(m=>m.id===probes.memberId);
    const positions = [2.9999999999999996,0.14999999999999997,1.999999999,2,2.000000001,0];
    const names = ['N','Vy','Vz','Tq','My','Mz'];
    for (const [i,k] of names.entries()) Object.assign(selected.absolutePeaks[k], {x:positions[i],side:'point'});
    probes.tables.stations = [
      ...positions.map(x=>({x,side:'point'})), {x:2,side:'left'}, {x:2,side:'right'},
    ].map((p,index)=>({...doc.tables.stations[0],...p,index}));
    const snapshot = structuredClone(probes);
    const render = ()=>staticElasticReport(probes).pages.join('');
    const compact = render();
    assert.match(compact,/부재 내부 제외/);
    assert.ok(compact.includes('<td>위치 (m)</td><td>3</td><td>0.15</td><td>1.999999999</td><td>2</td><td>2.000000001</td><td>0</td>'));
    assert.ok(compact.includes('<td>2−</td>') && compact.includes('<td>2+</td>'));
    assert.doesNotMatch(compact,/2\.9999999999999996|0\.14999999999999997/);
    assert.deepEqual(probes,snapshot);
    // A second, distinct x present only in the station table must also
    // disable shortening in the peak table, whichever one comes first.
    for (const insert of ['push','unshift']) {
      const extra = {...probes.tables.stations[0],x:3,index:8};
      const neighbor = {...extra,x:3.0000000000000004,index:9};
      probes.tables.stations[insert](extra,neighbor);
      const distinct = render();
      assert.equal(distinct.split('<td>2.9999999999999996</td>').length-1,2);
      assert.ok(distinct.includes('<td>3</td>'));
      assert.ok(distinct.includes('<td>3.0000000000000004</td>'));
      probes.tables.stations = probes.tables.stations.filter(s=>s!==extra && s!==neighbor);
    }
    delete probes.tables.stations;
    assert.ok(render().includes('<td>위치 (m)</td><td>3</td><td>0.15</td>'));
    selected.absolutePeaks.N.x=Infinity;
    assert.throws(render,/REPORT_VALUE_NOT_FINITE/);
    const html=await standaloneReport(report);
    assert.doesNotMatch(html,/<script|<iframe|@import|src="https?:|url\(["']?https?:/i);
    assert.equal((html.match(/data:font\/woff2;base64,/g)||[]).length,3);
    assert.ok(html.length < 2*1024*1024);
    for(const fragment of ['SIL OPEN FONT LICENSE','DANB','Nanum Gothic','rep3','@page','선택 부재 상세','&quot;Roof&quot;']) {
      assert.ok(html.includes(fragment),fragment);
    }
    const preview=await standaloneReport(report,{preview:true});
    assert.ok(!preview.includes('base64,') && preview.includes('fonts/danb/regular.woff2'));
    assert.ok(preview.includes(report.pages[0]) && html.includes(report.pages[0]));
    doc.tables.nodes[0].uz=800;
    assert.equal(host.read({...q,channel:'nodes'}).rows[0].uz,0);
  }
}
const first=ctx.sources[0],q={sourceId:first.sourceId};
const row=result.byCombo[first.comboId];
const status=row.summary.equilibriumStatus;
row.summary.equilibriumStatus='FAIL';
assert.equal(host.context().sources[0].code,'EQUILIBRIUM_NOT_VERIFIED');
assert.equal(host.read(q).code,'ELASTIC_SOURCE_STALE');
assert.equal(host.read(host.context().sources[0]).code,'EQUILIBRIUM_NOT_VERIFIED');
row.summary.equilibriumStatus=status;
const previousActions=row.constraintActions;
row.constraintActions={rows:[{nodeId:'A',dof:'uz',force:8}]};
assert.equal(host.context().sources[0].code,'ELASTIC_REANALYSIS_REQUIRED');
assert.equal(host.read(host.context().sources[0]).code,'ELASTIC_REANALYSIS_REQUIRED');
row.constraintActions=previousActions;
const beforeSession=host.document(q).documentHash;
assert.ok(beforeSession);
sessionIds.sessionId='S2';
const otherSession=host.context().sources[0];
assert.notEqual(otherSession.sourceId,q.sourceId);
assert.equal(host.document({sourceId:otherSession.sourceId}).documentHash,beforeSession);
assert.equal(host.read(q).code,'ELASTIC_SOURCE_STALE');
sessionIds.sessionId='S1'; ++revision;
assert.equal(host.read(q).code,'ELASTIC_SOURCE_STALE');
const identity=bridge.getWorkflowInputIdentity({caseId:'A1'});
catalog.recordAnalysis({id:'w1',caseId:'A1',kind:'static',runStatus:'ok',result:{status:'ok',payload:result}},identity);
const workflow=host.context().sources.find(s=>s.source==='workflow' && s.method==='direct');
assert.equal(workflow.analysisRunId,'w1');
assert.equal(host.read(workflow).ok,true);
for (const read of [host.read,host.document]) {
  assert.equal(read({...workflow,caseId:'different'}).code,'ELASTIC_SOURCE_MISMATCH');
  assert.equal(read({...workflow,source:'native'}).code,'ELASTIC_SOURCE_MISMATCH');
}
assert.equal(host.document(workflow).source.inputHash,identity.inputHash);
model.loads[0].P=16;
assert.equal(host.context().sources.length,0);
assert.equal(host.read(workflow).code,'ELASTIC_SOURCE_STALE');
model.loads[0].P=8;
catalog.dispose();
assert.equal(host.read(workflow).code,'ELASTIC_SOURCE_STALE');
assert.deepEqual(model,original);
host.dispose();
assert.equal(host.context().code,'RUNTIME_DISPOSED');
assert.equal(budget.snapshot().totalBytes,0);

// Exercise the installed product bridge as well as raw presentation adapters.
const document=createFakeIndexDocument();
buildNativeIndexShell(document);
const target={document,model:()=>model,location:{search:''},getComputedStyle:e=>({display:e.style?.display||'block',visibility:'visible'})};
document.defaultView=target;
const product=installIndexEngineBridge(target);
const agent=target.SStructuresAgent;
const tools=createWebMcpTools({agent,bridge:product});
const call=(name,args={})=>tools.find(t=>t.name===name).execute(args);
try {
  product.analyzeModel(model);
  const context=await call('get_elastic_context');
  const source=context.sources.find(s=>s.comboId==='D1' && s.method==='direct');
  assert.equal(agent.execute('getElasticContext',{}).ok,true);
  const filters={sourceId:source.sourceId};
  const snapshot=JSON.stringify(model);
  const page=await call('get_elastic_report_page',{...filters,memberId:'beam1'});
  assert.ok(page.ok && page.page===1 && page.pageCount>1 && page.template===DANB_TEMPLATE);
  // CLI callers can bind a fresh computation to the browser input, without
  // borrowing its page-scoped result handle or saved case state.
  const localQuery={method:'direct',comboId:'D1',channel:'report',memberId:'beam1',modelInputHash:context.modelInputHash};
  const local=await runElasticQuery(model,localQuery);
  assert.equal(local.ok,true,local.code);
  assert.equal(local.source.modelInputHash,source.modelInputHash);
  assert.notEqual(local.source.sourceId,source.sourceId);
  assert.equal(local.documentHash,page.documentHash);
  const unbound=await runElasticQuery(model,{...localQuery,modelInputHash:hash});
  assert.equal(unbound.code,'STALE_INPUT');
  assert.equal(unbound.html,undefined);
  const last=await call('get_elastic_report_page',{...filters,memberId:'beam1',page:page.pageCount});
  assert.match(last.html,/선택 부재 상세/);
  assert.equal((await call('get_elastic_report_page',{...filters,page:999})).code,'INVALID_PAGE');
  assert.equal((await call('read_elastic_result',{...filters,channel:'summary'})).source.method,'direct');
  assert.equal((await call('read_elastic_result',{...filters,channel:'stations',memberId:'none'})).code,'MEMBER_NOT_FOUND');
  await assert.rejects(call('read_elastic_result',{...filters,channel:'summary',extra:true}),{code:'INVALID_INPUT'});
  await assert.rejects(call('get_elastic_context',{limit:70}),{code:'INVALID_INPUT'});
  assert.equal(JSON.stringify(model),snapshot);
  const {modelHash}=await call('get_project_context');
  const job=await call('start_analysis',{caseId:'A1',modelHash,computeTarget:'cpu',requestId:'test-elastic'});
  await product.getProductAnalysisService().wait(job.jobId);
  const after=await call('get_elastic_context');
  const source2=after.sources.find(s=>s.source==='workflow' && s.comboId==='D1' && s.method==='off');
  assert.ok(source2?.available,JSON.stringify(after.sources.map(s=>[s.source,s.comboId,s.available,s.code])));
  const stored=await call('read_elastic_result',{sourceId:source2.sourceId,channel:'supports'});
  assert.equal(stored.ok,true,JSON.stringify(stored));
  assert.ok(Math.abs(stored.rows[0].rz-8)<1e-7);
  assert.equal(after.sources.some(row=>row.source==='native'),false);
  const currentCase=model.analysisCases[0];
  const runKey=currentCase.lastRun.resultKey;
  assert.equal(source2.analysisRunId,runKey);
  for(const status of ['running','failed','cancelled','blocked','interrupted','stale']) {
    currentCase.status=status;
    assert.equal((await call('get_elastic_context')).sources.length,0,status);
    assert.equal((await call('get_elastic_report_page',{sourceId:source2.sourceId})).code,'ELASTIC_SOURCE_STALE');
  }
  currentCase.status='ok';
  currentCase.lastRun.resultKey='another-run';
  assert.equal((await call('get_elastic_context')).sources.length,0);
  currentCase.lastRun.resultKey=runKey;
  assert.equal((await call('read_elastic_result',{sourceId:source2.sourceId,channel:'summary'})).ok,true);
  model.nodes[1].x=5;
  assert.equal((await call('read_elastic_result',{sourceId:source2.sourceId,channel:'supports'})).code,'ELASTIC_SOURCE_STALE');
} finally {
  tools.dispose?.();
  await product.disposeRuntime();
}
console.log('PASS elastic result binding, methods, report isolation, real workflow and WebMCP read-back');
