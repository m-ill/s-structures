import {auditFor,positive,natural,requireInput} from './precastCommon.js';
import {rcPlate} from './plateConcrete.js';
import {trussDeck} from './plateTruss.js';
import {deepDeck} from './plateRib.js';

const isObject=x=>x&&typeof x==='object'&&!Array.isArray(x);
const methods={rcPlate,deck:trussDeck,deepDeck};

function loads(o,a){
 requireInput(isObject(o)&&o.kind==='slab'&&isObject(a)&&Object.hasOwn(methods,o.method),'슬래브 형식 확인');
 const {depthMm:t,support,method}=o,b=a.supportMm??o.supportMm;
 const spanM=a.spanM??o.spanM,transM=a.transSpanM??o.transSpanM,bt=a.transSupportMm??o.transSupportMm??0;
 const clearM=spanM-b/1000,clearTransM=transM===undefined?undefined:transM-bt/1000;
 requireInput(positive(spanM,clearM,t)&&natural(b,bt)&&(transM===undefined||positive(transM,clearTransM)),'슬래브 경간·받침·두께 확인');
 for(const k of ['positiveKNm','negativeKNm','shearKN','positiveYKNm','negativeYKNm','shearYKN','endKNm','endYKNm',
  'erectionPositiveKNm','erectionNegativeKNm','erectionShearKN','spanM','transSpanM','supportMm','transSupportMm','deadKPa','liveKPa','workingKPa']){
  if(a[k]===undefined)continue;
  requireInput(/negative|end/i.test(k)?Number.isFinite(a[k]):natural(a[k]),'판 부재력·하중 입력 확인 ('+k+')');
 }
 const {unitWeight:g=24,sheetKPa:sheet=0}=o,workingKPa=a.workingKPa??o.workingKPa??0;
 let top=t,rib=0;
 if(method==='deepDeck'){
  const {ribHeightMm:h,ribPitchMm:p,ribBottomMm:w,ribTopMm:v}=o;
  requireInput(positive(h,t-h,p,w,v)&&p>v&&v>=w,'리브 단면·피치 확인');
  top=t-h;rib=h*(w+v)/(2*p);
 }
 const toppingKPa=top*g/1000,ribKPa=rib*g/1000;
 const selfKPa=toppingKPa+ribKPa+sheet,slabDepthM=(top+rib)/1000;
 const deadKPa=a.deadKPa??o.deadKPa,liveKPa=a.liveKPa??o.liveKPa;
 requireInput(positive(g,deadKPa)&&natural(sheet,workingKPa,liveKPa,o.soilKPa??0,o.frameLiveKPa??liveKPa)&&deadKPa+1e-9>=selfKPa,'판 자중·마감·활하중 확인');
 const rest=Math.max(0,deadKPa-selfKPa);
 const soilKPa=Math.min(o.soilKPa??0,rest);
 return {spanM,clearM,supportMm:b,transM,transSupportMm:bt,clearTransM,support,tributaryM:1,toppingMm:top,depthMm:t,volumeM3:slabDepthM*clearM,
  selfKPa,selfKNm:selfKPa,wetKPa:selfKPa,sheetKPa:sheet,toppingKPa,ribKPa,finishKPa:rest-soilKPa,soilKPa,workingKPa,
  deadKPa,liveKPa,frameLiveKPa:o.frameLiveKPa??liveKPa,deadKNm:deadKPa,liveKNm:liveKPa,wu:1.2*deadKPa+1.6*liveKPa};
}

export function plateLoads(item,actual={}){
 try{return loads(item,actual);}catch{return {};}
}

// Force overrides are per metre and belong to the stated design strip. They
// never change the independently calculated service-load deflection history.
export function plateReview(item,actual={}){
 const r=auditFor(isObject(item)?item:{},isObject(actual)?actual:{}),out=r.result;
 try{
  out.loads=loads(item,actual);
  requireInput(positive(item.fc,item.fy)&&item.fc<=40&&item.fy<=600,'슬래브 보통강도 재료·철근강도 범위 확인');
  methods[item.method](r);
  if(out.comparisons.some(x=>!x.match))r.hold(r.model?'현재 입력과 원표 하중·경간 차이 확인':'원표 표시 정밀도 밖의 차이 확인');
  out.status=out.checks.some(x=>x.status==='NG')?'NG':
   !out.checks.length||out.checks.some(x=>x.status==='NOT_CHECKED')?'NOT_CHECKED':
   out.holds.length||out.checks.some(x=>x.status==='REVIEW')?'REVIEW':'OK';
 }catch(e){r.hold(e.input?e.message:e.code||'판 입력·배근·검토 조건 확인');out.status='NOT_CHECKED';}
 return out;
}
export function plateCatalog(catalog){
 return Array.isArray(catalog?.slabs)?catalog.slabs.map(x=>plateReview(x)):[];
}
