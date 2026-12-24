// Additional factored eccentric cases for the foundation and frame.
// Direct second-order solutions must not be superposed.
import {offsetStability} from './rc34OffsetStability.js';
import {eccentricModel} from './rc34Seismic.js';
import {response} from './frameResponse.js';
import {frameHash,solveRc31Combo} from './analysis.js';
import {linearSolver,linearProfileHash} from './linearSolver.js';
import {requireBase as need} from './rc34BaseStrength.js';
import {verifyMemberActions} from './linearActions.js';

export async function baseSeismic(model,{signal,onProgress=()=>{},solve=solveRc31Combo,concurrency=1}={}){
 const baseHash=frameHash(model),tasks=[];
 for(const combo of model.loadCombinations){
  const pattern=Object.keys(combo.factors).find(k=>['EX','EX-NEG','EY','EY-NEG'].includes(k));
  if(!pattern)continue;
  need(combo.type==='strength'&&combo.factors[pattern]===1,'OPTION_SEISMIC_FACTOR');
  for(const offset of [-.05,.05])tasks.push({pattern,combo,offset});
 }
 need(tasks.length===16&&Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=8,'OPTION_SEISMIC_SCOPE');
 const rows=new Array(tasks.length);
 let cursor=0,done=0;
 const progress=comboId=>onProgress({pass:'detail',stage:'base-seismic',done,total:tasks.length,comboId});
 async function consume(){
  while(cursor<tasks.length){
   if(signal?.aborted)throw Error('CANCELLED');
   const index=cursor++,{pattern,combo,offset}=tasks[index];
   const m=eccentricModel(model,pattern,offset),sourceHash=frameHash(m);
   const set=await solve(m,combo.id,{pass:'base-seismic',signal});
   need(set.ok&&set.secondOrderTrace?.converged&&!set.secondOrderTrace.limitationCodes.length,'SEISMIC_CONVERGENCE');
   const direct=response(m,set),linear=response(m,linearSolver(m)(combo));
   verifyMemberActions(m,linear,combo);
   const compact=r=>{
    need(r.id===combo.id&&r.mesh.converged&&r.reactions.length===6&&
     r.profileHash===linearProfileHash(m),'OPTION_SEISMIC_MESH');
    return {mesh:r.mesh.divisions,reactions:r.reactions};
   };
   const axes=offsetStability(m,set);
   need(sourceHash===frameHash(m),'OPTION_MODEL_CHANGED');
   rows[index]={sourceHash,pattern,offset,comboId:combo.id,direct:compact(direct),linear:compact(linear),
    axes};
   done++;progress(combo.id);
  }
 }
 progress();
 await Promise.all(Array.from({length:concurrency},consume));
 need(baseHash===frameHash(model)&&done===tasks.length,'OPTION_SEISMIC_COMPLETE');
 return {sourceHash:baseHash,rows,designTransferAllowed:false,methodReviewRequired:true};
}
