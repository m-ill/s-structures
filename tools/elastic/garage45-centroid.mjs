// A single unrounded centroid must reproduce the *entire* printed sheet.
// The design and the nominal arithmetic stay as provided.
import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {precastCatalog,precastReview} from '../../src/design/garage/precast.js';
import {runProject,verifyProject} from '../../src/design/project/workflow.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {garageResults} from '../../src/ui/project/garageUI.js';

const req=garageExample(),item=req.garage.precast.beams[0];
const ids=['pe','pPos','pConstruct','v1.vcw'];
const zeros=Object.fromEntries(ids.map(k=>[k,[0,4,3]]));
function sheet(y){
 const c=precastReview({...item,strandCoverMm:y,printed:zeros}).comparisons;
 assert.equal(c.length,ids.length);
 return Object.fromEntries(c.map(v=>[v.id,[+v.computed.toFixed(4),4,v.page]]));
}
const y=item.strandCoverMm,step=1/item.strands[0].count;
item.printed=sheet(y+step);
item.inputDigits={strandCoverMm:[0,2]};
const raw=structuredClone(item),isTest=v=>Boolean(v.commonCentroid);
const table=p=>precastCatalog({beams:[p]})[0];
const nominal=precastReview(item),r=table(item),moved=r.comparisons.filter(isTest);
assert.equal(moved.length,3);
assert.ok(!nominal.comparisons.some(isTest));
for(const c of moved){
 assert.equal(c.match,false);
 assert.equal(c.withinResolution,true);
 assert.equal(c.commonCentroid.mm,y+step);
 assert.equal(c.commonCentroid.verified,4);
 assert.equal(c.commonCentroid.adopted,false);
 assert.ok(Math.abs(c.commonCentroid.computed-c.printed)<.00005);
 assert.equal(c.computed,nominal.comparisons.find(v=>v.id===c.id).computed);
}
for(const key of ['holds','forces','checks','capacity','status'])
 assert.deepEqual(r[key],nominal[key]);
assert.deepEqual(raw,item);
const shifted=sheet(y-step);
for(const invalidate of [
 x=>delete x.inputDigits,
 x=>x.printed={pe:x.printed.pe,pPos:x.printed.pPos},
 x=>x.printed.pe=[44.36,0,3],
 x=>delete x.printed['v1.vcw'],
 x=>x.inputDigits.strandCoverMm=[0,0],
 x=>x.inputDigits.strandCoverMm=[1,2],
 x=>x.strands[0].yMm=y,
 x=>x.printed.vary=[44,3,2],
 x=>x.duplicateOf='copy',
 x=>x.printed.pPos=shifted.pPos,
 x=>x.printed.pConstruct=sheet(y).pConstruct,
 x=>x.printed.pe[0]++,
 x=>x.printed.pe[3]='coefficient-fit'
]){
 const q=structuredClone(item);
 invalidate(q);
 assert.ok(!table(q).comparisons.some(isTest));
}
const result=await runProject(req);
const active=result.trial??result.base;
const t=result.reference.rows.find(q=>q.id===item.id&&q.family==='precast');
assert.equal(t.comparisons.filter(v=>v.group==='resolution').length,3);
assert.equal(t.comparisons.filter(v=>v.group==='matched').length,1);
const other=structuredClone(req);
delete other.garage.precast.beams[0].inputDigits;
const old=await runProject(other);
assert.deepEqual(result.changes,old.changes);
assert.deepEqual(result.base.members,old.base.members);
assert.deepEqual(result.base.summary,old.base.summary);
assert.deepEqual(verifyProject(JSON.parse(JSON.stringify(result)),req).digest,result.digest);
assert.match(garageResults(result,active),/강선 도심의 표시 정밀도/);
const pages=projectReport(result,{selection:result.trial?'trial':'base'}).pages.join('');
assert.match(pages,/공통 도심에서 재계산/);
assert.match(pages,/설계 미반영/);
assert.match(pages,/도심의 반올림 범위와 검산 예시/);
console.log('PASS shared input precision, nominal strand geometry, whole sheet and publication exclusions');
