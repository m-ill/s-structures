// node tools/elastic/rc34-detail-tests.mjs detail-book.json detail-review.json
// Geometry-only export: replace detail-review.json with detail-shapes.json.
// Without file arguments the script generates a synthetic smoke-test model.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {stableHash} from '../../src/core/stableHash.js';
import {extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {rc34DetailReview,rc34DetailCoverage} from '../../src/design/rc31/rc34DetailReview.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {detailGeometryInputHash} from '../../src/design/rc/preparedDetailGeometry.js';

const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
const [input,report,...runs]=process.argv.slice(2);
const raw=input?read(input):createRc31Model({columnWidth:.66,beamDepthY:.68,mainX:13,mainY:13,
 sideX:13,sideY:13,rc34Layout:true,rc34Plane:.024,rc34CoverX:.052,rc34CoverY:.042});
if(raw.pages)assert.equal(raw.pages.length,1);
const model=raw.pages?extractProductModel(JSON.stringify(raw)):raw;
const before=frameHash(model),geometry=detailGeometryInputHash(model);
const packet=report?read(report):rc34DetailReview(model);
const review=packet.details??packet;
if(packet.version!==undefined){
 const {digest,...data}=packet;
 assert.equal(data.version,'rc34-kds-candidate-v1');
 if(raw.pages)assert.equal(raw.fixtureVersion,data.version);
 assert.equal(data.selected,false);
 assert.equal(data.designTransferAllowed,false);
 if(digest===undefined)assert.equal(data.scope,'numerical preflight, no receipt');
 else{
  assert.equal(data.disposition,'REVIEW_REQUIRED');
  assert.equal(data.engineeringQualification,'NOT_ESTABLISHED');
  assert.equal(digest,stableHash(data));
 }
}
const sources=[];
if(packet.details){
 assert.equal(packet.sourceHash,before);
 sources.push([packet.direct,packet.ties],[packet.linear,packet.linearTies]);
}
assert.ok(!packet.details||!runs.length,'A full review already contains both analysis results');
for(const file of runs)sources.push([read(file),null]);
const c=review.candidate,s=c.summary;
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,[a,b].join(' / '));
assert.equal(review.sourceHash,before);
assert.equal(c.sourceHash,before);
assert.equal(c.status,'OK');
assert.equal(c.appliedToModel,false);
const p=c.placement,planes=p.columnAndPanel;
assert.equal(p.geometryInputHash,geometry);
assert.equal(p.appliedToAnalysis,false);
assert.equal(p.appliedToModel,false);
assert.deepEqual(planes.pairs,['2:7','3:8','4:9','11:12','13:14','15:16']);
assert.deepEqual(planes.sourceOffsets,[-.019,-.019,-.019,.019,.019,.019]);
assert.deepEqual(planes.proposedOffsets,[-.018,-.018,-.019,.020,.020,.020]);
for(const row of c.schedule){
 const j=model.designDetails.connections.find(d=>d.nodeId===row.id);
 const d=model.designDetails.reinforcement.find(d=>d.memberId===(j?.columnMemberId??row.id));
 const source=d.crossTiePlaneOffsets.map(Number);
 const shape=c.shapes.find(s=>s.shapeId===row.shapeId);
 if(j)assert.deepEqual(j.jointCrossTiePlaneOffsets.map(Number),source);
 if(row.kind==='beam')assert.deepEqual(row.offsets,source);
 else{
  assert.deepEqual(source,planes.sourceOffsets);
  assert.deepEqual(row.pairs,planes.pairs);
  assert.deepEqual(row.offsets,planes.proposedOffsets);
 }
 assert.equal(shape.hoop.planeOffset,0);
 assert.deepEqual(shape.bars,d.bars.map(({y,z,diameter})=>({y,z,diameter})));
 for(const phase of shape.phases)assert.deepEqual(phase.map(t=>t.planeOffset),row.offsets);
}
for(const x of [review,c]){
 assert.equal(x.designTransferAllowed,false);
 assert.equal(x.fabricationApproved,false);
 assert.equal(x.qualifiedSeismicCredit,false);
 assert.equal(x.methodReviewRequired,true);
}
assert.equal(c.scheduleHash,stableHash([before,c.schedule,c.shapes]));
assert.deepEqual([c.schedule.length,c.shapes.length,s.verifiedFaces,s.verifiedColumns,
 s.verifiedJoints,s.panelInterfaces,s.columnDirections,s.outerOnlyShortfalls],[57,3,42,18,18,30,36,36]);
assert.deepEqual([review.summary.quantity.levelsInPanels,s.quantity.levelsInPanels,
 s.quantity.levels,s.quantity.ties,s.hookContacts],[390,0,1920,8928,17856]);
assert.equal(s.projectionCrossings,0);
assert.ok(s.maxSupportedClear<.15&&s.maxHoopExtent<=.05&&s.maxColumnPanelPitch<=.07);
const w=s.criticalClearance,h=p.criticalChord;
assert.deepEqual([h.id,h.mark],[w.id,w.mark]);
const delta=h.hoopChordXYZ.map((x,i)=>x-h.tieChordXYZ[i]);
close(Math.hypot(...delta)-.00953+h.hoopSagitta+h.tieSagitta,w.upperBound);
assert.ok(w.lowerBound>.0024);
for(const f of c.faces){
 assert.ok(f.hoop>0&&f.crossTie>0&&f.levelsInPanel===0);
 assert.ok(f.first<=.05&&f.zoneLevels>0&&f.maxSpacing<=f.spacingLimit);
}
for(const j of c.joints){
 assert.ok(j.links.every(l=>l.alternationContinuous&&l.separation>0&&l.pitch<=.07));
 assert.ok(j.beamClearanceLowerBound>.003);
}
for(const d of c.columns.flatMap(q=>q.amount.directions)){
 close(d.nominal,5*71.33e-6);
 assert.ok(d.required>d.outer&&d.nominal>=d.required&&d.ratio<1);
}
for(const shape of c.shapes){
 assert.equal(shape.hoop.primitives.length,11);
 const {shapeId,...definition}=shape;
 assert.equal(shapeId,stableHash(definition));
 for(const [i,first] of shape.phases[0].entries()){
  const next=shape.phases[1][i];
  assert.deepEqual(first.bars,next.bars);
  assert.deepEqual(first.hookAngles,[135,90]);
  assert.deepEqual(next.hookAngles,[90,135]);
  for(const p of [first,next])for(const [k,angle] of p.hookAngles.entries()){
   close(Math.abs(p.primitives[1+k*2].sweep),angle*Math.PI/180);
   assert.ok(p.tails[k]>=6*shape.diameter&&(angle===90||p.tails[k]>=.075));
  }
 }
}
// Reject stale prepared geometry and input outside the declared domain.
assert.throws(()=>rc34DetailReview(model,{version:'stale'}),/PREPARED_DETAIL_GEOMETRY_STALE/);
const reject=edit=>{
 const altered=structuredClone(model);
 edit(altered);
 assert.throws(()=>rc34DetailReview(altered),/RC34_DETAIL_/);
};
reject(m=>m.designDetails.connections.pop());
reject(m=>m.members[0].localAxis.roll=15);
reject(m=>m.designDetails.reinforcement[0].stirrups.area*=2);
reject(m=>m.designDetails.connections[0].jointWidth+=.01);
reject(m=>m.designDetails.connections[0].jointCrossTieBarPairs.reverse());
reject(m=>m.designDetails.connections[0].jointCrossTiePlaneOffsets[0]='-0.018');
reject(m=>m.designDetails.reinforcement.find(d=>d.memberId==='C100').crossTiePlaneOffsets[0]='-0.018');
const bx=model.designDetails.reinforcement.find(d=>d.memberId==='BX10');
const beam=c.schedule.find(r=>r.id==='BX10');
const spec={B:.26,H:.84,length:beam.end-beam.start,count:beam.count,offsets:beam.offsets};
const cage=detailCages();
assert.equal(cage(bx,spec).detail.status,'OK');
const clash=cage(bx,{...spec,offsets:beam.offsets.map(()=>.019)});
assert.equal(clash.detail.checks.outerCrossTie,'NG');
assert.equal(clash.detail.status,'NG');
const old=structuredClone(bx);
for(const b of old.bars.slice(-2))b.y-=.003;
const oldShape=cage(old,spec).detail;
assert.ok(oldShape.maxSupportedClear>.15);
assert.notEqual(oldShape.status,'OK');
const results=[];
for(const [run,expected] of sources){
 const source=stableHash(run);
 if(packet.details)assert.ok(expected);
 const out=rc34DetailCoverage(model,review,run);
 if(expected)assert.deepEqual(out,expected);
 assert.equal(out.total.rows,702);
 assert.equal(out.total.methodReview,702);
 assert.equal(out.roles.beam.rows,378);
 assert.equal(out.roles.column.rows,324);
 assert.equal(out.sourceRowsReclassified,0);
 assert.equal(out.geometryStatus,'OK');
 assert.equal(stableHash(run),source);
 const invalid={...run,rows:run.rows.filter(r=>r.checkId==='rc-confinement')};
 const strength=new Set(model.loadCombinations.filter(x=>x.type==='strength').map(x=>x.id));
 const i=invalid.rows.findIndex(r=>strength.has(r.comboId));
 const duplicate=structuredClone(invalid.rows[i]);
 duplicate.specialFrame[0]=duplicate.specialFrame[1];
 const original=invalid.rows[i];
 invalid.rows[i]=duplicate;
 assert.throws(()=>rc34DetailCoverage(model,review,invalid),/SPECIAL_FRAME_ROWS/);
 invalid.rows[i]=original;
 invalid.rows.splice(i,1);
 assert.throws(()=>rc34DetailCoverage(model,review,invalid),/STRENGTH_ROWS/);
 const stale=structuredClone(review);
 stale.candidate.placement.appliedToAnalysis=true;
 assert.throws(()=>rc34DetailCoverage(model,stale,run),/COVERAGE_PLANES/);
 stale.candidate.placement.appliedToAnalysis=false;
 stale.candidate.shapes[0].phases[0][0].hookAngles=[135,135];
 assert.throws(()=>rc34DetailCoverage(model,stale,run),/COVERAGE_SOURCE/);
 results.push(out);
}
assert.equal(frameHash(model),before);
assert.equal(detailGeometryInputHash(model),geometry);
console.log(JSON.stringify({test:'rc34-detail',sourceHash:before,scheduleHash:c.scheduleHash,results}));
