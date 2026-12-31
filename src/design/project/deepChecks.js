import {sectionOf} from '../../core/catalogs.js';
import {stableHash} from '../../core/stableHash.js';
import {buildFixedDofs} from '../../solver/domain/supportConstraints.js';
import {createSelfWeightLoads} from '../../solver/linear3dPost.js';
import {collectMemberSpanLoads} from '../../solver/memberForceField.js';
import {frameInventory} from '../engine/frameInput.js';
import {frameDemands} from '../engine/frameActions.js';
import {validDeepBeam} from '../engine/deepInput.js';
import {deepCases} from '../engine/deepActions.js';
import {designInput,DESIGN_VERSION} from '../engine/input.js';
import {createLayout} from '../engine/layout.js';
import {geometryHash,reviewRequest} from '../engine/stored.js';
import {evaluateSection} from '../engine/section.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';
import {factorHash,requireProject as ensure,select,support} from './contract.js';

export const deepCriteria=Object.freeze(['rc-deep-shear','rc-deep-lateral-stability','rc-deep-web-anchorage']);
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));

// A development station alone need not be a support face. Use it only when
// it coincides with the section of the recorded, incident supporting member.
// Stations in a partial reinforcement region are local to that region.
function supportInset(m,end,details,joints,frame,nodes){
 const id=end?m.n2:m.n1,regions=reinforcementRegionsAt(details,end);
 if(regions.length!==1)return null;
 const d=regions[0],run=m.length*(d.end-d.start);
 const x=end?d.anchorageEndCriticalX:d.anchorageStartCriticalX,inset=end?run-x:x;
 if(!Number.isFinite(x)||inset<0||inset>run/2)return null;
 const matches=joints.filter(j=>j.nodeId===id&&j.memberIds?.includes(m.id));
 if(!matches.length&&near(inset,0)&&support(nodes.get(id)))return 0;
 if(matches.length!==1)return null;
 const j=matches[0],column=frame.get(j.columnMemberId);
 if(column?.kind!=='column'||!j.memberIds.includes(column.id)||![column.n1,column.n2].includes(id))return null;
 const half=other=>{
  if(!other||![other.n1,other.n2].includes(id))return null;
  const aligned=k=>near(Math.abs(m.localAxes.x.reduce((s,v,i)=>s+v*other.localAxes[k][i],0)),1);
  return aligned('y')?other.h/2000:aligned('z')?other.b/2000:null;
 };
 if(m.kind==='beam')return near(inset,half(column))?inset:null;
 if(!near(j.jointPanelHeight,2*inset))return null;
 return j.memberIds.map(k=>frame.get(k)).some(b=>b?.kind==='beam'&&near(inset,half(b)))?inset:null;
}

// The practical evaluator receives the centreline length by default. A
// shorter verified clear span can invalidate an ordinary shear pass, but it
// cannot supply a strut-and-tie model, a load shape or any positive verdict.
export function ordinaryShearGuard(model,seedRequest){
 const stored=model.meta?.sstructuresDesignAssumptions?.members??[],lengths=new Map();
 for(const group of [stored,reviewRequest(model).members??[],seedRequest?.members??[]]){
  ensure(Array.isArray(group),'DESIGN_MEMBERS_REQUIRED');
  for(const r of group)if(r&&Object.hasOwn(r,'clearLength')){
   ensure(Number.isFinite(r.clearLength)&&r.clearLength>=.01,'DESIGN_CLEAR_LENGTH',r.id);
   ensure(!lengths.has(r.id)||near(lengths.get(r.id),r.clearLength),'PROJECT_DEEP_BOUNDARY_CONFLICT',r.id);
   lengths.set(r.id,r.clearLength);
  }
 }
 const details=latestDetails(model,'reinforcement'),joints=latestDetails(model,'connections').filter(j=>j.connectionType==='rc-joint');
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const frame=new Map(),blocks=new Map(),spans=new Map(),targets=new Set([...lengths.keys(),...details.map(d=>d.memberId),
  ...joints.flatMap(j=>j.memberIds??[])]);
 // Isolate the geometry adapter. An unrelated inclined member, steel section
 // or unsupported local offset cannot invalidate checks on the other members.
 for(const member of model.members){
  const {id,n1,n2}=member;
  if(!targets.has(id))continue;
  try{
   const [row]=frameInventory({...model,members:[member],nodes:[nodes.get(n1),nodes.get(n2)]}).members;
   if(row)frame.set(id,row);
  }catch(e){
   if(!['FRAME_AXES_INVALID','FRAME_UNITS_INVALID'].includes(e.code))throw e;
  }
  if(!frame.has(id)&&lengths.has(id))blocks.set(id,{axes:['y','z'],reason:'KDS_SHEAR_CLEAR_LENGTH_REQUIRED'});
 }
 for(const id of lengths.keys())ensure(frame.has(id)||blocks.has(id),'DESIGN_UNKNOWN_MEMBER',id);
 for(const [id,m] of frame){
  const bars=details.filter(d=>d.memberId===id);
  const [a,b]=[0,1].map(end=>supportInset(m,end,bars,joints,frame,nodes));
  // One known face can bound the span but cannot establish its length.
  const upper=m.length-(a??0)-(b??0),declared=lengths.get(id);
  const exact=a!=null&&b!=null,clear=declared??(exact?upper:null);
  if(m.kind==='beam')spans.set(id,{a,b,m});
  if(clear==null&&a==null&&b==null&&m.kind!=='beam')continue;
  const saved=stored.find(r=>r.id===id&&r.clearLength!==undefined);
  const stale=saved&&saved.geometry!==geometryHash(m);
  if(!stale&&declared!=null)ensure(declared<=m.length+1e-9,'DESIGN_CLEAR_LENGTH',id);
  const conflict=declared!=null&&(declared>upper+1e-9||exact&&!near(upper,declared));
  const reason=stale?'DESIGN_ASSUMPTIONS_CHANGED':conflict?'PROJECT_DEEP_BOUNDARY_CONFLICT':
   (clear??upper)<=0?'KDS_SHEAR_CLEAR_LENGTH_REQUIRED':null;
  const axes=['y','z'].filter(k=>reason||(clear??upper)*1000<=4*(k==='y'?m.h:m.b)+1e-9);
  if(axes.length)blocks.set(id,{axes,reason:clear==null?'KDS_SHEAR_CLEAR_LENGTH_REQUIRED':reason,
   ...(!reason&&clear!=null?{clearMm:clear*1000}:{})});
 }
 return (rows,set)=>{
  const local=new Map();
  // KDS 14 20 20 §4.2.4 also calls for checking the local zone of
  // concentrated loading near a bearing. This geometry screen alone
  // cannot establish the bearing faces, strut or bearing strength.
  if(set?.combo?.type==='strength')for(const [id,{a,b,m}] of spans){
   const forces=set.memberResults[id]?.forceRecoveryInput?.spanLoads??[];
   for(const t of forces){
    if(t.type!=='point'||!Number.isFinite(t.a))continue;
    for(const [k,i,h] of [['y',1,m.h],['z',2,m.b]]){
     if(!(Math.abs(t.q?.[i])>1e-10))continue;
     const left=t.a-(a??0),right=m.length-t.a-(b??0);
     if(Math.min(left,right)*1000>2*h+1e-9)continue;
     if(!local.has(id))local.set(id,new Set());
     local.get(id).add(k);
    }
   }
  }
  for(const [i,r] of rows.entries()){
   const block=blocks.get(r.entityId),region=local.get(r.entityId);
   const beam=spans.has(r.entityId);
   const zone=beam&&r.checkId==='rc-section-strength'&&block;
   const point=region&&(r.checkId==='rc-section-strength'||[...region].some(k=>r.checkId==='rc-shear-'+k));
   if((zone||point)&&['NG','OK'].includes(r.status)){
    // Keep the ordinary-section result visible, including an adverse ratio.
    // A local D-region is additional to ordinary checks along the member.
    r.methodReviewRequired=true;
    r.reason??=zone?(block.reason??'DEEP_FLEXURAL_PATH_REVIEW'):'DEEP_POINT_ZONE_REVIEW';
    if(zone&&block.clearMm!=null)r.clearMm=block.clearMm;
   }
   if(region&&r.checkId==='rc-code-compliance'&&r.status==='OK'){
    rows[i]={...select(r,'category entityId comboId checkId'),status:'NOT_CHECKED',ratio:null,incomplete:true,
     reason:'DEEP_POINT_ZONE_REVIEW',codeStatus:'NOT_ESTABLISHED'};
    continue;
   }
   if(!block||r.category!=='concrete'||r.status!=='OK')continue;
   const aggregate=r.checkId==='rc-code-compliance';
   if(!aggregate&&!block.axes.some(k=>r.checkId==='rc-shear-'+k))continue;
   rows[i]={...select(r,'category entityId comboId checkId detailId detailVersion'),...select(block,'clearMm'),
    status:'NOT_CHECKED',ratio:null,incomplete:true,codeStatus:'NOT_ESTABLISHED',
    reason:block.reason??(aggregate?'DEEP_STABILITY_AND_DETAIL':'DEEP_MEMBER_REQUIRES_SEPARATE_RULE')};
  }
 };
}

// A rule declares bearing geometry and loading form, never design forces.
// Recover provided bars through the same strict read-only path as a saved book.
function declarations(model,request){
 const rules=new Map();
 for(const source of [reviewRequest(model),request]){
  const members=source?.members??[],seen=new Set();
  ensure(Array.isArray(members),'DESIGN_MEMBERS_REQUIRED');
  for(const rule of members){
   if(!rule||!Object.hasOwn(rule,'deepBeam'))continue;
   const {id,deepBeam,clearLength}=rule;
   ensure(validDeepBeam(deepBeam)&&!seen.has(id),'DESIGN_DEEP_INVALID',id);
   ensure(['schedule','actionScope','demands'].every(k=>!Object.hasOwn(source,k)&&
    !Object.hasOwn(request??{},k)&&!Object.hasOwn(rule,k)),
    'PROJECT_DEEP_EXTERNAL_ACTIONS',id);
   const old=rules.get(id);
   ensure(!old||stableHash(old.deepBeam)===stableHash(deepBeam)&&
    (old.clearLength==null||clearLength==null||near(clearLength,old.clearLength)),'PROJECT_DEEP_BOUNDARY_CONFLICT',id);
   const tolerance=rule.seed?.tolerance??source.seed?.tolerance;
   rules.set(id,{...old,...select(rule,'id deepBeam clearLength'),...(tolerance!=null?{seed:{tolerance}}:{})});
   seen.add(id);
  }
 }
 return rules;
}
export function deepMemberIds(model,seedRequest){
 const ids=new Set(declarations(model,seedRequest).keys());
 if(ids.size){
  const targets=model.members.filter(m=>ids.has(m.id));
  ensure(targets.length===ids.size,'DESIGN_UNKNOWN_MEMBER');
  const {members,steelMembers}=frameInventory({...model,members:targets});
  ensure(!steelMembers.length&&members.every(m=>m.kind==='beam'),'DESIGN_DEEP_MEMBER');
 }
 return ids;
}

function supportIssue(model,m,set,rule,cuts,axes){
 const {axis,load}=rule.deepBeam,cant=load==='cantilever-uniform',dir=axes[axis];
 const rot=axes[axis==='y'?'z':'y'],key=axis==='y'?'Vy':'Vz';
 for(const [index,id]of [m.n1,m.n2].entries()){
  const node=model.nodes.find(n=>n.id===id),fixed=buildFixedDofs([node]);
  const components=(axis,f)=>axis.every((v,i)=>Math.abs(v)<1e-10||f(i));
  const released=m.releases?.[index?'j':'i']==='pin';
  if(cant&&index){
   if(fixed.size||node.support&&node.support!=='free'||model.members.some(a=>a.id!==m.id&&(a.n1===id||a.n2===id)))
    return 'DEEP_SUPPORT_CONSTRAINT_REQUIRED';
   continue;
  }
  if(!components(dir,i=>fixed.has(i))||(cant?released||!components(rot,i=>fixed.has(i+3)):
    !released&&!components(rot,i=>!fixed.has(i+3))))return 'DEEP_SUPPORT_CONSTRAINT_REQUIRED';
  const reaction=set.reactions?.[id];
  const force=dir.reduce((s,v,i)=>s+v*reaction?.[['rx','ry','rz'][i]],0);
  if(!near(force,index?cuts.at(-1)[key]:-cuts[0][key]))return 'DEEP_REACTION_PATH_REQUIRED';
 }
 return null;
}

// Reject a detached result even if its combination happens to have the same name.
// Reconstruct the local loads from the current revision, including native weight.
function sourceIssue(model,member,combo,result){
 const raw=result?.forceRecoveryInput;
 if(!result?.stationEndClosure?.qualified||!Array.isArray(raw?.spanLoads))return 'FRAME_RECOVERY_INCOMPLETE';
 const all=model.analysisSettings.includeSelfWeight?[...model.loads,...createSelfWeightLoads(model)]:model.loads;
 const loads=[];
 for(const l of all){
  const k=combo.factors[l.case];
  if(!k||l.member!==member.id)continue;
  if(l.type==='udl'&&(l.from??0)===0&&(l.to??1)===1)loads.push({...l,w:k*l.w});
  else if(l.type==='point'&&Number.isFinite(l.t)&&(l.at??l.t)===l.t)loads.push({...l,P:k*l.P});
  else return 'DEEP_LOAD_SHAPE_REQUIRED';
 }
 const expected=collectMemberSpanLoads(member.id,loads,result.ax);
 const signature=rows=>rows.map(l=>stableHash(l)).sort().join('|');
 ensure(!expected.issues.length&&signature(expected)===signature(raw.spanLoads),
  'PROJECT_DEEP_LOAD_MISMATCH',member.id);
 return null;
}

function evaluate(model,member,set,combo,rule,meta){
 const id=member.id,host=model.members.find(m=>m.id===id);
 const configured=model.loadCombinations.find(c=>c.id===combo.id&&c.enabled!==false);
 const result=set?.memberResults?.[id];
 ensure(host&&stableHash(host)===stableHash(member)&&configured&&factorHash(configured)===factorHash(combo)&&
  set?.ok&&!set.isEnvelope&&set.combo&&factorHash(set.combo)===factorHash(combo)&&
  set.summary?.equilibriumOk&&!set.summary.designBlocked&&!set.failedComponents?.length&&
  !set.unstableMembers?.size&&!set.solver?.suspectedMechanismDofs?.length&&result&&!result.loadRecoveryIssues?.length,
  'PROJECT_DEEP_RESULT_MISMATCH',id);
 const frame=frameInventory({...model,members:[host]}),row=frame.members[0];
 if(row?.kind!=='beam')return {reason:frame.excluded[0]?.reason??'DESIGN_DEEP_MEMBER'};
 const axis=rule.deepBeam.axis;
 const height=axis==='y'?row.h:row.b;
 const clearMm=row.length*1000-(rule.deepBeam.load==='cantilever-uniform'?0:rule.deepBeam.supportMm);
 Object.assign(meta,{axis,clearMm,trigger:clearMm<=4*height+1e-9?'clear-span':null});
 const absent=reason=>({...meta,reason});
 const source=sourceIssue(model,host,combo,result);
 if(source)return absent(source);
 const section=sectionOf(model,host.secId);
 ensure(['x','y','z'].every(k=>row.localAxes[k].every((v,i)=>near(v,result.ax?.[k]?.[i])))&&
  ['A','Zy','Zz'].every(k=>near(section[k],result.check?.inputs?.[k])),
  'PROJECT_DEEP_RESULT_MISMATCH',id);
 const cuts=frameDemands(row,result,combo.id,combo.type,model);
 const issue=supportIssue(model,host,set,rule,cuts,row.localAxes);
 if(issue)return absent(issue);
 const details=model.designDetails?.reinforcement?.filter(t=>t.memberId===id)??[];
 if(details.length!==1||details[0].memberRole!=='flexural-member')return absent('DEEP_PROVIDED_CAGE_REQUIRED');
 const input=designInput({version:DESIGN_VERSION,model,members:[rule],settings:{mode:'evaluate'}});
 const spec=createLayout(model,frame,input).specs[0];
 if(spec.basis!=='provided')return absent('DEEP_PROVIDED_CAGE_REQUIRED');
 if(rule.seed&&spec.tolerance!==rule.seed.tolerance)return absent('DEEP_TOLERANCE_CONFLICT');
 meta.toleranceMm=spec.tolerance;
 const entry=deepCases(spec,cuts).cases.find(c=>c.declared&&c.axis===axis);
 if(!entry)return absent('DEEP_REGION_NOT_ESTABLISHED');
 meta.trigger=entry.trigger;
 if(!entry.model.sides||entry.model.source!=='solver-loads')return absent(entry.model.reason??'DEEP_LOAD_PATH_REQUIRED');
 const key=entry.trigger==='clear-span'?'rc-shear-'+axis:'rc-deep-zone-'+axis;
 const book=evaluateSection(spec,cuts),check=book.checks.find(c=>c.id===key);
 const w=check?.deepBeam;
 if(!w?.stm||w.source!=='solver-loads')return absent(check?.reason??book.reason??'DEEP_NODE_GEOMETRY_REQUIRED');
 const at=check.at;
 ensure(at?.comboId===combo.id&&cuts.some(c=>c.x===at.x&&c.side===at.side&&
  ['N','Vy','Vz','T','My','Mz'].every(k=>near(at[k],c[k]))),'PROJECT_DEEP_RESULT_MISMATCH',id);
 const incompleteReasons=[...new Set([...w.unresolved,...book.problems.filter(p=>p.id===key&&p.status==='NOT_CHECKED').map(p=>p.reason)])];
 return {...meta,detailId:details[0].id,detailVersion:details[0].version,
  ...select(check,'status reason ratio demand capacity unit forceDemand forceCapacity forceRatio forceUnit phi effectiveDepth'),
  ...select(at,'x side state'),concurrentDemand:{memberId:id,...at,axes:'member-local'},
  deepBeam:structuredClone(w),methodReviewRequired:true,incompleteReasons,
  incomplete:check.status==='NOT_CHECKED'||incompleteReasons.length>0};
}

export function deepChecks(model,member,set,combo,{seedRequest}={}){
 const id=member.id,rule=declarations(model,seedRequest).get(id);
 if(!rule)return [];
 const pending=(checkId,reason,status='NOT_CHECKED')=>({category:'concrete',entityId:id,comboId:combo.id,checkId,
  status,reason,ratio:null,incomplete:status==='NOT_CHECKED',codeStatus:'NOT_ESTABLISHED'});
 if(combo.type==='service')return deepCriteria.map(k=>pending(k,'CHECK_REQUIRES_STRENGTH_COMBINATION','N_A'));
 if(combo.type!=='strength')return deepCriteria.map(k=>pending(k,'COMBINATION_PURPOSE_REQUIRED'));
 const meta={axis:rule.deepBeam.axis};
 let shear;
 try{shear=evaluate(model,member,set,combo,rule,meta);}
 catch(e){
  if(!e.code||e.code.startsWith('PROJECT_')||e.code==='FRAME_FORCE_MISMATCH')throw e;
  shear={...meta,reason:e.code};
 }
 return [{...pending(deepCriteria[0],null),...shear},pending(deepCriteria[1],'DEEP_LATERAL_STABILITY_REQUIRED'),
  pending(deepCriteria[2],'DEEP_WEB_ANCHORAGE_REQUIRED')];
}

// Do not count an ordinary formula as a pass for an entire D-region.
// Retain adverse results; local D-regions still require ordinary span checks.
export function separateOrdinaryShear(rows,deepRows){
 for(const d of deepRows){
  if(d.checkId!==deepCriteria[0]||d.status==='N_A')continue;
  for(const [i,c]of rows.entries()){
   if(c.category!=='concrete'||c.entityId!==d.entityId||c.comboId!==d.comboId||c.status!=='OK')continue;
   if(c.checkId==='rc-section-strength'){
    c.methodReviewRequired=true;
    c.reason??='DEEP_FLEXURAL_PATH_REVIEW';
   }
   const aggregate=c.checkId==='rc-code-compliance';
   if(!aggregate&&(d.trigger!=='clear-span'||c.checkId!=='rc-shear-'+d.axis))continue;
   rows[i]={...select(c,'category entityId comboId checkId'),status:'NOT_CHECKED',ratio:null,incomplete:true,
    reason:aggregate?'DEEP_STABILITY_AND_DETAIL':'DEEP_MEMBER_REQUIRES_SEPARATE_RULE',codeStatus:'NOT_ESTABLISHED'};
  }
 }
 return rows;
}
