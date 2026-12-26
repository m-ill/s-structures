// Each result keeps separate denominators for load cases, member-cases,
// axes, physical ends and open intervals. No ratios are used for flags.
import {vector36,require36 as need} from './rc36Fields.js';
import {endMoment} from './rc34EndMoment.js';
import {group35} from './rc35Envelope.js';

const axes=['My','Mz'],methods=['direct','sway'];
const {abs,max}=Math;
const count=rows=>rows.filter(Boolean).length;
const blank=()=>({cases:0,axes:0,intervals:0,zeroes:0,vectorCases:0,vectorIntervals:0,
 five:0,ends:0,endsUndefined:0,peakOver:0,worstColumn:null,maxExcess:0});
const add=(a,b)=>{for(const k of Object.keys(a)){
 if(k==='maxExcess'){a[k]=max(a[k],b[k]);continue;}
 if(k==='worstColumn'){
  if(b[k]&&(!a[k]||a[k].ratio<b[k].ratio))a[k]=b[k];
  continue;
 }
 a[k]+=b[k];
}};

function sweepCase(record,method,events,vectorZones){
 const {comboId,offset,members}=record;
 const item=blank(),direct=method==='direct';
 need(members.length===39&&new Set(members.map(m=>m.memberId)).size===39,'MEMBERS');
 for(const m of members){
  const {memberId,axes:ax}=m,column=memberId.startsWith('C');
  const vec=vector36(m.length,ax[0],ax[1],direct?'mesh':'amplified');
  const id={comboId,offset,memberId,method};
  if(vec.length){
   item.vectorCases++;
   item.vectorIntervals+=vec.length;
   if(direct)vectorZones.push({...id,intervals:vec});
  }
  item.cases+=Number(ax.some(t=>t[method].intervals));
  for(const [i,t]of ax.entries()){
   const q=t[method],axis=axes[i];
   need(t.axis===axis&&q.zeroes<=q.intervals,'AXIS');
   item.axes+=Number(q.intervals>0);
   item.intervals+=q.intervals;
   item.zeroes+=q.zeroes;
   item.maxExcess=max(item.maxExcess,q.excess??0);
   item.peakOver+=Number(q.peakExceeds);
   for(const k of [0,1]){
    const first=t.first[k],second=(direct?t.second:t.amplified)[k];
    const {ratio,exceeds:over}=endMoment(first,second,1.4);
    const five=column&&endMoment(first,second,1.05).exceeds;
    need(q.ends[k]===over,'END_FLAG');
    if(ratio===null)item.endsUndefined++;
    const point={...id,axis,end:'ij'[k],first,second,ratio,five,over};
    if(column&&ratio!==null&&(!item.worstColumn||ratio>item.worstColumn.ratio))item.worstColumn=point;
    if(over||five)events.push(point);
    if(five)item.five++;
    if(over)item.ends++;
   }
  }
 }
 return item;
}

export function sweep36(cases){
 need(cases.length===100&&new Set(cases.map(r=>r.comboId+'|'+r.offset)).size===100,'SWEEP');
 const basis={direct:blank(),sway:blank()},all={direct:blank(),sway:blank()};
 const events=[],vectorZones=[];
 const combos=cases.map((c,i)=>{
  const row={comboId:c.comboId,offset:c.offset,group:group35(i)};
  for(const method of methods){
   row[method]=sweepCase(c,method,events,vectorZones);
   add(all[method],row[method]);
   if(i<18){need(c.offset===0,'CENTRED');add(basis[method],row[method]);}
  }
  return row;
 });
 const stories=cases.flatMap(v=>v.stories),cols=stories.flatMap(s=>s.columns);
 need(stories.length===600&&cols.length===3600&&
  all.direct.five===stories.reduce((n,s)=>n+s.overFive,0),'FIVE');
 const known=stories.filter(s=>s.Q!==null);
 const stability={qAvailable:known.length,qUnavailable:600-known.length,qMax:max(...known.map(s=>s.Q)),
  qAboveLimit:count(known.map(s=>s.byQ===false)),unexcited:count(stories.map(s=>s.unexcited)),
  neither:count(stories.map(s=>s.route==='SWAY')),shortBraced:count(cols.map(c=>c.braced.shortBraced)),
  deltaMax:max(...stories.map(s=>s.deltaS)),deltaNsMax:max(...cols.map(c=>c.braced.delta))};
 const conditional=all.direct.five===0&&stability.shortBraced===3600;
 return {basis,all,stability,events,combos,vectorZones,conditional,
  bracingAccepted:false,kAccepted:false,sourceRowsReclassified:0};
}

export function match36(position,sweep,name){
 for(const method of methods){
  const ref=name==='R35'?position.summary[method].R35:position.summary.trial[method].R36;
  const v=sweep.basis[method];
  for(const k of ['cases','axes','intervals','vectorCases','vectorIntervals'])
   need(v[k]===ref[k],'MATCH_'+k);
  need(v.zeroes===ref.firstZero&&abs(v.maxExcess-ref.maxExcess)<1e-9,'MATCH_ZERO');
 }
}
