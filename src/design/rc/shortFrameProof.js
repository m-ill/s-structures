import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';

// A book, a JSON response or a caller-supplied "braced" flag cannot opt a
// general frame into this study. Only fresh in-process solves of both fixed
// pilot variants can acquire the proof, and only during their evaluation.
const issued=new WeakMap();
export function shortFrameProof(model,set){
 const record=issued.get(set);
 return record&&record.model===model&&set.method==='off'?record:null;
}
export function shortFrameCheck(proof,member){
 const {screen}=proof,rows=screen.columns.filter(c=>c.memberId===member.id);
 const common={method:'rc33-first-order-short-frame',spliceLayoutIndependent:true,
  qualification:'fixed-frame-slenderness-screen-only',globalStabilityQualified:false,
  designTransferAllowed:false,localMagnifierApplied:false,
  codeReferences:getKcscRuleSources(['142020']).map(r=>({...r,clause:'4.4.1(1),(3),(4); 4.4.5(3); 4.4.6(5)'}))};
 if(!screen.eligible)return {...common,status:'NOT_CHECKED',ratio:null,reason:'RC33_FIRST_ORDER_ELIGIBILITY_REQUIRED'};
 if(!rows.length&&member.id.startsWith('B'))return {...common,status:'N_A',ratio:null,
  reason:'RC33_DIAPHRAGM_BEAM_AXIAL_COMPATIBILITY',maxBeamAxial:screen.maxBeamAxial};
 if(rows.length!==2)throw Error('RC33_COLUMN_DIRECTIONS');
 const demand=Math.max(...rows.map(c=>c.slenderness)),capacity=screen.limitSlenderness;
 return {...common,status:'OK',ratio:demand/capacity,demand,capacity,axes:rows,
  reason:'RC33_SHORT_COLUMN_SCREEN_SATISFIED',methodReviewRequired:true};
}

export async function withShortFrameAnalysis(model,options,evaluate){
 const {solveLinearCases}=await import('../rc31/linearSolver.js');
 const {byCombo,extra,screen}=await solveLinearCases(model,options);
 const sets=Object.values(byCombo);
 for(const set of sets)issued.set(set,{model,screen,mesh:set.stiffnessProvenance.frameRefinement});
 try{return {...await evaluate(byCombo),extra};}
 finally{for(const set of sets)issued.delete(set);}
}
