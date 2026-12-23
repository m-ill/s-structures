import assert from 'node:assert/strict';
import {baseRcFrame} from '../src/design/rc31/profile.js';
import {applyMemberDetails} from '../src/design/rc31/members.js';
import {applyJointDetails} from '../src/design/rc31/joints.js';
import {evaluateJointHookAnchorage} from '../src/design/connection/jointHookAnchorage.js';
import {evaluateJointCongestion} from '../src/design/connection/jointCongestion.js';
import {evaluateRcJoint} from '../src/design/connection/rcJoint.js';
import {REQUIRED_JOINT_CHECKS} from '../src/design/evaluation/practicalEvaluation.js';
import {checkIncomplete} from '../src/metadata/checkCompleteness.js';
import {prepareElasticAnalysis,solveElasticCombination} from '../src/solver/elastic/stages.js';

const options={columnWidth:.625,beamWidth:.26,beamDepthX:.84,beamDepthY:.70,fck:36,roofHead:.06,
  allStraight:true,mainX:13,mainY:13,sideX:13,sideY:10,columnHoop:10,closureSeparation:.018,
  roofEndExtension:.48,jointSpacing:.07};
const frame=fields=>{
  const p={...options,...fields};
  return applyJointDetails(applyMemberDetails(baseRcFrame(p),p),p);
};
const m=frame(),joints=m.designDetails.connections;
const joint=(model,node)=>model.designDetails.connections.find(j=>j.nodeId===node);
const detail=(model,member)=>model.designDetails.reinforcement.find(d=>d.memberId===member);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,actual+' vs '+expected);

assert.equal(joints.length,18);
assert.equal(new Set(joints.map(j=>j.nodeId)).size,18);
assert.equal(joints.filter(j=>j.jointThroughAxis==='Y').length,6);
assert.throws(()=>applyJointDetails(m),/FRESH_JOINT_MODEL_REQUIRED/);
assert.throws(()=>applyJointDetails(baseRcFrame(options)),/JOINT_MEMBER_DETAIL_REQUIRED/);
assert.throws(()=>applyJointDetails(baseRcFrame(options),{jointSpacing:0}),/JOINT_SPACING_INVALID/);
for(const j of joints){
  const anchors=evaluateJointHookAnchorage(m,j);
  assert.equal(anchors.status,'OK',j.nodeId+' '+anchors.reason);
  assert.equal(anchors.designTransferAllowed,false);
  const straight=anchors.checks.filter(r=>r.anchoragePath==='straight');
  assert.equal(straight.length,j.jointThroughAxis?12:22);
  assert.equal(anchors.throughBars?.pairs.length??0,j.jointThroughAxis?10:0);
  for(const row of straight){
    const d=detail(m,row.memberId).bars[row.barIndex-1].diameter;
    near(row.hookBasis,Math.max(8*d,.15,400*d/(5.4*Math.sqrt(36))));
    near(row.required,3.5*row.hookBasis);
    near(row.physicalLength,.625-.04-.00953);
    near(row.available,.625-2*(.04+.00953)+(.04+.00953)/1.6);
    assert.ok(row.contained&&row.farFaceReached);
  }
  const paths=evaluateJointCongestion(m,j);
  assert.equal(paths.status,'OK',j.nodeId+' '+paths.reason);
  assert.ok(paths.minimum.clearance>=.02*4/3);
  if(j.nodeId.startsWith('N3'))near(paths.columnContinuity.endPlane,.44);
  else assert.equal(paths.columnContinuity.pairCount,16);
}

const combo=m.loadCombinations.find(c=>c.id==='MAX-EX-P');
const set=solveElasticCombination(prepareElasticAnalysis(m),combo);
assert.equal(set.ok,true);
for(const node of ['N100','N301']){
  const rows=evaluateRcJoint(m,joint(m,node),set);
  assert.equal(Object.keys(rows).length,REQUIRED_JOINT_CHECKS.length);
  for(const key of REQUIRED_JOINT_CHECKS){
    assert.equal(rows[key].status,'OK',node+' '+key+' '+rows[key].reason);
    assert.equal(checkIncomplete(rows[key]),false);
  }
  assert.equal(rows['joint-confinement'].transverseCredit.status,'OK');
  assert.equal(rows['joint-hoop-detail'].transverseLongitudinalAssembly.status,'OK');
  assert.equal(rows['joint-equilibrium'].comboId,combo.id);
}

// A smaller grade, an incomplete crossing, a missing verified continuation
// and a physically short roof terminal must not inherit the successful case.
const lower=frame({fck:30});
assert.equal(evaluateJointHookAnchorage(lower,joint(lower,'N100')).reason,'JOINT_STRAIGHT_DEVELOPMENT_INSUFFICIENT');
for(const [offset,reason] of [[-.005,'STRAIGHT_BAR_CORE_CROSSING_INCOMPLETE'],[.005,'STRAIGHT_BAR_OUTSIDE_CONFINED_CORE']]){
  const bad=structuredClone(m);
  detail(bad,'BX10').startExtension+=offset;
  const check=evaluateJointHookAnchorage(bad,joint(bad,'N100'));
  assert.equal(check.status,'NG');
  assert.equal(check.reason,reason);
}
const gap=structuredClone(m);
detail(gap,'BY101').endSetbackStart=.01;
assert.equal(evaluateJointHookAnchorage(gap,joint(gap,'N100')).status,'NOT_CHECKED');
assert.equal(evaluateJointCongestion(gap,joint(gap,'N101')).status,'NOT_CHECKED');
const upper=structuredClone(m);
detail(upper,'C200').endSetbackStart=.03;
assert.equal(evaluateJointCongestion(upper,joint(upper,'N100')).reason,'COLUMN_CONTINUITY_END_PLANE_MISMATCH');
const roof=structuredClone(m);
detail(roof,'C300').endExtension=.30;
const result=evaluateRcJoint(roof,joint(roof,'N300'),set);
assert.equal(checkIncomplete(result['joint-hoop-detail']),true);
assert.notEqual(result['joint-confinement'].transverseCredit.status,'OK');
console.log('PASS RC31 joint topology, straight and through development, 3D clearance and finite column ends');
