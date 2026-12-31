import {positive,natural,count} from './precastCommon.js';

const near=(x,y)=>Math.abs(x-y)<1e-6;
const text=x=>typeof x==='string'&&x.trim().length>0;
const mm=x=>Number(x.toFixed(2));

// Historical detail study only. Neither the saved candidate nor the source
// worksheet can supply forces or override the active panel's checks.
export function detailStudy(row,item,entries,run){
 const {id,detail,actions:a}=row;
 const q=entries[0],{source,revision,seatMm,extraShear:e,hollowDetail:h,lowerFc}=q;
 const holds=['이력 도면 비교 전용 · 현행 제작 승인 및 실제 배치 미확정',
  '채움량·자중의 기존 하중표 포함 여부, 단부 걸침·부착·전단근 정착과 합성면 시공 상태 확인'];
 const out={id,detail,source,revision,adopted:false,designTransferAllowed:false,status:'NOT_CHECKED',
  holds,assumptions:[],checks:[],cases:[]};
 if(entries.length!==1||detail!==q.detail||!text(source)||!text(revision)||
  !positive(a.supportMm,seatMm)||2*seatMm>a.supportMm||
  q.maxSpanM!==undefined&&!(positive(q.maxSpanM)&&a.spanM<=q.maxSpanM+1e-8)||
  !e||!positive(e.bar,e.spacingMm,e.fillMm,e.hookBar)||!count(e.legs)||e.grouted!==true||
  !count(e.cores)||!count(e.filled)||e.filled>e.cores||!(h?.roughnessMm>=6)||
  !natural(h.roughnessMm,h.bondStartMm)||h.normalWeight!==true||h.uniformTop!==true||h.bearingCompression!==true||
  lowerFc!==undefined&&!(positive(lowerFc)&&lowerFc<item.fc)){
  holds.push('이력 상세 대응·허용 경간·지지면·보강 입력 확인');
  return out;
 }
 const study={...item,seatMm,extraShear:e,hollowDetail:h,strandTopCoverMm:q.strandTopCoverMm??item.strandTopCoverMm,
  jackingPct:q.jackingPct??item.jackingPct};
 if(!positive(study.jackingPct,study.strandTopCoverMm,item.pcDepthMm-study.strandTopCoverMm)||study.jackingPct>100){
  holds.push('이력 상세의 긴장률·상부 강연선 위치 확인');
  return out;
 }
 out.assumptions=[
  '중심간 '+mm(a.spanM*1000)+' mm, 지지폭 '+mm(a.supportMm)+' mm, 순경간 '+mm(row.clearM*1000)+' mm, 걸침 '+seatMm+' mm',
  '지지면 기준 · D'+e.bar+'@'+e.spacingMm+' '+e.legs+'가닥, 정착 보조 D'+e.hookBar+', '+e.cores+'공 중 '+e.filled+'공 양단 '+e.fillMm+' mm 채움',
  '합성면 거칠기 '+h.roughnessMm+' mm, 부착 시작 '+h.bondStartMm+' mm, 상면 등분포·단부 압축',
  '긴장률 '+study.jackingPct+'%, 상부 강연선 중심 '+study.strandTopCoverMm+' mm, PC '+study.fc+' MPa'
 ];
 function review(id,label,model,extraKPa=0){
  const actions=extraKPa?{...a,deadKPa:a.deadKPa+extraKPa,wetKNm:(row.load.values.E+extraKPa)*model.tributaryM}:a;
  const result=run(model,actions,[]);
  const {checks,peak,capacity}=result;
  const ng=checks.filter(v=>v.status==='NG').map(v=>v.id);
  const complete=['hcs.end','hcs.interface','hcs.pour'].every(k=>checks.some(v=>v.id===k&&Number.isFinite(v.ratio)));
  const status=ng.length?'NG':complete&&result.status!=='NOT_CHECKED'?'REVIEW':'NOT_CHECKED';
  out.cases.push({id,label,status,peak,checks,ng,extraKPa,fc:model.fc,roughnessMm:model.hollowDetail.roughnessMm});
  if(status==='NG')holds.push(label+' 조건에서 한도 초과 · '+ng.join(', '));
  else if(peak?.ratio>1)holds.push(label+' 조건에서 '+peak.label+' 기준 초과 · 별도 확인');
  return capacity?.hollowShear?.finished?.fill;
 }
 const fill=review('archive','이력 상세',study);
 if(!positive(fill?.unitKPa)){
  holds.push('단부 전단·채움량 계산 조건 미충족');
  return out;
 }
 out.fill=fill;
 const {status,peak,checks}=out.cases[0];
 Object.assign(out,{status,peak,checks});
 review('smooth','거칠기 미확보',{...study,hollowDetail:{...h,roughnessMm:0}});
 review('filled','전 경간 채움 자중 가산',study,fill.unitKPa);
 if(lowerFc)review('lower','낮은 강도와 채움 자중 가산',{...study,fc:lowerFc},fill.unitKPa);
 holds.push('채움 자중은 같은 공 면적을 가정한 전 경간 상재하중 비교. 실제 물량과 골조 반력에 미반영');
 return out;
}

// Orthogonal perimeter bands. Split the plane on every physical boundary,
// so overlapping footprints count once (beam, wall, then column). This is
// a coverage test only. The load path continues to come from the ledger.
function rectangle(r){
 if(!Array.isArray(r)||r.length!==4||!r.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))return;
 const x=r.map(p=>p[0]),y=r.map(p=>p[1]);
 if(new Set(x).size===2&&new Set(y).size===2&&new Set(r.map(String)).size===4&&
  r.every(([u,v],i)=>u===x[(i+1)%4]||v===y[(i+1)%4]))
  return [Math.min(...x),Math.min(...y),Math.max(...x),Math.max(...y)];
}

function support(v,kind){
 if(kind==='column'){
  const {x,y,b,h,rotation=0}=v;
  if(!positive(b,h)||![x,y,rotation].every(Number.isFinite)||rotation%90)return;
  const w=rotation%180?h:b,d=rotation%180?b:h;
  return [x-w/2,y-d/2,x+w/2,y+d/2];
 }
 const {a,b}=v,t=kind==='beam'?v.width:v.t;
 if(!positive(t)||![a,b].every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))return;
 const dx=a[0]===b[0]?t/2:0,dy=a[1]===b[1]?t/2:0;
 if(!!dx===!!dy)return;
 return [Math.min(a[0],b[0])-dx,Math.min(a[1],b[1])-dy,Math.max(a[0],b[0])+dx,Math.max(a[1],b[1])+dy];
}
const area=r=>(r[2]-r[0])*(r[3]-r[1])/1e6;
const contains=(r,x,y)=>r[0]<x&&x<r[2]&&r[1]<y&&y<r[3];

export function seatBand(g,row,band,inside,body,entries){
 const {source,interior}=entries[0];
 const report={id:row.id,source,interior,status:'NOT_CHECKED',verified:false,label:'받침·편심·정착 미검토'};
 const stop=reason=>({...report,reason});
 const ext=rectangle(band?.polygon),hole=rectangle(band?.holes?.[0]),core=rectangle(inside?.polygon);
 if(entries.length!==1||!text(source)||!row.supportStrip||!ext||!hole||band.holes.length!==1||
  !core||inside.holes?.length||!hole.every((x,i)=>x===core[i])||!body||body.level!==row.level||
  inside.material!==band.material||inside.mark!==band.mark||!body.dirs?.some(d=>positive(d.clearM,d.area))||
  !near(area(ext)-area(hole),row.area)||!near(area(hole),body.area)||
  !contains(ext,hole[0],hole[1])||!contains(ext,hole[2],hole[3]))
  return stop('지지띠 경계·개구부·본판 도면과 합산면적 확인');
 const ids=new Set(),parts=[],levels=g.layout.levels;
 for(const kind of ['beam','wall','column']){
  const key=kind+'s',names=entries[0][key]??[];
  if(!Array.isArray(names)||ids.size+names.length>128)return stop('받침 목록 확인');
  const all=levels.filter(l=>(kind==='beam'?l.id:l.verticalTo)===row.level).flatMap(l=>l[key]??[]);
  for(const id of names){
   const items=all.filter(v=>v.id===id);
   const rect=items.length===1&&support(items[0],kind);
   if(!rect||!text(id)||ids.has(id))return stop('받침 위치·방향·층별 식별자 확인');
   ids.add(id);
   parts.push({kind,rect});
  }
 }
 const grid=i=>[...new Set([ext,hole,...parts.map(p=>p.rect)].flatMap(r=>[r[i],r[i+2]]))].sort((a,b)=>a-b);
 const xs=grid(0),ys=grid(1),covered={beam:0,wall:0,column:0};
 let uncovered=0;
 for(let i=1;i<xs.length;i++)for(let j=1;j<ys.length;j++){
  const x=(xs[i]+xs[i-1])/2,y=(ys[j]+ys[j-1])/2;
  if(!contains(ext,x,y)||contains(hole,x,y))continue;
  const part=parts.find(q=>contains(q.rect,x,y));
  const delta=(xs[i]-xs[i-1])*(ys[j]-ys[j-1])/1e6;
  if(part)covered[part.kind]+=delta;
  else uncovered+=delta;
 }
 Object.assign(report,{area:row.area,outerArea:area(ext),interiorArea:body.area,covered,uncovered});
 if(uncovered>1e-10||!near(covered.beam+covered.wall+covered.column,row.area))
  return stop('지지면 밖 잔여부와 실제 지점 폭 확인');
 if(!row.paths?.length||!row.paths.every(v=>ids.has(v.id)&&natural(v.area)))return stop('지지띠 하중 경로 확인');
 const transferredArea=row.paths.reduce((n,p)=>n+p.area,0);
 const loads=Object.fromEntries(['E','D','L','W'].map(k=>[k,transferredArea*row.load.values[k]]));
 const q=row.quantities;
 if(!near(transferredArea,row.area)||!near(loads.E,q.selfKN)||!near(loads.E+loads.D,q.deadKN)||
  !near(loads.L,q.frameLiveKN)||!near(loads.W,q.workingKN))return stop('지지띠 분배면적·단계별 전달하중 합계 확인');
 return {...report,verified:true,loads,transferredArea};
}
