// Same physical column, axis and end at the same load and eccentricity.
// Compare each method to the first-order moment, never to another second-order
// estimate. The diagnostic does not change a restraint route or a design verdict.
import {endMoment} from './rc34EndMoment.js';
import {amplifiedEnds} from './rc35Limits.js';
import {require35 as need} from './rc35Models.js';

const count=()=>({over:0,alsoDirect:0,zeroShear:0});
const methods=['direct','sway','ei7','center'];
const tally=()=>Object.fromEntries(methods.map(k=>[k,count()]));

export function fiveEnds35(s,q){
 const variants={direct:q.direct,sway:amplifiedEnds(q.locked,q.sway,s.deltaS),
  ei7:amplifiedEnds(q.locked,q.sway,s.deltaS7),center:amplifiedEnds(q.locked,q.sway,s.deltaCenter)};
 return [0,1].map(i=>{
  const a=q.first[i],v={};
  for(const k of methods){
   const m=variants[k][i];
   v[k]={moment:m,...endMoment(a,m,1.05)};
  }
  need(q.overFive[i]===v.direct.exceeds&&q.amplified[i]===v.sway.moment,'FIVE_ACTION');
  return v;
 });
}

export function five35(r){
 const totals=tally(),byStory=new Map(),events=[],seen=new Set();
 const drift={thresholdM:1e-10,zeroShear:0,horizontalOnly:0,gravityOnly:0,combined:0,combinedOnly:0};
 r.cases.forEach((c,index)=>{
  need(c.stories.length===6&&new Set(c.stories.map(s=>s.story+s.direction)).size===6,'FIVE_STORIES');
  for(const s of c.stories){
   need(c.comboId===s.comboId&&c.offset===s.offset&&[1,2,3].includes(s.story)&&
    ['X','Y'].includes(s.direction),'FIVE_IDENTITY');
   const key=s.story+s.direction;
   if(!byStory.has(key))byStory.set(key,{story:s.story,direction:s.direction,totals:tally()});
   const block=byStory.get(key);
   const zero=s.Vu===0;
   need(Number.isFinite(s.Vu)&&zero===(s.Q===null)&&s.columns.length===6&&
    [s.delta0,s.deltaGravity,s.deltaTotal].every(v=>Number.isFinite(v)&&v>=0),'FIVE_STATE');
   if(zero){
    drift.zeroShear++;
    if(s.delta0>drift.thresholdM)drift.horizontalOnly++;
    if(s.deltaGravity>drift.thresholdM)drift.gravityOnly++;
    if(s.deltaTotal>drift.thresholdM){
     drift.combined++;
     if(s.delta0<=drift.thresholdM)drift.combinedOnly++;
    }
   }
   for(const q of s.columns)fiveEnds35(s,q).forEach((result,j)=>{
    need(q.axis===(s.direction==='Y'?'My':'Mz'),'FIVE_AXIS');
    const end=j?'j':'i',id=[c.comboId,c.offset,q.memberId,q.axis,end].join('|');
    need(!seen.has(id),'FIVE_DUPLICATE');
    seen.add(id);
    const flags={};
    for(const k of methods){
     flags[k]=result[k].exceeds;
     if(!flags[k])continue;
     for(const row of [totals[k],block.totals[k]]){
      row.over++;
      if(result.direct.exceeds)row.alsoDirect++;
      if(zero)row.zeroShear++;
     }
    }
    if(Object.values(flags).some(Boolean))events.push({index,comboId:c.comboId,offset:c.offset,
     memberId:q.memberId,axis:q.axis,end,...flags});
   });
  }
 });
 need(seen.size===7200&&byStory.size===6&&drift.zeroShear===r.summary.qUnavailable&&
  drift.horizontalOnly===r.summary.zeroShearMovement&&totals.direct.over===r.summary.five&&
  totals.direct.zeroShear===r.summary.fiveZeroShear,'FIVE_TOTALS');
 return {scope:'column-end-5-percent-sensitivity',restraintBasis:'direct',pairs:seen.size,
  totals,uniquePrimary:totals.direct.over+totals.sway.over-totals.sway.alsoDirect,drift,
  byStory:[...byStory.values()],events};
}
