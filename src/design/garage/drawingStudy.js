import {currentReview,stressHistory,summarize} from './members.js';
import {positive,natural,count,requireInput} from './precastCommon.js';
import {cbrt} from './numeric.js';

const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=600;
const finite=Number.isFinite;
function range(values){
  requireInput(values.length>0&&values.every(finite),'단계별 응력 자료 확인');
  return [Math.min(...values),Math.max(...values)];
}

// Same product, strand size and bonding conditions. Only the strand
// elevations and count may differ. Coordinates measured from the soffit.
function profile(d,rows,study){
  const ref=d.strands?.[0],db=ref?.diameterMm;
  requireInput(positive(db)&&Array.isArray(rows)&&count(rows.length),'강연선 규격·단군 확인');
  let total=0,first=0;
  const levels=new Set();
  for(const row of rows){
    const y=row?.yMm??(!study?d.strandCoverMm:undefined);
    requireInput(count(row?.count)&&row.face==='bottom'&&row.diameterMm===db&&
      (row.areaMm2===ref.areaMm2||study&&row.areaMm2===undefined)&&
      (row.bondStartMm===undefined||row.bondStartMm===0)&&
      positive(y)&&y>db/2&&y+db/2<d.pcDepthMm,'하부 강연선 수량·규격·부착 시작 및 높이 확인');
    if(study){
      const width=y+db/2>d.pcDepthMm-(d.pcUpperHeightMm??0)?d.pcUpperWidthMm:d.widthMm;
      requireInput(!levels.has(y)&&row.count*db<width&&
        Object.keys(row).every(k=>['face','yMm','count','diameterMm','areaMm2','bondStartMm'].includes(k)),
        '동일 높이 단군 합산·폭과 도면 입력 항목 확인');
    }
    levels.add(y);
    total+=row.count;
    first+=row.count*y;
  }
  requireInput(count(total),'강연선 총수량 확인');
  const bottomY=first/total;
  if(!study)requireInput(Math.abs(d.strandCoverMm-bottomY)<1e-7,'원 강연선 도심과 배치 불일치');
  return {count:total,diameterMm:db,bottomY};
}

function evaluate(detail,member,shape){
  // stressHistory writes samples back to its action argument.
  const d=structuredClone(detail),A=structuredClone(member.actions);
  delete A.stageStress;
  const r=currentReview(d,A),{pc,composite:c,pcSpanM}=r.loads;
  const {prestress:t,stresses:s}=r.forces;
  const {positiveKNm,negativeKNm,erectionPositiveKNm,shearKN,erectionShearKN}=r.capacity;
  requireInput(s&&positive(t?.pe,t.pi,t.pj,t.transfer,positiveKNm,negativeKNm,erectionPositiveKNm,
    shearKN,erectionShearKN,pc?.Iz,c?.Iz)&&r.status!=='NOT_CHECKED','단면·도입강도·긴장손실 및 단계별 내력 확인');
  requireInput(2*t.transfer<=pcSpanM*1000,'양단 강연선 전달길이 중첩 확인');
  // In the absence of two separate face offsets, conservatively charge
  // the whole span reduction to the nearer end of the first sample.
  const transferMarginMm=A.spanM*250-A.supportMm+r.loads.seatMm-t.transfer;
  requireInput(transferMarginMm>=0,'골조 1/4점의 유효 긴장력 전달 여부 확인');
  stressHistory(d,r,A);
  const pts=A.stageStress;
  const {peak,status}=summarize(r.checks,r.holds);
  // The cast flange sees only post-composite loads. Its section properties
  // use the PC modulus, so convert stress back to the cast concrete.
  const n=(natural(d.castOffset)?8500*cbrt(d.castFc+d.castOffset):d.castEc)/pc.ecMPa;
  const top=A.serviceFrame.map(p=>n*(p.postM*1e6*(c.h-c.y)/(c.Iz*1e12)+p.postN*1000/c.areaMm2));
  const ng=r.checks.filter(x=>x.status==='NG').map(x=>x.id);
  return {...shape,status:status==='OK'?'REVIEW':status,ng,peak,holds:r.holds,
    pj:t.pj,pi:t.pi,pe:t.pe,transfer:t.transfer,transferMarginMm,areaMm2:t.area,
    pjPerStrandKN:t.pj/shape.count,fpeMPa:t.fpe,
    positiveKNm,negativeKNm,erectionPositiveKNm,shearKN,erectionShearKN,
    initialMPa:range(s.initial),erectionMPa:range(pts.map(p=>p.work)),
    serviceMPa:range(pts.map(p=>p.service)),castTopMPa:range(top),
    lineErectionMPa:range(s.erection),lineServiceMPa:range(s.service)};
}

function compare(q,d,m,row,layout){
  requireInput(text(q.source)&&d?.method==='staged'&&d.kind==='beam'&&
    ['page','schedulePage'].every(k=>(q[k]===undefined||Number.isInteger(q[k])&&q[k]>0)&&
      (d[k]===undefined||d[k]===q[k]))&&
    Object.keys(q).every(k=>['id','source','schedulePage','page','strands'].includes(k)),
    '도면 근거·계산 일람과 원표 쪽수 확인');
  const a=profile(d,d.strands,false),b=profile(d,q.strands,true);
  row.changesCount=a.count!==b.count;
  const match=layout?.get(m?.id);
  requireInput(m&&m.width===d.widthMm&&m.depth===d.depthMm&&m.page===d.page&&
    (!layout||match?.calc===d.id&&match.material==='PC'&&match.width===m.width&&match.depth===m.depth),
    '같은 일람·치수의 실제 PC 보 확인');
  const A=m.actions,S=A?.serviceFrame;
  requireInput(positive(A?.spanM)&&natural(A.supportMm,A.tributaryM,A.deadKNm,A.liveKNm,A.wetKNm,A.workKNm,
    A.positiveKNm,A.shearKN,A.erectionPositiveKNm,A.erectionShearKN,A.erectionNegativeKNm)&&finite(A.negativeKNm)&&
    Array.isArray(S)&&[.25,.5,.75].every(t=>S.some(p=>p?.t===t))&&
    S.every(p=>[.25,.5,.75].includes(p?.t)&&[p.earlyM,p.earlyN,p.postM,p.postN,p.workM,p.workN].every(finite)),
    '실제 경간·하중·시공 및 완성 단계별 골조 부재력 확인');
  row.base=evaluate(d,m,a);
  const strands=q.strands.map(x=>({...x,areaMm2:d.strands[0].areaMm2}));
  row.study=evaluate({...d,strands,strandCoverMm:b.bottomY},m,b);
  row.holds.push('동일 골조 부재력·유효강성의 비채택 비교. 전단·정착·수평 간격·제작 승인 및 재해석 필요');
  if(row.changesCount)row.holds.push('강연선 수량 변경. 동일 가닥당 긴장률·손실 가정이며 총 긴장력·단부 전달·정착·간섭 별도 확인');
  if(A.erectionNegativeKNm>1e-5)row.holds.push('시공 중 부모멘트 별도 확인');
  row.status=row.study.status;
}

// No candidate is applied to the model. Each valid result reports both
// original and alternative checks, even if the alternative remains NG.
export function drawingStudy(g,v){
  const list=g.strandStudies??[],out=[];
  if(!Array.isArray(list)||list.length>100)return [{adopted:false,designTransferAllowed:false,status:'NOT_CHECKED',holds:['도면 대안 목록 확인']}];
  if(!list.length)return out;
  const layout=g.layout?.levels&&new Map(g.layout.levels.flatMap(l=>l.beams.map(b=>[b.id,b])));
  const seen=new Set();
  for(const q of list){
    const id=text(q?.id)?q.id:'';
    if(seen.has(id))continue;
    seen.add(id);
    const refs=(g.precast?.beams??[]).filter(b=>b.id===id);
    const targets=(v?.members??[]).filter(m=>m.kind==='beam'&&m.material==='PC'&&m.detail===id);
    for(const m of targets.length?targets:[null]){
      const row={id:m?.id??id,detail:id,level:m?.level,source:text(q?.source)?q.source:'',
        schedulePage:refs[0]?.schedulePage,page:refs[0]?.page,adopted:false,designTransferAllowed:false,
        status:'NOT_CHECKED',holds:[]};
      try{
        requireInput(id&&refs.length===1&&list.filter(x=>x?.id===id).length===1,'도면 대안 형식 누락·중복 확인');
        compare(q,refs[0],m,row,layout);
      }catch(e){
        if(!e.input)throw e;
        row.holds.push(e.message);
      }
      out.push(row);
    }
  }
  return out;
}
