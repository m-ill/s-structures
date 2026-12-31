import {reviewWallSection} from '../rc/wallSectionReview.js';
import {auditFor,natural,positive,rebar,requireInput} from './precastCommon.js';
import {rectangle,shear,flexure} from './plateCommon.js';
import {wallStripForces,sampledWallStrip} from './wallPressure.js';

export {garageWallLoads,wallStripForces} from './wallPressure.js';

function layer(bar) {
  const {areaMm2,diameterMm}=rebar(bar?.diameter);
  requireInput(positive(bar.spacing,bar.fy) && bar.spacing>diameterMm && bar.fy<=600,'벽체 철근 입력 확인');
  return {diameter:diameterMm,fy:bar.fy,spacing:bar.spacing,area:areaMm2*1000/bar.spacing};
}

function close(r) {
  const {checks,holds}=r.result;
  if (checks.some(c=>c.status==='NG')) r.result.status='NG';
  if (!holds.length && checks.length && checks.every(c=>c.status==='OK')) r.result.status='OK';
  return r.result;
}
function inputFailure(r,e) {
  if (!e.input && e.code!=='REBAR_CATALOG_SIZE_MISMATCH') throw e;
  r.hold(e.input?e.message:'벽체 철근 규격 확인');
  return close(r);
}

// Compare the scheduled steel on both faces against the actual CAD thickness.
// Layer count, nominal area and the separate diameters on each face matter.
export function checkGarageWallSegment(segment={},schedule) {
  const r=auditFor({...segment,kind:'wall-detail',printed:null},{});
  try {
    const t=segment?.t;
    if (segment?.detailAmbiguous) r.hold(segment.detailAmbiguous);
    requireInput(positive(t) && segment.mark && segment.mark===schedule?.mark,'벽체 두께·배근 일람 확인');
    requireInput([1,2].includes(schedule.layers),'철근 배치 면수 확인');
    const v=layer(schedule.v),h=layer(schedule.h),u=schedule.inner?layer(schedule.inner):v;
    const bars=[v,h,u],layers=schedule.layers;
    const reinforcement=(a,b)=>({
      spacing:Math.max(a.spacing,b.spacing)/1000,layers,diameter:a.diameter/1000,
      area:((layers===2?a.area+b.area:a.area)/layers)*Math.max(a.spacing,b.spacing)/1e9
    });
    const review=bars=>reviewWallSection({thickness:t/1000,fy:h.fy,
      verticalReinforcement:reinforcement(v,u),horizontalReinforcement:reinforcement(h,h),
      reinforcementClass:bars.every(b=>b.fy>=400 && b.diameter<=16)?
        'deformed-400-or-higher-d16-or-smaller':'deformed-other'});
    const data=review([h]);
    for (const [suffix,label,source] of [['vertical','수직',review([v,u])],['horizontal','수평',data]]) {
      const q=source['wall-minimum-'+suffix+'-reinforcement'];
      r.check(suffix,label+' 최소 철근량',q.requiredRatio*t*1000,q.providedRatio*t*1000,'mm²/m','KDS 14 20 72 4.2');
    }
    r.check('spacing','벽체 철근 간격',Math.max(...bars.map(b=>b.spacing)),
      1000*data['wall-bar-spacing'].spacingLimit,'mm','KDS 14 20 72 4.2');
    if (t!==schedule.thickness) r.hold('도면·일람 두께 불일치');
    if (segment.detailAmbiguous) {
      r.hold(segment.detailAmbiguous);
      for (const c of r.result.checks) {
        c.assumedStatus=c.status;
        c.status='NOT_CHECKED';
      }
    }
    if (segment.aboveBW101) r.hold('하부 외벽 상단의 토압·실제 개구부와 뒤채움 확인');
    if (schedule.alternate?.note) r.hold(schedule.alternate.note);
    if (t>=250 && layers===1) r.hold('두께별 양면배근 적용 범위 확인');
    r.hold('개구부·경계부·기초 전달·소요 전단보강 별도 검토');
    return close(r);
  } catch (e) { return inputFailure(r,e); }
}

// A Gen wall sorting sheet reports the required As-H separately from the
// H-Rebar layout. Check only a provable lower bound, never infer a full
// resistance from the separately sorted columns.
function sortedShearMinimum(r,t,h,vertical) {
  const {moment:m,shear:v,fc,N}=r.item;
  if (r.model || m.member==null || m.combination==null || m.member!==v.member ||
      m.combination!==v.combination || m.length!==v.length) return;
  // KDS 14 20 22 4.9.2. With normal-weight concrete, d <= lw and |N|
  // treated as compression, (4.9-1) bounds both the detailed minimum of
  // (4.9-1),(4.9-2) and the simplified concrete term. Use a strict trigger.
  const threshold=.75/2*(.28*Math.sqrt(fc)*t*v.length/1000+Math.abs(N)/4);
  if (!(v.value>threshold)) return;
  const required=.0025*400/Math.max(400,Math.min(500,h.fy))*t*1000;
  r.capacity.horizontalMinimum={threshold,required,provided:2*h.area};
  r.check('horizontal-shear-minimum','정렬표 수평전단 최소 철근량',required,2*h.area,
    'mm²/m','KDS 14 20 22 4.9.3(1)~(2)');
  // Section 4.9.3(4) has the same lower bound. The additional vertical
  // demand in (4.9-4) needs the governing design shear reinforcement.
  r.check('vertical-shear-minimum','정렬표 수직전단 철근량 하한',required,2*vertical.area,
    'mm²/m','KDS 14 20 22 4.9.3(4)');
  const spacing=Math.min(v.length/3,3*t,450);
  const regular=Math.max(t,Math.min(v.length/5,spacing)),hook=Math.max(t,spacing);
  const conditional=h.spacing>regular && h.spacing<=hook;
  r.check('horizontal-shear-spacing','정렬표 수평전단 간격',h.spacing,
    h.spacing>regular?hook:regular,'mm','KDS 14 20 22 4.9.3(3)',conditional?'NOT_CHECKED':undefined);
  r.check('vertical-shear-spacing','정렬표 수직전단 간격',vertical.spacing,spacing,
    'mm','KDS 14 20 22 4.9.3(5)');
  if (conditional) r.hold('수평전단 간격 완화용 단부·접합부 후크 또는 기계적 정착 확인');
  r.hold('수직전단 철근은 최소비 하한만 대조 · 소요 수평전단 철근비와 식 (4.9-4) 확인');
  const c=r.result.comparisons.find(x=>x.id==='horizontal');
  if (c) {
    const delta=required-c.printed;
    c.worksheet={value:required,delta,match:Math.abs(delta)<=.5*10**-c.digits+1e-9,
      method:'horizontal-shear-minimum',settingsConfirmed:false};
  }
  r.hold('정렬표 As-H 최소량과 H-Rebar 배치량 구분 · 동일 부재·조합의 축력 동시성 및 지배 위치 확인');
}

function sortedWall(r,t) {
  const {provided,schedule,moment,shear:V,fc,N}=r.item;
  requireInput(positive(moment?.length,V?.length) && natural(moment.value,V.value) &&
    Number.isFinite(N) && provided,'평면내 지배 단면력과 경간 확인');
  const v=layer(provided.v),h=layer(provided.h);
  r.compare('vertical','수직 양면 철근량',2*v.area,'mm²/m');
  r.compare('horizontal','수평 양면 철근량',2*h.area,'mm²/m');
  sortedShearMinimum(r,t,h,v);
  // KDS 14 20 22 4.9.1(3), 4.9.2(3). Upper bound only. The sorted
  // Pu, Mc and Vu columns are not evidence of simultaneous section forces.
  const limit=.75*5/6*Math.sqrt(fc)*t*.8*V.length/1000;
  r.check('shear-ceiling','면내 전단강도 상한',V.value,limit,'kN','KDS 14 20 22 4.9',
    V.value<=limit?'NOT_CHECKED':'NG');
  Object.assign(r.forces,{N,moment,shear:V});
  r.capacity.shearCeiling=limit;
  r.hold('면내 전단 상한 검토 · 축력·휨 상관 및 실제 전단강도 별도');
  if (moment.member!==V.member || moment.combination!==V.combination)
    r.hold('모멘트·전단 지배 벽체 또는 조합 불일치');
  if (schedule.thickness!==r.item.thickness) r.hold('정렬표·일람 두께 불일치');
  r.result.detail=checkGarageWallSegment({...r.item,t},schedule);
}

// An input shown to fixed precision has a finite resolution. Bound its
// propagated effect using the strip influence line. Keep strict matches intact.
function compareStrip(r,key,label,value,unit,continuous,L,kind) {
  const n=r.result.comparisons.length;
  r.compare(key,label,value,unit);
  if (n===r.result.comparisons.length) return;
  const c=r.result.comparisons[n];
  c.continuous=continuous;
  const {pressureDigits:p,boundaryDigits:b}=r.item;
  if (![p,b].every(z=>Number.isInteger(z)&&z>=0&&z<=10)) return;
  const pressure=.5*10**(-p),moment=.5*10**(-b);
  c.inputBound=kind==='M'?moment+pressure*L**2/8:2*moment/L+pressure*L/2;
  c.withinResolution=c.delta!==null && Math.abs(c.delta)<=c.inputBound+.5*10**(-c.digits);
}

function reviewStory(r,story,t) {
  const {kind,fc,cover,schedule,referenceDiameters,referenceFy,profile}=r.item;
  const {level,top,bottom,moments,shears}=story;
  requireInput(Array.isArray(moments) && Array.isArray(shears) && positive(bottom-top) &&
    moments.every(m=>m?.id && typeof m.position==='string' && natural(m.Mu)) &&
    shears.every(q=>q?.id && typeof q.position==='string' && natural(q.critical)) &&
    moments.length===(kind==='panel'?6:3) && shears.length===(kind==='panel'?4:2),'벽체 단면력 위치 확인');
  const [a,b]=referenceDiameters.map(x=>rebar(x).diameterMm);
  const db=(a+b)/2, v=layer(schedule.v),h=layer(schedule.h),inner=schedule.inner?layer(schedule.inner):v;
  const sourceDepth=t-cover-db/2;
  requireInput(positive(sourceDepth-db,referenceFy,cover) && referenceFy<=600 &&
    t>cover+Math.max(v.diameter,inner.diameter)+h.diameter,'벽체 피복·층별 유효깊이 확인');
  let strip,grid;
  const L=(bottom-top)/1000;
  if (kind==='strip') {
    requireInput(moments.every((m,i)=>m.axis==='V' && m.position===['Upper','Middle','Lower'][i]) &&
      shears.every((m,i)=>m.axis==='V' && m.position===['Upper','Lower'][i]),'상단·경간·하단 단면 순서 확인');
    const Mtop=-moments[0].Mu, Mbottom=-moments[2].Mu;
    strip=wallStripForces(profile,{top,bottom,Mtop,Mbottom});
    requireInput(!!strip,'벽체 지점모멘트·토압도 확인');
    const {at,...result}=strip;
    grid=sampledWallStrip(profile,{top,bottom,Mtop,Mbottom},story.divisions);
    if (grid) Object.assign(result,{sampledPeak:grid.peak,divisions:grid.divisions,
      sampledVtop:grid.Vtop,sampledVbottom:grid.Vbottom});
    if (story.detailMissing) r.hold(level+' 수직·수평 실제 배근 확인');
    r.result.stories.push({...result,level,h:bottom-top,thickness:t});
    compareStrip(r,moments[1].id+'.moment',level+' 경간 양모멘트',grid?.peak??strip.Mmid,'kN·m/m',strip.Mmid,L,'M');
  } else r.result.stories.push({level,h:bottom-top,thickness:t,moments,shears});
  for (const m of moments) {
    const {axis,id,Mu,face,position}=m;
    requireInput(natural(Mu) && ['V','H'].includes(axis) && ['inner','outer'].includes(face),'벽체 휨 방향·작용면 확인');
    const horizontal=axis==='H',label=level+' '+axis+' '+position;
    // Reference software uses a trial mixed pair to size its reinforcement.
    const ds=sourceDepth-(horizontal?a:0), area=rectangle(Mu,fc,referenceFy,ds);
    r.compare(id+'.As',label+' 소요 철근량',area,'mm²/m');
    r.compare(id+'.rho',label+' 소요 철근비',area===null?null:area/(10*ds),'%');
    if (story.detailMissing) continue;
    const first=face==='inner'?inner:v,bar=horizontal?h:first;
    const d=t-cover-(horizontal?first.diameter:0)-bar.diameter/2;
    const added=!horizontal && face==='outer' && schedule.extraLength?.[level]?.[position.toLowerCase()];
    const demand=strip && face==='inner'?Math.max(0,strip.Mmid,grid?.Mmid??0):Mu;
    flexure(r,label+' 면외 휨',id,demand,bar.area*(added>0?2:1),bar.fy,d);
    if (added>0) r.hold('외측 추가근 연장·정착 및 위험단면 범위 확인');
  }
  for (const v0 of shears) {
    const {axis,id,position,critical}=v0;
    requireInput(natural(critical) && ['V','H'].includes(axis),'벽체 전단 방향·단면 확인');
    const first=position==='Upper', horizontal=axis==='H';
    const label=level+' '+axis+' '+position;
    const ds=sourceDepth-(horizontal?db:0);
    r.compare(id+'.capacity',label+' 전단강도',shear(fc,ds),'kN/m');
    const d=t-cover-(horizontal?Math.max(v.diameter,inner.diameter)+h.diameter/2:Math.max(v.diameter,inner.diameter)/2);
    let demand=critical;
    if (strip) {
      requireInput(d<bottom-top && ds<bottom-top,'벽체 전단 위험단면 확인');
      const atDepth=(q,x)=>Math.abs(q.at(first?top+x:bottom-x).V);
      const end=q=>Math.abs(first?q.Vtop:q.Vbottom);
      compareStrip(r,id+'.shear',label+' 지점전단',end(grid||strip),'kN/m',end(strip),L,'V');
      compareStrip(r,id+'.critical',label+' 위험단면 전단',atDepth(grid||strip,ds),'kN/m',atDepth(strip,ds),L,'V');
      demand=Math.max(atDepth(strip,d),atDepth(grid||strip,d));
    }
    if (story.detailMissing) continue;
    r.check(id+'.shear',label+' 면외 전단',demand,shear(fc,d),'kN/m','strength');
  }
}

export function checkGarageWall(item={},actual={}) {
  item=item||{};
  actual=actual||{};
  const r=auditFor(item,actual);
  r.result.stories=[];
  try {
    const {schedule,fc,kind}=item;
    const t=actual.thickness===undefined?item.thickness??schedule?.thickness:actual.thickness;
    requireInput(positive(t,fc) && fc>=18 && fc<=40 && item.mark && item.mark===schedule?.mark,'벽체 두께·강도·일람 확인');
    if (kind==='sorting') sortedWall(r,t);
    else {
      requireInput(['strip','panel'].includes(kind) && Array.isArray(item.stories) &&
        item.stories.length && item.stories.every(s=>s?.level && positive(s.thickness)) &&
        Array.isArray(item.referenceDiameters) && item.referenceDiameters.length===2,'벽체 계산 형식 확인');
      for (const story of item.stories) {
        const applies=actual.level?story.level===actual.level:story.thickness===schedule.thickness;
        reviewStory(r,story,applies?t:story.thickness);
      }
      r.result.detail=checkGarageWallSegment({...item,t},schedule);
      if (t!==schedule.thickness) r.hold('두께 변경 민감도 · 원단면력으로 대조, 변경 강성 재해석 필요');
      r.hold('토압 조합·지하수위·축력·면내 및 면외 복합작용 검토');
    }
    if (r.result.detail) {
      r.result.checks.push(...r.result.detail.checks);
      r.result.detail.holds.forEach(r.hold);
      delete r.result.detail;
    }
    if (r.result.comparisons.some(c=>!c.match)) r.hold('원계산서 수치·입력 정밀도 대조');
    return close(r);
  } catch (e) { return inputFailure(r,e); }
}
