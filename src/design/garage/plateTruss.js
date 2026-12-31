import * as numeric from './numeric.js';
import {roundedInput,resolution} from './precastResolution.js';
import {positive,natural,requireInput} from './precastCommon.js';
import {barLayer,cracked,shear,minArea,force,resistance,continuity,flexure} from './plateCommon.js';

const wireA=d=>d===13?126.7:Math.round(Math.PI*d*d/4*10)/10;
const roundUp=x=>Math.ceil(x-1e-9);
const ecFor=fc=>8500*numeric.cbrt(fc+4);

function construction(r,A,B){
 const {item:o,result:{loads:l},compare,check,forces,capacity}=r;
 const {pitchMm:p,trussPitchMm:pitch,topWireMm:t,bottomWireMm:b,latticeMm:d,deckHeightMm:h,
  wireFy:fy,impact,camberDivisor:div}=o;
 const {clearM:L,selfKPa:g,sheetKPa:sheet,workingKPa:work}=l;
 const z=(o.pcZone?o.depthMm-o.topCoverMm:h)-o.bottomCoverMm-(t+b)/2;
 requireInput(positive(h,t,b,p,pitch,d,fy,z,work)&&natural(impact,div)&&h<=o.depthMm,'트러스 높이·현재·피치·캠버 확인');
 const q=g+work+(g-sheet)*impact,service=g+work,es=210000;
 const M=force(r,'erectionPositiveKNm',q*L*L/8),V=force(r,'erectionShearKN',q*L/2);
 const slender=4*p/t,crit=Math.PI*Math.sqrt(es/(.6*fy));
 const safety=x=>x<=crit?1.5+2/3*(x/crit)**2:13/6;
 const allow=x=>fy*(x<=crit?(1-.4*(x/crit)**2)/safety(x):.277*(crit/x)**2);
 const inertia=(Math.PI/64*(t**4+b**4)+A*B/(A+B)*z*z)*1000/pitch;
 const y=z*B/(A+B),top=M*1e6*y/inertia,bottom=M*1e6*(z-y)/inertia;
 const len=Math.hypot(z,p/2),theta=numeric.atan2(z,p/2),lk=o.latticeBucklingMm??len;
 requireInput(positive(lk),'래티스 유효길이 확인');
 if(!o.latticeBucklingMm)r.hold('래티스 좌굴길이 미제공. 평면 대각재 길이 가정 및 설치 상세 확인');
 const latSlender=4*lk/d,nc=V*pitch/numeric.sin(theta),lat=nc/(2*wireA(d));
 const pour=5*service*(1000*L)**4/(384*es*inertia);
 const camber=div?(o.pcZone?L*1000/div:roundUp(L*1000/div)):0,net=pour-camber;
 compare('clear','순경간',L,'m');compare('wet','시공 검토 하중',q,'kPa');
 compare('mc','시공 휨',M,'kN·m/m');compare('vc','시공 전단',V,'kN/m');
 compare('slender','상현재 세장비',slender,'');compare('boundary','한계 세장비',crit,'');compare('safety','상현재 안전율',safety(slender),'');
 compare('lattice','래티스 투영 길이',len,'mm');compare('theta','래티스 각도',theta,'rad');
 compare('slenderLat','래티스 세장비',latSlender,'');compare('safetyLat','래티스 안전율',safety(latSlender),'');
 compare('forceLat','래티스 2가닥 축력',nc/100,'100 N');
 for(const [key,title,stress,base] of [['Top','상현재',top,allow(slender)],['Bottom','하현재',bottom,o.wireTensionMPa],['Lat','래티스',lat,allow(latSlender)]]){
  requireInput(positive(base),'데크 철선의 허용응력 확인');
  compare('allow'+key,title+' 허용응력',base,'MPa');compare('stress'+key,title+' 응력',stress,'MPa');
  compare('ratio'+key,title+' 단기계수 전 응력비',stress/base,'');
  compare('zone'+(key==='Lat'?'Lattice':key),title+' 시공 이용률',stress/(1.5*base)*100,'%');
  check('pour'+key,title+' 시공응력',stress,1.5*base,'MPa','construction');
 }
 // Optional worksheet projection. Recover the unrounded diagonal only
 // when all three reported lengths agree as printed. This is never
 // substituted for the specified buckling length in the stress check.
 const k=roundedInput(r,'Lk',o.latticeBucklingMm,'mm');
 if(k&&!o.pcZone){
  const rows=r.result.comparisons,lk1=Math.hypot(h,len/2),projected=lk1*z/h;
  const ref=roundedInput(r,'Lk1',o.worksheetLk1Mm,'mm');
  const agrees=(x,a)=>a&&x>=a.band[0]&&x<=a.band[1];
  if(rows.some(v=>v.id==='lattice'&&v.match)&&agrees(lk1,ref)&&agrees(projected,k)){
   const x=4*projected/d,fc=allow(x);
   for(const [id,value] of [['slenderLat',x],['allowLat',fc],['ratioLat',lat/fc]]){
    const v=rows.find(q=>q.id===id);
    if(!v||!Number.isFinite(value))continue;
    const delta=value-v.printed;
    v.worksheet={value,delta,match:Math.abs(delta)<=.5*10**-v.digits+1e-9,
     method:'worksheet-lattice-projection',settingsConfirmed:false,lk1,projected};
   }
  }
  const band=k.band.map(x=>4*x/d);
  resolution(r,'slenderLat',[k],band);
  // Do not propagate through the small jump at the elastic boundary.
  if(band[1]<=crit||band[0]>crit){
   resolution(r,'allowLat',[k],band.map(allow));
   resolution(r,'ratioLat',[k],band.map(x=>lat/allow(x)));
  }
 }
 compare('pour','캠버 전 시공처짐',pour,'mm');compare('camber','캠버',camber,'mm');compare('net','캠버 후 시공처짐',net,'mm');
 compare('zoneGross','캠버 전 처짐비',pour*10,'%');compare('zoneCamber','캠버 후 처짐비',net*10,'%');
 check('net','캠버 후 하향 처짐',Math.max(0,net),10,'mm','construction');
 Object.assign(forces,{erectionPositiveKNm:M,erectionShearKN:V,pourMm:pour,camberMm:camber,residualMm:net});
 Object.assign(capacity,{trussImm4:inertia,topAllowableMPa:allow(slender)*1.5});
 if(net<0)r.hold('시공 캠버 잔여 솟음 및 마감 높이 확인');
}

function deflection(r,d,area,compression){
 const {item:o,result:{loads:l},check,compare}=r;
 const {clearM:L,deadKPa:D,liveKPa:W}=l;
 const t=o.depthMm,ec=ecFor(o.fc),lim=L*1000,ig=t**3/12;
 const mcr=.63*Math.sqrt(o.fc)*t*t/6000,na=200000/ec*area/1000;
 const c=Math.sqrt(na**2+2*na*d)-na,ic=c**3/3+na*(d-c)**2;
 function delta(q){
  const m=q*L*L/14;
  return .8*5/48*m*1000*lim**2/(ec*cracked(m,mcr,ig,ic));
 }
 const instant=delta(D+W)-delta(D),long=instant+2*delta(D+.5*W)/(1+50*compression/(1000*d));
 r.result.deflection={ig,ic,mcr,instant,long};
 for(const [key,name,x,div] of [['instant','즉시',instant,360],['long','장기',long,240]]){
  compare(key,name+' 처짐',x,'mm');compare(key+'Limit',name+' 처짐 한계',lim/div,'mm');
  compare('zone'+(div===360?'Instant':'Long'),name+' 처짐비',100*div*x/lim,'%');
  check(key,name+' 처짐',x,lim/div,'mm','service');
 }
 r.hold('사용 처짐은 유효단면·중앙부 1단 연속·지속활하중 50% 가정. 공급사 단계별 처짐 근거 확인');
}

export function trussDeck(r){
 const {item:o,result:{loads:l},compare,check}=r;
 const {fc,fy,depthMm:t,topCoverMm:ct,bottomCoverMm:cb,topWireMm:u,bottomWireMm:v,pitchMm:p,trussPitchMm:pitch}=o;
 const {clearM:L,deadKPa:D,liveKPa:W,wu,selfKPa:g}=l;
 requireInput(positive(ct,cb,p,pitch)&&o.wireFy===fy&&o.support==='end','트러스 배근 피복·현장근 및 철선 강도·외단 조건 확인');
 const A=wireA(u),B=2*wireA(v);
 construction(r,A,B);
 continuity(r);
 const top=barLayer(o.barTop),dist=barLayer(o.distribution),bot=barLayer(o.barBottom);
 const et=o.extraTop?barLayer(o.extraTop):null,eb=o.extraBottom?barLayer(o.extraBottom):null;
 const baseTop=Math.round(top.area*top.s/1000)*1000/top.s,baseBottom=B*1000/pitch;
 const areaT=top.area+(et?.area??0),areaB=baseBottom+(eb?.area??0);
 const dtop=t-ct-dist.db-Math.max(top.db,et?.db??0)/2,dbot=t-cb-Math.max(v,eb?.db??0)/2;
 requireInput(positive(dtop+dbot-t,dtop,dbot),'데크 상·하부 철근 위치 확인');
 const d1=t-ct-o.distribution.bar-o.barTop.bar/2,d2=t-cb-v/2;
 const wet=1.2*g,after=1.2*(D-g)+1.6*W,m1=wet*L**2/8,m2=after*L**2/14;
 const neg=force(r,'negativeKNm',wu*L**2/(o.continuity?.spanCount>=3?10:9)),pos=force(r,'positiveKNm',m1+m2);
 const v0=force(r,'shearKN',wu*L/2),trialV=Math.max(0,v0-wu*(t-ct)/1000);
 // Non-shored wet concrete on the simple truss, followed by continuous
 // action at the first interior support for post-cure loading.
 const shearDemand=force(r,'shearKN',Math.max(0,(wet+1.15*after)*L/2-wu*dtop/1000));
 const dShear=t-ct-o.distribution.bar-u/2;
 compare('wu','계수하중',wu,'kPa');compare('sus','지속하중',D+.5*W,'kPa');compare('w1','경화 후 추가분',after,'kPa');compare('w2','타설시 분담',wet,'kPa');
 for(const [key,name,value] of [['m1','타설분',m1],['m2','경화 후 추가분',m2],['neg','연속단',neg],['pos','중앙부',pos]]){
  compare(key,name+' 휨',value,'kN·m/m');
 }
 compare('shear','지점 전단',v0,'kN/m');compare('critical','위험단면 전단',trialV,'kN/m');compare('vcap','상현재 기준 전단강도',shear(fc,dShear),'kN/m');
 r.forces.shearKN=shearDemand;r.capacity.shearKN=shear(fc,dtop);
 check('shear','연결근 깊이 기준 전단',shearDemand,shear(fc,dtop),'kN/m','strength');
 for(const [key,title,d,area] of [['pos','하현재',d2,baseBottom],['neg','상부 연결근',d1,baseTop]]){
  const {mn}=resistance(area,fc,fy,d);
  compare(key+'D',title+' 기준 유효깊이',d,'mm');compare(key+'A',title+' 압축블록',area*fy/(.85*fc*1000),'mm');
  compare(key+'Steel',title+' 기본량',area,'mm²/m');compare(key+'Capacity',title+' 기본강도',mn,'kN·m/m');
  if(key==='neg'){
   const excess=Math.max(0,neg-mn);
   // The sheet sizes the incremental steel from an initial 7d/8 arm,
   // then carries one compression-depth update into the suggested pitch.
   const trialAs=excess*1e6/(.85*fy*.875*d);
   const arm=d-trialAs*fy/(2*.85*fc*1000);
   const areaReq=arm>0?excess*1e6/(.85*fy*arm):null;
   compare('suppM','기본근 초과 모멘트',excess,'kN·m/m');compare('suppAs','독립 증분 산정량',areaReq,'mm²/m');
   compare('suppSpacing','독립 증분 간격',areaReq?top.area*top.s/areaReq:null,'mm');
  }
 }
 // Recompute with total reinforcement and one common compression block.
 // Adding the capacities of two separately designed bars overstates it.
 flexure(r,'상부 연결·보강근 합산 휨','negative',neg,areaT,fy,dtop);
 flexure(r,'하현재·보강근 합산 휨','positive',pos,areaB,fy,dbot);
 const min=minArea(t,fy);
 compare('minAs','배력근 소요',min,'mm²/m');compare('distSpacing','배력근 소요 간격',dist.area*dist.s/min,'mm');
 for(const [key,title,area] of [['top','상부',areaT],['bottom','하부',areaB],['distribution','배력',dist.area]])check(key,title+' 최소 철근',min,area,'mm²/m','detail');
 check('spacing','상부 배력근 간격',dist.s,Math.min(450,5*t),'mm','detail');
 const ld=(db,s=top.s)=>Math.max(300,.9*db*fy*(db<=19.1?.8:1)/(Math.sqrt(fc)*Math.min(2.5,Math.min(ct+dist.db+db/2,s/2)/db)));
 compare('ld','호칭경 정착길이',roundUp(ld(o.barTop.bar)),'mm');compare('lap','호칭경 B급 이음',roundUp(1.3*ld(o.barTop.bar)),'mm');
 const detail=o.detailing;
 if(detail){
  check('ld','연결근 직선정착',ld(top.db),detail.development,'mm','detail');
  check('lap','연결근 B급 이음 가정',1.3*ld(top.db),detail.lap,'mm','detail','REVIEW');
  if(detail.lap<1.3*ld(top.db))r.hold('일람표 이음길이는 원표 B급 가정보다 짧음. A급 적용조건 또는 이음 연장 확인');
 }
 if(et&&o.extraDetailing){
  const extra=ld(et.db,et.s);
  check('extraLd','추가근 직선정착',extra,o.extraDetailing.development,'mm','detail');
  check('extraLap','추가근 B급 이음',1.3*extra,o.extraDetailing.lap,'mm','detail');
 }
 r.capacity.lowerConnectionArea=bot.area;
 const wire=A*1000/pitch;
 compare('zoneNeg','상현재 이용률',100*neg/resistance(wire,fc,fy,t-ct-u/2).mn,'%');
 compare('zonePos','하현재 이용률',100*pos/resistance(baseBottom,fc,fy,d2).mn,'%');
 compare('zoneShear','위험단면 전단비',100*trialV/shear(fc,dShear),'%');
 deflection(r,dbot,areaB,wire);
 r.hold('래티스 접합·연결근 정착·하부이음 및 시공 중 받침 확인');
}
