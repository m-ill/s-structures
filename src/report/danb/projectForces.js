import {governing} from '../../design/project/scope.js';
import {grids} from './projectLayout.js';
import {fmt,fmtRatio,label,terms,mark,explain} from './projectLabels.js';

const where=x=>fmt(x.x,3)+(x.side==='left'?'좌':x.side==='right'?'우':'');
const memberActions=new Set(['rc-section-strength','rc-shear-y','rc-shear-z','rc-torsion','rc-deep-shear',
 'steel-axial','steel-flexure-z','steel-flexure-y','steel-shear-y','steel-shear-z','steel-interaction',
 'steel-torsion','steel-torsion-combined','steel-torsion-strength','steel-torsion-strength-combined',
 'steel-torsion-yield','steel-torsion-shear','steel-torsion-buckling']);
const compactNames={'rc-section-strength':'축력·휨','rc-shear-y':'전단 y','rc-shear-z':'전단 z'};

// Keep a complete action tuple from the governing calculation. Do not
// envelope its six components from different cuts or combinations.
function memberForces(ctx,controls){
 const actions=[],strain=[],special=[],zones=[];
 for(const r of controls){
  if(!memberActions.has(r.checkId)||r.status==='N_A')continue;
  const key=[r.entityId,compactNames[r.checkId]??label(terms,r.checkId),r.comboId];
  if(r.clearMm!=null||['DEEP_POINT_ZONE_REVIEW','DEEP_FLEXURAL_PATH_REVIEW','KDS_SHEAR_CLEAR_LENGTH_REQUIRED',
    'PROJECT_DEEP_BOUNDARY_CONFLICT','DEEP_MEMBER_REQUIRES_SEPARATE_RULE'].includes(r.reason))
   zones.push([...key,fmt(r.clearMm,1),mark(r),explain(r)]);
  const d=r.concurrentDemand;
  if(d)actions.push([...key,where(d),...[d.N,d.Vy,d.Vz,d.T,d.My,d.Mz].map(x=>fmt(x)),fmtRatio(r.ratio)]);
  if(r.checkId==='rc-section-strength')strain.push([r.entityId,r.comboId,where(r),fmt(r.sectionDemand?.N),
   fmt(r.sectionDemand?.My),fmt(r.sectionDemand?.Mz),fmt(r.phi,3),fmt(r.tensionStrain,6),fmt(r.minStrain,6),
   fmtRatio(r.ratio),mark(r)]);
  if(r.category==='steel'||r.checkId==='rc-deep-shear')special.push([...key,where(r),fmt(r.demand,3),fmt(r.capacity,3),
   r.unit??'—',fmtRatio(r.ratio),mark(r),r.toleranceMm??'—']);
 }
 grids(ctx,8,'부재별 지배 단면의 동시 작용력','국부축 · kN · kN·m',
  ['부재','검토','조합','x (m)','N','Vy','Vz','T','My','Mz','검토비'],actions,[10,12,12,9,9,8,8,7,8,9,8],
  '항목별 지배 조합과 위치를 따로 정하고 그 위치의 설계력을 한 행에 표시했습니다. 좌·우는 불연속점의 단면 방향입니다. 단면력이 없는 검토는 뒤의 항목별 지배 결과에서 확인하세요.',30);
 grids(ctx,8,'RC 단면 입력과 인장변형률','단면축 · kN · kN·m',
  ['부재','조합','x (m)','N','My','Mz','φ','εt','최소 εt','검토비','판정'],strain,[10,12,8,9,8,9,6,10,10,8,10],
  '단면 검토에는 부재 국부 Mz의 부호를 반전합니다. 축력과 두 축의 모멘트를 동시에 적용합니다. 변형률은 표시한 지배 단면의 계산값과 해당 검토의 요구값입니다. — 는 수치 없음입니다.');
 grids(ctx,8,'순경간과 집중하중의 전달 구간','KDS 14 20 20 · 4.2.4 및 14 20 22 · 4.7.1',
  ['부재','항목','대표 조합','순경간 mm','판정','검토 범위'],zones,[12,15,14,13,12,34],
  '지지면 사이 거리와 지지부 근처 집중하중으로 별도 검토 구간을 선별했습니다. 하중과 받침의 작용면, 압축대 형성, 횡안정 및 정착은 따로 확인해야 합니다. 일반 단면의 * 표시는 이 구간의 적합성을 보장하지 않습니다.');
 grids(ctx,8,'깊은 보와 강재의 지배 검토','소요와 한계 · 공차 mm',
  ['부재','항목','조합','x (m)','소요','한계','단위','검토비','판정','공차'],special,[10,16,12,9,10,10,8,9,10,6],
  '별도 검토법이 필요한 경우 *를 표시했습니다. 깊은 보의 스트럿·타이 모델, 강재 비틀림의 뒤틀림 구속과 제작 조건은 현장 근거로 확인하세요. 값이 없는 행을 0으로 해석할 수 없습니다.');
}
function supportForces(ctx,controls){
 const byCombo=new Map(ctx.current.traces.map(c=>[c.id,new Map(c.foundations.map(x=>[x.entityId,x]))]));
 const loads=[],transfer=[];
 for(const r of controls){
  if(!['foundation-bearing','foundation-punching'].includes(r.checkId)||r.status==='N_A')continue;
  const f=byCombo.get(r.comboId)?.get(r.entityId);
  if(!f)throw Error('PROJECT_REACTION');
  const type=r.checkId==='foundation-bearing'?'지지력':'뚫림';
  const key=[f.nodeId,type,r.comboId];
  loads.push([...key,...f.reaction.map(x=>fmt(x)),fmtRatio(r.ratio),mark(r)]);
  const q=f.contact,l=f.ledger;
  transfer.push([...key,fmt(f.reaction[2]),fmt(l?.distributedN),fmt(l?.totalN),fmt(l?.totalMx),fmt(l?.totalMy),
   fmt(q?.qmin),fmt(q?.qmax),type==='지지력'?fmt(r.capacity):'—']);
 }
 grids(ctx,8,'지점별 지배 조합과 반력','전역축 · kN · kN·m',
  ['지점','기준','조합','Rx','Ry','Rz','Mx','My','Mz','검토비','판정'],loads,[9,8,13,9,9,10,8,8,8,8,10],
  '사용조합 지지력과 강도조합 뚫림전단의 지배 검토를 각각 표시합니다. 뚫림 검토비에는 하부근 연장 등 상세 조건이 지배할 수 있습니다. *는 검토법 확인 대상입니다.');
 grids(ctx,8,'지점별 기초 저면 작용력과 접지압','kN · kN·m · kPa',
  ['지점','기준','조합','Rz','추가 N','저면 N','저면 Mx','저면 My','qmin','qmax','지지력'],transfer,[9,8,13,9,9,10,9,9,8,8,8],
  '동일 지점·조합의 상부 반력에 별도 기초 하중과 전달 높이·편심의 영향을 반영했습니다. 강도조합의 접지압은 단면 설계용입니다. 입력한 지지력과 실제 지반의 적합성은 별도로 확인하세요.');
}

export function forcePages(ctx,controls){
 memberForces(ctx,controls);
 supportForces(ctx,controls);
}
