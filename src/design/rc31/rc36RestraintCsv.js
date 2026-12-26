import {RC35_FRAMES} from './rc35Models.js';
import {require36 as need} from './rc36RestraintElastic.js';

const starts=['모델','원본해시','상태','조합','편심비','층','방향'];
const storyTitles=['기존판정근거','비교경로','무여기','층고_m','ΣPu_kN','Vu_kN','Δ0_m','중력변위_m','전체변위_m',
 'Q','Q상태','Q판정','δs_Q','ΣPc8_kN','ΣPc7_kN','δs8','δs7','시험δs8','시험δs7',
 '직접5%','연속해5%','확대5%','공통5%','시험5%','시험EI7_5%','비횡구속장주축','횡구속가정단주축',
 '기둥직접1.4초과구간','기둥확대1.4초과구간','기둥연속해영점초과축','최대Ms절대값_kNm','최대직접변화_kNm','최대확대변화_kNm'];
const ends=['first','locked','sway','direct','continuous','amplified','trial','trial7'];
const endLabels=['1차','Mns','Ms','직접','연속해','확대','시험EI8','시험EI7'];
const tests=['direct','continuous','sway','trial','trial7'];
const pair=(a,s='')=>a.flatMap(k=>[k+'_i'+s,k+'_j'+s]);
const axisTitles=['기둥','축','무여기','Pu_kN','직접Pu_kN','Vu_kN','Q','δs_Q','lu_m','r_m','k','klu/r',
 '비횡구속장주','δs8','δs7','시험k','시험klu/r','시험δs8','시험δs7','횡구속가정lu/r',
 'M1/M2','횡구속한계','횡구속가정단주','βdns','Cm','최소모멘트_kNm','δns8','δns7','Mc8_kNm','Mc7_kNm',
 ...pair(endLabels,'_kNm'),...pair(endLabels.slice(3),'_5%초과'),'1차내부영점_m','영점연속해_kNm','영점1.4초과','직접1.4초과구간','확대1.4초과구간','시험1.4초과구간'];

function cell(v){
 if(v===null)return '';
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 if(Number.isFinite(v))return String(v);
 need(typeof v==='string'&&!/[\r\n]/.test(v),'CSV_CELL');
 return '"'+(/^[\s=+@-]/.test(v)?"'":'')+v.replaceAll('"','""')+'"';
}
export function restraintCsv36(r,kind='axes'){
 need(r?.schema==='rc36-restraint-v1'&&r.trial==='R35'&&r.sourceHash===RC35_FRAMES.R35&&
  r.status==='REVIEW_REQUIRED'&&r.kAccepted===false&&r.bracingAccepted===false&&
  r.sourceRowsReclassified===0&&r.designTransferAllowed===false&&r.groundVerified===false&&
  r.fabricationApproved===false&&r.engineeringQualification==='NOT_ESTABLISHED'&&
  ['axes','stories'].includes(kind),'CSV_SOURCE');
 const axes=kind==='axes',labels=[...starts,...(axes?axisTitles:storyTitles)];
 const rows=[labels.map(cell).join(',')],seen=new Set();
 need(Array.isArray(r[kind])&&r[kind].length===(axes?3600:600),'CSV_LENGTH');
 for(const a of r[kind]){
  const base=[r.trial,r.sourceHash,r.status,a.comboId,a.offset,a.story,a.direction];
  const key=[...base,axes?a.memberId:''].join('|');
  need(!seen.has(key)&&['X','Y'].includes(a.direction)&&[1,2,3].includes(a.story)&&
   (a.Vu===0?a.Q===null:Number.isFinite(a.Q))&&
   (!axes||a.axis===(a.direction==='X'?'Mz':'My')),'CSV_IDENTITY');
  seen.add(key);
  const values=axes?[a.memberId,a.axis,a.unexcited,a.P,a.Pdirect,a.Vu,a.Q,a.deltaQ,a.lu,a.r,a.k,
   a.slenderness,a.longSway,a.deltaS,a.deltaS7,a.trialK,a.trialSlenderness,a.trialDelta,a.trialDelta7,
   a.bracedSlenderness,a.ratio,a.bracedLimit,a.shortBraced,a.betaDns,a.Cm,a.minimum,a.deltaNs,a.deltaNs7,
   a.Mc,a.Mc7,...ends.flatMap(k=>a[k]),...tests.flatMap(k=>a.flags[k]),
   a.rootM,a.atRoot,a.rootExceeds,a.directIntervals,a.swayIntervals,a.trialIntervals]:
   [a.sourceRoute,a.checkedRoute,a.unexcited,a.height,a.sumPu,a.Vu,a.delta0,a.deltaGravity,a.deltaTotal,
    a.Q,a.qReason,a.byQ,a.qFactor,a.sumPc,a.sumPc7,a.deltaS,a.deltaS7,a.trialDelta,a.trialDelta7,
    a.directFive,a.continuousFive,a.swayFive,a.commonFive,a.trialFive,a.trial7Five,a.longSway,a.shortBraced,
    a.directIntervals,a.swayIntervals,a.rootExceeds,a.msMax,a.directChange,a.swayChange];
  need(base.length+values.length===labels.length,'CSV_COLUMNS');
  rows.push([...base,...values].map(cell).join(','));
 }
 return '\ufeff'+rows.join('\r\n')+'\r\n';
}
