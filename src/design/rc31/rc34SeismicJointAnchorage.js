import {evaluateJointHookAnchorage} from '../connection/jointHookAnchorage.js';
import {largest,requireJoint} from './rc34SeismicJointSection.js';

// KDS 14 20 80 §§4.6.1(3)–(4), 4.6.4 and KDS 14 20 52 §4.1.3.
// Count each aligned through pair once. Check the same straight bars
// for reversed compression using only the confined length. The upper
// pour-depth multiplier is already used in the joint tension routine.
export function jointAnchorageEvidence(model,sections) {
 const through=[],straight=[],pairs=new Set();
 for(const j of model.designDetails.connections){
  const result=evaluateJointHookAnchorage(model,j);
  requireJoint(result.status==='OK'&&result.checks?.length,'ANCHORAGE_REQUIRED');
  for(const r of result.checks){
   const m=sections.get(r.memberId),bar=m?.bars?.[r.barIndex-1];
   const id=j.nodeId+'|'+r.memberId+'|'+r.barIndex;
   requireJoint(bar&&!m.column&&!pairs.has(id)&&r.status==='OK'&&Number.isFinite(r.ratio),
    'ANCHORAGE_PATH');
   pairs.add(id);
   const key={node:j.nodeId,member:r.memberId,bar:r.barIndex};
   if(r.anchoragePath==='through'){
    through.push({...key,columnDepth:r.columnDepth,required:r.requiredDepth,ratio:r.ratio});
    continue;
   }
   requireJoint(r.anchoragePath==='straight'&&r.farFaceReached&&r.contained&&r.pourFactor===3.5&&
    r.coreLength>0&&Number.isFinite(r.farReach)&&Math.abs(2*r.farReach-r.coreLength)<1.1e-8&&r.available>0&&r.outsideFactor===1.6,'STRAIGHT_BAR_SCOPE');
   const compression=Math.max(.2,.25*bar.diameter*m.fy/Math.sqrt(m.fc),.043*bar.diameter*m.fy);
   straight.push({...key,ratio:r.ratio,tension:r.required,available:r.available,physical:r.physicalLength,
    compression,core:r.coreLength,compressionRatio:compression/r.coreLength});
  }
 }
 const expected=[...sections.values()].filter(m=>!m.column).reduce((n,m)=>n+2*m.bars.length,0);
 requireJoint(through.length>0&&straight.length>0&&straight.length+2*through.length===expected,
  'ANCHORAGE_COUNT');
 const tension=largest(straight,v=>v.ratio),compression=largest(straight,v=>v.compressionRatio);
 const crossing=largest(through,v=>v.ratio);
 return {straightBars:straight.length,throughPairs:through.length,ends:expected,tension,compression,crossing,
  // All straight tips of the example coincide with the far core face.
  // Development surplus cannot be used to shorten those bars.
  noShorteningEnds:straight.length,minDevelopmentSurplus:Math.min(...straight.map(r=>r.available-r.tension)),
  status:Math.max(tension.ratio,compression.compressionRatio,crossing.ratio)>1?'NG':'OK',
  methodReviewRequired:true,designTransferAllowed:false};
}

// Keep material-test evidence separate from the 1.25fy sectional force
// assumption. Nominal model grades are not mill certificates.
export function seismicEvidence(cages,summary) {
 return [
  {id:'steel',clause:'142080 4.1.5(1)–(3)',status:'NOT_CHECKED',
   reason:'SEISMIC_S_GRADE_OR_MEASURED_YIELD_AND_TENSILE_RESULTS_REQUIRED',
   nominalFy:400,tieFy:500,probableTensionYield:500,actualStrengthRatioMinimum:1.25},
  {id:'member-shear',clause:'142080 1.5, 4.4.4, 4.5.5',status:summary.candidateExceeded===null?
    'NOT_CHECKED':summary.candidateExceeded?'NG':'OK',
   basis:'1.25fy tensile law, phi=1, both signs, clear span, factored gravity and Vc=0',
   cases:summary.memberCases,earthquakeCases:summary.earthquakeCases},
  {id:'column-beam',clause:'142080 4.5.1–2',status:summary.thresholdCases?'NOT_CHECKED':'N_A',
   reason:summary.thresholdCases?'COLUMN_AXIAL_THRESHOLD_EXCEEDED':'AXIAL_THRESHOLD_NOT_REACHED',
   supplementalBound:summary.columnBeam,slabSteelIncluded:false},
  {id:'panel',clause:'142080 1.5, 4.6.1(1)–(2), 4.6.3',status:'NOT_CHECKED',
   reason:'SIGNED_EQUILIBRIUM_AND_SLAB_PARTICIPATION_REVIEW_REQUIRED',supplementalBound:summary.panel},
  {id:'bar-ends',clause:'142080 4.6.1(3)–(4), 4.6.4 and 142052 4.1.3',status:summary.anchorage.status,
   straightBars:summary.anchorage.straightBars,throughPairs:summary.anchorage.throughPairs},
  {id:'torsion',clause:'142022 4.4.1, 4.5.1–2',status:summary.torsionReview?'NOT_CHECKED':'OK',
   basis:'Elastic torsion neglect threshold. Additional transverse allocation is a sensitivity only',
   fullTorsionDesign:false},
  {id:'detailing',clause:'142080 4.4.3, 4.5.4, 4.6.2',status:'NOT_CHECKED',
   reason:cages?'CANDIDATE_CAGE_APPLICATION_AND_CONSTRUCTION_REVIEW_REQUIRED':'VERIFIED_CANDIDATE_CAGE_REQUIRED'}
 ];
}
