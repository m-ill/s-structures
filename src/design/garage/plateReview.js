import {detailStudy,seatBand} from './plateStudy.js';
import {currentReview,summarize} from './members.js';
import {strandSensitivity} from './precast.js';
import {plateReview} from './plate.js';
import {savedBars,commitPanels} from './plateCandidates.js';
import {natural,positive} from './precastCommon.js';

const two=x=>x.method==='rcPlate'&&/^Case\d+$/.test(x.support);
const fields=['fc','barX','barY','barXBottom','barYBottom','barTop','barBottom','extraTop','extraBottom',
 'baseBar','distribution','detailing','extraDetailing'];
const trace=r=>({status:r.status,peak:r.peak,ng:r.checks.filter(c=>c.status==='NG').map(c=>c.id)});

// Pick a schedule only within the tagged family. A pinned sheet takes
// precedence. Span proximity can distinguish several sheets for one mark,
// but never replaces either measured clear span in the actual check.
function select(list,o,p,dirs,holds){
 const key=p.calc??o.calc??o.mark;
 const family=list.filter(q=>q.mark===key||q.id===key);
 const ids=o.table?.length?o.table:null;
 const page=o.source?.calculation;
 const candidates=family.filter(q=>(!ids||ids.includes(q.id))&&(!page||page===q.page)&&
  (o.span==='XY'||dirs.length>1)===two(q));
 if(candidates.length<2)return candidates[0];
 holds.push('동일 부호 복수 상세 중 방향·순경간 근접 표 채택. 연속단·부호 대응 확인');
 const dist=q=>dirs.reduce((v,d,i)=>{
  const x=i?q.transSpanM:q.spanM,b=i?q.transSupportMm:q.supportMm;
  return v+(positive(x)?Math.abs(d.clearM-x+(b??0)/1000):Infinity);
 },0);
 return candidates.sort((a,b)=>dist(a)-dist(b))[0];
}

function actualReview(item,demand,holds){
 const {printed,reference,trialBars,trialSingleFlange,wholePercentInterpolation,...q}=item;
 const r=q.method==='hollow'?currentReview(q,demand):plateReview(q,demand);
 if(r.status==='NOT_CHECKED'&&r.checks.length&&!r.checks.some(c=>c.status==='NOT_CHECKED'))
  r.checks.push({id:'gap',label:'추가 판 상세 확인',status:'NOT_CHECKED'});
 const wetKPa=r.loads.wetKPa;
 return {...summarize(r.checks,[...holds,...r.holds]),forces:r.forces,capacity:r.capacity,
  deflection:r.deflection,screens:r.screens,wetKPa,shortShare:r.loads.shortShare,longShare:r.loads.longShare};
}

function panel(p,o,details,weight,candidates,saved){
 const {id,level,area,load,paths,spanM,offsetArea,seated,crossArea,crossSpanM,openArea,maxOffset}=p;
 const ground=p.ground===true||o?.bearing==='ground',stair=o?.role==='stair';
 const holds=[...p.holds??[]];
 const row={id,level,mark:o?.mark??load?.mark,kind:'slab',material:o?.material,ground,stair,
  page:o?.schedule??o?.source?.page??o?.source?.loadPage,confidence:o?.confidence,depth:o?.depth??o?.t??load?.thickness,
  area,paths,load,spanM,offsetArea,seated,crossArea,crossSpanM,openArea,maxOffset,calc:p.calc,axis:o?.span??null,angle:o?.angle??null};
 const stop=msg=>({...row,...summarize([],[...holds,msg])});
 if(!o)return stop('판 배치·층 식별자 확인');
 const {E,D,L,W}=load?.values??{},liveKPa=load?.designLive;
 if(!positive(area,E)||!natural(D,L,W,liveKPa))return stop('판 면적·시공·고정·골조 및 국부 활하중 확인');
 row.quantities={selfKN:E*area,deadKN:(E+D)*area,frameLiveKN:L*area,designLiveKN:liveKPa*area,workingKN:W*area};
 if(ground||stair){
  const t=stair?o.equivalentMm:row.depth;
  if(positive(t,weight)){
   row.quantities.volumeM3=t/1000*area;
   row.quantities.unitWeight=weight;
   if(Math.abs(t*weight/1000-E)>.005001)holds.push('단위중량 환산과 면하중표 자중 불일치');
  }else holds.push('두께·단위중량 확인');
  return stop(ground?'지반 지지·수압·매트 접속 및 국부 휨 별도 검토':'계단 수평투영 하중만 전달. 경사판·참·벽 정착 검토 필요');
 }
 if(openArea>1e-6)holds.push('미지지 영역 하중과 판 경계 확인');
 if(offsetArea>1e-6)holds.push('편심 지점띠의 국부 휨·정착 확인');
 if(crossArea>1e-6)holds.push('직교 전달 구간은 주방향 검토 범위 밖. 직교근·지점 검토 필요');
 const dirs=(p.dirs??[]).filter(d=>positive(d.area,d.clearM)).sort((a,b)=>a.clearM-b.clearM);
 const q=select(details,o,p,dirs,holds);
 if(q)Object.assign(row,{detail:q.id,page:q.page,method:q.method,fc:q.fc,support:q.support??(q.method==='hollow'?'simple-bearing':null)});
 if(!dirs.length){
  const overlap=(p.dirs??[]).reduce((n,d)=>n+(d.area??0),0);
  row.supportStrip=!openArea&&!crossArea&&Math.abs(area-(seated??0)-(offsetArea??0)-overlap)<1e-6;
  row.overlapArea=overlap;
  return stop(row.supportStrip?'지점띠만 존재. 경간 검토 제외, 받침·편심·정착 확인':'주방향 양측 지점·순경간 확인');
 }
 if(!q)return stop('배치 부호·방향·계산표 매칭 확인');
 const [a,b]=dirs;
 if(two(q)&&!b)return stop('2방향 판의 직교 지점·순경간 누락');
 if(dirs.some(d=>!positive(d.spanM)||!natural(d.supportMm)||Math.abs(d.spanM-d.clearM-d.supportMm/1000)>1e-6))
  return stop('중심간 거리·받침 폭·순경간 불일치');
 if(q.depthMm!==row.depth||load.thickness!==undefined&&q.depthMm!==load.thickness)return stop('배치·하중·선정 상세 두께 불일치');
 if((q.method==='hollow')!==['HCS','PC'].includes(o.material))return stop('판 재료·제작 형식 불일치');
 const demand={spanM:a.spanM,supportMm:a.supportMm,deadKPa:E+D,liveKPa,workingKPa:W};
 if(b)Object.assign(demand,{transSpanM:b.spanM,transSupportMm:b.supportMm});
 Object.assign(row,{actions:demand,clearM:a.clearM,clearTransM:b?.clearM,direction:p.dirs.indexOf(a)});
 let item={...q,frameLiveKPa:L,soilKPa:load.soil??0};
 if(q.method==='hollow')item.load={...q.load,soil:item.soilKPa};
 if(!a.supportMm||b&& !b.supportMm)holds.push('지점 폭 미상 방향은 지지선 거리 적용. 받침 상세 확인');
 if(b&&b.clearM>2*a.clearM+1e-8){
  // KDS 14 20 70 §4.1.1.1(2). If the clear and centreline tests differ,
  // keep the short-strip result provisional and flag the support model.
  item.support='end';
  row.oneWayScreen=true;
  row.support=item.support;
  holds.push('순경간비 2 초과. 단변 전 하중 1단 연속 가정, 경간 정의·지지조건 및 골조 분담 재확인');
 }
 let result=actualReview(item,demand,holds);
 const c=saved===undefined?candidates&&q.candidate:savedBars(row,q,saved);
 if(saved!==undefined&&!c)return stop('저장 배근과 현재 형상·지점·상세 불일치. 후보 재검토 필요');
 if(c){
  const keys=Object.keys(c).filter(k=>!['notes','rationale'].includes(k));
  const sameCores=q.method==='hollow'&&q.extraShear&&positive(c.extraShear?.spacingMm)&&
   Object.keys({...q.extraShear,...c.extraShear}).every(k=>k==='spacingMm'||q.extraShear[k]===c.extraShear[k]);
  if(keys.length&&keys.every(k=>fields.includes(k)||k==='extraShear'&&sameCores)){
   row.original=trace(result);
   row.changes=keys.map(key=>({key,from:item[key]??null,to:c[key]}));
   row.rationale=c.rationale;
   row.candidate=true;
   row.applied=saved!==undefined;
   row.fc=c.fc??item.fc;
   item={...item,...c};
   result=actualReview(item,demand,[...holds,row.applied?'저장된 패널 배근 적용. 제작·정착과 시공오차 확인':'후보 상세 비교. 적용 전 제작·정착·강성 변화와 골조 재해석 확인']);
  }else if(saved!==undefined)return stop('저장 배근의 단면·채움 변경 검토 필요');
  else result.holds.push('형상·하중이 변경되는 후보는 골조 재해석 필요');
 }
 if(q.method==='hollow'&&q.materialAlternative){
  const {fc,source}=q.materialAlternative;
  const alt=actualReview({...item,fc},demand,holds);
  row.sensitivity={fc,source,...trace(alt)};
  result.holds.push('중공판 재료 강도 상이. 별도 강도 검토와 적용 사양 확인');
 }
 const strands=strandSensitivity(item,demand);
 if(strands){
  row.strandSensitivity=strands;
  result.holds.push(strands.hold);
 }
 const fill=result.capacity?.hollowShear?.finished?.fill;
 if(fill){
  row.quantities.fillEstimate=fill;
  if(positive(fill.unitKPa)&&Math.abs(result.wetKPa-E)<=.005001){
   const wetKNm=(E+fill.unitKPa)*item.tributaryM;
   const alt=actualReview(item,{...demand,wetKNm,deadKPa:demand.deadKPa+fill.unitKPa},holds);
   row.fillSensitivity={extraKPa:fill.unitKPa,...trace(alt)};
   result.holds.push('채움 자중 별도 민감도는 동일 공 면적 가정의 채움부 추가 중량을 전 경간에 재하');
  }
 }
 if(Number.isFinite(result.wetKPa)&&Math.abs(E-result.wetKPa)>.005001)
  result.holds.push('시공 검토 자중과 골조 타설분 배분이 다름. 데크 시트·단위중량 확인');
 if(result.holds.length&&result.status==='OK')result.status='REVIEW';
 return {...row,...result};
}

export function reviewPanels(g,mesh,{candidates=false}={}){
 const layout=new Map();
 for(const l of g.layout.levels)for(const o of [...l.slabs??[],...l.stairs??[]])layout.set(l.id+'|'+o.id,o);
 const details=[...g.plates?.slabs??[],...g.precast?.slabs??[]];
 const alternates=Array.isArray(g.plates?.alternates)?g.plates.alternates:[];
 const bands=Array.isArray(g.plates?.seatBands)?g.plates.seatBands:[];
 return mesh.panels.map(p=>{
  const locate=id=>layout.get(p.level+'|'+id),o=locate(p.id);
  const row=panel(p,o,details,g.material?.weight,candidates,
   Object.hasOwn(g.panelDesign??{},p.id)?g.panelDesign[p.id]:undefined);
  if(row.method==='hollow'&&row.actions&&alternates.length){
   const match=alternates.filter(v=>v?.id===p.id);
   if(match.length){
    const q=details.find(v=>v.id===row.detail&&v.method==='hollow');
    const item={...q,frameLiveKPa:row.load.values.L,load:{...q.load,soil:row.load.soil??0}};
    row.detailStudy=detailStudy(row,item,match,actualReview);
   }
  }
  if(row.supportStrip&&bands.length){
   const match=bands.filter(v=>v?.id===p.id);
   if(match.length){
    const id=match[0].interior,body=mesh.panels.find(v=>v.level===p.level&&v.id===id);
    const band=seatBand(g,row,o,locate(id),body,match);
    row.seatBand=band;
    if(band.verified){
     row.spanExcluded=true;
     row.holds.push('도면상 순경간 없는 지지띠 · 하중 유지, 받침·편심·정착 및 제작 상세 확인');
    }else row.holds.push(band.reason);
   }
  }
  return row;
 });
}

export function applyPanelCandidates(g,mesh){
 return commitPanels(g,reviewPanels(g,mesh),reviewPanels(g,mesh,{candidates:true}));
}
