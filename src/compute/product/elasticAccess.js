import { elasticDocumentHash } from '../../core/elasticDocumentHash.js';
import { namedElasticInput } from './elasticCaseInput.js';
import { stableHash } from '../../core/stableHash.js';
import { createModuleWorker, runBoundedWorkerTask } from '../../core/boundedWorkerTask.js';
import { workerBudgetObservers } from '../../core/workerBudgetObservers.js';
import { retainedBytes } from '../../core/resourceBudget.js';
import { finiteJson } from '../../modeling/designInputCommands.js';
import {
  elasticFailure, staticCandidates, projectElasticDocument, projectElasticResult,
  ELASTIC_QUERY_CHANNELS, ELASTIC_PACKET_VERSION,
} from '../../core/elasticResultPacket.js';

const dynamicKinds = ['responseSpectrum', 'linearTha'];
const dynamicFields = new Set(['kind','direction','integration','modalModeCount','accelerationUnit','accelerationScale',
  'accelerations','dt','dampingRatio','dampingType','energyTol','spectrum','massSourceId','stationRatio','memberIds',
  'supportIds','nodeIds','linkIds','offset','limit','targetDt','step','times','interpolation','recordId','timeUnit']);
const same = (a, b) => ['sessionId','modelId','modelInputHash'].every(k => a[k] === b[k]);
const error = code => Object.assign(new Error(code), {code});
function checked(fn) {
  try { return fn(); } catch (e) { return elasticFailure(e.code || 'ELASTIC_QUERY_INVALID'); }
}
function dynamicOptions(model, query) {
  const supplied = query.input ?? {};
  if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied) ||
      Object.keys(supplied).some(key => !dynamicFields.has(key))) throw error('DYNAMIC_ARGUMENT_INVALID');
  if (query.caseId == null) return supplied;
  if (typeof query.caseId !== 'string' || !query.caseId.trim()) throw error('DYNAMIC_CASE_REQUIRED');
  const matches = model.analysisCases?.filter(c => c.id === query.caseId) || [];
  const item = matches[0];
  if (matches.length !== 1 || !dynamicKinds.includes(item?.kind)) throw error('DYNAMIC_CASE_REQUIRED');
  return namedElasticInput(item,supplied);
}

export function createElasticAccess({ bridge, catalog, session, native, budget, workerFactory, timeoutMs = 30000 }) {
  let running = null, disposed = false, suspended = false;
  function capture() {
    if (disposed || suspended) throw error('RUNTIME_DISPOSED');
    const ids = session();
    const model = bridge.getCurrentModel();
    const identity = bridge.getWorkflowInputIdentity({model});
    return { model, identity, binding:{ ...ids, modelInputHash:identity.inputHash } };
  }
  function sources() {
    const { model, identity, binding } = capture();
    const latest = native(identity.inputHash);
    const items = [
      ...staticCandidates(latest?.result, { source:'native', caseId:null, analysisRunId:null,
        revision:latest?.revision, inputHash:identity.inputHash }, model),
      ...catalog.listElasticCandidates(identity,model),
    ];
    const list = items.map(item => {
      const descriptor = { ...item, ...binding };
      return { ...descriptor, sourceId:stableHash(descriptor) };
    });
    return { model, list, binding, latest };
  }
  function context({ offset = 0, limit = 20 } = {}) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 25) {
      return elasticFailure('INVALID_PAGE');
    }
    const { model, list, binding } = sources();
    const records = list.slice(offset,offset + limit);
    const cases = (model.analysisCases || []).filter(c => dynamicKinds.includes(c.kind));
    const describe = ({id,name,kind}) => ({id,name:name || id,kind:kind ?? null});
    const massSources = model.massSources || [];
    return { ok:true, version:ELASTIC_PACKET_VERSION, ...binding, sources:records,
      page:{offset,limit,total:list.length,nextOffset:offset + limit < list.length ? offset + limit : null},
      channels:[...ELASTIC_QUERY_CHANNELS], designTransferAllowed:false, dynamicBusy:!!running,
      dynamicCases:cases.slice(offset,offset + limit).map(describe), dynamicCaseCount:cases.length,
      massSources:massSources.slice(offset,offset + limit).map(describe), massSourceCount:massSources.length,
      nextStep:list.some(s => s.available) ? 'read_elastic_result' : 'validate_analysis',
      reportTemplate:'danb-structure-1.8.0-rep3', project:String(model.projectName || model.meta?.name || model.name || '').slice(0,128) };
  }
  function read(query, document) {
    if (!query || typeof query.sourceId !== 'string') return elasticFailure('ELASTIC_SOURCE_REQUIRED');
    const {model,list,latest} = sources();
    const source = list.find(item => item.sourceId === query.sourceId);
    if (!source) return elasticFailure('ELASTIC_SOURCE_STALE');
    if (!source.available) return elasticFailure(source.code);
    for (const key of ['modelInputHash','inputHash','sessionId','modelId','caseId','analysisRunId','comboId','method','resultId','source','revision','resultHash','eigenDomainHash','kind','modeCount']) {
      if (Object.hasOwn(query,key) && query[key] !== source[key]) return elasticFailure('ELASTIC_SOURCE_MISMATCH');
    }
    const eigen = ['modal','buckling'].includes(source.method);
    if (!eigen && query.mode != null) return elasticFailure('INVALID_MODE');
    if (eigen && query.memberId != null) return elasticFailure('INVALID_MEMBER');
    if (source.source === 'workflow') {
      const identity = bridge.getWorkflowInputIdentity({model, caseId:source.caseId});
      return catalog.projectElastic(source.analysisRunId, identity, model, source, query, document);
    }
    const project = document ? projectElasticDocument : projectElasticResult;
    return project(model, latest.result, source, query);
  }
  async function dynamic(query, signal, document = false) {
    if (running) return elasticFailure('ELASTIC_DYNAMIC_BUSY');
    const owner = budget.nextOwner('elastic-dynamic');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    running = controller;
    try {
      if (signal?.aborted) throw error('CANCELLED');
      signal?.addEventListener('abort',cancel,{once:true});
      const { model, binding } = capture();
      if (!query || !same(binding,query)) throw error('STALE_INPUT');
      finiteJson(query);
      if (JSON.stringify(query).length > 64000) throw error('REQUEST_TOO_LARGE');
      if (Object.keys(query).some(key=>!['sessionId','modelId','modelInputHash','caseId','input'].includes(key))) {
        throw error('DYNAMIC_ARGUMENT_INVALID');
      }
      const caseId = query.caseId ?? null;
      const input = dynamicOptions(model,query);
      const n = model.nodes?.length || 0;
      // Allow for six DOFs per node and multiple dense stiffness/mass work arrays.
      budget.reserve(owner, 8*1024*1024 + 3*retainedBytes({model,input}) + 6*8*(6*n)**2);
      const result = await runBoundedWorkerTask({
        ...workerBudgetObservers(budget,owner), signal:controller.signal, timeoutMs,
        workerFactory:workerFactory || (()=>createModuleWorker(new URL('./elasticResponseWorker.js',import.meta.url))),
        // A worker factory can yield before postMessage. Bind the data now,
        // even if the caller mutates and then restores the original objects.
        payload:structuredClone({model,input,document}),
      });
      if (controller.signal.aborted) throw error('CANCELLED');
      const current = capture();
      if (!same(binding,current.binding)) throw error('STALE_INPUT');
      // Runtime status changes are intentionally excluded from the input hash.
      if (caseId != null && current.model.analysisCases?.find(c=>c.id===caseId)?.status === 'invalid') {
        throw error('STALE_INPUT');
      }
      if (!result?.ok) return { ...elasticFailure(result?.reason || 'DYNAMIC_FAILED'), ...result };
      if (!result.binding?.analysisId || result.designTransferAllowed !== false || result.concurrent !== false) {
        throw error('DYNAMIC_RESULT_INVALID');
      }
      const packet = { ...result, source:{...binding,caseId,sourceId:result.binding.analysisId} };
      if (document) packet.documentHash = elasticDocumentHash(packet);
      return packet;
    } catch (e) {
      return elasticFailure(e.code || 'DYNAMIC_FAILED');
    } finally {
      signal?.removeEventListener('abort',cancel);
      budget.release(owner);
      running = null;
    }
  }
  return Object.freeze({
    context: q => checked(()=>context(q)),
    read: q => checked(()=>read(q,false)),
    document: q => checked(()=>read(q,true)),
    dynamic:(q,signal) => dynamic(q,signal),
    dynamicDocument:(q,signal) => dynamic(q,signal,true),
    suspend() { suspended = true; running?.abort(); },
    resume() { if (!disposed) suspended = false; },
    dispose() { disposed = true; running?.abort(); },
  });
}
