// Aggregate only the 18 strength combinations. Service combinations do not
// supply a strength/stability pass. All lengths in m and moments in kN.m.
const finite=Number.isFinite;
const match=(x,y)=>finite(x)&&finite(y)&&Math.abs(x-y)<=1e-12*Math.max(1,Math.abs(x),Math.abs(y));
const excess=p=>Math.abs(p.secondOrder)-1.4*Math.abs(p.firstOrder);
const over=p=>excess(p)>1e-9+1e-9*Math.max(Math.abs(p.firstOrder),Math.abs(p.secondOrder));
const side=p=>['left','right','point'].includes(p.side);
function requireEvidence(ok){
 if(!ok)throw Error('RC31_STABILITY_EVIDENCE_REQUIRED');
}
function verifyAxis(m,length){
 const d=m.diagnostic;
 requireEvidence(d&&match(d.length,length)&&d.length>0&&Array.isArray(d.ends)&&d.ends.length===2&&
  Array.isArray(d.intervals)&&Array.isArray(d.peakExcesses)&&typeof d.finiteSampleExcess==='boolean'&&
  Number.isInteger(m.exceedances)&&m.exceedances>=0&&!!d.intervals.length===!!m.exceedances&&
  m.peaks?.length===2&&m.peaks.every((p,i)=>p.sign===(i?-1:1)&&['first','second'].every(k=>
   finite(p[k]?.value)&&p[k].value>=0&&(p[k].value===0?p[k].x===null:finite(p[k].x)&&p[k].x>=0&&p[k].x<=d.length))));
 const valid=p=>p&&[p.x,p.firstOrder,p.secondOrder].every(finite)&&side(p)&&p.x>=0&&p.x<=d.length;
 requireEvidence(valid(m.control)&&match(m.control.excess,excess(m.control))&&
  d.ends.every((p,i)=>valid(p)&&p.x===(i?d.length:0)&&p.exceeds===over(p)&&p.physicalEnd===true&&match(p.excess,excess(p)))&&
  d.peakExcesses.every(p=>{
   if(!valid(p)||!over(p)||!p.exceeds||!['firstOrder','secondOrder'].includes(p.field))return false;
   const value=m.peaks.find(s=>s.sign===p.sign)?.[p.field==='firstOrder'?'first':'second'].value;
   return value>0&&p.sign*p[p.field]>0&&Math.abs(p.sign*p[p.field]-value)<=1e-9+1e-9*value;
  }));
 for(const [i,z] of d.intervals.entries()){
  requireEvidence(valid(z)&&[z.start,z.end,z.maxExcess].every(finite)&&
   z.start>=(d.intervals[i-1]?.end??0)&&z.start<z.end&&z.start<=z.x&&z.x<=z.end&&z.end<=d.length&&
   match(z.maxExcess,excess(z))&&over(z)&&
   typeof z.firstZero==='boolean'&&(z.firstZero?finite(z.firstZeroX)&&z.firstZeroX>=z.start&&z.firstZeroX<=z.end:z.firstZeroX===null)&&
   z.physicalEnd===(z.start===0&&d.ends[0].exceeds||z.end===d.length&&d.ends[1].exceeds));
 }
 requireEvidence(d.ends.every(p=>!p.exceeds||d.intervals.some(z=>z.physicalEnd&&z.start<=p.x&&z.end>=p.x)));
 for(const p of d.ends.filter(p=>p.exceeds))for(const field of ['firstOrder','secondOrder']){
  const sign=Math.sign(p[field]);
  if(!sign)continue;
  const peak=m.peaks.find(t=>t.sign===sign)[field==='firstOrder'?'first':'second'].value;
  if(peak-Math.abs(p[field])<=1e-9+1e-9*peak)
   requireEvidence(d.peakExcesses.some(q=>q.x===p.x&&q.field===field&&q.sign===sign));
 }
 requireEvidence(!d.intervals.length||over(m.control)&&d.intervals.some(z=>z.start<=m.control.x&&z.end>=m.control.x));
}

export function stabilityReview(model,rows){
 const combos=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const lengths=new Map(model.members.map(m=>{
  const a=nodes.get(m.n1),b=nodes.get(m.n2);
  return [m.id,Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)];
 }));
 const pending=new Set([...combos].flatMap(c=>[...lengths.keys()].map(id=>c+'|'+id)));
 const summary={comparedAxes:0,memberCases:0,exceedingAxes:0,intervals:0,firstZeroIntervals:0,
  physicalEndIntervals:0,otherIntervals:0,peakCases:0,finiteSampleCases:0,maximumWidth:0,
  totalWidth:0,maximumExcess:0,maximumEndAmplification:null,ends:[]};
 for(const row of rows){
  if(row.checkId!=='rc-stability'||!combos.has(row.comboId))continue;
  requireEvidence(pending.delete(row.comboId+'|'+row.entityId)&&row.moments?.length===2&&
   row.moments[0].axis==='My'&&row.moments[1].axis==='Mz'&&
   row.status===(row.moments.some(m=>m.exceedances)?'NG':'OK')&&!row.incomplete&&row.review);
  if(row.status==='NG')summary.memberCases++;
  if(row.moments.some(m=>m.diagnostic?.peakExcesses?.length))summary.peakCases++;
  if(row.moments.some(m=>m.diagnostic?.finiteSampleExcess))summary.finiteSampleCases++;
  for(const m of row.moments){
   verifyAxis(m,lengths.get(row.entityId));
   const {ends,intervals}=m.diagnostic;
   summary.comparedAxes++;
   if(intervals.length)summary.exceedingAxes++;
   for(const z of intervals){
    summary.intervals++;
    if(z.physicalEnd)summary.physicalEndIntervals++;
    if(z.firstZero)summary.firstZeroIntervals++;
    if(!z.physicalEnd&&!z.firstZero)summary.otherIntervals++;
    summary.maximumWidth=Math.max(summary.maximumWidth,z.end-z.start);
    summary.totalWidth+=z.end-z.start;
    summary.maximumExcess=Math.max(summary.maximumExcess,z.maxExcess);
   }
   for(const p of ends){
    if(p.exceeds)summary.ends.push({combo:row.comboId,id:row.entityId,axis:m.axis,...p});
    if(Math.abs(p.firstOrder)>1e-9)summary.maximumEndAmplification=Math.max(summary.maximumEndAmplification??0,Math.abs(p.secondOrder/p.firstOrder));
   }
  }
 }
 requireEvidence(!pending.size&&summary.comparedAxes===1404);
 return summary;
}

export function intervalCsv(before,selected){
 const rows=[['stage','combo','member','axis','start_m','end_m','width_mm','physical_end','first_zero','first_zero_m',
  'max_excess_kNm','x_m','side','first_kNm','second_kNm','peak_excess_on_axis','status']];
 for(const [stage,run] of [['before',before],['selected',selected]])for(const r of run.rows){
  if(r.checkId!=='rc-stability'||r.status!=='NG')continue;
  requireEvidence(r.moments?.length===2&&r.moments.every(m=>Array.isArray(m.diagnostic?.intervals)));
  for(const m of r.moments??[])for(const z of m.diagnostic.intervals){
   rows.push([stage,r.comboId,r.entityId,m.axis,z.start,z.end,(z.end-z.start)*1000,z.physicalEnd,z.firstZero,z.firstZeroX,
    z.maxExcess,z.x,z.side,z.firstOrder,z.secondOrder,!!m.diagnostic.peakExcesses.length,r.status]);
  }
 }
 return '\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
}
