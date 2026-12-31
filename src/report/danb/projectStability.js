import {header,grids,stats,rule,note,alertLine,table,scientific} from './projectLayout.js';
import {momentChanges} from '../../design/project/impacts.js';
import {fmt,fmtRatio} from './projectLabels.js';

const place=d=>fmt(d.x,4)+(d.side==='left'?'좌':d.side==='right'?'우':'');
const moment=v=>Number.isFinite(v)&&v!==0&&Math.abs(v)<.000005?scientific(v):fmt(v,5);
export const comparisonHead=['축','x (m)','M₁','M₂','검토비','초과점','0 부근','최대 유한비'];
export function comparisonRow(m){
 const d=m.governing;
 return [m.axis,place(d),moment(d.firstOrder),moment(d.secondOrder),fmtRatio(d.ratio),m.exceedanceCount,
  m.zeroReferenceExceedance?'포함':'—',fmtRatio(m.maximumFiniteRatio)];
}
export const comparisonNote='동일 위치의 |M₂|를 1.4 × |M₁|와 비교합니다. 검토비의 분모에는 1.4가 포함됩니다. 1차 모멘트가 0에 가까워 비를 정할 수 없을 때도 초과 판정을 유지합니다.';

export function momentControls(v){
 const cases=v.rows.filter(c=>c.checkId==='rc-stability'&&c.moments?.length);
 const rows=cases.filter(c=>c.status==='NG');
 const groups=new Map();
 let count=0,zero=0,finite=0;
 for(const r of rows)for(const m of r.moments){
  if(!m.exceedanceCount||!m.governing)continue;
  count++;
  if(m.zeroReferenceExceedance)zero++;
  if(m.maximumFiniteRatio>1)finite++;
  const key=JSON.stringify([r.entityId,m.axis]);
  const group=groups.get(key)??{n:0};
  group.n++;
  if(!group.control||group.control.governing.excess<m.governing.excess){
   Object.assign(group,{id:r.entityId,control:m,combo:r.comboId});
  }
  groups.set(key,group);
 }
 return {cases:cases.length,failed:rows.length,entities:new Set(rows.map(r=>r.entityId)).size,
  count,zero,finite,groups:[...groups.values()]};
}

export function stabilityPages(ctx){
 const r=ctx.result,s=momentControls(ctx.current);
 if(!s.cases)return;
 ctx.start('2차 모멘트 대조');
 const stages=[['원안',r.base],...(r.loadRevision?[['하중 수정',r.loadRevision]]:[]),...(r.trial?[['변경안',r.trial]]:[])];
 const summary=stages.map(([name,v])=>{
  const q=v===ctx.current?s:momentControls(v);
  return [name,q.cases,q.failed,q.entities,q.count,q.zero,q.finite];
 });
 ctx.add(header(4,'1차와 2차 모멘트의 동일 위치 비교','KDS 14 20 20 · 4.4.2 검토')+
  stats([['현재 NG',s.failed+'행',s.entities+'개 부재',s.failed],['초과를 담은 축',s.count+'건','부재·조합·축 기준'],
   ['0 부근 포함',s.zero+'건','축별 중복 포함']])+
  rule('계산 기준',comparisonNote)+
  table(['단계','대조 행','NG 행','NG 부재','초과 축','0 부근 포함','유한비 > 1'],summary,true,[14,13,12,13,14,18,16])+
  note('대조 행은 1차와 2차 모멘트가 함께 기록된 안정성 검토입니다. NG 행은 부재·조합별로 셉니다. 한 행에서 두 축 모두 초과할 수 있습니다.')+
  note('0 부근 포함은 1차 모멘트의 절댓값이 10⁻⁹ kN·m 이하인 지점에서 허용오차를 넘은 축입니다. 유한비 > 1은 비를 계산할 수 있는 모든 측점 중 최댓값으로 분류합니다. 두 집계는 겹칠 수 있습니다.')+
  alertLine('적용 범위 확인 필요　·　국부 변곡점과 기준 비교 위치의 해석은 확정되지 않았습니다. 초과점을 임의로 제외하거나 동일 부재의 다른 위치 최댓값으로 대체하지 않았습니다.')+
  note('검토비는 1.0이 비교 경계이며 소수 셋째 자리까지 표시합니다. 반올림 전 초과량과 계산 허용오차로 판정합니다. 단면 변경 시 모든 조합의 강성과 작용력을 다시 확인하세요.',true));
 grids(ctx,4,'부재별 2차 모멘트 초과 위치','국부축 · kN·m',
  ['부재','조합',...comparisonHead,'조합 수'],
  s.groups.map(q=>[q.id,q.combo,...comparisonRow(q.control),q.n]),[10,14,5,10,11,11,8,7,8,9,7],
  '부재·축별로 각 조합의 지배점 중 초과량이 가장 큰 지점을 대표로 표시합니다. 초과점 수, 0 부근 포함 여부, 최대 유한비는 표시한 조합의 해당 축 전체에 대한 값입니다. 조합 수는 해당 부재·축에 초과가 있는 조합의 수입니다.',29);
 if(r.trial){
  for(const [name,prior] of [['원안',r.base],...(r.loadRevision?[['하중 수정',r.loadRevision]]:[])]){
   const changes=momentChanges(prior,r.trial);
   const values=d=>[d.count,d.zero?'포함':'—',fmtRatio(d.finite)];
   const rows=changes.flatMap(item=>item.axes.map(m=>[item.entityId,item.comboId,m.axis,
    ...values(m.before),...values(m.after)]));
   grids(ctx,4,'계속 NG인 항목의 축별 변화',name+' → 변경안 · '+changes.length+'행 / '+rows.length+'축',
    ['부재','조합','축',name+' 점','0 부근','유한비','변경 점','0 부근','유한비'],rows,[13,16,7,12,10,11,10,10,11],
    '초과점 수가 늘거나 0 부근 초과가 새로 생기거나 최대 유한비가 1을 넘으면서 커진 축입니다. 점은 초과 측점 수입니다. 측점 분포와 1차 모멘트가 달라질 수 있어 같은 위치의 증가나 별도 NG로 간주하지 않습니다.',27);
  }
 }
}