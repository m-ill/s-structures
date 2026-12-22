import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createModel } from '../src/index.js';
import { createWorkflowInputIdentity } from '../src/core/workflowIdentity.js';
import { resolveMaterialRecord, resolveSectionRecord } from '../src/materials/registry.js';
import { stableHash } from '../src/core/stableHash.js';
import { executeAnalysisCase } from '../src/compute/product/analysisCaseEngine.js';
import { normalizeProductAnalysisCaseSettings } from '../src/compute/product/analysisCaseSettings.js';
import { DANB_TEMPLATE } from '../src/elastic.js';
import { runElasticQuery } from '../tools/elastic/headless.mjs';

const model=createModel({
  nodes:[{id:'N1',x:0,y:0,z:0,support:'fixed'},{id:'N2',x:0,y:0,z:4,mass:[10,10,10]}],
  members:[{id:'M1',type:'frame',n1:'N1',n2:'N2',matId:'steel',secId:'h300',localAxis:{roll:0,strongAxis:'z'}}],
  loadCases:[{id:'D',type:'dead',name:'Dead'}], loadCombinations:[{id:'G',type:'service',name:'G',factors:{D:1}}],
  loads:[{id:'P',type:'nodal',node:'N2',P:100,dir:'-z',case:'D'}],
  analysisCases:[
    {id:'V',name:'Vibration',kind:'modal',enabled:true,status:'not-run',settings:{modalModeCount:3}},
    {id:'B',name:'Buckling',kind:'buckling',enabled:true,status:'not-run',settings:{modeCount:2,preloadCombinationId:'G'}},
  ],
  analysisSettings:{includeSelfWeight:false,modalModeCount:3,responseSpectrum:{enabled:false}},
});
const snapshot=structuredClone(model), modelHash=stableHash(model);
const library={materials:[resolveMaterialRecord(model,'steel')],sections:[resolveSectionRecord(model,'h300')]};
const modelInputHash=createWorkflowInputIdentity({model,library}).inputHash;
const agent=fileURLToPath(new URL('../tools/sstructures-agent.mjs',import.meta.url));
const server=fileURLToPath(new URL('../tools/sstructures-mcp.mjs',import.meta.url));
const dir=mkdtempSync(join(tmpdir(),'sstructures-eigen-'));
const request=join(dir,'request.json');
const spawn=(args,options={})=>spawnSync(process.execPath,args,{
  encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:2*1024*1024,...options,
});
function cli(options,file=null,ok=true) {
  writeFileSync(request,JSON.stringify({model,options}));
  const result=spawn([agent,file?'elastic-report':'elastic-result','--input',request,...(file?['--output',file]:[])]);
  assert.ifError(result.error);
  assert.equal(result.status,ok?0:1,result.stderr || result.stdout.slice(0,200));
  const packet=JSON.parse(result.stdout);
  assert.equal(packet.ok,ok);
  assert.equal(packet.designTransferAllowed,false);
  return packet;
}
function mcp(options) {
  const requests=[{method:'tools/list'},...options.map(item=>({
    method:'tools/call',params:{name:'sstructures_elastic_result',arguments:{model,options:item}},
  }))].map((r,id)=>JSON.stringify({jsonrpc:'2.0',id,...r}));
  const processResult=spawn([server],{input:requests.join('\n')+'\n'});
  assert.ifError(processResult.error);
  assert.equal(processResult.status,0,processResult.stderr);
  const replies=processResult.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(replies.length,requests.length);
  const schema=replies[0].result.tools.find(t=>t.name==='sstructures_elastic_result').inputSchema.properties.options;
  const [staticCase,eigenCase]=schema.oneOf;
  assert.deepEqual(staticCase.properties.method.enum,['off','direct']);
  assert.deepEqual(eigenCase.properties.method.enum,['modal','buckling']);
  assert.deepEqual(eigenCase.properties.channel.enum,['summary','modes','shapes','report']);
  assert.ok(eigenCase.required.includes('caseId') && !eigenCase.required.includes('comboId'));
  assert.equal(eigenCase.properties.mode.minimum,1);
  return replies.slice(1).map(({id,result},i)=>{
    assert.equal(id,i+1);
    const value=result.structuredContent;
    assert.equal(result.isError,!value.ok);
    assert.equal(value.designTransferAllowed,false);
    assert.deepEqual(JSON.parse(result.content[0].text),value);
    return value;
  });
}
function framedReport(options) {
  const body=JSON.stringify({jsonrpc:'2.0',id:'계산서',method:'tools/call',
    params:{name:'sstructures_elastic_result',arguments:{model,options}}});
  const input='Content-Length: '+Buffer.byteLength(body)+'\r\n\r\n'+body;
  const rpc=spawn([server],{input});
  assert.ifError(rpc.error);
  assert.equal(rpc.status,0,rpc.stderr);
  const end=rpc.stdout.indexOf('\r\n\r\n');
  const response=rpc.stdout.slice(end+4);
  assert.equal(rpc.stdout.slice(0,end),'Content-Length: '+Buffer.byteLength(response));
  const {id,result}=JSON.parse(response);
  assert.equal(id,'계산서');
  assert.equal(result.isError,false);
  return result.structuredContent;
}
const rejected=async (m,q,expected='INVALID_INPUT')=>{
  const result=await runElasticQuery(m,q);
  assert.equal(result.ok,false,JSON.stringify(q));
  assert.equal(result.designTransferAllowed,false);
  assert.equal(result.code,expected,JSON.stringify(q));
  assert.equal(result.html,undefined);
};
try {
  for (const item of model.analysisCases) {
    const {kind:method,id:caseId}=item;
    const modal=method==='modal';
    const options={method,caseId,modelHash,modelInputHash};
    const settings=normalizeProductAnalysisCaseSettings(method,item.settings,item.input,item);
    const expected=executeAnalysisCase(model,item,settings);
    assert.ok(expected.ok,expected.reason);
    const summary={...options,channel:'summary'};
    const modes={...options,channel:'modes',limit:1,offset:1};
    const shapes={...options,channel:'shapes',mode:2,limit:1,offset:1};
    const report={...options,channel:'report',mode:2};
    const cliShape=cli(shapes), first=cli(report);
    const file=join(dir,method+'.html');
    const exportResult=cli(report,file);
    const html=readFileSync(file,'utf8');
    assert.equal(exportResult.template,DANB_TEMPLATE);
    assert.equal(exportResult.pageCount,first.pageCount);
    assert.equal(exportResult.sourceId,first.source.sourceId);
    assert.equal(first.source.inputHash,createWorkflowInputIdentity({model,library,analysisCase:item}).inputHash);
    assert.equal(first.source.modelInputHash,modelInputHash);
    assert.equal(exportResult.modelInputHash,modelInputHash);
    assert.equal(exportResult.documentHash,first.documentHash);
    await rejected(model,{...report,modelInputHash:'a'.repeat(64)},'STALE_INPUT');
    assert.equal(exportResult.bytes,Buffer.byteLength(html));
    assert.ok(html.includes(first.html) && html.includes('SIL OPEN FONT LICENSE'));
    assert.match(first.title,modal?/고유진동/:/좌굴/);
    assert.match(first.title,/제2모드/);
    const [info,mode,shape,cover,last,missing,invalid,conflict]=mcp([
      summary,modes,shapes,report,{...report,page:first.pageCount},{...report,page:first.pageCount+1},
      {...shapes,mode:0},{...report,comboId:'G'},
    ]);
    assert.deepEqual(shape,cliShape);
    assert.deepEqual(cover,first);
    assert.deepEqual(framedReport({...report,page:first.pageCount}),last);
    assert.equal(last.documentHash,cover.documentHash);
    assert.ok(html.includes(last.html) && last.html.includes('모드 형상'));
    assert.equal(missing.code,'INVALID_PAGE');
    assert.equal(invalid.code,'INVALID_INPUT');
    assert.equal(conflict.code,'INVALID_INPUT');
    for (const value of [info,mode,shape,cover,last]) {
      assert.equal(value.ok,true,value.code);
      assert.equal(value.modelHash,modelHash);
      assert.equal(value.source.caseId,caseId);
      assert.equal(value.source.method,method);
      assert.equal(value.source.kind,method);
      assert.equal(value.source.sourceId,cover.source.sourceId);
      assert.equal(value.source.source,'workflow');
      assert.match(value.source.analysisRunId,/^local-[a-f0-9]{64}$/);
      assert.match(value.source.resultHash,/^[a-f0-9]{64}$/);
    }
    assert.equal(info.mode,1);
    assert.equal(info.summary.modeCount,expected.modes.length);
    assert.equal(info.summary.comboId,modal?null:'G');
    assert.equal(mode.page.total,expected.modes.length);
    assert.equal(mode.page.nextOffset,modal?2:null);
    assert.equal(mode.rows.length,1);
    assert.equal(mode.rows[0].mode,2);
    const actualKey=modal?'period':'loadFactor';
    assert.equal(mode.rows[0][actualKey],expected.modes[1][actualKey]);
    assert.equal(shape.rows.length,1);
    assert.equal(shape.rows[0].nodeId,'N2');
    assert.equal(shape.rows[0].mode,2);
    const vector=modal?expected.modes[1].vector:expected.modes[1].fullModeShape;
    ['ux','uy','uz','rx','ry','rz'].forEach((key,i)=>assert.equal(shape.rows[0][key],vector[i+6] || 0));
    const defaultReport=await runElasticQuery(model,{...options,channel:'report'});
    assert.match(defaultReport.title,/제1모드/);
    assert.notEqual(defaultReport.documentHash,cover.documentHash);
    const blocked=join(dir,method+'-window.html');
    assert.equal(cli({...report,page:1},blocked,false).code,'REPORT_WINDOW_NOT_ALLOWED');
    assert.equal(existsSync(blocked),false);
    for(const update of [
      {mode:-1},{mode:0},{mode:1.5},{mode:'1'},{channel:'supports'},{channel:'stations'},
      {memberId:'M1'},{comboId:'G'},{caseId:undefined},{page:1},{limit:26},{offset:-1},
      {channel:'report',limit:5},{channel:'report',offset:0},{channel:'report',page:0},
    ]) await rejected(model,{...summary,...update});
    await rejected(model,{...shapes,mode:expected.modes.length+1},'INVALID_MODE');
    await rejected(model,{...report,mode:expected.modes.length+1},'INVALID_MODE');
    await rejected(model,{...summary,caseId:'missing'},'EIGEN_CASE_REQUIRED');
    await rejected(model,{...summary,caseId:modal?'B':'V'},'EIGEN_CASE_REQUIRED');
    await rejected(model,{...summary,modelHash:'0'.repeat(64)},'STALE_MODEL');
    const disabled=structuredClone(model);
    disabled.analysisCases.find(c=>c.id===caseId).enabled=false;
    await rejected(disabled,{method,caseId,channel:'report'},'EIGEN_CASE_UNAVAILABLE');
  }
  for (const method of ['off','direct']) {
    const building=structuredClone(model);
    building.projectName='model-before';
    const query={method,comboId:'G',channel:'report'};
    const expected=await runElasticQuery(building,query);
    assert.ok(expected.ok,expected.code);
    const pending=runElasticQuery(building,query);
    building.nodes[1].z=75;
    building.projectName='changed-during-analysis';
    const packet=await pending;
    assert.ok(packet.ok,packet.code);
    assert.ok(packet.html.includes('model-before'));
    assert.ok(!packet.html.includes('changed-during-analysis'));
    assert.equal(packet.modelHash,expected.modelHash);
    assert.equal(packet.documentHash,expected.documentHash);
    assert.equal(packet.html,expected.html);
  }
  const gravity=structuredClone(model);
  const modal={method:'modal',caseId:'V',channel:'summary'};
  const current=await runElasticQuery(model,modal);
  const mutable=structuredClone(model);
  const reading=runElasticQuery(mutable,{...modal,modelHash});
  mutable.nodes[1].mass=[40,40,40];
  assert.deepEqual(await reading,current,'a changed mass must never be attributed to the earlier model hash');
  Object.assign(gravity.analysisCases[0].settings,{prestressed:true,gravityCombinationId:'G'});
  const prestress=await runElasticQuery(gravity,modal);
  assert.equal(prestress.summary.stiffnessBasis,'gravity-tangent-Kt');
  assert.equal(prestress.source.comboId,'G');
  gravity.analysisCases[0].settings.gravityCombinationId='missing';
  await rejected(gravity,modal,'PRESTRESS_GRAVITY_COMBINATION_NOT_FOUND');
  const tension=structuredClone(model);
  tension.loads[0].dir='+z';
  const buckling={method:'buckling',caseId:'B',channel:'report'};
  await rejected(tension,buckling,'NO_COMPRESSIVE_PRELOAD');
  const forged=structuredClone(model);
  forged.analysisCases[1].settings.preloadResult={ok:true};
  await rejected(forged,buckling,'BUCKLING_EMBEDDED_PRELOAD_UNSUPPORTED');
  const ordinary={method:'off',comboId:'G',channel:'supports'};
  assert.ok(Math.abs((await runElasticQuery(model,ordinary)).rows[0].rz-100)<1e-10);
  for (const conflict of [{mode:1},{caseId:'V'},{channel:'shapes'}]) await rejected(model,{...ordinary,...conflict});
  assert.equal(cli({...modal,memberId:'M1'},null,false).code,'INVALID_INPUT');
  assert.deepEqual(model,snapshot);
} finally {
  rmSync(dir,{recursive:true,force:true});
}
console.log('PASS local modal and buckling case selectors, CLI / stdio MCP parity, bounded shape pages and DANB HTML export');
