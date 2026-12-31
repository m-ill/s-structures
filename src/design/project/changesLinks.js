import {memberAxes} from '../../core/memberAxes.js';
import {stableHash} from '../../core/stableHash.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {sectionJointCommands,coupleSectionJoints} from '../../compute/product/sectionJointCoupling.js';
import {memberCandidateCommands} from '../rc/memberCandidateCommands.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';
import {mapTiePattern} from './changesCage.js';
import {issue,requireChange} from './changesInput.js';

const near=(a,b)=>Math.abs(a-b)<1e-9;
const isColumn=(item)=>item?.role==='column';
const record=(commands,type,id)=>commands.find(c=>c.type===type&&c.id===id);

export function connections(model,targets) {
  const nodes=new Map(model.nodes.map(n=>[n.id,n]));
  const members=new Map(model.members.map(m=>[m.id,m]));
  const axes=new Map();
  for(const {memberId} of targets.values()) {
    const m=members.get(memberId);
    axes.set(m.id,memberAxes(nodes.get(m.n1),nodes.get(m.n2),m.localAxis));
  }
  const joints=latestDetails(model,'connections').filter(j=>j.connectionType==='rc-joint');
  const byId=new Map([...targets.keys()].map(id=>[id,new Set()]));
  const pairs=[];
  for(const j of joints) {
    const link=ids=>{
      if(ids.length<2)return;
      pairs.push({jointId:j.id,ids});
      for(const id of ids)for(const other of ids)if(id!==other)byId.get(id).add(other);
    };
    if(j.jointColumnContinuity==='aligned-through-bars')
      link(j.memberIds.filter(id=>isColumn(targets.get(id))));
    if(j.jointBeamContinuity==='aligned-through-bars') {
      const directions=j.jointAnchorageMode==='special-frame-beam-through-bars'?[0,1]:
        [['X','Y'].indexOf(j.jointThroughAxis)];
      for(const axis of directions)if(axis>=0)
        link(j.memberIds.filter(id=>near(Math.abs(axes.get(id)?.x[axis]),1)));
    }
  }
  function group(id) {
    const seen=new Set([id]);
    for(const i of seen)for(const k of byId.get(i)??[])seen.add(k);
    return [...seen];
  }
  return {axes,members,joints,pairs,group};
}

function adjustPanel(j,command,ids,targets,issues) {
  const depth=Math.max(...ids.map(id=>targets.get(id).H))/1000;
  if(!Number.isFinite(depth)||!ids.length)return;
  command.jointPanelHeight=depth;
  const s=j.reinforcement?.spacing;
  if(near(depth,j.jointPanelHeight)||!s)return;
  const count=Math.round(j.jointPanelHeight/s);
  if(near(s/2,j.jointFirstStart)&&near(s/2,j.jointFirstEnd)&&near(count*s,j.jointPanelHeight)) {
    const pitch=depth/Math.ceil(depth/s-1e-10);
    command.tieSpacing=pitch*1000;
    command.jointFirstStart=command.jointFirstEnd=pitch/2;
  } else issues.push(issue('PROJECT_PANEL_ENDS_REVIEW',j.columnMemberId,
    '패널 높이가 바뀌어 첫 후프 위치와 끝 간격을 확인해야 합니다.',j.id));
}

function adjustTies(j,commands,prior,next,detail) {
  const before=prior.get(j.columnMemberId),after=next.get(j.columnMemberId);
  if(!isColumn(before)||before.yCount===after.yCount&&before.zCount===after.zCount)return;
  const d=detail(before.memberId);
  const updated=d&&record(commands,'reinforcement-record',d.id);
  if(!updated?.crossTieBarPairs?.length&&!j.jointCrossTieBarPairs?.length)return;
  requireChange(!j.locked&&d&&updated,j.locked?'DETAIL_LOCKED':'PROJECT_JOINT_COLUMN_CAGE_REQUIRED',before.memberId,j.id);
  const original=practicalCommandFromRecord('connection-record',j);
  let command=record(commands,original.type,j.id);
  if(!command)commands.push(command={...original,version:j.version+1});
  mapTiePattern({...before,pairs:d.crossTieBarPairs??[]},{...after,pairs:updated.crossTieBarPairs??[]},
    original,command,'jointCrossTie');
}

// Only move a measured support face when the old end detail actually used
// that face. A custom critical section or hook projection needs a review.
function followFace(model,beam,nodeId,oldHalf,newHalf,cage,d,commands,axes,issues) {
  if(near(oldHalf,newHalf))return;
  if(!d)return;
  const atStart=beam.n1===nodeId;
  const key=atStart?'anchorageStartCriticalX':'anchorageEndCriticalX';
  const extension=atStart?'startExtension':'endExtension';
  const setback=atStart?'endSetbackStart':'endSetbackEnd';
  const note=()=>issues.push(issue('PROJECT_FACE_DEVELOPMENT_REVIEW',beam.id,
    '기둥 면이 달라졌습니다. 별도 지정된 정착 위치와 연장 길이를 확인해야 합니다.',d.id));
  const critical=half=>atStart?half:axes.L-half;
  if(!Number.isFinite(oldHalf)||!Number.isFinite(newHalf)||!near(d[key],critical(oldHalf)))return note();
  requireChange(!d.locked,'DETAIL_LOCKED',beam.id,d.id);
  let c=record(commands,'reinforcement-record',d.id);
  if(!c) {
    const original=practicalCommandFromRecord('reinforcement-record',d);
    const update=memberCandidateCommands(model,[original]).commands;
    commands.push(...update);
    c=update[0];
  }
  c[key]=critical(newHalf);
  if(d[extension]===0&&d[setback]===0)return;
  const projection=oldHalf-cage?.cover-cage?.stirrups?.diameter;
  if(near(d[extension]-d[setback],projection))c[extension]=d[extension]+newHalf-oldHalf;
  else note();
}

function followPanel(model,id,nodeId,d,beams,prior,next,commands,links,issues) {
  if(!d||!beams.some(b=>prior.get(b).H!==next.get(b).H))return;
  const m=links.members.get(id),atStart=m.n1===nodeId,length=links.axes.get(id).L;
  const key=atStart?'anchorageStartCriticalX':'anchorageEndCriticalX';
  if(!Number.isFinite(d[key]))return;
  const half=atStart?d[key]:length-d[key];
  if(near(half,0))return;
  const supports=beams.filter(b=>near(prior.get(b).H/2000,half));
  const depths=new Set(supports.map(b=>next.get(b).H));
  if(depths.size!==1) {
    issues.push(issue('PROJECT_COLUMN_FACE_REVIEW',id,
      '접합 보의 높이가 바뀌어 기둥 정착 검토 단면의 위치를 확인해야 합니다.',d.id));
    return;
  }
  const updated=[...depths][0]/2000;
  if(near(updated,half))return;
  requireChange(!d.locked,'DETAIL_LOCKED',id,d.id);
  let c=record(commands,'reinforcement-record',d.id);
  if(!c) {
    const original=practicalCommandFromRecord('reinforcement-record',d);
    const update=memberCandidateCommands(model,[original]).commands;
    commands.push(...update);
    c=update[0];
  }
  c[key]=atStart?updated:length-updated;
}

function halfWidth(beam,column,s) {
  const projected=axis=>Math.abs(beam.x.reduce((r,v,i)=>r+v*column[axis][i],0));
  return (near(projected('y'),1)?s.H:near(projected('z'),1)?s.B:NaN)/2000;
}

// Without a joint record there is no verified support datum for the
// neighbouring member's end. Preserve that detail and disclose the gap.
function unlinkedSupports(prior,next,members,joints,rows,id,issues) {
  const role=prior.get(id).role;
  const m=members.get(id);
  for(const node of [m.n1,m.n2]) {
    const connected=joints.filter(j=>j.nodeId===node&&j.memberIds.includes(id));
    for(const [other,t] of next) {
      if(t.role===role||connected.some(j=>j.memberIds.includes(other)))continue;
      const {n1,n2}=members.get(other);
      if(n1!==node&&n2!==node)continue;
      const key=n1===node?'anchorageStartCriticalX':'anchorageEndCriticalX';
      const end=reinforcementRegionsAt(rows.filter(d=>d.memberId===other),n1===node?0:1);
      for(const d of end)if(Number.isFinite(d[key]))issues.push(issue('PROJECT_SUPPORT_MAPPING_REVIEW',other,
        '지지 부재의 치수가 달라졌습니다. 접합부 연결 정보가 없어 기존 정착 위치를 유지했습니다.',d.id));
    }
  }
}

export function linkJoints(model,prior,next,changed,commands,issues) {
  const {axes,members,joints,pairs}=connections(model,prior);
  const rows=latestDetails(model,'reinforcement');
  const touched=new Set();
  for(const [id,after] of changed) {
    const before=prior.get(id);
    if(before.H===after.H&&(before.B===after.B||before.role==='beam'))continue;
    unlinkedSupports(prior,next,members,joints,rows,id,issues);
    const records=sectionJointCommands(model,id);
    for(const r of records)requireChange(!joints.find(j=>j.id===r.id)?.locked,'DETAIL_LOCKED',id,r.id);
    coupleSectionJoints(model,id,{B:after.B,H:after.H},records,commands);
    for(const r of records)touched.add(r.id);
  }
  for(const {jointId,ids} of pairs) {
    if(!ids.some(id=>changed.has(id)))continue;
    const match=new Set(ids.map(id=>{
      const {B,H,yCount,zCount,topCount,bottomCount,barSize,mainBarSize,sideBarSize}=next.get(id);
      return [B,H,yCount,zCount,topCount,bottomCount,barSize??mainBarSize,sideBarSize].join('/');
    }));
    if(match.size>1)issues.push(issue('PROJECT_THROUGH_BARS_REVIEW',ids.find(id=>changed.has(id)),
      '관통 상세의 양쪽 단면과 철근 수가 다릅니다. 연결 부재의 연속성을 다시 확인해야 합니다.',jointId));
  }
  for(const j of joints) {
    if(!j.memberIds.some(id=>changed.has(id)))continue;
    const end=id=>{
      const m=members.get(id);
      const region=reinforcementRegionsAt(rows.filter(d=>d.memberId===id),m.n1===j.nodeId?0:1);
      return region.length===1?region[0]:null;
    };
    const beams=j.memberIds.filter(id=>next.get(id)?.role==='beam');
    const joint=record(commands,'connection-record',j.id);
    if(touched.has(j.id)&&joint&&j.jointPanelHeight!==undefined&&beams.some(id=>changed.has(id)))
      adjustPanel(j,joint,beams,next,issues);
    for(const id of j.memberIds)if(isColumn(prior.get(id)))
      followPanel(model,id,j.nodeId,end(id),beams,prior,next,commands,{axes,members},issues);
    const col=j.columnMemberId;
    if(!changed.has(col))continue;
    adjustTies(j,commands,prior,next,end);
    for(const id of beams) {
      const beam=axes.get(id),column=axes.get(col);
      followFace(model,members.get(id),j.nodeId,halfWidth(beam,column,prior.get(col)),
        halfWidth(beam,column,next.get(col)),end(col),end(id),commands,beam,issues);
    }
  }
  // A shallower beam need not revise the panel controlled by a deeper one.
  for(let i=commands.length-1;i>=0;i--) {
    const c=commands[i];
    if(c.type!=='connection-record')continue;
    const original=practicalCommandFromRecord(c.type,joints.find(j=>j.id===c.id));
    if(stableHash(original)===stableHash({...c,version:original.version}))commands.splice(i,1);
  }
}
