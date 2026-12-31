import {validateDetailHistory} from './details.js';
export const GARAGE_SCHEMA='garage-v1';

const pos=n=>Number.isFinite(n)&&n>0;
const within=(a,l)=>Array.isArray(a)&&a.length<=l;
const text=v=>typeof v==='string'&&!['__proto__','constructor','prototype'].includes(v)&&v.trim().length>0&&v.length<=144;
const point=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<1e7);
function ensure(test,message,id) {
  if (!test) throw new Error(message+(id?' · '+id:''));
}
function index(rows,n,label) {
  ensure(within(rows,n),label+' 목록·개수 확인');
  const map=new Map();
  for (const r of rows) {
    ensure(text(r?.id)&&!map.has(r.id),label+' 식별자 누락·중복',r?.id);
    map.set(r.id,r);
  }
  return map;
}
function polygon(v,id) {
  ensure(within(v,3000)&&v.length>=3&&v.every(point),'다각형 경계·단위 확인',id);
}
export function validateGarage(g) {
  const {layout:l,material:m,zones,piles,precast,plates,rc,walls}=g;
  ensure(g.schema===GARAGE_SCHEMA && l?.units==='mm' && [m?.fc,m?.ec,m?.weight].every(pos),'주차장 좌표 단위·재료 확인');
  ensure([undefined,'floor','combined'].includes(g.sequence)&&['conservative','combined',undefined].includes(g.columnStrain)
    && ['overlap',undefined].includes(g.jointZones)&&[undefined,'vertical','fixed'].includes(g.towerSupport)
    && [undefined,'mapped'].includes(g.wallBase)&&[undefined,'axial-piles'].includes(g.lineBase),'시공 단계·기둥 또는 지지 가정 확인');
  const spans=index(g.beamSpanStudies??[],60,'검산 경간');
  index(g.strandStudies??[],100,'강선 대조');
  index(g.boundaryStudies??[],8,'경계 대조');
  if(g.pinnedStudy!==undefined) {
    const p=g.pinnedStudy,ids=p?.studies;
    ensure(text(p?.source)&&within(ids,24)&&ids.length&&new Set(ids).size===ids.length&&
      ids.every(id=>spans.has(id)),'회전 해제 대조의 자료와 경간 확인');
  }
  const cfg=g.design??{};
  ensure(!g.continuous||g.sequence!=='floor','시공 단계·거치 가정 중복');
  ensure([cfg.lockPanels,cfg.lockBeams].every(v=>v===undefined||typeof v==='boolean')&&
    pos(cfg.aggregateMm??25)&&(!cfg.tiePitches||within(cfg.tiePitches,15)&&
    cfg.tiePitches.every(x=>Number.isFinite(x)&&x>=40&&x<=500)),'자동 보완 제약 확인');
  if (g.matAnalysis) {
    const {h=.92,fine=.56,ratios=[.25,1,4]}=g.matAnalysis;
    ensure(pos(h)&&pos(fine)&&fine>=.1&&fine<h&&h<=10&&within(ratios,8)&&ratios.includes(1)&&
      new Set(ratios).size===ratios.length&&ratios.every(pos),'매트 격자 및 축강성 배율 확인');
  }
  const snap=g.snapMm??8;
  ensure(pos(snap)&&snap<=50,'절점 병합 허용거리 확인');
  const cases=index(zones,250,'하중 구역');
  for(const q of zones) ensure([q.wet,q.finish,q.soil,q.live,q.work,q.designLive].every(x=>Number.isFinite(x)&&x>=0)&&
    q.designLive>=q.live,'바닥 하중·국부 활하중 확인',q.id);
  const levels=index(l.levels,12,'층');
  ensure(levels.size>=2&&(!g.roofLevel||levels.has(g.roofLevel)),'해석 층 구성 확인');
  const members=[],surfaces=[];
  for (const [k,s] of l.levels.entries()) {
    ensure(Number.isFinite(s.z)&&(!k||s.z>l.levels[k-1].z),'레벨 높이·순서 확인',s.id);
    for (const key of ['beams','columns','walls','slabs']) ensure(within(s[key],4000),'층별 부재 목록 확인',s.id);
    if(k===l.levels.length-1) ensure(!s.columns.length&&!s.walls.length,'최상부 이후 수직재의 상단 층 없음',s.id);
    if (s.outline) polygon(s.outline,s.id);
    for(const v of index(s.cores||[],100,'인접 구조').values()) {polygon(v.polygon,v.id);}
    for(const a of [...s.beams,...s.walls]) ensure(point(a.a)&&point(a.b)&&
      Math.hypot(a.a[0]-a.b[0],a.a[1]-a.b[1])>snap,'부재 축선 확인',a.id);
    for(const w of s.walls) ensure(pos(w.t),'벽체 두께 확인',w.id);
    ensure(within(s.stairs??[],200),'계단 수 확인',s.id);
    for(const c of s.columns) ensure(point([c.x,c.y])&&pos(c.b)&&pos(c.h)&&
      (c.unbracedMm===undefined||pos(c.unbracedMm)),'기둥 단면·좌표·비지지길이 확인',c.id);
    for(const a of s.beams) {
      ensure(pos(a.width)&&pos(a.depth)&&(!a.faces||(a.faces.length===2&&a.faces.every(point))),'보 단면·지점면 확인',a.id);
      if (a.line) ensure(Object.entries(a.line).every(([k,v])=>['E','W','D','L'].includes(k)&&Number.isFinite(v)),'추가 선하중 확인',a.id);
    }
    for (const a of [...s.slabs,...s.stairs||[]]) {
      polygon(a.polygon,a.id);
      ensure(within(a.holes??[],500),'개구부 수 확인',a.id);
      for(const p of a.holes||[]) polygon(p,a.id);
      ensure(cases.has(a.zone)&&['X','Y','XY','local'].includes(a.span)&&Number.isFinite(a.angle??0)&&
        ((a.share??.5)>=0&&(a.share??.5)<=1)&&Number.isFinite(a.edgeLimitM??2)&&(a.edgeLimitM??2)>=0,'판 하중·분배 방향 확인',a.id);
      if (a.loadTransfer===false) ensure(a.bearing==='ground','하중 제외 근거 확인',a.id);
      surfaces.push(a);
    }
    members.push(...s.beams,...s.columns,...s.walls);
  }
  index(members,5000,'골조 부재');index(surfaces,4000,'바닥판');
  ensure(within(l.wallTies??[],5000),'벽체·보 연결 개수 확인');
  for(const p of l.wallTies??[])ensure(point(p.plane)&&point(p.target)&&text(p.wall)&&text(p.beam)&&
    ['base','top'].includes(p.role),'벽체·보 연결 입력 확인');
  ensure(members.length&&within(piles?.caps,1000)&&within(piles.mats,100)&&within(piles.walls,300),'기초 연결 입력 확인');
  const groups=[...piles.caps,...piles.mats,...piles.walls];
  index([...members,...surfaces,...groups],10000,'모델 부재');
  for(const f of groups) {
    const spec=f.spec??f;
    if (f.polygon?.length) polygon(f.polygon,f.id);
    if (f.spec) ensure(point([f.centerX??f.x,f.centerY??f.y])&&pos(spec.width)&&pos(spec.length),'파일캡 위치·치수 확인',f.id);
    ensure(levels.has(f.level)&&within(spec.piles,1000)&&spec.piles.length&&spec.piles.every(p=>point([p.x,p.y])),'기초 층·파일 배치 확인',f.id);
    if (f.surface) ensure(cases.has(f.surface)&&!f.spec,'매트 상부 하중 구역 확인',f.id);
  }
  for(const q of index(g.wallStripStudies??[],4,'벽체 하부 지지 대조').values()){
    ensure(g.wallBase==='mapped'&&text(q.source)&&text(q.connected)&&
      piles.walls.some(f=>f.id===q.strip&&f.level===l.levels[0].id)&&
      within(q.segments,8)&&q.segments.length&&q.segments.every(v=>text(v?.wall)&&point(v.a)&&point(v.b)),
      '벽체 하부 지지 대조의 출처·형상 확인',q.id);
  }
  for (const q of index(l.wallStudies??[],4,'벽체 접합 민감도').values()) {
    const isWall=id=>l.levels.some(s=>s.walls.some(w=>w.id===id));
    ensure(isWall(q.wall)&&members.some(t=>t.id===q.member)&&groups.some(a=>a.id===q.foundation)&&
      within(q.modes,3)&&q.modes.length>0&&q.modes.every(x=>['gaps','all'].includes(x.mode)&&
        [undefined,false,true].includes(x.slabBearing)),'벽체 분리 대조 조건 확인',q.id);
  }
  for(const f of index(piles.supportPlans??[],40,'기초 원도 대조').values()){
    ensure(piles.mats.some(t=>t.id===f.id)&&Number.isInteger(f.servicePage)&&f.servicePage>0&&
      Number.isFinite(f.recoveryAngle??0)&&within(f.piles,500)&&f.piles.length>=3&&within(f.boundary??[],500)&&
      within(f.issues??[],30)&&(f.issues??[]).every(v=>typeof v==='string'&&v.length<=400),'원도 지점 대조 구성 확인',f.id);
    if(f.polygon)polygon(f.polygon,f.id);
    if(f.mesh)ensure(pos(f.mesh.fine)&&pos(f.mesh.h)&&f.mesh.fine>=.1&&f.mesh.h>f.mesh.fine&&f.mesh.h<=10,'원도 분할 치수 확인',f.id);
    const points=[...f.piles,...f.boundary??[]];
    ensure(points.every(p=>point([p.x,p.y]))&&new Set(points.map(p=>[p.x,p.y].join('/'))).size===points.length,
      '원도 지점 좌표와 중복 확인',f.id);
  }
  for (const k of ['slabs','beams','columns','connections']) index(precast?.[k],500,'PC 상세');
  const pc=index([...precast.slabs,...precast.beams,...precast.columns],1500,'PC 일람');
  index(plates?.slabs,500,'판 상세');
  index(rc?.columns,500,'기둥 일람');const beams=index(rc?.beams,1500,'보 일람');
  for (const link of index(rc.companions??[],1500,'비교용 별도 일람').values()) {
    ensure(beams.has(link.id)&&beams.has(link.reference)&&link.id!==link.reference&&text(link.source),
      '별도 일람의 대응 관계·출처 확인',link.id);
  }
  for (const a of members) if (a.material==='PC')
    ensure(pc.get(a.calc)?.kind===(a.width?'beam':'column'),'PC 계산 형식 확인',a.id);
  for (const a of surfaces) if (['PC','HCS'].includes(a.material))
    ensure(pc.get(a.calc)?.kind==='slab','중공판 계산 형식 확인',a.id);
  ensure(within(walls?.segments,1500)&&within(walls.references,500)&&walls.schedule
    &&within(rc.beamCases,3000)&&within(rc.columnCases,1000)&&within(piles.references,1000),'비교표·벽체 자료 확인');
  const wall=index(walls.segments,1500,'벽체 상세');
  index(walls.references,500,'벽체 계산');index(piles.references,1000,'기초 계산');
  index(rc.beamCases,3000,'보 계산');index(rc.columnCases,1000,'기둥 계산');
  for (const l0 of l.levels) for (const s of l0.walls) {
    const d=wall.get(s.id);
    if (d) ensure(d.level===l0.id&&d.mark===s.mark&&within(d.caseIds??[],500),'벽체 위치·부호 불일치',s.id);
  }
  const ids=new Set(groups.map(f=>f.id));
  index(piles.continuity??[],100,'연결부');
  for (const row of piles.continuity??[]) {
    polygon(row.polygon,row.id);
    ensure(within(row.ids,50)&&row.ids.length>=2&&row.ids.every(k=>ids.has(k))&&
      new Set(row.ids).size===row.ids.length&&within(row.depths??[],8)&&(row.depths??[]).every(pos),'연결 기초 확인',row.id);
  }
  for(const f of piles.towerInterfaces??[]) {polygon(f.polygon,f.id);ensure(levels.has(f.level),'인접 구조 층 확인',f.id);}
  for(const s of rc.columns) ensure(within(s.aliases,250)&&within(s.levels,12)&&pos(s.widthMm)&&pos(s.depthMm),'기둥 일람·적용층 확인',s.id);
  const allowed=['All Section','Both End|Middle','End(I)|Middle|End(J)'];
  for (const b of rc.beams) {
    ensure(within(b.stations,3)&&allowed.includes(b.stations.map(a=>a.name).join('|'))&&
      [b.widthMm,b.depthMm,b.fc,b.fy,b.fys].every(pos),'보 일람·구간 확인',b.id);
    for (const s of b.stations) {
      ensure(pos(s.tie?.spacingMm)&&Number.isInteger(s.tie.legs)&&s.tie.legs>=2,'전단근 확인',b.id);
      for (const a of [s.top,s.bottom]) ensure(within(a?.layers,8)&&a.layers.length&&a.layers.every(v=>Number.isInteger(v)&&v>0&&v<=200)&&
        pos(a.centerMm??b.centerMm),'주근 층 배치 확인',b.id);
    }
  }
  const surfacesById=new Set(surfaces.map(x=>x.id));
  for (const id of Object.keys(g.panelDesign??{})) ensure(surfacesById.has(id),'판 변경 위치 확인',id);
  for(const q of index(plates.alternates??[],300,'중공판 상세 대안').values())
    ensure(surfacesById.has(q.id)&&text(q.detail)&&typeof q.source==='string'&&typeof q.revision==='string',
      '중공판 상세 대안의 원도와 개정 확인',q.id);
  for(const q of index(plates.seatBands??[],300,'받침띠').values())
    ensure(surfacesById.has(q.id)&&q.interior!==q.id&&surfacesById.has(q.interior)&&
      ['beams','columns','walls'].every(k=>within(q[k],250)),'받침띠의 본판 및 경계 확인',q.id);
  if(l.stepReview){
    const {adopted=[],alternatives=[]}=l.stepReview;
    for(const r of [adopted,alternatives])for(const o of index(r,3000,'단차 검토').values())
      ensure(members.some(t=>t.id===o.id)&&[o.baseOffset??0,o.topOffset??0].every(Number.isFinite),'단차 부재 확인',o.id);
  }
  validateDetailHistory(g);
  const tables=[...rc.beams,...rc.beamCases].filter(a=>a.stations);
  ensure(tables.every(a=>within(a.stations,3)&&a.stations.length>=1),'RC 보 검토 구간 확인');
}
