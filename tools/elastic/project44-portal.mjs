// Standalone first-order statics check supplied by Claude Sonnet 5.6.
// The adapter below subtracts the slab already included in the example.
import {stableHash} from '../../src/core/stableHash.js';
import {projectBay} from '../../src/examples/projectBay.js';
import {resolveSectionRecord} from '../../src/materials/registry.js';
import {refineDirectFrameModel} from '../../src/solver/pdelta/refineFrameModel.js';
import {solveProject} from '../../src/design/project/analysis.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';
import {latestDetails} from '../../src/design/evaluation/practicalEvaluation.js';
import assert from 'node:assert/strict';

// Units: m, kN, kN/m2, kN/m3. Portal lies in the XZ plane, with +Z up.
// `dead` is superimposed load; effective seismic weight excludes live load.
export function checkPortal({
  loads, span, area, height, slab, fcWidth, fcDepth,
  beamWidth, beamDepth, unitWeight, dead, live, coefficient,
}, { absTol = 1e-6, relTol = 1e-6 } = {}) {
  const positive = { span, area, height, slab, fcWidth, fcDepth, beamWidth, beamDepth, unitWeight };
  for (const [name, value] of Object.entries(positive)) {
    assert.ok(Number.isFinite(value) && value > 0, `${name} must be finite and positive`);
  }
  for (const [name, value] of Object.entries({ dead, live, coefficient })) {
    assert.ok(Number.isFinite(value) && value >= 0, `${name} must be finite and non-negative`);
  }
  assert.ok(beamDepth >= slab, 'beamDepth must include the slab thickness');
  assert.ok(Array.isArray(loads), 'loads must be an array');
  for (const type of ['service', 'strength']) {
    assert.ok(loads.some((load) => load.type === type), `Missing ${type} combination`);
  }

  const columns = 2 * fcWidth * fcDepth * height * unitWeight;
  const floor = area * (slab * unitWeight + dead);
  const web = beamWidth * (beamDepth - slab) * span * unitWeight;
  const gravity = floor + web + columns;
  const variable = area * live;
  const lateral = coefficient * (gravity - columns / 2);

  for (const { id, factors, reaction } of loads) {
    assert.ok(factors && typeof factors === 'object', `${id}: missing factors`);
    for (const [name, value] of Object.entries(factors)) {
      assert.ok(['D', 'L', 'EX'].includes(name), `${id}: unsupported factor ${name}`);
      assert.ok(Number.isFinite(value), `${id}: factor ${name} must be finite`);
    }
    assert.ok(Array.isArray(reaction) && reaction.length === 6, `${id}: expected 6 reactions`);

    const { D = 0, L = 0, EX = 0 } = factors;
    const vertical = D * gravity + L * variable;
    const horizontal = EX * lateral;
    // Support reactions oppose the applied force and moment about the origin.
    const expected = [
      -horizontal, 0, vertical,
      0, -(vertical * span / 2 + horizontal * height), 0,
    ];
    expected.forEach((target, index) => {
      const actual = reaction[index];
      const label = `${id}: ${['Rx', 'Ry', 'Rz', 'Mx', 'My', 'Mz'][index]}`;
      assert.ok(Number.isFinite(actual), `${label} must be finite`);
      const tolerance = absTol + relTol * Math.abs(target);
      assert.ok(Math.abs(actual - target) <= tolerance, `${label}: ${actual}, expected ${target}`);
    });
  }
  return { gravity, variable, lateral };
}

const close=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<=1e-8*Math.max(1,Math.abs(y)),x+' vs '+y);
const {model,basis}=projectBay({planar:true});
const original=stableHash(model);
const changes=[...['P1','P2'].map(memberId=>({memberId,B:650,H:650})),{memberId:'G1',H:870,barSize:13}];
const request=projectRequest(model,{strategy:'manual',basis,changes});
const input=stableHash(request);
const result=await runProject(request);
verifyProject(result,request);
const {base,trial,comparison}=result;
assert.equal(stableHash(request),input);
assert.equal(stableHash(model),original);
assert.equal(model.loads.length,0);
assert.ok(comparison.loadsChanged);
assert.deepEqual([...comparison.sections].sort(),['G1','P1','P2']);
assert.deepEqual(comparison.lost,[]);
assert.notEqual(trial.id,base.id);
assert.notEqual(trial.modelHash,base.modelHash);
assert.deepEqual(trial.model.loadCombinations,base.model.loadCombinations);

// Pin the drawing dimensions and the declared factors independently of
// the calculated results. The fixture's 7 includes a 0.15 m slab.
const floor=basis.floors[0];
const common={span:5.4,area:5.4*4.2,height:3.6,slab:.15,unitWeight:24,
 dead:floor.dead-.15*24,live:3,coefficient:.12,beamWidth:.26};
close(common.dead,3.4);
const factors=[{D:1},{D:1,L:1},{D:1.2,L:1.6},{D:1.2,L:1,EX:1}];
function verifyPortal(r,column,beamDepth) {
 const {model:m,ledger, traces:loads}=r;
 const data={...common,loads,fcWidth:column,fcDepth:column,beamDepth};
 assert.deepEqual(loads.map(c=>c.factors),factors);
 const {gravity,variable,lateral}=checkPortal(data);
 const baseLump=column**2*common.height*common.unitWeight;
 close(ledger.dead,gravity);
 close(ledger.fixed,baseLump);
 close(ledger.above,gravity-baseLump);
 close(ledger.mass,(gravity-baseLump)/9.80665);
 close(ledger.ex,lateral);
 close(ledger.rows[0].variable,variable);
 const sum=(id,type)=>m.loads.filter(l=>l.case===id&&l.type===type)
  .reduce((v,l)=>v+(l.P??l.w*common.span),0);
 close(sum('D','nodal'),2*baseLump);
 close(sum('D','udl'),gravity-2*baseLump);
 close(sum('L','udl'),variable);
 close(sum('EX','nodal'),lateral);
 for(const member of m.members){
  const {B,H}=resolveSectionRecord(m,member.secId).params;
  close(B/1000,member.id==='G1'?common.beamWidth:column);
  close(H/1000,member.id==='G1'?beamDepth:column);
 }
 for(const t of loads){
  assert.ok(t.checkedLoad&&t.checkedNodes);
  assert.equal(t.foundations.length,2);
  const total=Array(6).fill(0);
  for(const f of t.foundations){
   const n=t.nodes.find(n=>n.nodeId===f.nodeId);
   assert.deepEqual(f.reaction,n.reaction);
   const {x,y,z}=m.nodes.find(node=>node.id===n.nodeId);
   const [a,b,c,d,e,g]=n.reaction;
   [a,b,c,d+y*c-z*b,e+z*a-x*c,g+x*b-y*a].forEach((v,i)=>total[i]+=v);
  }
  total.forEach((v,i)=>{close(v,t.reaction[i]);close(v,-t.load[i]);});
 }
 return data;
}
const before=verifyPortal(base,.625,.84),after=verifyPortal(trial,.65,.87);
for(const key of ['dead','above','mass','ex'])assert.ok(trial.ledger[key]>base.ledger[key]);
for(const [i,c] of trial.traces.entries()){
 const old=base.traces[i];
 assert.notEqual(c.runId,old.runId);
 assert.ok(c.reaction[2]>old.reaction[2]);
 assert.notEqual(c.maxMm,old.maxMm);
}
assert.ok(trial.traces.at(-1).reaction[0]<base.traces.at(-1).reaction[0]);

// Both historical records and the detailed linked current cage must survive.
for(const [key,rows] of Object.entries(base.model.designDetails))if(Array.isArray(rows))
 assert.deepEqual(trial.model.designDetails[key].slice(0,rows.length),rows);
for(const key of ['reinforcement','connections','foundations']){
 const previous=latestDetails(base.model,key);
 for(const d of latestDetails(trial.model,key)){
  const old=previous.find(v=>v.id===d.id);
  assert.equal(d.version,old.version+1);
  if(key==='reinforcement'){
   for(const field of ['cover','barMaterialId','stirrups','tieClosure','tieBendInsideRadius','crossTieBarPairs',
    'crossTiePlaneOffsets','crossTieHookSides','startFabricationShape','endFabricationShape'])
    assert.deepEqual(d[field],old[field]);
   assert.equal(d.bars.length,old.bars.length);
   if(d.memberId==='G1'){
    assert.ok(old.bars.every(b=>b.designation==='D10')&&d.bars.every(b=>b.designation==='D13'));
    close(d.anchorageStartCriticalX,.325);
    close(d.anchorageEndCriticalX,5.4-.325);
   }else close(d.anchorageEndCriticalX,3.6-.435);
  }else if(key==='connections'){
   close(d.jointWidth,.65);close(d.jointDepth,.65);close(d.jointPanelHeight,.87);
   assert.deepEqual(d.jointCrossTieBarPairs,old.jointCrossTieBarPairs);
  }else{
   close(d.columnWidth,.65);close(d.columnDepth,.65);
   assert.equal(d.groundId,old.groundId);
   assert.deepEqual(d.differentialPeerIds,old.differentialPeerIds.map(id=>id.replace(/@1$/,'@2')));
  }
 }
}

// Do not apply the first-order moment equation to a displaced frame.
// Check original-coordinate end stations and second-order force balance.
for(const r of [base,trial]){
 const m=structuredClone(r.model);
 m.analysisSettings.pDeltaMethod='direct';
 for(const divisions of [3,6]){
  const {mapping}=refineDirectFrameModel(m,{divisions,preserveUniform:true});
  const {length,parts}=mapping.find(row=>row.memberId==='G1');
  assert.equal(length,5.4);
  assert.equal(parts.at(-1).endX,length);
  for(const [i,p] of parts.entries())assert.equal(p.startX,i?parts[i-1].endX:0);
 }
 const second=await solveProject(m,'kds',{progress(){}});
 for(const trace of r.traces){
  const s=second.byCombo[trace.id],g=s.memberResults.G1;
  assert.ok(s.secondOrderTrace.converged&&s.stiffnessProvenance.frameRefinement.converged);
  assert.ok(g.refinement.cutEquilibriumVerified);
  assert.equal(g.xs[0],0);assert.equal(g.xs.at(-1),5.4);
  for(let i=0;i<3;i++)close(s.summary.totalReactionResultant[i],trace.reaction[i]);
 }
}

// Fail independently on a duplicated slab, an old section, an altered
// moment, and a saved record whose mass no longer belongs to this run.
assert.throws(()=>checkPortal({...before,dead:floor.dead}),/Rz/);
assert.throws(()=>checkPortal({...after,beamDepth:before.beamDepth}),/Rz/);
const damaged=structuredClone(after);
damaged.loads.at(-1).reaction[4]+=1;
assert.throws(()=>checkPortal(damaged),/ULS-EX: My/);
const stale=structuredClone(result);
stale.trial.ledger.mass=base.ledger.mass;
assert.throws(()=>verifyProject(stale,request),{code:'PROJECT_REVISION_RESULT'});
verifyProject(result,request);
console.log('Portal statics and refined endpoints verified. D, L, EX (kN), mass (t):',
 ...[base,trial].map(r=>[r.ledger.dead,r.ledger.rows[0].variable,r.ledger.ex,r.ledger.mass]));
