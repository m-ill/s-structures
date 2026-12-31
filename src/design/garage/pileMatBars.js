import {hookDevelopment,tensionDevelopment} from '../rc/kdsAnchorage.js';
import {positive,rebar} from './precastCommon.js';
import {footingMinimumSteel} from '../foundation/footingMinimumSteel.js';

const axes=['x','y'];
const other=k=>k==='x'?'y':'x';
const review=id=>({id,status:'NOT_CHECKED',rows:[],holds:[],designTransferAllowed:false});
const product=n=>{try{return rebar(n);}catch{return null;}};

// Bar directions can rotate with a wall strip. A named face belongs to the
// footing itself, never to the adjoining slab unless detailed as continuous.
function steel(s,basis,axis,face){
  if(!basis.faces.includes(face))return;
  const k=basis.firstAxis==='y'?other(axis):axis;
  return (basis.layers?.[face]??s.bars)?.[k];
}

function minimum(row,s,basis,additions){
  const {axis,face}=row;
  const b=steel(s,basis,axis,face),p=product(b?.diameter);
  if(!p||!positive(s.depth,s.fy,b.spacing)||b.spacing<=p.diameterMm||s.fy>600){
    row.holds.push('해당 면의 기초 배근·두께·재료 확인');
    return;
  }
  const {spacing,diameter:bar}=b;
  const area=p.areaMm2*1000/spacing;
  const m=footingMinimumSteel({width:1,thickness:s.depth/1000,fy:s.fy,area:area/1e6,spacing:spacing/1000});
  if(!positive(m.requiredArea,m.maximumSpacing,area))return;
  const requiredArea=m.requiredArea*1e6,deficit=Math.max(0,requiredArea-area);
  const maxSpacing=Math.min(m.maximumSpacing*1000,p.areaMm2*1000/requiredArea);
  const confirmed=basis.uniform===true&&basis.prestressed===false&&basis.severeRestraint===false&&
    Array.isArray(basis.tension?.[face])&&basis.tension[face].includes(axis);
  Object.assign(row,{bar,spacing,area,requiredArea,deficit,ratio:m.ratio,maxSpacing,
    spacing10:Math.floor(maxSpacing/10+1e-10)*10,minimumStatus:m.status,
    applicability:confirmed?'applies':'conditional',status:confirmed?m.status:'NOT_CHECKED'});
  if(!confirmed)row.holds.push('균일 두께·경간별 인장면·구속 및 프리스트레스 여부 확인');
  // One identical bar centred in every gap gives a regular new pitch.
  // This is a trial only. It does not change the as-drawn or verified area.
  if(m.status==='NG'){
    const pitch=spacing/2,min=basis.anchor?.bars?.[bar]?.minSpacing;
    row.trial={bar,spacing,combinedSpacing:pitch,combinedArea:2*area,
      meetsArea:2*area>=requiredArea,meetsPitch:pitch<=m.maximumSpacing*1000,
      clear:pitch-p.diameterMm,meetsTablePitch:positive(min)?pitch>=min:null,designTransferAllowed:false};
    row.holds.push('추가안은 동일 규격 중간 삽입 가정 · 골재·이음·정착·교차부 간섭 별도');
  }
  // Nominal supplemental areas are reported only for the same member,
  // face, direction and grade. No unproved lap/anchorage/extent credit.
  let added=0;
  for(const a of additions){
    if(!row.id||!a||a.groupId!==row.id||a.face!==face||a.axis!==axis)continue;
    const q=product(a.diameter);
    if(!q||a.fy!==s.fy||!positive(a.spacing)||a.spacing<=q.diameterMm){
      row.holds.push('추가근 규격·강도·간격 확인');continue;
    }
    added+=q.areaMm2*1000/a.spacing;
  }
  if(added>0&&Number.isFinite(added)){
    row.supplement={area:added,combinedArea:area+added,deficit:Math.max(0,deficit-added),credited:false};
    row.holds.push('추가근은 국부 공칭량 · 유효범위·배열·정착 미확인으로 기본 판정 제외');
  }
}

// KDS 14 20 20 4.2.2(3) is a uniform-depth flexural strip check.
// KDS 14 20 70 4.2.4.2(4) addresses each principal mat direction.
// Keep the directional total separate from either tension face.
export function reviewPileMatBars(group,options={}){
  const out=review(group?.id),basis=group?.barBasis??{},s=group?.spec??group;
  const additions=Array.isArray(options?.additions)?options.additions:[];
  out.directional=[];
  out.zones=Array.isArray(basis.zones)?basis.zones:[];
  out.excluded=Array.isArray(basis.excluded)?basis.excluded:[];
  out.holds.push('1 m 띠 기본배근 · 휨·전단·뚫림·지점별 상세와 별도');
  if(!s||!Array.isArray(basis.faces)||!axes.includes(basis.firstAxis)){
    out.holds.push('배근 방향·적용면 미확정');return out;
  }
  for(const axis of axes){
    const pair=['bottom','top'].map(face=>{
      const r={id:out.id,axis,face,minimumStatus:'NOT_CHECKED',status:'NOT_CHECKED',applicability:'unconfirmed',holds:[]};
      minimum(r,s,basis,additions);
      return r;
    });
    out.rows.push(...pair);
    if(basis.kind==='raft'&&basis.prestressed===false&&pair.every(r=>positive(r.area))){
      const total=pair[0].area+pair[1].area,requiredArea=pair[0].requiredArea;
      out.directional.push({axis,total,requiredArea,deficit:Math.max(0,requiredArea-total),
        maxPitch:Math.max(...pair.map(r=>r.spacing)),status:'NOT_CHECKED'});
    }
  }
  if(out.rows.some(r=>r.area>0))out.status='REVIEW';
  if(out.directional.length)out.holds.push('전면기초 주방향 양면 합계 참고 · 각 인장면 부족분 상계 금지');
  if(out.excluded.length)out.holds.push('다른 부재의 보강근은 기초 철근량에서 제외');
  if(out.zones.length)out.holds.push('주 구간 축 기준 · 꺾임·접속부의 배근 방향과 정착 별도');
  return out;
}

const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
function rectangle(x,y,X,Y){return [[x,y],[X,y],[X,Y],[x,Y]];}

// First crossing at a support centreline, allowing concave edges.
// A centre outside the supporting region must not produce a usable length.
function cut(polygon,p,n){
  if(!Array.isArray(polygon)||polygon.length<3||!polygon.every(point)||!point(p)||!point(n))return;
  const L=Math.hypot(...n);
  if(!positive(L))return;
  const v=polygon.map(([x,y])=>[((x-p[0])*n[0]+(y-p[1])*n[1])/L,((y-p[1])*n[0]-(x-p[0])*n[1])/L]);
  const cross=[];
  for(let j=0;j<v.length;j++){
    const [x,y]=v[j],[X,Y]=v[(j+1)%v.length];
    if((y>0)!==(Y>0))cross.push(x-y*(X-x)/(Y-y));
  }
  const a=cross.filter(x=>x<0),b=cross.filter(x=>x>0);
  if(a.length%2===1&&b.length%2===1)return [-Math.max(...a),Math.min(...b)];
}


// Reference conditions: normal weight, uncoated, no transverse steel
// credited, drawn pitch, and top bars cast above >300 mm of concrete.
// The 0.7 hook option is conditional, never selected on a cover guess.
function development(db,designation,fck,fy,cover,spacing,face){
  const input={db,fy,fck,lambda:1,c:Math.min(cover+db/2,spacing/2),Ktr:0,coating:'uncoated',
    sizeFactor:designation<=19?.8:1,topBar:face==='top',hookAngle:90};
  const straight=tensionDevelopment(input),hook=hookDevelopment(input);
  return {db,straight:straight.requiredMm,reason:straight.reason,hook:hook.requiredMm,
    reduced:designation<=35&&positive(hook.rawMm)?Math.max(150,8*db,.7*hook.rawMm):null};
}

const branchFor=(length,room,bend,height,straight,hook,reduced)=>{
  if(!positive(straight,hook,reduced))return 'review';
  if(length>=straight)return 'straight';
  if(room<height||length<Math.max(bend,reduced))return 'short';
  return length>=hook?'hook':'conditionalHook';
};
// Compare with a supplied, grade-specific detailing schedule. No inferred
// reduction for confinement. End cover along the bar and cover normal to
// the hook plane are separate dimensions, both distinct from bottom cover.
function anchorRow(row,s,basis,options){
  const {axis,face,availableGross}=row;
  const b=steel(s,basis,axis,face),p=product(b?.diameter),a=basis.anchor;
  const m=a?.bars?.[b?.diameter];
  if(!p||!m||a.fc!==s.fck||a.fy!==s.fy||!positive(s.fck,s.fy,s.depth,m[face],m.hook,m.hookFactor,
      m.minCover,m.minSpacing,m.bend,m.height,b.spacing,basis.coverTop,s.cover)||m.hookFactor<1||
      !positive(availableGross)||s.depth<=s.cover+basis.coverTop){
    row.holds.push('정착표·적용 단면·재료 및 위험단면 위치 확인');return;
  }
  const cover=options.endCover??m.minCover;
  const reference=options.endCover==null;
  if(!positive(cover)||cover<m.minCover||b.spacing<m.minSpacing||Math.min(s.cover,basis.coverTop)<m.minCover||
      b.spacing<=p.diameterMm||m.hook<Math.max(8*p.diameterMm,150)){
    row.holds.push('정착표 최소 피복·간격·갈고리 길이 전제 미충족');return;
  }
  const availableStraight=availableGross-cover;
  const straightRequired=m[face],hookRequired=m.hook,hookUnconfined=m.hook*m.hookFactor;
  const room=s.depth-s.cover-basis.coverTop;
  const bendRoom=m.bend/2+p.diameterMm;
  const classify=(straight,hook,reduced)=>branchFor(availableStraight,room,bendRoom,m.height,straight,hook,reduced);
  const branch=classify(straightRequired,hookUnconfined,hookRequired);
  const size=Number(p.designation.slice(1));
  const evaluate=db=>development(db,size,s.fck,s.fy,m.minCover,b.spacing,face);
  const independent=evaluate(p.diameterMm);
  independent.branch=classify(independent.straight,independent.hook,independent.reduced);
  if(independent.branch!==branch)row.holds.push('공칭 지름 검산과 정착표 분기 차이');
  // A separate diagnostic convention, never a design diameter.
  const named=evaluate(size),ceil10=x=>positive(x)?Math.ceil(x/10-1e-10)*10:null;
  const diagnostic={db:size,straight:ceil10(named.straight),hook:ceil10(named.reduced)};
  diagnostic.match=diagnostic.straight===straightRequired&&diagnostic.hook===hookRequired;
  Object.assign(row,{bar:b.diameter,cover,reference,availableStraight,straightRequired,hookRequired,
    hookUnconfined,bend:m.bend,hookHeight:m.height,room,branch,diagnostic,independent,straightMargin:availableStraight-straightRequired});
  if(reference)row.holds.push('측단 피복 미확정 · 정착표 최소 피복을 뺀 길이 상한');
  if(branch==='conditionalHook')row.holds.push('표준갈고리 피복 보정 조건 확인 필요');
  if(branch==='short')row.holds.push('해당 단면 종료 가정 시 정착 길이·갈고리 공간 부족');
}

// KDS 14 20 70 4.2.2.1(2), 4.2.2.3 and KDS 14 20 52 4.1.5.
// For a flush wall, the return into the wall is measured from its other
// (cantilever) face, not from a fictitious zero-width outer cantilever.
export function reviewPileAnchorage(group,options={}){
  const out=review(group?.id),s=group?.spec??group,basis=group?.barBasis??{};
  out.holds.push('콘크리트 지지면 기준 · 강재 밑판·단차·연속부 위험단면과 철근 절단점 확인',
    '정착표 대조만 수행 · 피복·띠철근·절곡부 간섭·실제 배근 및 정착 확인');
  out.assumptions=['보통중량·무도막·Ktr=0·표 최소 피복·기본 간격·상부근 하부 콘크리트 300 mm 초과 가정',
    '공칭 지름 검산과 호칭 숫자 10 mm 올림 대조 분리 · 갈고리 0.7은 피복 조건 충족 시만'];
  if(!s||!Array.isArray(basis.faces)||!axes.includes(basis.firstAxis)){
    out.holds.push('정착 상세 입력 확인');return out;
  }
  const face=options?.face??'bottom';
  if(!['bottom','top'].includes(face)||!basis.faces.includes(face)){
    out.holds.push('대상 면의 정착 상세 확인');return out;
  }
  const sections=Array.isArray(basis.sections)?[...basis.sections]:[];
  let poly=s.polygon;
  if(positive(s.width,s.length)){
    poly=rectangle(-s.width/2,-s.length/2,s.width/2,s.length/2);
    const c=s.column;
    if(c&&point([c.x,c.y]))for(const axis of axes)sections.push({id:group.columnId,axis,point:[c.x,c.y],
      direction:axis==='x'?[1,0]:[0,1],thickness:axis==='x'?c.width:c.length});
  }
  for(const v of sections){
    const edge=v?.rect;
    const polygon=edge===undefined?poly:Array.isArray(edge)&&edge.length===4&&edge[2]>edge[0]&&edge[3]>edge[1]?rectangle(...edge):null;
    const distances=cut(polygon,v?.point,v?.direction);
    if(!distances||!axes.includes(v.axis)||!positive(v.thickness)||!distances.every(x=>x>=v.thickness/2-1)){
      out.holds.push((v?.id||'')+' 지지체 단면과 기초 외곽 확인');continue;
    }
    for(const [i,span] of distances.entries()){
      const gross=span-v.thickness/2;
      const across=v.wall===true&&Math.abs(gross)<=1&&distances[1-i]>v.thickness/2+1;
      const r={supportId:v.id,axis:v.axis,face,side:i?'+':'-',point:v.point,direction:v.direction,
        origin:across?'opposite-face':'near-face',availableGross:across?span+v.thickness/2:gross,
        branch:'review',holds:[],status:'NOT_CHECKED'};
      // Isolated cap bars in spec are already in the X/Y plan coordinates
      // used by reviewCap. A layer order must not rotate these bars again.
      // Explicit face schedules and mat/strip rows retain their local axes.
      const common=group.spec&&!basis.layers?.[face]&&basis.firstAxis==='y';
      anchorRow(r,s,common?{...basis,firstAxis:'x'}:basis,options??{});
      out.rows.push(r);
    }
  }
  if(out.rows.some(r=>r.branch!=='review'))out.status='REVIEW';
  if(!out.rows.length)out.holds.push('기둥·벽체 지지면 또는 유효 배근축 확인');
  return out;
}
