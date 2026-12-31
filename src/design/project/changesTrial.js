import {stableHash} from '../../core/stableHash.js';
import {validateModel} from '../../core/validation.js';
import {resolveSectionRecord} from '../../materials/registry.js';
import {retainReinforcementSections} from '../../modeling/reinforcementSections.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {stageDesignInputCommand} from '../../modeling/designInputCommands.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {rebindDifferentialPeerCommands} from '../foundation/differentialDependencies.js';
import {evaluateJointHookAnchorage} from '../connection/jointHookAnchorage.js';
import {evaluateJointCongestion} from '../connection/jointCongestion.js';
import {evaluateFootingSpacing} from '../foundation/footingSpacing.js';
import {kdsBarSpacing} from '../rc/kdsSpacing.js';
import {cageCommands,unsupportedInteriorContact} from './changesCage.js';
import {linkJoints} from './changesLinks.js';
import {linkFootings} from './changesFooting.js';
import {byMember,coordinates,issue,projectChangeTargets,projectFoundationTargets,requireChange} from './changesInput.js';

const counts=role=>role==='column'?['yCount','zCount']:['topCount','bottomCount'];
const own=(o,k)=>Object.hasOwn(o,k);
const subset=(o,keys)=>Object.fromEntries(keys.filter(k=>own(o,k)).map(k=>[k,o[k]]));
const match=(a,b)=>stableHash(a)===stableHash(b);

export function memberEdit(t,entry) {
  const fields=['B','H','barSize','sideBarSize',...counts(t.role)];
  requireChange(Object.keys(entry).every(k=>['memberId','reason',...fields].includes(k)),
    'PROJECT_MEMBER_EDIT_FIELDS',t.memberId);
  const edit=subset(entry,fields);
  for(const [k,x] of Object.entries(edit)) {
    if(['B','H'].includes(k))requireChange(Number.isFinite(x)&&x>=50&&x<=3000,
      'SECTION_CANDIDATE_DIMENSIONS_INVALID',t.memberId);
    else if(k==='barSize')requireChange((t.barSizeEditable||t.separateMainEditable&&own(edit,'sideBarSize'))&&t.barSizes.includes(x),
      'PROJECT_BAR_PRODUCT_MAPPING_REQUIRED',t.memberId);
    else if(k==='sideBarSize')requireChange(t.sideBarSizeEditable&&t.sideBarSizes.includes(x),
      'PROJECT_SIDE_PRODUCT_MAPPING_REQUIRED',t.memberId);
    else requireChange(Number.isInteger(x)&&x>=2&&x<=30,'PROJECT_FACE_COUNT_INVALID',t.memberId);
  }
  requireChange(fields.some(k=>own(edit,k)&&(k==='barSize'?t.barSize??t.mainBarSize:t[k])!==edit[k]),'PROJECT_NO_CHANGE',t.memberId);
  const next={...t,...edit};
  if(own(edit,'barSize')&&t.sideBarSize&&edit.barSize!==t.barSize&&!own(edit,'sideBarSize'))
    next.sideBarSize=edit.barSize;
  return next;
}

function parse(model,changes,prior) {
  const changed=new Map(),feet=new Map(),reasons=new Map();
  const footings=new Map(projectFoundationTargets(model).map(f=>[f.foundationId,f]));
  for(const e of changes) {
    requireChange(e&&typeof e==='object'&&!Array.isArray(e)&&
      (own(e,'memberId')!==own(e,'foundationId')),'PROJECT_EDIT_TARGET_REQUIRED');
    requireChange(!own(e,'reason')||typeof e.reason==='string'&&e.reason.trim()&&e.reason.length<=500,
      'PROJECT_CHANGE_REASON_INVALID',e.memberId);
    if(own(e,'memberId')) {
      const t=prior.get(e.memberId);
      requireChange(t,'PROJECT_MEMBER_UNKNOWN',e.memberId);
      requireChange(t.eligible,t.reason,e.memberId);
      requireChange(!changed.has(e.memberId),'PROJECT_EDIT_DUPLICATE',e.memberId);
      changed.set(e.memberId,memberEdit(t,e));
      reasons.set(e.memberId,e.reason??'설계자가 지정한 단면·주근 변경');
    } else {
      const f=footings.get(e.foundationId);
      requireChange(f,'PROJECT_FOOTING_UNKNOWN',null,e.foundationId);
      requireChange(f.eligible,f.reason,f.nodeId,f.foundationId);
      requireChange(Object.keys(e).every(k=>['foundationId','reason','bottomSpacingB','bottomSpacingL'].includes(k)),
        'PROJECT_FOOTING_EDIT_FIELDS',f.nodeId,f.foundationId);
      requireChange(!feet.has(e.foundationId),'PROJECT_EDIT_DUPLICATE',f.nodeId,f.foundationId);
      feet.set(e.foundationId,e);
    }
  }
  return {changed,feet,reasons};
}

// Identical source sections with the same requested sizes share a new
// record. The existing section and every unselected assignment are retained.
export function frameCommands(model,prior,changed) {
  const commands=[],members=new Map(model.members.map(m=>[m.id,m]));
  const groups=new Map(),rows=latestDetails(model,'reinforcement');
  for(const [id,next] of changed) {
    const old=prior.get(id),member=members.get(id);
    if(old.B!==next.B||old.H!==next.H) {
      const dims={B:next.B,H:next.H};
      const key=stableHash([member.secId,dims]);
      if(!groups.has(key))groups.set(key,{dims,memberIds:[]});
      groups.get(key).memberIds.push(id);
    }
    commands.push(...cageCommands(model,byMember(rows,id),old,next));
  }
  const assignments=[];
  for(const [key,{dims,memberIds}] of groups) {
    const prefix='Project-RC-'+key.slice(0,20);
    let id=prefix;
    for(let step=1;resolveSectionRecord(model,id);step++)id=prefix+'-'+step;
    assignments.push({type:'section-record',id,version:1,name:'RC '+dims.B+'×'+dims.H,
      shape:'RECT',dimensionUnit:'mm',...dims,sourceNote:'프로젝트 단면 변경 검토안. 건축 한계와 상세 검토 필요.'},
      {type:'member-assignment',memberIds,secId:id+'@1'});
  }
  return [...assignments,...commands];
}

export function stageTrial(model,commands,screen=false) {
  // A screen writes only fresh member assignments, section records and
  // reinforcement/splice versions. The returned project is always a deep copy.
  const copy=screen?{...model,members:model.members.map(m=>({...m})),sections:[...model.sections],
    designDetails:{...model.designDetails,reinforcement:[...model.designDetails.reinforcement],
      splices:[...(model.designDetails.splices??[])]}}:structuredClone(model);
  for(const c of commands)stageDesignInputCommand(copy,c,{},[]);
  return copy;
}

function regionSummary(d) {
  return {id:d.id,version:d.version,start:d.start,end:d.end,count:d.bars.length,
    areaMm2:d.bars.reduce((sum,b)=>sum+b.area*1e6,0),barHash:stableHash(d.bars),
    crossTieCount:d.crossTieBarPairs?.length??0};
}
function frameSummary(model,rows,t) {
  const sectionId=model.members.find(m=>m.id===t.memberId).secId;
  return {...subset(t,['B','H','sideBarSize',...counts(t.role)]),barSize:t.barSize??t.mainBarSize??null,sectionId,regions:byMember(rows,t.memberId).map(regionSummary)};
}

const channels={'reinforcement-record':'reinforcement','splice-record':'splices',
  'foundation-record':'foundations','connection-record':'connections'};
const picks={
  'reinforcement-record':['anchorageStartCriticalX','anchorageEndCriticalX','startExtension','endExtension'],
  'splice-record':['reinforcementId','barIndices','offsetY','offsetZ','start','end'],
  'connection-record':['jointWidth','jointDepth','jointPanelHeight','tieSpacing','jointFirstStart','jointFirstEnd',
    'jointCrossTieBarPairs','jointCrossTiePlaneOffsets','jointCrossTieHookSides'],
  'foundation-record':['columnWidth','columnDepth','topSpacingB','topSpacingL','bottomSpacingB','bottomSpacingL',
    'differentialPeerIds']
};

function journalFor(model,copy,ctx,commands) {
  const {prior,changed,feet,reasons}=ctx;
  const records={},journal=[];
  for(const [type,key] of Object.entries(channels))records[type]=new Map(latestDetails(model,key).map(d=>[d.id,d]));
  const a=[...records['reinforcement-record'].values()],b=latestDetails(copy,'reinforcement');
  const actual=new Map(projectChangeTargets(copy).map(t=>[t.memberId,t]));
  for(const id of changed.keys())journal.push({kind:'member',memberId:id,reason:reasons.get(id),
    before:frameSummary(model,a,prior.get(id)),after:frameSummary(copy,b,actual.get(id))});
  for(const c of commands) {
    if(!own(channels,c.type))continue;
    const original=practicalCommandFromRecord(c.type,records[c.type].get(c.id));
    const before=subset(original,picks[c.type]),after=subset(c,picks[c.type]);
    if(c.type==='reinforcement-record'&&match(before,after))continue;
    const kind=c.type==='reinforcement-record'?'anchorage':c.type.split('-')[0];
    const fields=Object.keys({...before,...after}).filter(k=>!match(before[k]??null,after[k]??null));
    const why={anchorage:'접합 부재의 치수에 맞춰 정착 검토 위치와 연장 길이를 조정',
      splice:'구간별 주근 개정에 맞춰 이음의 배근 참조와 대상 번호를 갱신',
      connection:'부재 단면과 기둥 주근에 맞춰 접합부 치수 또는 횡구속을 갱신',
      foundation:[fields.some(k=>k.startsWith('column'))?'기둥 치수 연동':'',
        fields.some(k=>k.startsWith('topSpacing'))?'기둥 주근 교차부의 상부근 간격 조정':'',
        feet.has(c.id)?feet.get(c.id).reason??'설계자가 지정한 하부근 간격':'',
        fields.includes('differentialPeerIds')?'부등침하 상대 기초의 개정 갱신':''].filter(Boolean).join(' · ')};
    journal.push({kind,memberId:c.memberId??c.columnMemberId??c.nodeId,detailId:c.id,
      before:{version:original.version,...before},after:{version:c.version,...after},reason:why[kind],fields});
  }
  return journal;
}

function screenSpacing(copy,changed,commands,issues) {
  const rows=latestDetails(copy,'reinforcement');
  for(const [memberId,t] of changed)for(const d of byMember(rows,memberId)) {
    if(t.role==='beam'&&unsupportedInteriorContact(d,t))issues.push(issue('PROJECT_HOOP_FACE_REVIEW',memberId,
      '추가 주근과 후프 직선부의 접촉을 확인할 수 없습니다. 주근 호칭 변경 또는 별도 상세를 검토하세요.',d.id));
    const result=kdsBarSpacing({...coordinates(t),bars:d.bars,role:d.memberRole,aggregate:d.aggregateMaxSize,
      barLayerGroups:d.barLayerGroups});
    if(result.status!=='OK')issues.push(issue(result.reason,memberId,'주근의 순간격과 층 배치를 다시 확인해야 합니다.',d.id));
  }
  const selected=new Set(commands.filter(c=>c.type==='foundation-record').map(c=>c.id));
  for(const f of latestDetails(copy,'foundations'))if(selected.has(f.id)) {
    const result=evaluateFootingSpacing(f);
    if(result.status!=='OK')issues.push(issue(result.reason||'PROJECT_FOOTING_PITCH_REVIEW',
      f.columnMemberId??f.nodeId,'기초근의 순간격과 골재 크기를 확인해야 합니다.',f.id));
  }
}

function checkConnections(model,copy,commands,issues) {
  const selected=new Set(commands.filter(c=>c.type==='reinforcement-record').map(c=>c.memberId));
  const originals=new Map(latestDetails(model,'connections').map(j=>[j.id,j]));
  for(const j of latestDetails(copy,'connections')) {
    if(j.connectionType!=='rc-joint')continue;
    const id=j.memberIds.find(id=>selected.has(id));
    if(!id)continue;
    // A larger bar can fix the member strength but exceed the available
    // anchorage. Reject such automatic trials before ranking by quantities.
    const anchor=evaluateJointHookAnchorage(copy,j);
    if(anchor.status!=='OK'){
      const prior=evaluateJointHookAnchorage(model,originals.get(j.id));
      if(prior.status==='OK'||anchor.status==='NG'&&(prior.status!=='NG'||anchor.ratio>prior.ratio+1e-8))
        issues.push(issue('PROJECT_JOINT_ANCHORAGE_REVIEW',id,
          '주근 변경으로 접합부 정착 검토가 불리해졌습니다. 철근 굵기와 정착 길이를 확인하세요.',j.id));
    }
    if(j.jointCongestionMode!=='longitudinal-paths')continue;
    const updated=evaluateJointCongestion(copy,j);
    if(updated.status==='OK'||evaluateJointCongestion(model,originals.get(j.id)).status!=='OK')continue;
    issues.push(issue(updated.reason||'PROJECT_JOINT_PATHS_REVIEW',id,
      '기존에 충족한 접합부 철근 경로 검토에서 간섭 또는 미확인이 발생했습니다.',j.id));
  }
}

export function applyProjectChanges(model,changes) {
  requireChange(Array.isArray(changes)&&changes.length<=1000,'PROJECT_CHANGES_INVALID');
  const prior=new Map(projectChangeTargets(model).map(t=>[t.memberId,t]));
  const ctx=parse(model,changes,prior);
  const {changed,feet}=ctx,issues=[];
  const commands=frameCommands(model,prior,changed);
  linkJoints(model,prior,new Map([...prior,...changed]),changed,commands,issues);
  linkFootings(model,prior,changed,feet,commands,issues);
  const linked=rebindDifferentialPeerCommands(model,commands,{maxCommands:10000});
  const resized=new Set(linked.commands.filter(c=>c.type==='member-assignment').flatMap(c=>c.memberIds));
  if(resized.size){
    const source=validateModel(model);
    if(!source.ok)throw Object.assign(new Error('PROJECT_INVALID_MODEL'),
      {code:'PROJECT_INVALID_MODEL',details:source.errors.slice(0,5)});
  }
  const copy=stageTrial(model,linked.commands);
  if(resized.size)retainReinforcementSections(model,copy,resized);
  const validation=validateModel(copy);
  if(!validation.ok)throw Object.assign(new Error('PROJECT_CHANGED_MODEL_INVALID'),
    {code:'PROJECT_CHANGED_MODEL_INVALID',details:validation.errors.slice(0,5)});
  screenSpacing(copy,changed,linked.commands,issues);
  checkConnections(model,copy,linked.commands,issues);
  const journal=journalFor(model,copy,{prior,...ctx},linked.commands);
  return {model:copy,journal,issues,designTransferAllowed:false};
}
