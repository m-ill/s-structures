import { governing as peak,panelStudyRows } from '../../design/garage/summary.js';
import { header,note } from './reportKit.js';
import { short,rule } from './projectLayout.js';
import { state,cases,n,pg,pair,caption,grid,contents } from './garageLayout.js';
import { stationText } from '../../design/garage/repair.js';

const status=r=>state[r.status]??'미검토';
const control=r=>peak(r)?.label??r.holds[0]??'—';
const use=r=>n(peak(r)?.ratio,3);
const size=r=>r.widthMm+'×'+r.depthMm;
const main=b=>b?b.count+'-D'+b.bar:'—';
const tie=b=>b?'D'+b.bar+'@'+b.spacingMm:'—';
const sheet=x=>x.calcPage??x.page;
const act=q=>cases[q]??q?.replace('erection-','C-');
const list=a=>a?.filter(Boolean).join(' · ')||undefined;
const ordinate=x=>[n(x?.demand,3),n(x?.capacity,3),x?.unit||'비율'];

export function catalogPages(ctx) {
  const {g,v}=ctx;
  ctx.start('보·기둥과 PC 일람');
  contents(ctx,5,'RC 보 배근표','mm · MPa',['형식','폭×춤','fck/fy','구간','상부 / 하부 / 전단근','근거'],
    [14,13,10,15,38,10],v.design.beams.flatMap(r=>r.stations.map(s=>[r.mark??r.id,size(r),r.fc+'/'+r.fy,
      s.name,stationText(s),pg(s.page??r.page)])),
    '주근의 + 표기는 층을 구분합니다. 전단근은 다리 수와 지름 및 중심간격입니다. 이 표의 입력으로 각 방향의 인장·압축 철근 변형률과 단면 평형을 다시 풉니다.');
  contents(ctx,5,'RC 및 PC 기둥 일람','mm · MPa',['형식','적용','폭×춤','fck/fy','주근','중심','띠철근','원표'],
    [14,15,14,11,13,9,14,10],[...g.rc.columns,...g.precast.columns].map(c=>[c.sheet??c.id,
      c.levels?.join('·')??c.mark,size(c),c.fc+'/'+c.fy,main(c.bars),c.centerMm,tie(c.tie),pg(sheet(c))]),
    '기둥 형식별 적용 층과 추가 지지조건을 확인합니다. 단면의 장·단변이 바뀌면 부재축의 하중 방향도 변환합니다.');
  const units=[...g.precast.slabs,...g.precast.beams];
  contents(ctx,5,'PC 단면과 긴장재','mm · MPa',['형식','폭×춤','PC 춤','fck','덧침','긴장재 위치·개수','원표'],
    [15,15,11,9,10,30,10],units.map(r=>[r.mark??r.id,size(r),r.pcDepthMm,r.fc,r.toppingMm,
     r.strands?.map(a=>(a.face==='bottom'?'하':'상')+a.count+'×'+a.diameterMm).join(' / ')||'비긴장',pg(r.page)]),
    '제작 단면과 합성 단면의 강성, 자중과 덧침을 구분합니다. 단면별 손실·전달길이·단부 채움·작업 하중을 확인합니다.');
  const rows=g.precast.connections;
  contents(ctx,5,'PC 접합과 설치 상세','mm',['형식','검토','폭','춤','대상','원표'],[23,15,10,10,32,10],
    rows.map(r=>[r.id,method[r.method]??r.method,r.widthMm,r.depthMm,list(r.appliesTo?.columns??r.appliesTo?.beams)??
      r.appliesTo?.columnFaceMm,pg(r.page)]),'해당 상세의 적용 범위와 도면 부호가 맞는 접합부에만 배정합니다. 동시 반력과 실제 지점면을 이용합니다.');
}

export function panelPages(ctx) {
  const {v}=ctx;
  ctx.start('판 하중 분배와 강도');
  const rows=v.panels.map(r=>{
    const z=r.load;
    const main=[...r.paths].sort((a,b)=>b.area-a.area)[0];
    return [r.id,r.mark,n(r.area,2),r.ground?'지반':r.axis,n(r.spanM,2),
      n(z.values.E+z.values.D,2),pair(z.values.L,z.designLive),main?.id,use(r),status(r)];
  });
  contents(ctx,6,'바닥판·계단 하중 경로','m² · m · kN/m²',['위치','형식','면적','방향','경간','고정','L / 판 L','최대 분담','비','상태'],
    [14,11,9,7,8,8,12,14,8,9],rows,'기둥·벽·보 등 지지선에 전달된 면적 중 가장 큰 지지처를 표시합니다. 모서리·개구·지점띠와 지반 장부는 별도로 확인합니다.',true);
  const h=v.panels.filter(r=>r.material==='HCS'||r.material==='PC');
  contents(ctx,6,'중공판 단계별 단면 검토','kN · kN·m / 설계 띠',['위치','형식','순경간','시공 M+','시공 V','M−','M+','V','지배 검토','비'],
    [14,10,8,10,9,9,9,8,15,8],h.map(r=>{
      const f=r.forces;
      return [r.id,r.mark,n(r.clearM,2),n(f?.erectionPositiveKNm),n(f?.erectionShearKN),n(f?.negativeKNm),n(f?.positiveKNm),
        n(f?.shearKN),short(control(r),21),use(r)];
    }),'시공 시 제작판과 젖은 콘크리트, 작업 하중을 적용합니다. 완성 후 합성 단면의 휨·전단·연결재 및 처짐을 검토합니다.');
  const part=v.panels.filter(r=>r.method&&!h.includes(r));
  contents(ctx,6,'데크·RC판 검토','단위 폭',['위치','상세 원표','순경간 m','지배 검토','소요','한계','단위','상태'],
    [14,12,12,25,11,11,7,8],part.map(r=>[r.id,pg(r.page),n(r.clearM,2),short(control(r),34),...ordinate(peak(r)),status(r)]),
    '기준표의 지지 형식과 실제 판의 방향·순경간을 대조합니다. 일방향·양방향 조건, 가설 지지와 제작 상세는 실제 시공과 대조해야 합니다.');
  for (const row of v.panels) {
    const q=row.detailStudy,b=row.seatBand;
    if (b) {
      const c=b.covered,z=b.loads;
      ctx.add(header(6,'바닥판 지지띠와 경간 구분',row.id+' · '+row.mark)+
        caption('받침부',b.verified?'전달 면적 확인 · 순경간 제외':b.reason)+
        grid(['위치','외곽 m²','내부 판','내부 m²','지지띠 m²','전달 m²','상태'],[17,13,17,13,13,13,14],
          [[row.id,n(b.outerArea,3),b.interior,n(b.interiorArea,3),n(b.area,3),n(b.transferredArea,3),status(b)]])+
        caption('수평 투영', '보·벽·기둥의 겹치는 면적은 한 번만 산입합니다.')+
        grid(['보 m²','벽체 m²','기둥 m²','합계 m²','지지 밖 m²'],[20,20,20,20,20],
          [[n(c?.beam,3),n(c?.wall,3),n(c?.column,3),n(c?.beam+c?.wall+c?.column,3),n(b.uncovered,4)]])+
        caption('하중의 전달', '지점에 전달한 하중을 단계별로 합산합니다. 거치와 시공 작업, 완성 후 마감과 활하중은 별도 경우입니다.')+
        grid(['거치 E · kN','추가 D · kN','활하중 L · kN','작업 W · kN'],[25,25,25,25],
          [[n(z?.E,3),n(z?.D,3),n(z?.L,3),n(z?.W,3)]])+
        note(b.label,true)+caption('도면·원표',short(b.source,270)));
    }
    if (!q) continue;
    const a=q.fill;
    ctx.add(header(6,'중공판 단부와 합성면 검토',row.id+' · 이력 상세 미채택')+
      caption('적용 상태',row.mark+' · '+status(row)+'　'+short(q.revision,175))+
      note(q.assumptions.join(' / '))+
      grid(['조건','강도¹','검토 위치','소요','한계','단위','비','판정'],[20,7,26,11,11,8,9,8],
        panelStudyRows(row).map(({source,fc,check:c})=>[short(source,24),n(fc),short(c.label,36),...ordinate(c),n(c.ratio,4),status(c)]))+
      note('¹ 이력안 PC 강도(MPa). 적용 상태는 계산에 사용한 상세입니다. 이력 상세와 불리 조건은 별도로 계산하며 자동 변경과 판정 집계에서 제외합니다.')+
      (a?caption('공 채움','단면 '+n(a.areaM2,5)+' m² · 양단 합계 '+n(a.lengthM,3)+' m · 추가 자중 '+n(a.weightKN,3)+' kN · 단부당 '+n(a.reactionKN,3)+' kN'):'')+
      note(q.holds.join(' / '),true)+caption('도면·원표',short(q.source,200)));
  }
}

export function memberPages(ctx) {
  const {v}=ctx;
  const beams=v.members.filter(x=>x.kind==='beam'),columns=v.members.filter(x=>x.kind==='column');
  ctx.start('보 단면력과 배근 검토');
  contents(ctx,7,'보 단면력 포락과 판정','m · kN · kN·m',
    ['위치','형식','순경간','M−','M+','V','T','지배 항목','비','상태'],[14,11,8,9,9,9,8,16,8,8],
    beams.map(r=>{
      const a=r.actions;
      return [r.id,r.mark,n(a.clearM,2),n(a.negativeKNm),n(a.positiveKNm),n(a.shearKN),n(a.torsionKNm),short(control(r),19),use(r),status(r)];
    }),'지점면과 하중 불연속점, 구간 경계 및 휨 극값을 조사합니다. 서로 다른 조합에서 발생한 최대값을 한 조합으로 간주하지 않습니다.',true);
  const pcs=beams.filter(r=>r.material==='PC');
  contents(ctx,7,'PC 보 거치와 합성 후 단면력','kN · kN·m',
    ['위치','계산표','제작 M+','거치 V','좌 C','우 C','좌 U','우 U','지배 소요 / 한계'],[14,11,11,10,9,9,9,9,18],
    pcs.map(r=>{
      const a=r.actions,[l,b]=a.reactions,p=peak(r);
      return [r.id,pg(r.page),n(a.erectionPositiveKNm),n(a.erectionShearKN),n(l.erection),n(b.erection),n(l.strength),n(b.strength),pair(p?.demand,p?.capacity)];
    }),'C는 처음 거치한 층의 단부 반력이며 U는 완성 후 강도 반력입니다. 시공 중 긴장력·편심과 합성 전후 응력, 단부 들림과 전도는 별도 검토합니다.');
  contents(ctx,7,'깊은 보 후보와 필요조건','mm · kN',
    ['위치','구간','순경간','전단','상한','수직 간격','간격 한계','수평 배치','판정'],[14,14,10,10,10,11,11,10,10],
    beams.flatMap(r=>(r.deep??[]).map(a=>[r.id,a.position,n(a.clearM*1000),n(a.shearKN),n(a.limitKN),
      a.pitch,n(a.target),n(a.horizontal?.pitch),state[a.status]])),
    'KDS 14 20 22 §4.7 · 순경간 4h 이하 선별. 상한과 전단근 면적·간격은 필요조건입니다. 집중하중과 받침의 위치·작용면, 정착 및 스트럿·타이 또는 비선형해석이 필요합니다.');
  ctx.start('기둥·벽체');
  const select=r=>{
    const c=peak(r);
    return r.actions.find(a=>a.combo===c?.combo&&a.side===c?.side)??r.actions.find(a=>a.combo==='strength');
  };
  contents(ctx,8,'기둥 동시 단면력','kN · kN·m',
    ['위치','형식','조합','P','Mx','My','Vx','Vy','검토','비','상태'],[13,11,9,10,8,8,7,7,12,8,7],
    columns.map(r=>{
      const a=select(r);
      return [r.id,r.mark,act(a.combo)+(a.side?'↑':'↓'),n(a.compressionKN),n(a.mxKNm),n(a.myKNm),n(a.shearXKN),
        n(a.shearYKN),short(control(r),17),use(r),status(r)];
    }),'U 강도 · D 고정 · C 거치 · ↑ 상단 / ↓ 하단. 지배 검토와 동일 조합·단부를 보존합니다. 대응 항목이 없으면 U 하단을 참조합니다. 횡구속·장주 2차효과는 별도입니다.',true);
  const lengths=columns.filter(c=>Math.abs(c.actions[0].spanM-c.length)>.0001||
    c.checks.some(x=>x.id?.startsWith('klr')&&x.ratio>1));
  const columnPlan=new Map(ctx.g.layout.levels.flatMap(s=>s.columns.map(q=>[q.id,q])));
  contents(ctx,8,'장주와 중간 횡지지 확인','m · 검토 길이와 세장비',
    ['위치','형식','모델 m','검토 m','원표','X / 경계','Y / 경계','경계 초과'],[16,11,10,10,10,15,15,13],
    lengths.map(c=>{
      const q=axis=>c.checks.find(r=>r.id==='klr'+axis);
      const xs=['X','Y'].map(q);
      return [c.id,c.mark,n(c.length,3),n(c.actions[0].spanM,3),pg(columnPlan.get(c.id)?.source?.effectiveHeightPage??c.page),
        ...xs.map(a=>a?pair(a.demand,a.capacity):'—'),
        ['X','Y'].filter((_,i)=>xs[i]?.ratio>1).join(' · ')||(xs.every(Boolean)?'없음':'미검토')];
    }),
    '모델 구간과 검토 길이가 다르거나 세장효과 생략 경계를 넘는 경우입니다. 중간층 횡지지 부재, 유효길이계수와 단부 모멘트비, 확대 모멘트 또는 2차해석을 확인해야 합니다.');
  contents(ctx,8,'벽체와 토압 구간','mm · kN · m',
    ['위치','형식','두께','길이','띠 수','U 축력','토압 합력','원표','검토','상태'],[14,10,8,8,7,10,11,11,13,8],
    v.walls.map(r=>[r.id,r.mark,r.width,n(r.length,2),r.strips,n(r.actions.find(a=>a.combo==='strength')?.compressionKN),
      n(r.lateral.length?Math.max(...r.lateral.map(a=>a.resultant??0)):null),
      list([...new Set(r.sources.map(a=>a.page))]),short(control(r),19),status(r)]),
    '수직력은 벽의 분담 띠 합계입니다. 토압은 적용 구간별 원표의 수평 압력도를 적분합니다. 다른 시점의 벽체 정렬표를 동시 단면력으로 쓰지 않습니다.',true);
}

const method={corbel:'브래킷',panel:'개구부',anchor:'주각',shim:'조립판',ledge:'받침턱',bearing:'받침',cast:'현장타설',combined:'겸지점'};
export function jointPages(ctx) {
  const joints=ctx.v.joints;
  ctx.start('접합부와 설치 안정');
  contents(ctx,9,'접합부와 설치 안정','kN · kN·m',
    ['위치','종류','대상','거치 V','전달력','들림','지배 검토','비','상태'],[17,10,14,10,10,8,15,8,8],
    joints.map(r=>[r.id,method[r.method]??r.method,r.support??r.mark,n(r.load?.erectionShearKN),
      n(r.load?.shearKN??r.load?.compressionKN??r.load?.upliftKN),n(r.pull),short(control(r),22),use(r),status(r)]),
    '전달력은 접합부 강도 전단력, 개구부 편심거치 축력 또는 주각 인장력입니다. 들림은 접촉과 인장 전달을 확인합니다. 개방부는 상부 기둥 무게를 한 번만 더합니다.',true);
  const changes=joints.filter(j=>j.pours?.slice(1).some(c=>c.verticalKN<-.00001||
    c.verticalKN>j.pours[0].verticalKN+.00001||c.tensionKN>j.pours[0].tensionKN+.00001));
  contents(ctx,9,'후속 타설의 받침 반력','kN · 부호 유지',
    ['접합부','받침 위치','첫 층','첫 반력','후속 층','반력','동시 인장','접촉'],[18,17,10,12,10,11,12,10],
    changes.flatMap(j=>j.pours.slice(1).map(c=>[j.id,j.support,j.pours[0].level,n(j.pours[0].verticalKN),
      c.level,n(c.verticalKN),n(c.tensionKN),c.verticalKN<-.00001?'들림':'압축'])),
    '후속 타설에서 반력·인장이 증가하거나 들림이 발생한 접합부입니다. 코벨은 같은 지지 단면, 턱은 이전 층의 합성 완료 단면을 가정합니다. 다른 타설 단계의 최대력을 한 조합으로 합치지 않습니다.');
  const active=joints.filter(j=>j.application);
  contents(ctx,9,'일체 제작 구간의 개구부 주근','mm · kN',
    ['위치','상부','주근','KL','거치 수','Mx','My','압축 / 한계','상태'],[17,14,12,8,9,9,9,14,8],
    active.map(j=>[j.id,j.support,main(j.application.bars),j.application.unsupported,j.count,n(j.load?.mxKNm),n(j.load?.myKNm),
      pair(j.peak?.demand,j.peak?.capacity),status(j)]),
    '거치 수는 부재 부분 설치 조합의 개수입니다. 개구부 치수와 철근 무지지 길이를 구분합니다. 좌굴길이와 개구부 보강 및 현장 설치 순서는 확인 전입니다.');
}

export function castPages(ctx) {
  const rows=ctx.v.joints.filter(r=>r.evidence?.stations?.length);
  const stateText={full:'전 높이',partial:'일부',face:'면 접촉',gap:'이격',unknown:'미확인'};
  const atypical=rows.filter(r=>r.evidence.vertical?.state!=='full'||r.evidence.stations.some(s=>s.vertical?.topPath!==true||s.vertical?.bottomPath!==true));
  const space=(d,k)=>d?.[k+'Inside']==null?'미확인':d[k+'Inside']+' / '+d[k+'Bars'];
  contents(ctx,9,'보·기둥 수직 접합 범위','mm · 거더가 있으면 공통 높이',
    ['위치','기둥','거더','보 하단','보 상단','기둥 상단','겹침','이격','조건'],[17,13,15,9,9,10,9,8,10],atypical.map(r=>{
      const c=r.evidence.vertical;
      return [r.id,r.evidence.columnId,c?.girder?.id,n(c?.beamBottomMm),n(c?.beamTopMm),n(c?.columnTopMm),
        n(c?.overlapMm),n(c?.gapMm),stateText[c?.state]??'미확인'];
    }),'기준면에서 잰 높이입니다. 상부 기둥 연장과 덧살은 가정하지 않습니다. 면 접촉·일부 접합은 정착과 부착, 시공 순서 및 강체 연결을 추가로 확인합니다.');
  contents(ctx,9,'접합 높이 안에 들어가는 주근','개수 · mm',
    ['위치','구간','상부 내 / 전체','하부 내 / 전체','절곡 여유 상한','상부 경로','하부 경로'],[18,14,15,15,14,12,12],
    atypical.flatMap(r=>r.evidence.stations.map(s=>{
      const u=s.vertical,route=ok=>ok==null?'미확인':ok?'투영 내':'높이 밖';
      return [r.id,s.name,space(u,'top'),space(u,'bottom'),n(u?.bendAvailableMm,2),route(u?.topPath),route(u?.bottomPath)];
    })),'철근 지름 전체가 공통 높이에 들어가야 산입합니다. 일부라도 벗어나면 평면의 통과 개수는 참고용입니다. 여유 상한은 정착길이와 구속 성능을 보증하지 않습니다.');
  contents(ctx,9,'현장타설 보와 PC 기둥의 만남','mm · 개수 / 단',
    ['위치','기둥','상세','구간','통과폭','상부근','상한','최소 이동','등간격 간섭','하부 갈고리'],
    [16,13,9,12,8,9,7,8,8,10],rows.flatMap(r=>r.evidence.stations.map(s=>
      [r.id,r.evidence.columnId,pg(r.evidence.page),s.name,r.evidence.openingMm,s.top.layers.join('+'),
       s.vertical?.topPath?s.top.perLayer:'평면 참고',s.top.minRelocate,s.top.equalSpacingInterference,
       s.vertical?.bottomPath?s.bottom.hookMm:'미확정'])),
    '통과 공간은 가정한 개구폭에서의 기하 상한입니다. 연속단 방향이 모호하면 두 배치를 함께 표시합니다. 간섭근과 동수 보강·첫 띠철근·갈고리 길이 및 거치 순서는 제작도와 대조해야 합니다.');
}
