import {header,note} from './reportKit.js';
import {rule,short,alertLine} from './projectLayout.js';
import {contents,grid,caption,n,state,pair,pg} from './garageLayout.js';

const peak=(s,id)=>s?.checks?.find(c=>c.id===id)?.ratio;
const steel=r=>r?'D'+r.diameter+'@'+r.spacing:'—';
const axis=s=>s==='x'?'X':'Y';
const branch={straight:'직선',hook:'갈고리',conditionalHook:'조건부',short:'길이 부족',review:'확인'};
const fine=q=>q?.passes?.at(-1)?.rows[0];
const val=x=>x?.reference?.printed;

export function foundationPages(ctx) {
  const {g,v}=ctx,{rows,totals:f}=v.foundations;
  const groups=new Map([...g.piles.caps,...g.piles.mats,...g.piles.walls].map(r=>[r.id,r]));
  ctx.start('기초·PHC 말뚝');
  const mats=rows.filter(a=>a.plate),key=a=>a.cases.service;
  ctx.add(header(10,'말뚝기초 하중 경로와 한계','부호와 적용 범위')+
    rule('골조 반력','하부 지점별 같은 조합의 축력·양방향 모멘트를 기초 중심으로 이동합니다. ΣN = 상부 전달 + 직접 하중 + 기초 자중으로 대조합니다.')+
    grid(['구분','결과','적용 조건'],[28,18,54],[
      ['도면 배치',f.all+' 본','기초군 '+rows.length+'곳 · 지점과 연결 '+f.linked+'본'],
      ['계산 가능',f.calculated+' 본','강체 분배에 필요한 축력·두 축 평형을 확인한 범위'],
      ['상부 골조 배분',n(f.assigned)+' kN','인접 구조 반력 '+n(f.tower)+' kN 별도'],
      ['분배기초 사용하중',n(f.applied)+' kN','계산 가능한 지점 · 실별 직접 하중 포함, 기초 자중 제외'],
      ['기초 자중',n(f.selfWeight)+' kN','강체 분배된 기초군만 합산'],
      ['말뚝 반력 합',n(f.reaction)+' kN','차이 '+(f.reaction-f.applied-f.selfWeight).toExponential(2)+' kN']
    ])+
    caption('강체 분배','동일 축강성으로 기초의 병진과 두 회전을 구합니다. 각 말뚝 축력의 합과 반력 도심의 양축 모멘트를 맞춥니다. 일렬 배치에서 저항할 수 없는 모멘트는 별도 구속력이 필요합니다.')+
    (mats.length?caption('유연 매트','4절점 MITC4 판에 수직 스프링을 연결합니다. 기둥·벽 자리는 같은 편심 반력을 쓰고, 매트 상면 재하 영역은 요소 경계에서 분할해 힘과 양축 모멘트를 보존합니다.'):'')+
    caption('검토 경계','사용 반력은 본당 허용력과 비교합니다. 강도조합은 기초 휨·전단·뚫림과 철근 검토에 사용합니다. 설계하중, 허용력, 극한저항을 구분합니다.')+
    alertLine('축강성·지반침하·시공 편심·부마찰·수평 및 인발·군효과와 두부 접합은 현장 자료가 필요합니다. 부족한 길이와 이음은 제작·배근 상세 확인 전입니다.'));
  contents(ctx,10,'기초별 반력과 판정','kN · kN·m',
    ['위치','형식','본수','S 축력','Mx','My','최소','최대','허용','상태'],
    [14,13,6,12,10,10,9,9,9,8],rows.map(r=>{
      const a=key(r),z=groups.get(r.id);
      return [r.id,r.mark,r.count,n(a.N),n(a.Mx),n(a.My),n(a.min),n(a.max),(z.spec??z).allowCompression,state[r.status]];
    }),'S는 사용하중입니다. 표의 최대·최소는 강체 분배값입니다. 음의 반력은 들림 및 인장 전달 재검토가 필요합니다. 강도와 지반 검토가 모두 끝나기 전에는 적합으로 판단하지 않습니다.',true);
  const erection=Object.entries(v.scope?.stageLevels??{});
  for(const [id,level] of erection) {
    contents(ctx,10,(level?level+' 거치':'일괄 거치')+' 때의 기초 반력','시공 강도 · kN · kN·m',
      ['위치','형식','본수','N','Mx','My','자중분','최소','최대','조합'],
      [14,13,6,11,10,10,9,9,9,9],rows.filter(r=>r.cases[id]).map(r=>{
        const c=r.cases[id];
        return [r.id,r.mark,r.count,n(c.N),n(c.Mx),n(c.My),n(c.factoredWeight),n(c.min),n(c.max),state[c.status]];
      }),'N은 기초 자중분을 포함합니다. 최소·최대는 강체 분배한 단일 말뚝의 반력입니다. 시공 중 작업하중은 해당 거치 단계에만 작용합니다. 사용 허용력 판정과 구분합니다.');
  }
  contents(ctx,10,'파일캡 단면과 강도 대조','mm · 소요 / 한계 비',
    ['위치','폭×길이','춤','X / Y 하부근','Mx','My','Vx','Vy','기둥','말뚝'],
    [13,15,7,22,7,7,7,7,8,7],rows.filter(r=>groups.get(r.id).spec).map(r=>{
      const s=groups.get(r.id).spec,combos=Object.values(r.cases);
      const ratio=k=>n(combos.reduce((m,c)=>Math.max(m,peak(c,k)??-Infinity),-Infinity),3);
      return [r.id,s.width+'×'+s.length,s.depth,steel(s.bars?.x)+' / '+steel(s.bars?.y),
       ...['momentX','momentY','oneWayX','oneWayY','columnPunching','pilePunching'].map(ratio)];
    }),'X·Y 휨 및 일방향 전단, 기둥과 각 말뚝의 뚫림전단 비를 표시합니다. —는 해당 값이 없거나 검토 범위 밖입니다.');
  const trials=rows.filter(r=>r.layerStudy);
  if(trials.length){
    const value=v=>v?.unbounded?'NG':n(v?.ratio,3);
    contents(ctx,10,'파일캡 하부근 적층 방향별 검산','mm · 조합별 최대 소요 / 한계 비',
      ['위치','조건','바닥측','dX / dY','Mx','My','Vx','Vy','기둥','말뚝','NG','미검토'],
      [12,8,8,15,7,7,7,7,8,7,6,8],trials.flatMap(({id,layerStudy:s})=>
        [s.base,s.alternative].map((v,i)=>[id,i?'대조':s.assumed?'가정':'입력',v.firstLayer.toUpperCase(),pair(v.dx,v.dy),
          ...['momentX','momentY','oneWayX','oneWayY','columnPunching','pilePunching'].map(k=>value(v.peaks[k])),
          v.failures.length,v.incomplete.length])),
      '바닥면에 가까운 철근이 최하단입니다. 미지정은 X로 가정합니다. 대조는 재하별 동시 작용력과 방향별 철근을 고정하고 순서만 바꾼 미채택 결과입니다. NG와 미검토는 두께·간격·변형률·휨·전단의 강도 조합별 항목 수입니다. 지반·정착 등 별도 확인 항목은 제외합니다.');
    const details=rows.flatMap(({id,layerStudy:s})=>{
      if(!s)return groups.get(id).spec?[[id,'미검토','—','대응 기둥 확인 전 · 군말뚝 분배만 검토']]:[];
      const note=groups.get(id).spec.layerNote;
      return [...(note?[[id,'최초 기록','—',note]]:[]),
        ...s.additional.map(({id:k,combo})=>[id,s.alternative.firstLayer.toUpperCase(),combo,
          '반대 적층 추가 부족 · '+k+'　비 '+value(s.alternative.peaks[k])+' (조합 전체 최대)'])];
    });
    if(details.length)contents(ctx,10,'적층 근거와 반대 방향의 추가 부족','제작 전 확인',
      ['위치','구분','조합','원도 근거 · 대조 사유'],[14,10,18,58],details,
      '최초 기록은 원입력의 메모입니다. 방향을 바꾼 경우 현재 방향의 별도 근거가 필요합니다. 다른 적층의 부족은 해당 조합·항목이 적용안에서 NG가 아닌 경우만 표시합니다. 도면 우선순위·절단선 방향과 실제 철근 중심을 확인하세요.');
  }
  const piles=[];
  for (const r of rows) {
    const o=groups.get(r.id),s=o.spec??o;
    for (const [j,p] of s.piles.entries()) {
      const a=key(r).piles[j],b=r.cases.strength.piles[j];
      piles.push([r.id,j+1,n(p.x+(o.spec?o.centerX??o.x:0)),n(p.y+(o.spec?o.centerY??o.y:0)),
        n(a?.reaction),n(b?.reaction),n(val(p)),n(fine(r.plate)?.combos.service.reactions[j]),n(fine(r.spread)?.combos.service.reactions[j])]);
    }
  }
  contents(ctx,10,'말뚝 한 본별 좌표와 반력','mm · kN',['기초','순서','전역 X','전역 Y','강체 S','강체 U','원표 S','판 S','면 S'],
    [14,7,14,14,11,10,10,10,10],piles,'기초별 도면 좌표 순번. S는 사용, U는 완성 강도입니다. 원표 S는 위치로 대응한 참조값입니다. 판 S는 점 지지, 면 S는 두부와 재하 영역을 고려한 세분망 대안입니다.');
}

export function matPages(ctx) {
  const {v}=ctx,{rows,continuity}=v.foundations;
  const mats=rows.filter(r=>r.plate);
  const lines=rows.filter(r=>r.cases.service.lineRestraint);
  if (!mats.length&&!lines.length)return;
  ctx.start('매트·줄기초 해석');
  contents(ctx,11,'매트 격자와 반력 범위','kN/m · kN',
    ['위치','재하','망 m','셀 수','축강성','배율','최소','최대','변화','잔차'],[13,9,8,9,12,8,10,10,10,11],
    mats.flatMap(r=>[r.plate,r.spread].flatMap((s,i)=>(s?.passes??[]).flatMap((p,j)=>p.rows.map(a=>
      [r.id,i?'면':'점',p.h,p.cells,n(a.k,0),a.ratio??'입력',n(a.min),n(a.max),j?n(s.change,2):'—',a.error.toExponential(1)])))),
    '축강성 미입력 시 Dp ÷ 본당 면적을 기준으로 배율별 검토합니다. 점 모델과 면 분포 모델의 세분망 변화는 본별 반력 최대 변화량입니다. 실측 강성이나 지지력 확정값이 아닙니다.');
  contents(ctx,11,'매트 세분망 휨·전단','kN·m/m · kN/m',
    ['매트','접촉','Mx','My','Mxy','Qx','Qy','ϕMx','ϕMy','영역'],[13,8,10,10,10,10,10,10,10,9],
    mats.flatMap(r=>[r.plate,r.spread].filter(Boolean).map(p=>{
      const a=fine(p),z=a?.peaksByCombo?.strength;
      const d=p.passes?.at(-1);
      return [r.id,p===r.plate?'점':'면',...['Mx','My','Mxy','Qx','Qy'].map(k=>n(z?.[k]?.value)),
        n(p.x?.moment),n(p.y?.moment),d?d.loadedAreas+' / '+d.clipped:'미검토'];
    })),'U 조합 요소 중심 절댓값 극대의 부호를 보존합니다. ϕM은 기본 1m 띠 단면의 참고값입니다. 영역은 분포 면 수 / 매트 경계에서 잘린 수입니다. 국부 집중·비틀림·두부 접합 및 지반 상호작용 확인 전입니다.');
  const fields=rows.flatMap(r=>(r.fields?.rows??[]).map(z=>{
    const a=z.scope==='magnitude-only'?Math.abs(fine(r.spread)?.peaksByCombo?.strength[
      ({Mxx:'Mx',Myy:'My',Vxx:'Qx',Vyy:'Qy'})[z.axis]]?.value):null;
    return [r.id,pg(z.page),z.axis,z.count,n(z.printed,2),n(z.computed),n(a),n(z.ratio,2),z.unit];
  }));
  contents(ctx,11,'원표와 매트 단면력 범위 대조','절댓값 최대',
    ['위치','원표','성분','표본','인쇄','점 모델','면 모델','점 / 인쇄','단위'],[13,10,9,9,12,12,12,11,12],fields,
    '동일한 조합의 전체 화면 최댓값과 현 모델의 범위를 대조합니다. 회전축 불명은 보류합니다. 원서의 절점·벽 강역·주변판, 지점구속과 격자 일치가 확인되지 않아 특정 위치의 오차로 사용할 수 없습니다.');
  const studies=rows.filter(r=>r.study).map(r=>({r,s:r.study})),label=k=>k==='edge'?'경계 추가':'지점만';
  contents(ctx,11,'원해석 그림의 지점 배치 복원','관측점과 말뚝 수',
    ['매트','자료일','원표','본수','표식','대응','경계점','축각 °','외곽','강성 kN/m'],[11,13,9,7,7,7,9,9,11,17],
    studies.map(({r,s})=>[r.id,s.date,pg(s.servicePage),s.current,s.markers,s.count,s.boundary,n(s.angle),
      s.originalOutline?'복원':'현재',n(s.k)]),
    '원표 지점별 D+L 반력은 대조에만 사용합니다. 같은 상부 단면력과 본당 축강성을 유지해 재해석합니다. 경계점은 말뚝 본수에 포함하지 않습니다.');
  contents(ctx,11,'원해석 배치의 자료 한계','입력 확인',
    ['매트','원표','확인 사항'],[12,11,77],studies.flatMap(({r,s})=>
      [...s.holds,...s.rows.map(x=>x.error).filter(Boolean)].map(text=>[r.id,pg(s.servicePage),text])),
    '경계점은 점마다 동일한 축강성을 준 민감도 검토에만 포함합니다. 주변 구조의 실제 연속 구속이나 허용 지지력으로 사용할 수 없습니다.');
  const variations=studies.flatMap(({r,s})=>s.rows.filter(x=>!x.error).map(t=>({r,s,t})));
  for(const {r,s,t} of variations) {
    const ref=t.reference;
    const values=t.fields.map(x=>[pg(x.page),x.axis,x.unit,n(x.printed,2),
      n(r.fields?.rows.find(q=>q.axis===x.axis)?.computed),n(x.computed),n(x.delta),n(x.ratio,2)]);
    ctx.add(header(11,'원해석 배치 재검산 · '+short(r.id,25),label(t.key))+
      caption('대조 범위','D+L 반력 합계는 동일하게 표시된 점만 비교합니다. 단면력은 1.2D+1.6L 조합에서 각 성분 절댓값의 최댓값입니다. 위치별 동일성은 미확정입니다.')+
      grid(['지점 수','원표 합','계산 합','차이','지점당 절대차 평균','최소','최대'],[10,15,15,13,19,14,14],
        [[t.count,n(ref),n(t.total),n(ref==null?null:t.total-ref),n(t.meanAbs),n(t.min),n(t.max)]])+
      rule('모델','면적 '+n(t.area,2)+' m² · 점지지 분할 '+t.spacing.map(h=>n(h,3)).join(' → ')+' m · '+t.cells+'요소 · 지점반력 최대 변화 '+n(t.movement,2)+' kN')+
      rule('평형','수직력·양축 모멘트 상대 잔차 '+n(t.errorRatio,4)+' · 별도 경계 반력 합 '+n(t.boundaryReaction)+' kN')+
      (values.length?grid(['원표','성분','단위','인쇄','현재','복원','차이','복원 / 인쇄'],[11,11,14,13,13,13,12,13],values):'')+
      note('현재와 복원 모두 중심 집중하중 기준입니다. 원표와 연결되지 않은 경계 반력은 산입하지 않습니다. 전역축과 '+n(s.angle)+'° 차이가 나는 경우 각 셀의 모멘트 텐서와 전단 벡터를 회전한 뒤 최댓값을 구한 축 가정입니다.',true)+
      alertLine('실제 지반 강성, 원해석 격자와 상부 재하 위치가 확정되기 전까지 설계 판정에 반영하지 않습니다.'));
  }
  contents(ctx,11,'원해석 지점별 반력 차이','D+L · kN, 좌표 mm',
    ['매트','배치','구분','번호','X','Y','원표','복원','차이'],[11,11,9,7,14,14,11,12,11],
    variations.flatMap(({r,t})=>t.actions.map(x=>[r.id,label(t.key),x.boundary?'경계':'표식',x.i+1,
      n(x.x),n(x.y),n(x.printed),n(x.computed),n(x.delta)])),
    '좌표는 원도에서 판독한 지점입니다. 현재 도면의 말뚝 식별번호와 다릅니다. 경계점은 별도 축스프링 가정입니다.');
  contents(ctx,11,'일렬 말뚝의 별도 구속 필요량','S · kN·m',
    ['위치','형식','본수','잔여 Mx','잔여 My','본당 모멘트','축반력 산출'],[16,13,10,15,15,16,15],lines.map(r=>{
      const q=r.cases.service,t=q.lineRestraint;
      return [r.id,r.mark,r.count,n(t.requiredMx),n(t.requiredMy),n(t.meanHeadMoment),q.piles.length];
    }),'강체 회전 구속이 필요한 경우 말뚝별 축력은 보류합니다. 본당 잔여 모멘트는 필요한 구속의 크기이며 두부 용량 검토를 대신할 수 없습니다.');
  const changes=rows.flatMap(r=>r.variants.map(t=>[r.id,t.mark,r.count,t.count,t.diameter,n(r.cases.service.max),n(t.cases?.service?.max),short(t.source,40)]));
  contents(ctx,11,'개정 도면의 배치 대안','mm · kN',['위치','개정','기본','개정','지름','S 기존','S 대안','자료'],
    [13,12,8,8,8,10,10,31],changes,'별도 도면의 말뚝 규격과 배치로 바꿨을 때의 비교입니다. 이 표의 대안은 본 계산의 말뚝 수·지지력·판정에서 제외합니다.');
  contents(ctx,11,'인접 기초 연결에 따른 민감도','가정별 최대 반력 kN',
    ['구역','기초','가정 춤','본수','독립','강체 연결','판 연결','허용'],[13,15,13,9,13,13,13,11],
    continuity.flatMap(c=>c.variants.flatMap(s=>s.groups.map(t=>{
      const f=rows.find(q=>q.id===t.id);
      return [c.id,t.id,s.depth,f.count,n(f.cases.service.max),n(t.high),n(t.fine),n(s.limit)];
    }))),
    '연결 형상이 확인된 영역에 한해 동일 두께 판으로 가정합니다. 철근 연속성과 실제 단차는 별도입니다. 원안과 합산하지 않습니다. 평면 중첩으로만 추정된 구역은 제외합니다.');
}

export function foundationDetails(ctx) {
  const {rows,ground}=ctx.v.foundations;
  const notes=rows.flatMap(r=>r.strips?.rows??[]);
  const anchors=rows.flatMap(r=>[...r.anchorage?.rows??[],...r.upper?.rows??[]].map(t=>({id:r.id,...t})));
  if (notes.length||anchors.length)ctx.start('기초 배근과 정착');
  contents(ctx,12,'기초판 방향별 기본근','mm²/m · mm',['위치','축','면','기본근','배근량','최소량','부족','간격안','발생 조건'],
    [14,7,8,15,11,11,10,10,14],notes.map(x=>[x.id,axis(x.axis),x.face==='top'?'상':'하',x.bar?'D'+x.bar+'@'+x.spacing:'—',
      n(x.area),n(x.requiredArea),n(x.deficit),x.deficit>0?x.spacing10:'—',x.applicability==='conditional'?'조건부':state[x.status]]),
    '균일 두께 및 인장면 가정의 1 m 띠 기준. 양면 합산 적용과 추가근 연속 여부는 별도 확인합니다. 간격안은 재설계 검토값이며 정착과 시공 간섭을 확인하기 전입니다.');
  if (anchors.length){
    const hit=(a,k)=>a.filter(x=>x.branch===k).length;
    const all=Object.keys(branch);
    ctx.add(header(12,'철근 정착의 위치별 분기','mm')+
      caption('위험단면','기둥·벽체의 지지면부터 기초 외단까지의 여유에 측면 피복을 반영합니다. 배치도상 경계가 이어지는 경우 단차와 실제 절단 위치가 우선합니다.')+
      grid(['방향','전체','직선','갈고리','조건부','길이 부족','기타 확인'],[18,12,12,14,14,14,16],['top','bottom'].map(k=>{
        const set=anchors.filter(x=>x.face===k);
        return [k==='top'?'상부':'하부',set.length,...all.map(t=>hit(set,t))];
      }))+note('표의 직선과 갈고리는 가정한 끝단 길이의 대조입니다. 실제 피복·구속·철근 직경과 구부림 높이 및 시공 허용오차를 추가로 확인합니다.',true)+
      rule('대조 순서','직선 길이 확보 → 표준갈고리 검토 → 피복·구속 조건 검토 → 단부 재배치 또는 연속 정착 필요')+
      alertLine('조건부 및 길이 부족 위치를 먼저 수록합니다. 연결부가 실제로 연속인지 확인하기 전에는 인접 기초의 길이를 사용하지 않습니다.'));
  }
  const rank={short:0,conditionalHook:1,review:2,hook:3,straight:4};
  const label=t=>axis(t.axis)+(t.side===1||t.side==='+'?'+':'−');
  contents(ctx,12,'기초 정착 검토표','mm',['기초','지지','면','축','지름','가용','직선','갈고리','피복 불리','분기'],
    [14,14,6,6,7,10,10,10,11,12],anchors.sort((a,b)=>rank[a.branch]-rank[b.branch]).map(t=>
    [t.id,t.supportId,t.face==='top'?'상':'하',label(t),t.bar,n(t.availableStraight),n(t.straightRequired),n(t.hookRequired),
      n(t.hookUnconfined),branch[t.branch]]),
    '측면 피복 미확정 시 가용 길이는 도면의 최소 조건을 사용한 상한입니다. 표의 방향은 기초 배치축입니다.');
  if(!ground)return;
  ctx.start('지반 바닥판과 실별 하중');
  const {loads:a,sections,extension:h,maps}=ground;
  ctx.add(header(13,'지반 지지 바닥판과 수압','m² · kPa')+
    caption('지반판 검산',state[ctx.v.summary.ground?.status]+' · 면적·하중 분리 '+(a.groundMatched?'확인':'미확인')+' · 각 판은 바닥판 대수에 포함합니다.')+
    caption('분리 원칙','지반판 순면적 '+n(a.area,3)+' m². 상부 골조에 다시 넣지 않습니다. 매트에 직접 작용하는 실별 하중은 기초에서 합산합니다.')+
    grid(['판 자중','하부 수압','순 상향','D 계수','H 계수','계수 순상향'],[17,17,17,14,14,21],
      [[n(a.self,3),n(a.pressure,3),n(a.net,3),a.waterCase?.dead,a.waterCase?.pressure,n(a.waterCase?.q,4)]])+
    grid(['간격','주 ϕM','부 ϕM','주 ϕV','부 ϕV','주 철근량','주 최소량'],[13,14,14,13,13,16,17],sections.map(t=>
      [t.spacing,n(t.major?.moment,2),n(t.minor?.moment,2),n(t.major?.shear),n(t.minor?.shear),n(t.major?.area),n(t.major?.requiredArea)]))+
    note('단위 폭 M은 kN·m/m, V는 kN/m, 철근량은 mm²/m입니다. 추가근은 도면에 표시된 구간에 한해 확인합니다. 배수 중단과 시공 중 부력은 별도 조건입니다.')+
    (maps?.length?grid(['원표','방향','조합','값 수','최소','최대','기준 크기'],[12,11,20,13,14,14,16],
      maps.map(m=>[pg(m.page),m.axis,m.combo,m.count,m.min,m.max,n(m.reference,2)]))+note('원서 분포도의 표시 셀과 범례 대조입니다. 현재 평면 좌표에 직접 대입하지 않습니다.'):'')+
    (h?rule('연장 기준','기본 양끝 각 '+n(h.eachEnd)+' mm · 단차부 조건별 각 '+n(h.topEnd)+' mm'):''));
  contents(ctx,13,'추가근 표시선과 끝단 연장','mm',['표시','방향','도면 길이','연장 합계','단차부','위치 확인'],
    [16,10,18,18,18,20],ground.rows.map(t=>[t.id,axis(t.axis),n(t.drawn),n(t.extended),n(t.atStep),t.ambiguous?'중복 확인':'배근 확인']));
  contents(ctx,13,'실별 직접 재하','kN · m²',['매트','용도','면적','추가 D','상한 L','하한 L','인접부 면적'],[15,17,12,14,14,14,14],
    (a.rooms??[]).map(t=>[t.groupId,t.mark,n(t.area,2),n(t.dead),n(t.live),n(t.liveLow),n(t.adjacent,3)]),
    '실별 면적에서 기둥·설비 공제부를 제외합니다. 전면 재하와 장비 영역 재하의 차이는 가정별 민감도입니다. 인접동 지지는 별도입니다.');
}
