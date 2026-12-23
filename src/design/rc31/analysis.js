import {runRcServiceIteration} from '../../compute/product/rcServiceIteration.js';
import {stableHash} from '../../core/stableHash.js';
import {workflowModelInput} from '../../core/workflowIdentity.js';

export const frameHash=model=>stableHash(workflowModelInput(model));

export async function solveRc31Combo(model,comboId,{signal}={}){
 const run=await runRcServiceIteration(model,{comboIds:[comboId],signal,
  stiffnessMode:'kds-elastic-second-order',prismaticStudy:true,
  tolerance:1e-9,spatialTolerance:.01,maxRefinements:3});
 const set=run.analysis?.byCombo?.[comboId];
 if(!run.ok||!run.converged||!set?.ok||!run.spatialConverged||
    !set.secondOrderTrace?.converged||set.secondOrderTrace.limitationCodes.length||
    !set.stiffnessProvenance?.frameRefinement?.converged||run.sourceModelHash!==frameHash(model))
  throw Error(comboId+' '+(run.reason||'RC31_UNVERIFIED_ANALYSIS')+' '+JSON.stringify(run.spatialTrace?.[comboId]?.at(-1)));
 return set;
}
