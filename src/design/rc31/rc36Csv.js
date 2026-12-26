import {bind36} from './rc36Results.js';
import {require36 as need} from './rc36Fields.js';
import {intervals36} from './rc36Position.js';
import {restraintCsv36} from './rc36Restraint.js';
import {RC35_FRAMES} from './rc35Models.js';

const rows=(head,data)=>{
 function cell(v){
  if(v==null)return '';
  if(typeof v==='number'){need(Number.isFinite(v),'CSV_NUMBER');return String(v);}
  if(typeof v==='boolean')return v?'1':'0';
  need(typeof v==='string'&&!/^[\s=+@-]|[\r\n\t,"]/.test(v),'CSV_TEXT');
  return v;
 }
 const lines=[head,...data];
 need(lines.length>1,'CSV_EMPTY');
 return '\ufeff'+lines.map(r=>{
  need(r.length===head.length,'CSV_COLUMNS');
  return r.map(cell).join(',');
 }).join('\r\n')+'\r\n';
};
const flags=['검토상태','설계반영'];
const limits=['REVIEW_REQUIRED',false];
const col=['모델','원본해시','조합','편심비','부재','축','방법'];
function positions(p){
 const head=['조합','부재','부재길이_m','단면변경안','원안해시','변경안해시','방법',
  '원안초과','변경안초과','원안합성','변경안합성','원안최대축','원안좌표_m','변경안동일점초과',
  '변경최대축','변경좌표_m','원안동일점초과','동일축겹침수','겹침길이합_mm',...flags];
 const result=[];
 for(const r of p.rows)for(const k of ['R35','R36'])for(const method of ['direct','sway']){
  const v=k==='R35'?r[method]:r.trial[method];
  const x=r.detail[method],y=r[k][method];
  result.push([r.combo,r.memberId,r.length,k,p.sourceHash.detail,p.sourceHash[k],method,
   !!x.worst,!!y.worst,!!x.vector.length,!!y.vector.length,x.worst?.axis,x.worst?.x,v.fromDetail?.exceeds,
   y.worst?.axis,y.worst?.x,v.fromTrial?.exceeds,v.common.length,
   1000*v.common.reduce((s,z)=>s+z.end-z.start,0),...limits]);
 }
 return rows(head,result);
}
function intervals(p){
 return rows([...col,'순번','시작_m','끝_m','영역','최대초과좌표_m','1차_kNm','2차_kNm','초과량_kNm','1차영점포함',...flags],
  Array.from(intervals36(p),v=>[v.trial,v.sourceHash,v.combo,0,v.member,v.kind,v.method,
   v.index,v.startM,v.endM,v.area,v.zone.x,v.zone.before,v.zone.after,v.zone.amount,v.zone.zero,...limits]));
}

function offset(s){
 return rows([...col,'단부','유형','편심_mm','1차_kNm','2차_kNm','비율','5%초과','1.4초과','설계조합산입',...flags],
  s.offset.probes.map(v=>['R36',s.sourceHash,v.combo,v.fraction,v.member,v.axis,'direct',v.end,
   v.kind,v.offsetMM,v.firstKNm,v.secondKNm,v.ratio,v.five,v.over14,false,...limits]));
}
function ends(s){
 const data=[];
 for(const [key,sweep,hash]of [['R35',s.reference.sweep,RC35_FRAMES.R35],['R36',s.trial.sweep,s.sourceHash]]){
  for(const v of sweep.events)data.push([key,hash,v.comboId,v.offset,v.memberId,v.axis,v.method,v.end,
   v.first,v.second,v.ratio,v.five,v.over,...limits]);
 }
 return rows([...col,'단부','1차_kNm','2차_kNm','비율','5%초과','1.4초과',...flags],data);
}
function ties(t){
 return rows([...col,'배치','가정가닥','지름_mm','간격_mm','검사수','전단초과수','비틀림공제후초과수',
  '최대전단비','최대공제비','공제비지배Ve_kN','공제비지배d_mm','비틀림선공제_mm2','공제후내력_kN','전단CT인정수',...flags],
  t.columns.map(v=>{
   const w=v.governing;
   return [t.frame,t.sourceHash,w.combo,w.offset,v.member,v.axis,v.method,v.variant,v.legs,w.diameterMm,
    w.pitchMm,v.checks,v.shearNG,v.reserveNG,v.maxShear,v.maxReserve,w.veKN,w.dMm,w.reserveAtMm2,
    w.remainingKN,t.summary.verifiedShearCrossTies,...limits];
  }));
}
function strength(c,original){
 const source=original?c.originalPoints:c.sections;
 return rows([...col,'배근해시','구간순번','시작_m','끝_m','좌표_m','1차_kNm','2차_kNm','1.4초과','N_kN','My_kNm','Mz_kNm',
  '축력휨비','강도충족','축력단독','방향해수','평형보정',...flags],
  source.map(w=>['R36',c.sourceHash,w.comboId,w.offset,w.memberId,w.axis,w.method,c.d13Hash,
   w.index,w.start,w.end,w.x,w.first,w.second,w.over14,w.N,w.My,w.Mz,w.ratio,w.met,w.axialOnly,w.branches,w.recovered,...limits]));
}
function alternatives(a){
 const head=['대안','비교해시','대안해시','기본18조합','조합','편심비','부재','방법',
  'R35초과','대안초과','R35순경간','대안순경간','R35합성','대안합성','R35구간수','대안구간수','동일축위치교집합',...flags];
 const body=[];
 for(const [tag,q]of Object.entries(a.models))for(const r of q.rows){
  const {R35:x,trial:y}=r;
  body.push([tag,a.sourceHash,q.summary.sourceHash,r.base,r.comboId,r.offset,r.memberId,r.method,
   x.component,y.component,x.clear,y.clear,x.vector,y.vector,x.intervals,y.intervals,r.overlap,...limits]);
 }
 return rows(head,body);
}
function alternativeZones(a){
 const head=[...col,'구간순번','시작_m','끝_m','패널상대위치',...flags];
 return rows(head,Object.values(a.models).flatMap(m=>m.intervals.map(r=>[
  r.trial,m.summary.sourceHash,r.combo,0,r.member,r.kind,'direct',r.index,r.startM,r.endM,r.area,...limits])));
}
const formats={
 alternatives:['alternatives',alternatives],alternativeZones:['alternatives',alternativeZones],
 positions:['position',positions],intervals:['position',intervals],
 stories:['stability',s=>restraintCsv36(s.restraint,'stories')],axes:['stability',s=>restraintCsv36(s.restraint,'axes')],
 offset:['stability',offset],ends:['stability',ends],ties35:['ties35',ties],ties36:['ties36',ties],
 original:['capacity',c=>strength(c,true)],sections:['capacity',c=>strength(c,false)]};
export function csv36(results,kind){
 need(typeof kind==='string'&&Object.hasOwn(formats,kind),'CSV_KIND');
 const [step,fn]=formats[kind];
 return fn(bind36(step,results[step]));
}
