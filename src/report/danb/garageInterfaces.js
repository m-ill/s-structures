import {header,note} from './reportKit.js';
import {rule,short,alertLine} from './projectLayout.js';
import {contents,grid,caption,n} from './garageLayout.js';
const modeLabel=(m)=>m.mode==='gaps'?'이격부 분리':m.slabBearing?'상단 분리':'판 지지도 분리';

export function interfacePages(ctx) {
  const {v,g,result}=ctx;
  const row=g.layout.stepReview;
  const ties=v.wallTies??[],groups=v.bearings??[],gaps=v.gaps??[];
  if(!ties.length&&!groups.length&&!gaps.length&&!row&&!result.wallStudies?.length)return;
  ctx.start('단차와 지지 조건');
  const current=new Map(g.layout.levels.flatMap(l=>[...l.walls,...l.columns]).map(o=>[o.id,o]));
  const steps=[...(row?.adopted??[]).map(x=>[x,'도면']),...(row?.alternatives??[]).map(x=>[x,'후보'])];
  contents(ctx,2,'층 단차 적용 이력','mm',['위치','자료','기준 하단','기준 상단','입력 하단','입력 상단','판독 근거'],[12,8,10,10,10,10,40],
    steps.map(([x,label])=>[x.id,label,n(x.baseOffset,0),n(x.topOffset,0),n(current.get(x.id)?.baseOffset??0,0),
      n(current.get(x.id)?.topOffset??0,0),short(x.reason,75)]),
    '기준은 도면에서 판독한 높이 또는 경계부 후보 표고입니다. 입력 두 열은 이 계산서가 실제 사용한 값이며 기준이 없는 면은 공란입니다.');
  const held=ties.filter(p=>p.held);
  contents(ctx,2,'벽체와 연결보의 편심','좌표 · 거리 mm',
    ['보','벽체','면','보 X','보 Y','벽 X','벽 Y','거리','판정'],[13,13,8,12,12,12,12,9,9],
    [...ties].sort((a,b)=>Number(!!b.held)-Number(!!a.held)).map(p=>[p.beam,p.wall,p.role==='top'?'상단':'하단',
      ...[...p.plane,...p.target].map(x=>n(x)),n(Math.hypot(...p.plane.map((x,i)=>x-p.target[i]))),
      p.held?'보류':p.connected?'연결':'공점']),
    '추가 강체 연결 '+ties.filter(p=>p.connected).length+'곳 · 기존 지지점 편심 중첩 보류 '+held.length+'곳. 양 중심선이 달라도 실폭과 높이를 확인한 입력만 연결합니다. 강역 내 국부 상세 별도.');
  contents(ctx,2,'접합 높이의 불연속','절대 표고 · mm',
    ['층','절점','하부 부재','상부 부재','X','Y','하부 윗면','상부 밑면','이격'],[7,12,12,12,12,12,12,12,9],
    gaps.map(p=>[p.level,p.node,p.low,p.high,...[p.x,p.y,p.lowerTop,p.upperBottom,p.gap].map(v=>n(v))]),
    '같은 절점의 수직 구간들을 합쳐도 남는 틈입니다. 모델은 편심 강체로 하중을 전달합니다. 덧살과 철근 정착 또는 분리 상세가 필요하며 실제 공극으로 확정할 수 없습니다.');
  contents(ctx,2,'강역에서 겹치는 지점','해석 구속',
    ['층','대표 절점','구속','연결된 지지 절점'],[10,15,22,53],
    groups.map(x=>[x.level,x.master,x.full?'고정':x.line?'수직·직교축 회전':'수직·양축 회전',
      short(x.points.map(q=>q.id+(q.to?' / '+q.to:'')).join(' · '),140)]),
    '강역에 속한 지지축의 회전 구속을 함께 반영합니다. 대표점 반력에는 편심 모멘트가 포함되며 중첩 지점 각각의 반력 분배는 별도입니다.');
  for (const x of result.wallStudies??[]) {
    const variants=x.results.filter(m=>m.after);
    const a=[['원안',x.before],...variants.map(m=>[modeLabel(m),m.after])];
    ctx.add(header(2,'벽 상단 연결 민감도',short(x.wall,20))+
      caption('검토 목적','벽 양중·타설 순서와 상부 지지 여부가 미확정인 지점을 대상으로 원안에서 골조와 기초를 다시 해석했습니다. 벽체 자중과 하단 지지는 유지합니다.')+
      rule('관찰 위치','하부 '+x.member+'에서 '+x.foundation+'로 전달되는 반력과 기초 전체를 비교합니다.')+
      grid(['상단 조건','하부 N','기초 N','본당 최소','본당 최대','전체 지지','미할당'],[19,13,14,13,13,16,12],
        a.map(([t,z])=>[t,n(z.from),n(z.N),n(z.low),n(z.high),n(z.total),z.unmatched]))+
      note('D+L · kN. 본당 값은 강체 분배이며 전체 지지는 인접 경계를 포함한 골조 반력입니다. 이격부는 수직 틈이 있는 절점만 분리하고 상단 분리는 벽 머리와 다른 부재를 분리합니다.')+
      grid(['조건','점 Mx','점 My','면 Mx','면 My','면 Qx','면 Qy'],[19,13,13,14,14,14,13],
        a.map(([t,z])=>[t,...[z.point?.Mx,z.point?.My,z.face?.Mx,z.face?.My,z.face?.Qx,z.face?.Qy].map(v=>n(v?.value))]))+
      note('1.2D+1.6L · kN·m/m, kN/m. 성분별 절대 최댓값의 부호를 유지합니다. 점·면은 기둥과 벽 및 말뚝머리의 하중 전달 가정입니다.')+
      grid(['조건','분리 수','자중차 kN','평형 오차','미연결 m²','증가한 기초의 최대 반력 변화 kN'],[17,9,12,13,13,36],
        x.results.map(m=>[modeLabel(m),m.nodes?.length,n(m.loadDrift,3),n(m.residual,3),n(m.openArea,3),
          m.error??m.increases.map(t=>t.id+' +'+n(t.delta)).join(' · ')]))+
      alertLine('하중 전달 가정의 영향만 확인합니다. 유리한 결과를 임의로 선택하지 않으며 원안과 배근 보완안의 판정 수량에 포함하지 않습니다.'));
  }
}
