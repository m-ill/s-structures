import {reviewCap,worksheetPunching} from './pileCap.js';

// Coordinates in mm, N positive down (kN), applied Mx/My right-handed (kN·m).
// A support action on the superstructure must first be reversed at the interface.
const valid = (...v) => v.every(Number.isFinite);
const positive = (...v) => valid(...v) && v.every(x => x > 0);
const point = p => valid(p?.x,p?.y);
const action = p => valid(p?.N,p?.Mx,p?.My);
const sum = (a,f) => a.reduce((s,x) => s+f(x),0);
const purposes = ['service','strength'];

function result(spec,load) {
  return {id:spec?.id,purpose:load?.purpose,status:'NOT_CHECKED',checks:[],holds:[],
    piles:[],min:null,max:null,equilibrium:null,designTransferAllowed:false};
}
function hold(r,reason) {
  if (!r.holds.includes(reason)) r.holds.push(reason);
  return r;
}
function finish(r) {
  if (r.checks.some(c => c.status==='NG')) r.status='NG';
  return r;
}
function check(r,id,label,demand,capacity,unit='kN',details={}) {
  const known = valid(demand,capacity) && demand>=0 && capacity>=0;
  const ratio = known && capacity>0 ? demand/capacity : known && demand===0 ? 0 : null;
  const status = !known ? 'NOT_CHECKED' : demand>capacity+1e-9 ? 'NG' : 'OK';
  r.checks.push({id,label,demand,capacity,ratio,unit,status,...details});
}


// A line of vertical springs cannot furnish a free couple about its own
// axis. Quantify the missing restraint without crediting any unproved path
// or adding a second copy of a neighbouring reaction to the load ledger.
function lineRestraint(r,forces,group,load,eq) {
  if (forces.length<2) return;
  const a=forces[0],b=forces[1],dx=b.x-a.x,dy=b.y-a.y;
  const L=Math.hypot(dx,dy)*Math.sign(Math.abs(dx)>Math.abs(dy)?dx:dy);
  const ux=dx/L,uy=dy/L;
  const project=(x,y)=>ux*x+uy*y;
  const moment=project(eq.Mx,eq.My);
  const actions=Array.isArray(load.actions)&&load.actions.every(action)?load.actions:[];
  const applied=actions.length?sum(actions,v=>project(v.Mx,v.My)):project(load.Mx,load.My);
  const line={axis:[ux,uy],requiredMx:-eq.Mx,requiredMy:-eq.My,
    eccentricityMoment:moment-applied,appliedMoment:applied,
    meanHeadMoment:-moment/forces.length,options:[],designTransferAllowed:false};
  for (const q of Array.isArray(group.lineOptions)?group.lineOptions:[]) {
    if (!point(q?.a) || !point(q.b)) continue;
    const x=(q.a.x-q.b.x)/1000,y=(q.a.y-q.b.y)/1000;
    const lever=project(y,-x);
    if (Math.abs(lever)<1e-9) continue;
    let target=moment,partial=false;
    if (q.sourceId) {
      // Separate strips. The couple below is for this wall input alone.
      const selected=actions.filter(v=>v.sourceId===q.sourceId);
      if (!selected.length) continue;
      target=sum(selected,v=>project(v.Mx-v.N*(v.y-a.y)/1000,v.My+v.N*(v.x-a.x)/1000));
      partial=true;
    }
    const forceA=-target/lever;
    if (!valid(lever,target,forceA)) continue;
    line.options.push({id:q.id,a:q.a,b:q.b,lever,forceA,forceB:-forceA,
      requiredMoment:-target,partial,note:q.note,designTransferAllowed:false});
  }
  r.lineRestraint=line;
}

function stripPlan(rects) {
  if (!Array.isArray(rects) || !rects.length) return;
  let area=0,x=0,y=0;
  for (const [i,rect] of rects.entries()) {
    if (!Array.isArray(rect) || rect.length!==4 || !valid(...rect)) return;
    const [u,v,a,b]=rect;
    if (a<=u || b<=v || rects.slice(0,i).some(([p,q,r,s])=>u<r && v<s && a>p && b>q)) return;
    const A=(a-u)*(b-v);
    x+=A*(u+a)/2;
    y+=A*(v+b)/2;
    area+=A;
  }
  if (area && valid(area,x,y)) return {area,x:x/area,y:y/area};
}

// R_i = k_i (a + b x_i + c y_i). Retain the mixed second moment for
// unsymmetric layouts. A line of piles can resist only one moment component.
function distribute(r,spec,load,origin,weight,wp) {
  const {piles,diameter,allowCompression,allowTension} = spec;
  const {N,Mx,My,selfWeightFactor} = load;
  if (!purposes.includes(r.purpose) || !action(load) || !point(origin) || !point(wp) ||
      !valid(weight,selfWeightFactor) || weight<0 || selfWeightFactor<0)
    return hold(r,'동시 하중·자중계수·작용점 확인');
  if (!positive(diameter) || !Array.isArray(piles) || !piles.length || !piles.every(point))
    return hold(r,'말뚝 제원·좌표 확인');
  const weighted = piles.some(p => p.k!==undefined);
  if (weighted && !piles.every(p => positive(p.k))) return hold(r,'전 말뚝 축강성 확인');
  for (let i=0;i<piles.length;i++) for (let j=0;j<i;j++)
    if (Math.hypot(piles[i].x-piles[j].x,piles[i].y-piles[j].y)<diameter-1e-6)
      return hold(r,'말뚝 위치 중복 또는 단면 겹침');
  const k = p => weighted ? p.k : 1, K = sum(piles,k);
  const cx = sum(piles,p=>p.x*k(p))/K, cy = sum(piles,p=>p.y*k(p))/K;
  const x = p => (p.x-cx)/1000, y = p => (p.y-cy)/1000;
  const xx = sum(piles,p=>k(p)*x(p)**2), yy = sum(piles,p=>k(p)*y(p)**2);
  const xy = sum(piles,p=>k(p)*x(p)*y(p)), trace = xx+yy, det = xx*yy-xy*xy;
  const W = weight*selfWeightFactor, P = N+W;
  const X = My+N*x(origin)+W*x(wp), Y = -Mx+N*y(origin)+W*y(wp);
  const line = det<=1e-12*trace**2;
  const b = line ? X/(trace||1) : (X*yy-Y*xy)/det;
  const c = line ? Y/(trace||1) : (Y*xx-X*xy)/det;
  const forces = piles.map(p=>({...p,reaction:k(p)*(P/K+b*x(p)+c*y(p))}));
  const eq = {N:sum(forces,p=>p.reaction)-P,Mx:sum(forces,p=>p.reaction*y(p))-Y,
    My:X-sum(forces,p=>p.reaction*x(p))};
  if (!valid(K,cx,cy,xx,yy,xy,b,c,P,X,Y,eq.N,eq.Mx,eq.My) || !forces.every(p=>valid(p.reaction)))
    return hold(r,'말뚝군 수치 범위 확인');
  Object.assign(r,{N:P,Mx:-Y,My:X,selfWeight:weight,factoredWeight:W,
    centroid:{x:cx,y:cy},equilibrium:eq,method:weighted?'rigid-springs':'rigid-equal'});
  if (line) lineRestraint(r,forces,spec,load,eq);
  if (Math.abs(eq.N)>1e-8*Math.max(1,Math.abs(P)) ||
      Math.hypot(eq.Mx,eq.My)>1e-8*Math.max(1,Math.hypot(X,Y)))
    return hold(r,line?'일렬 말뚝 직교모멘트 지지 경로 필요':'말뚝 반력 평형 미충족');
  r.piles=forces;
  r.min=forces.reduce((a,p)=>Math.min(a,p.reaction),Infinity);
  r.max=forces.reduce((a,p)=>Math.max(a,p.reaction),-Infinity);
  if (r.purpose==='service') {
    check(r,'compression','PHC 사용압축',Math.max(0,r.max),positive(allowCompression)?allowCompression:null);
    check(r,'tension','PHC 사용인발',Math.max(0,-r.min),valid(allowTension)&&allowTension>=0?allowTension:null);
    if (r.checks.some(c=>c.status==='NOT_CHECKED')) hold(r,'사용하중 허용압축·인발 근거 확인');
  }
  if (r.min < -1e-9) hold(r,'인발·말뚝두부 연결 및 지지력 재분배 검토');
  hold(r,'지반·침하·군효과·말뚝 본체·두부 연결·횡력 별도 검토');
  return r;
}

export function checkPileGroup(spec,load) {
  const r = result(spec,load);
  if (!positive(spec?.width,spec?.length,spec?.depth,spec?.unitWeight))
    return hold(r,'기초판 치수·단위중량 확인');
  const {width,length,depth,unitWeight,column,diameter,piles} = spec;
  if (!point(column) || !positive(column.width,column.length) ||
      2*Math.abs(column.x)+column.width>width || 2*Math.abs(column.y)+column.length>length)
    return hold(r,'기둥 단면·전달 위치 확인');
  if (Array.isArray(piles) && piles.some(p=>point(p) &&
      (2*Math.abs(p.x)+diameter>width+1e-6 || 2*Math.abs(p.y)+diameter>length+1e-6)))
    return hold(r,'말뚝 단면이 기초판 외측');
  distribute(r,spec,load||{},column,width*length*depth*unitWeight/1e9,
    load?.selfWeightPoint===undefined?{x:0,y:0}:load.selfWeightPoint);
  if (load?.selfWeightFactor && (load.selfWeightPoint?.x || load.selfWeightPoint?.y))
    hold(r,'자중 작용점 변경 근거 및 판 분포 확인');
  if (r.piles.length && r.purpose==='strength') reviewCap(r,spec,load,check,hold);
  return finish(r);
}

function plan(poly) {
  if (!Array.isArray(poly) || poly.length<3 || !poly.every(p=>Array.isArray(p)&&valid(p[0],p[1]))) return;
  const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
  if (same(poly[0],poly.at(-1))) poly=poly.slice(0,-1);
  const turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  const n=poly.length;
  for (let i=0;i<n;i++) {
    const a=poly[i],b=poly[(i+1)%n];
    if (same(a,b)) return;
    for (let j=i+2;j<n;j++) {
      if (!i&&j===n-1) continue;
      const c=poly[j],d=poly[(j+1)%n];
      if ([0,1].some(k=>Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.min(a[k],b[k])>Math.max(c[k],d[k]))) continue;
      if (turn(a,b,c)*turn(a,b,d)<=0 && turn(c,d,a)*turn(c,d,b)<=0) return;
    }
  }
  let A=0,X=0,Y=0;
  const [x,y]=poly[0];
  for (let i=1;i<poly.length-1;i++) {
    const u=poly[i][0]-x,v=poly[i][1]-y,a=poly[i+1][0]-x,b=poly[i+1][1]-y;
    const w=u*b-v*a;
    A+=w; X+=(u+a)*w; Y+=(v+b)*w;
  }
  if (A && valid(A,X,Y)) return {area:Math.abs(A)/2,x:x+X/(3*A),y:y+Y/(3*A)};
}

// Only simultaneous reactions may be combined. Retain unloaded supports as
// omissions, never substitute representative column loads from the worksheet.
export function checkPileMat(group,load) {
  const r=result(group,load), actions=load?.actions;
  const ids=[group?.columnIds,group?.wallIds].flatMap(v=>Array.isArray(v)?v:[]);
  const included=new Set(Array.isArray(actions)?actions.map(a=>a?.sourceId??a?.id):[]);
  r.missingIds=ids.filter(id=>!included.has(id));
  hold(r,'강체 분배 참고값 · 실제 판·지반·말뚝 강성 및 주변 구속 확인');
  if (r.missingIds.length) hold(r,'기둥·벽체 하중 미연결');
  if (!Array.isArray(actions) || !actions.length || !actions.every(a=>point(a)&&action(a)))
    return hold(r,'매트·벽체 동시 하중 확인');
  const shape=plan(group?.polygon)||stripPlan(group?.weightRects), origin=shape||actions[0];
  if (!shape && (group?.polygon?.length || group?.weightRects?.length)) return hold(r,'매트·띠기초 외곽 중첩 또는 단면 형상 확인');
  const known=shape && positive(group?.depth,group?.unitWeight);
  if (!known) hold(r,'매트 면적·두께·단위중량 미상으로 자중 제외');
  const weight=known ? shape.area*group.depth*group.unitWeight/1e9 : 0;
  r.actionCount=actions.length;
  r.plan=shape||{x:origin.x,y:origin.y,area:null};
  distribute(r,group||{},{
    ...load,N:sum(actions,a=>a.N),
    Mx:sum(actions,a=>a.Mx-a.N*(a.y-origin.y)/1000),
    My:sum(actions,a=>a.My+a.N*(a.x-origin.x)/1000)
  },origin,weight,origin);
  return finish(r);
}

// Uniform rectangular cap only. The overturning table has its own factors.
// Its X arm gives resistance to My about the Y-parallel edge (and vice versa).
// This is the concrete contribution, not an overturning safety verdict.
function compareResistance(item,compare,comparisons,holds) {
  if (item.overturning==null) return;
  const {width,length,depth,unitWeight}=item.spec??{};
  const known=positive(width,length,depth,unitWeight);
  const gross=known?width*length*depth*unitWeight/1e9:null;
  const weight=positive(gross)?gross:null;
  const armX=known?width/2000:null,armY=known?length/2000:null;
  const rows=[];
  for (const purpose of purposes) {
    const input=item.overturning[purpose];
    if (!input) continue;
    const {factor}=input,reactionFactor=item[purpose]?.selfWeightFactor;
    const active=valid(factor,weight)&&factor>=0;
    const resistance=arm=>active && valid(weight*factor*arm)?weight*factor*arm:null;
    const Rx=resistance(armX),Ry=resistance(armY);
    const label=purpose==='service'?'사용':'강도';
    if (!active || !valid(Rx,Ry,reactionFactor) || reactionFactor<0)
      holds.push(label+' 전도 저항 단면·자중계수 확인');
    if (active && valid(reactionFactor) && factor!==reactionFactor)
      holds.push(label+' 자중계수 · 말뚝 반력 '+reactionFactor+' / 전도 저항 '+factor);
    const row={purpose,weight,unitWeight,factor,reactionFactor,armX,armY,Rx,Ry,designTransferAllowed:false};
    rows.push(row);
    for (const [key,text,unit] of [['weight','콘크리트 자중','kN'],['armX','X 팔길이','m'],
      ['armY','Y 팔길이','m'],['Rx','X방향 저항모멘트','kN·m'],['Ry','Y방향 저항모멘트','kN·m']]) {
      const n=comparisons.length,cell=input[key];
      if (cell===undefined) continue;
      if (!Array.isArray(cell) || !valid(cell[0]) || !Number.isInteger(cell[1]) || cell[1]<0 || cell[1]>10) {
        holds.push(label+' 전도 저항 원표 값·표시 자릿수 확인');
        continue;
      }
      compare('overturning.'+purpose+'.'+key,label+' 전도 · '+text,row[key],cell[0],unit,cell[1]);
      if (n===comparisons.length) continue;
      const c=comparisons[n];
      Object.assign(c,{unitWeight,factor,reactionFactor});
      if ((key==='weight' && valid(item.printed?.selfWeight)) ||
          (key.startsWith('arm') && purpose==='strength' && valid(item.overturning.service?.[key]?.[0])))
        c.basis='repeat-layout';
    }
  }
  return rows;
}

// Worksheet audit. Printed cells are observation targets only. Source tables
// use gross pile moments while the independent cap check subtracts dead load.
function worksheet(item) {
  const {id,mark,page,spec}=item;
  const printed=item.printed??{},digits=item.digits??{};
  const service=checkPileGroup(spec,item.service),strength=checkPileGroup(spec,item.strength);
  const comparisons=[];
  const envelope=item.worksheet==='circular-area-envelope'?worksheetPunching(strength,spec):null;
  function compare(key,label,computed,expected,unit,places=0) {
    if (!valid(expected) || !Number.isInteger(places) || places<0 || places>10) return;
    const delta=valid(computed)?computed-expected:null;
    comparisons.push({id:id+'.'+key,label,page,computed:delta===null?null:computed,
      printed:expected,unit,delta,digits:places,match:delta!==null && Math.abs(delta)<=.5*10**(-places)+1e-9});
  }
  compare('selfWeight','기초판 자중',service.selfWeight,printed.selfWeight,'kN',digits.selfWeight);
  const checks=service.checks.concat(strength.checks);
  for (const key of ['compression','tension','pilePunching','oneWayX','oneWayY','columnPunching','momentX','momentY','spaceX','spaceY']) {
    const independent=checks.find(z=>z.id===key),target=printed[key];
    const inferred=key==='columnPunching' && envelope;
    const c=inferred?{...envelope,label:'기둥 뚫림전단 (원표 추정)'}:independent;
    if (!target) continue;
    const label=(c?.label||(key==='columnPunching'?'기둥 뚫림전단':key))+(c?.gross!==undefined?' (총반력)':'');
    const u=c?.unit||'kN', demand=c?.gross??c?.force??c?.demand;
    const ratio=valid(demand)&&c?.capacity>0 ? Math.abs(demand)/c.capacity : c?.ratio;
    for (const [j,[field,text,value]] of [
      ['demand','작용',demand],['capacity','한도',c?.capacity],['ratio','비',ratio]
    ].entries()) {
      const n=comparisons.length;
      compare(key+'.'+field,label+' '+text,value,target[field],j===2?'':u,digits[key]?.[j]);
      if (inferred && comparisons.length>n) Object.assign(comparisons[n],{
        basis:item.worksheet,independent:independent?.[field==='demand'?'force':field]??null
      });
    }
  }
  if (Array.isArray(printed.piles)) printed.piles.forEach((p,i)=>{
    const actual=strength.piles[i], cut=actual?.punching;
    const values=[actual?.reaction,cut?.interior,cut?.edge,cut?.corner,cut?.capacity,
      cut?.capacity>0 ? actual.reaction/cut.capacity:null];
    const labels=['계수반력','내부','가장자리','모서리','지배 강도','뚫림전단 비'];
    ['reaction','interior','edge','corner','capacity','ratio'].forEach((key,j)=>
      compare('pile'+(i+1)+'.'+key,'말뚝 '+(i+1)+' '+labels[j],values[j],p?.[key],j===5?'':'kN',digits.piles?.[i]?.[j+2]));
  });
  const holds=[...new Set([...service.holds,...strength.holds])];
  const overturning=compareResistance(item,compare,comparisons,holds);
  if (comparisons.some(c=>!c.match)) holds.push('원표 차이 확인');
  if (envelope) holds.push('원호 겹침과 자중 공제는 원표 산식 추정 · 판정은 독립 위험둘레 기준');
  if (envelope?.deduction>strength.factoredWeight+1e-9) holds.push('원표 추정 공제가 전체 자중 초과 · 독립 재검토');
  if (!envelope&&item.worksheet==='circular-area-envelope') holds.push('원표 추정 범위 밖 · 독립 위험둘레만 대조');
  return {id,mark,page,service,strength,envelope,comparisons,holds,overturning,designTransferAllowed:false};
}

// Sample the half-unit bounds of the printed axial loads. This annotation
// cannot change a strict match or relax an actual design check.
export function comparePileCase(item) {
  item=item||{};
  const result=worksheet(item);
  const places=item.axialDigits;
  if (!Number.isInteger(places)||places<0||places>10||!valid(item.service?.N,item.strength?.N)) return result;
  const half=.5*10**(-places);
  const limits=[-half,half].map(q=>worksheet({...item,service:{...item.service,N:item.service.N+q},
    strength:{...item.strength,N:item.strength.N+q}}).comparisons);
  result.comparisons.forEach((c,j)=>{
    if (c.match || c.computed===null) return;
    const values=[c.computed,...limits.map(v=>v[j]?.id===c.id?v[j].computed:null)];
    if (!valid(...values)) return;
    const lo=Math.min(...values),hi=Math.max(...values),tol=.5*10**(-c.digits)+1e-9;
    c.inputBand=[lo,hi];
    c.withinResolution=c.printed>=lo-tol && c.printed<=hi+tol;
  });
  return result;
}

// Compare observed service reactions only for the declared simultaneous case.
// Map offsets remain visible, as agreement cannot prove node identity.
export function comparePileReactions(row,options={}) {
  const combination=options?.combination;
  if (row?.purpose!=='service' || !combination || !Array.isArray(row.piles)) return [];
  return row.piles.flatMap((pile,i)=>{
    const {reference:q,reaction:computed}=pile??{};
    if (q?.combination!==combination || !valid(computed,q.printed,q.distance) || q.distance<0) return [];
    const delta=computed-q.printed;
    return [{id:row.id+'.pile'+(i+1),label:'사용 반력 '+combination,page:q.page,
      computed,printed:q.printed,unit:'kN',delta,digits:0,match:Math.abs(delta)<=.5+1e-9,
      distance:q.distance,missingIds:row.missingIds,scope:'spatial-reference'}];
  });
}
