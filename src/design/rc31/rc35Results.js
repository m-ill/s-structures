import {RC35_FRAMES,require35 as need} from './rc35Models.js';

import {footingRecord} from './rc35FoundationRecord.js';
import {five35,fiveEnds35} from './rc35Five.js';

export const names35=Object.freeze({detail:'기준 상세안',S40:'S40',C675:'C675',R35:'R35'});
export const groups35=Object.freeze({base:'기본 18',offset:'기본 편심 16',extra:'추가 42',extraOffset:'추가 편심 24'});
export const offset35=x=>x===0?'중심':x>0?'+5%':'−5%';
export const label35=c=>c.comboId+(c.offset?' · '+offset35(c.offset):'');
export function request35(trial,depth='frame'){
 need(typeof trial==='string'&&Object.hasOwn(RC35_FRAMES,trial)&&['frame','stations'].includes(depth),'REQUEST_FIELDS');
 return {action:'review_rc35',trial,depth,sourceHash:RC35_FRAMES[trial]};
}
export function read35(input){
 need(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===4,'REQUEST');
 const expected=request35(input.trial,input.depth);
 need(Object.keys(expected).every(k=>Object.hasOwn(input,k)&&expected[k]===input[k]),'REQUEST_IDENTITY');
 return expected;
}
export function bind35(r,deep=null){
 for(const q of deep?[r,deep]:[r]){
  need(q&&q.trial===r.trial&&Object.hasOwn(RC35_FRAMES,q.trial)&&q.sourceHash===RC35_FRAMES[q.trial]&&
   Array.isArray(q.cases)&&q.cases.length===100&&q.status==='REVIEW_REQUIRED'&&q.designTransferAllowed===false&&
   q.engineeringQualification==='NOT_ESTABLISHED'&&q.fabricationApproved===false&&q.groundVerified===false,'RESULT');
 }
 need(r.schema==='rc35-review-v1'&&r.summary?.cases===100&&r.geometry?.length===36&&
  r.foundation?.direct?.count===600&&r.foundation?.sway?.count===600,'FRAME_DATA');
 if(deep){
  need(deep.schema==='rc35-stations-v1'&&deep.appliedToModel===false&&
   deep.cases.every((c,i)=>c&&r.cases[i]&&c.comboId===r.cases[i].comboId&&c.offset===r.cases[i].offset&&
    c.group===r.cases[i].group)&&['direct','sway'].every(k=>
    deep.summary?.[k]&&r.summary?.[k]&&deep.summary[k].intervals===r.summary[k].intervals&&deep.summary[k].zeroes===r.summary[k].zeroes&&
    deep.summary[k].memberCases===r.summary.memberCases),'STATION_RESULT');
  for(const k of ['direct','sway']){
   const s=deep.summary[k],cuts=[];
   for(const [i,c] of deep.cases.entries()){
    const rows=c[k]?.rows,frame=r.cases[i].members;
    need(Array.isArray(rows)&&Array.isArray(frame)&&rows.length===39&&rows.length===frame.length,
     'SECTION_ROWS');
    for(const [j,v]of rows.entries()){
     need(v&&v.method===k&&typeof v.memberId==='string'&&v.memberId===frame[j]?.memberId&&
      Array.isArray(v.cuts)&&v.cuts.length<=s.intervals-cuts.length,'SECTION_ROWS');
     for(const z of v.cuts)cuts.push(z);
    }
   }
   need(cuts.length===s.intervals&&cuts.every(z=>z&&[z.My,z.Mz,z.N,z.section].every(Number.isFinite)&&
    z.section>=0&&Number.isInteger(z.localSolutions)&&z.localSolutions>=0&&
    typeof z.recovered==='boolean'&&typeof z.lowerFound==='boolean'&&
    !(z.recovered&&z.lowerFound)&&(!z.lowerFound||z.localSolutions>1)&&
    (z.localSolutions===0?z.momentCapacity===null&&Math.hypot(z.My,z.Mz)<=1e-9&&!z.recovered:
     Math.hypot(z.My,z.Mz)>1e-9&&Number.isFinite(z.momentCapacity)&&z.momentCapacity>0&&
     Math.abs(z.section-Math.hypot(z.My,z.Mz)/z.momentCapacity)<1e-10))&&
    s.multipleCuts===cuts.filter(z=>z.localSolutions>1).length&&s.axialCuts===cuts.filter(z=>z.localSolutions===0).length&&
    s.recoveredCuts===cuts.filter(z=>z.recovered).length&&s.lowerCuts===cuts.filter(z=>z.lowerFound).length,'SECTION_EQUILIBRIUM');
  }
 }
}

// Physical ends are indexed before taking any absolute values. A row
// with an undefined ratio can still exceed either admissible difference.
export function endEvents(r){
 const rows=[];
 r.cases.forEach((c,index)=>{
  for(const m of c.members)for(const a of m.axes){
   const q=m.memberId.startsWith('C')?c.stories.flatMap(s=>s.columns)
    .find(x=>x.memberId===m.memberId&&x.axis===a.axis):null;
   for(const i of [0,1]){
    const five=q?.overFive[i]??false,direct=a.direct.ends[i],sway=a.sway.ends[i];
    if(!five&&!direct&&!sway)continue;
    rows.push({index,comboId:c.comboId,offset:c.offset,group:c.group,memberId:m.memberId,
     axis:a.axis,end:i?'j':'i',first:a.first[i],second:a.second[i],amplified:a.amplified[i],
     five,direct,sway});
   }
  }
 });
 for(const flag of ['five','direct','sway'])
  need(rows.filter(r=>r[flag]).length===(flag==='five'?r.summary.five:r.summary[flag].ends),'END_TOTAL');
 return rows;
}

export function packet35(r,deep=null){
 bind35(r,deep);
 const {trial,sourceHash,summary,foundation}=r;
 const groups=Object.fromEntries(Object.entries(r.groups).map(([k,s])=>[k,{
  combinations:s.cases,memberCases:s.memberCases,direct:s.direct,sway:s.sway,five:s.five}]));
 return {schema:'rc35-readonly-v1',request:request35(trial),sourceHash,trial,units:{length:'m',force:'kN',
  moment:'kN.m',pressure:'kPa'},engineeringQualification:r.engineeringQualification,
  status:r.status,designTransferAllowed:false,fabricationApproved:false,groundVerified:false,
  summary,groups,geometry:r.geometry,ends:endEvents(r),fivePercent:five35(r),foundation,batchFootingRecord:footingRecord(r),
  stations:deep?{request:request35(trial,'stations'),trialCage:deep.geometryTrial,summary:deep.summary}:null,
  reviewRequired:['restraint_and_k','moment_limit_at_zero_crossings','seismic_material_and_detail',
   'joint_signed_actions','service_ground_report','fabrication_tolerances']};
}
const csv=rows=>'\ufeff'+rows.map(row=>row.map(v=>{
 if(v==null)return '';
 if(typeof v==='number'){need(Number.isFinite(v),'CSV_NUMBER');return String(v);}
 const t=String(v).replaceAll('"','""');
 return '"'+(/^[\s=+@-]/.test(t)?"'":'')+t+'"';
}).join(',')).join('\r\n')+'\r\n';
export function csv35(r,deep,kind){
 bind35(r,deep);
 const titles={
  columns:['층','방향','부재','축','단부','Pu_kN','Vu_kN','Q','Q상태','직접5%초과','직접기준분류','k','lu_m','klu/r',
   'M1차_kNm','M2차_kNm','Mns_kNm','Ms_kNm','δs','확대_kNm','δns가정','최소모멘트_kNm','Mc가정_kNm','Mc원시1.4초과',
   '주확대5%초과','EI7_δs','EI7_kNm','EI7_5%초과','중심선_δs','중심선_kNm','중심선_5%초과',
   '횡하중단독_층변위_m','중력단독_층변위_m','중력포함_층변위_m'],
  ends:['부재','축','단부','1차_kNm','직접_kNm','확대_kNm','직접1.4초과','확대1.4초과','직접초과구간수_축당','확대초과구간수_축당'],
  bases:['해석','지점','Rx_kN','Ry_kN','Rz_kN','Mx_kNm','My_kNm','Mz_kNm','N저면_kN','Mx저면_kNm','My저면_kNm',
   '전면가정최소_kPa','압축접촉최소_kPa','압축접촉최대_kPa','면적비','부분접촉'],
  cuts:['해석','부재','축','시작_m','종료_m','검토위치_m','영점포함','1차_kNm','비교_kNm','초과_kNm','N_kN',
   'My_kNm','Mz_kNm','Vy_kN','Vz_kN','T_kNm','단면비','단면만충족','공통전단비틀림충족',
   '휨내력_kNm','국부평형해수','초기평형오차보정','초기평형해보다낮은내력']
 };
 need(Object.hasOwn(titles,kind)&&(kind!=='cuts'||deep),'CSV_SELECTION');
 const rows=[['모델','원본해시','상태','조합','편심비',...titles[kind]]];
 const geos=new Map(r.geometry.map(g=>[g.memberId+g.axis,g]));
 r.cases.forEach((c,i)=>{
  const add=(...values)=>rows.push([r.trial,r.sourceHash,r.status,c.comboId,c.offset,...values]);
  if(kind==='columns')for(const s of c.stories)for(const m of s.columns){
   const g=geos.get(m.memberId+m.axis),b=m.braced,five=fiveEnds35(s,m);
   for(const j of [0,1])add(s.story,s.direction,m.memberId,m.axis,j?'j':'i',m.P,s.Vu,s.Q,s.qReason,
    m.overFive[j],s.route,g.k,g.lu,g.slenderness,m.first[j],m.direct[j],m.locked[j],m.sway[j],
    s.deltaS,m.amplified[j],b.delta,b.minimum,b.Mc,b.exceedsRaw,
    five[j].sway.exceeds,s.deltaS7,five[j].ei7.moment,five[j].ei7.exceeds,
    s.deltaCenter,five[j].center.moment,five[j].center.exceeds,s.delta0,s.deltaGravity,s.deltaTotal);
  }
  if(kind==='ends')for(const m of c.members)for(const a of m.axes)for(const j of [0,1])
   add(m.memberId,a.axis,j?'j':'i',a.first[j],a.second[j],a.amplified[j],a.direct.ends[j],
    a.sway.ends[j],a.direct.intervals,a.sway.intervals);
  for(const k of ['direct','sway']){
   if(kind==='bases')for(const p of c.support[k])add(k,p.nodeId,p.rx,p.ry,p.rz,p.mx,p.my,p.rzMoment,
    p.N,p.Mx,p.My,p.trialMinKPa,p.qMinKPa,p.qMaxKPa,p.areaRatio,p.partial);
   if(kind==='cuts')for(const v of deep.cases[i][k].rows)for(const z of v.cuts)
    add(k,v.memberId,z.axis,z.start,z.end,z.x,z.zero,z.before,z.after,z.amount,z.N,z.My,z.Mz,
     z.Vy,z.Vz,z.T,z.section,z.met,v.commonMet,z.momentCapacity,z.localSolutions,z.recovered,z.lowerFound);
  }
 });
 need(rows.every(row=>row.length===rows[0].length),'CSV_SCHEMA');
 return csv(rows);
}
