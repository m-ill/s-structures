import * as numeric from './numeric.js';
import {createKdsSectionEvaluator,evaluateKdsSection,kdsStressBlock,kdsStrengthPhi} from '../rc/kdsStrength.js';
import {roundedInput,resolution,serviceBands} from './precastResolution.js';
import {beamWorksheet} from './beamWorksheet.js';
import {attachWorksheetCurve,plottedCurve} from './precastCurve.js';
import {sectionStressBlockResponse} from '../rc/providedSection.js';
import {rebar,positive,natural,count,requireInput} from './precastCommon.js';

const section=o=>({rotation:numeric.axes,kind:o.kind,B:o.widthMm/1000,H:o.depthMm/1000});
const material=o=>({fc:o.fc,fy:o.fy,Es:200000});
const ordinates=(n,w)=>Array.from({length:n},(_,j)=>n===1?0:w*(j/(n-1)-.5));
function line(bars,face,bar,n,y,w){
 const {areaMm2,diameterMm}=rebar(bar);
 requireInput(count(n)&&positive(w)&&w>=diameterMm*(n-1),'철근 배치 폭과 개수 확인');
 for(const z of ordinates(n,w))bars.push({y:y/1000,z:z/1000,area:areaMm2/1e6,face});
}
function beamBars(o,s){
 const {widthMm:b,depthMm:h,clearMm}=o,bars=[];
 const tie=rebar(s.tie.bar);
 const place=(row,top)=>{
  const {diameterMm:db,areaMm2}=rebar(row.bar);
  requireInput(natural(clearMm)&&Array.isArray(row.layers)&&row.layers.length>0&&row.layers.length<=10,'보 피복·철근 단수 확인');
  const edge=clearMm+tie.diameterMm+db/2;
  let first=0,total=0;
  for(const [i,n] of row.layers.entries()){
   const ci=edge+i*(db+(o.layerClearMm??25));
   requireInput(ci>0&&2*ci<h,'보 단면 안의 철근 중심 확인');
   line(bars,top?'top':'bottom',row.bar,n,(top?1:-1)*(h/2-ci),b-2*edge);
   first+=ci*n;total+=n;
  }
  return {area:total*areaMm2,c:first/total,edge};
 };
 const top=place(s.top,true),bottom=place(s.bottom,false);
 return {bars,top,bottom,d:h-bottom.c};
}

function service(r,s){
 const {item:o,actual:a,compare,check,forces,hold}=r;
 const data=o.service;
 const {spanM,deadKNm,liveKNm}=r.result.loads;
 const fromLoad=natural(deadKNm,liveKNm);
 if(!data&&!fromLoad){hold('처짐 검토용 사용하중과 지점조건 확인');return;}
 const L=spanM*1000,{widthMm:b,depthMm:h}=o;
 const {d,top,bottom}=s;
 const ec=o.ec??8500*numeric.cbrt(o.fc+4),n=200000/ec,ig=b*h**3/12;
 const mcr=.63*Math.sqrt(o.fc)*ig/(h/2)/1e6;
 const ca=(n-1)*top.area,ta=n*bottom.area;
 const c=(-(ca+ta)+Math.sqrt((ca+ta)**2+2*b*(ca*top.c+ta*d)))/b;
 const ic=b*c**3/3+ca*(c-top.c)**2+ta*(d-c)**2;
 const delta=m=>{
  const ie=m<=mcr?ig:Math.min(ig,ic+(ig-ic)*(mcr/m)**3);
  return 5*m*1e6*L**2/(48*ec*ie);
 };
 const md=fromLoad?deadKNm*spanM**2/8:data.dead[1];
 const ml=fromLoad?liveKNm*spanM**2/8:data.live[1];
 const fraction=(data?.sustainedLivePct??o.sustainedLivePct)/100;
 if(!natural(md,ml,fraction)||fraction>1||!positive(ec)||!fromLoad&&[data.dead,data.live].some(x=>x[0]||x[2])){
  hold('단순지지 부재의 지속하중·중앙 사용모멘트 확인');return;
 }
 const live=delta(md+ml)-delta(md);
 const lambda=2/(1+50*top.area/(b*d)),long=live+lambda*delta(md+fraction*ml);
 forces.deflection={live,long,mcr,crackedI:ic};
 for(const [k,name,v,limit] of [['live','활하중',live,360],['long','장기',long,240]]){
  compare('deflection.'+k,name+' 처짐',v,'mm');
  check('deflection.'+k,name+' 처짐',v,L/limit,'mm','단순지지·원표 처짐한계',r.model&&v<=L/limit?'REVIEW':null);
 }
 if(!fromLoad&&!r.model)serviceBands(r,md,ml,delta,mcr,ig,ic,fraction,lambda);
 if(fromLoad||a.spanM!==undefined)hold('단순지지 분포하중의 처짐. 연속성 및 시공 동바리 조건 확인');
}

function checkErection(r){
 const {item:o,actual:a,check,hold,forces,capacity}=r;
 if(a.erectionPositiveKNm===undefined&&a.erectionShearKN===undefined)return;
 const mid=o.stations.find(x=>x.name==='Middle')??o.stations[0];
 const h=o.pcDepthMm-(o.pcUpperHeightMm||0),p={...o,depthMm:h};
 const bottom=beamBars(p,mid).bars.filter(v=>v.face==='bottom');
 const q=evaluateKdsSection(section(p),bottom,material(o),{N:0,My:0,Mz:-1});
 const shear=Math.min(...o.stations.filter(s=>s.name!=='Middle'||o.stations.length===1).map(s=>{
  const {d}=beamBars(p,s),b=o.widthMm;
  const vc=.75/6*Math.sqrt(o.fc)*b*d/1000;
  const vs=.75*rebar(s.tie.bar).areaMm2*s.tie.legs*o.fys*d/s.tie.spacingMm/1000;
  return vc+Math.min(vs,.75*.2*(1-o.fc/250)*o.fc*b*d/1000);
 }));
 const moment=a.erectionPositiveKNm,vu=a.erectionShearKN;
 const note='상부 턱 제외·시공 중 완성 주근과 전단근 유효 가정';
 check('stage.M','시공 주체 휨',moment,q.capacity,'kN·m',note,'REVIEW');
 check('stage.V','시공 주체 전단',vu,shear,'kN',note,'REVIEW');
 Object.assign(forces,{erectionPositiveKNm:moment,erectionShearKN:vu});
 Object.assign(capacity,{erectionPositiveKNm:q.capacity,erectionShearKN:shear});
 hold('가설 지지·타설 순서 미확정. 하부 주체만의 시공 가정 검토');
 if(moment>q.capacity||vu>shear||q.status!=='OK')hold('가설 지지 없는 시공 가정의 단면 저항·인장변형률 재확인');
}
function ordinary(r){
 const {item:o,actual:a,compare,check,capacity,forces,hold}=r;
 const {widthMm:b}=o;
 requireInput(Array.isArray(o.stations)&&o.stations.length>0&&o.stations.length<=20,'보 위치별 상세 미확인');
 const out=[],caps=[];let center;
 const load=natural(a.deadKNm,a.liveKNm);
 for(const [i,s] of o.stations.entries()){
  const key='s'+i+'.';
  const x=beamBars(o,s),{d,bars}=x;
  const mid=s.name==='Middle',one=o.stations.length===1;
  if(mid||one)center=x;
  // An unsigned global shear maximum is checked against every specified zone
  // unless individual station forces have been supplied.
  const input=r.model?a.stations?.[i]??a:s.reference;
  const demand={negativeKNm:Math.abs(input?.negativeKNm??NaN),positiveKNm:input?.positiveKNm,shearKN:input?.shearKN};
  if(load&&(!positive(demand.positiveKNm)||!natural(demand.shearKN)))hold('골조 해석의 계수 부재력과 단면 위치 확인');
  const vals={name:s.name};
  for(const [k,name,sign,fk] of [['MNeg','상부',1,'negativeKNm'],['MPos','하부',-1,'positiveKNm']]){
   const q=evaluateKdsSection(section(o),bars,material(o),{N:0,My:0,Mz:sign});
   const cap=q.capacity;
   vals[fk]=cap;
   compare(key+k,s.name+' '+name+' 휨',cap,'kN·m');
   if(!r.model&&o.printed?.[key+k]){
    const alt=beamWorksheet({...o,top:{...s.top,centerMm:x.top.edge},bottom:{...s.bottom,centerMm:x.bottom.edge}},sign>0?'top':'bottom');
    const v=r.result.comparisons.find(z=>z.id===key+k);
    if(alt&&v){
     const value=alt.capacity,delta=value-v.printed;
     v.worksheet={value,delta,match:Math.abs(delta)<=.5*10**-v.digits+1e-9,method:alt.method,
      branch:alt.branch,residual:alt.residual,settingsConfirmed:false};
    }
   }
   if(q.reason)hold(s.name+' '+name+' '+q.reason);
   if(!r.model||a.stations||one||mid===(sign===-1)){
    check(key+k,s.name+' '+name+' 휨',demand[fk],cap,'kN·m','배근 단면 해석',q.reason?q.status:null);
    if(q.ductilityRequired&&natural(q.minimumTensionStrain))check(key+k+'.strain',s.name+' '+name+' 인장변형률',q.minStrain,q.minimumTensionStrain,'','단면 적합조건');
   }
  }
  const vc=.75/6*Math.sqrt(o.fc)*b*d/1000;
  requireInput(count(s.tie.legs)&&positive(s.tie.spacingMm),'보 전단근 가닥 및 간격 확인');
  const vs=.75*rebar(s.tie.bar).areaMm2*s.tie.legs*o.fys*d/s.tie.spacingMm/1000;
  const max=.75*.2*(1-o.fc/250)*o.fc*b*d/1000;
  vals.shearKN=vc+Math.min(vs,max);
  for(const [k,label,v] of [['Vc','콘크리트',vc],['Vs','전단근',vs],['Vn','전단강도',vc+vs]])compare(key+k,s.name+' '+label,v,'kN');
  check(key+'Vn',s.name+' 전단',demand.shearKN,vals.shearKN,'kN','전단 상한 포함');
  if(demand.shearKN>vc/2){
   const high=demand.shearKN-vc>.75/3*Math.sqrt(o.fc)*b*d/1000;
   check(key+'spacing',s.name+' 전단근 간격',s.tie.spacingMm,high?Math.min(d/4,300):Math.min(d/2,600),'mm','수직 전단근');
  }
  caps.push(vals);out.push({name:s.name,...demand});
 }
 const min=(xs,key)=>Math.min(...xs.map(x=>x[key]));
 capacity.stations=caps;forces.stations=out;
 for(const [k,filter] of [['positiveKNm',x=>x.name==='Middle'],['negativeKNm',x=>x.name!=='Middle'],['shearKN',()=>true]]){
  const rows=caps.filter(filter);
  capacity[k]=min(rows.length?rows:caps,k);
  const vals=out.map(x=>x[k]).filter(Number.isFinite);
  if(vals.length)forces[k]=Math.max(...vals);
 }
 if(r.model&&!a.stations&&o.stations.length>1)hold('중앙 정모멘트와 양단 부모멘트만 대응. 역전 및 위치별 부재력 필요');
 if(center)service(r,center);
 checkErection(r);
 hold('완성 단면은 개별 철근으로 해석. 등가 철근 옵션·타설을 포함한 단차면 전달 검토');
}

// Reproduce a proportional P–Mx–My strength ray for comparison with a table.
// The independent fixed-axial section check below is the governing evaluation.
function rayStrength(o,bars,P,mx,my,cap){
 const M=Math.hypot(mx,my);
 if(!(P>0))return;
 if(M<1e-9)return {p:cap,m:0,ratio:P/cap,rawP:cap,rawM:0};
 const law=kdsStressBlock(o.fc),mat=material(o),g=section(o);
 if(!law)return;
 const residual=(theta,c)=>{
  const x=sectionStressBlockResponse(g,bars,mat,law,theta,c);
  const a=(x.My*mx-x.Mz*my)/M;
  const projection=(x.Mz*mx+x.My*my)/M;
  const b=(projection*P+x.N*M)/Math.hypot(P,M);
  return {a,b,error:Math.hypot(a,b),projection,x};
 };
 const angle=numeric.atan2(my*g.H*g.H,-mx*g.B*g.B),diam=Math.max(g.B,g.H);
 for(const f of [.5,.25,.75,.1,1]){
  let theta=angle,c=f*diam;
  for(let j=0;j<24;j++){
   const s=residual(theta,c);
   if(s.error<1e-7&&s.projection>0&&s.x.N<0){
    const phi=kdsStrengthPhi(Math.max(...s.x.steel.map(z=>z.strain)),o.fy,mat.Es);
    const rawP=-s.x.N*phi,p=Math.min(rawP,cap);
    return {p,m:p*M/P,ratio:P/p,rawP,rawM:rawP*M/P};
   }
   const h=1e-7,u=residual(theta+h,c),v=residual(theta,c+h);
   const aa=(u.a-s.a)/h,ab=(v.a-s.a)/h,ba=(u.b-s.b)/h,bb=(v.b-s.b)/h,det=aa*bb-ab*ba;
   if(Math.abs(det)<1e-12)break;
   const dt=(s.a*bb-s.b*ab)/det,dc=(aa*s.b-ba*s.a)/det;
   let moved=false;
   for(let step=1;step>=1/1024;step/=2){
    const y=theta-step*dt,z=c-step*dc;
    if(z>1e-8&&z<diam*20&&residual(y,z).error<s.error){
     theta=y;c=z;moved=true;break;
    }
   }
   if(!moved)break;
  }
 }
}

function tied(r){
 const {item:o,actual:a,compare,check,forces,capacity,hold}=r;
 const {widthMm:b,depthMm:h,centerMm:ci,bars:barsIn,tie:t}=o;
 const {bar,rows,count:n}=barsIn??{},cols=(n-2*(rows-2))/2;
 requireInput(count(rows)&&count(cols)&&rows>=2&&cols>=2&&count(n)&&positive(ci,b-2*ci,h-2*ci,t?.spacingMm,t?.crossFy)&&
  Number.isInteger(t.crossX)&&Number.isInteger(t.crossY)&&natural(t.crossX,t.crossY),'기둥 주근·띠철근 배치 확인');
 const bars=[];
 for(const [i,y] of ordinates(rows,h-2*ci).entries())line(bars,'perimeter',bar,i===0||i===rows-1?cols:2,y,b-2*ci);
 const ag=b*h,as=n*rebar(bar).areaMm2,rho=as/ag;
 const axial=.8*.65*(.85*o.fc*(ag-as)+o.fy*as)/1000;
 const u=r.model?a:o.reference;
 requireInput([u?.compressionKN,u?.mxKNm,u?.myKNm].every(Number.isFinite),'동시 조합의 축력 및 두 축 모멘트 확인');
 const {compressionKN:P,mxKNm:mx,myKNm:my}=u;
 const q=createKdsSectionEvaluator({})(section(o),bars,material(o),{N:-P,My:my,Mz:mx},a.strainAudit);
 const m=Math.hypot(mx,my);
 Object.assign(forces,{compressionKN:P,mxKNm:mx,myKNm:my});
 Object.assign(capacity,{compressionKN:axial,steelRatio:rho,interaction:q.ratio,axialAtKN:P});
 check('rho.min','주근 최소비',.01,rho,'','원표 기둥 철근비');
 check('rho.max','주근 최대비',rho,.08,'','원표 기둥 철근비');
 if(P>0)check('axial','기둥 압축 상한',P,axial,'kN','띠철근 단면');
 if(m>1e-9&&P<=axial){
  capacity.momentKNm=q.capacity;
  const failed=q.reason==='MINIMUM_TENSION_STRAIN_NOT_SATISFIED';
  check('pm','동시 축력·이축 휨',m,q.capacity,'kN·m','고정 축력의 이축 평형',failed?undefined:q.status);
  if(failed){
   const {minStrain:demand,minimumTensionStrain:available}=q;
   // Zero or compression at the extreme bar is a strain failure with
   // no finite utilization, not missing input and not an interaction failure.
   r.result.checks.push({id:'minStrain',label:'기둥 최소 인장변형률',demand,capacity:available,unit:'',
    ratio:available>0?demand/available:null,status:'NG',scope:q.strainRule});
  }
 }else if(P<0)check('tension','기둥 축인장',-P,q.capacity,'kN','중심 인장');
 if(q.reason)hold('단면 해석 '+q.reason);
 if(!r.model){
  const ray=rayStrength(o,bars,P,mx,my,axial);
  if(ray){
   compare('pStrength','비례하중 압축강도',ray.p,'kN');
   compare('mStrength','비례하중 휨강도',ray.m,'kN·m');
   compare('pmRatio','비례하중 이용률',ray.ratio,'');
   capacity.proportional=ray;
  }else hold('비례하중 평형 재검토');
  if(o.worksheetCurve){
   const v=plottedCurve(o.worksheetCurve,section(o),bars,material(o),P,mx,my,axial);
   if(v){
    capacity.worksheetCurve=v;
    attachWorksheetCurve(r.result.comparisons,v);
   }else hold('원도 상관곡선 격자 또는 교점 확인');
  }
 }
 for(const x of ['X','Y']){
  const high=x==='X',sectionDepth=high?h:b,d=(high?b:h)-ci;
  const k=high?o.kx:o.ky,cm=high?o.cmx:o.cmy;
  const klr=k*r.result.loads.spanM*1000/(.3*sectionDepth);
  if (!r.model) {
   const halfPitch=(high?b:h)-2*ci;
   const cb=Math.min(ci,halfPitch/(2*((high?cols:rows)-1)));
   compare('endC'+x,x+' 단부 주근 피복·간격 c',cb,'mm');
   // The same continuous cage is printed a second time at mid-height.
   compare('midC'+x,x+' 중앙 주근 피복·간격 c',cb,'mm');
  }
  const threshold=v=>Math.min(40,34-12*(v-.6)/.4),limit=threshold(cm);
  compare('rho'+x,x+' 주근비',rho,'');
  compare('klr'+x,x+' 세장비',klr,'');compare('limit'+x,x+' 세장비 경계',limit,'');
  const restraint=roundedInput(r,'K'+x,k,'');
  if(restraint)resolution(r,'klr'+x,[restraint],restraint.band.map(v=>v*r.result.loads.spanM*1000/(.3*sectionDepth)));
  const input=roundedInput(r,'Cm'+x,cm,'');
  if(input)resolution(r,'limit'+x,[input],input.band.map(threshold));
  check('klr'+x,x+' 세장효과 생략 경계',klr,limit,'','횡지지·원표 모멘트비',r.model||klr>limit?'REVIEW':null);
  if(klr>limit)hold(x+'방향 세장효과 확대 또는 2차해석 필요');
  const v=u['shear'+x+'KN']??u.shearKN,compression=u['compression'+x+'KN']??P;
  if(u['shear'+x+'KN']===undefined&&natural(v))hold('전단 포락값을 양축에 적용. 동시 조합 재확인');
  if(u['compression'+x+'KN']===undefined)hold('전단과 동시인 축력을 주조합 압축력으로 가정');
  const bd=sectionDepth*d/1000;
  const vc=compression<0?0:.75/6*Math.sqrt(o.fc)*(1+compression*1000/(14*ag))*bd;
  const vf=2*rebar(t.bar).areaMm2*o.fys+t['cross'+x]*rebar(t.crossBar).areaMm2*t.crossFy;
  const vs=.75*vf*d/t.spacingMm/1000;
  const vmax=vc+.75*.2*(1-o.fc/250)*o.fc*bd;
  const vn=Math.min(vc+vs,vmax);
  for(const [key,title,value] of [['Vc','콘크리트',vc],['Vs','전단근',vs],['Vn','전단강도',vn],['Vnmax','전단상한',vmax]])compare(key+x,x+' '+title,value,'kN');
  // Only propagate a printed concurrent compressive force. Both the
  // upper bound and the uncapped resistance have the same axial slope.
  const pu=roundedInput(r,'Pu'+x,u['compression'+x+'KN'],'kN');
  if(pu)for(const [key,v0] of [['Vc',vc],['Vn',vn],['Vnmax',vmax]])resolution(r,key+x,[pu],
    pu.band.map(p=>v0+.75/6*Math.sqrt(o.fc)*(p-compression)*1000/(14*ag)*bd));
  check('shear'+x,x+' 전단',v,vn,'kN','단부 띠철근과 교차철근 포함');
  if(compression<0)hold('축인장 시 콘크리트 전단 기여 제외');
  forces['shear'+x+'KN']=v;forces['compression'+x+'KN']=compression;
  capacity['shear'+x+'KN']=vn;
 }
 hold('기둥 횡지지·조합 일치·띠철근 구속 및 주각과 이음부 검토');
}
export function reviewConcrete(r){
 const {item:o}=r;
 requireInput(positive(o.fc,o.fy,o.fys)&&o.fc<=90&&o.fy<=600&&o.fys<=600,'비긴장재 적용 범위 확인');
 if(o.kind==='column')tied(r);
 else if(o.stations)ordinary(r);
 else r.hold('일람표 단면·물량만 산정. 제작·합성 상세와 위치별 소요력 미확인');
}
