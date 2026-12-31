import {sectionSizeProposal} from '../../compute/product/sectionSizeProposal.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {objective,compareCost} from '../engine/score.js';
import {projectChangeTargets,requireChange,byMember,issue} from './changesInput.js';
import {connections} from './changesLinks.js';
import {footingSuggestions} from './changesFooting.js';
import {actionable,controlInputs,estimate,screenControls} from './changesScreen.js';
import {applyProjectChanges,frameCommands,memberEdit,stageTrial} from './changesTrial.js';

const countNG=rows=>rows.filter(r=>r.status==='NG').length;
const sameLayout=t=>[t.role,t.B,t.H,t.topCount,t.bottomCount,t.yCount,t.zCount,t.barSize??t.mainBarSize,t.sideBarSize].join('/');
const memberChange=(id,edit,reason)=>({memberId:id,...edit,reason});
const collect=checks=>checks.map(({memberId,checkId,status,ratio})=>({memberId,checkId,status,ratio}));
const worst=rows=>rows.reduce((r,c)=>Math.max(r,c.status==='NG'?c.ratio??0:0),0);
const rank=(checks,cost)=>[countNG(checks),worst(checks),...cost];
const ok=r=>r.status==='OK';

function recordsById(model,evidence) {
  requireChange(Array.isArray(evidence?.rows),'PROJECT_CHECK_ROWS_REQUIRED');
  const combos=new Set(model.loadCombinations.filter(c=>c.enabled!==false).map(c=>c.id));
  const map=new Map(),keys=new Set();
  for(const row of evidence.rows) {
    requireChange(row&&typeof row.entityId==='string'&&typeof row.checkId==='string'&&combos.has(row.comboId),
      'PROJECT_CHANGE_EVIDENCE_SCOPE',row?.entityId);
    const key=JSON.stringify([row.entityId,row.checkId,row.comboId]);
    requireChange(!keys.has(key),'PROJECT_CHANGE_DUPLICATE_EVIDENCE',row.entityId);
    keys.add(key);
    if(!map.has(row.entityId))map.set(row.entityId,[]);
    map.get(row.entityId).push(row);
  }
  return map;
}

function candidateEdits(model,t,source,repair) {
  const edits=[],isColumn=t.role==='column';
  const [a,b]=isColumn?['yCount','zCount']:['topCount','bottomCount'];
  const choices=[];
  for(const step of repair?[1,2,4]:[-1,-2]) {
    const left=t[a]+step,right=t[b]+step;
    if(left>=2&&right>=2)choices.push({[a]:left,[b]:right});
    if(left>=2)choices.push({[a]:left});
    if(right>=2)choices.push({[b]:right});
  }
  edits.push(...choices);
  if(t.barSizeEditable) {
    const sizes=t.barSizes.filter(v=>repair?v>t.barSize:v<t.barSize);
    if(!repair)sizes.reverse();
    for(const barSize of sizes.slice(0,2)){
      edits.push({barSize});
      if(repair&&!isColumn)for(const count of choices.slice(0,6))edits.push({barSize,...count});
    }
  }
  // Keep a homogeneous product schedule homogeneous in automatic trials.
  // A mixed cage may retain its primary bars and revise the side product.
  if(t.sideBarSizeEditable&&t.barSize==null) {
    const sizes=t.sideBarSizes.filter(v=>repair?v>t.sideBarSize:v<t.sideBarSize);
    if(!repair)sizes.reverse();
    for(const sideBarSize of sizes.slice(0,2))edits.push({sideBarSize});
  }
  if(repair) {
    const originals=byMember(latestDetails(model,'reinforcement'),t.memberId)
      .map(r=>practicalCommandFromRecord('reinforcement-record',r));
    const proposed=sectionSizeProposal(originals,source.filter(actionable),model);
    const dims=proposed.sectionCandidates??[];
    // Supplemental nearby sizes for spacing and composite repairs. A grid
    // is a search limit only. No strength follows from a size increment.
    const {B,H}=t;
    const sizes=[{B:B+25,H},{B,H:H+25},{B:B+25,H:H+25},...dims];
    const products=edits.filter(e=>(e.barSize||e.sideBarSize)&&Object.keys(e).length===1);
    for(const size of sizes) {
      if(size.B>3000||size.H>3000)continue;
      edits.push(size);
      for(const extra of [...choices.slice(0,3),...products])edits.push({...size,...extra});
    }
  }else {
    // Quantity search explores nearby rectangular sections as well as bars.
    // The existing section is always eligible. Check dimensions against the
    // same geometry, spacing, joint and anchorage constraints before solving.
    const {B,H}=t;
    const products=edits.filter(e=>e.barSize||e.sideBarSize);
    const paired=[{},...choices.slice(0,3),...products];
    for(const step of [25,50]){
      for(const size of [{B:B-step,H},{B,H:H-step},{B:B-step,H:H-step}]){
        if(size.B<50||size.H<50)continue;
        for(const extra of paired)edits.push({...size,...extra});
      }
    }
  }
  return edits;
}

function searchGroup(model,targets,links,records,ids,prices,lockSections) {
  const group=ids.map(id=>targets.get(id)),t=group[0];
  requireChange(group.every(m=>m.eligible&&sameLayout(m)===sameLayout(t)),
    'PROJECT_CONTINUOUS_SECTION_GROUP_REQUIRED',t.memberId);
  const checks=ids.flatMap(id=>records.get(id)??[]);
  const sources=checks.filter(actionable),repair=!!sources.length;
  requireChange(sources.every(r=>!r.incomplete),'PROJECT_INCOMPLETE_SOURCE_CHECK',t.memberId);
  const inputs=controlInputs(model,records,targets,links,ids);
  const baseline=screenControls(model,targets,inputs);
  requireChange(repair?countNG(baseline)>0:baseline.every(ok),'PROJECT_GOVERNING_CHECK_REQUIRED',t.memberId);
  for(const {id,reference} of inputs) {
    const actual=baseline.find(r=>r.memberId===id&&r.checkId==='rc-section-strength');
    requireChange(actual.status===reference.status&&Number.isFinite(reference.ratio)&&
      Number.isFinite(actual.ratio)&&Math.abs(actual.ratio-reference.ratio)<=1e-8*Math.max(1,reference.ratio),
      'PROJECT_SECTION_RESULT_STALE',id);
  }
  const basis=estimate(model,targets,inputs);
  const score=objective(prices?{goal:'cost',prices}:{goal:'balanced'},basis);
  const trials=[],errors=new Set();
  const source=ids.map(id=>records.get(id)??[]).find(rows=>rows.some(actionable))??checks;
  const variants=candidateEdits(model,t,source,repair).filter(e=>!lockSections||e.B==null&&e.H==null);
  for(const edit of variants) {
    try {
      const changed=new Map(group.map(item=>[item.memberId,memberEdit(item,{memberId:item.memberId,...edit})]));
      const commands=frameCommands(model,targets,changed);
      const proposed=stageTrial(model,commands,true);
      const quantity=estimate(proposed,changed,inputs);
      if(!repair&&compareCost(score(quantity),score(basis))>=0)continue;
      trials.push({edit,changed,commands:commands.length<=12?commands:null,quantity,cost:score(quantity)});
    } catch(error) {
      if(!error.code)throw error;
      errors.add(error.code);
    }
  }
  trials.sort((a,b)=>compareCost(a.cost,b.cost));
  const reference=inputs.map(i=>i.reference);
  const reason=repair?'원안의 지배 단면 초과에 대해 연결 배근을 유지하는 보완안':
    '원안 지배 단면 검토 후 단면·주근의 합산 물량 지표를 줄이는 비교안';
  let best=null,tried=0;
  // Visit candidates by quantity. Only if no complete screen exists,
  // revisit partial repairs that failed a cheap control before P–M.
  for(const trial of trials) {
    const partial=!!trial.partial;
    if(!partial)tried++;
    const changes=ids.map(id=>memberChange(id,trial.edit,reason));
    try {
      const proposed=stageTrial(model,trial.commands??frameCommands(model,targets,trial.changed),true);
      const after=screenControls(proposed,trial.changed,inputs,{completeOnly:!partial});
      if(!after) {
        if(repair&&!partial)trials.push({...trial,partial:true});
        continue;
      }
      // Reject a new or worse problem on *any* screened member. Actual
      // adoption has an independent, whole-project comparison after solving.
      if(after.length!==baseline.length||after.some((r,i)=>{
        const before=baseline[i];
        return r.checkId!==before.checkId||r.memberId!==before.memberId||
          !ok(r)&&(ok(before)||r.checkId==='rc-spacing'||before.ratio!==null&&
            (r.ratio===null||r.ratio>before.ratio+1e-9));
      }))continue;
      const grade=rank(after,trial.cost);
      if(repair&&compareCost(grade.slice(0,2),rank(baseline,[]))>=0)continue;
      if(best&&compareCost(grade,best.grade)>=0)continue;
      const review=applyProjectChanges(model,changes);
      if(review.issues.length){for(const i of review.issues)errors.add(i.code);continue;}
      best={changes,grade,after,quantity:trial.quantity};
      if(after.every(ok))break;
    } catch(error) {
      if(!error.code)throw error;
      errors.add(error.code);
    }
  }
  return {changes:best?.changes??[],review:{memberIds:ids,reference,variants:variants.length,tried,
    sourceChecks:[...new Set(sources.map(r=>r.checkId))],rejectedReasons:[...errors],
    before:collect(baseline),after:best?collect(best.after):null,basis,quantity:best?.quantity??null}};
}

function groups(targets,links,records,options,issues) {
  const selected=options.memberIds?new Set(options.memberIds):null;
  if(selected)requireChange(selected.size===options.memberIds.length&&[...selected].every(id=>targets.has(id)),
    'PROJECT_MEMBER_SET_INVALID');
  const visited=new Set(),out=[];
  for(const [id,t] of targets) {
    if(visited.has(id)||selected&&!selected.has(id))continue;
    const ids=links.group(id);
    for(const key of ids)visited.add(key);
    const rows=ids.flatMap(key=>records.get(key)??[]);
    const repair=rows.some(actionable);
    if(!repair&&(options.objective!=='economy'||rows.some(r=>r.status==='NG')))continue;
    if(!t.eligible||selected&&ids.some(key=>!selected.has(key))) {
      issues.push(issue(t.reason??'PROJECT_CONTINUOUS_GROUP_SELECTION_REQUIRED',id,
        '연결된 전체 부재를 선택하고 기존 상세의 편집 가능 여부를 확인해야 합니다.'));
      continue;
    }
    out.push({ids,repair,ratio:worst(rows.filter(actionable))});
  }
  return out.sort((a,b)=>Number(b.repair)-Number(a.repair)||b.ratio-a.ratio);
}

export function planProjectChanges(model,evidence,options={}) {
  const {objective:goal='repair',maxChanges=64,memberIds,prices}=options;
  requireChange(['repair','economy'].includes(goal)&&Number.isInteger(maxChanges)&&maxChanges>=1&&
    maxChanges<=1000&&(memberIds===undefined||Array.isArray(memberIds)&&memberIds.length>0),
    'PROJECT_CHANGE_OPTIONS_INVALID');
  if(prices!==undefined)requireChange(prices&&[prices.concrete,prices.rebar].every(v=>Number.isFinite(v)&&v>0),
    'PROJECT_PRICE_INPUT_REQUIRED');
  const records=recordsById(model,evidence),targets=new Map(projectChangeTargets(model).map(t=>[t.memberId,t]));
  const links=connections(model,targets),changes=[],issues=[],comparisons=[];
  if(!records.size)issues.push(issue('PROJECT_CHECK_ROWS_REQUIRED',null,
    '검토 결과가 비어 있어 자동 변경을 제안할 수 없습니다.'));
  if(targets.size&&[...targets.values()].every(t=>t.reason==='PROJECT_EXISTING_REINFORCEMENT_REQUIRED'))
    issues.push(issue('PROJECT_EXISTING_REINFORCEMENT_REQUIRED',null,
      '기존 주근 배치가 없어 단면·주근 최적화를 보류했습니다.'));
  let deferred=0;
  for(const {ids,repair} of groups(targets,links,records,options,issues)) {
    if(changes.length+ids.length>maxChanges){deferred+=ids.length;continue;}
    try {
      const result=searchGroup(model,targets,links,records,ids,prices&&{concrete:prices.concrete,rebar:prices.rebar,steel:0},options.lockSections);
      comparisons.push(result.review);
      if(result.changes.length)changes.push(...result.changes);
      else if(repair)issues.push(issue('PROJECT_NO_FEASIBLE_REPAIR',ids[0],
        '탐색한 단면과 철근 배치에서 기존 지배 단면을 개선할 수 있는 안을 찾지 못했습니다.'));
    } catch(error) {
      if(!error.code)throw error;
      issues.push(issue(error.code,error.memberId??ids[0],
        '변경 근거와 편집할 상세가 일치하는지 확인해야 합니다.',error.detailId));
    }
  }
  if(!memberIds)for(const edit of footingSuggestions(model,records,issues)) {
    if(changes.length>=maxChanges){deferred++;continue;}
    changes.push(edit);
  }
  if(deferred)issues.push(issue('PROJECT_CHANGE_LIMIT',null,'이번 변경 한도를 초과한 대상 '+deferred+'개를 보류했습니다.'));
  if(changes.length) {
    try {applyProjectChanges(model,changes);}
    catch(error) {
      if(!error.code)throw error;
      issues.push(issue(error.code,error.memberId??null,'연결된 변경을 함께 적용할 수 없어 원안을 유지합니다.',error.detailId));
      changes.length=0;
    }
  }
  return {changes,issues,comparisons,objective:goal,
    basis:prices?'specified-unit-prices':'equal-relative-material-quantities',
    quantityScope:'member-concrete-and-straight-longitudinal-bars-only',
    requiresReanalysis:true,designTransferAllowed:false};
}
