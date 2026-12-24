import {prepareKdsSecondOrderProfiles} from '../rc/kdsSecondOrderStiffness.js';
import {prepareFlexuralAnalysisModel} from '../../compute/product/flexuralAnalysisProfile.js';
import {usePrismaticProjection} from '../../compute/product/kdsSecondOrderIteration.js';
import {prepareRefinedFrameServiceResponses,verifyRefinedFrameServiceResponses} from '../../compute/product/refinedFrameServiceResponses.js';
import {refineDirectFrameModel} from '../../solver/pdelta/refineFrameModel.js';
import {collapseDirectFrameResult} from '../../solver/pdelta/collapseFrameResult.js';
import {compareFrameRefinements} from '../../solver/pdelta/refinementComparison.js';
import {analyzeAll} from '../../solver/linear3dFirstOrder.js';
import {stableHash} from '../../core/stableHash.js';
import {workflowModelInput} from '../../core/workflowIdentity.js';
import {response} from './frameResponse.js';
import {extraCombinations,screenFirstOrder} from './shortFrameScreen.js';

const frameHash=model=>stableHash(workflowModelInput(model));

// Solve the full linear systems afresh. No force, deformation, scaled value or
// convergence flag is copied from the second-order run. Fixed RC31 frame only.
function prepareLinear(model){
 const sourceModelHash=frameHash(model),policy=prepareKdsSecondOrderProfiles(model);
 if(policy.members.length!==39||policy.members.some(m=>m.axialAreaFactor!==1||
    m.inertiaFactor!==(m.memberId.startsWith('C')?.7:.35)))throw Error('RC33_INERTIA_PROFILE');
 const prepared=prepareFlexuralAnalysisModel(model,{sourceModelHash,profiles:policy.profiles});
 usePrismaticProjection(prepared);
 prepared.model.analysisSettings.pDeltaMethod='off';
 return {prepared,sourceModelHash,policy};
}

export function linearProfileHash(model){
 return prepareLinear(model).prepared.profileHash;
}

export function linearSolver(model){
 const {prepared,sourceModelHash,policy}=prepareLinear(model);
 const meshes=new Map();
 return combo=>{
  let previous;
  for(const divisions of [3,4,6,8]){
   if(!meshes.has(divisions))meshes.set(divisions,refineDirectFrameModel(prepared.model,{preserveUniform:true,divisions}));
   const mesh=meshes.get(divisions),raw=analyzeAll(mesh.model,combo.factors);
   if(!raw.ok)throw Error('RC33_LINEAR_SOLVE '+combo.id+' '+raw.reason);
   const set=collapseDirectFrameResult(mesh,raw);
   set.memberServiceResponses=prepareRefinedFrameServiceResponses(mesh,raw);
   const delta=previous&&compareFrameRefinements(previous,set,.01,{memberNorm:true});
   if(delta?.converged){
    if(!verifyRefinedFrameServiceResponses(set,divisions))throw Error('RC33_LINEAR_SERVICE '+combo.id);
    set.method='off';
    set.combo=structuredClone(combo);
    set.stiffnessProvenance={sourceModelHash,stiffnessMode:'rc33-linear-specified-inertia',
     appliedProfileHash:prepared.profileHash,frameRefinement:{divisions,previousDivisions:previous.divisions,...delta},
     memberFactors:policy.members,localMagnifierApplied:false};
    return set;
   }
   previous=set;
   previous.divisions=divisions;
  }
  throw Error('RC33_MESH_CONVERGENCE '+combo.id);
 };
}

export async function solveLinearCases(model,{pass,profileHash,signal,onProgress}){
 const check=()=>{if(signal?.aborted)throw Error('CANCELLED');};
 const source=frameHash(model),solve=linearSolver(model);
 const byCombo={},responses=[],extra=[],components=extraCombinations(model);
 const total=model.loadCombinations.length+components.length;
 for(const combo of [...model.loadCombinations,...components]){
  check();
  const set=solve(combo),r=response(model,set);
  if(r.profileHash!==profileHash)throw Error('RC33_DIRECT_PROFILE_CHANGED');
  if(combo.type){byCombo[combo.id]=set;responses.push(r);}
  else extra.push({...r,factors:combo.factors});
  onProgress({stage:'linear',pass,comboId:combo.id,total,done:responses.length+extra.length});
  await new Promise(resolve=>setTimeout(resolve,0));
 }
 check();
 if(frameHash(model)!==source)throw Error('RC33_MODEL_CHANGED');
 const screen=screenFirstOrder(model,{responses,extra});
 return {byCombo,extra,screen};
}
