import {stableHash} from '../../core/stableHash.js';
import {evaluatePracticalDesign,designCombinationCoverage,practicalCheck} from '../evaluation/practicalEvaluation.js';
import {prepareDetailGeometry} from '../rc/preparedDetailGeometry.js';
import {resolveMaterialRecord} from '../../materials/registry.js';
import {checkProjectInput,modelHash,requireProject as ensure,factorHash} from './contract.js';
import {verifyScope,summarizeRows,otherJoints} from './scope.js';
import {balance,sameVector} from './balance.js';
import {collectEvidence} from './evidence.js';
import {deepMemberIds,deepChecks,separateOrdinaryShear,ordinaryShearGuard} from './deepChecks.js';
import {steelChecks} from './steelChecks.js';
import {solveProject} from './analysis.js';

function checkTransfer(model,trace){
 const nodes=new Map(trace.nodes.map(n=>[n.nodeId,n]));
 const members=new Map(trace.members.map(m=>[m.id,m]));
 ensure(nodes.size===model.nodes.length&&members.size===model.members.length&&
  nodes.size===trace.nodes.length&&members.size===trace.members.length,'PROJECT_TRANSFER_COVERAGE',trace.id);
 const ends=new Set();
 for(const n of model.nodes){
  const node=nodes.get(n.id);
  ensure(node,'PROJECT_NODE_REQUIRED',n.id);
  for(const a of node.actions){
   const k=JSON.stringify([n.id,a.memberId,a.end]);
   ensure(!ends.has(k),'PROJECT_END_DUPLICATE',k);
   ends.add(k);
  }
 }
 for(const m of model.members){
  ensure(members.get(m.id)?.stations>0&&ends.delete(JSON.stringify([m.n1,m.id,'i']))&&
   ends.delete(JSON.stringify([m.n2,m.id,'j'])),'PROJECT_END_REQUIRED',m.id);
 }
 ensure(!ends.size,'PROJECT_END_UNKNOWN');
 const unaccounted=new Set(trace.nodes.filter(n=>n.reaction).map(n=>n.nodeId));
 for(const f of trace.foundations){
  ensure(unaccounted.delete(f.nodeId)&&f.comboId===trace.id,'PROJECT_FOOTING_LINK',f.nodeId);
  sameVector(f.reaction,nodes.get(f.nodeId).reaction,f.nodeId);
 }
 ensure(!unaccounted.size,'PROJECT_FOOTING_MISSING',[...unaccounted]);
}
function scopeIssues(model,coverage,traces){
 const issues=[];
 for(const purpose of coverage.missingPurposes)issues.push({code:'PROJECT_PURPOSE_REQUIRED',purpose});
 for(const c of traces){
  if(!c.checkedNodes)issues.push({code:'PROJECT_NODE_REVIEW',comboId:c.id});
  if(!c.checkedLoad)issues.push({code:'PROJECT_LOAD_REVIEW',comboId:c.id,loadIds:c.unverifiedLoadIds??[]});
  if(!['service','strength'].includes(c.type))issues.push({code:'PROJECT_PURPOSE_REQUIRED',comboId:c.id});
 }
 for(const e of coverage.projectProfile.issues||[])issues.push(e);
 const alternate=(model.analysisCases??[]).filter(r=>r.kind!=='static');
 if(alternate.length)issues.push({code:'PROJECT_ADDITIONAL_CASES',count:alternate.length});
 return issues;
}
export async function evaluateRevision({model,ledger},analysis,{progress,signal,seedRequest}){
 const sets=await solveProject(model,analysis,{progress,signal});
 const coverage=designCombinationCoverage(model,sets.byCombo);
 ensure(!coverage.missingIds.length&&!coverage.missingEvaluationIds.length,'PROJECT_MISSING_COMBOS');
 const traces=[],rows=[];
 progress('geometry',0,coverage.expectedIds.length);
 const preparedDetails=prepareDetailGeometry(model);
 const guard=ordinaryShearGuard(model,seedRequest);
 const additional=otherJoints(model);
 const deep=deepMemberIds(model,seedRequest),special=model.members.filter(m=>deep.has(m.id));
 const steel=model.members.filter(m=>resolveMaterialRecord(model,m.matId)?.kind==='steel');
 for(const comboId of coverage.expectedIds){
  signal?.throwIfAborted();
  progress('checks',traces.length,coverage.expectedIds.length,comboId);
  const set=sets.byCombo[comboId],trace=balance(model,set);
  const result=evaluatePracticalDesign(model,sets,{resultSet:set,analysisMethod:sets.pDeltaMethod,preparedDetails});
  const compact=collectEvidence(model,set,trace,result);
  guard(compact,set);
  const combo=model.loadCombinations.find(c=>c.id===comboId);
  for(const m of special){
   const deepRows=deepChecks(model,m,set,combo,{seedRequest});
   separateOrdinaryShear(compact,deepRows);
   compact.push(...deepRows);
  }
  for(const m of steel){
   compact.push(...steelChecks(model,m,set,combo,{seedRequest}));
   const c=practicalCheck(m.id,comboId,'steel-detail-review',{category:'steel',reason:'STEEL_CONNECTION_DETAIL_REVIEW'});
   compact.push({category:c.category,entityId:m.id,comboId,checkId:c.checkId,status:c.status,
    ratio:null,incomplete:true,reason:c.reason,codeStatus:c.codeBasis?.status});
  }
  for(const {entityId,category,checks} of additional)compact.push({entityId,category,comboId,checkId:checks[0],
   status:'NOT_CHECKED',ratio:null,incomplete:true,reason:'JOINT_OTHER_MATERIALS_REQUIRED',codeStatus:'NOT_ESTABLISHED'});
  checkTransfer(model,trace);
  trace.runId=stableHash({method:sets.method,model:sets.hash,trace,rows:compact});
  for(const row of compact)rows.push(row);
  traces.push(trace);
 }
 ensure(sets.hash===modelHash(model),'PROJECT_MODEL_CHANGED');
 const scope=verifyScope(model,rows,deep),summary=summarizeRows(rows);
 const issues=[...ledger.issues,...sets.issues,...scopeIssues(model,coverage,traces)];
 const id=stableHash({modelHash:sets.hash,method:sets.method,ledger,scope,results:traces.map(t=>t.runId)});
 return {id,model,modelHash:sets.hash,method:sets.method,ledger,coverage,scope,summary,issues,traces,rows,
  ...(deep.size?{deepMembers:[...deep]}:{})};
}

export function verifyRevision(revision){
 const {model,modelHash:hash,id,method,ledger,scope,traces,rows}=revision;
 const declared=checkProjectInput(model);
 ensure(hash===modelHash(model)&&declared.length===traces.length,'PROJECT_REVISION_SOURCE');
 const expected=verifyScope(model,rows,new Set(revision.deepMembers));
 ensure(stableHash(expected)===stableHash(scope),'PROJECT_REVISION_SCOPE');
 const checks=new Map(declared.map(c=>[c.id,[]]));
 for(const row of rows)checks.get(row.comboId).push(row);
 for(const [i,record] of traces.entries()){
  const {runId,...trace}=record,c=declared[i];
  ensure(trace.id===c.id&&trace.factorHash===factorHash(c)&&
   factorHash({...c,factors:trace.factors,type:trace.type})===factorHash(c),'PROJECT_COMBO_LINK',trace.id);
  checkTransfer(model,trace);
  ensure(stableHash({method,model:hash,trace,rows:checks.get(trace.id)})===runId,'PROJECT_RESULT_LINK',trace.id);
 }
 ensure(id===stableHash({modelHash:hash,method,ledger,scope,results:traces.map(t=>t.runId)})&&
  stableHash(revision.summary)===stableHash(summarizeRows(rows)),'PROJECT_REVISION_RESULT');
 return revision;
}
