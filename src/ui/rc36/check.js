import {example36 as d} from './example.js';
export function compareStep36(step,v){
 function check(a,b){
  if(typeof a!=='number'||!Number.isFinite(a)||!Number.isFinite(b)||
   Math.abs(a-b)>(Number.isInteger(b)?0:4e-7))throw Error('공개 검산 수치와 차이가 있습니다. '+step);
 }
 for(const k of ['direct','sway']){
  if(step==='position'){
   const s=v.summary[k],t=v.summary.trial[k];
   for(const m of ['detail','R35','R36']){
    const g=(m==='R36'?t:s)[m];
    for(const [field,b]of Object.entries(d.paired[k][m]))check(g[field],b);
   }
   check(s.shared,d.paired[k].to35.shared);
   check(t.shared,d.paired[k].to36.shared);
  }
  if(step==='stability'){
   for(const [m,r]of [['R35',v.reference],['R36',v.trial]]){
    const s=r.sweep.all[k],f=d[m].methods[k];
    for(const field of ['cases','intervals','zeroes','vectorCases','vectorIntervals','five','ends','maxExcess','peakOver'])
     check(s[field],f[field]);
    check(r.foundation[k].partial,f.partial);
    check(r.sweep.stability.qMax,d[m].stability.qMax);
   }
   check(v.offset.summary.rounded.over14,d.offset.rounded.over14);
   check(v.restraint.summary.directFive,d.restraints.directFive);
  }
  if(step==='alternatives')for(const [name,m]of Object.entries(d.alternatives)){
   const current=v.models[name].summary;
   for(const group of ['basis','all']){
    const q=current[group][k],target=m[group][k];
    for(const field of ['component','clear','vector'])
     for(const flag of ['from','to','added','removed'])check(q[field][flag],target[field][flag]);
    for(const field of ['intervals','five','ends','maxColumn','common','overlap'])check(q[field],target[field]);
   }
   check(current.partial[k],m.partial[k]);
  }
  if(step==='capacity')for(const [name,r]of Object.entries(d.strength[k])){
   const q=v.summary[k][name];check(q.highest.ratio,r.max);
   for(const field of ['n','ng','over14'])check(q[field],r[field]);
  }
 }
 if(step.startsWith('ties')){
  const x=d[step];
  check(v.variants.length,x.variants.length);
  for(const q of x.variants){
   const a=v.variants.find(r=>r.id===q.id);
   for(const key of ['maxShear','maxReserve','shearNG','reserveNG','legs','pitchMm'])check(a[key],q[key]);
  }
  check(v.summary.d13.minGapMm,x.d13.minGapMm);
  for(const [i,a]of x.d13.panelConfinement.scenarios.entries())
   check(v.summary.d13.panelConfinement.scenarios[i].panelNG,a.panelNG);
 }
}
