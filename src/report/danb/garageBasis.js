import {edits} from '../../design/garage/details.js';
import {interfacePages} from './garageInterfaces.js';
import { esc,header,note } from './reportKit.js';
import { alertLine,rule,stats,short } from './projectLayout.js';
import { state,type,n,pc,grid,caption,contents } from './garageLayout.js';

export function coverPage(ctx) {
  const {v,result:r,index,edition,name}=ctx;
  const {counts,checks}=v.summary;
  const toc=index.map(([k,p])=>'<a href="#pj-page-'+p+'">'+esc(k)+'<b>'+p+'</b></a>').join('');
  const size=Object.entries(v.summary.families).map(([k,x])=>[type[k],x.counts.total,x.counts.NG,x.counts.NOT_CHECKED,
    x.counts.REVIEW,x.checks.NG,x.checks.NOT_CHECKED]);
  return '<div class="pj-kicker">DANB　/　구조계산서　·　'+esc(edition)+'</div><div class="pj-name">'+esc(short(name,65))+'</div>'+
    stats([['골조',v.members.length,'보와 기둥'],['검토 대상',counts.total,'벽·판·접합·기초 포함'],
      ['불충족',counts.NG,'대표 상태',true],['미검토',counts.NOT_CHECKED,'대표 상태',true]])+
    alertLine('검토용 · 발행 보류　이 계산서는 중력하중과 지정한 시공 단계의 재해석 기록입니다. 지반·말뚝 지지조건과 횡력 설계, 제작·시공 상세 확인 후 책임구조기술자 검토가 필요합니다.')+
    header(1,'판정 및 읽는 방법','단위 kN · m · MPa')+
    grid(['대상','위치 수','NG','미검토','확인','항목 NG','항목 미검토'],[18,12,12,12,12,16,18],size)+
    note('대표 상태 우선순위는 NG, 미검토, 확인, OK입니다. 용량이나 입력이 없는 대상은 미검토 1건을 남깁니다. 전체 '+n(checks.total,0)+'개 세부 항목 중 NG '+checks.NG+'개, 미검토 '+checks.NOT_CHECKED+'개입니다. 선택하지 않은 가정과 별도 민감도는 본 판정에서 분리했습니다.')+
    header(0,'찾아보기','항목 선택 → 해당 쪽')+'<div class="pj-toc">'+toc+'</div>'+
    caption('개정 연결',r.trial?'원안 '+r.base.summary.counts.NG+' → 변경안 '+r.trial.summary.counts.NG+'개 NG · 결과는 검토용 사본에만 반영':'원안 단독 검토')+
    '<div class="pg-hash">ID　'+esc(v.id)+'</div>';
}

export function basisPages(ctx) {
  const {g,v,result,comment}=ctx,m=g.material,a=v.ledger,q=result.context??{};
  const early=g.sequence==='floor';
  ctx.start('설계 조건과 모델 범위');
  ctx.add(header(2,'설계 조건과 판단 범위','입력 기준')+
    caption('대상',q.scope||'지정된 주차장 및 연결 구조의 중력하중 검토')+
    caption('출처',q.reference??q.drawing??'사용자 입력 모델')+
    caption('기준',q.standard??'원계산서별 적용 판본 및 부재별 입력 확인. KDS 14 20 20·22·24·52·70과 PC 제작·시공 상세의 적용 조건 별도 확인')+
    grid(['층','표고 mm','보','기둥','벽체','판','계단','도면'],[12,14,11,11,11,11,11,19],
      g.layout.levels.map(l=>[l.id,n(l.z),l.beams.length,l.columns.length,l.walls.length,l.slabs.length,l.stairs?.length??0,l.sheet]))+
    note('수직재 수는 해당 층에서 시작하는 부재입니다. 층별 보와 바닥판은 그 층의 좌표에 놓입니다. 동 경계와 직접 지지 바닥판은 독립 경계로 구분합니다.')+
    rule('재료 기본값','fck '+m.fc+' MPa　Ec '+m.ec+' MPa　단위중량 '+m.weight+' kN/m³ · 부재별 단면 및 PC·기초 개별 사양 우선')+
    caption('모델',v.scope.nodes+' 절점 · '+v.scope.elements+' 요소. 3차원 선형 탄성 골조, 편심 강체팔과 지점면, 벽체의 수직 분담 폭 및 연결 보. 슬래브는 개구부를 제외한 띠 분배를 사용합니다.')+
    caption('설치 순서',early?'층별 거치 시 새 PC 보는 비합성 단면, 완료한 층은 합성 단면을 적용합니다. 자중 효과는 누적하고 작업 하중은 거치 중인 층에만 적용합니다.':'골조 전체 동시 거치와 완성 강성의 증분을 별도로 검토합니다.')+
    caption('한계','벽체의 면내 거동과 토압·수압을 포함한 3차원 조합, 풍·지진·비선형 및 장기거동, 실제 양중·동바리·기초 상호작용은 별도 검토합니다.')+
    (comment?note('검토자 의견　'+short(comment,300),true):''));
  const alerts=[...v.members,...v.joints].filter(r=>r.centerSensitivity);
  if (alerts.length) {
    const adverse=alerts.filter(r=>r.status!=='NG'&&r.centerSensitivity.status==='NG');
    ctx.start('도면·계산서 차이');
    ctx.add(header(2,'PC 기둥 주근 위치 대조','조건부 민감도')+
      rule('계산 방법','같은 축력·이축 모멘트 및 전단 조합에서 단면의 주근 중심만 바꿔 검산합니다. 중간층은 부분 거치 조합마다 주근군 단면계수와 지배 압축력을 계산합니다.')+
      grid(['구분','대상 수','기준 NG','대안 NG','신규 NG'],[28,18,18,18,18],['기둥','중간층'].map((title,i)=>{
        const set=alerts.filter(r=>i?r.method==='panel':r.kind==='column');
        return [title,set.length,set.filter(r=>r.status==='NG').length,set.filter(r=>r.centerSensitivity.status==='NG').length,
          set.filter(r=>r.status!=='NG'&&r.centerSensitivity.status==='NG').length];
      }))+
      note('단위 mm · 일람 형상과 원표 가정이 일치하지 않습니다. 아래는 주근 중심 변경으로 새로 드러난 부족 위치입니다.')+
      grid(['위치','형식','기준 → 도면','항목','소요','한계','비'],[17,15,15,21,11,11,10],adverse.slice(0,14).map(r=>{
        const x=r.centerSensitivity,p=x.peak;
        return [r.id,r.mark,(x.referenceMm??r.application?.center)+' → '+x.centerMm,p?.label,n(p?.demand),n(p?.capacity),n(p?.ratio,3)];
      }))+alertLine('총 '+adverse.length+'개 위치. 적용 상세 확인 전 제작·시공용으로 사용할 수 없습니다. 모든 대안 NG는 후속 검토표에 별도 수록합니다.'));
  }
  contents(ctx,2,'직접 변경한 프로젝트 상세','최초 입력과 대조',
    ['구분','위치','변경 항목','최초','변경','단위'],[16,15,23,17,17,12],
    edits(g).map(x=>{
      const value=a=>x.code==='firstLayer'?(a?a.toUpperCase():'미지정'):a??'미확정';
      return [x.title,x.id,x.label,value(x.before),value(x.value),x.unit];
    }),
    '이 값은 검토 시작 전의 입력 변경입니다. 원표 대조용 PC 일람은 최초 수치를 유지합니다. 제작 조건과 지반의 현장 확인이 필요합니다.');
  interfacePages(ctx);
}

export function garageAnalysis(ctx) {
  const {v,g}=ctx,a=v.ledger,t=v.foundations.totals;
  ctx.start('하중 산정과 시공 단계');
  const z=g.zones.map(row=>{
    const group=v.panels.filter(r=>r.load.zone===row.id&&!r.ground);
    const wet=[...new Set(group.map(r=>n(r.load.values.E,4)))];
    return [row.id,row.title,n(group.reduce((s,r)=>s+r.area,0)),wet.length?wet.join(' / '):n(row.wet,3),n(row.finish,3),n(row.soil,3),
      n(row.live,3),n(row.designLive,3),n(row.work,3)];
  });
  contents(ctx,3,'구역별 단위면적 하중','m² · kN/m²',['구역','용도','전달 면적','판 E','마감','토사','골조 L','판 L','작업 W'],
    [11,22,12,10,9,8,10,9,9],z,'중공판은 제작 단면과 덧침으로 E를 산출합니다. 같은 구역에 여러 제품이 있으면 자중을 나란히 표시합니다. 지반·매트 직접 재하는 골조 전달 면적에서 뺍니다.');
  ctx.add(header(3,'하중 전달과 전체 평형','kN · m²')+
    stats([['전달 순면적',n(a.area,2),'개구부 제외'],['미연결',n(a.openArea,3),'강도 산정 제외',a.openArea>1e-6],
      ['경계 편심',n(a.offsetArea,2),'상세 확인',a.offsetArea>0]])+
    rule('골조 하중','층별 순면적 × 단위하중 → 지지선 반력·편심 → 골조 자중과 합산. 기둥·벽체 길이와 단면을 적용하며 보와 판 중복체적을 공제합니다.')+
    grid(['항목','타설·자중 E','추가 D','골조 L','시공 W'],[28,18,18,18,18],
      [['보 순자중',n(a.beams),'—','—','—'],['기둥',n(a.columns),'—','—','—'],['벽체',n(a.walls),'—','—','—'],
       ...[['바닥판',a.plates],['기타',a.extra],['미연결',a.open],['전체',a.total],['인접 구조 직결',a.bypass]].map(([k,b])=>[k,...['E','D','L','W'].map(x=>n(b[x],2))]),
       ...[['골조 재하','applied'],['지점 반력','reaction'],['평형 오차','diff']].map(([name,k])=>[name,...['E','D','L','W'].map(x=>k==='diff'?a.balance[x][k].toExponential(1):n(a.balance[x][k],2))])])+
    caption('검산','반력 + 인접 구조 직결분 − 전체 재하량. W의 전체 값은 층별 작업 하중의 장부 합계입니다.')+
    caption('조합','S = E + D + L, U = 1.2(E + D) + 1.6L, D = 1.4(E + D), C = 1.2E + 1.6W. 판과 PC 각 제조 계산표는 해당 검토의 단계별 별도 계수를 따릅니다.')+
    grid(['골조 사용 반력','기초 할당','인접 구조','미대응 지점','말뚝 분배','전체 말뚝'],[20,17,17,16,15,15],
      [[n(t.allFixed),n(t.assigned),n(t.tower),v.foundations.unmatched.length,t.calculated,t.all]])+
    alertLine('기초 자중과 실별 직접 하중은 기초 단계에서 더합니다. 설계 지지력과 현장 확인 지지력을 구분하고, 일렬 배치의 회전 구속과 들림·인발·수평력 분배를 검토해야 합니다.'));
  const overlap=a.overlap;
  if(overlap?.rows.length)contents(ctx,3,'수직재와 수평재의 자중 중복 공제','m³ · kN',
    ['층','부재','체적','자중','도심 X m','도심 Y m','관련 보','관련 판'],[8,13,10,10,12,12,17,18],
    overlap.rows.map(q=>[q.level,q.id,n(q.volume,4),n(q.deducted,3),n(q.centroid[0],3),n(q.centroid[1],3),
      short(q.beams.join(' · '),36),short(q.slabs.join(' · '),36)]),
    '교집합의 합집합 체적 '+n(overlap.volume,4)+' m³. 기둥 '+n(overlap.columns,2)+' kN, 벽체 '+n(overlap.walls,2)+' kN 공제. 겹침이 확인된 수직재에서 한 번만 공제하고 도심 편심을 반영합니다. 제작·단차 조건 미확정 범위는 공제하지 않습니다.');
  const cases=v.diagnostics.flatMap(q=>q.cases.map(c=>[q.level??q.stage,c.key,q.free,n(-c.applied[2]),n(c.support[2]),
    n(c.maxNodalUzMm,3),c.rel.toExponential(2),q.minPivot.toExponential(2)]));
  contents(ctx,4,'해석 단계와 평형 잔차','kN · mm',['층','작용','자유도','하향력','반력','최대 |Z|','상대 잔차','최소 피벗'],
    [13,8,12,15,15,13,12,12],cases,'수직 변위는 각 재하 단계에서 생긴 증분의 절댓값 최댓값입니다. 본 표만으로 사용성 변위를 판정할 수 없습니다. 완성 후 마감과 활하중을 별도로 풉니다.');
  if (v.foundations.unmatched.length) contents(ctx,4,'미대응 지점','기초 별도',
    ['식별자','근원','X mm','Y mm','N kN','Mx','My'],[19,16,13,13,13,13,13],
    v.foundations.unmatched.map(r=>[r.id,r.sourceId,n(r.x),n(r.y),n(r.N),n(r.Mx),n(r.My)]));
  const tower=new Map();
  for (const r of v.foundations.tower) {
    const k=r.level+'　'+r.to,d=tower.get(k)??{n:0,N:0,slab:0};
    d.n++;d.N+=r.N;if(r.area)d.slab+=r.N;tower.set(k,d);
  }
  contents(ctx,4,'인접 구조와 기초 경계','사용 반력 kN',['층 · 대상','연결 수','판 직결','골조 경계','합계'],[25,14,20,20,21],
    [...tower].map(([k,r])=>[k,r.n,n(r.slab),n(r.N-r.slab),n(r.N)]),
    '동별 상부 구조와 경계 강성은 별도 모델이 필요합니다. 이 반력은 주차장 기초의 말뚝 반력으로 중복 분배하지 않습니다.');
}
