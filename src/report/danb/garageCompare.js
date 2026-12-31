import {centroidFigure} from './garageEvidencePlots.js';
import {header,note,esc} from './reportKit.js';
import {alertLine,rule,short} from './projectLayout.js';
import {contents,grid,caption,n,state,pc,family,type,pg,pair,placed} from './garageLayout.js';
import {category,controls,governing} from '../../design/garage/summary.js';
import {capStudy,spatialStudy} from '../../design/garage/capStudy.js';
import {garageTrace} from '../../design/garage/trace.js';

const refKind={beam:'보',column:'기둥',pile:'말뚝'};
const fieldName={positiveKNm:'M+',negativeKNm:'M−',shearKN:'V',compressionKN:'P',mxKNm:'Mx',myKNm:'My',shearXKN:'Vx',shearYKN:'Vy'};
const altName={'horizontal-shear-minimum':'수평 최소','worksheet-lattice-projection':'래티스','worksheet-curve':'상관도','worksheet-centroid-bisection':'철근군'};
const item=(r,x)=>[pg(x.page??r.page),r.mark,r.position??r.kind??r.id,short(x.label??x.id,41)];
const diff=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)?x-y:null;

export function comparisonPages(ctx) {
  const {result,v,g}=ctx,ref=result.reference,a=ref.summary.filter(x=>x.forms);
  const b=Object.entries(v.demand.summary).filter(([,s])=>s.total>0);
  if (!a.length&&!b.length)return;
  ctx.start('원표 재현과 차이 분석');
  ctx.add(header(14,'두 가지 대조를 구분해 읽기','원표와 현재 모델')+
    caption('입력 재현','원 계산표에 기재된 치수·재료·하중으로 식을 다시 계산하고 각 인쇄 자릿수의 절반 이내인지 검사합니다. 배치별 재해석 결과와 구분합니다.')+
    grid(['구분','값 수','일치','추정식','입력폭','잔여','제외'],[22,13,13,13,13,13,13],
      a.map(s=>[family[s.family],s.printed,s.matched,s.method,s.resolution,s.different+s.missing,s.duplicate+s.fitted]))+
    note('추정식은 철근군 도심과 단측 1% 축력 잔차로 종료한 방식, 이산 상관도, 래티스 경사 길이, 벽체 최소 수평철근량, 원형 말뚝 면적분율 등 원표 방식으로 재현한 값입니다. 입력폭은 입력 반올림 범위, 제외는 중복 또는 원자료에서 계수를 추정한 값입니다. 원 해석기 설정은 미확정입니다.',true)+
    caption('배치 재계산','보는 구간별 포락, 기둥은 축력·이축 휨과 방향별 전단의 각 지배 조합, 말뚝은 위치가 대응한 반력을 비교합니다.')+
    (b.length?grid(['범위','항목','대응','비율 가능','절대차율 중앙','증가','감소'],[14,13,13,15,19,13,13],
      b.map(([k,s])=>[refKind[k],s.total,s.located,s.relativeCount,pc(s.medianAbs),s.high,s.low])):'')+
    rule('차이 정의','차이 = 현재 − 원표. 비율은 원표가 양수인 행만 산출합니다. 원표 보의 상·하부 및 기둥 모멘트는 크기로 대조합니다.')+
    alertLine('같은 부호의 최대값 대조는 동일 해석 절점에서의 오차가 아닙니다. 개구부, 부재 끝구속, 단차, 배치 개정, 하중 조건 및 조합을 확인해야 합니다.'));
  const all=ref.rows.flatMap(r=>r.comparisons.map(x=>[r,x]));
  const open=all.filter(([,x])=>['missing','different','resolution'].includes(x.group));
  contents(ctx,14,'원계산서와 차이가 남은 항목','계산 − 원표',
    ['원표','형식','구간','항목','인쇄','계산','차이','단위','구분'],[9,11,13,21,10,10,10,8,8],
    open.map(([r,x])=>[...item(r,x),n(x.printed,x.digits),n(x.computed,Math.min(7,x.digits+2)),n(x.delta,Math.min(7,x.digits+2)),x.unit,
      x.withinResolution?'입력폭':x.group==='missing'?'보류':'차이']),
    '입력폭도 직접 일치에서 제외합니다. 원표 추정으로 표시한 뚫림전단은 절편 분율과 위험단면 위치의 추가 근거가 필요합니다.');
  contents(ctx,14,'계산 방식에 따른 차이','정밀값과 원표 재현',
    ['원표','형식','구간','항목','인쇄','정밀','추정','방식'],[9,11,13,22,11,11,11,12],
    all.filter(([,x])=>x.group==='method').map(([r,x])=>[...item(r,x),n(x.printed,x.digits),n(x.independent??x.computed,3),
      n(x.worksheet?.value??x.computed,3),altName[x.worksheet?.method]??'위험면']),
    '원자료가 제공하는 계산법을 추정한 보조 대조입니다. 실제 설계는 개별 철근 평형과 현재 적용 조건으로 계산합니다. 상관도 분할·전이구간 설정이 달라질 수 있습니다.');
  contents(ctx,14,'인쇄 자릿수의 영향','입력 오차 전파',
    ['원표','형식','출력 항목','인쇄','기준 계산','계산 하한','계산 상한','입력값'],[8,10,15,11,12,12,12,20],
    all.filter(([,x])=>x.group==='resolution'&&x.inputBand).map(([r,x])=>[
      pg(x.page??r.page),r.mark,short(x.label??x.id,25),n(x.printed,x.digits),n(x.computed,4),
      n(x.inputBand[0],4),n(x.inputBand[1],4),short(x.inputResolution?.map(a=>a.id+' '+n(a.value,a.digits)).join(' · ')??'원표',55)]),
    '입력 자릿수에 따른 출력 범위와 원표가 겹친 항목입니다. 해당 표 전체의 동시 재현은 확인 전입니다. 직접 일치에서 제외하며 입력을 역산해 바꾸지 않습니다.');
  const common=all.filter(([,x])=>x.commonCentroid);
  contents(ctx,14,'PC 보 강선 도심의 표시 정밀도','원표만 대조 · mm',
    ['형식','도심 출처','표시값','가닥','검산 예시','전체 / 변동','입력폭','예시 수','처리'],
    [13,10,8,7,15,13,8,9,17],
    ref.rows.flatMap(r=>{
      const a=r.comparisons.filter(c=>c.commonCentroid);
      if(!a.length)return [];
      const c=a[0],p=c.inputResolution[0],t=c.commonCentroid;
      return [[r.mark,pg(p.page),p.value.toFixed(p.digits),t.count,n(t.mm,9),t.verified+' / '+t.moved,a.length,t.hits,'설계 미반영']];
    }),
    '표시 단위를 가닥 수로 나눈 간격으로 인쇄 범위 안을 검사했습니다. 예시 수는 전체 대조값이 동시에 맞는 표본 수입니다. 변동은 예시 도심에 따라 변한 값 수입니다. 연속 구간의 해나 제작 배치를 확정하지 않으며 원입력과 내력을 유지합니다.');
  centroidFigure(ctx,common);
  contents(ctx,14,'공통 도심에서 재계산한 원표 항목','입력폭 · 직접 일치 제외',
    ['원표','형식','항목','인쇄','기준 계산','예시 계산','단위'],
    [10,14,28,12,14,14,8],
    common.map(([r,x])=>[pg(x.page),r.mark,short(x.label,48),n(x.printed,x.digits),
      n(x.computed,Math.min(8,x.digits+3)),n(x.commonCentroid.computed,Math.min(8,x.digits+3)),x.unit]),
    '기준 계산에는 표에 기재된 도심을 사용했습니다. 입력 정밀도의 영향은 원래 차이를 지우지 않고 별도로 기록합니다. 개별 가닥 위치·피복·도입 응력과 시공 단계의 검토에는 이 예시를 사용하지 않습니다.');
  const transfers=all.filter(([,x])=>x.transferStudy);
  if(transfers.length){
    const yes=x=>x==null?'—':x?'양립':'차이';
    contents(ctx,14,'중공판 거치 전단 · 전달 구간 가설','원표 전용 · 설계 미반영',
      ['원표','형식','d / Lt','Δ 인쇄','Δ 대표','Δ 직경별','증분 폭','합 인쇄','합 가설','합 대조'],
      [8,12,14,9,9,10,9,9,10,10],transfers.map(([r,x])=>{
        const l=x.transferStudy;
        return [pg(x.page),r.mark,pair(l.depthMm,l.transferMm),n(l.printedIncrementKN,3),
          n(l.addedKN,4),n(l.separateAddedKN,4),yes(l.intervalCompatible),n(x.printed,x.digits),
          n(l.valueKN,4),yes(l.nominalMatch)];
      }),
      'd와 Lt는 PC 유효깊이와 전달길이(mm)입니다. 받침에서 d만큼 전달된 긴장력 Pe·d/Lt와 웹 면적 Σbw·h 가정으로 전단 증분(kN)을 계산했습니다. Δ 대표는 하부 첫 지름, Δ 직경별은 강선별 전달길이를 적용합니다. 증분 폭은 두 인쇄값의 차이 범위와 대조하고 합은 대표식에 공칭 폭 전단을 더한 값입니다. 양립도 미확정으로 남깁니다.');
    contents(ctx,14,'전달 구간 대조의 적용 조건','발행 보류',
      ['원표','형식','Nu (kN)','Ag (mm²)','순단면식 대비','해석 조건 및 보류 사유'],
      [8,12,10,12,21,37],transfers.map(([r,x])=>{
        const l=x.transferStudy;
        return [pg(x.page),r.mark,n(l.nuKN,2),n(l.webAreaMm2),l.reason??'보류',l.hold];
      }),
      '지름별 부착 시작점과 원표의 축력·단면 정의가 필요합니다. 기재된 가설을 시공 전단 내력이나 직접 일치 건수에 더하지 않습니다.');
  }
  const sorted=ref.rows.filter(r=>r.limits?.checks.length);
  const bar=q=>q?'D'+q.diameter+'@'+q.spacing:'—';
  contents(ctx,14,'벽체 정렬표의 최소량과 배치 비교','원표 전용 · mm²/m',
    ['원표','층 · 형식','방향','표 두께','표 배치','하한','제공','일람 배치','일람 두께','상태'],[8,14,7,9,13,9,10,13,10,7],
    sorted.flatMap(r=>{
      const q=g.walls.references.find(w=>w.id===r.id),s=g.walls.schedule[r.mark];
      return r.limits.checks.map(c=>{
        const x=c.id.startsWith('horizontal')?'h':'v';
        return [pg(q.page),q.level+' · '+q.mark,x==='h'?'수평':'수직',q.thickness,bar(q.provided?.[x]),n(c.demand,2),
          n(c.capacity,2),bar(s?.[x]),s?.thickness,state[c.status]];
      });
    }),
    '수평 필요량에는 최소량이 반영됩니다. 표 배치로 확인한 하한 부족은 실제 배치의 판정과 분리합니다. 높이·정착과 면내 전단 재검토가 필요합니다.');
  contents(ctx,14,'벽체 정렬표와 실제 도면의 구분','kN · mm',
    ['원표','층 · 형식','소요 V','½φVc 상한','배치 위치','도면 두께','현재 검토','상태'],[7,13,10,13,13,11,25,8],
    sorted.flatMap(r=>{
      const q=g.walls.references.find(w=>w.id===r.id);
      const a=v.walls.filter(c=>c.mark===q.mark&&c.level===q.level);
      return (a.length?a:[null]).map(w=>[pg(q.page),q.level+' · '+q.mark,n(q.shear?.value),n(r.limits.threshold,2),
        w?.id,w?.width,short(w?(governing(w)?.label??w.holds[0]):'위치 미확정',34),w?state[w.status]:'—']);
    }),
    '해당 층과 부호의 위치를 표시합니다. 비교한 전단력은 정렬표에만 적용됩니다. 현재 검토는 모델과 면외 검토의 대표 상태이며 원표의 동일 해석점 또는 동시 조합은 미확정입니다.');
  const resistance=ref.rows.filter(r=>r.family==='cap'&&r.overturning?.length);
  contents(ctx,14,'원표의 반력과 전도 저항 자중계수','kN/m³ · kN · m · kN·m',
    ['원표','형식','조합','단위중량','자중','반력계수','저항계수','팔 X / Y','저항 X','저항 Y'],[7,15,7,11,9,9,9,13,10,10],
    resistance.flatMap(r=>r.overturning.map(c=>[pg(r.page),r.mark,c.purpose==='service'?'사용':'강도',n(c.unitWeight,5),
      n(c.weight,2),n(c.reactionFactor,2),n(c.factor,2),n(c.armX,3)+' / '+n(c.armY,3),n(c.Rx,2),n(c.Ry,2)])),
    '직사각형 기초판의 자중에 전도 저항용 계수와 해당 방향의 중심 팔길이를 곱합니다. 말뚝 반력용 계수와 구분합니다. 원표 재현에 쓴 단위중량과 계수는 실제 배치의 설계 입력에 전용하지 않습니다.');
  const demand=v.demand.groups.filter(r=>r.kind==='beam').flatMap(r=>r.fields.map(x=>[pg(r.page),r.mark,r.position,r.count,
    fieldName[x.key],n(x.reference,2),n(x.computed,2),pc(x.relative),x.member]));
  contents(ctx,14,'보 부호별 설계력 포락의 차이','kN · kN·m',
    ['원표','부호','구간','개수','성분','원표값','재해석','차이율','최대 위치'],[9,13,14,7,7,11,11,11,17],demand,
    'RC 보는 일람 부호와 폭·춤, 검토 구간이 같은 부재만 묶습니다. PC 보는 제작 표준 경간의 재산정값과 비교합니다. 위치 미확정 또는 구간이 다른 항목에는 대입하지 않습니다.');
  const companion=v.demand.companions??[];
  contents(ctx,14,'구간별 배근이 같은 별도 일람','가설 대조 · 산정 제외',
    ['원표','계산 부호','일람','실제 부호','구간','폭×춤','대상','대조 범위'],[9,11,8,13,13,11,8,27],
    companion.map(r=>[pg(r.page),r.mark,pg(r.link.page),r.link.mark,r.position,r.link.widthMm+'×'+r.link.depthMm,
      r.count,short(r.link.source,70)]),
    '두 원안 일람의 치수·재료·구간과 각 층 철근·전단근·중심거리를 원계산표와 대조했습니다. 별도 부호의 지지조건이 같다는 근거가 없어 원표 일치와 설계력 통계에서 제외합니다.');
  contents(ctx,14,'별도 부호의 설계력 비교','가설 대조 · kN · kN·m',
    ['원표','계산 부호','실제 부호','구간','성분','원표값','재해석','차이율','최대 위치'],[8,11,13,12,8,11,10,11,16],
    companion.flatMap(r=>r.fields.map(x=>[pg(r.page),r.mark,r.link.mark,r.position,fieldName[x.key],
      n(x.reference,2),n(x.computed,2),pc(x.relative),x.member])),
    '왼쪽 계산 부호에 대한 원표와, 별도 일람에 따른 실제 배치의 해석 결과입니다. 부호별 최대 작용력은 각각 별도로 계산합니다. 이 비교는 적용 배근과 해석 입력을 바꾸지 않습니다.');
  const columns=v.demand.groups.filter(r=>r.kind==='column');
  contents(ctx,14,'기둥 대조 대상과 제외 범위','치수 · 검토길이',
    ['원표','형식','구조','대상','단면 제외','길이 제외','축 교환','원표 휨'],[9,17,10,10,13,13,12,16],
    columns.map(r=>[pg(r.page),r.mark,r.position,r.count,r.wrongSection,r.wrongHeight,r.orient?'90°':'—',
      r.momentSource==='input'?'입력값':'계산표']),
    '연결된 배치 중 원표 단면과 검토길이가 같은 기둥만 대조합니다. 장·단변이 바뀐 경우 양 축을 원표 방향으로 환산합니다. 원표 휨이 입력값으로 구분되지 않은 경우 증폭 여부를 확인해야 합니다.');
  contents(ctx,14,'기둥 지배 조합별 부재력 차이','kN · kN·m',
    ['원표','형식','성분','원표값','재해석','차이','차이율','위치','조합','P 원표','P 동시'],[6,10,6,10,10,10,8,12,8,10,10],
    columns.flatMap(r=>r.fields.map(x=>[pg(r.page),r.mark,fieldName[x.key],n(x.reference,2),n(x.computed,2),n(x.delta,2),
      pc(x.relative),x.member,x.combo?(x.combo==='dead'?'D':'U')+(x.side?'상':'하'):'—',n(x.printedAxial),n(x.concurrent)])),
    'P·Mx·My는 축력 또는 상관검토가 지배한 동일 위치·조합입니다. Vx·Vy는 각각 전단비가 지배한 조합의 축력과 함께 표시합니다. U는 1.2D+1.6L, D는 1.4D입니다.');
  const capRows=capStudy(g,v);
  contents(ctx,14,'파일캡 형식별 최대 사용반력 차이','형식 대조 · 본당 kN',
    ['위치','형식','원표','인쇄','재현차','Δ자중','Δ축력','Δ모멘트','현재','총 차이'],
    [13,16,8,9,9,9,9,9,9,9],capRows.map(x=>[
      x.id,x.mark+(x.bySchedule?' *':''),pg(x.page),n(x.printed),n(x.residual,2),n(x.weight,2),
      n(x.axial,2),n(x.moments,2),n(x.computed,2),n(x.delta,2)]),
    '부호·방향·치수·재하점·말뚝 배열이 같은 형식에 한합니다. *는 기둥 일람 연결입니다. 인쇄값에 재현차를 더한 뒤 자중 조건(위치 포함), N, Mx·My 순으로 바꾸며 매번 최대 반력을 다시 구합니다. 최대 본이 달라질 수 있습니다. 동일 위치·가력 조건은 미확인으로 공간 대조 통계에서 제외합니다.');
  const study=spatialStudy(g,v);
  contents(ctx,14,'지지 조건별 반력 차이','동일 표본 · 절대 차이율 중앙값',
    ['기초','대응','분모 유효','강체','공통 수','공통 강체','점 지지','면 분포'],
    [17,10,12,12,12,13,12,12],[...study.parts,...study.summary].map(r=>[
      r.id,r.count,r.n,pc(r.rigid,2),r.common,pc(r.same,2),pc(r.point,2),pc(r.face,2)]),
    '사용반력의 절대 차이를 원표 절댓값으로 나눕니다. 분모가 0인 점은 비율에서 제외합니다. 마지막 세 열은 강체와 동일 강성의 두 세분망이 모두 계산된 위치만 비교합니다. 접촉과 스프링은 가정값입니다. 차이가 작더라도 실제 지지조건의 근거로 삼을 수 없습니다.');
  const spatial=study.samples.map(x=>[pg(x.page),x.id,n(x.distance,1),n(x.printed),n(x.computed),n(x.delta),pc(x.rigidRatio),n(x.point),n(x.face)]);
  contents(ctx,14,'말뚝 반력의 공간 대조','S · D+L · kN',
    ['원표','위치','이격 mm','원표','강체','차이','차이율','점 지지','면 분포'],[9,20,10,10,10,10,11,10,10],spatial,
    '차이와 차이율은 강체 기준입니다. 그림 좌표와 현재 도면의 이격을 표시합니다. 배치와 강성, 상부 구조의 작용력 일치가 확인되지 않아 직접 검증값으로 사용할 수 없습니다.');
}

export function revisions(ctx) {
  const {v,g,result:r}=ctx,c=r.comparison;
  ctx.start('배근 보완과 재해석');
  const base=r.base;
  const keys=Object.keys(type).filter(k=>base.summary.families[k]);
  ctx.add(header(15,'원안과 변경안','검토 대상별 대표 상태')+
    grid(['구분','원안 NG','변경 NG','원안 미검토','변경 미검토','항목 NG 전','항목 NG 후'],[14,13,13,15,15,15,15],
      keys.map(k=>{
        const a=base.summary.families[k],b=r.trial?.summary.families[k];
        return [type[k],a.counts.NG,b?.counts.NG,a.counts.NOT_CHECKED,b?.counts.NOT_CHECKED,a.checks.NG,b?.checks.NG];
      }))+
    (c?caption('재계산',r.changes.length+'개 변경 · 세부 항목 NG에서 OK '+c.resolved.length+'건, 확인으로 이동 '+c.conditional.length+
      '건, 악화·누락 '+c.regressions.length+'건. 대표 상태가 NG에서 미검토로 바뀐 행은 해소 건수에서 제외합니다.'):caption('원안','기록할 배근 변경이 없습니다.'))+
    (c?rule('입력과 응답','골조 총하중 '+(c.loadsChanged?'변경':'동일')+' · 부재력과 기초 반력 등의 응답 '+(c.actionsChanged?'변경':'동일')):'')+
    note('배근만 바꾸는 경우 총중량과 총단면 탄성강성이 같아도 구조를 다시 조립해 모든 단계를 풉니다. 동일한 단면·동시 단면력·변형률 조건의 기둥 검산만 재사용합니다.',true)+
    caption('보 배근','같은 배근표가 적용되는 모든 실제 배치를 비교합니다. 기존 단수와 지름을 유지하고 층당 최대 두 본을 추가하거나 전단근 간격을 줄입니다. 부족 항목 감소를 우선하고 추가 철근량 지표로 동점 후보를 고릅니다.')+
    caption('공간 확인','주근 후보의 가로 순간격은 25 mm, 지름 및 골재 치수 '+n(g.design?.aggregateMm??25)+' mm의 4/3 중 큰 값과 대조합니다. PC 기둥 접속부의 미확정 통과·정착 구간은 단부 주근을 고정합니다.')+
    caption('판 배근','원판 형상·지점·강성·자중을 유지하고 해당 상세에 등록된 안을 대조합니다. 미확인 지지폭·경간 또는 강도 부족이 남은 후보는 자동 채택하지 않습니다.')+
    alertLine('각 후보는 기존 제작 치수·하중 조건에서의 검토안입니다. 기준 강도와 단면 변경, 배근 간섭, 이음과 정착, 시공순서 변경은 추가 재해석과 상세 확인이 필요합니다.'));
  contents(ctx,15,'적용한 변경안과 근거','위치 또는 일람',
    ['위치','구간','원안','보완안','근거'],[13,14,23,23,27],r.changes.map(q=>[q.id,q.position??q.detail,q.from,q.to,short(q.reason,60)]),
    '변경안 계산에만 적용합니다. 보의 일람표 변경은 같은 상세의 전체 부재에 적용하고 판 배근 변경은 기재한 판에만 적용합니다.');
  contents(ctx,15,'자동 보완 제외 대상','상세 유지',
    ['위치','일람','구간','사유'],[16,20,18,46],r.issues.map(q=>[q.id,q.detail,q.position,q.reason]));
  if(c?.regressions.length)contents(ctx,15,'재검토 중 악화·누락','보류',['위치','항목','비'],[20,60,20],
    c.regressions.map(q=>[q.id,q.check,n(q.ratio,3)]));
}

export function issues(ctx) {
  const {v,result:r}=ctx;
  const rows=placed(v);
  ctx.start('부족·미확인 사항');
  const failed=rows.flatMap(a=>controls(a).filter(c=>c.status==='NG').map(c=>[a.id,a.mark,c.combo,c.label,
    n(c.demand,4),n(c.capacity,4),c.unit,n(c.ratio,3)]));
  contents(ctx,16,'선택 개정의 부족 항목','NG',
    ['위치','형식','조합','검토 항목','소요','한계','단위','비'],[17,11,11,23,11,11,8,8],failed,
    '비가 1에 가깝더라도 표시 반올림 전 원수치로 판정합니다. 압축 및 지지조건, 상호작용과 정착을 확인하고 변경한 뒤에는 재해석이 필요합니다.');
  const side=[];
  for(const a of rows)for(const [k,t] of [['centerSensitivity','주근 중심'],['strandSensitivity','강연선'],['fillSensitivity','채움'],['sensitivity','재료']]) {
    const q=a[k];
    if(q?.status==='NG')side.push([a.id,a.mark,t,q.centerMm??q.fc??n(q.extraKPa,3),short(q.peak?.label??q.ng?.join(', '),35),n(q.peak?.ratio,4),state[a.status]]);
  }
  contents(ctx,16,'조건 변경 시 추가 확인','가정별 NG',
    ['위치','형식','대안','조건','지배 항목','비','선택 상태'],[16,12,13,11,26,10,12],side,
    '주근 중심 mm · 재료 MPa · 채움 kPa. 대안의 부족은 본 설계 항목 수와 별도입니다. 제작도와 실제 조건 확인이 필요합니다.');
  const pending=rows.filter(a=>a.status==='NOT_CHECKED'||controls(a).some(c=>c.status==='NOT_CHECKED'));
  contents(ctx,16,'미검토가 남은 위치','세부 검토 우선',
    ['위치','부호','유형','첫 미검토','추가 확인'],[17,12,10,24,37],pending.map(a=>[a.id,a.mark,type[category(a)],
      short(controls(a).find(c=>c.status==='NOT_CHECKED')?.label??'자료 확인',31),short(a.holds[0],53)]),
    '대표 NG와 중복되는 미검토를 포함합니다. 모든 판단 근거와 나머지 주의 사항은 앱의 해당 위치에서 열람할 수 있습니다.');
}

export function routeAndRecord(ctx) {
  const {v,result:r,focus}=ctx;
  const t=garageTrace(v,focus);
  ctx.start('전달 경로와 실행 기록');
  ctx.add(header(17,'선택 위치의 지지 경로','동일 개정 · '+focus.comboId)+
    caption('선택',t.memberId+' · '+(t.path.base??'하부 기초 미확정'))+
    grid(['위치','부호','종류','지배 검토','비','상태'],[18,14,14,30,11,13],t.rows.slice(0,10).map(q=>[q.id,q.mark,
      type[category(q)],short(governing(q)?.label??q.holds[0],32),n(governing(q)?.ratio,3),state[q.status]]))+
    note('이 경로는 지지선의 연결을 보여줍니다. 기초 반력은 해당 조합의 전체 하중에 대한 결과입니다. 부재 하나만의 기여분으로 읽지 않습니다.',true)+
    (t.footing?caption('말뚝 반력','총 축력 '+n(t.footing.N)+' kN · 최소 '+n(t.footing.min)+' kN · 최대 '+n(t.footing.max)+' kN'):'')+
    caption('재현','앱의 프로젝트 설계에서 입력 JSON 또는 검토 사본을 열고 다시 실행합니다. 저장된 개정과 결과가 일치할 때에만 이전 기록을 연결합니다.')+
    note('일반 모델 화면에는 거동을 설명하기 위한 골조 형상만 표시합니다. 판 분배·거치 순서·접합 상세 및 말뚝기초 해석은 프로젝트 설계에서 재현합니다.')+
    '<div class="pg-hash">'+['입력　'+r.inputHash,'원안　'+r.base.sourceHash,'선택　'+v.sourceHash,'기록　'+r.digest].map(esc).join('<br>')+'</div>'+
    alertLine('외부 검토와 현장 확인이 끝나지 않은 검토용 구조계산서입니다. 발행과 설계 자동전달을 보류합니다.'));
}
