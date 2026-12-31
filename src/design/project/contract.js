import {stableHash} from '../../core/stableHash.js';
import {workflowModelInput} from '../../core/workflowIdentity.js';
import {validateModel} from '../../core/validation.js';
import {PRACTICAL_EVALUATION_VERSION} from '../evaluation/practicalEvaluation.js';
import {PRACTICAL_RULE_PACK_HASH} from '../../metadata/practicalRuleImplementations.js';
import {comboSnapshot,createSelfWeightLoads} from '../../solver/linear3dPost.js';

import {validateGarage} from '../garage/contract.js';

export const PROJECT_VERSION='sstructures-project-review-1';
export const projectEngine=Object.freeze({version:PROJECT_VERSION,
 evaluator:PRACTICAL_EVALUATION_VERSION,rules:PRACTICAL_RULE_PACK_HASH});
export const modelHash=m=>stableHash(workflowModelInput(m));
export const keyOf=r=>JSON.stringify([r.comboId,r.category,r.entityId,r.checkId]);
export const combinations=m=>m.loadCombinations.filter(c=>c.enabled!==false);
export const factorHash=c=>stableHash(comboSnapshot(c));
export const support=n=>!!n.support&&n.support!=='free';
export const select=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>o?.[k]!==undefined).map(k=>[k,o[k]]));
export const finite=v=>Number.isFinite(v)?v:null;
export function requireProject(ok,code,detail){
 if(!ok)throw Object.assign(new Error(code),{code,detail});
}
export function checkProjectInput(m){
 requireProject(m?.members?.length&&m.nodes?.length,'PROJECT_FRAME_REQUIRED');
 for(const k of ['members','nodes','loadCases','loadCombinations','loads']){
  const ids=new Set();
  for(const {id} of m[k]||[]){
   // The production solvers key several maps by plain JS object keys.
   requireProject(typeof id==='string'&&id.trim()&&!(id in Object.prototype)&&!ids.has(id),
    'PROJECT_ID',{channel:k,id});
   ids.add(id);
  }
 }
 const {errors}=validateModel(m);
 requireProject(!errors.length,'PROJECT_INVALID_MODEL',errors.slice(0,3));
 const c=combinations(m),active=new Set(m.loadCases.filter(l=>l.enabled!==false).map(l=>l.id));
 const actions=[...m.loads,...(m.analysisSettings.includeSelfWeight?createSelfWeightLoads(m):[])];
 requireProject(c.length&&actions.some(a=>active.has(a.case)&&c.some(t=>t.factors?.[a.case])),'PROJECT_ACTIONS_REQUIRED');
 for(const row of c){
  const terms=Object.entries(row.factors||{});
  requireProject(terms.some(([,v])=>v!==0)&&terms.every(([k,v])=>Number.isFinite(v)&&(v===0||active.has(k))),
   'PROJECT_FACTORS',row.id);
 }
 requireProject(!m.loads.some(l=>!active.has(l.case)&&c.some(v=>v.factors[l.case])),'PROJECT_DISABLED_LOAD');
 // Prevent a member ID from masquerading as a joint or footing in a native result.
 for(const r of m.members)requireProject(!m.nodes.some(n=>r.id==='joint:'+n.id||r.id==='foundation:'+n.id),
  'PROJECT_SCOPE_COLLISION',r.id);
 return c;
}
export function checkRequest(input){
 if(input?.garage!=null||input?.analysis==='garage'){
  requireProject(input.version===PROJECT_VERSION&&input.garage&&input.analysis==='garage'&&!input.model,'PROJECT_INPUT_VERSION');
  requireProject(['review','repair'].includes(input.strategy)&&input.basis?.mode==='garage'&&!input.changes?.length&&
    !input.seedRequest&&!input.sourceBasis&&!Object.keys(input.options??{}).length,'PROJECT_STRATEGY');
  for(const text of Object.values(input.context??{}))requireProject(typeof text==='string'&&text.length<=600,'PROJECT_CONTEXT');
  workflowModelInput(input);
  validateGarage(input.garage);
  return stableHash(input);
 }
 requireProject(input?.version===PROJECT_VERSION&&input?.model,'PROJECT_INPUT_VERSION');
 requireProject(['review','manual','repair','economy','seed'].includes(input.strategy),'PROJECT_STRATEGY');
 requireProject(['model','kds'].includes(input.analysis),'PROJECT_ANALYSIS_METHOD');
 if(input.analysis==='kds')requireProject(input.model.analysisSettings?.pDeltaMethod==='direct','PROJECT_DIRECT_REQUIRED');
 requireProject(input.strategy==='manual'?Array.isArray(input.changes)&&input.changes.length>0:
  !input.changes?.length,'PROJECT_CHANGE_INPUT');
 requireProject(input.options==null||typeof input.options==='object'&&!Array.isArray(input.options),'PROJECT_OPTIONS');
 requireProject([0,1].includes(input.options?.maxRechecks??1),'PROJECT_CHANGE_LIMIT');
 for(const key of Object.keys(input.context||{})){
  const text=input.context[key];
  requireProject(typeof text==='string'&&text.length<=600,'PROJECT_CONTEXT',key);
 }
 workflowModelInput(input);
 return stableHash(input);
}
