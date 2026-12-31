import {count,natural,positive,requireInput,rebar} from './precastCommon.js';

const shearCap=f=>Math.min(.2*f,11,3.3+.08*f);
const asFlexure=(moment,b,d,fc,fy,phi)=>{
 const n=2*moment*1e6/(phi*b*d*d*.85*fc);
 return n>1?null:.85*fc/fy*(1-Math.sqrt(1-n))*b*d;
};
const plate=(momentNmm,o)=>Math.sqrt(4*momentNmm/(.9*o.plateFy*o.plateWidthMm));
function compareRows(r,entries){
 for(const [key,name,value,unit] of entries)r.compare(key,name,value,unit);
}

function corbel(r){
 const {item:o,actual:a,check,hold,forces,capacity}=r;
 const {widthMm:b,depthMm:h,coverMm,armMm:arm,friction:mu,fy,fc}=o;
 const d=h-coverMm,phi=.75;
 const v=r.model?a.erectionShearKN??a.shearKN:o.reference?.shearKN;
 requireInput(natural(v,coverMm)&&positive(fc,fy,arm,d,mu,o.plateWidthMm,o.plateDepthMm)&&count(o.main?.count)&&count(o.ties?.count),'받침판·코벨 치수 및 시공 전단력 확인');
 const T=Math.max(v*.2,(r.model?a:o.reference).tensionKN??0);
 const bearing=v*1000/(.65*.85*fc),plateArea=o.plateWidthMm*o.plateDepthMm;
 const strength=phi*shearCap(fc)*b*d/1000;
 const moment=(v*arm+T*coverMm)/1000;
 const an=T*1000/(phi*fy),af=moment*1e6/(phi*fy*.9*d),av=v*1000/(phi*mu*fy);
 const mainRequired=Math.max(.04*fc/fy*b*d,Math.max(af,2*av/3)+an);
 const tieRequired=.5*(mainRequired-an);
 const main=o.main.count*rebar(o.main.bar).areaMm2,tie=2*o.ties.count*rebar(o.ties.bar).areaMm2;
 Object.assign(forces,{erectionShearKN:v,tensionKN:T,momentKNm:moment});
 Object.assign(capacity,{shearKN:strength,bearingKN:.65*.85*fc*plateArea/1000,main,tie,mainRequired,tieRequired});
 compareRows(r,[['ad','전단경간비',arm/d,''],['plateRequired','필요 지압면적',bearing,'㎟'],['plate','판 면적',plateArea,'㎟'],
  ['strength','콘크리트 전단상한',strength,'kN'],['mainRequired','소요 주근',mainRequired,'㎟'],['tieRequired','소요 폐쇄띠',tieRequired,'㎟'],
  ['main','배치 주근',main,'㎟'],['tie','배치 폐쇄띠',tie,'㎟']]);
 const outside=arm>d||T>v;
 if(outside)hold('전단경간 또는 수평인장력 원표 적용범위 밖');
 for(const [key,label,need,cap,unit] of [['bearing','지압 면적',bearing,plateArea,'㎟'],['shear','전단 상한',v,strength,'kN'],
  ['main','주 인장근',mainRequired,main,'㎟'],['tie','폐쇄 띠철근',tieRequired,tie,'㎟']]){
  check(key,label,need,cap,unit,'코벨 원표 단면',outside&&need<=cap?'REVIEW':null);
 }
 hold('코벨 인장력 전달·정착과 받침 유효폭 확인');
}

function anchor(r){
 const {item:o,actual:a,check,hold,forces,capacity}=r;
 requireInput(count(o.anchorCount)&&count(o.barCount)&&positive(o.stressMPa,o.anchorFy,o.plateFy,o.plateWidthMm,
  o.plateThicknessMm,o.leverMm,o.factor,o.fy),'주각 앵커·강판·편심 검토 입력 확인');
 const uplift=Math.max(o.stressMPa*o.widthMm*o.depthMm/1000,a.upliftKN??0);
 const T=uplift/o.anchorCount,Tu=T*o.factor,M=Tu*o.leverMm;
 const req=plate(M*1000,o),barArea=rebar(o.bar).areaMm2,barT=barArea*o.fy/1000;
 const dowel=uplift*1000/o.anchorFy;
 Object.assign(forces,{upliftKN:uplift,perAnchorKN:T,perBarKN:uplift/o.barCount,factoredKN:Tu,momentKNm:M/1000});
 Object.assign(capacity,{requiredMm:req,plateMm:o.plateThicknessMm,dowelMm2:dowel,perBarKN:barT});
 compareRows(r,[['detailT','상세도 개별 인발',T,'kN'],['uplift','총 인발',uplift,'kN'],['perAnchor','앵커당 인발',T,'kN'],['dowel','소요 다우얼',dowel,'㎟'],
  ['barArea','개별 주각 철근',barArea,'㎟'],['barT','철근 항복력',barT,'kN'],['factored','계수 인발',Tu,'kN'],['plateM','앵커 편심모멘트',M,'kN·mm'],['plateT','소요 강판 두께',req,'mm']]);
 check('steelT','주각 철근 인발',uplift/o.barCount,barT,'kN','배치 수량의 명목 항복력');
 check('plate','편심 인발판 두께',req,o.plateThicknessMm,'mm',o.sensitivity?'편심·하중계수 민감도':'판 소성강도',o.sensitivity?'REVIEW':null);
 if(req>o.plateThicknessMm)hold('편심 인발판 두께 부족. 실제 작용점과 판 지지조건 확인');
 if(positive(o.plateMomentKNm)&&!r.model){
  const t=plate(o.plateMomentKNm*1e6,o);
  compareRows(r,[['barPlateT','주각 철근 지지판 두께',t,'mm']]);
  check('barPlate','주각 철근 지지판 두께',t,o.plateThicknessMm,'mm','별도 해석 모멘트 입력');
 }
 if(positive(o.effectiveAnchorMm2))check('dowel','다우얼 유효면적',dowel,o.anchorCount*o.effectiveAnchorMm2,'㎟','앵커 인증단면');
 else hold('앵커 유효단면과 모재 파괴·부착 검토 미확인');
}

function shim(r){
 const {item:o,actual:a,check,hold,forces,capacity}=r;
 const {widthMm:b,depthMm:h,bracketWidthMm:w}=o;
 const len=(a.spanM??o.spanM)*1000-o.beamDepthMm;
 requireInput(count(o.plateCount)&&positive(len,w,o.bracketHeightMm,o.unitWeight,o.fc,o.plateWidthMm,o.plateDepthMm,o.deadFactor,o.areaFactor)&&o.areaFactor<=2,'조립판 유효면적 및 기둥 길이 확인');
 const volume=(b*h*len+((b+2*w)*(h+2*w)-b*h)*o.bracketHeightMm)/1e9;
 const weight=volume*o.unitWeight,axial=a.compressionKN??weight*o.deadFactor;
 const bearing=.65*.85*o.fc*o.plateWidthMm*o.plateDepthMm*o.plateCount*o.areaFactor/1000;
 Object.assign(forces,{weightKN:weight,compressionKN:axial});capacity.bearingKN=bearing;
 compareRows(r,[['weight','주체와 브래킷 자중',weight,'kN'],['axial','시공 압축력',axial,'kN'],['bearing','지압 상한',bearing,'kN']]);
 check('shim','설치용 조립판 지압',axial,bearing,'kN','브래킷 외곽·지압면 확대 가정');
 hold('지지 면적 확대계수와 편심·판별 반력 확인');
}

function panel(r){
 const {item:o,actual:a,check,hold,forces,capacity}=r;
 const {widthMm:b,depthMm:h,centerMm:ci,klMm:kl}=o;
 const {count:n,bar,rows}=o.bars??{},cols=(n-rows*2+4)/2;
 const x=b/2-ci,y=h/2-ci;
 requireInput(count(n)&&count(rows)&&count(cols)&&cols>1&&rows>1&&positive(x,y,kl,o.Es,o.fy,o.unitWeight,o.deadFactor,o.spanM),'개방 패널존 주근·좌굴길이 확인');
 const z=(edge,num,side)=>2*edge*((num*(num+1))/(3*(num-1))+side-2);
 const zxx=z(y,rows,cols),zyy=z(x,cols,rows);
 const weight=b*h/1e6*(a.spanM??o.spanM)*o.unitWeight,axial=weight*o.deadFactor;
 const sl=(o.bucklingDiameterMm??bar)/4,lambda=kl/sl;
 const Fe=Math.PI**2*o.Es/lambda**2,q=o.fy/Fe;
 const fcr=q<=2.25?.658**q*o.fy:.877*Fe;
 const cap=.9*Math.round(rebar(bar).areaMm2)*fcr/1000;
 compareRows(r,[['weight','상부기둥 자중',weight,'kN'],['axial','계수 자중',axial,'kN'],
  ['zyy','주근군 Y 단면계수',zyy,'개·mm'],['zxx','주근군 X 단면계수',zxx,'개·mm'],['radius','회전반경',sl,'mm'],
  ['slenderness','세장비',lambda,''],['elastic','탄성좌굴응력',Fe,'MPa'],['fcr','좌굴응력',fcr,'MPa'],['barP','주근당 압축',cap,'kN']]);
 const cases=r.model?[a]:o.cases;
 requireInput(Array.isArray(cases)&&cases.length&&cases.length<=100,'개방부 시공 압축 조합 필요');
 forces.caseKN=cases.map((v,i)=>{
  const P=v.compressionKN;
  requireInput(natural(P),'개방부 기둥 자중 제외 축력 확인');
  const mx=v.mxKNm??P*(v.eyMm??0)/1000,my=v.myKNm??P*(v.exMm??0)/1000;
  const perBar=(axial+P)/n+1000*(Math.abs(mx)/zxx+Math.abs(my)/zyy);
  r.compare('case'+i,'개방부 '+(i+1)+' 조합',perBar,'kN');
  return perBar;
 });
 capacity.barKN=cap;
 check('slender','임시 무지지 세장비',lambda,200,'','원표 주근 모델');
 check('panel','개별 주근 좌굴',Math.max(...forces.caseKN),cap,'kN','상부기둥 자중과 편심 반력');
 hold('개방부 무지지 길이·단부조건과 주근군 하중분배 확인');
}

function ramp(r){
 const {item:o,actual:a,check,forces,capacity,hold}=r;
 const {spanM:L,deadKPa:dead,liveKPa:live}=r.result.loads;
 const wu=dead*o.factors.dead+live*o.factors.live;
 const mm=a.positiveKNm??wu*L*L/8,neg=Math.abs(a.negativeKNm??wu*L*L/24);
 const b=o.widthMm,h=o.depthMm,d=h-o.coverMm-(o.effectiveBarMm??11)/2;
 requireInput(positive(o.fc,o.fy,b,h,d,L)&&natural(dead,live),'램프 단위 폭 설계 조건 확인');
 const th=L*1000/20,adjusted=th*(.43+o.largeFy/700);
 const shear=a.shearKN??wu*L/2,vc=.75/6*Math.sqrt(o.fc)*b*d/1000;
 const min=.0016*b*h;
 const need=m=>asFlexure(m,b,d,o.fc,o.fy,.85);
 Object.assign(forces,{positiveKNm:mm,negativeKNm:neg,shearKN:shear,pressure:wu});
 Object.assign(capacity,{shearKN:vc,requiredMm2:Math.max(min,need(mm)??0,need(neg)??0)});
 compareRows(r,[['pressure','계수하중',wu,'kN/㎡'],['thickness','기준두께',th,'mm'],['adjusted','보정두께',adjusted,'mm'],
  ['negative','단부 부모멘트',neg,'kN·m/m'],['positive','중앙 정모멘트',mm,'kN·m/m'],
  ['negRequired','단부 철근',need(neg),'㎟/m'],['posRequired','중앙 철근',need(mm),'㎟/m'],
  ['minSteel','최소 철근',min,'㎟/m'],['shear','단부 전단',shear,'kN/m'],['vc','전단 저항',vc,'kN/m']]);
 check('thickness','램프 두께',adjusted,h,'mm','단순지지 판대');
 check('shear','램프 전단',shear,vc,'kN/m','단위 폭 판대');
 if(!positive(need(mm)))hold('중앙 철근 산정 범위 확인');
 hold('유효 깊이와 실제 최소배근 및 램프 지지 상세 확인');
}

// Keep signed worksheet residuals for auditing only. A negative algebraic
// shortfall cannot establish anchorage or minimum reinforcement compliance.
function ledge(r){
 const {item:o,actual:a,check,hold,forces,capacity}=r;
 const {widthMm:b,dapDepthMm:h,dapLengthMm:l,ledgeDepthMm:H,ledgeLengthMm:L,
  centerMm:cc,toppingMm:t,fc,castFc:fr,fy,bearingWidthMm:w,armMm:arm,ledgeArmMm:arm2}=o;
 const phi=.75,d=h-cc,D=H-cc,b2=o.effectiveWidthMm;
 // In a triangular bearing distribution the ledger reaction is two
 // thirds of the projection from the web. Width spreads at 2:1 per side.
 // The sheet prints arm and width in whole mm but carries both unrounded.
 const axis=o.triangularSpread?2*L/3+o.sideMm+o.bars.hanger.bar/2:arm2;
 const width=o.triangularSpread?b+4*axis:b2;
 const target=r.model?a:o.reference;
 const v=target?.shearKN,construction=target?.erectionShearKN;
 requireInput(positive(d-t,D,l-20,L,cc,t-60,fc,fr,fy,w,arm,axis,width,o.hangerFactor,o.friction)&&w<=b,'단차·턱 깊이, 지압폭·작용점·철근 중심 확인');
 const work=phi*shearCap(fc)*b*(d-t)/1000;
 capacity.erectionShearKN=work;
 r.compare('work','시공 단차 전단상한',work,'kN');
 check('work','시공 단차 전단',construction,work,'kN','덧침 제외 단면',construction<=work?'REVIEW':null);
 if(natural(construction))forces.erectionShearKN=construction;
 hold('시공 상한식·보강근 정착 및 단차 모서리 상세 확인');
 if(!natural(v)){hold('완성 반력 미제공');return;}
 const v1=phi*b*(fc*(d-t)+fr*t)*.2/1000;
 const v2=phi*b*11*d/1000;
 const v3=phi*b*((3.3+.08*fc)*(d-t)+(3.3+.08*fr)*t)/1000;
 const vn=Math.min(v1,v2,v3),bearing=v*1000/(.65*.85*fc);
 const moment=v*(arm+.2*cc)/1000;
 const an=.2*v*1000/(phi*fy),af=asFlexure(moment,b,d,fc,fy,phi);
 const vf=v*1000/(phi*fy*o.friction);
 const area=.04*fc/fy*b*d;
 const shearConcrete=b/6*(Math.sqrt(fc)*(d-t)+Math.sqrt(fr)*t);
 const residual=(v*1000/phi-shearConcrete)/(2*fy);
 const toppingV=phi/6*Math.sqrt(fr)*b*(t-60)/1000;
 const post=v-toppingV,rounded=Math.round(post);
 const beta=L/b,perimeter=2*l+b+2*D;
 const punch=phi*Math.sqrt(fc)*perimeter*D/6000*Math.min(1+2/beta,1+30*D/(2*perimeter),2);
 // Display worksheet rho to five decimals before multiplying by b*d.
 // Retain full precision for the selected bars and every demand check.
 const trialSteel=(A,B,d)=>A===null?null:Number((A/(B*d)).toFixed(5))*B*d;
 const ledger=(V,trial=false)=>{
  const mu=V*(axis+.2*cc)/1000;
  const raw=asFlexure(mu,width,D,fc,fy,phi);
  const a1=trial?trialSteel(raw,width,D):raw;
  return {mu,ledge:a1===null?null:a1+.2*V*1000/(phi*fy),hanger:V*1000*o.hangerFactor/(phi*fy)};
 };
 const full=ledger(Math.max(0,post)),shown=ledger(rounded,true);
 requireInput(af!==null&&full.ledge!==null&&shown.ledge!==null,'단차·턱의 휨 압축블록 한계 초과');
 const sheetAf=trialSteel(af,b,d);
 shown.as=Math.max(area,an+Math.max(sheetAf,2*vf/3));
 shown.ah=Math.max(sheetAf/2,vf/3);
 const d1=o.girderWidthMm-L-o.sideMm-rebar(o.bars.hanger.bar).diameterMm/2;
 const ecc=o.girderWidthMm/2+L/6;
 const req={as:Math.max(area,an+Math.max(af,2*vf/3)),ah:Math.max(af/2,vf/3),ash:v*1000/(phi*fy),
  av:residual,hanger:full.hanger,ledge:full.ledge,along:1.42/fy*L*D};
 const names={as:'인장',ah:'수평',ash:'모서리',av:'사인장',hanger:'턱 연결',ledge:'턱 횡방향',along:'턱 종방향'};
 const installed={};
 for(const [key,value] of Object.entries(req)){
  const steel=o.bars[key];
  requireInput(count(steel?.legs)&&count(steel?.count),'단차 철근 상세 확인');
  const product=rebar(steel.bar);
  installed[key]=steel.legs*steel.count*product.areaMm2;
  const text=names[key];
  r.compare('area.'+key,text+' 배치',steel.legs*steel.count*Math.round(product.areaMm2),'㎟');
  r.compare('req.'+key,text+' 소요',shown[key]??value,'㎟');
  check('area.'+key,text+' 철근',Math.max(0,value),installed[key],'㎟','유효 단면·반력 기준',value<=0?'REVIEW':null);
 }
 const diagonal=phi*((installed.av+installed.ah)*fy+shearConcrete)/1000;
 const tableArea=k=>o.bars[k].legs*o.bars[k].count*Math.round(rebar(o.bars[k].bar).areaMm2);
 compareRows(r,[['bearing','지압면적',bearing,'㎟'],['bearingLength','받침 길이',bearing/w,'mm'],
  ['ad','전단경간비',arm/d,''],['vn','단차 전단',vn,'kN'],['moment','단차 휨',moment,'kN·m'],['asMin','최소 인장근',area,'㎟'],
  ['post','덧침 제외 잔여력',post,'kN'],['punch','턱 뚫림',punch,'kN'],['toppingV','덧침 전단',toppingV,'kN'],
  ['ledgeM','원표 정수 반력 사용 턱 휨',shown.mu,'kN·m'],['d1','유효 폭',d1,'mm'],['ecc','편심',ecc,'mm'],
  ['diag','사인장 저항',phi*((tableArea('av')+tableArea('ah'))*fy+shearConcrete)/1000,'kN']]);
 check('ad','단차 전단경간',arm,d,'mm','원표 적용한계',arm>d?'REVIEW':null);
 check('plate','단차 지압 길이',bearing/w,l-20,'mm','받침 길이 여유');
 check('shear','단차 전단',v,vn,'kN','PC부·덧침 분리');
 check('diagonal','단차 사인장',v,diagonal,'kN','실 배치 철근 면적');
 check('punch','턱 뚫림',Math.max(0,post),punch,'kN','덧침 제외 반력',post<=0?'REVIEW':null);
 if(post<=0||residual<=0)hold('음의 잔여력·철근량은 원표 비교용. 최소철근·정착 확인 전 적합 판정 보류');
 if(l!==L)hold('내민 길이와 단차 길이의 차이 및 뚫림 둘레 확인');
 Object.assign(forces,{shearKN:v,momentKNm:moment,ledgeMomentKNm:full.mu,residualKN:post,rawDiagonalMm2:residual});
 Object.assign(capacity,{shearKN:vn,punchKN:punch,diagonalKN:diagonal,ledgeArmMm:axis,effectiveWidthMm:width,barsMm2:installed,
  requiredMm2:Object.fromEntries(Object.entries(req).map(([k,v])=>[k,Math.max(0,v)]))});
}

const detail={corbel,anchor,shim,panel,ramp,ledge};
export function connectionLoads(o,a){
 const support=o.method;
 requireInput(Object.hasOwn(detail,support)&&positive(o.widthMm,o.depthMm),'접합 검토 치수 확인');
 if(support==='ramp')return {support,spanM:a.spanM??o.spanM,deadKPa:a.deadKPa??o.load.dead,liveKPa:a.liveKPa??o.load.live};
 return {support};
}
export function reviewConnection(r){detail[r.item.method](r);}
