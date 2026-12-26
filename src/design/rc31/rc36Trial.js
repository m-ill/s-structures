// Numerical counterexample for the same 3-storey study; never a way
// to write a replacement design or to turn Q=undefined into zero.
import {stableHash} from '../../core/stableHash.js';
import {studyCases} from './rc35Models.js';
import {trialOptions36,trialFrame36,RC36_HASH,RC36_D13_HASH} from './rc36Model.js';
import {frame35,solve35} from './rc35Frame.js';
import {sections35,effectiveLengths} from './rc35Limits.js';
import {storyResults} from './rc35Stories.js';
import {transferSolver,transfer35} from './rc35Transfer.js';
import {trace35} from './rc35Intervals.js';
import {supportChecks} from './rc35Contact.js';
import {sweep36} from './rc36Sweep.js';
import {require36 as need} from './rc36Fields.js';

export function trialSystem36(){
 const model=trialFrame36(),other=trialFrame36(13);
 const gross=m=>[m.nodes,m.members,m.loads,m.diaphragms,m.loadCombinations,m.analysisSettings];
 need(stableHash(gross(model))===stableHash(gross(other)),'GROSS_INPUT');
 const frame=frame35(model),frame13=frame35(other);
 const sections=sections35(model),sections13=sections35(other);
 const geometry=effectiveLengths(frame,sections),g13=effectiveLengths(frame13,sections13);
 // 4.4-8 depends on gross dimensions, not Ise. The alternative
 // reinforcement-dependent 4.4-7 is not used in this transfer.
 need(stableHash(frame.K)===stableHash(frame13.K)&&geometry.every((g,i)=>
  g.pc8===g13[i].pc8&&g.k===g13[i].k&&g.lu===g13[i].lu),'GROSS_STIFFNESS');
 const solver=transferSolver(frame);
 const combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo}).first;
 return {model,other,sections,sections13,geometry,frame,solver,dead};
}

export function solveTrial36(sys,c){
 const {frame,geometry,solver,dead}=sys;
 const analysis=solve35(frame,c);
 const stories=storyResults(frame,c,geometry,analysis,dead);
 const transfer=transfer35(frame,solver,analysis,stories);
 return {analysis,stories,transfer,members:trace35(frame,analysis,transfer)};
}

export function trial36(progress=()=>{}){
 const sys=trialSystem36(),{model,geometry}=sys;
 const support=supportChecks(model),conditions=studyCases(model,true);
 const rows=conditions.map((c,i)=>{
  const {analysis,stories,transfer,members}=solveTrial36(sys,c);
  const {jointError,globalError,elementError,axialError}=transfer;
  const row={comboId:c.comboId,offset:c.offset,stories,members,
   residual:Math.max(jointError,globalError,elementError,axialError),
   support:{direct:support.check(c,analysis.direct),sway:support.check(c,transfer)}};
  progress(i+1,100,row.comboId,row.offset);
  return row;
 });
 const sweep=sweep36(rows),foundation=support.summarize(rows);
 const dimensions=trialOptions36().beamDimensions;
 const design={kMin:Math.min(...geometry.map(g=>g.k)),kMax:Math.max(...geometry.map(g=>g.k)),
  longSway:100*geometry.filter(g=>!g.shortUnbraced).length,
  slendernessMin:Math.min(...geometry.map(g=>g.slenderness)),
  slendernessMax:Math.max(...geometry.map(g=>g.slenderness)),
  equilibrium:Math.max(...rows.map(r=>r.residual))};
 return {schema:'rc36-trial-v1',trial:'R36',sourceHash:RC36_HASH,d13Hash:RC36_D13_HASH,
  dimensions,design,sweep,foundation,status:'REVIEW_REQUIRED',designTransferAllowed:false,
  engineeringQualification:'NOT_ESTABLISHED',fabricationApproved:false,groundVerified:false};
}
