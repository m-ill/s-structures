// A design-v1 request can describe gravity outside the native model. Use
// the same case, duplicate and weight checks as analyzeFrame, on a copy.
// The original model stays intact for the native book's source receipt.
import {createSelfWeightLoads} from '../../solver/linear3dPost.js';
import {stableHash,stableStringify} from '../../core/stableHash.js';
import {DESIGN_VERSION,designInput} from '../engine/input.js';
import {inspectFrame} from '../engine/frame.js';
import {ensure,frameInventory} from '../engine/frameInput.js';
import {applyFrameWeight,gravityOptions,validateFrameLoads} from '../engine/frameLoads.js';
import {geometryHash,reviewRequest} from '../engine/stored.js';
import {rebuildProjectLoads} from './loads.js';

const same=(a,b)=>stableStringify(a)===stableStringify(b);

// Saved design assumptions refer to the original geometry. Keep their
// detailing checks intact. Only a verified weight update can establish a
// different geometry for the external dead-load increments on a later pass.
function gravityStamp(model,inventory){
 return stableHash({origin:model.meta.sstructuresDesignAssumptions.checksum,
  geometry:[...inventory.members,...inventory.steelMembers].map(r=>[geometryHash(r),r.area,r.density]),
  increments:model.loads.filter(l=>l.source==='design-self-weight-delta')});
}

function checkSavedWeight(model,inventory){
 const record=model.meta?.sstructuresDesignAssumptions;
 if(record?.review?.analysis?.selfWeight!=='delta')return;
 const stamp=model.meta.sstructuresWeightRevision;
 if(stamp!==undefined)ensure(stamp===gravityStamp(model,inventory),'DESIGN_ASSUMPTIONS_CHANGED');
 else {
  const byId=new Map(inventory.members.map(r=>[r.id,geometryHash(r)]));
  ensure(record.members?.length===byId.size&&record.members.every(m=>m.geometry===byId.get(m.id)),
   'DESIGN_ASSUMPTIONS_CHANGED');
 }
}

function apply(source,analysis,revision){
 designInput({version:DESIGN_VERSION,model:source,analysis});
 const model=structuredClone(source),base=inspectFrame(model);
 if(analysis.selfWeight==='delta')checkSavedWeight(model,base);
 const warnings=new Set(base.warnings),loads=validateFrameLoads(model,base,analysis,warnings);
 const next=revision?frameInventory(revision):base;
 if(revision){
  // The delta method only accounts for the same design members on the
  // same spans. Never omit a member that left the supported inventory.
  const scope=t=>[...t.members,...t.steelMembers].map(m=>[m.id,m.n1,m.n2,m.kind,m.length,!!m.fc]);
  ensure(same(scope(base),scope(next)),'FRAME_WEIGHT_BASIS');
 }
 const weight=applyFrameWeight(model,base,next,loads,analysis,warnings);
 if(weight.mode==='add'&&model.analysisSettings.selfWeight?.enabled!==undefined)
  model.analysisSettings.selfWeight.enabled=true;
 // Old requests can classify "user" combinations separately. The project
 // solver reads their purpose from each combination, including on reopen.
 for(const c of model.loadCombinations)if(loads.types.has(c.id))c.type=loads.types.get(c.id);
 return {model,weight};
}

export function nextSeedRequest({seedRequest},model){
 if(seedRequest?.analysis?.selfWeight!=='add')return seedRequest;
 ensure(model.analysisSettings.includeSelfWeight,'FRAME_WEIGHT_CONFLICT');
 return {...seedRequest,analysis:{...seedRequest.analysis,selfWeight:'native'}};
}

export function prepareLegacyWeight(request){
 const {model,basis,seedRequest}=request;
 if(basis?.mode==='derive'){
  // Project-generated candidates store a manual convention for reopening
  // in design-v1. Here the project basis still owns those same loads.
  ensure(!['add','native'].includes(seedRequest?.analysis?.selfWeight),'FRAME_WEIGHT_CONFLICT');
  return {model,seedRequest};
 }
 const stored=reviewRequest(model).analysis;
 const options=seedRequest?.analysis===undefined?stored:seedRequest.analysis;
 if(options===undefined){
  if(model.analysisSettings?.includeSelfWeight){
   // The native solver falls back to the first pattern when no dead case
   // exists. Don't silently assign member weights to e.g. a live case.
   const id=gravityOptions(model).caseId,native=createSelfWeightLoads(model);
   ensure(id&&native.length&&native.every(l=>l.case===id),'FRAME_DEAD_CASE_REQUIRED');
   ensure(model.loadCombinations.some(c=>c.enabled!==false&&c.factors?.[id]>0),'FRAME_GRAVITY_COMBO_REQUIRED',id);
  }
  return {model,seedRequest};
 }
 const prepared=apply(model,options);
 if(stored&&stored!==options){
  const prior=apply(model,stored);
  ensure(same(prior.weight,prepared.weight),'FRAME_WEIGHT_CONFLICT');
  ensure(same(prior.model.loadCombinations,prepared.model.loadCombinations),'FRAME_COMBO_TYPE_REQUIRED');
 }
 return {model:prepared.model,seedRequest:nextSeedRequest({seedRequest:{...seedRequest,analysis:options}},prepared.model)};
}

export function rebuildRevisionLoads(source,revision,basis,sourceBasis,seedRequest){
 const options=seedRequest?.analysis;
 if(basis?.mode==='derive'||options?.selfWeight!=='delta')
  return rebuildProjectLoads(source,revision,basis,sourceBasis);

 // External dead loads already include the original members. An optimiser
 // may have appended the exact delta, while a manual edit has appended none.
 // Accept only those two cases and regenerate once from the verified source.
 const {model,weight}=apply(source,options,revision);
 ensure(same(revision.loads,source.loads)||same(revision.loads,model.loads),'PROJECT_LOAD_REVISION_CONFLICT','loads');
 const output=rebuildProjectLoads({...source,loads:model.loads},{...revision,loads:model.loads},basis,sourceBasis);
 const {ledger}=output;
 if(ledger.geometryChanged&&output.model.meta?.sstructuresDesignAssumptions?.review?.analysis?.selfWeight==='delta')
  output.model.meta.sstructuresWeightRevision=gravityStamp(output.model,frameInventory(output.model));
 ledger.changed ||= weight.addedLoads>0;
 ledger.legacyWeight=weight;
 for(const issue of ledger.issues)if(issue.code==='SELF_WEIGHT_REVIEW_REQUIRED')
  issue.message='기존 고정하중에 부재 자중의 증감만 반영했습니다. 원래 자중의 포함 범위와 산정 근거를 확인하십시오.';
 return output;
}