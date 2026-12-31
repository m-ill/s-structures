// Two wall footings with a possible link across a gap. Dimensions are mm.
import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {extendStrip,stripStudies} from '../../src/design/garage/wallStrips.js';
import {runProject,verifyProject} from '../../src/design/project/workflow.js';
import {reactionFigure} from '../../src/report/danb/garageEvidencePlots.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {garageResults,garagePath} from '../../src/ui/project/garageUI.js';

const req=garageExample(),g=req.garage;
req.strategy='review';
g.wallBase='mapped';
g.matAnalysis={h:1,fine:.5,ratios:[2,1,.5]};
const rect=(x0,x1)=>[[x0,2500],[x1,2500],[x1,4500],[x0,4500]];
g.layout.levels[0].walls.push({id:'P',mark:'PW',a:[2000,3500],b:[4800,3500],material:'RC',t:200});
g.piles.walls=[2000,6200].map((x,i)=>({id:'T'+i,mark:'Line',level:'B',
  depth:700,unitWeight:24,diameter:400,allowCompression:650,allowTension:0,fck:30,polygon:rect(x-1000,x+1000),
  piles:[-500,500].flatMap(a=>[-500,500].map(b=>({x:x+a,y:3500+b})))}));
const combined={id:'Join',ids:['T0','T1'],depths:[700,900],polygon:rect(1000,7200)};
g.piles.continuity=[combined];
const variant={id:'V',source:'Drawing A <strip>',connected:'Join',strip:'T0',
  segments:[{wall:'P',a:[4000,3500],b:[4800,3500]}]};
g.wallStripStudies=[variant];
const prior=structuredClone(req);
const result=await runProject(req);
assert.deepEqual(req,prior);
const [s]=result.studies.strips;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,[a,b]);
assert.equal(s.adopted,false);
assert.equal(s.added.length,1);
const half=2.8*3.2*.2*25/2,weight=2*2*.7*24;
near(s.added[0].N,half);
assert.equal(s.added[0].sourceId,'P');
for(const z of [s.before,s.after]){
 const [a,b]=z.groups;
 near(a.N,2*half+weight);
 // The old cantilever support and the two new vertical reactions
 // have the same resultant and moment about the pile centroid.
 near(a.max,a.N/4+2*half*1.4*.5);
 near(a.min,a.N/4-2*half*1.4*.5);
 assert.equal(b.max,null);
 assert.equal(b.calculated,0);
 for(const p of z.plates){
  near(p.weight,6.2*2*p.depth/1000*24);
  assert.equal(p.ratio,1);
  assert.ok(Number.isFinite(p.rigidMin)&&Number.isFinite(p.low));
  assert.ok(Number.isFinite(p.fine)&&p.residual.every(v=>Math.abs(v)<1e-6));
 }
}
assert.notEqual(s.before.plates[0].fine,s.after.plates[0].fine);
near(s.before.total,s.after.total);
const old=structuredClone(req);
delete old.garage.wallStripStudies;
const plain=await runProject(old);
assert.deepEqual(result.base.foundations,plain.base.foundations);
assert.deepEqual(result.base.ledger,plain.base.ledger);
assert.deepEqual(result.base.summary,plain.base.summary);
assert.equal(plain.studies.strips,undefined);
const copy=JSON.parse(JSON.stringify(result));
assert.equal(verifyProject(copy,req).digest,result.digest);
copy.studies.strips[0].added[0].N++;
assert.throws(()=>verifyProject(copy,req),/RESULT_CHANGED/);
const focus={memberId:'T0',comboId:'service',end:'i'};
const text=projectReport(result,{selection:'base',focus}).pages.join('');
assert.match(text,/벽체 하부 지지 변경/);
assert.match(text,/연결판 두께와 지지 구간/);
assert.match(text,/말뚝 중심 8개/);
// If small tables share a page the illustration yields to the numbers.
const stub={pages:[''],stack:{page:1,cost:300}};
reactionFigure(stub,[s]);
assert.match(stub.pages[0],/압축 기준까지의 차이/);
const full={pages:['table'],stack:{page:1,cost:780}};
reactionFigure(full,[s]);
assert.equal(full.pages[0],'table');
assert.match(text,/&lt;strip&gt;/);
for(const html of [garageResults(result,result.base),garagePath(result.base,focus,g,result.studies)]){
 assert.match(html,/벽체 하부 지지 대조/);
 assert.match(html,/&lt;strip&gt;/);
 assert.doesNotMatch(html,/<strip>/);
}
const bad=fn=>{
 const z=structuredClone(g),q=z.wallStripStudies[0];
 fn(z,q,q.segments[0]);
 assert.throws(()=>extendStrip(z,q));
};
bad(z=>delete z.wallBase);
bad(z=>z.piles.continuity[0].hold=true);
bad((z,q)=>q.strip='other');
bad((z,q,p)=>p.a[1]++);
bad((z,q,p)=>p.a[0]=p.b[0]);
bad((z,q,p)=>q.segments.push({wall:p.wall,a:p.b,b:p.a}));
bad(z=>z.layout.levels[0].walls[0].fixedBase=true);
bad(z=>z.piles.walls[1].wallSegments=[{id:'P',a:[4500,3500],b:[4600,3500]}]);
bad(z=>z.piles.continuity[0].polygon=[[1000,3450],[7200,3450],[7200,4500],[1000,4500]]);
bad(z=>z.piles.continuity[0].polygon=[
 [1000,2500],[4300,2500],[4300,3700],[4500,3700],[4500,2500],
 [7200,2500],[7200,4500],[1000,4500]]);
const empty=structuredClone(g);
empty.wallStripStudies[0].segments[0].b[0]=4400;
assert.throws(()=>stripStudies(empty,result.base),/절점/);
assert.deepEqual(req,prior);
console.log('PASS wall support variants, entire footprint, reactions and report isolation');
