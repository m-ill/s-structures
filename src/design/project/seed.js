// A new unreinforced input may be seeded by the existing section optimiser.
// Never run an independent layout over provided records or adopt unexplained
// mass-dependent loads. A new project pass always checks the complete model.
import {verifySeedLocks} from './legacyLocks.js';
import {runDesign} from '../engine/index.js';
import {DESIGN_VERSION} from '../engine/input.js';
import {proposalLimit,proposedModel,verifyProposal} from '../engine/proposedModel.js';
import {reviewRequest} from '../engine/stored.js';
import {select,requireProject as ensure} from './contract.js';

const geometry=r=>select(r.spec,'b h diameter spacing side top bottom tie material kind fy fyt sectionId');
export function seedProject(base,request,progress){
 const model=base.model;
 ensure(!['reinforcement','splices','connections','foundations'].some(k=>model.designDetails?.[k]?.length),
  'PROJECT_EXISTING_DETAILS_PROTECTED');
 const {basis,seedRequest={}}=request;
 const auto=basis.mode==='derive'?{selfWeight:'delta',deadCaseId:basis.deadCase,columnWeight:'lumped',
  beamSlabMm:basis.slab*1000,unitWeightKNm3:basis.unitWeight}:undefined;
 const inputs={...reviewRequest(model),...select(seedRequest,'name settings seed analysis members catalog'),
  version:DESIGN_VERSION,model};
 inputs.analysis=auto??inputs.analysis??(model.analysisSettings.includeSelfWeight?{selfWeight:'native'}:null);
 ensure(inputs.analysis,'PROJECT_WEIGHT_POLICY_REQUIRED');
 inputs.settings={maxTrials:8,maxIterations:2,beamEndSpacing:true,...inputs.settings,independentLayout:false};
 const run=runDesign(inputs,{onProgress:p=>progress('seed',p.index||0,p.total??0,p.group)});
 verifySeedLocks(run,inputs);
 const limit=proposalLimit(run);
 const comparison={status:run.status,scope:run.scope,summary:run.after.summary,proof:run.proof,
  missing:run.missing,changed:run.changed,solves:run.solves,limit};
 if(limit)return {comparison,issues:[{code:limit,message:'단면 후보가 적용 요건을 충족하지 않아 원안을 유지했습니다.'}]};
 const next=proposedModel(inputs,run);
 verifyProposal(next,inputs,run);
 // The optimiser added delta loads for ranking. Remove only its temporary
 // changes so the project load owner can generate all actions exactly once.
 if(auto)next.loads=structuredClone(model.loads);
 const journal=run.after.rows.map((r,i)=>({kind:'member',memberId:r.id,before:geometry(run.before.rows[i]),
  after:geometry(r),reason:'기존 배근이 없는 골조의 단면·주근 예비 선정'}));
 return {model:next,journal,comparison,issues:[{code:'SEED_DETAIL_REVIEW',
  message:'선정한 초기 배근과 가정 재료를 확인하고 정착·이음·접합부와 지반 상세를 입력하세요.'}]};
}
