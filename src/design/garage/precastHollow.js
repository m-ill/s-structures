import {natural,positive,count,rebar,requireInput} from './precastCommon.js';

const unit=x=>Math.max(0,Math.min(1,x));
const minAv=(fc,b,fy)=>Math.max(.0625*Math.sqrt(fc),.35)*b/fy;
const phi=.75;

// KDS 14 20 22 (2022) §§4.1.1(5), 4.2.2(3)–(5). No composite concrete
// or field-installed legs are credited while the topping is wet. Each
// straight strand group develops independently from its first bonded point.
function erection(o,p,t,f,bw){
 const {pc,clearM:L,pcSpanM:l,seatMm:seat,tributaryM:b}=p;
 const h=pc.h,d=Math.max(.8*h,h-pc.y-t.eccentricityMm),root=Math.sqrt(o.fc);
 const q=f.erection.ultimate.pressure*b,dead=f.pre.pressure*b;
 const strands=t.groups.filter(v=>v.area>0).map(v=>({...v,
  start:v.bondStartMm??o.hollowDetail.bondStartMm,length:50*v.diameterMm}));
 requireInput(strands.length&&strands.every(s=>natural(s.start)&&positive(s.length)&&2*(s.start+s.length)<=l*1000),
  '강연선 그룹별 단부 부착 시작점·양단 전달길이 중첩 확인');
 const x0=h/2000,mid=L/2;
 requireInput(mid>x0&&q>=dead,'중공판 시공 중 위험단면·계수하중 확인');
 const stations=[x0,L/4,...strands.flatMap(s=>[(s.start-seat)/1000,(s.start+s.length-seat)/1000])];
 for(let i=1;i<20;i++)stations.push(x0+(mid-x0)*i/20);
 const Z=pc.Iz*1e12/pc.y,bd=bw*d/1000;
 function at(x){
  const a=seat/1000+x;
  let N=0,Ne=0;
  for(const s of strands){
   const force=s.area*t.fpe*unit((a*1000-s.start)/s.length);
   N+=force;Ne+=force*(s.y-pc.y);
  }
  const fpc=N/pc.areaMm2,fpcc=fpc-Ne/Z;
  const m=q*a*(l-a)/2,md=dead*a*(l-a)/2,fd=md*1e6/Z;
  const demand=q*(mid-x),vd=dead*(mid-x);
  const mcre=Z*(.5*root+fpcc-fd)/1e6;
  // V_i/M_max for coincident UDLs. Cancelling their common intensity
  // avoids a spurious zero denominator when no live load is present.
  const vci=phi*Math.max(root*bd/6,.05*root*bd+vd+2*(mid-x)*mcre/(a*(l-a)));
  const vcw=phi*(.29*root+.3*fpc)*bd;
  const capacity=Math.min(vci,vcw);
  return {x,d,demand,capacity,ratio:demand/capacity,vci,vcw,peKN:N/1000,fpc,fpcc,fd,m,md,mcre};
 }
 const points=stations.filter(x=>x>=x0&&x<mid).map(at);
 return {critical:points[0],governing:points.reduce((a,b)=>a.ratio>b.ratio?a:b),count:points.length,
  transfers:strands.map(({diameterMm,start,length})=>({diameterMm,start,length}))};
}

// KDS 41 20 00 (2024) §4.14.2.1. Use zero prestress at the composite
// end. The PC webs and the compressed topping carry shear separately.
// The concrete in the filled cores is not added to the web width.
function coreFill(o,p){
 const e=o.extraShear;
 if(!count(e?.cores)||!count(e?.filled)||e.filled>e.cores)return;
 const areaM2=(o.widthMm*o.pcDepthMm/1e6-p.pc.A)*e.filled/e.cores;
 const lengthM=Math.min(2*e.fillMm/1000,p.pcSpanM);
 const weightKN=areaM2*o.unitWeight*lengthM;
 return {areaM2,lengthM,weightKN,unitKPa:areaM2*o.unitWeight/p.tributaryM,
  meanKPa:weightKN/(p.pcSpanM*p.tributaryM),reactionKN:weightKN/2};
}

function completed(r,p,t,f,bw){
 const {item:o,check,hold}=r,{depthMm:h,pcDepthMm:hp,toppingMm:top,widthMm:b,fc,castFc}=o;
 const bars=o.extraShear,fy=Math.min(500,o.fys),weak=Math.min(fc,castFc);
 const y=p.pc.y+t.eccentricityMm,d=Math.max(.8*h,h-y),dp=Math.max(.8*hp,hp-y);
 const pc=phi*Math.sqrt(fc)*bw*dp/6000,cast=phi*Math.sqrt(castFc)*b*top/6000;
 const vc=pc+cast,B=bw*d/1000;
 const limit=phi*.2*(1-weak/250)*weak*B;
 const w=f.ultimate.pressure*p.tributaryM,end=p.clearM/2;
 const critical=h/2000,demand=w*(end-critical);
 requireInput(positive(demand,weak,limit)&&fc<=50&&castFc<=50&&natural(o.hollowDetail.roughnessMm),
  '합성판 강도·단부 위치·접촉면 사양 확인');
 let av=0,vs=0,extent=0,spacing=0,min=0,crossing=false,pcPitch=0,trial=0;
 if(bars){
  requireInput(count(bars.legs)&&positive(bars.spacingMm,bars.fillMm),'채움 전단근 수·간격·길이 확인');
  av=bars.legs*rebar(bars.bar).areaMm2/bars.spacingMm;
  extent=Math.max(0,(bars.fillMm-p.seatMm)/1000);
  trial=Math.min(phi*av*fy*d/1000,limit);
  min=minAv(fc,bw,fy);
  // Use the lower strength for the pitch screen as well as the Vs cap.
  // Show the PC-web-only pitch separately when the two differ.
  const pitch=root=>Math.min(.75*h,600)/(trial>phi*root*B/3?2:1);
  spacing=pitch(Math.sqrt(weak));pcPitch=pitch(Math.sqrt(fc));
  if(spacing!==pcPitch)hold('전단근 간격은 저강도 기준 선별. PC 복부 강도 적용 시 허용 간격 차이 확인');
  check('hcs.pitch','단부 전단근 간격',bars.spacingMm,spacing,'mm','KDS 14 20 22 4.3.2');
  check('hcs.area','단부 최소 전단근',min,av,'mm²/mm','KDS 14 20 22 4.3.3');
  crossing=bars.grouted===true&&positive(bars.hookBar)&&extent>=critical;
  if(crossing&&bars.spacingMm<=spacing&&av>=min)vs=trial;
  hold('충전·보조 정착근 상세 가정. 갈고리 치수·묻힘·채움 경계와 시공 품질 확인');
 }
 const after=Math.max(0,w*(end-Math.max(critical,extent)));
 const review=(key,label,v,c,scope)=>check('hcs.'+key,label,v,c,'kN',scope,v<=c?'REVIEW':undefined);
 const scope='KDS 41 20 00 4.14.2.1';
 review('end','합성 단부 전단 · 긴장효과 제외',demand,vc+vs,scope);
 if(vs)review('cutoff','채움 종료 직후 무보강 전단',after,vc,scope);
 // KDS 14 20 66 §§4.2.2–3. Check crossing steel against the cast
 // interface. Also expose the PC-side requirement for specification review.
 const base=phi*.56*b*d/1000,face=w*end;
 const tieMin=minAv(castFc,b,fy),pcMin=minAv(fc,b,fy),tiePitch=Math.min(600,4*Math.min(hp,top));
 const rough=o.hollowDetail.roughnessMm>=6;
 const qualified=crossing&&av>=tieMin&&bars.spacingMm<=tiePitch;
 const enhanced=phi*Math.min(3.5,1.8+.6*av*fy/b)*b*d/1000;
 const interfaceV=rough&&qualified?enhanced:rough||qualified?base:0;
 if(face>base&&bars){
  check('hcs.tie','합성면 최소 연결재 · 타설부',tieMin,av,'mm²/mm','KDS 14 20 66 4.2.3');
  check('hcs.tiePitch','합성면 연결재 간격',bars.spacingMm,tiePitch,'mm','KDS 14 20 66 4.2.3');
  if(av<pcMin)hold('합성면 연결재는 높은 PC 강도의 최소량에 미달. 적용 재료강도·연결재 겸용 확인');
 }
 review('interface','합성면 수평전단',face,interfaceV,'KDS 14 20 66 4.2.2');
 if(interfaceV>base)review('plain','채움 종료 후 합성면 전단',after,base,'KDS 14 20 66 4.2.2');
 hold('합성면 청결·거칠기와 수직·수평 연결재의 정착·동시 저항 조건 확인');
 const fill=coreFill(o,p);
 if(fill)hold('채움 추가 자중은 동일 공 단면 비례 추정치. 하중표 포함 여부와 실측 공 단면·타설 범위 확인');
 return {critical,d,dp,demand,pc,cast,vc,vs,limit,av,min,spacing,pcPitch,trial,extent,after,interfaceV,tieMin,pcMin,tiePitch,base,fill};
}

export function hollowShear(r,p,t,f,bw){
 const {item:o,actual:a,capacity,check,hold,result}=r,detail=o.hollowDetail;
 if(!detail||!t.area||detail.normalWeight!==true||detail.uniformTop!==true||detail.bearingCompression!==true||
  ['shearKN','erectionShearKN','positiveKNm','erectionPositiveKNm'].some(k=>a[k]!==undefined)){
  hold('중공판 시공·완성 단계별 전단은 등분포·받침 압축·부착 조건 별도 확인');
  return;
 }
 const pour=erection(o,p,t,f,bw),v=pour.governing;
 const finished=completed(r,p,t,f,bw);
 check('hcs.pour','시공 전단 · 강연선별 전달길이',v.demand,v.capacity,'kN','KDS 14 20 22 4.2.2',v.ratio<=1?'REVIEW':undefined);
 capacity.hollowShear={pour,finished};
 // Keep the original worksheet failures visible, distinct from checks
 // on the specified reinforcement and prestress transfer conditions.
 result.screens=result.checks.filter(c=>c.id==='erectShear'||/^v[01]\./.test(c.id));
 result.checks=result.checks.filter(c=>!result.screens.includes(c));
 hold('시공 전단은 상면 등분포·반력 단부 압축·직선 강연선·50db 전달 가정. 단부 집중하중·받침 상세 확인');
}
