import * as numeric from './numeric.js';
import {roundedInput,resolution} from './precastResolution.js';
import {positive,natural,count,rebar,requireInput} from './precastCommon.js';

const labels={cast:'웹타설·순경간 중복조정',self:'제작 자중',panel:'PC판',topping:'덧침',finish:'마감',soil:'토압',live:'활하중',working:'작업하중',service:'사용',ultimate:'계수',prestress:'긴장력'};
const momentNames={pressure:'면하중',mSeat:'받침 M',mTransfer:'전달길이 M',mCenter:'중앙 M',vSeat:'받침 V',vQuarter:'1/4 V',vCritical:'위험단면 V'};
const forceUnits={pressure:'kN/㎡',mSeat:'kN·m',mTransfer:'kN·m',mCenter:'kN·m',vSeat:'kN',vQuarter:'kN',vCritical:'kN'};

function tendons(r,p){
 const {item:o,compare,check,hold}=r;
 requireInput(Array.isArray(o.strands)&&o.strands.length>0&&positive(o.fpu,o.fpy)&&
  natural(o.initialLossPct,o.additionalLossPct,o.jackingPct)&&o.initialLossPct+o.additionalLossPct<100&&
  positive(o.strandCoverMm,o.pcDepthMm-o.strandCoverMm),'강연선 배치·긴장률 및 시간 손실 확인');
 const groups=[];
 let area=0,aps=0,first=0,bottomFirst=0,diameter;
 for(const s of o.strands){
  const bottom=s.face==='bottom';
  const mm2=s.areaMm2??({9.5:54.84,12.7:98.71,15.2:138.7})[s.diameterMm];
  const y=s.yMm??(bottom?o.strandCoverMm:o.pcDepthMm-o.strandTopCoverMm);
  requireInput((bottom||s.face==='top')&&(s.count===0||count(s.count))&&positive(s.diameterMm,mm2,y,o.pcDepthMm-y),'강연선 지름·면적·중심 및 가닥 수 확인');
  groups.push({area:mm2*s.count,y,diameterMm:s.diameterMm,bondStartMm:s.bondStartMm});
  area+=mm2*s.count;first+=mm2*s.count*y;
  if(bottom){
   if(diameter===undefined)diameter=s.diameterMm;
   aps+=mm2*s.count;bottomFirst+=mm2*s.count*y;
  }
 }
 requireInput(positive(diameter)&&(!area||aps&&o.jackingPct>0),'하부 긴장재·긴장력 확인');
 const fpj=o.fpu*o.jackingPct/100,fpe=fpj*(1-(o.initialLossPct+o.additionalLossPct)/100);
 const pj=area*fpj/1000,pi=pj*(1-o.initialLossPct/100),pe=area*fpe/1000;
 const eccentricityMm=(area?first/area:o.strandCoverMm)-p.pc.y;
 const transfer=.145*fpe/3*diameter;
 if(area)check('jack','긴장 직후 응력',fpj,Math.min(.8*o.fpu,.94*o.fpy),'MPa','입력 긴장률');
 else hold('무긴장 단면은 긴장력 전달과 프리스트레스 전단식 적용 대상 확인');
 compare('pi','도입 긴장력',pi,'kN');compare('pe','유효 긴장력',pe,'kN');
 if(area)compare('transfer','전달 길이',transfer,'mm');
 const bottomY=aps?bottomFirst/aps:o.strandCoverMm;
 if(aps&&Math.abs(bottomY-o.strandCoverMm)>1e-7)hold('하부 강연선 개별 좌표와 인쇄 도심 상이. 좌표 가중 중심을 적용');
 return {area,aps,bottomY,fpj,fpe,pj,pi,pe,eccentricityMm,groups,transfer:area?transfer:0};
}

function sumRows(terms){
 const row={};
 for(const [x,f] of terms)for(const [k,v] of Object.entries(x))row[k]=(row[k]||0)+v*f;
 return row;
}

// Simple span during erection. Continuous post-cast coefficients are explicit
// worksheet inputs, never used to generate the tributary reactions for a frame.
function stagedForces(r,p,t){
 const {item:o,actual:a,hold,compare}=r;
 const {spanM:L,pcSpanM:l,clearM:ln}=p,b=p.tributaryM||1;
 const slab=o.kind==='slab',continuous=!slab&&!o.simple;
 const seat=p.seatMm/1000,lt=t.transfer/1000,dx=lt-seat;
 const end=o.after,fc=o.factors;
 const d=(o.pcDepthMm-o.coverMm)/1000;
 requireInput(positive(d,fc?.dead,fc?.live,fc?.soil)&&(!continuous||positive(end?.endDivisor,end?.centerDivisor,end?.shearDivisor)),'단계별 하중계수·지점계수·유효깊이 확인');
 if(continuous&&end.basis==='finish')hold('마감 행에서 복원한 연속보 분배계수. 독립 골조해석과 대조');
 if(lt>l/2||d>ln/2)hold('짧은 경간의 전달길이·위험단면 중첩 별도 검토');
 function row(pressure,post){
  const w=pressure*b;
  const vCritical=w*(ln/2-d);
  if(post&&continuous){
   const mSeat=-w*ln*ln/end.endDivisor,vSeat=w*ln/(2*end.shearDivisor);
   return {pressure,mSeat,mTransfer:mSeat+vSeat*dx-w*dx*dx/2,mCenter:w*ln*ln/end.centerDivisor,
    vSeat,vQuarter:w*L/(4*end.shearDivisor),vCritical};
  }
  return {pressure,mSeat:w*seat*(l-seat)/2,mTransfer:w*lt*(l-lt)/2,mCenter:w*l*l/8,
   vSeat:w*ln/2,vQuarter:w*L/4,vCritical};
 }
 const source={self:row(p.selfKNm/b),panel:row(p.panelKPa),topping:row(p.toppingKPa),
  finish:row(Math.max(0,p.finishKPa),true),soil:row(p.soilKPa,true),live:row(p.liveKPa,true),working:row(p.workingKPa)};
 const components=[[source.self,1],[source.panel,1],[source.topping,1]];
 if(p.castAdjustmentKNm!==undefined){
  source.cast=row(p.castAdjustmentKNm/b);components.push([source.cast,1]);
  hold('골조 타설 선하중에 보 웹과 바닥 겹침 차감 포함. 시공 하중의 경간 평균 적용');
 }
 if(p.seatReduced)hold('실제 받침 폭에 맞춘 걸침길이 상한 적용. 단부 상세 확인');
 if(p.lineOnly)hold('직접 분배면적이 없는 보. 면하중 위치의 수치는 등가 단위폭 선하중');
 const pre=sumRows(components);
 const combinations=(erect,uls)=>{
  const dead=uls?fc.dead:1,live=uls?fc.live:1;
  const terms=[[pre,dead]];
  if(erect)terms.push([source.working,live]);
  else terms.push([source.finish,dead],[source.soil,uls?fc.soil:1],[source.live,live]);
  const value=sumRows(terms);
  delete value[erect?'vQuarter':'vCritical'];
  return value;
 };
 const service=combinations(false,false),ultimate=combinations(false,true);
 const erection={service:combinations(true,false),ultimate:combinations(true,true)};
 function compareRow(prefix,stage,rows){
  for(const [name,row] of Object.entries(rows))for(const [k,val] of Object.entries(row)){
   if(k!=='mTransfer'||t.area)compare(prefix+'.'+name+'.'+k,stage+' '+labels[name]+' '+momentNames[k],val,forceUnits[k]);
  }
 }
 compareRow('fr','완성',{...source,service,ultimate});compareRow('er','시공',erection);
 if(slab){
  const area=roundedInput(r,'pcArea',o.pcArea,'mm²');
  if(area)resolution(r,'er.service.vSeat',[area],
   area.band.map(v=>erection.service.vSeat+(v-o.pcArea)*o.unitWeight*ln/2e6));
  const post=(ultimate.pressure-fc.dead*pre.pressure)*b;
  ultimate.mEdge=-post*ln*ln/24;
  ultimate.vCritical=ultimate.pressure*b*(ln/2-o.depthMm/2000);
  compare('mEdge','상부 연속근 소요 M',ultimate.mEdge,'kN·m');
  compare('vCritical','완성 위험단면 전단력',ultimate.vCritical,'kN');
 }
 if(p.finishKPa<-.000001)hold('총고정하중이 제작·타설 기본 하중보다 작아 단계 검토는 기본 하중 하한 적용');
 if(a.deadKNm!==undefined||a.deadKPa!==undefined)hold('입력 총고정하중 중 제작·타설 이후 잔여분을 토압·마감에 배분. 재하 시점 확인');
 if(a.positiveKNm!==undefined||a.negativeKNm!==undefined||a.shearKN!==undefined)hold('사용응력·처짐은 단계별 분포하중 검토, 단면강도는 입력 부재력 적용');
 Object.assign(r.forces,{positiveKNm:a.positiveKNm??ultimate.mCenter,negativeKNm:Math.abs(a.negativeKNm??Math.min(0,ultimate.mEdge??ultimate.mSeat)),
  shearKN:a.shearKN??(ultimate.vCritical??ultimate.vSeat),erectionPositiveKNm:a.erectionPositiveKNm??erection.ultimate.mCenter,
  erectionShearKN:a.erectionShearKN??erection.ultimate.vCritical,source,service,ultimate,erection});
 return {pre,source,service,ultimate,erection};
}

function stresses(r,p,t,f){
 const {item:o,hold,check,compare}=r;
 const {pc,composite:c}=p;
 const {source:s,pre}=f;
 const slab=o.kind==='slab';
 const stress=(x,bottom,stage,live=1)=>{
  const y=bottom?0:pc.h,yp=(y-pc.y)/(pc.Iz*1e12),yc=(y-c.y)/(c.Iz*1e12);
  const P=stage===0?t.pi:t.pe;
  const m=(stage===0?s.self:stage===1?f.erection.service:pre)[x];
  const post=stage===2?s.finish[x]+s.soil[x]+live*s.live[x]:0;
  return P*1000*(1/pc.areaMm2+yp*t.eccentricityMm)+(m*yp+post*yc)*1e6;
 };
 const both=stage=>['mTransfer','mCenter'].flatMap(x=>[stress(x,true,stage),stress(x,false,stage)]);
 const part=o.sustainedLivePct/100;
 requireInput(natural(part)&&part<=1&&positive(o.releaseRatio)&&o.releaseRatio<=1,'지속 활하중·도입 강도비 확인');
 const initial=both(0),erection=both(1),u=both(2);
 const values=[...initial,stress('mTransfer',true,2,part),u[0],u[1],u[2],stress('mCenter',false,2,part),u[3]];
 const names=['전달점 하부','전달점 상부','중앙 하부','중앙 상부'];
 const namesAll=[...names.map(x=>'도입 '+x),'사용 전달점 하부 지속','사용 전달점 하부','사용 전달점 상부','사용 중앙 하부','사용 중앙 상부 지속','사용 중앙 상부'];
 const fci=o.fc*o.releaseRatio;
 const limits=[.7*fci,.7*fci,.6*fci,.6*fci,.45*o.fc,.6*o.fc,.6*o.fc,.6*o.fc,.45*o.fc,.6*o.fc];
 const tensile=[.5,.5,.25,.25,.63,.63,.63,slab?.63:1,.63,.63];
 for(const [i,x] of values.entries()){
  if(!t.area&&[0,1,4,5,6].includes(i))continue;
  compare('stress.'+i,namesAll[i],x,'MPa');
  const limit=x>=0?limits[i]:tensile[i]*Math.sqrt(i<4?fci:o.fc);
  // Exceeding this tensile screen triggers a reinforcement/crack-width review.
  const needs=x<0&&-x>limit;
  check('stress.'+i,namesAll[i]+(x<0?' 인장':' 압축'),Math.abs(x),limit,'MPa','원표 응력 경계',needs?'REVIEW':null);
  if(needs)hold(namesAll[i]+' 인장 경계 초과. 보강 및 균열폭 확인');
 }
 for(const [i,x] of erection.entries())if(t.area||i>1){
  const key='erectStress.'+i,name='시공 '+names[i];
  compare(key,name,x,'MPa');
  const limit=x<0?.63*Math.sqrt(o.fc):.6*o.fc;
  check(key,name,Math.abs(x),limit,'MPa','시공 응력',x<0&&-x>limit?'REVIEW':null);
  if(x<0&&-x>limit)hold(name+' 보강과 균열폭 확인');
 }
 r.forces.stresses={initial,service:u,erection};
}

export function reviewStages(r){
 const p=r.result.loads,t=tendons(r,p),f=stagedForces(r,p,t);
 r.forces.prestress=t;
 for(const [key,name,x] of [['pc','제작',p.pc],['composite','합성',p.composite]]){
  r.compare(key+'Area',name+' 단면적',x.areaMm2,'㎟');
  r.compare(key+'Y',name+' 도심',x.y,'mm');
  r.compare(key+'I',name+' 단면2차모멘트',x.Iz*1e12,'mm⁴');
  if(t.area)r.compare(key+'E',name+' 편심',t.eccentricityMm+p.pc.y-x.y,'mm');
 }
 stresses(r,p,t,f);
 deflections(r,p,t,f);
 if(r.item.kind==='beam')overturning(r,p);
 return {p,t,f};
}

// Optional screening when a schedule gives steel and geometry but no Ie.
// Fully cracked transformed section, passive tension bars only. Compression
// must stay within the rectangular flange at midspan and PC base at supports.
function crackedScreen(o,p,castEc,ece){
 const bars=x=>rebar(x.bar).areaMm2*x.count;
 function rigidity(ec,b,area,d,maxDepth){
  const a=area*200000/ec;
  const x=(Math.sqrt(a*a+2*b*a*d)-a)/b;
  return x<=maxDepth?ec*(b*x**3/3+a*(d-x)**2):NaN;
 }
 const pos=rigidity(castEc,p.composite.flangeMm,bars(o.positiveBars),o.depthMm-o.coverMm,o.toppingMm);
 if(o.simple)return pos/ece;
 const negArea=o.negativeBars.reduce((s,row)=>s+bars(row),0);
 const neg=rigidity(p.pc.ecMPa,o.widthMm,negArea,o.depthMm-o.topCenterMm,o.pcDepthMm-(o.pcUpperHeightMm??0));
 return (.7*pos+.3*neg)/ece;
}

function deflections(r,p,t,f){
 const {item:o,actual:a,compare,hold,check}=r;
 const {pc,composite:c}=p;
 const slab=o.kind==='slab',l=p.pcSpanM*1000,L=p.spanM*1000;
 const ei=pc.ecMPa*pc.Iz*1e12;
 const eci=natural(o.ecOffset)?8500*numeric.cbrt(o.releaseRatio*o.fc+o.ecOffset):o.eci;
 const castEc=natural(o.castOffset)?8500*numeric.cbrt(o.castFc+o.castOffset):o.castEc;
 const ece=slab?pc.ecMPa:o.simple?castEc:.7*castEc+.3*pc.ecMPa;
 const screen=!slab&&o.crackedScreen===true;
 const ie=slab?c.Iz*1e12:screen?crackedScreen(o,p,castEc,ece):o.effectiveI;
 if(screen)hold('수동 인장철근만 반영한 완전균열 강성으로 처짐 추정. 단계별 유효강성 확인');
 if(!positive(eci,ei,ece,ie)){
  hold('도입 탄성계수·균열 단면 유효강성 확인 후 처짐 검토');
  return;
 }
 const releaseEI=eci*pc.Iz*1e12;
 const precamber=force=>force*1000*t.eccentricityMm*l**2/8;
 const weight=5*p.selfKNm*l**4/384;
 const release=(precamber(t.pi)+weight)/releaseEI;
 const pre=q=>5*q*(p.tributaryM||1)*l**4/(384*ei);
 const post=q=>(slab||o.simple?5:1)*q*(p.tributaryM||1)*L**4/(384*ece*ie);
 const x={prestress:slab?precamber(t.pi)/releaseEI:precamber(t.pe)/ei,self:weight/(slab?releaseEI:ei),
  panel:pre(p.panelKPa),topping:pre(p.toppingKPa),working:pre(p.workingKPa),
  finish:post(f.source.finish.pressure),soil:post(p.soilKPa),live:post(p.liveKPa)};
 if(p.castAdjustmentKNm!==undefined)x.cast=pre(p.castAdjustmentKNm/(p.tributaryM||1));
 const wet=x.panel+x.topping+(x.cast??0);
 const erection=1.8*x.prestress+1.85*x.self+wet+x.working;
 const service=2.2*x.prestress+2.4*x.self+2.3*wet+3*(x.finish+x.soil)+x.live;
 const total={release,erection,service},names={release:'도입',erection:'시공',service:'장기'};
 for(const [k,v] of Object.entries(x))compare('delta.'+k,labels[k]+' 처짐',v,'mm');
 for(const [k,v] of Object.entries(total)){
  compare('total.'+k,names[k]+' 누적 처짐',v,'mm');
  const limit=o.deflectionLimitsMm?.[k];
  if(positive(limit))check('total.'+k,names[k]+' 누적 처짐',Math.abs(v),limit,'mm','제공된 허용 처짐');
 }
 if(!o.deflectionLimitsMm)hold('누적 처짐·솟음 한계 및 제작 허용오차 확인');
 if(!screen&&!slab&&(a.spanM!==undefined&&a.spanM!==o.spanM||a.deadKNm!==undefined||a.liveKNm!==undefined))
  hold('변경된 경간·재하에서 입력 유효강성을 유지한 추정 처짐. 균열강성 재평가 필요');
 r.forces.deflection={...total,components:x,effectiveI:ie,ecMPa:ece};
}

// One-sided erection of planks, moments per metre of girder. A negative
// signed arm is a stabilizing action. Check the effective contact footprint
// separately from the worksheet's algebraic bracket-width convention.
function overturning(r,p){
 const {item:o,compare,hold,forces,capacity,check}=r;
 const b=o.widthMm,br=o.bracketMm,g=o.unitWeight,W=o.pcUpperWidthMm||0;
 const h=o.pcDepthMm-(o.pcUpperHeightMm||0);
 const oneSide=(p.panelKPa+p.toppingKPa+p.workingKPa)*(p.tributaryM||1)/2;
 if(!positive(br,o.stabilityFactor)){hold('편측 거치 시 받침 폭과 전도 기준 확인');return;}
 const signed=oneSide*((b-br)/2-o.slabBearingMm/3)/1000+g*h*((b-br)/2)**2/2e9;
 const restored=g/1e9*(W?h*((br-W)/2)**2/2+W*o.pcDepthMm*br/2+
  (b-W)/2*h*(br+W)/2:h*((b+br)/2)**2/2);
 compare('overturn','편측 설치 전도모멘트',signed,'kN·m/m');
 compare('restore','편측 설치 저항모멘트',restored,'kN·m/m');
 const contact=Math.min(b,br),arm=(b-contact)/2-o.slabBearingMm/3;
 const action=Math.max(0,oneSide*arm/1000);
 const resistance=p.selfKNm*contact/2000;
 forces.overturning={signed,restored,action,contactMm:contact,oneSideKNm:oneSide};
 capacity.restoringKNmPerM=resistance;
 check('overturn','편측 거치 전도',action*o.stabilityFactor,resistance,'kN·m/m','중앙 정렬·받침 접촉폭 가정',action*o.stabilityFactor<=resistance?'REVIEW':null);
 hold('편측 거치 실접촉 폭·받침 편심·가설 횡지지 확인');
}
