import { createResourceBudget, retainedBytes } from '../core/resourceBudget.js';
import { stableHash } from '../core/stableHash.js';
import { createWorkflowInputIdentity, sameWorkflowInput } from '../core/workflowIdentity.js';
import { designInputImpact, DESIGN_DEPENDENCY_VERSION } from '../core/designDependencyIdentity.js';
import { validateModel } from '../core/validation.js';
import { canEditWorkflow } from '../platform/workflowLock.js';
import { commitModelTransaction } from './transaction.js';
import { createProjectReader, markInputRestored, matchesUndoSource, prepareInputCommit, undoSource } from './inputHistory.js';
import { DESIGN_INPUT_TYPES, DESIGN_INPUT_UNITS, MEMBER_DESIGN_FIELDS, fail, object, finiteJson, stageDesignInputCommand } from './designInputCommands.js';

export const DESIGN_INPUT_SERVICE_VERSION='p19-m2-design-input-v1';
const copy=x=>structuredClone(x);
const failure=e=>({ok:false,changed:false,status:'blocked',code:e.code||'DESIGN_INPUT_FAILED',message:e.message,details:copy(e.details||e.blockers||e.approvalBlockers||null)});

// One owner for UI and Agent transactions. No solver and no approval creation.
export function createDesignInputService(options) {
  let plans=new Map(), requests=new Map(), history=[],future=[];
  const budget=options.budget||createResourceBudget(),owner=budget.nextOwner('input-transactions');
  const account=(extra=[])=>budget.reserve(owner,retainedBytes([plans,requests,history,future,extra]));
  let epoch=0,sequence=0;
  function dispose() {
    plans.clear();requests.clear();history.length=0;future.length=0;
    budget.release(owner);
  }
  const readProject=createProjectReader(options,dispose);
  function commitState(model,next,nextRequests,nextHistory,nextFuture) {
    // Plans and history point to the live mutable model. Count its replacement
    // once and include the new receipt/undo record before the first write.
    const records=retainedBytes([plans,nextRequests,nextHistory,nextFuture],new Set([model]));
    budget.reserve(owner,records+retainedBytes(next));
    try {
      if(next!==model&&!commitModelTransaction(model,{ok:true,model:next})) fail('COMMIT_FAILED');
    } catch(error) {account();throw error;}
    requests=nextRequests;history=nextHistory;future=nextFuture;
    if(next!==model) epoch++;
  }
  function withUndoStatus(requestId,undone) {
    const record=requests.get(requestId);
    return new Map(requests).set(requestId,{...record,receipt:{...record.receipt,undone}});
  }
  const getIdentity=model=>options.getIdentity?.(model)||createWorkflowInputIdentity({model});
  const impact=(before,after)=>{
    try{return designInputImpact(before,after,getIdentity(before),getIdentity(after));}
    catch(error){if(error.message!=='DEPENDENCY_INPUT_MISMATCH')throw error;return {version:DESIGN_DEPENDENCY_VERSION,decision:'REANALYSIS_REQUIRED',reason:'DEPENDENCY_INPUT_MISMATCH',requiredStages:['analysis','design','detailing','artifacts']};}
  };
  function editable(model) {
    if(!model || !canEditWorkflow(model)) fail('WORKFLOW_LOCKED');
    if(options.canEdit && options.canEdit(model)!==true) fail('EDIT_FORBIDDEN');
  }
  function compile(model,request) {
    finiteJson(request);object(request,['requestId','units','commands','sessionId','modelId','inputHash']);
    if(typeof request.requestId!=='string'||!request.requestId.trim()||request.requestId.length>128) fail('REQUEST_ID_REQUIRED');
    if(stableHash(request.units)!==stableHash(DESIGN_INPUT_UNITS)||stableHash(model.units)!==stableHash(DESIGN_INPUT_UNITS)) fail('UNITS_MISMATCH');
    if(JSON.stringify(request).length>1024*1024) fail('REQUEST_TOO_LARGE');
    if(!Array.isArray(request.commands)||!request.commands.length||request.commands.length>100) fail('COMMAND_COUNT_INVALID');
    const next=copy(model),warnings=[];
    for(const command of copy(request.commands)) stageDesignInputCommand(next,command,options,warnings);
    const validation=validateModel(next);
    if(!validation.ok) fail('MODEL_VALIDATION_FAILED',validation.errors);
    warnings.push(...validation.warnings);
    const changes=diff(model,next);
    return {next,warnings,changes,changed:changes.length>0};
  }
  function preview(request) {
    try {
      const {model,sessionId,modelId}=readProject();editable(model);
      if ((request?.sessionId !== undefined && request.sessionId !== sessionId)
        || (request?.modelId !== undefined && request.modelId !== modelId)) fail('PROJECT_CHANGED');
      const sourceIdentity = getIdentity(model);
      if (request?.inputHash !== undefined && request.inputHash !== sourceIdentity.inputHash) fail('STALE_INPUT');
      const compiled=compile(model,request),requestHash=stableHash(request);
      const prior=requests.get(request.requestId);
      if(prior && prior.hash!==requestHash) fail('REQUEST_ID_CONFLICT');
      const id=`design-change-${++sequence}`;
      const affected=new Set();
      for(const c of request.commands) {
        if(c.memberIds) c.memberIds.forEach(id=>affected.add(id));
        else if(c.nodeIds) (model.members||[]).filter(m=>c.nodeIds.includes(m.n1)||c.nodeIds.includes(m.n2)).forEach(m=>affected.add(m.id));
        else (model.members||[]).forEach(m=>affected.add(m.id));
      }
      const value={version:DESIGN_INPUT_SERVICE_VERSION,ok:true,status:'ready',id,requestId:request.requestId,
        sourceIdentity,sourceRevision:{model:model.meta?.revisionId||model.meta?.revision||null,input:model.meta?.p19InputRevision||0,epoch},
        units:copy(request.units),memberDesignUnits:MEMBER_DESIGN_FIELDS,affectedMemberIds:[...affected].sort(),
        changed:compiled.changed,changes:compiled.changes,warnings:compiled.warnings,
        impact:impact(model,compiled.next)};
      const nextPlans=new Map(plans);
      if(nextPlans.size>=64) nextPlans.delete(nextPlans.keys().next().value);
      nextPlans.set(id,{model,request:copy(request),requestHash,epoch,value:copy(value),nextHash:stableHash(compiled.next)});
      budget.reserve(owner,retainedBytes([nextPlans,requests,history,future]));
      plans=nextPlans;
      return copy(value);
    } catch(e) {return failure(e);}
  }
  const prepareCommit=(model,next)=>prepareInputCommit(model,next,'design-input-changed');
  function notify(receipt) {
    try {options.onCommitted?.(copy(receipt));} catch(e) {receipt.notificationWarning=e.message;}
    return copy(receipt);
  }
  function apply(previewValue) {
    try {
      const {model,changed}=readProject();if(changed)fail('PROJECT_CHANGED');
      const row=plans.get(previewValue?.id);
      if(!row||stableHash(row.value)!==stableHash(previewValue)) fail('PREVIEW_INVALID');
      if(model!==row.model) fail('PROJECT_CHANGED');editable(model);
      const prior=requests.get(row.request.requestId);
      if(prior) {
        if(prior.hash!==row.requestHash) fail('REQUEST_ID_CONFLICT');
        return {...copy(prior.receipt),changed:false,replayed:true};
      }
      if(row.epoch!==epoch||!sameWorkflowInput(row.value.sourceIdentity,getIdentity(model))) fail('STALE_INPUT');
      // Re-evaluate rule-pack approval, workflow lock and model validation now.
      const compiled=compile(model,row.request);
      if(stableHash(compiled.next)!==row.nextHash) fail('PREVIEW_DEPENDENCY_CHANGED');
      if(requests.size>=256) fail('REQUEST_HISTORY_LIMIT');
      const next=compiled.changed?compiled.next:model;
      if(compiled.changed) prepareCommit(model,next);
      const inputIdentity=getIdentity(next);
      const nextHistory=compiled.changed?[...history,{
        model,before:copy(model),sourceIdentity:undoSource(model,row.value.sourceIdentity),
        afterIdentity:inputIdentity,requestId:row.request.requestId,
      }].slice(-20):history;
      const receipt={ok:true,version:DESIGN_INPUT_SERVICE_VERSION,changed:compiled.changed,requestId:row.request.requestId,
        transactionId:row.value.id,sourceIdentity:row.value.sourceIdentity,inputIdentity,
        affectedMemberIds:row.value.affectedMemberIds,changes:row.value.changes,impact:row.value.impact,warnings:compiled.warnings,undoDepth:nextHistory.length};
      const nextRequests=new Map(requests).set(receipt.requestId,{hash:row.requestHash,receipt:copy(receipt)});
      commitState(model,next,nextRequests,nextHistory,compiled.changed?[]:future);
      return compiled.changed?notify(receipt):copy(receipt);
    } catch(e) {return failure(e);}
  }
  function undo({expectedRequestId}={}) {
    try {
      const {model,changed}=readProject();if(changed)fail('UNDO_STALE');editable(model);
      const row=history.at(-1);if(!row) fail('UNDO_EMPTY');
      if(expectedRequestId!==undefined&&row.requestId!==expectedRequestId)fail('UNDO_TARGET_MISMATCH');
      if(model!==row.model||!matchesUndoSource(model,row.afterIdentity,getIdentity(model))) fail('UNDO_STALE');
      const next=copy(row.before);prepareCommit(model,next);
      const after=copy(model);
      const inputIdentity=getIdentity(next);
      const nextFuture=[...future,{...row,after,undoIdentity:row.sourceIdentity||inputIdentity}];
      commitState(model,next,withUndoStatus(row.requestId,true),history.slice(0,-1),nextFuture);
      markInputRestored(model,row.sourceIdentity,inputIdentity);
      const receipt=requests.get(row.requestId).receipt;
      return notify({ok:true,changed:true,undoneRequestId:row.requestId,inputIdentity,affectedMemberIds:receipt.affectedMemberIds,undoDepth:history.length});
    } catch(e) {return failure(e);}
  }
  function redo({expectedRequestId}={}) {
    try {
      const {model,changed}=readProject();if(changed)fail('REDO_STALE');editable(model);const row=future.at(-1);
      if(!row)fail('REDO_EMPTY');
      if(expectedRequestId!==undefined&&row.requestId!==expectedRequestId)fail('REDO_TARGET_MISMATCH');
      const current=getIdentity(model);
      if(model!==row.model||!matchesUndoSource(model,row.undoIdentity,current))fail('REDO_STALE');
      const next=copy(row.after);prepareCommit(model,next);
      const validation=validateModel(next);if(!validation.ok)fail('MODEL_VALIDATION_FAILED',validation.errors);
      const inputIdentity=getIdentity(next);
      const nextHistory=[...history,{model,before:copy(model),sourceIdentity:row.sourceIdentity||undoSource(model,current),afterIdentity:row.afterIdentity,requestId:row.requestId}];
      commitState(model,next,withUndoStatus(row.requestId,false),nextHistory,future.slice(0,-1));
      markInputRestored(model,row.afterIdentity,inputIdentity);
      const receipt=requests.get(row.requestId).receipt;
      return notify({ok:true,changed:true,redoneRequestId:row.requestId,inputIdentity,affectedMemberIds:receipt.affectedMemberIds,undoDepth:history.length,redoDepth:future.length});
    }catch(e){return failure(e);}
  }
  function exportState() {
    const {model}=readProject(),inputIdentity=getIdentity(model);
    const strip=rows=>rows.map(({model,...row})=>copy(row));
    const body={version:'p24-input-history-v1',inputIdentity,epoch,sequence,requests:[...requests],history:strip(history),future:strip(future)};
    if(history.length&&matchesUndoSource(model,history.at(-1).afterIdentity,inputIdentity))body.history.at(-1).afterIdentity=inputIdentity;
    if(future.length&&matchesUndoSource(model,future.at(-1).undoIdentity,inputIdentity)) {
      body.future.at(-1).undoIdentity=inputIdentity;
      body.future.at(-1).sourceIdentity=inputIdentity;
    }
    return {...copy(body),checksum:stableHash(body)};
  }
  function restoreState(state) {
    const {model}=readProject();
    if(plans.size||requests.size||history.length||future.length)fail('INPUT_RESTORE_REQUIRES_EMPTY_RUNTIME');
    if(!state)return;
    const {checksum,...body}=state;
    if(body.version!=='p24-input-history-v1'||stableHash(body)!==checksum||!sameWorkflowInput(body.inputIdentity,getIdentity(model))||!Array.isArray(body.requests)||body.requests.length>256||!Array.isArray(body.history)||!Array.isArray(body.future)||body.history.length+body.future.length>20||!Number.isSafeInteger(body.epoch)||!Number.isSafeInteger(body.sequence))fail('INPUT_HISTORY_INVALID');
    const restoredRequests=new Map(body.requests);
    if(restoredRequests.size!==body.requests.length)fail('INPUT_HISTORY_INVALID');
    for(const [id,row] of restoredRequests)if(typeof id!=='string'||!id.trim()||id.length>128||!row?.receipt?.ok||row.receipt.requestId!==id||typeof row.hash!=='string')fail('INPUT_HISTORY_INVALID');
    const historyIds=new Set();
    for(const row of [...body.history,...body.future]){
      if(!row||historyIds.has(row.requestId))fail('INPUT_HISTORY_INVALID');
      historyIds.add(row.requestId);
    }
    for(const row of [...body.history,...body.future])if(!restoredRequests.has(row.requestId)||!validateModel(row.before).ok||row.after&&!validateModel(row.after).ok)fail('INPUT_HISTORY_INVALID');
    account([body,body,model]);
    const bind=row=>({...copy(row),model,sourceIdentity:copy(row.sourceIdentity||restoredRequests.get(row.requestId).receipt.sourceIdentity)});
    try {for(const [id,row] of restoredRequests)requests.set(id,copy(row));history.push(...body.history.map(bind));future.push(...body.future.map(bind));epoch=body.epoch;sequence=body.sequence;account();markInputRestored(model,null);}
    catch(error){plans.clear();requests.clear();history.length=0;future.length=0;budget.release(owner);throw error;}
  }
  return Object.freeze({hasRetainedState(){readProject();return !!(plans.size||requests.size||history.length||future.length);},dispose,preview,apply,undo,redo,exportState,restoreState,getContext() {
    const {model}=readProject();return {version:DESIGN_INPUT_SERVICE_VERSION,editable:!!model&&canEditWorkflow(model)&&(!options.canEdit||options.canEdit(model)===true),
      inputIdentity:model?getIdentity(model):null,types:DESIGN_INPUT_TYPES,units:DESIGN_INPUT_UNITS,memberDesignUnits:MEMBER_DESIGN_FIELDS,undoDepth:history.length,redoDepth:future.length};
  }});
}
function diff(before,after,path='') {
  if((before===undefined)===(after===undefined) && stableHash(before??null)===stableHash(after??null)) return [];
  if(before&&after&&typeof before==='object'&&typeof after==='object'&&!Array.isArray(before)&&!Array.isArray(after)) {
    return [...new Set([...Object.keys(before),...Object.keys(after)])].sort().flatMap(key=>diff(before[key],after[key],path?`${path}.${key}`:key));
  }
  if(Array.isArray(before)&&Array.isArray(after)&&[...before,...after].every(x=>x&&typeof x==='object'&&typeof x.id==='string')) {
    const versioned=['materials','sections','designDetails.reinforcement','designDetails.connections','designDetails.ground','designDetails.foundations'].includes(path);
    const key=x=>versioned?`${x.id}@${x.version}`:x.id;
    const a=new Map(before.map(x=>[key(x),x])),b=new Map(after.map(x=>[key(x),x]));
    return [...new Set([...a.keys(),...b.keys()])].sort().flatMap(id=>diff(a.get(id),b.get(id),`${path}[${id}]`));
  }
  return [{path,before:copy(before??null),after:copy(after??null)}];
}
