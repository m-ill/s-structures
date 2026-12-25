import {studyFrame,studyCases,RC35_FRAMES,require35 as need} from './rc35Models.js';
import {frame35,solve35} from './rc35Frame.js';
import {effectiveLengths,sections35} from './rc35Limits.js';
import {storyResults} from './rc35Stories.js';
import {transfer35,transferSolver} from './rc35Transfer.js';
import {strengthChecks} from './rc35Strength.js';
import {stationChecks} from './rc35Stations.js';
import {rc34DetailReview} from './rc34DetailReview.js';
import {group35} from './rc35Envelope.js';

const sum=(a,get)=>a.reduce((s,x)=>s+get(x),0);
const count=(a,get)=>a.filter(get).length;
const high=(a,get)=>a.reduce((s,x)=>Math.max(s,get(x)),0);
const extreme=(a,get)=>a.reduce((s,x)=>!s||get(x)>get(s)?x:s,null);

export function stationSummary(cases,method){
 const rows=cases.flatMap(c=>c[method].rows),joints=cases.flatMap(c=>c[method].joints);
 const columns=rows.filter(r=>r.column),beams=rows.filter(r=>!r.column);
 const cuts=rows.flatMap(r=>r.cuts);
 const comparisons=columns.flatMap(r=>r.local.magnified);
 const housing=rows.filter(r=>r.candidate!==null);
 const extrema=columns.flatMap(r=>r.local.extrema);
 const gov=extreme(rows,r=>r.governing.section);
 const c=cases.find(c=>c[method].rows.includes(gov));
 need(rows.length===39*cases.length&&joints.length===36*cases.length&&
  comparisons.length===joints.length&&cuts.length>0,'POINT_COUNT');
 return {memberCases:rows.length,points:sum(rows,r=>r.pointCount),
  intervals:cuts.length,zeroes:count(cuts,r=>r.zero),
  multipleCuts:count(cuts,r=>r.localSolutions>1),recoveredCuts:count(cuts,r=>r.recovered),
  lowerCuts:count(cuts,r=>r.lowerFound),axialCuts:count(cuts,r=>r.localSolutions===0),
  intervalIssues:sum(rows,r=>count(r.cuts,p=>!p.met||!r.commonMet)),
  maxCutSection:high(cuts,p=>p.section),maxSection:gov.governing.section,
  at:{comboId:c.comboId,offset:c.offset,memberId:gov.memberId,...gov.governing},
  maxBeamShear:high(beams,r=>Math.max(r.shearY,r.shearZ)),
  maxColumnShear:high(columns,r=>Math.max(r.shearY,r.shearZ)),
  maxColumnPitch:high(columns,r=>r.pitch),
  maxBeamTorsion:high(beams,r=>r.torsion),maxColumnTorsion:high(columns,r=>r.torsion),
  elasticIssues:count(rows,r=>!r.met),
  perimeterOver:count(rows,r=>r.plastic>1),perimeterMax:high(rows,r=>r.plastic),
  trialOver:count(housing,r=>r.candidate>1),trialMax:housing.length?high(housing,r=>r.candidate):null,
  trialMissing:rows.length-housing.length,trialCount:housing.length,
  jointCases:joints.length,jointBoundOpen:count(joints,r=>r.ratio>1),
  jointRelation:high(joints,r=>r.relation),panelBound:high(joints,r=>r.panel),
  aboveAxialLimit:count(joints,r=>r.applicable),axialCases:columns.length,
  selfWeightEnds:columns.length*2,selfWeightIssues:count(columns,r=>!r.local.weightMet),
  maxWeightSection:high(columns,r=>high(r.local.weightEnds,p=>p.section)),
  minChecks:comparisons.length,minimumGoverns:count(comparisons,r=>r.minimumGoverns),
  mcOver:count(comparisons,r=>r.over),mcOverByMinimum:count(comparisons,r=>r.over&&r.minimumGoverns),
  cornerTests:4*columns.length,cornerIssues:count(columns,r=>!r.local.boxMet),
  maxCorner:high(columns,r=>r.local.box.section),
  axisInterior:count(extrema,p=>p.axis!=='resultant'),
  vectorInterior:count(extrema,p=>p.axis==='resultant'),maxGain:high(extrema,p=>p.gain)};
}

// No edited book, submitted result or imported candidate can enter this pass.
export function stations35(trial='detail',progress=()=>{}){
 const model=studyFrame(trial),frame=frame35(model),solver=transferSolver(frame);
 const sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const details=rc34DetailReview(model),strength=strengthChecks(model,sections);
 need(Number.isInteger(details.summary?.projectionCrossings)&&details.candidate?.summary,'TRIAL_LAYOUT');
 const check=stationChecks(model,frame,sections,geometry,details);
 const dead=solve35(frame,{model,combo:model.loadCombinations.find(r=>r.id==='D-ONLY')}).first;
 progress(1,101,'GEOMETRY',0);
 const cases=studyCases(model,true).map((c,i)=>{
  const a=solve35(frame,c);
  const s=storyResults(frame,c,geometry,a,dead),t=transfer35(frame,solver,a,s);
  const alternative=method=>{
   const v=transfer35(frame,solver,a,s,method);
   const {columns,beams}=strength(frame,a,v,s);
   return {columnIssues:count(columns,r=>!r.met),beamIssues:count(beams,r=>!r.met),
    maxPmm:high(columns,r=>Math.max(r.i,r.j)),maxBeam:high(beams,r=>r.section),
    maxShear:high(beams,r=>Math.max(r.shearY,r.shearZ)),maxTorsion:high(beams,r=>r.torsion)};
  };
  const row={comboId:c.comboId,offset:c.offset,group:group35(i),
   deltaS7:alternative('deltaS7'),deltaCenter:alternative('deltaCenter'),
   direct:check(c,a,t,s,'direct'),sway:check(c,a,t,s,'sway')};
  progress(i+2,101,c.comboId,c.offset);
  return row;
 });
 const q=details.candidate;
 const geometryTrial={status:q.status,scheduleHash:q.scheduleHash,
  verifiedFaces:q.summary.verifiedFaces,verifiedColumns:q.summary.verifiedColumns,
  verifiedJoints:q.summary.verifiedJoints,sourceCrossings:details.summary.projectionCrossings,
  minBeamClearance:Math.min(...q.joints.map(j=>j.beamClearanceLowerBound))};
 const summary={direct:stationSummary(cases,'direct'),sway:stationSummary(cases,'sway')};
 for(const k of ['deltaS7','deltaCenter']){
  summary[k]={columnIssues:sum(cases,c=>c[k].columnIssues),beamIssues:sum(cases,c=>c[k].beamIssues),
   maxPmm:high(cases,c=>c[k].maxPmm),maxBeam:high(cases,c=>c[k].maxBeam),
   maxShear:high(cases,c=>c[k].maxShear),maxTorsion:high(cases,c=>c[k].maxTorsion)};
 }
 return {schema:'rc35-stations-v1',trial,sourceHash:RC35_FRAMES[trial],geometryTrial,summary,cases,
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',appliedToModel:false,
  designTransferAllowed:false,fabricationApproved:false,groundVerified:false};
}
