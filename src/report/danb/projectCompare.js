import {latestDetails} from '../../design/evaluation/practicalEvaluation.js';
import {forcePages} from './projectForces.js';
import {sectionRigidity} from './projectConditions.js';
import {governing,rollup} from '../../design/project/scope.js';
import {keyOf} from '../../design/project/contract.js';
import {header,note,table,short,grids,stats,rule,alertLine} from './projectLayout.js';
import {fmt,fmtRatio,groups,label,decisions,mark,terms,kinds,detailText,mm,explain} from './projectLabels.js';

function condition(t){return [t.status==='NOT_CHECKED'?'미검토':mark(t),t.ratio!=null?fmtRatio(t.ratio):''].join(' ');}
export function changePages(ctx){
 const {result:r}=ctx;
 if(!r.trial)return;
 ctx.start('최적화와 재해석');
 const {comparison:c,base:u,trial:v}=r;
 const impact=(r,t)=>[t,fmt(r.ledger.dead),fmt(r.ledger.mass,3),fmt(r.ledger.ex),fmt(r.ledger.ey),
  fmt(Math.max(...r.traces.map(q=>q.maxMm)),3),r.summary.counts.NG,r.summary.pending];
 const stages=[impact(u,'원안'),...(r.loadRevision?[impact(r.loadRevision,'하중 수정')]:[]),impact(v,'변경안')];
 const rows=[...new Set([...u.rows,...v.rows].map(t=>t.category))].map(k=>{
  function count(s){
   const group=s.rows.filter(t=>t.category===k);
   return [new Set(group.map(t=>t.entityId)).size,group.length,group.filter(t=>t.status==='NG').length,
    group.filter(t=>t.incomplete).length,group.filter(t=>t.methodReviewRequired).length];
  }
  const a=count(u),b=count(v);
  return [label(groups,k),a[0],a[1],a[2]+' → '+b[2],a[3]+' → '+b[3],a[4]+' → '+b[4]];
 });
 const old=new Map(u.rows.map(t=>[keyOf(t),t])),now=new Map(v.rows.map(t=>[keyOf(t),t]));
 const loss=c.regressions,adjacent=new Set(r.journal.map(t=>t.memberId));
 const changes=loss.slice(0,4).map(key=>[key,'추가 확인']);
 if(changes.length<4)changes.push(...c.improved.slice(0,4-changes.length).map(key=>[key,'해소']));
 const summary=header(6,'변경의 영향과 재해석','동일 조합 대조')+
  stats([['불충족 → 충족',c.improved.length+'행','미검토로 전환된 행 제외'],
   ['추가 확인',loss.length+'행','새 NG·근거 손실 등',loss.length],['검토비 증가',c.worse.length+'행','수치가 있는 행끼리 비교']])+
  table(['단계','D (kN)','질량 t','EX (kN)','EY (kN)','최대 mm','NG','미검토¹'],stages,true,[14,15,12,13,13,13,8,12])+
  note('¹ 미검토에는 일부 위치 누락과 주의·실패가 포함됩니다. 개별 검토와 종합 판정은 서로 중복될 수 있습니다.')+
  (c.deferred.length?note('기존 NG 중 '+c.deferred.length+'행은 검토비가 개선됐으나 같은 검토법의 확인이 남았습니다. NG 해소 수에서 제외하고 채택을 보류했습니다.',true):'')+
  rule('영향 범위','단면 변경 '+c.sections.length+'개 · 상세 이력 '+r.journal.length+'건 · 지점 반력이 달라진 조합 '+c.reactionsChanged.length+'개')+
  table(['분류','대상','원안 행','NG','미완료','방법 확인'],rows,true,[17,11,14,18,22,18])+
  note('상세·하중을 새로 반영해 활성 조합 전부를 다시 해석했습니다. 조합과 부재, 검토 항목을 짝지어 대조했습니다.')+
  (changes.length?header(null,'판정이 달라진 대표 항목','원안 → 변경안')+
  table(['대상','항목','조합','이전','이후'],changes.map(([key])=>{
   const a=old.get(key),b=now.get(key);
   return [short(b.entityId,18),label(terms,b.checkId),short(b.comboId,17),a?condition(a):'신규',condition(b)];
  }),true,[20,23,18,19,20]):'')+
  alertLine(label(decisions,r.decision)+' · '+(r.decision==='HOLD_REGRESSION'?'화면과 저장에서 원안을 우선합니다. 변경안은 보완 근거 확인용입니다.':'최종 발행은 설계자 확인 전까지 보류합니다.'));
 ctx.add(summary);
 sectionRigidity(ctx);
 if(r.search?.attempts){
  const trials=r.search.attempts;
  const records=trials.flatMap((a,i)=>a.changes.map(c=>[
   i+1,c.memberId??c.foundationId,c.B??'유지',c.H??'유지',c.barSize?'D'+c.barSize:'유지',
   [c.topCount??c.yCount??'—',c.bottomCount??c.zCount??'—'].join(' / '),
   [c.bottomSpacingB??'—',c.bottomSpacingL??'—'].join(' / ')
  ]));
  const h=['후보','대상','B','H','주근','면별 개수','기초 하부근 간격'],w=[8,20,11,11,12,17,21];
  const small=records.length<=14&&records.every(row=>String(row[1]).length<14);
  const title=header(6,'첫 후보와 단면 유지 대안','재해석 대조')+
   note('첫 후보에서 불리한 변화가 발생했습니다. 같은 원안과 하중 산정 근거에서 단면을 유지한 대안을 추가로 만들고, 자중과 모든 조합을 다시 계산했습니다.')+
   table(['후보','변경','NG','미완료','추가 확인','NG 해소','단계 판정'],trials.map((x,i)=>[i+1,x.changes.length,
    x.counts.NG,x.pending,x.regressions,x.improved,x.selected?'대조안으로 사용':'제외']),true,[9,11,10,14,17,15,24])+
   rule('선정 순서','추가 확인, 계산 실패, 입력 문제, NG, 미완료, 방법 확인이 적은 안을 차례로 우선합니다. 동률이면 해소 행 수로 비교합니다.')+
   note('1은 첫 후보, 2는 단면 유지 후보입니다. 보 상·하부 또는 기둥 Y·Z면의 변경 개수를 표시합니다. 미지정 값은 기존 상세를 유지합니다.')+
   alertLine('단계 판정은 이 계산서에 대조할 안을 고른 결과입니다. 최종 채택은 보류합니다.');
  const concerns=trials.flatMap((a,i)=>a.concerns.map(x=>[i+1,label(terms,x.checkId),x.count,
   x.example.entityId,x.example.comboId,mark(x.example),fmtRatio(x.example.ratio),explain(x.example)]));
  const hc=['후보','항목','행','첫 대상','조합','판정','검토비','첫 확인 사유'],wc=[7,15,6,13,13,10,10,26];
  const brief=concerns.length<=3&&concerns.every(row=>row.every(v=>String(v).length<30));
  const fit=small&&records.length+3*concerns.length<=14&&brief;
  ctx.add(title+(brief?header(null,'후보별 추가 확인 근거','원안 또는 하중 수정안 대비')+table(hc,concerns,true,wc):'')+
   (fit?table(h,records,true,w):''));
  if(!brief)grids(ctx,6,'후보별 추가 확인 근거','원안 또는 하중 수정안 대비',hc,concerns,wc);
  if(!fit)grids(ctx,6,'재해석 후보별 변경값','mm · 개',h,records,w);
 }
 const excluded=r.search?.excludedLocks??[];
 if(excluded.length)grids(ctx,6,'기존 잠금 유지','후보 제외',['부재','유지 근거'],excluded.map(id=>[id,'이전 설계의 규격 또는 배근 잠금']),[38,62]);
 const search=r.search?.comparisons??[];
 if(search.length)grids(ctx,6,'후보별 물량 비교','부재 콘크리트 · 직선 주근',
  ['대상','후보','계산','기존 ㎥','제안 ㎥','기존 kg','제안 kg','선정 근거'],
  search.map(x=>[x.memberIds.join(', '),x.variants,x.tried,fmt(x.basis?.concreteM3,3),fmt(x.quantity?.concreteM3,3),
   fmt(x.basis?.rebarKg),fmt(x.quantity?.rebarKg),x.sourceChecks.map(c=>label(terms,c)).join(' · ')||'물량 비교']),
  [21,7,7,11,11,11,11,21],'후보 순위에는 부재별 상대 물량 또는 지정 단가를 사용합니다. 이음·정착 가산분과 횡보강을 포함한 발주 물량은 별도입니다. 실제 판정은 변경안 전체 재해석 결과를 따릅니다.');
 const journal=r.journal.map(t=>[label(kinds,t.kind),t.detailId||t.memberId,detailText(t.kind,t.before),detailText(t.kind,t.after),t.reason]);
 grids(ctx,6,'단면과 연동 상세 변경 기록','치수 · 간격 mm',['구분','대상','원안','변경안','사유'],journal,
  [10,15,23,23,29],'기둥 주근은 각 대향면의 개수로 모서리가 포함됩니다. 기초 상·하부근 간격은 B/L 순서입니다. 바뀐 상세는 개정 이력에 따로 보존합니다.',27);
 if(c.deferred.length){
  const deferred=new Map();
  for(const k of c.deferred){
   const a=old.get(k),b=now.get(k),id=JSON.stringify([b.entityId,b.checkId]);
   const last=deferred.get(id),entry=!last||a.ratio>last.a.ratio?{a,b}:last;
   deferred.set(id,{...entry,count:(last?.count??0)+1});
  }
  grids(ctx,6,'수치 개선 후 검토법 확인','채택 보류',
   ['대상','항목','행 수','대표 조합','원안','변경안','원안 사유'],[...deferred.values()].map(({a,b,count})=>[
    b.entityId,label(terms,b.checkId),count,b.comboId,condition(a),condition(b),explain(a)]),[14,17,7,15,13,13,21],
   '기존 NG 중 변경 후에도 같은 검토법의 확인이 남은 항목입니다. 대상별 원안 검토비가 가장 컸던 조합을 표시합니다. *가 붙은 수치 개선을 최종 충족으로 집계하지 않습니다.');
 }
 const impacts=c.worse.slice().sort((a,b)=>(b.to-b.from)-(a.to-a.from));
 const selected=new Set([...loss,...impacts.map(x=>x.key).filter(k=>!adjacent.has(now.get(k)?.entityId)).slice(0,12)]);
 if(selected.size){
  const records=[...selected].map(k=>{
   const a=old.get(k),b=now.get(k);
   return [b.entityId,label(terms,b.checkId),b.comboId,a?condition(a):'신규',condition(b),
    b.methodReviewRequired?'검토법 확인':b.incomplete||b.status==='NG'?explain(b):'검토비 증가'];
  });
  grids(ctx,6,'주변 영향과 보류 근거','원안 → 변경안',['대상','항목','조합','원안','변경안','확인할 내용'],records,[16,19,15,13,13,24],
   '추가 확인 항목 전부와 직접 변경 대상 밖에서 검토비 증가폭이 큰 최대 12행입니다. *는 검토법 확인 대상입니다.');
 }
}

export function recordPages(ctx){
 const {model,rows}=ctx.current;
 ctx.start('대상별 검토표');
 const details=latestDetails(model,'connections'),footings=latestDetails(model,'foundations');
 grids(ctx,8,'접합부 일람','치수 mm',['상세','절점','접속 부재','폭×깊이','패널 높이','후프 간격','연결철근'],
  details.map(t=>[t.id+' v'+t.version,t.nodeId,(t.memberIds||[]).join(' · '),mm(t.jointWidth)+'×'+mm(t.jointDepth),
   mm(t.jointPanelHeight),mm(t.reinforcement?.spacing),t.jointCrossTieBarPairs?.length??'—']),
  [15,11,27,14,11,11,11],'등록된 최신 상세 기준입니다. 접속 부재의 실제 끝힘과 구속력을 같은 절점에서 합산해 검토합니다.');
 const pitch=(t,k)=>{const a=t.reinforcement?.[k];return a?(a.designation||'Ø'+mm(a.diameter))+' @'+mm(a.spacing):'—';};
 grids(ctx,8,'기초 일람','치수 mm',['상세','지점','폭×길이×두께','상부 B / L','하부 B / L','지반'],
  footings.map(t=>[t.id+' v'+t.version,t.nodeId,[t.B,t.L,t.thickness].map(mm).join('×'),['topB','topL'].map(k=>pitch(t,k)).join(' / '),
   ['bottomB','bottomL'].map(k=>pitch(t,k)).join(' / '),t.groundId]),[15,11,20,19,19,16],
  '독립기초의 계수하중 강도 검토와 사용하중 지지력·침하 검토를 조합 용도별로 분리했습니다.');
 const grouped=new Map();
 for(const x of rows){
  const k=JSON.stringify([x.category,x.entityId,x.checkId]);
  if(!grouped.has(k))grouped.set(k,[]);
  grouped.get(k).push(x);
 }
 const indexes=new Map(),controls=[];
 const ordered=[...grouped.values()].sort(([a],[b])=>ctx.targets.get(a.entityId)-ctx.targets.get(b.entityId)||
  Number(rollup(a))-Number(rollup(b)));
 for(const a of ordered){
  const r=governing(a);
  controls.push(r);
  if(!indexes.has(r.category))indexes.set(r.category,[]);
  indexes.get(r.category).push([r.entityId,label(terms,r.checkId),r.comboId,r.x!=null?fmt(r.x,3)+(r.side==='left'?'좌':r.side==='right'?'우':''):'—',
   fmtRatio(r.ratio),mark(r),a.filter(x=>x.status==='NG').length,a.filter(x=>x.incomplete).length]);
 }
 forcePages(ctx,controls);
 for(const [key,values] of indexes)grids(ctx,8,label(groups,key)+' 항목별 지배 결과','조합별 집계',
  ['대상','검토','조합','x (m)','검토비','판정','NG','미완료'],values,[16,21,15,10,10,13,7,8],
  '오류·NG·미검토를 우선하고 같은 판정에서는 검토비가 큰 행을 표시합니다. NG와 미완료는 조합별 행 수입니다. *는 검토법 확인, — 는 수치 없음입니다.',32,ctx.targets);
}
