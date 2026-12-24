// The same factored offset solves supply the footing reactions and these
// frame diagnostics. Do not fold them into the original 18 strength cases.
import {evaluateRefinedDirectStability} from '../rc/refinedDirectStability.js';
import {frameHash} from './analysis.js';
import {requireEccentricReactions} from './rc34BaseOption.js';
import {endMoment} from './rc34EndMoment.js';

function need(ok){
 if(!ok)throw Error('RC34_ECCENTRIC_STABILITY_INPUT');
}

export function offsetAxes(memberId,status,moments){
 need(['OK','NG'].includes(status)&&moments.length===2);
 const rows=moments.map(({axis,diagnostic:d,peaks},i)=>{
  need(axis===['My','Mz'][i]&&d.ends.length===2&&d.ends[0].x===0&&d.ends[1].x===d.length&&
   peaks.length===2&&peaks[0].sign===1&&peaks[1].sign===-1);
  const ends=d.ends.map(({firstOrder:first,secondOrder:second,exceeds},j)=>{
   const limit=endMoment(first,second,1.4);
   need(exceeds===limit.exceeds);
   return {end:j?'j':'i',first,second,ratio:limit.ratio,signReversed:limit.signReversed,overLimit:exceeds,
    overFive:memberId.startsWith('C')?endMoment(first,second,1.05).exceeds:null};
  });
  const intervals=d.intervals.map(({start,end,firstZero,firstZeroX,physicalEnd,x,maxExcess,firstOrder,secondOrder})=>
   ({start,end,firstZero,firstZeroX:firstZero?firstZeroX:null,physicalEnd,x,maxExcess,first:firstOrder,second:secondOrder}));
  return {memberId,axis,status,length:d.length,ends,intervals,
   peaks:peaks.map(p=>({sign:p.sign,first:p.first.value,second:p.second.value})),
   peakLimits:peaks.map(p=>endMoment(p.first.value,p.second.value,1.4).exceeds)};
 });
 need(rows.some(r=>r.intervals.length)===(status==='NG'));
 return rows;
}

export function offsetStability(m,set){
 return m.members.flatMap(member=>{
  const bars=m.designDetails.reinforcement.filter(d=>d.memberId===member.id);
  const result=evaluateRefinedDirectStability(m,member,bars,set);
  need(!result.incomplete&&result.designTransferAllowed===false);
  const moments=Object.entries(result.momentComparison.axes).map(([axis,a])=>({axis,diagnostic:a.diagnostic,peaks:a.peaks}));
  return offsetAxes(member.id,result.status,moments);
 });
}

// Validate coverage even when an archive has been rehashed outside the app.
export function offsetSummary(model,packet){
 need(packet?.sourceHash===frameHash(model)&&packet.designTransferAllowed===false&&packet.methodReviewRequired===true);
 requireEccentricReactions(model,packet.rows);
 const cases=new Map();
 for(const c of model.loadCombinations){
  if(c.type!=='strength')continue;
  const pattern=Object.keys(c.factors).find(id=>['EX','EX-NEG','EY','EY-NEG'].includes(id));
  if(pattern&&c.factors[pattern]===1)for(const e of [-.05,.05])cases.set(c.id+'|'+e,pattern);
 }
 const lengths=new Map(model.members.map(m=>{
  const a=model.nodes.find(n=>n.id===m.n1),b=model.nodes.find(n=>n.id===m.n2);
  return [m.id,Math.hypot(b.x-a.x,b.y-a.y,b.z-a.z)];
 }));
 need(cases.size===16&&lengths.size===39&&packet.rows.length===16);
 const s={cases:0,ng:0,axes:0,ngAxes:0,intervals:0,zeroes:0,columnEnds:0,
  overFive:0,endCount:0,endExcess:0,peakExcess:0,signReversals:0,zeroAndEnd:0,onlyEnds:0,other:0,
  designTransferAllowed:false,methodReviewRequired:true,largest:null};
 for(const {comboId,pattern,offset,axes} of packet.rows){
  const key=comboId+'|'+offset;
  need(cases.get(key)===pattern&&cases.delete(key)&&axes.length===78);
  const seen=new Set(),failed=new Set();
  for(const r of axes){
   const {memberId,axis,length,ends,intervals,peakLimits}=r,id=memberId+'|'+axis;
   need(!seen.has(id)&&['My','Mz'].includes(axis)&&Math.abs(length-lengths.get(memberId))<=1e-12&&
    ends.length===2&&peakLimits.length===2&&peakLimits.every(x=>typeof x==='boolean')&&Array.isArray(intervals));
   seen.add(id);s.axes++;
   need(r.peaks.length===2&&r.peaks.every(({sign,first,second},i)=>sign===(i?-1:1)&&
    first>=0&&second>=0&&peakLimits[i]===endMoment(first,second,1.4).exceeds));
   s.peakExcess+=peakLimits.filter(Boolean).length;
   if(intervals.length){failed.add(memberId);s.ngAxes++;}
   let last=-1;
   for(const p of intervals){
    need([p.start,p.end,p.x,p.maxExcess].every(Number.isFinite)&&typeof p.firstZero==='boolean'&&
     0<=p.start&&last<=p.start&&p.start<=p.x&&p.x<=p.end&&p.start<p.end&&p.end<=length+1e-12&&p.maxExcess>0);
    const lim=endMoment(p.first,p.second,1.4);
    need(lim.exceeds&&lim.extra===p.maxExcess&&p.physicalEnd===(p.start===0||Math.abs(p.end-length)<1e-12)&&
     (p.firstZero?Number.isFinite(p.firstZeroX)&&p.start<=p.firstZeroX&&p.firstZeroX<=p.end:p.firstZeroX===null));
    last=p.end;s.intervals++;
    if(p.firstZero)s.zeroes++;
    if(p.firstZero&&p.physicalEnd)s.zeroAndEnd++;
    if(!p.firstZero&&p.physicalEnd)s.onlyEnds++;
    if(!p.firstZero&&!p.physicalEnd)s.other++;
   }
   for(const [i,e] of ends.entries()){
    const {first,second,end,ratio,overLimit,overFive}=e,lim=endMoment(first,second,1.4);
    const column=memberId.startsWith('C');
    need(end==='ij'[i]&&ratio===lim.ratio&&overLimit===lim.exceeds&&e.signReversed===lim.signReversed&&
     overFive===(column?endMoment(first,second,1.05).exceeds:null));
    s.endCount++;
    if(e.signReversed)s.signReversals++;
    if(column)s.columnEnds++;
    if(overFive)s.overFive++;
    if(overLimit){
     need(intervals.some(p=>(i?Math.abs(p.end-length)<1e-12:p.start===0)&&p.maxExcess>=lim.extra-lim.tolerance));
     s.endExcess++;
     if(!s.largest||lim.extra>s.largest.extra)
      s.largest={comboId,offset,memberId,axis,end,first,second,ratio,extra:lim.extra};
    }
   }
  }
  need(axes.every(r=>r.status===(failed.has(r.memberId)?'NG':'OK')));
  s.ng+=failed.size;s.cases+=lengths.size;
 }
 need(!cases.size&&s.columnEnds===1152&&s.cases===624&&s.axes===1248&&s.endCount===2496);
 return s;
}

export function offsetRows(packet){
 return packet.rows.flatMap(({comboId,offset,pattern,axes})=>axes.map(a=>{
  const [i,j]=a.ends;
  return {comboId,offset,pattern,memberId:a.memberId,axis:a.axis,length:a.length,
   firstI:i.first,secondI:i.second,firstJ:j.first,secondJ:j.second,
   reversedI:i.signReversed,reversedJ:j.signReversed,
   overFiveI:i.overFive,overFiveJ:j.overFive,overLimitI:i.overLimit,overLimitJ:j.overLimit,
   positivePeakOver:a.peakLimits[0],negativePeakOver:a.peakLimits[1],
   intervals:a.intervals.length,zeroes:a.intervals.filter(p=>p.firstZero).length,
   maxExcess:Math.max(0,...a.intervals.map(p=>p.maxExcess))};
 }));
}
