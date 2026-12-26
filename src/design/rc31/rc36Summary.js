// The published example uses this same projection. Only precomputed
// values are rounded for display. Status derives from the full-precision run.
import {packet36} from './rc36Results.js';
import {require36 as need} from './rc36Fields.js';

const pick=(row,fields)=>Object.fromEntries(fields.split(' ').map(k=>{
 need(row[k]!==undefined,'MISSING_'+k);
 return [k,row[k]];
}));
const routes=fn=>Object.fromEntries(['direct','sway'].map(k=>[k,fn(k)]));

function frame(s){
 const {sweep:w,foundation:f}=s;
 return {stability:w.stability,conditional:w.conditional,
  methods:routes(k=>({...pick(w.all[k],'cases intervals zeroes vectorCases vectorIntervals five ends maxExcess peakOver'),
   worst:w.all[k].worstColumn.ratio,partial:f[k].partial,minFull:f[k].minFull,minAreaRatio:f[k].minAreaRatio,maxPressure:f[k].maxPressure})),
  centeredWidth:f.sensitivity?.B??null,adverseWidth:f.shifted?.B??null};
}

function steel(t){
 const d=t.geometry.find(g=>g.id==='D13');
 const gov=t.variants.find(v=>v.id==='D13').governing;
 const phases=d.hooks.phases;
 need(phases.length===2&&phases[0].length===6&&phases[0].every((p,i)=>p.ends.length===2&&
  p.ends.every((e,j)=>[135,90].includes(e.angle)&&phases[1][i].ends[j].bar===e.bar&&
   phases[1][i].ends[j].angle+e.angle===225)),'OPPOSITE_HOOKS');
 const hooks=phases[0].map((p,i)=>({
  label:'CT'+(i+1),axis:p.axis,offset:p.offsetMm,first:p.side,second:phases[1][i].side,
  angles:p.ends.map(x=>x.angle),tailMm:Math.min(...p.ends.map(x=>x.tailMm)),
  bars:p.ends.map(e=>e.bar),radiusMm:Math.min(...p.ends.map(x=>x.insideRadiusMm))}));
 return {d13:t.summary.d13,changes:t.changes,aggregate:pick(d.aggregate,'nominalMm requiredMm straightClearMm parallelLowerMm allParallelLowerMm parallelScreen crossingAndPlacement'),hooks,offsets:d.offsetsMm,
  hookGapMm:d.hooks.outerHookGapMm,steelYieldKN:d.hooks.yieldForceKN,
  rejection:t.rejected[0]?.upperGapMm??null,
  dense:t.geometry.find(g=>g.id==='dense')?.aggregate.straightClearMm??null,
  governing:pick(gov,'member axis method legs analysisKN plasticKN veKN puKN dMm tKNm closedVsKN reserveAtMm2 capacityKN remainingKN'),
  counts:[1,2,3].map(i=>d.columns.find(c=>c.floor===i).count),
  variants:t.variants.map(v=>pick(v,'id diameterMm legs pitchMm maxShear maxReserve shearNG reserveNG'))};
}

export function summary36(results){
 const packet=packet36(results),{position,stability:s,ties35:a,ties36:b,capacity}=results;
 need(packet.complete,'INCOMPLETE');
 const {reference,trial,restraint:r,offset:o}=s;
 const paired=routes(k=>{
  const x=position.summary[k],y=position.summary.trial[k];
  const summary=v=>pick(v,'cases columns axes intervals spanCases vectorCases onlyComponent firstZero maxExcess');
  const overlap=v=>pick(v,'shared bothClear fromDetail fromTrial both missed sharedMm');
  return {detail:summary(x.detail),R35:summary(x.R35),R36:summary(y.R36),
   to35:overlap(x),to36:overlap(y),newlyFlagged:y.newlyFlagged,cleared:y.cleared};
 });
 const sample=o.probes.find(p=>p.kind==='rounded'&&p.combo==='MIN-EY-P'&&p.member==='C112'&&p.axis==='Mz'&&p.end==='i');
 need(sample?.over14,'OFFSET_EXAMPLE');
 const w=position.rows.find(v=>v.combo==='MAX-WX-N'&&v.memberId==='BX11');
 need(w.trial.direct.common.length===1&&!w.trial.direct.fromDetail.exceeds&&!w.trial.direct.fromTrial.exceeds,'SHARED_EXAMPLE');
 const witness={member:w.memberId,combo:w.combo,axis:'Mz',cells:['detail','R35','R36'].map(name=>
  w[name].direct.Mz.map(z=>Object.fromEntries(['start','x','end'].map(f=>[f,z[f]*1000]))))};
 const endExample=reference.sweep.events.filter(t=>t.method==='direct').map(t=>
  pick(t,'comboId memberId axis end first second ratio'));
 const body={...packet,results:undefined,paired,witness,endExample,
  R35:frame(reference),R36:frame(trial),trialDesign:trial.design,dimensions:trial.dimensions,
  restraints:pick(r.summary,'directFive swayFive commonFive qAvailable qUnavailable unexcited unexcitedRootExceeds rootExceeds longSway shortBraced kMin kMax slendernessMin slendernessMax trialFive trialEnds14 trialDeltaMax'),
  stories:r.byStory.map(v=>pick(v,'story direction qAvailable qUnavailable unexcited directFive swayFive trialFive longSway deltaMax')),
  alternatives:Object.fromEntries(Object.entries(results.alternatives.models).map(([k,m])=>[k,m.summary])),
  offset:{...o.summary,sample},ties35:steel(a),ties36:steel(b),
  strength:routes(k=>Object.fromEntries(Object.entries(capacity.summary[k]).map(([name,m])=>[name,
   {n:m.n,ng:m.ng,max:m.highest.ratio,over14:m.over14}]))),issues:capacity.issues.length};
 return JSON.parse(JSON.stringify({...body,schema:'rc36-summary-v1'},(k,v)=>{
  if(typeof v!=='number')return v;
  need(Number.isFinite(v),'NONFINITE');
  return Number(v.toFixed(7));
 }));
}
