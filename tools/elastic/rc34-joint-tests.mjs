// Boundary and provenance checks for the synthetic RC34 trial only.
// node tools/elastic/rc34-joint-tests.mjs detail-book.json detail-review.json
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {rc34SeismicJoint} from '../../src/design/rc31/rc34SeismicJoint.js';
import {stableHash} from '../../src/core/stableHash.js';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const [bookPath,reviewPath]=process.argv.slice(2);
if(!bookPath||!reviewPath)throw Error('Supply the RC34 Book and its detail review.');
const book=read(bookPath),packet=read(reviewPath);
const model=book.pages[0].model,details=packet.details;
assert.equal(packet.sourceHash,frameHash(model));
assert.equal(details.candidate.status,'OK');
assert.equal(details.candidate.appliedToModel,false);
assert.equal(packet.transfer.designTransferAllowed,false);
const runOf=run=>({sourceHash:run.sourceHash,responses:run.responses});
const original=[model,runOf(packet.linear),details];
const strength=model.loadCombinations.findIndex(c=>c.type==='strength');
assert.ok(strength>=0);
const force=(run,id)=>run.responses[strength].forces.find(f=>f.id===id);
const stableResult=(result,expected)=>{
 assert.equal(stableHash(result),stableHash(expected));
 assert.equal(result.status,'NOT_CHECKED');
 assert.equal(result.methodReviewRequired,true);
 assert.equal(result.designTransferAllowed,false);
 assert.equal(result.appliedToModel,false);
 assert.equal(result.summary.status,'OK');
 assert.equal(result.summary.memberCases,1026);
 assert.equal(result.summary.panelCases,648);
 assert.equal(result.summary.torsionReview,0);
 assert.equal(result.summary.anchorage.ends,456);
 for(const id of ['steel','panel','detailing'])
  assert.equal(result.evidence.find(item=>item.id===id).status,'NOT_CHECKED');
};
stableResult(rc34SeismicJoint(...original),packet.linearJoints);
stableResult(rc34SeismicJoint(model,runOf(packet.direct),details),packet.joints);

let tests=0;
for(const [alter,expected] of [
 [(_,run)=>{run.sourceHash='stale'},/INPUT_HASH/],
 [(_,run,d)=>{d.candidate.sourceHash='stale'},/CAGE_IDENTITY/],
 [(_,run,d)=>{d.candidate.appliedToModel=true},/CAGE_IDENTITY/],
 [(_,run,d)=>{d.candidate.schedule[0].count--},/CAGE_IDENTITY/],
 [(_,run,d)=>{d.candidate.columns[0].amount.directions[1].legs--},/CROSS_TIE_QUANTITY/],
 [(_,run,d)=>{d.candidate.joints[0].links[0].pitch=.071},/PANEL_INTERFACE/],
 [(_,run,d)=>{d.candidate.faces[0].status='NG'},/BEAM_FACE/],
 [(_,run)=>{run.responses.pop()},/COVERAGE/],
 [(_,run)=>{force(run,'C100').N=0},/MEMBER_ACTION/],
 [(_,run)=>{force(run,'BX10').N=-.01},/MEMBER_ACTION/],
 [(_,run)=>{force(run,'BX10').Tq=NaN},/MEMBER_ACTION/],
 [(_,run)=>{run.responses[strength].mesh.converged=false},/RESPONSE_COVERAGE/],
 [(_,run)=>{run.responses[strength].profileHash='incorrect'},/RESPONSE_COVERAGE/],
 [(_,run)=>{run.responses[strength].forces.pop()},/RESPONSE_COVERAGE/],
 [(m,run)=>{m.designDetails.profiles[0].structuralSystem='ordinary';run.sourceHash=frameHash(m)},/FRAME_SCOPE/],
 [(m,run)=>{m.designDetails.splices=[{}];run.sourceHash=frameHash(m)},/FRAME_SCOPE/],
 [(m,run)=>{m.members[0].releases.i='hinge';run.sourceHash=frameHash(m)},/AXES/]
]){
 const copy=structuredClone(original);
 alter(...copy);
 assert.throws(()=>rc34SeismicJoint(...copy),expected);
 tests++;
}

// Missing or rejected candidate cages cannot earn five-leg shear credit.
for(const cage of [undefined,{...details,candidate:{...details.candidate,status:'NG'}}]){
 const pending=rc34SeismicJoint(model,original[1],cage);
 assert.equal(pending.summary.status,'NOT_CHECKED');
 assert.equal(pending.summary.candidateExceeded,null);
 assert.equal(pending.designTransferAllowed,false);
 assert.ok(pending.members.every(v=>v.status==='NOT_CHECKED'&&v.ratio===null));
 tests++;
}

// The strict neglect threshold must leave a review open at equality. These
// modified action arrays are unit tests only, not new equilibrium solutions.
const getRow=result=>result.members.find(r=>r.member==='BX10');
const threshold=getRow(packet.linearJoints).torsion.limit;
for(const factor of [1-1e-8,1,1+1e-8]){
 const copy=structuredClone(original);
 force(copy[1],'BX10').Tq=threshold*factor;
 const result=rc34SeismicJoint(...copy),row=getRow(result);
 assert.equal(row.torsionReview,factor<1?0:1);
 assert.equal(row.status,factor<1?'OK':'NOT_CHECKED');
 assert.equal(result.summary.status,row.status);
 assert.equal(result.designTransferAllowed,false);
 tests++;
}

const excessive=structuredClone(original);
force(excessive[1],'C100').Vy=10000;
const failed=rc34SeismicJoint(...excessive);
assert.equal(failed.summary.status,'NG');
assert.ok(failed.summary.candidateExceeded>0);
assert.ok(failed.joints.some(p=>p.panel.ratio>1&&p.status==='NOT_CHECKED'));
assert.equal(failed.designTransferAllowed,false);
tests++;
console.log(JSON.stringify({sourceHash:packet.sourceHash,replayed:2,boundaryTests:tests,designTransferAllowed:false}));
