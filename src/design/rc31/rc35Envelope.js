// Numerical evidence for the frozen three-storey study, never an approval.
// A member-combination is counted once, even with multiple failing axes,
// crossings, or ends. Keep four distinct denominators in every table.
import {endMoment} from './rc34EndMoment.js';
import {storyEnvelope} from './rc35Stories.js';
import {require35 as need} from './rc35Models.js';

const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0);
const mx=(a,f)=>a.reduce((s,x)=>Math.max(s,f(x)),-Infinity);
const critical=r=>({comboId:r.comboId,offset:r.offset});
export const RC35_GROUPS=Object.freeze(['base','offset','extra','extraOffset']);
export function group35(i){
 need(Number.isInteger(i)&&i>=0&&i<100,'INDEX');
 return RC35_GROUPS[i<18?0:i<34?1:i<76?2:3];
}

function actions(cases,method){
 const out={memberCases:0,axes:0,intervals:0,zeroes:0,peakExceeds:0,ends:0,
  columnEnds:0,beamEnds:0,undefinedRatios:0,undefinedOver:0,maxExcess:null,maxEndRatio:null};
 for(const c of cases)for(const m of c.members){
  let hit=false;
  for(const r of m.axes){
   const q=r[method],values=method==='direct'?r.second:r.amplified;
   const ref={...critical(c),memberId:m.memberId,axis:r.axis};
   if(q.intervals){
    hit=true;out.axes++;out.intervals+=q.intervals;out.zeroes+=q.zeroes;
    if(!out.maxExcess||q.excess>out.maxExcess.excess)
     out.maxExcess={...ref,x:q.x,excess:q.excess,before:q.before,after:q.after};
   }
   if(q.peakExceeds)out.peakExceeds++;
   for(const i of [0,1]){
    const {ratio,exceeds}=endMoment(r.first[i],values[i],1.4);
    need(q.ends[i]===exceeds,'END_MISMATCH');
    if(ratio===null){out.undefinedRatios++;if(exceeds)out.undefinedOver++;}
    if(exceeds){
     out.ends++;
     if(m.memberId.startsWith('C'))out.columnEnds++;else out.beamEnds++;
    }
    if(ratio!==null&&(!out.maxEndRatio||ratio>out.maxEndRatio.ratio))
     out.maxEndRatio={...ref,end:i?'j':'i',ratio,first:r.first[i],moment:values[i]};
   }
  }
  if(hit)out.memberCases++;
 }
 return out;
}

export function envelope35(cases){
 const stories=cases.flatMap(c=>c.stories),columns=stories.flatMap(s=>s.columns);
 const known=stories.filter(s=>s.Q!==null);
 const transfer=cases.map(c=>c.transfer);
 const beams=cases.flatMap(c=>c.strength.beams),pm=cases.flatMap(c=>c.strength.columns);
 const failures=rows=>rows.filter(r=>!r.met).length;
 const axialLimit=columns.filter(c=>c.braced.delta===null||c.braced.deltaUpper===null).length;
 need(known.length>0&&stories.length===6*cases.length&&columns.length===36*cases.length&&
  beams.length===21*cases.length&&pm.length===18*cases.length&&!axialLimit,'COVERAGE');
 return {cases:cases.length,memberCases:cases.length*39,storyDirections:stories.length,
  qCount:known.length,qUnavailable:stories.length-known.length,qMax:mx(known,s=>s.Q),
  edgeQMax:mx(known,s=>s.edgeQ),qOver:known.filter(s=>!s.byQ).length,
  zeroShearMovement:stories.filter(s=>s.Q===null&&s.delta0>1e-10).length,
  five:sum(stories,s=>s.overFive),fiveZeroShear:sum(stories,s=>s.Q===null?s.overFive:0),
  unexcited:stories.filter(s=>s.route==='NO_EXCITATION').length,
  neither:stories.filter(s=>s.route==='SWAY').length,
  endEvidence:stories.filter(s=>s.byEnd).length,deltaMax:mx(stories,s=>s.deltaS),
  altMax:mx(stories,s=>s.deltaS7),centerMax:mx(stories,s=>s.deltaCenter),
  bracedChecks:columns.length,shortBraced:columns.filter(c=>c.braced.shortBraced).length,
  mcAboveRaw:columns.filter(c=>c.braced.exceedsRaw).length,
  mcMinimumAbove:columns.filter(c=>c.braced.exceedsRaw&&c.braced.minimumGoverns).length,
  minimumGoverns:columns.filter(c=>c.braced.minimumGoverns).length,
  maxDeltaNs:mx(columns,c=>c.braced.delta),maxDeltaNsUpper:mx(columns,c=>c.braced.deltaUpper),
  maxSplitDifference:mx(columns,c=>c.splitGap),
  equilibrium:mx(transfer,t=>Math.max(t.jointError,t.globalError,t.axialError,t.elementError)),
  maxIterations:mx(cases,c=>c.iterations),axialResidual:mx(cases,c=>c.axialResidual),
  direct:actions(cases,'direct'),sway:actions(cases,'sway'),
  sensitivity:Object.fromEntries(['deltaS7','deltaCenter'].map(method=>{
   const rows=cases.map(c=>c.sensitivity[method]);
   return [method,{ends:sum(rows,r=>r.failures.length),undefinedOver:sum(rows,r=>r.undefinedOver),maxRatio:mx(rows,r=>r.maxRatio)}];
  })),
  strength:{columns:pm.length,ends:pm.length*2,columnIssues:failures(pm),
   beams:beams.length,positions:sum(beams,b=>b.positions),beamIssues:failures(beams),
   maxPmm:mx(pm,r=>Math.max(r.i,r.j)),maxBeam:mx(beams,b=>b.section),
   maxShear:mx(beams,b=>Math.max(b.shearY,b.shearZ)),maxTorsion:mx(beams,b=>b.torsion)},
  stories:storyEnvelope(stories)};
}
