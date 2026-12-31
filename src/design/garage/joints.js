import {reviewCastJoint} from './castJoint.js';
import {currentReview,summarize} from './members.js';

const fabrication=o=>o.connectionMark??o.calc??o.mark;
const aliases=(v,choices=[])=>[v.connectionMark,v.mark,v.calc,
  ...[v.mark,v.calc].filter(Boolean).map(k=>k.replace(/^(?:-\d+|R(?=[GPBW]))/,'').replace(/\([A-Z]\)$/,''))]
  .filter(Boolean).some(k=>choices.includes(k));
const one=a=>a.length===1?a[0]:null;
const pc=x=>x?.o.material==='PC';
const endDirection=(o,side)=>{
  const dx=(side?-1:1)*(o.b[0]-o.a[0]),dy=(side?-1:1)*(o.b[1]-o.a[1]);
  const L=Math.hypot(dx,dy);
  return [dx/L,dy/L];
};
const sameSection=(d,o)=>d && ((d.widthMm===o.b && d.depthMm===o.h) ||
  (d.widthMm===o.h && d.depthMm===o.b));

function assess(item,at,detail,load,extra=[],note) {
  const id=item.o.id+'·'+at;
  const common={id,owner:item.o.id,level:item.level,mark:item.o.mark,...note};
  if (!detail || !load) return {...common,detail:detail?.id,load,...summarize([],extra)};
  const r=currentReview(detail,load);
  const checks=[...r.checks];
  if (r.status==='NOT_CHECKED' && !checks.some(v=>v.status==='NOT_CHECKED'))
    checks.push({id:'gap',label:'상세 조건 보류',status:'NOT_CHECKED'});
  return {...common,detail:detail.id,method:detail.method,page:detail.page,load,
    ...summarize(checks,[...extra,...r.holds])};
}

function bearing(item,side,other,details,roof,brackets,g,mesh) {
  const {o,review}=item, [dx,dy]=endDirection(o,side);
  const val=review.actions.reactions[side],col=other?.kind==='column',c=other?.o;
  const face=col&&(Math.abs(dx)>Math.abs(dy)?c.h:c.b);
  const special=details.filter(d=>d.method==='corbel' && aliases(o,d.appliesTo?.beams));
  let method,detail,holds=[];
  if (special.length) {method='corbel';detail=one(special);}
  else if (pc(item) && col && pc(other)) {
    method='corbel';
    detail=one(details.filter(d=>d.method===method && d.appliesTo?.columnFaceMm===face &&
      d.appliesTo?.level===(roof?'roof':'basement')));
    if (Math.min(Math.abs(dx),Math.abs(dy))>1e-4) holds.push('경사 거치 · 지압 유효폭 확인');
    if (c.rotation) holds.push('회전 기둥의 실제 받침면 확인');
    if (item.level!==other.level && detail && val.erection>0) {
      if (!brackets.has(c.id)) brackets.set(c.id,[]);
      const from=side?o.b:o.a;
      const arm=detail.armMm+(Math.abs(dx)>Math.abs(dy)?c.b:c.h)/2;
      brackets.get(c.id).push({id:o.id,V:val.erection,x:from[0]-c.x+dx*arm,y:from[1]-c.y+dy*arm});
    }
  } else if (other?.kind==='beam' && pc(other)) {
    method='ledge';
    detail=one(details.filter(d=>d.method===method && aliases(o,d.appliesTo?.beams) && aliases(c,d.appliesTo?.girders)));
    if (detail && (![o.mark,o.calc].some(k=>detail.appliesTo.beams.includes(k))||
        ![c.mark,c.calc].some(k=>detail.appliesTo.girders.includes(k)))) holds.push('기호 접두·접미를 제외한 턱 상세 대응 · 배근 확인');
  } else if (pc(item)||pc(other)) method=col?'cast':'bearing';
  else return;
  const load={erectionShearKN:Math.max(0,val.erection),shearKN:Math.max(0,val.dead,val.strength),tensionKN:val.erectionTensionKN};
  if (!detail) holds.push(method==='cast'?'현장타설 보·PC 기둥 접합 상세 확인':'해당 지지 형식의 거치·정착 상세 없음');
  const pull=Math.max(0,-val.dead,-val.strength,-(val.erectionMinKN??val.erection),-val.service);
  if (pull>1e-5) holds.push('들림 반력 발생 · 인장 연결 및 접촉 재해석 필요');
  const note={method,support:c?.id??(side?o.supportB:o.supportA),pair:[fabrication(o),c&&fabrication(c)],side,pull};
  const cast=!detail&&g.fabrication?.cast&&o.material==='RC'&&['cast','ledge'].includes(method)?
    reviewCastJoint(g,mesh,item,side,other):null;
  const res=assess(item,side?'B':'A',detail,load,holds,note);
  if (cast) Object.assign(res,cast,summarize(cast.checks,[...holds,...cast.holds]));
  // Later pours load an already cast floor. Keep the original, ungrouted
  // bearing check and evaluate each later force pair separately. A corbel
  // keeps its original capacity. A ledge has its completed section by then.
  const later=val.pours?.slice(1)??[];
  if(later.length) {
    res.pours=val.pours;
    if(detail&&['corbel','ledge'].includes(method)){
      const checks=[...res.checks];
      for(const p of later) {
        const V=Math.max(0,p.verticalKN);
        const q=currentReview(detail,{erectionShearKN:method==='corbel'?V:load.erectionShearKN,
          shearKN:V,tensionKN:p.tensionKN});
        const list=q.checks.filter(a=>method!=='ledge'||a.id!=='work');
        if(!list.length)list.push({id:'gap',label:'후속 타설 검토 누락',status:'NOT_CHECKED'});
        for(const a of list)checks.push({...a,id:'later/'+p.combo+'/'+a.id,
          label:'후속 '+p.level+' '+a.label,combo:p.combo,level:p.level});
        res.holds.push(...q.holds);
      }
      Object.assign(res,summarize(checks,[...res.holds,'상층 타설 당시 합성·그라우트 양생 강도와 실제 지지 조건 확인']));
    }
  }
  if (pull>1e-5) {
    res.checks.push({id:'contact',label:'인장 전달 별도',demand:pull,unit:'kN',status:'NOT_CHECKED'});
    if (res.status!=='NG') res.status='NOT_CHECKED';
  }
  return res;
}

// Erected column above the interface and any subset of attached corbels.
// P excludes the upper column's own weight, added exactly once by panel().
// Signed offsets and N,Mx,My stay simultaneous. Never add the reactions
// from the complete building to this temporary, ungrouted load case.
function openPanel(item,d,upper,arms) {
  const note={method:'panel',support:upper.o.id,continuous:upper.o.erectWith===item.o.id};
  if (arms.length>8||!sameSection(d,upper.o))
    return assess(item,'P',d,null,['상부 기둥 단면·시공 거치 반력 확인'],note);
  const turned=upper.o.b!==d.widthMm;
  const holds=['제작 기둥 자중과 코벨별 부분 거치 포락 · 설치 순서·실제 편심 확인'];
  let worst;
  for (let i=0;i<2**arms.length;i++) {
    const group=arms.filter((v,j)=>(i>>j)&1);
    let P=0,Mx=0,My=0;
    for (const {V,x,y} of group) {P+=V;Mx-=y*V/1000;My+=x*V/1000;}
    const r=assess(item,'P',d,{spanM:upper.L,compressionKN:P,mxKNm:turned?My:Mx,myKNm:turned?-Mx:My},holds,note);
    const get=v=>v.checks.find(c=>c.unit==='kN')?.demand??0;
    if (!worst||get(r)>get(worst)) worst={...r,group:group.map(v=>v.id),count:2**arms.length};
  }
  if (!arms.length) {
    worst.checks.push({id:'support',label:'동바리·거치 순서와 간접 지지 확인',status:'NOT_CHECKED'});
    worst.holds.push('상부 자중 단독 · 거치 반력 연결 없음');
    if(worst.status!=='NG')worst.status='NOT_CHECKED';
  }
  return worst;
}

export function reviewJoints(g,mesh) {
  const items=[...mesh.items.values()],columns=items.filter(x=>x.kind==='column');
  const table=g.precast.connections, rows=[], brackets=new Map(), roof=g.roofLevel??g.layout.levels.at(-1).id;
  for (const item of items) if (item.kind==='beam') for (const side of [0,1]) {
    const other=mesh.items.get(side?item.o.supportB:item.o.supportA);
    const r=bearing(item,side,other,table,item.level===roof,brackets,g,mesh);
    if (r) rows.push(r);
  }
  for (const item of columns.filter(pc)) {
    const {o}=item;
    const pick=k=>one(table.filter(x=>x.method===k&&x.appliesTo?.columns?.includes(o.mark)));
    const upper=one(columns.filter(c=>c.i===item.j&&pc(c)));
    const bottom=mesh.nodes[item.i].fixed;
    if (bottom) {
      const base=item.review.actions.filter(a=>a.side===0 && a.combo==='service')[0];
      const d=pick('anchor'),holds=['축인장력과 상세 최소 인장력의 최댓값 · 주각 모멘트 배분 확인'];
      if (!sameSection(d,o)) holds.push('주각 단면 상세 확인');
      rows.push(assess(item,'A',d,sameSection(d,o)&&base?{upliftKN:Math.max(0,-base.compressionKN)}:null,holds,{method:'anchor'}));
      const shim=pick('shim'),matches=sameSection(shim,o);
      // Erection before grouting: bracket + fabricated stack only (not service P).
      const both=matches&&upper&&upper.o.erectWith===o.id&&sameSection(shim,upper.o);
      const h=item.L+(both?upper.L:0);
      rows.push(assess(item,'S',shim,matches?{spanM:h}:null,[matches?'조립판은 그라우팅 전 일체 제작 높이 가정':'설치 조립판 상세 없음'],{method:'shim'}));
    }
    if (upper) {
      const d=pick('panel');
      const through=upper.o.erectWith===o.id, option=g.fabrication?.openPanel;
      const base=option&&one(table.filter(x=>x.method==='panel'&&x.id===option.prototypeId));
      const spec=upper.ref;
      if (through&&base&&spec&&option.columns?.includes(o.mark)&&spec.mark===o.mark&&sameSection(spec,upper.o)) {
        const {printed,cases,...data}=base;
        const local={...data,id:base.id+'-'+spec.id,widthMm:spec.widthMm,depthMm:spec.depthMm,
          bars:spec.bars,fy:Math.min(spec.fy,base.fy),centerMm:Math.max(spec.centerMm,base.centerMm),
          unitWeight:Math.max(spec.unitWeight,base.unitWeight)};
        const r=openPanel(item,local,upper,brackets.get(o.id)??[]);
        if (option.drawingCenterMm && option.drawingCenterMm!==local.centerMm) {
          const x=openPanel(item,{...local,centerMm:option.drawingCenterMm},upper,brackets.get(o.id)??[]);
          r.centerSensitivity={centerMm:option.drawingCenterMm,status:x.status,peak:x.peak,group:x.group,adopted:false};
          r.holds.push('도면상 철근 중심거리로 추가 검토 · 제작도 확인');
        }
        r.application={prototype:base.id,bars:spec.bars,fy:local.fy,center:local.centerMm,
          unsupported:local.klMm,opening:option.openingMm,page:option.page,adopted:false};
        r.holds.push('일체 제작 중간층 · 개구부 주근 좌굴길이와 중심거리 등은 대표 상세 적용 가정');
        if (r.status==='OK') r.status='REVIEW';
        rows.push(r);
      } else if (d) rows.push(openPanel(item,d,upper,brackets.get(o.id)??[]));
      else rows.push(assess(item,'P',null,null,['기둥 이음·개방부 시공 상세 확인'],{method:'panel',support:upper.o.id}));
    }
  }
  return rows;
}
