import * as numeric from './numeric.js';
import { count, positive, rebar } from './precastCommon.js';
import { castDepth, castBarDepth } from './castDepth.js';

// Drawing-based detailing screens, in mm. No installation, anchorage capacity,
// connection strength or continuity is inferred from the presence of a line.
const eps=1e-5;
const pt=a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const project=(p,q,u)=>(p[0]-q[0])*u[0]+(p[1]-q[1])*u[1];
const at=(o,i)=>i?o.b:o.a;
const support=(o,i)=>i?o.supportB:o.supportA;
const level=(o,i)=>(i?o.endOffset:o.startOffset)??o.offset??0;
const pcColumn=t=>t?.kind==='column'&&t.o.material==='PC';
const pcBeam=t=>t?.kind==='beam'&&t.o.material==='PC';
const nmm=v=>Math.round(v*1000)/1000;
const fullLength=t=>positive(t?.bar,t?.upperMm,t?.lowerMm,t?.upperLapMm,t?.lowerLapMm,t?.hookMm,t?.bendInsideMm,t?.hookOverallMm);

function end(item,i) {
  const {o}=item, a=at(o,i),b=at(o,1-i),face=o.faces?.[i];
  if (!pt(a)||!pt(b)||!pt(face)||!pt(o.faces[1-i])) return;
  const l=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if (l>eps) return {item,i,a,face,u:[(b[0]-a[0])/l,(b[1]-a[1])/l]};
}
function rectangle(t) {
  const {x,y,b,h,rotation=0}=t.o,r=rotation*Math.PI/180;
  if (!pt([x,y])||!positive(b,h)||!Number.isFinite(r)) return;
  const c=[x,y],u=[numeric.cos(r),numeric.sin(r)],v=[-u[1],u[0]];
  return {id:t.o.id,c,
    contains:p=>pt(p)&&Math.abs(project(p,c,u))<=b/2+eps&&Math.abs(project(p,c,v))<=h/2+eps,
    extent:d=>(b*Math.abs(dot(u,d))+h*Math.abs(dot(v,d)))/2};
}

// A beam supported by the side of a PC girder at its column end is not
// automatically a midspan ledge. Both the girder end and the RC axis must
// actually pass through the named supporting column.
function supportColumn(items,other,a) {
  if (pcColumn(other)) return rectangle(other);
  if (!pcBeam(other)) return;
  const matches=[];
  for (const i of [0,1]) {
    const t=items.get(support(other.o,i));
    const c=pcColumn(t)&&rectangle(t);
    if (c&&c.contains(at(other.o,i))&&c.contains(a)) matches.push(c);
  }
  if (matches.length===1) return matches[0];
}
function contacts(mesh,arm,c) {
  const ends=[],hosts=new Set();
  for (const t of mesh.items.values()) {
    if (t.kind!=='beam'||t.level!==arm.item.level||t===arm.item) continue;
    for (const i of [0,1]) if (support(t.o,i)===c.id) {
      const e=end(t,i);
      if (!e) continue;
      ends.push(e);
      if (pcBeam(t)&&c.contains(e.a)) hosts.add(t.o.id);
    }
  }
  for (const t of mesh.items.values()) {
    if (t.kind!=='beam'||t.level!==arm.item.level||t.o.material!=='RC'||t===arm.item) continue;
    for (const i of [0,1]) if (hosts.has(support(t.o,i))&&c.contains(at(t.o,i))) {
      const e=end(t,i);
      if (e) ends.push(e);
    }
  }
  return ends;
}

function station(g,item,i) {
  const detail=item.review?.detail;
  const d=g.rc?.beams?.find(b=>b.id===detail);
  if (!d||!positive(d.fc,d.fy)||d.widthMm!==item.o.width||d.depthMm!==item.o.depth||!Array.isArray(d.stations)) return;
  const name=Boolean(i)!==Boolean(item.o.reverse)?'End(J)':'End(I)';
  const rows=d.stations.filter(s=>['Both End','All Section',name].includes(s.name)||
    (item.o.reverse==null&&['End(I)','End(J)'].includes(s.name)));
  if (rows.length&&rows.length<=2) return {d,rows};
}
function barRow(s,d,f,agg) {
  if (!s||!Array.isArray(s.layers)||!s.layers.length||s.layers.length>8||!s.layers.every(count)) return;
  const edge=s.centerMm??d.centerMm, clear=d.layerClearMm??f.spacing.layerMinMm;
  let diameter;
  try { diameter=rebar(s.bar).diameterMm; } catch { return; }
  if (!positive(edge,clear,diameter)||edge<diameter/2||2*edge>=d.widthMm) return;
  const last=edge+(s.layers.length-1)*(diameter+clear);
  if (last>=d.depthMm/2) return;
  const pitch=diameter+Math.max(diameter,f.spacing.minMm,agg*f.spacing.aggregateFactor);
  return {bar:s.bar,diameter,edge,last,pitch,layers:s.layers,
    length:f.development.bars.find(v=>v.bar===s.bar)};
}

// Optimistic upper bound per horizontal layer. Fit bar centres into the
// opening or outside the column faces. Obstacles, couplers, bend radii and
// tolerances may reduce this count. Cuts require replacement, not deletion.
function passage(row,width,c0,halfColumn,opening) {
  const edge=width/2-row.edge,r=row.diameter/2, halfSlot=opening/2;
  const windows=[[-edge,c0-halfColumn-r],[c0-halfSlot+r,c0+halfSlot-r],[c0+halfColumn+r,edge]]
    .map(([a,b])=>[Math.max(-edge,a),Math.min(edge,b)]).filter(([a,b])=>b>=a);
  let last=-Infinity,limit=0;
  for (const [a,b] of windows) {
    const start=Math.max(last+row.pitch,a);
    if (start>b) continue;
    const more=Math.floor((b-start+eps)/row.pitch);
    last=start+more*row.pitch;
    limit+=more+1;
  }
  let cuts=0,minimum=0;
  for (const n of row.layers) {
    minimum+=Math.max(0,n-limit);
    for (let i=0;i<n;i++) {
      const x=n===1?0:edge*(2*i/(n-1)-1);
      if (!windows.some(([a,b])=>a-eps<=x&&x<=b+eps)) cuts++;
    }
  }
  return {bar:row.bar,layers:row.layers,pitchMm:nmm(row.pitch),perLayer:limit,
    equalSpacingInterference:cuts,minRelocate:minimum,requiredReplacementIfCut:cuts};
}

function lateral(ends,arm,normal,opp,f) {
  const a=arm.item.o, bySide=[[],[]];
  for (const e of ends) if (pcBeam(e.item)&&Math.abs(dot(e.u,arm.u))<.005) {
    const sign=dot(e.u,normal)>0?1:-1;
    const space=nmm(a.width/2-sign*project(e.face,arm.face,normal));
    const ix=f.panel.limitsMm.findIndex(v=>space<v);
    const nominal=space>=0&&ix>=0?f.panel.counts[ix]:null;
    bySide[sign>0?1:0].push({id:e.item.o.id,aMm:space,nominal,
      square:Math.abs(dot(e.u,arm.u))<eps,
      sameLevel:level(a,arm.i)===level(e.item.o,e.i)});
  }
  if (bySide.some(list=>list.length!==1)) return;
  const sides=bySide.flat();
  const matched=!opp.length&&(a.faceWidth??a.width)===a.width&&
    sides.every(s=>s.square&&s.sameLevel&&Number.isInteger(s.nominal)&&s.nominal>=0);
  return {page:f.pages.panel,sides,matched,count:matched?sides[0].nominal+sides[1].nominal:null};
}

function valid(f) {
  const {development:d,spacing:s,panel:t}=f??{};
  return f?.version===1&&positive(f.pages?.single,f.pages?.through,f.pages?.panel)&&
    Array.isArray(f.schedules)&&f.schedules.length<=500&&
    f.schedules.every(v=>typeof v?.mark==='string'&&positive(v.page))&&
    Array.isArray(d?.bars)&&d.bars.length<=20&&d.bars.every(fullLength)&&
    positive(d.fc,d.fy,d.ratio,d.topCastBelowMm,d.sideCoverMm,d.returnCoverMm,d.hookPenalty,
      f.examplePassageMm,f.basementOpeningMm,f.returnOffsetMm,s?.minMm,s?.aggregateFactor,s?.layerMinMm,s?.coverMm)&&
    d.hookPenalty>=1&&
    Array.isArray(t?.limitsMm)&&Array.isArray(t.counts)&&t.limitsMm.length===t.counts.length&&
    t.limitsMm.length>0&&t.limitsMm.every((v,i)=>v>(t.limitsMm[i-1]??0)&&Number.isFinite(v))&&
    t.counts.every(n=>Number.isInteger(n)&&n>=0);
}

export function reviewCastJoint(g,mesh,item,side,other) {
  const f=g?.fabrication?.cast;
  if (!valid(f)||!mesh?.items||item?.kind!=='beam'||item.o?.material!=='RC'||![0,1].includes(side)||
    !other?.o||support(item.o,side)!==other.o.id) return null;
  const arm=end(item,side),o=item.o;
  if (!arm||!positive(o.width,o.depth)) return null;
  const c=supportColumn(mesh.items,other,arm.a);
  if (!c||!c.contains(arm.a)) return null;
  const vertical=castDepth(g,item,side,mesh.items.get(c.id)??other,other);
  const separated=vertical.state==='gap'||vertical.state==='face';
  const u=arm.u,v=[-u[1],u[0]],ends=contacts(mesh,arm,c);
  const opposite=ends.filter(e=>dot(e.u,u)<-.99999), rc=opposite.filter(e=>e.item.o.material==='RC');
  const q=rc.length===1&&rc[0],peer=q?.item?.o;
  const aligned=!!q&&opposite.length===1&&Math.abs(project(q.face,arm.face,v))<=eps&&
    Math.abs(dot(q.u,v))<=eps&&level(o,side)===level(peer,q.i)&&o.width===peer.width&&o.depth===peer.depth;
  const through=aligned&&!separated;
  const note=ends.find(e=>pcBeam(e.item)&&f.schedules.some(s=>s.mark===e.item.o.calc&&s.page===e.item.o.schedule));
  const opening=note?f.basementOpeningMm:f.examplePassageMm;
  const panel=lateral(ends,arm,v,opposite,f);
  const facing=through&&station(g,q.item,q.i);
  const ev={columnId:c.id,offsetMm:nmm(project(arm.face,c.c,v)),columnProjectionMm:nmm(2*c.extent(v)),
    page:rc.length?f.pages.through:f.pages.single,opposite:opposite.map(x=>x.item.o.id),throughCandidate:through,
    openingMm:opening,openingSchedule:note?.item.o.schedule,openingBeam:note?.item.o.id,
    returnOffsetMm:f.returnOffsetMm,panel,vertical,stations:[],designTransferAllowed:false};
  if (facing) ev.oppositeStations=facing.rows.map(s=>({name:s.name,bar:s.top.bar,layers:s.top.layers}));
  const checks=[],holds=[],hold=s=>{if (!holds.includes(s)) holds.push(s);};
  const add=(id,label,demand,capacity,unit)=>{
    const ratio=Number.isFinite(demand)&&demand>=0&&positive(capacity)?demand/capacity:null;
    checks.push({id,label,demand:Number.isFinite(demand)?demand:null,capacity:positive(capacity)?capacity:null,
      unit,ratio,status:ratio==null?'NOT_CHECKED':'REVIEW'});
  };
  const reaction=item.review?.actions?.reactions?.[side];
  const shear=reaction&&Math.max(Math.abs(reaction.dead),Math.abs(reaction.strength));
  add('jointStrength','접합부 전단 전달강도',shear,null,'kN');
  add('temporary','타설 단계 거치·동바리',Math.abs(reaction?.erection),null,'kN');
  checks.push({id:'verticalContact',label:'접합부 공통 높이',demand:vertical.overlapMm,capacity:null,
    unit:'mm',ratio:null,status:vertical.overlapMm>0?'REVIEW':'NOT_CHECKED'});
  if (vertical.state==='unknown') hold('접합부 표고 미확인 · 표시 공간은 평면 투영 기준');
  if (vertical.state==='gap') hold('접합부 수직 공백 · 덧살·받침과 하중 전달 경로 확인');
  if (vertical.state==='face') hold('면 접촉만 확인 · 지압과 철근 정착 상세 별도 확인');
  if (vertical.state==='partial') hold('일부 높이만 겹침 · 돌출부, 단차면과 유효 정착 범위 확인');
  hold('접합부 전단·구속, 타설 순서·거푸집 및 임시 지지 반력 확인');
  hold('간섭 상부근 절단 시 동수 보강·관통근 정착 및 첫 스터럽 실제 배치 확인');
  if (!note) hold('개구는 접합 예시도 실측치 · 해당 위치의 제작도 확인');
  if (rc.length&&!through) hold('맞은편 보의 축·단차·단면 또는 복수 접속 확인');
  if (through) hold('마주보는 보의 연속 배근과 이음 위치 확인');
  if (panel&&!panel.matched) hold('양측 PC 거더 접합의 단차·폭·방향 및 a 구간 적용성 확인');
  if (o.faceWidth&&o.width!==o.faceWidth) hold('배치도와 보 일람표 폭 상충');
  const detail=station(g,item,side),agg=g.design?.aggregateMm;
  ev.aggregateMm=positive(agg)?agg:null;
  if (!ev.aggregateMm) hold('골재 치수 미제공 · 도면상 간격 하한만 반영');
  if (detail?.rows.length>1) hold('단부 I/J 방향 미확정 · 양쪽 배근안 별도 표시');
  const panelWidth=project(arm.face,c.c,u)+c.extent(u);
  const projection=through?project(arm.face,peer.faces[1-q.i],u):panelWidth;
  if (detail) for (const s of detail.rows) {
    const {d}=detail,prefix=s.name+'.', L=f.development;
    const top=barRow(s.top,d,f,ev.aggregateMm??0),bot=barRow(s.bottom,d,f,ev.aggregateMm??0);
    if (!top||!bot||opening>2*c.extent(v)) {hold('접합부 개구·주근 단면 입력 확인');continue;}
    const pass=passage(top,o.width,project(c.c,arm.face,v),c.extent(v),opening);
    const depth=castBarDepth(vertical,top,bot,f.spacing.layerMinMm);
    const topBlocked=depth.topPath===false,botBlocked=depth.bottomPath===false;
    const info={name:s.name,detail:d.id,top:pass,bottom:{bar:bot.bar,layers:bot.layers},vertical:depth};
    if (topBlocked) hold('상부근 일부 또는 전부가 공통 높이 밖 · 평면 통과 상한과 정착 경로 확인');
    if (botBlocked) hold('하부근 일부 또는 전부가 공통 높이 밖 · 갈고리와 이음 경로 확인');
    ev.stations.push(info);
    add(prefix+'pass','상부근 직선 통과 상한',Math.max(...top.layers),topBlocked?null:pass.perLayer,'본/단');
    if (pass.equalSpacingInterference) add(prefix+'replace','등간격 간섭근 절단 시 보강',
      topBlocked?null:pass.requiredReplacementIfCut,null,'본');
    if (panel?.count) {
      add(prefix+'field','패널존 하부 동경 현장근',botBlocked?null:panel.count,null,'본');
      for (const [i,e] of panel.sides.entries()) if (e.nominal>0) {
        const needed=bot.diameter+(e.nominal-1)*bot.pitch;
        add(prefix+'width'+i,'하부 현장근 최소 폭 '+(i+1),needed,botBlocked?null:e.aMm,'mm');
      }
    }
    if (d.fc!==L.fc||d.fy!==L.fy||!top.length||!bot.length) {hold('재료·직경에 맞는 정착표 확인');continue;}
    const x=top.length,y=bot.length,h=o.depth-top.last-top.diameter/2;
    const high=o.depth-top.edge-top.diameter/2>L.topCastBelowMm;
    info.topLdMm=high?x.upperMm:x.lowerMm;
    info.topLapMm=high?x.upperLapMm:x.lowerLapMm;
    info.bottom.hookMm=y.hookMm;
    info.bottom.hookUnreducedMm=nmm(y.hookMm*L.hookPenalty);
    info.bottom.bendInsideMm=y.bendInsideMm;
    info.bottom.lapMm=bot.last-bot.diameter/2>L.topCastBelowMm?y.upperLapMm:y.lowerLapMm;
    info.matchTop=!topBlocked&&!!facing&&facing.rows.every(t=>t.top.bar===top.bar&&
      (t.top.centerMm??facing.d.centerMm)===top.edge&&t.top.layers.length===top.layers.length&&
      t.top.layers.every((n,i)=>n===top.layers[i]));
    if (through&&!info.matchTop) hold('맞은편 보 상부근의 직경·열·배치 또는 이음 상세 불일치');
    add(prefix+'topLd',info.matchTop?'상부근 연속 시 직선 공간':'기둥 내 상부근 직선 공간',
      info.topLdMm,topBlocked?null:(info.matchTop?projection:panelWidth)-f.spacing.coverMm,'mm');
    if (aligned) add(prefix+'topLap','상부 B급 이음 가정 시 경간 공간',info.topLapMm,
      topBlocked?null:project(q.face,peer.faces[1-q.i],u)-f.spacing.coverMm,'mm');
    // The dimension at the corbel is a return offset, never Ldh.
    add(prefix+'hook','하부 갈고리 피복 미확인 시 수평 공간',info.bottom.hookUnreducedMm,
      botBlocked?null:panelWidth-f.spacing.coverMm,'mm');
    add(prefix+'bend','하부 절곡 수직 공간',y.hookOverallMm,
      botBlocked?null:depth.bendAvailableMm??(h-(bot.last-bot.diameter/2)-f.spacing.layerMinMm),'mm');
    if (panel?.count) add(prefix+'bottomLap','하부 B급 이음 시 경간 공간',info.bottom.lapMm,
      botBlocked?null:project(o.faces[1-side],arm.face,u)-f.spacing.coverMm,'mm');
    hold('정착표의 (c+Ktr)/db='+L.ratio+'와 피복 요건, 실제 갈고리·겹침·커플러 정착길이 확인');
  }
  if (ev.stations.length&&ev.stations.every(s=>s.vertical.topPath===false)) ev.throughCandidate=false;
  if (panel&&(separated||ev.stations.length&&ev.stations.every(s=>s.vertical.bottomPath===false))) {
    panel.matched=false; panel.count=null;
  }
  if (!ev.stations.length) add('schedule','단부 배근 형식 확인',null,null,'');
  if (checks.some(a=>a.ratio>1)) hold('직선·절곡 공간 검토에서 부족한 경로의 재배치 및 대체 정착 상세 필요');
  return {method:pcBeam(other)?'combined':'cast',support:other.o.id,checks,holds,evidence:ev};
}
