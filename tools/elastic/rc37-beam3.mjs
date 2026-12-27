// Supplement the shared RC37 compact schedule. Test the old bar against
// the new body bend, the refitted bar, and the face separation envelope.
import assert from 'node:assert/strict';
import {trial37,basis37,J37} from '../../src/design/rc31/rc37Model.js';
import {studyOptions} from '../../src/design/rc31/rc35Models.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {resolveSectionRecord} from '../../src/materials/registry.js';
import {outerHoopClosure} from '../../src/design/rc/outerHoopClosure.js';
import {checkTrialBeams37} from './rc36-beam-stagger.mjs';

assert.deepEqual(process.argv.slice(2),['--check']);
const {abs,hypot,min,max,atan2,PI}=Math;
const close=(a,b)=>assert.ok(abs(a-b)<1e-8,a+' vs '+b);
const model=trial37(),options=studyOptions('R35');
for(const [id,b]of Object.entries(options.beamDimensions))if(id.startsWith('BY3'))b.H=690;
const old=createRc31Model({...options,columnHoop:13,closureSeparation:.0152});
const detail=(m,id)=>m.designDetails.reinforcement.find(d=>d.memberId===id);
const trial=checkTrialBeams37(model,basis37());
assert.ok(trial.localNumeric&&!trial.ctShearCredit&&!trial.fabricationApproved&&!trial.appliedToModel);
assert.equal(trial.summary.completeInside50,42);
const rows=trial.members.map(t=>{
 const id=t.id,d=detail(model,id),before=detail(old,id),db=d.stirrups.diameter;
 const m=model.members.find(v=>v.id===id),{B,H}=resolveSectionRecord(model,m.secId).properties;
 close(db,.00953);close(d.tieBendInsideRadius,2*db);close(d.cover,before.cover);
 const c=outerHoopClosure(d,{B,H},{bodyInsideRadius:3*db});
 assert.equal(c.status,'OK');
 const bends=c.path.primitives.filter(v=>v.kind==='arc');
 assert.equal(bends.length,5);
 for(const [i,b]of bends.entries()){
  const end=i===0||i===4;
  close(b.radius-db/2,db*(end?2:3));close(b.sweep,PI*(end?.75:.5));
 }
 // Planar body corner at -y,-z. Resolve the closest point by its
 // signed angle on the physical arc. Reject any extrapolation.
 const a=bends[2];close(a.center[0],0);close(a.u[0],0);close(a.v[0],0);
 function clear(bar){
  const y=bar.y-a.center[1],z=bar.z-a.center[2],dot=u=>y*u[1]+z*u[2];
  const angle=atan2(dot(a.v),dot(a.u));
  assert.ok(angle>0&&angle<a.sweep&&hypot(y,z)<a.radius);
  return 1000*(a.radius-hypot(y,z)-(bar.diameter+db)/2);
 }
 const rejectedMm=clear(before.bars[0]),currentMm=clear(d.bars[0]);
 assert.ok(rejectedMm< -3.94&&rejectedMm> -3.96);
 close(currentMm,0);
 const supportMm=t.supportedClearMM,faceMm=min(...t.faces.map(f=>f.panelGapMM));
 assert.ok(supportMm<150&&faceMm>0&&t.faces.every(f=>f.completeSetInside50));
 return {id,rejectedMm,currentMm,faceMm,supportMm};
});
assert.equal(rows.length,21);assert.equal(frameHash(model),J37);
const faceMm=min(...rows.map(t=>t.faceMm));
console.log(JSON.stringify({frame:J37,approval:false,ctShearCredit:0,staged:false,
 levels:trial.summary.hoopPlanes,ties:trial.summary.crossTies,supportMm:max(...rows.map(t=>t.supportMm)),
 faceMm,minimumBeamBarMm:min(...trial.joints.joints.map(j=>j.spacingMM)),rows},null,2));
