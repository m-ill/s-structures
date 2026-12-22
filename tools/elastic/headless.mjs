// Stateless CLI / stdio adapters. The caller supplies a current model and a
// typed query. No file paths, credentials or live browser handles are accepted.
import { resolveMemberLibrary } from '../../src/materials/registry.js';
import { inspectModel } from '../../src/agentHarness/headlessRuntime.js';
import { createWorkflowInputIdentity } from '../../src/core/workflowIdentity.js';
import { createResourceBudget } from '../../src/core/resourceBudget.js';
import { createElasticAccess } from '../../src/compute/product/elasticAccess.js';
import { executeProductionElastic } from '../../src/compute/index.js';
import { makeResult, elasticFailure } from './portableResult.mjs';
import { runEigenQuery } from './eigenResult.mjs';
import { validate } from '../../src/ui/webmcp/tools.js';
import { dynamicInput } from '../../src/ui/webmcp/elasticTools.js';
import { choice, id, hash, object } from '../../src/ui/webmcp/schemas.js';
import { ELASTIC_CHANNELS, ELASTIC_QUERY_CHANNELS } from '../../src/core/elasticResultPacket.js';
import { finiteJson } from '../../src/modeling/designInputCommands.js';

const expectedHashes={modelHash:hash,modelInputHash:hash};
export const staticSchema=object({
  ...expectedHashes, comboId:id, method:choice('off','direct'), channel:choice(...ELASTIC_CHANNELS,'report'),
  memberId:id, offset:{type:'integer',minimum:0,maximum:1e8}, limit:{type:'integer',minimum:1,maximum:25},
  page:{type:'integer',minimum:1,maximum:10000},
},['comboId','method','channel']);
const mode={type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER};
const eigenSchema=object({
  ...expectedHashes, caseId:id, method:choice('modal','buckling'), channel:choice('summary','modes','shapes','report'),
  mode:{...mode,default:1},
  offset:staticSchema.properties.offset, limit:staticSchema.properties.limit, page:staticSchema.properties.page,
},['caseId','method','channel']);
// Expose the shared property list to stdio discovery. Each closed variant
// also runs locally so a CLI caller cannot mix a case with a static selection.
export const resultSchema={
  ...object({...staticSchema.properties,...eigenSchema.properties,mode,
    method:choice('off','direct','modal','buckling'),channel:choice(...ELASTIC_QUERY_CHANNELS,'report')},['method','channel']),
  oneOf:[staticSchema,eigenSchema],
};
export const responseSchema=object({...expectedHashes,caseId:id,input:dynamicInput});
const requireValue=(valid,code='INVALID_INPUT')=>{if(!valid)throw Object.assign(new Error(code),{code});};
async function run(model,options,kind,full=false) {
  try {
    const dynamic=kind==='response';
    validate(dynamic ? responseSchema : resultSchema,options);
    finiteJson(options);
    requireValue(JSON.stringify(options).length<=64000,'REQUEST_TOO_LARGE');
    requireValue(model?.nodes?.length<=600 && model?.members?.length<=1200 && (model.shells?.length || 0)<=1500,
      'ELASTIC_MODEL_BUDGET');
    finiteJson(model);
    // The caller can edit the model while the static solver, worker or
    // font loader is pending. Use a single snapshot for hashes, geometry,
    // numerical results and report labels, including the unfiltered model.
    model=structuredClone(model);
    options=structuredClone(options);
    const inspection=inspectModel(model);
    requireValue(inspection.ok,'MODEL_VALIDATION_FAILED');
    const {modelHash}=inspection;
    if(options.modelHash)requireValue(options.modelHash===modelHash,'STALE_MODEL');
    // Use the same resolved materials and sections as the browser. A host
    // with extra build/rule-pack bindings must not silently lose that scope.
    const library=resolveMemberLibrary(model);
    const identity=createWorkflowInputIdentity({model,library});
    if(options.modelInputHash)requireValue(options.modelInputHash===identity.inputHash,'STALE_INPUT');
    const {modelHash: _expected, modelInputHash: _expectedInput, ...query}=options;
    const sessionId='local',modelId=modelHash;
    const binding={sessionId,modelId,modelInputHash:identity.inputHash};
    const finish=packet=>{
      if (!full && JSON.stringify(packet).length>48000) return elasticFailure('RESULT_TOO_LARGE');
      if (full && packet.ok) return {...packet,modelHash,modelInputHash:identity.inputHash};
      return {...packet,modelHash};
    };
    let result;
    if (dynamic) requireValue(query.caseId || query.input?.kind,'DYNAMIC_KIND_INVALID');
    else {
      requireValue(!full || query.channel==='report');
      requireValue(query.channel==='report' ? query.offset==null && query.limit==null : query.page==null);
      requireValue(query.channel!=='stations' || query.memberId);
      requireValue(query.memberId==null || ['report','stations'].includes(query.channel));
      if (eigenSchema.properties.method.enum.includes(query.method)) {
        requireValue(!full || query.page==null,'REPORT_WINDOW_NOT_ALLOWED');
        // Bind and solve before the first await can expose a changed caller model.
        return finish(await runEigenQuery(model,binding,query,full,library));
      }
      const selected=model.loadCombinations.filter(c=>c.id===query.comboId);
      requireValue(selected.length===1 && selected[0].enabled!==false,'COMBINATION_NOT_FOUND');
      const copy=structuredClone({...model,loadCombinations:selected,analysisSettings:{...model.analysisSettings,
        pDeltaMethod:query.method,includeGeometricStiffness:query.method==='direct',responseSpectrum:{enabled:false}}});
      ({result}=await executeProductionElastic({model:copy,computeTarget:'cpu'}));
    }
    const access=createElasticAccess({
      bridge:{getCurrentModel:()=>model,getWorkflowInputIdentity:()=>identity},session:()=>({sessionId,modelId}),
      native:()=>result ? {result,revision:1}:null,catalog:{listElasticCandidates:()=>[]},budget:createResourceBudget(),
    });
    try { return finish(await makeResult(access,binding,query,dynamic,full)); }
    finally { access.dispose(); }
  } catch (e) {return elasticFailure(e.code || 'ELASTIC_REQUEST_FAILED');}
}

export const runElasticQuery=(model,options)=>run(model,options,'result');
export const runElasticResponse=(model,options)=>run(model,options,'response');
export const buildElasticFile=(model,options)=>run(model,options,options?.channel==='report'?'result':'response',true);
