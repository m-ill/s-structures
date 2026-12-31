import { stableHash } from '../../core/stableHash.js';
import { PROJECT_VERSION,projectEngine,checkRequest,modelHash,requireProject as ensure } from '../project/contract.js';
import { validateGarage } from './contract.js';
import { buildGrid } from './grid.js';
import {compareWallBearing} from './bearing.js';
import { loadGrid,verifyLoads,combinations } from './loads.js';
import { solveAssembly,pours } from './sequence.js';
import { reviewMembers } from './members.js';
import { reviewWalls } from './review.js';
import { reviewJoints } from './joints.js';
import { reviewGroundSlab } from './pileGround.js';
import { reviewPanels } from './plateReview.js';
import { foundationResults } from './foundations.js';
import { garageReferences,demandComparison } from './references.js';
import { nativeGeometry } from './native.js';
import { garageSummary,compareGarage,combineFoundationChecks } from './summary.js';
import { connectGarage } from './trace.js';
import {beamSpanStudy,checkPinnedSpan} from './beamSpanStudy.js';
import {drawingStudy} from './drawingStudy.js';
import {stripStudies,extendStrip} from './wallStrips.js';
import {boundaryStudy} from './boundaryStudy.js';
import {pinnedStudy} from './pinStudy.js';
import { planGarage } from './repair.js';

// Store two separate, repeatable calculations. No printed force may replace
// a missing analysis value. The editable frame is a drawing projection only.
function evaluate(g,pass,refs,cache,progress,original) {
  validateGarage(g);
  const sourceHash=stableHash(g);
  progress('loads');
  const m=buildGrid(g);
  loadGrid(g,m);
  progress('analysis');
  const F=solveAssembly(g,m);
  verifyLoads(m,F);
  progress('foundations');
  const foundations=foundationResults(g,m,F);
  combineFoundationChecks(foundations);
  if (g.piles.ground?.design) foundations.ground=reviewGroundSlab(g.piles.ground,m,g.zones);
  progress('panels');
  const panels=reviewPanels(g,m),walls=reviewWalls(g,m,F);
  progress('members');
  const members=reviewMembers(g,m,F,cache,original,progress);
  progress('joints');
  const joints=reviewJoints(g,m);
  const demand=demandComparison(g,refs,members,foundations);
  const model=nativeGeometry(m,sourceHash);
  ensure(stableHash(g)===sourceHash,'PROJECT_SOURCE_CHANGED');
  const stages=pours(F),factors={...combinations};
  for (const stage of stages)factors[stage.id]=combinations.erection;
  const stageLevels=Object.fromEntries(stages.map(s=>[s.id,s.level??null]));
  const v={kind:'garage',sourceHash,model,modelHash:modelHash(model),id:pass+'-'+sourceHash,
    bearings:m.bearings,wallTies:m.wallTies,gaps:m.gaps,ledger:m.ledger,diagnostics:F.diagnostics,scope:{nodes:m.nodes.length,elements:m.edges.length,
      combos:Object.keys(factors).length,factors,stageLevels,sequence:g.sequence??'combined',levels:g.layout.levels.map(({id,z})=>({id,z}))},
    members,panels,walls,joints,foundations,demand,
    design:{beams:g.rc.beams,panelDesign:g.panelDesign}};
  connectGarage(m,v);
  v.summary=garageSummary(v);
  return {revision:v,mesh:m};
}

function decide(trial,diff) {
  if (!trial) return 'REVIEWED';
  return diff.regressions.length?'HOLD_REGRESSION':'REVIEW_WITH_OPEN_ITEMS';
}

export async function runGarage(request,{signal,onProgress=()=>{}}={}) {
  const inputHash=checkRequest(request);
  const {garage:g,context,basis,strategy}=structuredClone(request);
  const cache=new Map();
  let pass='base';
  const progress=(stage,index=0,total=0,item='')=>{
    signal?.throwIfAborted();
    onProgress({stage,pass,index,total,item});
  };
  progress('references');
  for(const q of g.wallStripStudies??[])extendStrip(g,q);
  const reference=garageReferences(g,cache);
  const {revision:base,mesh}=evaluate(g,pass,reference,cache,progress);
  let trial=null,changes=[],journal=[],issues=[],comparison=null;
  if (strategy==='repair') {
    progress('planning');
    const {input,edits,skipped}=planGarage(g,mesh,base.members,cache,base.joints);
    changes=edits;
    issues=skipped;
    if (edits.length) {
      pass='trial';
      const original=new Map(base.members.filter(r=>r.kind==='column').map(r=>[r.id,r.strain?.qualified]));
      trial=evaluate(input,pass,reference,cache,progress,original).revision;
      comparison=compareGarage(base,trial);
      journal=[{from:base.sourceHash,to:trial.sourceHash,loadsChanged:comparison.loadsChanged,actionsChanged:comparison.actionsChanged,
        changedDetails:edits.length,analysis:'rerun'}];
    }
  }
  if(g.layout.wallStudies?.length)progress('foundations');
  const wallStudies=compareWallBearing(g,base);
  // Keep all diagnostics on the original revision. They never inform the
  // member search or substitute for a missing capacity or reaction.
  const spans=beamSpanStudy(g,base);
  const strands=drawingStudy(g,base);
  if(g.pinnedStudy)progress('analysis');
  const pins=pinnedStudy(g,base,spans);
  const distribution=pins?spans.filter(s=>g.pinnedStudy.studies.includes(s.id))
    .map(q=>checkPinnedSpan(g,base,q,pins)):[];
  if(g.boundaryStudies?.length)progress('foundations');
  const boundary=boundaryStudy(g,base);
  const studies={revision:base.id,adopted:false,spans,strands,pins,distribution,boundary};
  if(g.wallStripStudies?.length)studies.strips=stripStudies(g,base,progress);
  progress('bind');
  ensure(stableHash(request)===inputHash,'PROJECT_SOURCE_CHANGED');
  const record={kind:'garage',version:PROJECT_VERSION,engine:projectEngine,inputHash,sourceHash:base.sourceHash,
    garage:g,wallStudies,studies,context,basis,strategy,analysis:'garage',base,trial,reference,changes,journal,issues,comparison,
    decision:decide(trial,comparison),projectStatus:'PENDING_REVIEW',designTransferAllowed:false};
  return {...record,digest:stableHash(record)};
}

export function verifyGarage(result,request) {
  const {digest,...r}=result;
  ensure(r.kind==='garage'&&r.analysis==='garage'&&r.version===PROJECT_VERSION&&
    r.projectStatus==='PENDING_REVIEW'&&r.designTransferAllowed===false&&stableHash(r.engine)===stableHash(projectEngine),
    'PROJECT_RESULT_VERSION');
  if (request) ensure(checkRequest(request)===r.inputHash&&request.analysis==='garage'&&
    stableHash(request.garage)===r.sourceHash,'PROJECT_SOURCE_CHANGED');
  ensure(stableHash(r.garage)===r.sourceHash&&r.sourceHash===r.base.sourceHash,'PROJECT_SOURCE_CHANGED');
  for (const [key,v] of [['base',r.base],['trial',r.trial]]) {
    if (!v&&key==='trial') continue;
    ensure(v.kind==='garage'&&v.id===key+'-'+v.sourceHash&&v.modelHash===modelHash(v.model)&&
      stableHash(v.summary)===stableHash(garageSummary(v)),'PROJECT_RESULT_CHANGED');
  }
  ensure(r.studies?.revision===r.base.id&&r.studies.adopted===false,'PROJECT_RESULT_CHANGED');
  ensure(digest===stableHash(r),'PROJECT_RESULT_CHANGED');
  const delta=r.trial?compareGarage(r.base,r.trial):null;
  ensure(stableHash(delta)===stableHash(r.comparison)&&decide(r.trial,delta)===r.decision,'PROJECT_COMPARISON');
  return result;
}
