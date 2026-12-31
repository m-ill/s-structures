import {stableHash} from '../../core/stableHash.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {checkIncomplete} from '../../metadata/checkCompleteness.js';
import {resolveFootingLoadLedger} from '../foundation/footingLoadLedger.js';
import {footingContact} from '../foundation/providedFooting.js';
import {groundReviewScope} from '../foundation/groundReview.js';
import {requireProject as ensure,finite,select,support} from './contract.js';
import {sameVector,reactionOf,axes} from './balance.js';

const reference=r=>r.id+'@'+r.version;
const numeric=(o,key)=>finite(o[key]);
const simple=r=>Object.fromEntries(Object.entries(r??{}).filter(([,v])=>
 typeof v==='string'||typeof v==='boolean'||Number.isFinite(v)));
function compact(r){
 const c={...select(r,'entityId category comboId checkId status detailId detailVersion methodReviewRequired governingCriterion'),
  reason:r.reason??null,ratio:numeric(r,'ratio'),incomplete:checkIncomplete(r),codeStatus:r.codeBasis?.status??null};
 if(r.status==='N_A')return c;
 if(r.ratio!=null&&c.ratio==null){c.incomplete=true;c.reason??='NONFINITE_UTILIZATION';}
 const u=r.concurrentDemand;
 c.x=finite(u?.x??r.x??r.location?.x??r.governing?.x);
 c.side=u?.side??r.side??null;
 for(const k of ['demand','capacity','phi','effectiveDepth','steelArea','minStrain','tensionStrain','minimumTensionStrain',
  'Mcr','requiredCapacity','providedMm','requiredMm','maximumSpacing','spacing','signedMoment','axialCapKN','shearRatio','extensionRatio'])
  if(Number.isFinite(r[k]))c[k]=r[k];
 for(const k of ['axis','unit','end','face','kind','method','mechanicsStatus'])if(typeof r[k]==='string')c[k]=r[k];
 if(u?.memberId)c.concurrentDemand={...select(u,'memberId comboId station x side N Vy Vz T My Mz axes signConvention recoveryBasis'),
  ...(u.stability?{stability:{rawDemand:u.stability.rawDemand}}:{})};
 if(r.sectionDemand)c.sectionDemand=select(r.sectionDemand,'N My Mz');
 if(r.incompleteReasons?.length)c.incompleteReasons=r.incompleteReasons;
 if(r.requiredInputFields?.length)c.fields=r.requiredInputFields;
 if(r.missingCheckIds?.length)c.missing=r.missingCheckIds;
 if(r.failedCheckIds?.length)c.failed=r.failedCheckIds;
 if(r.specialFrame?.checks)c.special=r.specialFrame.checks.map(simple);
 if(r.axisChecks?.length)c.axisChecks=r.axisChecks.map(simple);
 if(Array.isArray(r.axes)||r.axesChecks)c.axes=(r.axesChecks||r.axes).map(simple);
 if(r.momentComparison?.axes)c.moments=Object.entries(r.momentComparison.axes).map(([axis,a])=>({
  axis,...select(a,'zeroReferenceExceedance maximumFiniteRatio exceedanceCount'),governing:simple(a.governing)}));
 return c;
}

// A stability magnification may change My/Mz. Preserve the original tuple as
// well. Additional splice boundary stations are supplied by the evaluator.
function checkStation(r,tuples){
 const d=r.concurrentDemand;
 if(!d?.memberId||r.category!=='concrete')return;
 const at=tuples.get(r.entityId)?.[d.station];
 ensure(at&&at.memberId===d.memberId&&at.comboId===d.comboId&&r.comboId===d.comboId&&
  at.x===d.x&&at.side===d.side,'PROJECT_STATION_LINK',[r.entityId,r.comboId,d.station]);
 const raw={...d,...d.stability?.rawDemand};
 sameVector(axes.map(k=>raw[k]),axes.map(k=>at[k]),[r.entityId,r.comboId,d.station]);
 if(r.checkId==='rc-section-strength'&&r.sectionDemand){
  const {N,My,Mz}=r.sectionDemand;
  ensure([N,My,Mz].every(Number.isFinite)&&N===d.N&&My===d.My&&Mz===-d.Mz,'PROJECT_SECTION_SIGNS',r.entityId);
 }
}
function checkJoint(r,node){
 if(!Array.isArray(r.actions))return;
 const id=r.entityId;
 ensure(node&&r.actions.length===node.actions.length,'PROJECT_INCIDENT_MEMBERS',id);
 for(const {memberId,end,global} of node.actions){
  const a=r.actions.find(v=>v.memberId===memberId&&v.end===end);
  ensure(a,'PROJECT_INCIDENT_MEMBER',[id,memberId,end]);
  sameVector(a.global,global,id);
 }
 if(node.external){
  sameVector(r.externalAction,node.external,id);
  sameVector(r.constraintAction?.global,node.constraint,id);
  sameVector(r.residual,node.residual,id);
 }
}

function foundation(model,set,node,feet,checks){
 const id=node.nodeId,entityId='foundation:'+id,matching=feet.filter(f=>f.nodeId===id);
 const base={nodeId:id,entityId,comboId:set.combo.id,reaction:node.reaction};
 if(matching.length!==1)return {...base,reason:matching.length?'AMBIGUOUS_FOUNDATION_DETAILS':'MISSING_FOUNDATION_GEOMETRY'};
 const f=matching[0],g=model.designDetails?.ground?.find(r=>reference(r)===f.groundId);
 base.detail=reference(f);
 base.ground=f.groundId;
 const raw=set.reactions[id],ledger=resolveFootingLoadLedger(model,f,raw,set.combo);
 const contact=ledger.ok?footingContact({B:f.B,L:f.L,N:ledger.totalN,Mx:ledger.totalMx,My:ledger.totalMy}):null;
 const scope=g&&contact?.ok&&set.combo.type==='service'?groundReviewScope(f,g,set,{loadLedger:ledger,contact}):null;
 const hash=stableHash(ledger),qHash=stableHash(contact);
 for(const c of checks){
  if(c.reaction)sameVector(reactionOf(c.reaction),node.reaction,entityId);
  if(c.loadLedger)ensure(hash===stableHash(c.loadLedger),'PROJECT_LEDGER_LINK',entityId);
  if(c.contact)ensure(qHash===stableHash(c.contact),'PROJECT_CONTACT_LINK',entityId);
  if(c.scopeHash)ensure(scope===c.scopeHash,'PROJECT_GROUND_LINK',entityId);
 }
 return {...base,ledger,contact:contact?select(contact,'ok reason qmin qmax contact area effectiveArea'):null,scope,
  reason:!ledger.ok?ledger.reason:!contact?.ok?contact?.reason:!g?'GROUND_REFERENCE_REQUIRED':null};
}

export function collectEvidence(model,set,trace,evaluation){
 const points=new Map(trace.nodes.map(n=>[n.nodeId,n])),tuples=new Map(),byEntity=new Map();
 for(const d of evaluation.demands){
  if(!tuples.has(d.memberId))tuples.set(d.memberId,[]);
  tuples.get(d.memberId).push(d);
 }
 const rows=[];
 for(const r of evaluation.checks){
  ensure(trace.id===r.comboId&&trace.id===set.combo.id,'PROJECT_MIXED_COMBINATION',r.entityId);
  checkStation(r,tuples);
  if(r.checkId==='joint-equilibrium')checkJoint(r,points.get(r.entityId.slice(6)));
  if(r.category==='foundation'){
   if(!byEntity.has(r.entityId))byEntity.set(r.entityId,[]);
   byEntity.get(r.entityId).push(r);
  }
  rows.push(compact(r));
 }
 const feet=latestDetails(model,'foundations');
 trace.foundations=model.nodes.filter(support).map(n=>
  foundation(model,set,points.get(n.id),feet,byEntity.get('foundation:'+n.id)||[]));
 return rows;
}
