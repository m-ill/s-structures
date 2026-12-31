import * as numeric from './numeric.js';
import {tensionControlLimit} from '../rc/kdsStrain.js';
import {positive,natural,requireInput} from './precastCommon.js';
import {barLayer,cracked,force,rectangle,resistance,minArea,continuity} from './plateCommon.js';

const rnd=(x,n=1)=>Math.round((x+1e-12)*10**n)/10**n;

function falsework(r,width){
 const {item:o,result:{loads:l},compare,check,forces}=r;
 const {fy,es,i,zTop,zBottom,webArea,omegaV,cv}=o.profile??{};
 const x=(l.clearM-o.shoreGapMm/1000)/2;
 requireInput(o.supportRows===2&&positive(o.shoreGapMm,x,fy,es,i,zTop,zBottom,webArea,omegaV,cv,l.workingKPa)&&cv<=1,
  '중앙 동바리 2열·강판 단면·강도·전단계수 확인');
 const q=l.selfKPa+l.workingKPa,w=q*width,z=Math.min(zTop,zBottom);
 // The supplier calculation rounds the strip load before bending and
 // shear. Keep this convention in the comparison. Checks use full w.
 const W=rnd(w),v=rnd(1.15*W*x/2,2),mp=rnd(W*x*x/11,2),mn=rnd(W*x*x/9);
 const fb=1.33*.6*fy,fv=fb*cv/omegaV;
 const slope=1.2*(x*1000)**4/(185*es*i),limit=x*1000/180;
 compare('pour','시공 면하중',q,'kPa');compare('wc','시공 선하중',w,'kN/m');compare('lc','동바리 외측 순경간',x,'m');
 compare('mcPlus','시공 정모멘트',mp,'kN·m');compare('mcMinus','시공 부모멘트',mn,'kN·m');
 compare('fb','시공 휨응력',mn*1e6/z,'MPa');compare('fbCap','단기 허용휨',fb,'MPa');
 compare('vcon','시공 전단',v,'kN');compare('fv','시공 전단응력',v*1000/webArea,'MPa');compare('fvCap','단기 허용전단',fv,'MPa');
 compare('dcon','시공 처짐',slope*W,'mm');compare('dlimit','시공 처짐한계',limit,'mm');
 const mP=force(r,'erectionPositiveKNm',w*x*x/11/width),mN=force(r,'erectionNegativeKNm',w*x*x/9/width);
 const vC=force(r,'erectionShearKN',1.15*w*x/2/width);
 Object.assign(forces,{erectionPositiveKNm:mP,erectionNegativeKNm:mN,erectionShearKN:vC,pourMm:slope*w});
 check('fb','시공 강판 휨응력',Math.max(mP,mN)*width*1e6/z,fb,'MPa','construction');
 check('fv','시공 강판 전단응력',vC*width*1000/webArea,fv,'MPa','construction');
 check('pour','타설 처짐',slope*w,limit,'mm','construction');
 r.hold('동바리 배치·강성·반력과 강판 국부좌굴·지지부 및 시공단계 연속조건 확인');
}

// Force equilibrium at negative bending with a non-yielding compression
// layer. A bar beyond the equivalent block displaces no block concrete.
function hogging(sec,subtract=true){
 const {fc,fy,bw,nAs,bAs,dn,dnc}=sec;
 const k=.8*.85*fc*bw,ts=nAs*fy;
 const evalC=c=>{
  const eps=.0033*(1-dnc/c),fs=Math.max(-fy,Math.min(fy,200000*eps));
  return bAs*(fs-(subtract?.85*fc:0));
 };
 let a=.0001,b=dn;
 for(let j=0;j<64;j++){
  const c=(a+b)/2;
  if(k*c+evalC(c)<ts)a=c;else b=c;
 }
 const c=(a+b)/2,cc=k*c,cs=evalC(c);
 const eps=.0033*(dn/c-1),mn=.85*(cc*(dn-.4*c)+cs*(dn-dnc))/1e6;
 return {c,cc,cs,eps,mn,balanced:Math.abs(cc+cs-ts)<1e-5};
}

function strength(r,s){
 const {compare,check,item:o,result:{loads:l},forces,capacity}=r;
 const {width,fc,fy,dn,dnc,dp,bw,b,nAs,pAs,bAs}=s;
 const {clearM:x,spanM:L,wu}=l,crit=x-2*o.criticalOffsetMm/1000;
 requireInput(natural(o.criticalOffsetMm)&&positive(crit,x/2-dp/1000),'위험단면 위치 확인');
 const w=wu*width,W=rnd(w);
 const trialP=W*x*x/16,trialN=W*x*x/11,trialC=W*crit*crit/11;
 compare('wu','설계 선하중',w,'kN/m');compare('clear','순경간',x,'m');compare('reduced','위험단면 환산경간',crit,'m');
 compare('pos','중앙 휨',trialP,'kN·m');compare('neg','단부 휨',trialN,'kN·m');compare('reducedM','위험단면 휨',trialC,'kN·m');
 const trial=hogging(s),neg=.8*trial.c<dnc?hogging(s,false):trial;
 compare('negAs','상부 인장근',nAs,'mm²');compare('compressionAs','단부 하부근',bAs,'mm²');
 compare('cNeg','단부 중립축',trial.c,'mm');compare('cc','콘크리트 압축력',trial.cc,'N');compare('cs','압축근 합력',trial.cs,'N');
 compare('epsNeg','단부 인장변형률',trial.eps,'');compare('negCap','단부 휨강도',trial.mn,'kN·m');
 const pos=resistance(pAs,fc,fy,dp,b),a=pAs*fy/(.85*fc*b);
 const rn=rnd(rnd(trialP)*1e6/(.85*b*dp**2),2),trialCpos=rnd(rnd(a)/.8);
 compare('posReq','중앙 소요 철근',rectangle(rn*.85*b*dp**2/1e6,fc,fy,dp,b),'mm²');
 compare('posAs','하부 인장근',pAs,'mm²');compare('aPos','중앙 압축블록',a,'mm');compare('cPos','중앙 중립축',trialCpos,'mm');
 compare('epsPos','중앙 인장변형률',.0033*(dp/trialCpos-1),'');compare('posCap','중앙 휨강도',pos.mn,'kN·m');
 requireInput(a<=l.toppingMm&&.8*neg.c<=o.ribHeightMm&&neg.balanced&&Math.min(pos.eps,neg.eps)>=tensionControlLimit(fy,200000),
  '리브 압축블록 범위·인장지배 및 압축 철근 평형 확인');
 if(.8*neg.c<dnc)r.hold('압축블록 밖 철근의 콘크리트 차감 적용 차이 확인');
 const mp=force(r,'positiveKNm',wu*x*x/16),mn=force(r,'negativeKNm',wu*crit*crit/11);
 Object.assign(forces,{positiveKNm:mp,negativeKNm:mn,supportKNm:wu*x*x/11});
 Object.assign(capacity,{positiveKNm:pos.mn/width,negativeKNm:neg.mn/width});
 check('positive','리브 중앙 휨',mp,pos.mn/width,'kN·m/m','strength');
 check('negative','리브 위험단면 휨',mn,neg.mn/width,'kN·m/m','strength');
 if(crit<x)check('support','위험단면 차감 전 지점 휨',forces.supportKNm,neg.mn/width,'kN·m/m','sensitivity','REVIEW');
 const d=dp/1000,V=w*(x/2-d),M=w*(L**2/11+d*d/2-L*d/2);
 const root=Math.sqrt(fc),bd=bw*d,rho=nAs/(bw*dp);
 const concrete=(v,m)=>Math.min(.29*root,.16*root+17.6*rho*(m?Math.min(1,v*d/m):0))*bd;
 const vc1=root*bd/6,vc2=concrete(V,M),vc=Math.min(vc1,vc2);
 compare('shearW','전단 선하중',w,'kN/m');compare('shear','위험단면 전단',V,'kN');compare('shearM','중심경간 기준 동시 휨',M,'kN·m');
 compare('vc1','전단 기본식',vc1,'kN');compare('vc2','전단 동시휨식',vc2,'kN');compare('rho','지점 인장 철근비',rho,'');
 compare('shearCap','장선 전단강도',1.1*.75*vc,'kN');
 const v=force(r,'shearKN',V/width);
 const demandM=r.actual.negativeKNm===undefined?M:mn*width;
 const vn=(s.joist?1.1:1)*.75*Math.min(vc1,concrete(v*width,demandM))/width;
 forces.shearKN=v;capacity.shearKN=vn;
 check('shear','리브 위험단면 전단',v,vn,'kN/m','strength');
 r.hold('단부 폭은 상·하폭 평균 가정. 전단 동시휨 위치·인장철근비와 유효폭 확인');
 return {pos,neg};
}

function crackedInertia(b,as,ap,d,dc,n){
 const A=n*as,B=(n-1)*ap,x=A+B;
 const k=(Math.sqrt(x*x+2*b*(A*d+B*dc))-x)/b;
 return {k,i:b*k**3/3+A*(d-k)**2+B*(k-dc)**2};
}

// Reproduce the *displayed* elastic trial with its stated intermediate
// precision. The positive-zone geometry term is evaluated from dimensions,
// never copied from a printed f, k, Icr or a resulting service deflection.
// The worksheet drops compression steel in the negative neutral-axis
// equation only. The separate design path below retains it in both steps.
function worksheetInertia(s,n,h){
 const {b,bw,dp,dpc,dn,dnc,pAs,nAs,bAs}=s;
 n=rnd(n,2);
 const r=rnd((n-1)*bAs/(n*pAs),2),C=rnd(b/(n*pAs),2),f=rnd(h*(b-bw)/(n*pAs),2),B=rnd(bw/(n*nAs),2);
 const p=C?rnd((Math.sqrt(C*(2*dp+h*f+2*r*dpc)+(f+r+1)**2)-(f+r+1))/C):NaN;
 const q=B?rnd((Math.sqrt(1+2*B*dn)-1)/B):NaN;
 const inertia=(width,axis,d,dc,A)=>width*axis**3/3+n*A*(d-axis)**2+(n-1)*bAs*(axis-dc)**2;
 return [{k:p,i:inertia(b,p,dp,dpc,pAs)},{k:q,i:inertia(bw,q,dn,dnc,nAs)}];
}

function service(r,s,cap){
 const {item:o,compare,result:{loads:l},check}=r;
 const {fc,width,b,bw,dp,dpc,dn,dnc,pAs,nAs,bAs}=s;
 const {depthMm:t,sustainedLive:share,longDivisor:div,frequencyHz:freq}=o;
 const {toppingMm:h,clearM:L,deadKPa:D,liveKPa:W}=l;
 requireInput(natural(share)&&share<=1&&positive(div,freq),'지속하중비·장기 한계·진동수 확인');
 const e=8500*numeric.cbrt(fc+4),n=200000/e,fr=.63*Math.sqrt(fc);
 const flange=(b-bw)*h,web=bw*t,yp=(flange*(t-h/2)+web*t/2)/(flange+web);
 const igN=bw*t**3/12,igP=igN+flange*h*h/12+web*(t/2-yp)**2+flange*(t-h/2-yp)**2;
 const pos=crackedInertia(b,pAs,bAs,dp,dpc,n),neg=crackedInertia(bw,nAs,bAs,dn,dnc,n);
 requireInput(pos.k<=h&&neg.k<=o.ribHeightMm,'균열 중립축이 단순 직사각형 범위 밖');
 const mcP=fr*igP/yp/1e6,mcN=fr*igN/(t-yp)/1e6;
 const sheetP=rnd(rnd(fr,2)*igP/rnd(yp)/1e6,2),sheetN=rnd(rnd(fr,2)*igN/rnd(t-yp)/1e6,2);
 const [tp,tn]=worksheetInertia(s,n,h);
 const ic=(key,name,I)=>compare(key,name,I/1e9,'10⁹ mm⁴');
 compare('ec','콘크리트 탄성계수',e,'MPa');
 for(const [key,name,ig,c,mcr,mn] of [['Pos','중앙',igP,tp,mcP,cap.pos.mn],['Neg','단부',igN,tn,mcN,cap.neg.mn]]){
  ic('ig'+key,name+' 전단면',ig);ic('ic'+key,name+' 균열단면',c.i);
  compare('k'+key,name+' 균열 중립축',c.k,'mm');const trial=key==='Pos'?sheetP:sheetN;
  compare('mcr'+key,name+' 균열모멘트',trial,'kN·m');
  compare('min'+key,name+' 균열모멘트의 1.2배',1.2*trial,'kN·m');
  check('minimum'+key,name+' 최소 휨강도',1.2*mcr/width,mn/width,'kN·m/m','detail');
 }
 const dl=D*width,ll=W*width,limit=L*1000,trialD={};
 compare('wd','고정 선하중',dl,'kN/m');compare('wl','활 선하중',ll,'kN/m');compare('total','사용 선하중',dl+ll,'kN/m');
 function delta(q,key,name){
  const mp=q*L**2/16,mn=q*L**2/11;
  const trial=k=>key==='Vib'?rnd(q,2)*L**2/k:key==='Sus'?rnd(rnd(dl)*L**2/k)+share*rnd(rnd(ll)*L**2/k):rnd(q)*L**2/k;
  const ip=cracked(mp,mcP,igP,pos.i),ineg=cracked(mn,mcN,igN,neg.i),avg=.7*ip+.3*ineg;
  const m=k=>key==='Sus'?trial(k):rnd(trial(k),key==='Vib'?2:1);
  const transformed=(mc,mu,ig,cr)=>mu>mc?cr+(ig-cr)*rnd(mc/mu,2)**3:ig;
  const ti=transformed(sheetP,m(16),igP,tp.i),tj=transformed(sheetN,m(11),igN,tn.i),ta=.7*ti+.3*tj;
  compare('p'+key,name+' 중앙 휨',trial(16),'kN·m');compare('n'+key,name+' 단부 휨',trial(11),'kN·m');
  ic('ip'+key,name+' 중앙 유효단면',ti);ic('in'+key,name+' 단부 유효단면',tj);ic('i'+key,name+' 평균 유효단면',ta);
  const d=.6*5/48*mp*1e6*limit**2/(e*avg);
  const td=.6*5/48*m(16)*1e6*limit**2/(e*ta);
  trialD[key]=rnd(td,key==='Vib'?2:1);
  compare('d'+key,name+' 처짐',td,'mm');
  return d;
 }
 const dead=delta(dl,'D','고정'),live=delta(ll,'L','활하중'),total=delta(dl+ll,'Total','전체');
 const sus=delta(dl+share*ll,'Sus','지속'),instant=total-dead;
 const lambda=2/(1+50*bAs/(b*dp)),cp=lambda*sus,long=instant+cp;
 const add=rnd(rnd(lambda,2)*trialD.Sus),immediate=trialD.Total-trialD.D;
 compare('lambda','장기 계수',lambda,'');compare('cp','추가 장기처짐',add,'mm');
 compare('instant','즉시처짐',immediate,'mm');compare('long','장기처짐',immediate+add,'mm');
 compare('instantLimit','즉시 한계',limit/360,'mm');compare('longLimit','장기 한계',limit/div,'mm');
 check('instant','즉시처짐',instant,limit/360,'mm','service');check('long','장기처짐',long,limit/div,'mm','service');
 const q=dl+.1*ll,d=delta(q,'Vib','진동'),f=.18*Math.sqrt(9806/d);
 compare('wVib','진동 선하중',q,'kN/m');compare('freq','진동수 추정',.18*Math.sqrt(9806/trialD.Vib),'Hz');check('frequency','진동수 추정',freq,f,'Hz','service');
 r.result.deflection={igP,igN,icP:pos.i,icN:neg.i,dead,live,total,sus,instant,long,lambda,frequencyHz:f};
 r.hold('리브 균열단면은 변환단면 평형으로 산정. 원표 지속처짐의 경간계수·유효강성 확인');
}

export function deepDeck(r){
 const {item:o,result:{loads:l},compare,check}=r;
 const {fc,fy,depthMm:t,ribBottomMm:v,ribTopMm:w,ribPitchMm:p,topCoverMm:ct,bottomCoverMm:cb}=o;
 const width=o.tributaryM,b=width*1000,bw=b/p*(v+w)/2;
 const base=barLayer(o.baseBar),top=barLayer(o.extraTop),bot=barLayer(o.extraBottom),dist=barLayer(o.distribution);
 requireInput(o.support==='interior'&&positive(width,ct,cb)&&Number.isInteger(b/p)&&top.db===bot.db&&base.db<=top.db,
  '리브 검토폭·상하 추가근 지름·양단 연속조건 확인');
 continuity(r);
 const area=layer=>rnd(layer.area*layer.s/1000)*b/layer.s;
 const bAs=area(base),nAs=bAs+area(top),pAs=bAs+area(bot);
 const dp=t-cb-bot.db/2,dpc=ct+dist.db+top.db/2,dn=t-ct-top.db/2,dnc=cb+bot.db/2;
 requireInput(positive(dp-dpc,dn-dnc),'리브 유효깊이 확인');
 compare('self','덧침 자중',l.toppingKPa,'kPa');compare('rib','리브 자중',l.ribKPa,'kPa');compare('sheet','강판 중량',l.sheetKPa,'kPa');
 compare('dead','고정하중',l.deadKPa,'kPa');compare('live','활하중',l.liveKPa,'kPa');
 compare('td','중앙 유효깊이',dp,'mm');compare('tdc','중앙 압축근 깊이',dpc,'mm');
 compare('bd','단부 유효깊이',dn,'mm');compare('bdc','단부 압축근 깊이',dnc,'mm');
 const joist=v>=100&&t<=3.5*v&&p-v<=750&&l.toppingMm>=Math.max(50,(p-v)/12);
 if(!joist)r.hold('장선 치수 경계 초과. 슬래브와 보로 개별 검토 필요, 전단 증대 제외');
 const sec={fc,fy,width,b,bw,dp,dpc,dn,dnc,nAs,pAs,bAs,joist};
 falsework(r,width);
 const cap=strength(r,sec);
 service(r,sec,cap);
 const min=minArea(l.toppingMm,fy),smax=Math.min(450,5*l.toppingMm);
 compare('minAs','배력근 소요',min,'mm²/m');compare('numBars','배력근 소요 개수',min/rnd(dist.area*dist.s/1000),'개/m');compare('smax','배력근 최대 간격',smax,'mm');
 check('distribution','수축·온도 철근',min,dist.area,'mm²/m','detail');check('spacing','배력근 간격',dist.s,smax,'mm','detail');
 const db=top.db,c=Math.min(ct+db/2,top.s/2);
 const ld=.9*db*fy*(db<=19.1?.8:1)/(Math.sqrt(fc)*Math.min(2.5,c/db));
 compare('ld','정착 산정값',ld,'mm');compare('lap','B급 이음',1.3*Math.max(300,ld),'mm');
 r.capacity.developmentMm=Math.max(300,ld);r.capacity.lapMm=1.3*r.capacity.developmentMm;
 r.hold('리브 일체성·집중하중·횡보강 및 현장 정착·이음길이 확인');
}
