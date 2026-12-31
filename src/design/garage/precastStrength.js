import {hollowTransferStudy} from './hollowTransfer.js';
import {hollowShear} from './precastHollow.js';
import {rebar,positive,natural,count,requireInput} from './precastCommon.js';

// Historical worksheet comparison uses integer nominal bar areas. Installed
// detailing and the ordinary RC solver use the product catalogue directly.
const area=d=>Math.round(rebar(d).areaMm2);
const steel=b=>{
 requireInput(b&&count(b.count),'철근 개수 확인');
 return b.count*area(b.bar);
};
const tieArea=b=>{
 requireInput(b&&count(b.legs)&&positive(b.spacingMm),'전단근 다리 수와 간격 확인');
 return b.legs*area(b.bar)/b.spacingMm;
};
const beta=fc=>Math.max(.85-.007*Math.max(0,fc-28),.65);

function bending(r,p,t,f){
 const {item:o,compare,hold,check,forces:u,capacity}=r;
 const slab=o.kind==='slab',b=o.widthMm,h=o.depthMm,hp=o.pcDepthMm;
 const fy=slab?o.fy:o.largeFy,dp=h-t.bottomY,d=h-o.coverMm;
 const dn=h-(slab?o.coverMm:o.topCenterMm);
 requireInput(Array.isArray(o.negativeBars)&&o.negativeBars.length&&positive(dp,d,dn,fy,o.fys,hp-o.coverMm),'유효깊이·강도·단부 배근 확인');
 let negArea=0;
 for(const row of o.negativeBars){
  if(slab)requireInput(positive(row.spacingMm),'슬래브 연속근 간격 확인');
  negArea+=slab?area(row.bar)*b/row.spacingMm:steel(row);
 }
 const as=slab?0:steel(o.positiveBars),coef=slab?.85:.8;
 const fps=o.fpu*(1-.4/coef*(t.aps*o.fpu+as*fy)/(b*dp*o.castFc));
 const ps=t.aps*fps,rs=as*fy,ns=negArea*fy;
 const applicable=t.area===0||t.fpe>.5*o.fpu&&o.fpy>=.85*o.fpu&&fps>0;
 if(!applicable)hold('긴장재 유효응력·항복비가 원표 근사식 범위 밖. 변형률 적합법 검토');
 function resist(height,negative,cast){
  const fc=negative||!cast?o.fc:o.castFc;
  const fw=negative||slab?b:cast?p.composite.flangeMm:o.pcUpperWidthMm||b;
  const ds=negative?dn:height-o.coverMm;
  const depth=height-t.bottomY;
  const T=negative?ns:ps+rs;
  const ac=T/(.85*fc);
  const flange=cast||negative||slab?height:o.pcUpperHeightMm||height;
  const extra=Math.max(0,ac-fw*flange);
  const a=extra?flange+extra/b:ac/fw;
  const z=extra?(fw*flange**2/2+extra*(flange+a)/2)/ac:a/2;
  const c=a/(slab?beta(fc):.8);
  const et=.003*(ds-c)/c,ey=fy/200000;
  const phi=Math.min(.85,Math.max(.65,.65+.2*(et-ey)/(1.5*ey)));
  const mn=phi*(negative?ns*(dn-z):ps*(depth-z)+rs*(ds-z))/1e6;
  const outside=cast&&!negative&&a>o.toppingMm||slab&&(negative||!cast)&&a>o.flangeMm;
  return {a,c,et,phi,mn,within:!outside&&c<ds&&et>=ey&&(negative||applicable)};
 }
 const end=resist(h,true,true),mid=resist(h,false,true),erect=resist(hp,false,false);
 const zp=p.pc.Iz*1e12/p.pc.y,zc=p.composite.Iz*1e12/p.composite.y;
 const sigma=t.pe*1000*(1/p.pc.areaMm2+Math.abs(t.eccentricityMm)/zp)+.63*Math.sqrt(o.fc);
 const cracking=1.2*(sigma*zc/1e6-f.pre.mCenter*(zc/zp-1));
 compare('pNeg','단부 휨강도',-end.mn,'kN·m');
 if(t.area)compare('fps','공칭강도시 하부 긴장재 응력',fps,'MPa');
 compare('pPos','중앙 휨강도',mid.mn,'kN·m');compare('cracking','1.2배 균열모멘트',cracking,'kN·m');
 compare('aPos','중앙 압축블록',mid.a,'mm');compare('aConstruct','시공 압축블록',erect.a,'mm');
 compare('pConstruct','시공 휨강도',erect.mn,'kN·m');
 Object.assign(capacity,{positiveKNm:mid.mn,negativeKNm:end.mn,erectionPositiveKNm:erect.mn,
  bending:{mid,end,erect,cracking,fps:t.area?fps:null,negativeAreaMm2:negArea,positiveAreaMm2:as}});
 for(const [key,label,demand,cap] of [['positive','완성 중앙',u.positiveKNm,mid],['negative','완성 단부',u.negativeKNm,end],['erect','시공 중앙',u.erectionPositiveKNm,erect]]){
  if(key==='negative'&&demand===0)continue;
  const conditional=!cap.within&&demand<=cap.mn;
  check('moment.'+key,label+' 휨',demand,cap.mn,'kN·m','원표 등가 압축블록',conditional?'REVIEW':null);
  if(!cap.within)hold(label+' 압축블록·재료 경계 또는 철근 항복 가정의 단면 적합성 확인');
 }
 if(t.area&&cracking>0)check('cracking','최소 휨저항',cracking,mid.mn,'kN·m','원표 1.2 Mcr');
 return {d,dp,dn};
}

function erectionShear(r,t,bw){
 const {item:o,compare,hold,check,forces:u,capacity}=r;
 const slab=o.kind==='slab',rib=o.pcUpperHeightMm||0;
 const depth=o.pcDepthMm-o.coverMm-rib;
 const concrete=.75*Math.sqrt(o.fc)*(bw*depth+rib*(o.pcUpperWidthMm||0))/6000;
 const vn=concrete+(slab?0:.75*tieArea(o.workingStirrup)*o.fys*depth/1000);
 compare('vcConstruct','시공 콘크리트 전단강도',concrete,'kN');
 if(slab){
  const added=concrete*(1+t.pe*1000/(14*o.pcArea));
  compare('vcConstructP','시공 긴장력 고려 전단강도',added,'kN');
  capacity.erectionShearWithCompressionKN=added;
  if(u.erectionShearKN>vn)hold('시공 전단 원표의 긴장력 미반영식 부족. 전달 구간 전단 검토와 구분');
 }else compare('vnConstruct','시공 전단강도',vn,'kN');
 capacity.erectionShearKN=vn;
 check('erectShear','시공 전단',u.erectionShearKN,vn,'kN','시공 철근만 반영');
}

function vertical(r,p,t,f,depth,index){
 const {item:o,compare,hold,check,forces:u,actual}=r;
 const {pc,composite:c,seatMm}=p;
 const {d,dp,dn,bw}=depth;
 const slab=o.kind==='slab',end=index===0;
 const {ultimate:wu}=f;
 const x=end?(slab?o.depthMm/2000:0):p.spanM/4-p.supportMm/2000;
 const l=x+seatMm/1000;
 const mu=wu.mSeat+wu.vSeat*x-wu.pressure*(p.tributaryM||1)*x*x/2;
 const positiveMoment=mu>=0;
 const v=end?wu.vCritical??wu.vSeat:wu.vQuarter;
 const simple=weight=>weight*l*(p.pcSpanM-l)/2;
 const md=positiveMoment?simple(p.selfKNm):0;
 const vd=positiveMoment&&(!end||!slab)?(end?f.source.self.vSeat:f.source.self.vQuarter):0;
 const pe=t.transfer>0?t.pe*1000*Math.min(1,l*1000/t.transfer):0;
 const ip=pc.Iz*1e12,ic=c.Iz*1e12;
 const fd=md*1e6*pc.y/ip;
 const fpcc=positiveMoment?pe*(1/pc.areaMm2-t.eccentricityMm*pc.y/ip):0;
 const mNc=simple(f.pre.pressure*(p.tributaryM||1));
 const fpc=pe/pc.areaMm2+(pe*t.eccentricityMm+mNc*1e6)*(c.y-pc.y)/ip;
 const fc=positiveMoment?o.fc:o.castFc,zc=ic/(positiveMoment?c.y:c.h-c.y);
 const mcre=zc*(.5*Math.sqrt(fc)+fpcc-fd)/1e6;
 const effective=slab?dp:end&&!positiveMoment?dn:d;
 const bd=bw*effective/1000;
 const vci=.75*(.05*Math.sqrt(fc)*bd+vd+(v-vd)*mcre/Math.abs(mu-md));
 const vcw=.75*(.29*Math.sqrt(o.fc)+.3*fpc)*bd;
 const min=.75/6*Math.sqrt(o.fc)*bw*(slab?dp:o.simple?d:dn)/1000;
 const vc=t.area?Math.max(min,Math.min(vci,vcw)):min;
 const avs=slab?0:tieArea(o.stirrups?.[index]);
 const vs=.75*avs*o.fys*d/1000;
 const vsLimit=.75*.2*(1-o.fc/250)*o.fc*bd;
 const demand=end?u.shearKN:v;
 const name=end?'단부':'1/4점',key='v'+index+'.';
 const explain=(id,text,x,unit)=>compare(key+id,name+' '+text,x,unit);
 explain('moment','계수모멘트',mu,'kN·m');explain('fd','자중 응력',fd,'MPa');
 explain('fpcc','프리스트레스',fpcc,'MPa');explain('fpc','도심 응력',fpc,'MPa');
 explain('mcre','균열모멘트',mcre,'kN·m');
 for(const [id,title,x] of [['vci','휨전단',vci],['vcw','복부전단',vcw],['min','최소 전단강도',min],['vc','콘크리트 전단',vc],['vs','전단근 기여',vs]])explain(id,title,x,'kN');
 const valid=t.area&&positive(vci,vcw,mcre,Math.abs(mu-md),vsLimit)&&natural(x,v);
 const cap=(valid?vc:min)+Math.min(vs,vsLimit);
 const uncertain=!valid||actual.shearKN!==undefined||p.spanM!==o.spanM;
 check(key+'shear',name+(slab?' 무보강 전단':' 전단'),demand,cap,'kN','원표 검토 위치',uncertain&&demand<=cap?'REVIEW':null);
 if(!valid)hold(name+' 프리스트레스 전단식 적용 범위 밖. 기본 콘크리트 전단식에 한정');
 if(slab&&demand>cap)hold(name+' 지점부 채움·보강근 정착과 합성 전단경로 확인');
 if(slab&&o.extraShear&&positive(o.extraShear.fillMm)&&x>=0&&x*1000<=o.extraShear.fillMm){
  const bars=o.extraShear;
  requireInput(count(bars.legs)&&positive(bars.spacingMm),'중공판 단부 보강근 간격 확인');
  const extra=.75*bars.legs*rebar(bars.bar).areaMm2*o.fys*dp/bars.spacingMm/1000;
  check(key+'supplement',name+' 단부 보강근 포함 가정',demand,cap+Math.min(vsLimit,extra),'kN','상세도 전단근 유효성 조건부','REVIEW');
  hold('단부 보강근은 정착·채움과 유효깊이 검증 전 참고 계산만 수행');
 }
 if(!slab&&demand>vc/2){
  const minAv=Math.max(.0625*Math.sqrt(o.fc),.35)*bw/o.fys;
  const spacing=(demand-vc>.75/3*Math.sqrt(o.fc)*bd)?Math.min(d/4,300):Math.min(.75*d,600);
  check(key+'spacing',name+' 전단근 간격',o.stirrups[index].spacingMm,spacing,'mm','원표 수직전단');
  check(key+'area',name+' 최소 전단근',minAv,avs,'㎟/mm','원표 수직전단');
 }
 const bh=o.widthMm*dn/1000,ih=.75*.56*bh;
 const interfaceV=.75*(1.8+.6*avs*o.fys/o.widthMm)*o.widthMm*(end?dn:d)/1000,max=.75*3.5*bh;
 explain('interfaceMin','합성면 기본',ih,'kN');explain('interface','합성면 보강',interfaceV,'kN');
 explain('interfaceMax','합성면 상한',max,'kN');
 const shear=end?(actual.shearKN??wu.vSeat):v;
 const needsFriction=shear>Math.min(interfaceV,max);
 if(needsFriction&&!slab&&positive(o.friction)){
  const frictionDemand=shear*1000/dn,friction=.75*avs*o.fys*o.friction;
  explain('frictionDemand','마찰 소요',frictionDemand,'kN/m');explain('friction','마찰 저항',friction,'kN/m');
  check(key+'friction',name+' 전단마찰',frictionDemand,friction,'kN/m','거칠기·관통철근 조건',frictionDemand<=friction?'REVIEW':null);
 }else{
  const allowed=slab?ih:Math.min(interfaceV,max);
  check(key+'interface',name+' 합성면 전단',shear,allowed,'kN','거칠기·관통철근 조건',shear<=allowed||slab&&shear<=interfaceV?'REVIEW':null);
 }
 return {momentKNm:mu,demandKN:demand,vc,vs,vsLimit,capacityKN:cap,interfaceV,interfaceMax:max,valid:!!valid};
}

export function stageStrength(r,p,t,f){
 const {item:o,hold,capacity}=r;
 const dims=bending(r,p,t,f);
 const slab=o.kind==='slab';
 const bw=slab?o.webCount*o.webThicknessMm:o.widthMm;
 requireInput(positive(bw)&&bw<=o.widthMm&&(!slab||count(o.webCount)&&positive(o.flangeMm)),'유효 복부 수 및 폭 확인');
 erectionShear(r,t,bw);
 const transfer=hollowTransferStudy(r);
 if(transfer)r.result.comparisons.find(v=>v.id==='vcConstructP').transferStudy=transfer;
 const sections=[0,1].map(i=>vertical(r,p,t,f,{...dims,bw},i));
 capacity.shearKN=sections[0].capacityKN;capacity.shear=sections;
 if(slab)hollowShear(r,p,t,f,bw);
 hold('역사적 계산표 방법. 합성면 거칠기·정착·제작 및 설치조건과 현행 적용성 검토');
}
