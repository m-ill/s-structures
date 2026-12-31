// Synthetic project only. JSON and detail editing must recover the same baseline.
import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {applyDetail,details,edits,originalPrecast,validateDetailHistory} from '../../src/design/garage/details.js';
import {checkRequest} from '../../src/design/project/contract.js';
import {runProject} from '../../src/design/project/workflow.js';
import {renderDetails,saveGarage,saveDetail} from '../../src/ui/project/garageDetails.js';
import {stableHash} from '../../src/core/stableHash.js';

const base=garageExample(),copy=structuredClone;
const draft={req:copy(base)},current=()=>draft.req.garage;
const text=update=>{
  const g=copy(current());
  update(g);
  return JSON.stringify(g);
};
function edit(update){
  const next=saveGarage(draft,text(update));
  assert.equal(next,current());
  return next;
}
function reject(update,pattern){
  const prior=current(),before=stableHash(prior);
  assert.throws(()=>saveGarage(draft,text(update)),pattern);
  assert.equal(current(),prior);
  assert.equal(stableHash(current()),before);
}
const slab=g=>g.precast.slabs[0],cap=g=>g.piles.caps[0].spec;
const pos=(g,key)=>details(g).findIndex(d=>d.key===key);
function restore(key){
  const index=pos(current(),key);
  saveDetail(draft,{querySelector:()=>({value:String(index)}),querySelectorAll:()=>[]},true);
}
const delta={
  slabs:{pcY:116,pcI:945e6,unitWeight:26,initialLossPct:12},
  beams:{topCenterMm:70},columns:{centerMm:72},caps:{depth:985}
};
const direct=copy(base.garage);
for(const [key,changes] of Object.entries(delta))applyDetail(direct,pos(direct,key),changes);
edit(g=>{for(const [key,changes]of Object.entries(delta))Object.assign(details(g).find(d=>d.key===key).item,changes);});
assert.deepEqual(current(),direct);
assert.deepEqual(originalPrecast(current().precast),base.garage.precast);
assert.equal(edits(current()).length,7);
assert.match(renderDetails(current(),pos(current(),'slabs')),/입력 변경 7건/);
const r=await runProject(base),changed=await runProject(draft.req);
assert.equal(stableHash(changed.reference),stableHash(r.reference));
assert.notEqual(changed.inputHash,r.inputHash);
assert.notEqual(changed.base.ledger.total.E,r.base.ledger.total.E);

edit(g=>{
  delete slab(g).originalInputs;
  slab(g).pcI=929e6;
  delete cap(g).originalInputs.depth;
});
assert.deepEqual(slab(current()).originalInputs,slab(direct).originalInputs);
assert.deepEqual(cap(current()).originalInputs,{depth:900});
edit(g=>{
  delete slab(g).originalInputs.pcI;
  slab(g).pcY=120;
});
assert.equal(slab(current()).originalInputs.pcI,960e6);
assert.equal(Object.hasOwn(slab(current()).originalInputs,'pcY'),false);

for(const h of [{pcI:920e6},{pcY:110},{printed:{}},{fc:35},[],null,0,{'wrong':null}])
  reject(g=>slab(g).originalInputs=h,/이력/);
reject(g=>cap(g).originalInputs.depth=950,/이력/);
reject(g=>g.piles.caps[0].originalInputs={depth:900},/이력/);
for(const patch of [{pcI:1},{pcI:2e9},{pcArea:9e6},{pcY:1},{pcY:240},{unitWeight:'24'},
  {pcY:null},{jackingPct:0},{initialLossPct:-2},{additionalLossPct:88},{strandCoverMm:245}]){
  reject(g=>Object.assign(slab(g),patch));
  assert.throws(()=>applyDetail(current(),pos(current(),'slabs'),patch));
}
reject(g=>delete slab(g).pcArea);
reject(g=>g.precast.columns[0].centerMm=250);
reject(g=>cap(g).depth=100);
reject(g=>g.zones[0].wet=-1);
for(const change of [
  g=>slab(g).load.live+=1,g=>slab(g).fc=31,g=>slab(g).printed={row:[55,2,3]},
  g=>g.precast.columns[0].reference.compressionKN=1,
  g=>g.precast.connections[0].reference.shearKN=1,g=>g.plates.slabs[0].liveKPa++,
  g=>g.rc.beamCases.push({id:'R'}),g=>g.piles.references.push({id:'F'}),g=>g.walls.references.push({id:'W'}),
  g=>g.precast.beams[0].id='B2',g=>g.piles.caps.pop(),g=>g.precast.slabs.push(copy(slab(g))),
  g=>g.piles.mats.push(g.piles.caps.pop())
])reject(change,/파일 열기/);
assert.throws(()=>saveGarage(draft,'{bad'));
assert.equal(edits(current()).length,6);
for(const key of Object.keys(delta))restore(key);
assert.deepEqual(current(),base.garage);

// History must follow the ID through row sorting, and disappear when JSON
// restores a value while still carrying the previous, stale history.
edit(g=>{cap(g).depth+=50;g.piles.caps.reverse();});
assert.deepEqual(edits(current()).map(x=>x.id),['F1']);
edit(g=>{g.piles.caps.reverse();cap(g).depth=900;});
assert.deepEqual(current(),base.garage);
edit(g=>{
  g.zones[0].wet+=.1;
  g.layout.levels[1].beams[0].line={D:1};
  g.rc.beams[0].stations[0].tie.spacingMm=110;
  g.plates.slabs[0].candidate.rationale='다른 보강안';
  g.design={lockBeams:true};
});
assert.equal(current().design.lockBeams,true);
assert.equal(edits(current()).length,0);
assert.equal(current().layout.levels[1].beams[0].line.D,1);

// Omitted optional mat stiffness has a null *original*. Explicit removal
// can also be undone when the source specified a numeric stiffness.
for(const initial of [null,15000]){
  draft.req=copy(base);
  const mat={...copy(cap(current())),id:'M',level:'B'};
  if(initial!==null)mat.axialStiffnessKNm=initial;
  current().piles.mats.push(mat);
  const expected=copy(current());
  edit(g=>g.piles.mats[0].axialStiffnessKNm=25000);
  assert.deepEqual(edits(current()).map(x=>x.before),[initial]);
  edit(g=>delete g.piles.mats[0].axialStiffnessKNm);
  if(initial!==null)restore('mats');
  assert.deepEqual(current(),expected);
}

// New files have no trusted predecessor. Reject structurally impossible
// histories, without making any claim about supplier authenticity.
for(const history of [{pcY:1000},{pcI:-1},{pcArea:1},{initialLossPct:95},{id:'S'},{pcY:120},[]]){
  const bad=copy(base.garage);
  slab(bad).originalInputs=history;
  assert.throws(()=>validateDetailHistory(bad));
  assert.throws(()=>originalPrecast(bad.precast));
  assert.throws(()=>checkRequest({...base,garage:bad}));
}
const opened=copy(base);
slab(opened.garage).originalInputs={unitWeight:24};
checkRequest(opened);
assert.equal(originalPrecast(opened.garage.precast).slabs[0].unitWeight,24);
console.log('garage raw input, restoration, history and source isolation OK');
