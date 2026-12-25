// Replay the geometry-only RC34 placement trial on the frozen R35 frame.
// node tools/elastic/rc35-detail.mjs NEW_FILE.json
// node tools/elastic/rc35-detail.mjs --check verification/evidence/rc35/detail-R35.json
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {rc34DetailReview} from '../../src/design/rc31/rc34DetailReview.js';
import {RC35_FRAMES,studyFrame} from '../../src/design/rc31/rc35Models.js';

const args=process.argv.slice(2),check=args[0]==='--check',file=args[+check];
assert.ok(args.length===(check?2:1)&&file?.endsWith('.json'),'Expected [--check] FILE.json');
const trial='R35',model=studyFrame(trial),before=stableHash(model);
const review=rc34DetailReview(model),c=review.candidate;
assert.equal(stableHash(model),before);
assert.equal(frameHash(model),RC35_FRAMES[trial]);
const restrictions={designTransferAllowed:false,fabricationApproved:false,
 qualifiedSeismicCredit:false,methodReviewRequired:true};
for(const r of [review,c]){
 assert.equal(r.sourceHash,RC35_FRAMES[trial]);
 for(const [key,value] of Object.entries(restrictions))assert.equal(r[key],value);
}
assert.equal(c.modelDetailHash,review.modelDetailHash);
assert.equal(c.scheduleHash,stableHash([c.sourceHash,c.schedule,c.shapes]));
assert.equal(c.appliedToModel,false);
assert.equal(c.placement.appliedToModel,false);
assert.equal(c.placement.appliedToAnalysis,false);

const columns=model.members.filter(m=>m.id.startsWith('C')).map(m=>m.id);
const beams=model.members.filter(m=>m.id.startsWith('B'));
const faces=beams.flatMap(m=>[m.n1,m.n2].map(n=>m.id+'@'+n));
const nodes=model.designDetails.connections.map(j=>j.nodeId);
assert.deepEqual([columns.length,beams.length,faces.length,nodes.length],[18,21,42,18]);
function coverage(rows,key,expected,status){
 assert.deepEqual(rows.map(key).sort(),[...expected].sort());
 assert.ok(rows.every(r=>r.status===status));
 return rows.length;
}
for(const [r,status] of [[review,'NOT_CHECKED'],[c,'OK']]){
 assert.equal(r.status,status);
 coverage(r.faces,x=>x.member+'@'+x.node,faces,status);
 coverage(r.columns,x=>x.member,columns,status);
 coverage(r.joints,x=>x.node,nodes,status);
}
const schedule={};
for(const [kind,ids] of [['column',columns],['beam',beams.map(m=>m.id)],['joint',nodes]]){
 const rows=c.schedule.filter(s=>s.kind===kind);
 const count=coverage(rows,s=>s.id,ids,'OK');
 assert.ok(rows.every(s=>s.detail.status==='OK'&&s.clearStart>=0&&s.clearEnd>=0));
 schedule[kind]={count,minEndClearance:Math.min(...rows.flatMap(s=>[s.clearStart,s.clearEnd])),
  maxSpacing:Math.max(...rows.map(s=>s.spacing)),levels:rows.reduce((n,s)=>n+s.count,0)};
}
assert.equal(c.schedule.length,57);
assert.equal(c.summary.projectionCrossings,0);
assert.equal(c.summary.quantity.levelsInPanels,0);
assert.equal(c.summary.panelInterfaces,30);
assert.ok(c.summary.criticalClearance?.lowerBound>0);
const panels=c.joints.map(j=>{
 const w=j.witness;
 assert.ok(j.assembly==='OK'&&j.pathCount>0&&j.links.every(l=>l.status==='OK'));
 assert.ok(w?.id===j.node&&Number.isFinite(w.lowerBound)&&w.lowerBound>0);
 return {node:j.node,paths:j.pathCount,bar:w.bar,mark:w.mark,lowerBound:w.lowerBound};
});
const result={schema:'rc35-detail-v1',trial,sourceHash:review.sourceHash,
 modelDetailHash:review.modelDetailHash,units:review.units,...restrictions,
 selected:false,sourceRowsReclassified:0,
 source:{status:review.status,summary:review.summary},
 candidate:{status:c.status,scope:c.scope,placement:c.placement,scheduleHash:c.scheduleHash,
  schedule,summary:c.summary,panels,outstanding:c.outstanding}};
const text=JSON.stringify(result,(key,value)=>{
 if(typeof value==='number')assert.ok(Number.isFinite(value),key);
 return value;
},2)+'\n';
if(check)assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),result);
else writeFileSync(file,text,{flag:'wx'});
console.log('RC35 R35 geometry',check?'matched':'written',file,
 'source',review.status,'placement',c.status,'clearance m',c.summary.criticalClearance.lowerBound);
