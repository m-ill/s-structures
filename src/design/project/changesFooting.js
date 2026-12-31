import {memberAxes} from '../../core/memberAxes.js';
import {practicalCommandFromRecord} from '../../modeling/practicalInputContract.js';
import {coupleSectionFoundations,sectionFoundationCommands} from '../../compute/product/sectionFoundationCoupling.js';
import {foundationSteelProposal} from '../../compute/product/foundationSteelProposal.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';
import {minimumFlexuralBarClearSpacing} from '../rc/kdsSpacing.js';
import {footingBarLayout} from '../foundation/footingBarLayout.js';
import {issue,requireChange} from './changesInput.js';

const bottom=['bottomSpacingB','bottomSpacingL'];
const command=f=>practicalCommandFromRecord('foundation-record',f);

export function footingSuggestions(model,records,issues) {
  const changes=[];
  for(const f of latestDetails(model,'foundations')) {
    const checks=records.get('foundation:'+f.nodeId)??[];
    const sources=checks.filter(r=>r.status==='NG'&&
      ['foundation-flexure','foundation-reinforcement'].includes(r.checkId));
    if(!sources.length)continue;
    const supported=!f.locked&&f.foundationType==='isolated'&&f.aggregateMaxSize>0&&
      sources.every(r=>!r.incomplete&&r.axisChecks?.length);
    const proposal=supported?foundationSteelProposal(command(f),checks,model):null;
    const edit=proposal?.edits.find(e=>Object.keys(e).length&&Object.keys(e).every(k=>bottom.includes(k)));
    if(edit)changes.push({foundationId:f.id,...edit,reason:'기초 휨·최소 철근량 검토에 따라 기존 하부근의 배치 간격을 조정'});
    else issues.push(issue(f.locked?'DETAIL_LOCKED':proposal?.reason||'PROJECT_FOOTING_STEEL_REVIEW',
      f.columnMemberId??f.nodeId,'하부근 간격 조정에 필요한 방향별 근거 또는 편집 가능한 배근을 확인해야 합니다.',f.id));
  }
  return changes;
}

function setBottom(f,e,c) {
  let changed=false;
  for(const key of bottom)if(Object.hasOwn(e,key)) {
    const value=e[key],axis=key.at(-1);
    requireChange(Number.isFinite(value)&&value>0&&value<=1000,'PROJECT_FOOTING_PITCH_REQUIRED',f.columnMemberId,f.id);
    changed||=Math.abs(c[key]-value)>1e-8;
    const bar={...f.reinforcement['bottom'+axis],spacing:value/1000};
    const layout=footingBarLayout({...f,reinforcement:{['bottom'+axis]:bar}},'bottom',axis);
    requireChange(layout.status==='OK'&&layout.count>=2,'PROJECT_FOOTING_GRID_REQUIRED',f.columnMemberId,f.id);
    c[key]=value;
  }
  requireChange(changed,'PROJECT_NO_CHANGE',f.columnMemberId,f.id);
}

// Check the same grid coordinates used by design and drawings. Keep a clear
// existing grid; if it conflicts, try centred alternatives at no reduction in
// count or nominal area, and never increase the specified spacing.
function topPitch(f,axis,bars) {
  const key='top'+axis,bar=f.reinforcement[key],span=f[axis==='B'?'L':'B'];
  const offset=(axis==='B'?f.columnOffsetY:f.columnOffsetX)??0;
  const gap=minimumFlexuralBarClearSpacing(bar.diameter,f.aggregateMaxSize);
  const trial=spacing=>footingBarLayout({...f,reinforcement:{[key]:{...bar,spacing}}},'top',axis);
  const before=trial(bar.spacing);
  if(before.status!=='OK'||before.centerBand||!Number.isFinite(gap))return null;
  const clearance=grid=>{
    if(grid.status!=='OK'||grid.count<before.count||grid.minimumSpacing<bar.diameter+gap-1e-10)return -Infinity;
    let clear=Infinity;
    for(const p of grid.positions)for(const b of bars)
      clear=Math.min(clear,Math.abs(p-span/2-offset-b[axis])-(bar.diameter+b.diameter)/2);
    return clear;
  };
  if(clearance(before)>=gap-1e-10)return bar.spacing*1000;
  const available=span-2*f.cover-bar.diameter;
  let best=null;
  for(let n=Math.max(1,before.count-1);n<100;n++) {
    const spacing=Math.floor(available*1e4/n+1e-8)/1e4;
    if(spacing>bar.spacing+1e-10)continue;
    if(spacing<bar.diameter+gap-1e-10)break;
    const score=clearance(trial(spacing));
    if(score>=gap-1e-10&&(!best||best.score<score))best={score,spacing};
  }
  return best?Math.round(best.spacing*1e4)/10:null;
}

function topGrid(model,f,c,commands,issues) {
  if(!f.reinforcement?.topB&&!f.reinforcement?.topL)return;
  const id=f.columnMemberId,m=model.members.find(m=>m.id===id);
  const nodes=[m.n1,m.n2].map(i=>model.nodes.find(n=>n.id===i));
  const axes=memberAxes(...nodes,m.localAxis);
  const regions=commands.filter(r=>r.type==='reinforcement-record'&&r.memberId===id);
  const [d]=reinforcementRegionsAt(regions,m.n1===f.nodeId?0:1);
  const unavailable=()=>issues.push(issue('PROJECT_FOOTING_COLUMN_GRID_REVIEW',id,
    '기둥 주근과 기초 상부근의 교차 간격을 확인해야 합니다. 배근 위치와 정착 상세를 검토하세요.',f.id));
  if(!d||f.columnTransferType!=='cast-in-place-continuous-straight-bars'||!f.aggregateMaxSize||
    Math.abs(axes.x[2])<1-1e-9||f.barDistribution!=='uniform')return unavailable();
  const bars=d.bars.map(b=>({diameter:b.diameter/1000,
    B:axes.y[1]*b.y+axes.z[1]*b.z,L:axes.y[0]*b.y+axes.z[0]*b.z}));
  const edits={};
  for(const axis of ['B','L']) {
    const pitch=topPitch(f,axis,bars);
    if(pitch===null)return unavailable();
    if(Math.abs(c['topSpacing'+axis]-pitch)>1e-8)edits['topSpacing'+axis]=pitch;
  }
  Object.assign(c,edits);
}

export function linkFootings(model,prior,changed,manual,commands,issues) {
  const updates=new Map();
  for(const [id,after] of changed) {
    if(after.role!=='column')continue;
    const before=prior.get(id);
    if(before.B!==after.B||before.H!==after.H)
      for(const c of coupleSectionFoundations(model,id,{B:after.B,H:after.H},sectionFoundationCommands(model,id),commands))
        updates.set(c.id,c);
  }
  for(const f of latestDetails(model,'foundations')) {
    const member=changed.get(f.columnMemberId),manualEdit=manual.get(f.id);
    if(!member&&!manualEdit)continue;
    requireChange(!f.locked,'DETAIL_LOCKED',f.columnMemberId,f.id);
    const original=command(f),c=updates.get(f.id)??{...original,version:f.version+1};
    if(manualEdit)setBottom(f,manualEdit,c);
    if(member)topGrid(model,f,c,commands,issues);
    if(!updates.has(f.id)&&[...bottom,'topSpacingB','topSpacingL'].some(k=>c[k]!==original[k])) {
      requireChange(!f.locked,'DETAIL_LOCKED',f.columnMemberId,f.id);
      commands.push(c);
    }
  }
}
