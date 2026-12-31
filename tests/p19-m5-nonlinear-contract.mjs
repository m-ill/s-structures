import assert from 'node:assert/strict';
import {createNonlinearProductService} from '../src/nonlinear/product/jobManager.js';
import {createProductionNonlinearCase,preflightProductionNonlinearCase} from '../src/nonlinear/product/preflight.js';
import {createM10Model,createM10PushoverCase,syntheticPushoverResult} from './helpers/p8M10Fixture.mjs';
import {createWebMcpTools} from '../src/ui/webmcp/tools.js';
import {installIndexEngineBridge} from '../src/ui/indexBridge.js';

const model=createM10Model(),analysisCase=createM10PushoverCase(model);
assert.throws(()=>createProductionNonlinearCase(model,{...analysisCase,engineId:'legacy-preliminary-stepwise-secant'}),{code:'NONLINEAR_ENGINE_MISMATCH'});
assert.throws(()=>createProductionNonlinearCase(model,{...analysisCase,settings:{...analysisCase.settings,control:'load'}}),{code:'PUSHOVER_CONTROL_UNSUPPORTED'});
assert.throws(()=>createProductionNonlinearCase(model,{...analysisCase,settings:{...analysisCase.settings,controlStrategy:'load'}}),{code:'PUSHOVER_CONTROL_CONFLICT'});
const sh1=structuredClone(model);sh1.zeroLengthPmmHinges=[{id:'SH1'}];
assert.ok(preflightProductionNonlinearCase(sh1,analysisCase).blocking.some(r=>r.code==='ZERO_LENGTH_PMM_NODE_REFERENCE_MISSING'));
let execute;const service=createNonlinearProductService({getModel:()=>model,schedule:fn=>new Promise(resolve=>{execute=()=>resolve(fn());}),runner:async()=>syntheticPushoverResult()});
const first=service.start({analysisCase});
assert.throws(()=>service.start({analysisCase}),{code:'NONLINEAR_BUSY'});
// Phase21 disposal releases the catalog itself, including cancelled payloads.
service.dispose();await execute();assert.throws(()=>service.getStatus(first.id),{code:'NONLINEAR_JOB_NOT_FOUND'});assert.throws(()=>service.getResult(first.id),{code:'NONLINEAR_JOB_NOT_FOUND'});

const target={model:()=>model,location:{search:''}},bridge=installIndexEngineBridge(target);
const tools=createWebMcpTools({agent:target.SStructuresAgent,bridge});
const call=(name,args={})=>tools.find(t=>t.name===name).execute(args);
// Project review and elastic tools extend Phase 21 without displacing job control.
const catalog = new Map(tools.map(t => [t.name, t.annotations.readOnlyHint]));
assert.equal(catalog.size, tools.length, 'Tool names must be unique');
assert.equal(catalog.size, 101);
assert.equal((await call('get_project_design_review')).code,'PROJECT_REVIEW_REQUIRED');
for (const [name, readOnly] of [
  ['get_project_design_review', true], ['get_elastic_context', true], ['read_elastic_result', true],
  ['get_elastic_report_page', true], ['compute_elastic_response', false],
  ['start_workflow_checkpoint', false], ['get_workflow_checkpoint_job', true],
  ['save_workflow_checkpoint', false], ['get_workflow_checkpoint', true],
  ['restore_workflow_checkpoint', false], ['get_nonlinear_history', true],
  ['preview_nonlinear_case', true], ['apply_nonlinear_case', false],
]) assert.equal(catalog.get(name), readOnly, name);
const context=await call('get_project_context');
const preview=await call('preview_nonlinear_case',{modelHash:context.modelHash,case:{id:'M5-PUSH',mode:'pushover',gravityCombinationId:'GRAV',controlNodeId:'T',direction:'+x',settings:{steps:4,targetDisplacement:0.01,fiberPmm:false}}});
assert.equal(model.analysisCases.length,0);
const applied=await call('apply_nonlinear_case',{handle:preview.handle,requestId:'case'});
assert.equal(applied.ok,true);assert.equal(model.analysisCases[0].engineId,analysisCase.engineId);
assert.deepEqual(await call('apply_nonlinear_case',{handle:preview.handle,requestId:'case'}),applied);
const current=await call('get_project_context');assert.equal(current.cases[0].exposed,true);
const validation=await call('validate_analysis',{caseId:'M5-PUSH',modelHash:current.modelHash});
assert.equal(validation.solverUnitPolicy.displacement,'m');
assert.equal(validation.rawResultUnits.energy,'kN.m');
assert.equal(typeof validation.validation.ok,'boolean');assert.equal(bridge.listNonlinearRuns().length,0);
delete model.analysisStates;
const legacyContext=await call('get_project_context'),beforeRead=JSON.stringify(model);
await call('validate_analysis',{caseId:'M5-PUSH',modelHash:legacyContext.modelHash});
assert.equal(JSON.stringify(model),beforeRead,'Read-only preflight must not migrate the live model');
await assert.rejects(call('get_nonlinear_history',{jobId:'foreign',channel:'overview'}),{code:'JOB_NOT_FOUND'});
await assert.rejects(call('preview_nonlinear_case',{modelHash:context.modelHash,case:{id:'stale',mode:'pushover',gravityCombinationId:'GRAV',settings:{}}}),{code:'STALE_MODEL'});
await assert.rejects(call('preview_nonlinear_case',{modelHash:current.modelHash,case:{id:'bad',mode:'nlth',gravityCombinationId:'GRAV',settings:{},solver:{}}}),{code:'INVALID_INPUT'});
tools.dispose();
await assert.rejects(call('get_project_context'),{code:'SESSION_DISPOSED'});
await assert.rejects(call('apply_nonlinear_case',{handle:preview.handle,requestId:'case'}),{code:'SESSION_DISPOSED'});
await assert.rejects(call('set_workspace_view',{view:'modeling'}),{code:'SESSION_DISPOSED'});
assert.deepEqual(tools.dispose(),{errors:[]});
console.log(JSON.stringify({ok:true,tools:tools.length,scope:'routing, typed edits, no hidden analysis, SH1 guard, ownership, disposal and cached-request revocation'}));
