// Read-only public fixtures. Neither function takes the edited model,
// uploaded evidence or a user-provided credit flag.
import {stableHash} from '../../core/stableHash.js';
import {frameHash} from './analysis.js';
import {studyFrame,RC35_FRAMES} from './rc35Models.js';
import {trialFrame36,RC36_HASH,RC36_D13_HASH} from './rc36Model.js';
import {seismicMembers} from './rc34SeismicJointSection.js';
import {layouts36} from './rc36TieGeometry.js';
import {shear36} from './rc36TieShear.js';
import {needTie} from './rc36TieHooks.js';

function review(trial,progress){
 needTie(typeof progress==='function','PROGRESS');
 const count=trial?1:4,total=100+count;
 progress(0,total,'model',0);
 const model=trial?trialFrame36(10):studyFrame('R35'),alternative=trial?trialFrame36(13):null;
 const sourceHash=frameHash(model),before=stableHash(model);
 needTie(sourceHash===(trial?RC36_HASH:RC35_FRAMES.R35)&&
  (!trial||frameHash(alternative)===RC36_D13_HASH),'SOURCE');
 const members=[...seismicMembers(model).values()].filter(m=>m.column);
 const steel=model.designDetails.reinforcement.filter(d=>d.memberId.startsWith('C'));
 needTie(members.length===18&&steel.length===18&&steel.every(d=>d.barProductGrade==='SD400'&&
  d.stirrupProductGrade==='SD500'&&d.tieClosure==='standard-135'&&d.bars.length===16&&
  d.crossTieHookSides.every(s=>s==='left')),'STEEL');
 const {geometry,sections13,changes,rejected}=layouts36(model,members,
  (i,label)=>progress(i,total,label,0),alternative);
 const {variants,columns}=shear36(model,members,sections13,geometry,
  (i,label,offset)=>progress(i+count,total,label,offset));
 needTie(stableHash(model)===before&&geometry.length===count,'MUTATION');
 const g=geometry.find(v=>v.id==='D13'),v=variants.find(r=>r.id==='D13');
 const summary={loadCases:100,methods:2,columnChecks:v.checks,columns:members.length,
  panels:g.panels.length,interfaces:g.interfaces.length,verifiedShearCrossTies:0,selected:null,
  d13:{shearNG:v.shearNG,reserveNG:v.reserveNG,maxShear:v.maxShear,maxReserve:v.maxReserve,
   minGapMm:g.minGapMm,pitchMm:g.shearPitchMm,hookContacts:g.hookContacts,
   levels:g.levels,massKg:g.massKg,panelConfinement:g.panelConfinement,
   confinementWithCtOnly:g.panels.filter(p=>p.confinement.closedRatio>1).length}};
 progress(total,total,'complete',0);
 return {schema:'rc36-ties-v1',frame:trial?'R36':'R35',sourceHash,
  ...(trial?{d13SourceHash:RC36_D13_HASH}:{}),status:'REVIEW_REQUIRED',
  designTransferAllowed:false,appliedToModel:false,fabricationApproved:false,
  engineeringQualification:'NOT_ESTABLISHED',summary,geometry,variants,columns,changes,rejected,
  source:{main:'SD400',transverse:'SD500',originalHooks:'FIXED_DOUBLE_135',
   originalDetailQualified:false,seismicGradeVerified:false,materialTestsVerified:false},
  holds:['ORIGINAL_HOOK_ALTERNATION','MAIN_BAR_SEISMIC_GRADE_OR_TESTS','CROSS_TIE_SHEAR_QUALIFICATION',
   'PANEL_CONFINEMENT_CREDIT','PLACEMENT_TOLERANCE_AND_CONCRETE_FLOW','BEAM_AND_FOUNDATION_DETAIL',
   'MASS_AND_STIFFNESS_UPDATE','SEISMIC_SCOPE_AND_INDEPENDENT_REVIEW']};
}

export function reviewTies36(progress=()=>{}){
 return review(false,progress);
}
export function trialTies36(progress=()=>{}){
 return review(true,progress);
}
