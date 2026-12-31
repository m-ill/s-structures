// Independent worksheet comparison. Never changes loads, releases, member
// checks or the main comparison counts. The stated width, span and weight
// are inputs, not values inferred from a printed moment or shear.
const terms=[
  ['endMoment','Both End','positiveKNm','pos','단부 구간 정모멘트','kN·m'],
  ['midMoment','Middle','positiveKNm','pos','중앙 구간 정모멘트','kN·m'],
  ['endShear','Both End','shearKN','shear','단부 구간 전단력','kN'],
  ['midShear','Middle','shearKN','shear','중앙 구간 전단력','kN']
];
const text=s=>typeof s==='string'&&s.trim().length>0&&s.length<=500;
const positive=n=>Number.isFinite(n)&&n>0;
const natural=n=>Number.isFinite(n)&&n>=0;
const page=n=>Number.isSafeInteger(n)&&n>0;
const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-6;
const list=a=>Array.isArray(a)?a:[];
const single=(a,test)=>{
  const hits=list(a).filter(test);
  return hits.length===1?hits[0]:null;
};
const sameSize=(q,b,h)=>q.widthMm===b&&q.depthMm===h;
const name=(a,n)=>single(a,s=>s?.name===n);
const size=(q,d)=>sameSize(q,d.widthMm,d.depthMm);
const spanFields=['id','detail','material','level','page','schedulePage','planPage','loadPage',
  'zone','spanM','tributaryM','widthMm','depthMm','basis','note'];

// Full tributary area plus gross rectangular self-weight is an explicit
// worksheet hypothesis. The actual 3D frame uses its own area deductions.
function uniform(q,unitWeight) {
  const {spanM:L,tributaryM:B,deadKPa,liveKPa}=q;
  const bodyKNm=unitWeight*q.widthMm*q.depthMm/1e6;
  const deadKNm=B*deadKPa+bodyKNm,liveKNm=B*liveKPa;
  const w=1.2*deadKNm+1.6*liveKNm;
  const loads={deadKPa,liveKPa,unitWeight,bodyKNm,deadKNm,liveKNm,ultimateKNm:w};
  // Quarter points are shared by the end and middle regions.
  return {loads,values:[3*w*L*L/32,w*L*L/8,w*L/2,w*L/4]};
}

function worksheet(g,q) {
  const pc=q.material==='PC';
  const catalog=pc?g?.precast:g?.rc;
  const d=single(catalog?.beams,r=>r?.id===q.detail);
  if(!d||d.kind!=='beam'||!size(q,d))return;
  if(pc) {
    if(d.method!=='ordinary'||d.page!==q.page||d.schedulePage!==q.schedulePage||
      (d.scheduleWidthMm!=null&&d.scheduleWidthMm!==q.widthMm)||
      (d.scheduleDepthMm!=null&&d.scheduleDepthMm!==q.depthMm))return;
  } else if(d.page!==q.schedulePage)return;
  if(list(d.stations).length!==2)return;
  const refs={};
  for(const n of ['Both End','Middle']) {
    const s=name(d.stations,n);
    if(!s)return;
    const ref=pc?s.reference:single(catalog.beamCases,r=>r?.page===q.page&&
      r.mark===(d.mark??d.id)&&r.position===n&&size(q,r));
    if(!ref||![ref.positiveKNm,ref.negativeKNm,ref.shearKN].every(natural))return;
    refs[n]=ref;
  }
  return {refs,unitWeight:pc?d.unitWeight:g.material?.weight,worksheetSpanM:d.spanM};
}

function tributaries(v) {
  const map=new Map();
  for(const p of list(v?.panels))for(const path of list(p?.paths)){
    if(!text(path?.id))continue;
    if(!map.has(path.id))map.set(path.id,[]);
    map.get(path.id).push({p,area:path.area});
  }
  return map;
}

function frameMembers(q,level,v,paths,excluded) {
  const rows=[];
  const candidates=list(v?.members).filter(m=>m?.kind==='beam'&&m.material===q.material&&
    m.detail===q.detail&&m.level===q.level);
  const ids=new Set(),plan=new Map();
  for(const b of list(level.beams))if(text(b?.id))plan.set(b.id,plan.has(b.id)?null:b);
  for(const m of candidates){
    if(!text(m.id)||ids.has(m.id))return null;
    ids.add(m.id);
    const b=plan.get(m.id),a=m.actions;
    if(!b||b.calc!==q.detail||b.material!==q.material||!sameSize(q,m.width,m.depth)||
        !sameSize(q,b.width,b.depth)||(b.schedule!=null&&b.schedule!==q.schedulePage)||
        (b.calcPage!=null&&b.calcPage!==q.page)){
      excluded.section++;continue;
    }
    const flat=(b.startOffset??b.offset??0)===(b.endOffset??b.offset??0);
    const axis=[b.a,b.b].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))?
      Math.hypot(b.b[0]-b.a[0],b.b[1]-b.a[1])/1000:null;
    if(!flat||!near(axis,q.spanM)||!near(m.length,q.spanM)||
       !near(a?.spanM,q.spanM)||!near(a?.tributaryM,q.tributaryM)){
      excluded.span++;continue;
    }
    const panels=paths.get(m.id);
    if(!panels?.length||panels.some(({p,area})=>p.ground||p.level!==q.level||
       p.load?.zone!==q.zone||!positive(area))||
       !near(panels.reduce((s,r)=>s+r.area,0),q.spanM*q.tributaryM)||
       !near(a.liveKNm,q.liveKPa*q.tributaryM)||Object.values(b.line??{}).some(x=>x!==0)){
      excluded.load++;continue;
    }
    const stations=terms.map(([,position])=>name(a.stations,position));
    if(!positive(a.clearM)||a.clearM>q.spanM+1e-6||!natural(a.deadKNm)||
       terms.some(([,,field,at],i)=>{
         const s=stations[i],peak=s?.[at];
         return !natural(s?.[field])||!natural(s.negativeKNm)||!text(peak?.combo)||
           !natural(peak.t)||peak.t>1+1e-8;
       })){
      excluded.action++;continue;
    }
    rows.push({id:m.id,stations,clearM:a.clearM,deadKNm:a.deadKNm,liveKNm:a.liveKNm,
      panelIds:panels.map(({p})=>p.id)});
  }
  return rows;
}

function study(g,v,q,paths,duplicated) {
  const out={status:'NOT_CHECKED',adopted:false,designTransferAllowed:false,
    fields:[],matched:0,total:terms.length,memberIds:[],count:0,
    excluded:{section:0,span:0,load:0,action:0},holds:[]};
  const hold=message=>{out.holds.push(message);return out;};
  if(!text(q?.id))return hold('경간 비교 식별자 확인');
  out.id=q.id;
  if(duplicated)return hold('경간 비교 식별자 중복');
  if(!['PC','RC'].includes(q.material)||![q.detail,q.level,q.zone,q.basis].every(text)||
    (q.note!=null&&!text(q.note))||![q.page,q.schedulePage,q.planPage,q.loadPage].every(page)||
    ![q.widthMm,q.depthMm,q.spanM,q.tributaryM,q.deadKPa,q.unitWeight].every(positive)||
    !natural(q.liveKPa)||list(q.digits).length!==terms.length||
    !terms.every((_,i)=>Number.isInteger(q.digits[i])&&q.digits[i]>=0&&q.digits[i]<=10))
    return hold('원도·하중·단면·경간·부담폭·자중 근거와 표시 자릿수 확인');
  for(const k of spanFields)if(q[k]!=null)out[k]=q[k];
  const level=single(g?.layout?.levels,r=>r?.id===q.level);
  const zone=single(g?.zones,r=>r?.id===q.zone);
  if(!level||level.page!==q.planPage)return hold('평면도 출처와 적용 층 확인');
  if(!zone||(zone.page>0&&zone.page!==q.loadPage)||![zone.wet,zone.finish,zone.soil].every(natural)||
    !near(zone.wet+zone.finish+zone.soil,q.deadKPa)||!near(zone.live,q.liveKPa))
    return hold('원표와 골조 하중 구역의 고정·활하중 확인');
  const sheet=worksheet(g,q);
  if(!sheet||!positive(sheet.unitWeight))return hold('원계산서와 일람표의 형식·단면·구간·하중 단위 확인');
  if(terms.some(([,position,field],i)=>{
    const x=sheet.refs[position][field]*10**q.digits[i];
    return !Number.isSafeInteger(Math.round(x))||Math.abs(x-Math.round(x))>1e-6;
  }))return hold('원표 수치와 표시 자릿수 상충');
  const u=uniform(q,q.unitWeight),project=uniform(q,sheet.unitWeight);
  if(![...u.values,...project.values].every(positive))return hold('하중과 계산값의 단위·범위 확인');
  const rows=frameMembers(q,level,v,paths,out.excluded);
  if(!rows)return hold('대조 부재 식별자 누락 또는 중복');
  out.loads=u.loads;
  out.projectLoads=project.loads;
  out.memberIds=rows.map(r=>r.id);
  out.count=rows.length;
  out.frameScope=rows.map(({id,clearM,deadKNm,liveKNm,panelIds})=>({id,clearM,deadKNm,liveKNm,panelIds}));
  if(!rows.length)hold('같은 단면·경간·부담폭과 하중 구역의 골조 결과 없음');
  if(out.excluded.action||out.excluded.section)hold('일부 배치의 단면 또는 구간별 해석 결과 확인');
  out.fields=terms.map(([key,position,field,at,label,unit],i)=>{
    const printed=sheet.refs[position][field],digits=q.digits[i],computed=u.values[i];
    const delta=computed-printed,match=Math.abs(delta)<=.5*10**-digits+1e-9;
    const row=rows.reduce((a,b)=>!a||b.stations[i][field]>a.stations[i][field]?b:a,null);
    const s=row?.stations[i],frame=s?.[field]??null;
    return {key,position,label,unit,computed,printed,digits,match,delta,project:project.values[i],
      frame,member:row?.id??null,combo:s?.[at].combo??null,t:s?.[at].t??null,
      frameDelta:frame===null?null:frame-printed};
  });
  out.matched=out.fields.filter(c=>c.match).length;
  out.negativeKNm=Math.max(...Object.values(sheet.refs).map(s=>s.negativeKNm));
  out.frameNegativeKNm=rows.length?Math.max(...rows.flatMap(r=>r.stations.map(s=>s.negativeKNm))):null;
  if(out.negativeKNm>0)hold('원표 부모멘트는 단순 등분포 모형의 범위 밖');
  if(positive(sheet.worksheetSpanM)&&!near(sheet.worksheetSpanM,q.spanM)){
    out.worksheetSpanM=sheet.worksheetSpanM;
    hold('별도 원표의 경간과 비교 경간 상이');
  }
  if(out.matched!==out.total)hold('원표 표시 자릿수 안에서 재현되지 않는 값 있음');
  if(rows.length&&out.matched===out.total&&!out.excluded.action&&!out.excluded.section)out.status='REVIEW';
  hold('전면적·총단면 자중 가정과 지점조건 미확정. 중심간 단순보와 순경간 구간별 골조 포락을 별도로 표시');
  return out;
}

export function beamSpanStudy(g,v) {
  const input=g?.beamSpanStudies??[];
  if(!Array.isArray(input)||input.length>60)
    return [{status:'NOT_CHECKED',adopted:false,designTransferAllowed:false,fields:[],matched:0,
      count:0,total:terms.length,memberIds:[],holds:['경간 비교 목록·개수 확인']}];
  if(!input.length)return [];
  const ids=new Set(),duplicate=new Set(),paths=tributaries(v);
  for(const q of input){
    if(ids.has(q?.id))duplicate.add(q?.id);
    ids.add(q?.id);
  }
  return input.map(q=>study(g,v,q,paths,duplicate.has(q?.id)));
}

const actions=['E','D','L','W'];
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
const extent=(x,y)=>Math.hypot(x[0]-y[0],x[1]-y[1])/1000;
function requireSpan(ok,reason){
  if(!ok)throw Error(reason);
}

// Compute the face positions independently from the drawing. A symmetric
// projected length alone would miss a skewed or eccentric support line.
function drawingFaces(b,L) {
  requireSpan(point(b.a)&&point(b.b)&&near(extent(b.a,b.b),L)&&list(b.faces).length===2&&
    b.faces.every(point)&&text(b.supportA)&&text(b.supportB)&&b.supportA!==b.supportB,
    '보 축선과 양 지점의 실제 검토면 확인');
  const [u,v]=b.faces,clear=extent(u,v),a=extent(b.a,u);
  requireSpan(positive(a)&&positive(clear)&&near(a,extent(v,b.b))&&near(2*a+clear,L)&&
    [u,v].every(r=>near((r[0]-b.a[0])*(b.b[1]-b.a[1]),(r[1]-b.a[1])*(b.b[0]-b.a[0]))),
    '평행·대칭 검토면 확인');
  return {a,clear};
}

// Summing just the patch totals cannot establish uniform loading. Compare
// every open interval between breakpoints, for each load case separately.
// Only one physical edge is supported here; intermediate joints, point
// forces and sloped distributions require a different closed form.
function checkDistribution(patches,L,a,clear,panel,own) {
  requireSpan(list(patches).length>0,'단일 해석선의 하중 구간 확인');
  const cuts=[0,1,a/L,1-a/L];
  for(const p of patches){
    requireSpan(natural(p?.a)&&positive(p?.b)&&p.a<p.b&&p.b<=1&&
      near(p.skew??0,0)&&p.q&&Object.entries(p.q).every(([k,q])=>actions.includes(k)&&natural(q)),
      '점하중·경사 분포 또는 구간 하중 확인');
    cuts.push(p.a,p.b);
  }
  cuts.sort((x,y)=>x-y);
  for(let i=1;i<cuts.length;i++){
    if(cuts[i]-cuts[i-1]<1e-12)continue;
    const t=(cuts[i]+cuts[i-1])/2;
    const active=patches.filter(p=>p.a<t&&t<p.b);
    for(const k of actions){
      const value=active.reduce((sum,p)=>sum+(p.q[k]??0)/((p.b-p.a)*L),0);
      const expected=panel[k]/L+(k==='E'&&a<t*L&&t*L<L-a?own/clear:0);
      requireSpan(near(value,expected),'전 구간 판 하중과 순경간 보 자중의 등분포 확인');
    }
  }
}
function checkedSpan(s,b,m,r,paths) {
  const L=s.spanM,raw=m.actions,{a,clear}=drawingFaces(b,L);
  requireSpan(r?.detail===s.detail&&near(r.spanM,L)&&near(r.clearM,clear)&&
    near(raw.clearM,clear)&&!b.pinned&&near(r.after?.negativeKNm,0)&&
    ['negativeKNm','positiveKNm','shearKN'].every(k=>near(r.before?.[k],raw[k])),
    '양단 회전 해제와 원안의 단면·경간·부재력 확인');
  const mass=m.mass;
  requireSpan(positive(mass?.body)&&natural(mass.cast)&&natural(mass.deduction)&&
    mass.body+mass.cast>mass.deduction,'제작체·현장타설·중복 공제 자중 확인');
  const own=mass.body+mass.cast-mass.deduction;
  requireSpan(paths?.length&&paths.every(({p,area})=>positive(area)&&p.level===s.level&&
    p.load?.zone===s.zone&&!p.ground&&actions.every(k=>natural(p.load?.values?.[k]))),
    '판 구역별 하중 전달 내역 확인');
  const panel={};
  for(const k of actions) {
    panel[k]=paths.reduce((sum,{p,area})=>sum+p.load.values[k]*area,0);
    const total=panel[k]+(k==='E'?own:0);
    requireSpan(near(r.totals?.[k],total)&&near(raw.totals?.[k],total),'원안·해제안 가력 총량 확인');
  }
  checkDistribution(r.patches,L,a,clear,panel,own);
  const q=(1.2*(panel.E+panel.D)+1.6*panel.L)/L,u=1.2*own/clear;
  const R=(q*L+u*clear)/2;
  requireSpan(list(r.reactions).length===2&&r.reactions.every(Number.isFinite)&&positive(R),
    '강도 조합 양단 반력 확인');
  const at=(i,x)=>i<2?R*x-q*x*x/2-u*Math.max(0,x-a)**2/2:R-q*x-u*Math.max(0,x-a);
  const axisX=[L/4,L/2,0,L/4],faceX=[a+clear/4,L/2,a,a+clear/4];
  const fields=terms.map(([key,position,k,peak,label,unit],i)=>{
    const n=name(r.stations,position),row=s.fields[i],x=faceX[i],cut=n?.[peak];
    requireSpan(cut?.combo==='strength'&&natural(cut.t)&&cut.t<=1&&near(Math.min(cut.t,1-cut.t)*L,x)&&
      near(n.negativeKNm,0)&&natural(n[k])&&near(n[k],i<2?cut.Mz:Math.abs(cut.Vy)),
      '강도 조합·지배 검토면 또는 양단 모멘트 확인');
    const axis=at(i,axisX[i]),face=at(i,x),pinned=n[k],gross=row.computed,printed=row.printed;
    return {key,position,label,unit,axisM:axisX[i],cutM:x,printed,gross,axis,face,pinned,
      grossDelta:gross-printed,weightDelta:axis-gross,locationDelta:face-axis,
      frameDelta:pinned-face,delta:pinned-printed};
  });
  requireSpan(near(r.after.positiveKNm,fields[1].pinned)&&near(r.after.shearKN,fields[2].pinned),
    '지배 단면과 전구간 해석 포락 확인');
  const maxError=Math.max(...r.reactions.map(x=>Math.abs(x-R)),...fields.map(t=>Math.abs(t.frameDelta)));
  requireSpan(Number.isFinite(maxError),'강도 검산 결과의 단위·범위 확인');
  return {id:m.id,spanM:L,clearM:clear,faceM:a,panelKNm:q,bodyKNm:u,reactionKN:R,
    reactions:r.reactions.slice(),fields,maxError};
}

// Pass the unmodified reference revision and the complete, separate pin
// analysis. Missing evidence is held; no estimated span or load fills it.
export function checkPinnedSpan(g,v,s,p) {
  const out={id:s?.id,detail:s?.detail,status:'NOT_CHECKED',adopted:false,
    designTransferAllowed:false,rows:[],count:0,maxError:null,holds:[]};
  try{
    const q=single(g?.beamSpanStudies,t=>t?.id===s?.id);
    const group=single(p?.groups,t=>t?.id===s?.id);
    requireSpan(q&&text(v?.id)&&p?.revision===v.id&&p.status==='REVIEW'&&p.adopted===false&&
      p.designTransferAllowed===false&&group&&group.detail===q.detail&&
      list(g.pinnedStudy?.studies).includes(q.id),'원안과 별도 양단 해제 해석의 대응 확인');
    const [current]=beamSpanStudy({...g,beamSpanStudies:[q]},v);
    requireSpan(current.count>0&&current.count===group.count&&current.count===s.count&&
      current.material==='PC'&&current.status==='REVIEW'&&s.status==='REVIEW'&&
      s.adopted===false&&s.designTransferAllowed===false&&spanFields.every(k=>current[k]===s[k])&&
      current.memberIds.length===list(s.memberIds).length&&current.memberIds.every(id=>s.memberIds.includes(id))&&
      current.fields.every((f,i)=>f.printed===s.fields?.[i]?.printed&&f.computed===s.fields[i].computed),
      '동일 원안 부재·도면·구간 하중 확인');
    const level=single(g.layout.levels,t=>t?.id===current.level);
    const paths=tributaries(v);
    for(const id of current.memberIds){
      try{
        const b=single(level.beams,t=>t?.id===id),m=single(v.members,t=>t?.id===id);
        const r=single(p.rows,t=>t?.id===id);
        requireSpan(b&&m&&r,'대상 부재와 해제안의 일대일 대응 확인');
        out.rows.push(checkedSpan(current,b,m,r,paths.get(id)));
      }catch(e){out.holds.push(id+' · '+e.message);}
    }
    out.count=out.rows.length;
    if(out.count){
      out.maxError=out.rows.reduce((x,r)=>Math.max(x,r.maxError),0);
      if(out.maxError>1e-6)out.holds.push('반력 또는 구간 부재력의 독립 검산 차이 확인');
      else if(out.count===current.count)out.status='REVIEW';
    }
    out.holds.push('대칭 검토면·등분포 및 양단 강축 회전 자유 가정의 비교. 설계 부재력과 판정에 미반영');
  }catch(e){out.holds.push(String(e.message).slice(0,180));}
  return out;
}
