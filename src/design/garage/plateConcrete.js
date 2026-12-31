import * as numeric from './numeric.js';
import {SLAB_COEFFICIENT_TABLES} from '../rc/slabCoefficientTables.js';
import {positive,natural,rebar,requireInput} from './precastCommon.js';
import {barLayer,cracked,rectangle,shear,minArea,force,flexure,continuity} from './plateCommon.js';

// Historical worksheet comparison. The shared KDS lookup deliberately uses
// nearest rows. This audit uses linear interpolation for the comparison only
// and records that assumption. Never coerce a malformed printed cell to zero.
function coefficient(r,table,short,trial){
 const {support}=r.item,{clearM:x,clearTransM:y}=r.result.loads;
 const t=SLAB_COEFFICIENT_TABLES.tables['4-'+table];
 // Some historical schedules truncate the fraction of a 0.05 interval
 // to a whole percent. This is not a rounding rule for the design input.
 const ratio=Math.max(.5,Math.min(1,x/y));
 const m=trial&&r.item.wholePercentInterpolation?Math.floor(ratio*2000+1e-8)/2000:ratio;
 const key=short?t.shortSpanKey:t.longSpanKey,other=short?t.longSpanKey:t.shortSpanKey;
 const rows=t.rows.map(row=>[row.spanRatio,row.values[support]?.[key],row.values[support]?.[other]]);
 if(trial&&rows.some(([u,v])=>Math.abs(u-m)<.05&&v?.malformedInSource)){
  // Report-only reconstruction if every intact pair has the same sum.
  // The actual resistance check below uses the larger intact endpoint.
  const sums=rows.filter(([,a,b])=>Number.isFinite(a)&&Number.isFinite(b)).map(([,a,b])=>a+b);
  if(sums.length>=3&&Math.max(...sums)-Math.min(...sums)<1e-9){
   for(const row of rows)if(row[1]?.malformedInSource&&Number.isFinite(row[2]))row[1]=sums[0]-row[2];
   r.hold('손상 셀 원표 대조만 정상행 계수합 보존 추정. 설계는 인접 큰 계수로 선별');
  }
 }
 if(rows.every(([,v])=>v===null))return null;
 const lo=rows.find(([u,v])=>u<=m+1e-10&&Number.isFinite(v));
 const hi=rows.findLast(([u,v])=>u>=m-1e-10&&Number.isFinite(v));
 requireInput(lo&&hi,'2방향 계수표 범위·결측 확인');
 if(lo[0]===hi[0])return lo[1];
 if(hi[0]-lo[0]>.05001){
  r.hold('부록 표 4-'+table+' 손상 셀 인접 계수 상한 적용. 계수 원문 별도 확인');
  return Math.max(lo[1],hi[1]);
 }
 return lo[1]+(hi[1]-lo[1])*(m-lo[0])/(hi[0]-lo[0]);
}

function directions(r,trial=false){
 const {support}=r.item,{clearM:x,clearTransM:y,deadKPa:D,liveKPa:L,wu:w}=r.result.loads;
 const sides=SLAB_COEFFICIENT_TABLES.supportConditions[support];
 if(sides&&Object.hasOwn(SLAB_COEFFICIENT_TABLES.supportConditions,support)){
  requireInput(positive(y)&&x<=y+1e-8&&y<=2*x+1e-8,'단·장변 방향과 2방향 적용범위 확인');
  r.hold('2방향 부록 계수표 선형보간 대조. 지지보 상대처짐·강성비·공통 지점 재분배 확인');
  return [x,y].map((length,i)=>{
   const k=n=>coefficient(r,n,i===0,trial),ratio=k(4);
   const pos=(1.2*D*k(2)+1.6*L*k(3))*length**2;
   const neg=k(1),end=(i?['left','right']:['top','bottom']).some(s=>sides[s]==='thin');
   return {pos,neg:neg===null?null:neg*w*length**2,end:end?pos/3:null,shear:w*length*ratio/2,ratio};
  });
 }
 requireInput(['interior','end','simple'].includes(support),'1방향 지지 조건 확인');
 const simple=support==='simple',end=support==='end';
 if(!simple)continuity(r);
 const a=simple?8:end?14:16,b=simple?null:r.result.loads.spanM<=3+1e-8?12:end?(r.item.continuity?.spanCount>=3?10:9):11;
 return [{pos:w*x*x/a,neg:b?w*x*x/b:null,end:end?w*x*x/24:null,shear:w*x/2*(end?1.15:1),ratio:1,a,b}];
}

function service(r,strip,as,depth,dTrial){
 const o=r.item,{fc,depthMm:t,support}=o;
 const {clearM:x,deadKPa:D,liveKPa:L}=r.result.loads;
 const {sustainedLive:s=.5,deflectionMultiplier:xi=2,longDivisor:div=240}=o;
 requireInput(natural(s,xi)&&s<=1&&positive(div),'지속활하중비·장기계수·처짐 한계 확인');
 const ec=8500*numeric.cbrt(fc+4),ig=t**3/12,mcr=.63*Math.sqrt(fc)*ig*2/t/1000;
 const weight=support==='end'?.15:support==='simple'?0:.3;
 const k=support==='end'?.8:support==='simple'?1:.6;
 const lim=x*1000;
 function oneSet(negAs,posAs,d,compare){
  const q=(id,label,v,u)=>{if(compare)r.compare(id,label,v,u);};
  const inertia=As=>{
   requireInput(natural(As),'유효단면2차모멘트 계산용 철근량 확인');
   const na=As/1000*200000/ec;
   const c=Math.sqrt(na**2+2*na*d)-na;
   return c**3/3+na*(d-c)**2;
  };
  const ineg=inertia(negAs),ipos=inertia(posAs);
  q('ig','전단면 2차모멘트',ig,'mm⁴/mm');
  q('mcr','균열모멘트',mcr,'kN·m/m');
  q('iNeg','지점 균열단면',ineg,'mm⁴/mm');
  q('iPos','중앙 균열단면',ipos,'mm⁴/mm');
  const defl=(load,id,name)=>{
   const mn=strip.b?load*x*x/strip.b:0,mp=load*x*x/strip.a;
   const ie=weight*cracked(mn,mcr,ig,ineg)+(1-weight)*cracked(mp,mcr,ig,ipos);
   const delta=k*5/48*mp*1000*lim**2/(ec*ie);
   q('neg'+id,name+' 부모멘트',mn,'kN·m/m');q('pos'+id,name+' 정모멘트',mp,'kN·m/m');
   q('ie'+id,name+' 유효단면',ie,'mm⁴/mm');q('d'+id,name+' 처짐',delta,'mm');
   return delta;
  };
  const dead=defl(D,'Dead','고정'),live=defl(L,'Live','활하중');
  const total=defl(D+L,'Total','사용'),sus=defl(D+s*L,'Sus','지속');
  const instant=total-dead,long=xi*sus+instant;
  q('instant','즉시처짐',instant,'mm');q('long','장기처짐',long,'mm');
  q('instantLimit','즉시처짐 한계',lim/360,'mm');q('longLimit','장기처짐 한계',lim/div,'mm');
  return {dead,live,total,sus,instant,long,ig,ipos,ineg,mcr};
 }
 // The historical strip worksheet uses the required steel and the smallest
 // trial bar depth. Use selected bars for both engineering checks.
 if(as.neg!==null&&as.pos!==null)r.result.trialDeflection=oneSet(as.neg??0,as.pos,dTrial,true);
 const actual=oneSet(depth.top,depth.bottom,depth.d,false);
 r.result.deflection=actual;
 r.check('instant','선정 배근 즉시처짐',actual.instant,lim/360,'mm','service');
 r.check('long','선정 배근 장기처짐',actual.long,lim/div,'mm','service');
}

// Beam-to-slab stiffness for the equivalent adjacent panels. The two-way
// worksheet can use only the known panel flange on an exterior bay. The
// screening calculation includes both flanges at continuous edges.
function minimumThickness(r,trial){
 const {item:o,result:{loads:l}}=r;
 const {clearM:x,clearTransM:y,supportMm:w,transSupportMm:v,spanM:X,transM:Y}=l;
 const {depthMm:t,beamDepthMm:h,transBeamDepthMm:g,fy}=o;
 const sides=SLAB_COEFFICIENT_TABLES.supportConditions[o.support];
 if(!positive(w,v,h-t,g-t)){
  r.hold('지지보 양 방향 폭·깊이와 상대강성 확인. 두께는 큰 강성비 가정');
  return y*1000*(800+fy/1.4)/(36000+9000*y/x);
 }
 const ratio=(edge,b,d,L)=>{
  const outside=sides[edge]==='thin';
  const a=b*d,f=Math.min(4*t,d-t)*t*(outside||trial&&o.trialSingleFlange?1:2);
  const I12=a*d*d+f*t*t+3*a*f/(a+f)*(d-t)**2;
  return I12/(t**3*L*1000)*(outside?2:1);
 };
 const ratios=[ratio('top',w,h,Y),ratio('bottom',w,h,Y),ratio('left',v,g,X),ratio('right',v,g,X)];
 const alpha=ratios.reduce((p,m)=>p+m,0)/4;
 requireInput(alpha>.2,'보 강성비 0.2 이하 두께 검토는 별도 표 적용');
 const depth=y*1000*(800+fy/1.4)/(36000+5000*y/x*(Math.min(2,alpha)-.2));
 if(trial)return depth;
 r.capacity.beamStiffnessRatio=alpha;
 const raise=['top','bottom','left','right'].some((e,i)=>sides[e]==='thin'&&ratios[i]<.8);
 return Math.max(alpha<2?120:90,depth*(raise?1.1:1));
}

export function rcPlate(r){
 const {item:o,result:{loads:l},check,compare}=r;
 const {fc,fy,depthMm:t,coverMm:c}=o;
 const {wu:w,clearM:x,clearTransM:y}=l;
 const strips=directions(r),two=strips.length===2,ref=two?directions(r,true):strips;
 const bx=barLayer(o.barX),by=barLayer(o.barY),bxB=o.barXBottom?barLayer(o.barXBottom):bx;
 const byB=o.barYBottom?barLayer(o.barYBottom):by;
 const trial=o.trialBars?.map(db=>rebar(db).diameterMm)??[bx.db,bx.db];
 requireInput(positive(c,t-2*c-bx.db-by.db-bxB.db-byB.db,...trial)&&trial.length===2,'판 두께 내 피복·철근 배치 확인');
 const dx=t-c-(trial[0]+trial[1])/4;
 const aspect=y/x,thicknessFy=o.thicknessFy??fy;
 const thickness=two?minimumThickness(r,false):
  x*1000* (.43+thicknessFy/700)/({simple:20,end:24,interior:28}[o.support]);
 requireInput(positive(thicknessFy,thickness),'최소두께 산정 강도 확인');
 const minAs=minArea(t,fy);
 compare('wu','계수면하중',w,'kPa');compare('thickness','약산 두께',two?minimumThickness(r,true):thickness,'mm');
 compare('minAs','최소 철근량',minAs,'mm²/m');
 if(two){
  compare('aspect','순경간 장단비',aspect,'');
  check('thickness','2방향 보 강성비 가정 두께',Math.max(90,thickness),t,'mm','geometry',Math.max(90,thickness)<=t?'REVIEW':undefined);
 }else{
  check('thickness','1방향 최소 두께',100,t,'mm','geometry');
  check('shrinkage','양면 직교 수축·온도철근',minAs,by.area+byB.area,'mm²/m','detail');
  check('spacingY','직교 철근 간격',Math.max(by.s,byB.s),Math.min(450,5*t),'mm','detail');
 }
 const shares=strips.map(s=>s.ratio);
 l.shortShare=shares[0];l.longShare=shares[1]??0;
 requireInput(Math.abs(l.shortShare+l.longShare-1)<1e-6,'판 전단 하중 분배 합계 확인');
 strips.forEach((strip,i)=>{
  const key=i?'y':'x',suffix=i?'Y':'',label=two?(i?'장변 ':'단변 '):'주방향 ';
  const top=i?by:bx,bottom=i?byB:bxB;
  const dTop=t-c-top.db/2-(i?bx.db:0),dBot=t-c-bottom.db/2-(i?bxB.db:0);
  const d=Math.min(dTop,dBot),dt=dx-(i?trial[0]:0);
  const as={};
  for(const [loc,field,id,name] of [['neg','negative','Neg','지점'],['end','end','End','외단'],['pos','positive','Pos','중앙']]){
   const mu=force(r,field+suffix+'KNm',strip[loc]);
   if(mu===null){
    if(loc==='neg'&&two){
     for(const [id,unit] of [['M','kN·m/m'],['Rho','%'],['As','mm²/m']])compare(key+'Neg'+id,label+'연속단 없음 표기',0,unit);
    }
    continue;
   }
   const tag=key+id,trialM=force(r,field+suffix+'KNm',ref[i][loc]),required=rectangle(trialM,fc,fy,dt);
   as[loc]=required;
   compare(tag+'M',label+name+' 휨',trialM,'kN·m/m');
   compare(tag+'As',label+name+' 소요량',required,'mm²/m');
   compare(tag+'Rho',label+name+' 철근비',required===null?null:required/(10*dt),'%');
   flexure(r,label+name+' 휨',field+suffix,mu,loc==='pos'?bottom.area:top.area,fy,loc==='pos'?dBot:dTop);
  }
  const v=force(r,'shear'+suffix+'KN',strip.shear);
  r.forces['shear'+suffix+'KN']=v;r.capacity['shear'+suffix+'KN']=shear(fc,d);
  compare(key+'V',label+'전단',force(r,'shear'+suffix+'KN',ref[i].shear),'kN/m');compare(key+'Vc',label+'시험 배근 전단강도',shear(fc,dt),'kN/m');
  check(key+'V',label+'전단',v,shear(fc,d),'kN/m','strength');
  check(key+'Area',label+'최소 철근',minAs,Math.min(top.area,bottom.area),'mm²/m','detail');
  check(key+'Spacing',label+'위험단면 간격',Math.max(top.s,bottom.s),Math.min(300,2*t),'mm','detail');
  if(!two)service(r,strip,as,{top:top.area,bottom:bottom.area,d},t-c-trial[0]/2);
 });
 r.hold('슬래브 주변 연속성·모서리 보강·정착 및 개구부 상세 확인');
}
