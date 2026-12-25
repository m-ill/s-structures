import {studyFrame,studyCases,RC35_FRAMES,require35 as need} from './rc35Models.js';
import {frame35,solve35} from './rc35Frame.js';
import {effectiveLengths,sections35} from './rc35Limits.js';
import {storyResults,physicalEnds} from './rc35Stories.js';
import {footingWitness} from './rc35Footing.js';
import {supportChecks} from './rc35Contact.js';
import {endMoment} from './rc34EndMoment.js';
import {transferSolver,transfer35} from './rc35Transfer.js';
import {strengthChecks} from './rc35Strength.js';
import {trace35} from './rc35Intervals.js';
import {envelope35,group35,RC35_GROUPS} from './rc35Envelope.js';

// The two additional stiffness / length hypotheses are checked at the
// same physical ends. They cannot replace either spatial comparison.
function sensitivity(frame,solver,analysis,stories,method){
 const v=transfer35(frame,solver,analysis,stories,method);
 let maxRatio=0,undefinedOver=0;
 const failures=[];
 for(const [memberId,actions]of v.end)for(const axis of ['My','Mz']){
  const first=physicalEnds(analysis.first.end.get(memberId),axis);
  const alt=physicalEnds(actions,axis);
  for(const i of [0,1]){
   const check=endMoment(first[i],alt[i],1.4);
   if(check.exceeds&&check.ratio===null)undefinedOver++;
   if(check.exceeds)failures.push({memberId,axis,end:i?'j':'i',first:first[i],moment:alt[i]});
   if(check.ratio!==null)maxRatio=Math.max(maxRatio,check.ratio);
  }
 }
 return {maxRatio,failures,undefinedOver};
}

// Public study command. Only a registered example may be selected. There
// is no external load override, threshold switch or source model mutation.
export function review35(trial='detail',progress=()=>{}){
 const model=studyFrame(trial),frame=frame35(model),solver=transferSolver(frame);
 const sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const strength=strengthChecks(model,sections),support=supportChecks(model);
 const dimensions=[...sections].map(([memberId,s])=>({memberId,B:s.geometry.B,H:s.geometry.H}));
 const combo=model.loadCombinations.find(r=>r.id==='D-ONLY');
 need(combo?.factors?.D===1&&Object.keys(combo.factors).length===1,'DEAD_ONLY');
 const dead=solve35(frame,{model,combo}).first;
 const cases=studyCases(model,true).map((c,i)=>{
  const analysis=solve35(frame,c);
  const stories=storyResults(frame,c,geometry,analysis,dead);
  const t=transfer35(frame,solver,analysis,stories);
  const {extra,base,jointError,globalError,elementError,axialError}=t;
  const {iterations,axialResidual}=analysis.direct;
  const members=trace35(frame,analysis,t);
  const row={group:group35(i),comboId:c.comboId,offset:c.offset,factors:{...c.combo.factors},
   iterations,axialResidual,stories,members,
   support:{direct:support.check(c,analysis.direct),sway:support.check(c,t)},transfer:{extra,base,jointError,globalError,elementError,axialError},
   sensitivity:Object.fromEntries(['deltaS7','deltaCenter'].map(k=>[k,sensitivity(frame,solver,analysis,stories,k)])),
   strength:strength(frame,analysis,t,stories)};
  progress(i+1,100,c.comboId,c.offset);
  return row;
 });
 need(cases.length===100&&new Set(cases.map(r=>r.comboId+'|'+r.offset)).size===100,'UNIQUE');
 const summary=envelope35(cases),foundation=support.summarize(cases);
 if(trial==='R35')foundation.witness=footingWitness(model,cases);
 const groups=Object.fromEntries(RC35_GROUPS.map(g=>[g,envelope35(cases.filter(c=>c.group===g))]));
 return {schema:'rc35-review-v1',trial,sourceHash:RC35_FRAMES[trial],divisions:8,
  dimensions,geometry,summary,foundation,groups,cases,method:'SWAY_STUDY_4.4-14',
  status:'REVIEW_REQUIRED',engineeringQualification:'NOT_ESTABLISHED',
  designTransferAllowed:false,fabricationApproved:false,groundVerified:false};
}
