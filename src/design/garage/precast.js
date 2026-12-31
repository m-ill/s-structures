import {connectionLoads,reviewConnection} from './precastConnections.js';
import {commonStrandResolution} from './precastResolution.js';
import {reviewConcrete} from './precastConcrete.js';
import {auditFor,positive,natural,requireInput} from './precastCommon.js';
import {sectionLoads} from './precastLoads.js';
import {reviewStages} from './precastStages.js';
import {stageStrength} from './precastStrength.js';

const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const loadFor=(o,a)=>o.kind==='connection'?connectionLoads(o,a):sectionLoads(o,a);
const methods={hollow:'slab',staged:'beam',ordinary:'beam',schedule:'beam',tied:'column'};

function validate(item,a){
 requireInput(object(item)&&object(a)&&(item.kind==='connection'||Object.hasOwn(methods,item.method)&&methods[item.method]===item.kind),'검토할 형식·단면 자료 확인');
 for(const k of ['spanM','supportMm','tributaryM','wetKNm','workKNm','workingKPa','upliftKN','tensionKN','deadKPa','liveKPa','deadKNm','liveKNm','positiveKNm','negativeKNm','shearKN',
  'erectionPositiveKNm','erectionShearKN','compressionKN','mxKNm','myKNm','shearXKN','shearYKN','compressionXKN','compressionYKN']){
  if(a[k]===undefined)continue;
  const signed=['mxKNm','myKNm','negativeKNm','compressionKN','compressionXKN','compressionYKN'].includes(k);
  requireInput(k==='spanM'?positive(a[k]):signed?Number.isFinite(a[k]):natural(a[k]),'부재력·하중·경간 입력 확인 ('+k+')');
 }
 const tw=a.tributaryM??item.tributaryM;
 for(const k of ['dead','live','work']){
  const q=k==='work'?a.workingKPa:a[k+'KPa'],w=a[k+'KNm'];
  if(q!==undefined&&w!==undefined)requireInput(positive(tw)&&Math.abs(q*tw-w)<=1e-6,'면하중과 총 선하중의 지배폭 불일치');
 }
}

// Units: kN, m, kN·m, kN/m, kPa, MPa. Cross-section dimensions in mm.
// Passing a total line load replaces its component sum; self-weight is not added twice.
export function precastLoads(item,actual={}){
 try{validate(item,actual);return loadFor(item,actual);}
 catch{return {};}
}

export function precastReview(item,actual={}){
 const r=auditFor(object(item)?item:{},object(actual)?actual:{});
 const out=r.result;
 try{
  validate(item,actual);
  out.loads=loadFor(item,actual);
  if(item.kind==='slab'||item.method==='staged'){
   const {p,t,f}=reviewStages(r);
   stageStrength(r,p,t,f);
  }else if(item.kind==='connection')reviewConnection(r);
  else reviewConcrete(r);
  if(out.comparisons.some(x=>!x.match))r.hold(r.model?'현재 입력과 원표 조건·수치 차이 확인':'원표 표시 자릿수 밖의 차이 확인');
  out.status=out.checks.some(x=>x.status==='NG')?'NG':
   !out.checks.length||out.checks.some(x=>x.status==='NOT_CHECKED')?'NOT_CHECKED':
   out.holds.length||out.checks.some(x=>x.status==='REVIEW')?'REVIEW':'OK';
 }catch(e){
  r.hold(e.input?e.message:e.code||'부재 입력·배근·검토 조건 확인');
  out.status='NOT_CHECKED';
 }
 return out;
}


// Keep tendon amounts and transfer details fixed when testing drawing levels.
// This is a separate response for a model load case, never a replacement for
// the base section, a printed comparison or a confirmed drawing revision.
function tendonSet(rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>200)return;
 const groups=new Map();
 for(const r of rows){
  if(!object(r)||!['top','bottom'].includes(r.face)||!Number.isInteger(r.count)||r.count<0||
   !positive(r.diameterMm)||r.areaMm2!==undefined&&!positive(r.areaMm2)||
   r.bondStartMm!==undefined&&!natural(r.bondStartMm))return;
  const key=[r.face,r.diameterMm,r.areaMm2,r.bondStartMm].join('/');
  groups.set(key,(groups.get(key)||0)+r.count);
 }
 return JSON.stringify([...groups].sort());
}
export function strandSensitivity(detail,actual,augment){
 const a=detail?.strandAlternative;
 if(!object(a)||!['staged','hollow'].includes(detail.method)||!object(actual)||
  !['spanM','deadKPa','deadKNm','positiveKNm','shearKN'].some(k=>actual[k]!==undefined))return;
 const {source,strandTopCoverMm,strands}=a;
 const q={source,strandTopCoverMm,status:'NOT_CHECKED',settingsConfirmed:false,ng:[],
  hold:'강연선 위치 대안의 동일 규격·수량·부착 및 좌표 확인'};
 const {printed,reference,strandAlternative,...item}=detail;
 if(!tendonSet(detail.strands))return q;
 if(strands!==undefined){
  const key=tendonSet(strands);
  if(!key||tendonSet(detail.strands)!==key||strands.some(s=>!positive(s.yMm,detail.pcDepthMm-s.yMm)))return q;
  item.strands=strands;
 }else if(strandTopCoverMm===undefined)return q;
 if(strandTopCoverMm!==undefined){
  if(!positive(strandTopCoverMm,item.pcDepthMm-strandTopCoverMm)||!item.strands.some(s=>s.face==='top'&&s.count>0))return q;
  item.strandTopCoverMm=strandTopCoverMm;
  item.strands=item.strands.map(s=>s.face==='top'?{...s,yMm:item.pcDepthMm-strandTopCoverMm}:s);
 }
 const demand={...actual},r=precastReview(item,demand);
 if(r.status==='NOT_CHECKED')return q;
 if(augment)augment(item,r,demand);
 const ng=r.checks.filter(c=>c.status==='NG').map(c=>c.id);
 const status=ng.length?'NG':r.checks.some(c=>c.status==='NOT_CHECKED')?'NOT_CHECKED':'REVIEW';
 const peak=r.checks.reduce((b,c)=>Number.isFinite(c.ratio)&&(!b||c.ratio>b.ratio)?c:b,null);
 const {positiveKNm,erectionPositiveKNm}=r.capacity,bottomY=r.forces.prestress?.bottomY;
 return {...q,status,peak,ng,bottomY,positiveKNm,erectionPositiveKNm,
  hold:'강연선 위치의 도면·계산 차이 확인. 별도 검토 '+status};
}

export function precastCatalog(catalog){
 return ['slabs','beams','columns','connections'].flatMap(k=>Array.isArray(catalog?.[k])?catalog[k].map(x=>{
  const result=precastReview(x);
  if(x?.inputDigits?.strandCoverMm)commonStrandResolution(x,result,precastReview);
  return result;
 }):[]);
}
