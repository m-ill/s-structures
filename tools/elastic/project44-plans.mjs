// No private projects, external fonts or browser installation required.
import assert from 'node:assert/strict';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {projectGeometry,projectedWidth} from '../../src/report/danb/projectPlanGeometry.js';
import {projectPlanPages,projectPlanPreview} from '../../src/report/danb/projectPlans.js';
import {framePages,DANB_TEMPLATE,standaloneReport} from '../../src/report/danb/reportKit.js';

const count=(s,expr)=>[...s.matchAll(expr)].length;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,x+' != '+y);
const ids=(s,k)=>[...s.matchAll(new RegExp('data-plan-'+k+'="([^"]+)"','g'))].map(m=>m[1]);
const text=s=>s.replace(/<title>[^<]*<\/title>/g,'').replace(/<[^>]+>/g,' ');
const noBroken=s=>assert.doesNotMatch(s,/\bNaN\b|Infinity|undefined|<script|<img|<foreignObject/iu);

const source=createRc31Model(),before=structuredClone(source);
const options={changedIds:['BX11','C111','joint:N111','F-N011'],project:'도면 대조',revision:'R02'};
const pages=projectPlanPages(source,options);
assert.deepEqual(source,before);
assert.equal(pages.length,6);
assert.ok(pages[0].includes(projectPlanPreview(source,options)));
assert.match(pages[0],/^<article [^>]*data-plan-kind="floor"/);
assert.equal(count(pages.join(''),/<style>/g),1);
for(const [i,body] of pages.entries()) {
  noBroken(body);
  assert.ok(body.includes('data-plan-sheet="S-0'+(i+1)+'"'));
  assert.match(text(body),/도면 대조/);
  assert.match(text(body),/R02/);
}
assert.equal(count(pages[0],/data-plan-changed="true"/g),3);
assert.equal(count(pages[3],/data-plan-changed="true"/g),1);
assert.deepEqual(pages.slice(0,3).flatMap(s=>ids(s,'member')).sort(),source.members.map(m=>m.id).sort());
assert.deepEqual(pages.slice(0,3).flatMap(s=>ids(s,'joint')).sort(),source.designDetails.connections.map(r=>r.id).sort());
assert.deepEqual(ids(pages[3],'footing').sort(),source.designDetails.foundations.map(f=>f.id).sort());
assert.match(text(pages[0]),/4,600/);
assert.match(text(pages[0]),/6,800/);
assert.match(text(pages[0]),/625 × 625/);
assert.match(text(pages[3]),/하부근/);
assert.match(text(pages[3]),/상부근/);
assert.match(text(pages[4]),/9,600/);
const html=await standaloneReport({ok:true,template:DANB_TEMPLATE,title:'도면 검토',pages:framePages(pages,'R02')},{preview:true});
assert.equal(count(html,/class="pfoot"/g),pages.length);
assert.ok(html.indexOf('data-plan-kind="floor"')<html.indexOf('data-plan-kind="foundation"'));
assert.throws(()=>projectPlanPreview(source,{index:99}),/PLAN_VIEW_REQUIRED/);

// Appended history can contain different reinforcement, footprints and nodes.
// Do not duplicate the members or pick the first (historical) version.
const revised=structuredClone(source),d=revised.designDetails;
const f=d.foundations[0],r=d.reinforcement.find(x=>x.memberId==='C100');
d.foundations.push({...f,version:f.version+1,B:2.85,columnOffsetX:.17,columnOffsetY:-.12});
d.reinforcement.push({...r,version:r.version+1,stirrups:{...r.stirrups,spacing:.127}});
d.connections.unshift({...d.connections[0],version:0,nodeId:'removed historical node'});
const revisedViews=projectGeometry(revised,{changedIds:[r.id]});
const base=revisedViews.views.find(v=>v.kind==='foundation');
const footing=base.footings.find(t=>t.id===f.id);
near(footing.x,footing.node.x-.17);
near(footing.y,footing.node.y+.12);
near(footing.b,2.85);
assert.equal(base.footings.length,6);
const result=projectPlanPages(revised,{changedIds:[r.id,f.id]});
assert.match(text(result[0]),/간격 127/);
assert.match(text(result[3]),/2,850 × 3,150/);
assert.match(text(result[3]),/170/);
assert.match(text(result[3]),/-120/);
assert.doesNotMatch(text(pages[0]),/간격 127/);

// Unrelated IDs, reversed incidence, negative coordinates and rolled sections.
const model={
  nodes:[{id:'p',x:-4,y:7,z:-1,support:'fixed'},{id:'q',x:4,y:7,z:-1,support:'pin'},
    {id:'r',x:-4,y:7,z:2.5},{id:'s',x:4,y:7,z:2.5}],
  members:[{id:'한글-7',n1:'r',n2:'p',secId:'h200@1'},{id:'B',n1:'q',n2:'s',secId:'h200@1'},
    {id:'L',n1:'s',n2:'r',secId:'h200@1',localAxis:{roll:90}}],
};
const geo=projectGeometry(model),[elevation,floor]=geo.views;
assert.equal(elevation.kind,'elevation');
assert.equal(floor.kind,'floor');
assert.equal(floor.members[0].top.id,'r');
const beam=floor.members.at(-1);
near(projectedWidth(beam,floor,-8,0),.2);
near(projectedWidth(beam,elevation,-8,0),.1);
const portal=projectPlanPages(model);
assert.equal(portal.length,2);
assert.equal(ids(portal[0],'member').length,3);
assert.equal(ids(portal[1],'support').length,2);
assert.equal(ids(portal[1],'footing').length,0);
assert.match(text(portal[0]),/8,000/);
assert.match(text(portal[0]),/3,500/);
assert.match(text(portal[1]),/기초 치수/);
const skew=structuredClone(model);
skew.nodes[3].x+=.3;skew.nodes[3].y+=.7;
const attack='</text></svg><img src=x onerror="alert(1)"> & 한글';
skew.members[2].id=attack;
skew.stories=[{topZ:2.5,name:attack}];
const angled=projectPlanPages(skew,{project:attack,revision:attack});
noBroken(angled.join(''));
assert.match(angled.join(''),/&lt;img/);
assert.match(angled.at(-1),/도면 색인/);
assert.match(angled.at(-1),/&amp; 한글/);
assert.match(angled.join(''),/경사재/);
for(const [change,re] of [
  [m=>m.units={length:'mm'},/PLAN_LENGTH_UNIT/],
  [m=>m.nodes[0].y=Infinity,/PLAN_NODE_INVALID/],
  [m=>m.members[0].n1='absent',/PLAN_NODE_REFERENCE/],
  [m=>m.members[0].n1=m.members[0].n2,/PLAN_AXES_INVALID/],
  [m=>m.members=[],/PLAN_FRAME_REQUIRED/],
]) {
  const m=structuredClone(model);change(m);
  assert.throws(()=>projectPlanPages(m),re);
}

// Dense artificial grillage. Every ID must be visible on paper in a label
// or the location index; a hidden SVG <title> or data attribute is not enough.
const dense={nodes:[],members:[]};
function add(n1,n2) {
  dense.members.push({id:'V'+String(dense.members.length+1).padStart(4,'0'),n1,n2,secId:'h200@1'});
}
for(let x=0;x<13;x++)for(let y=0;y<13;y++) {
  const id=x+'_'+y;
  dense.nodes.push({id,x:x*5,y:y*4,z:0});
  if(x)add((x-1)+'_'+y,id);
  if(y)add(x+'_'+(y-1),id);
}
const drawings=projectPlanPages(dense);
const words=text(drawings.join(''));
assert.match(words,/확대도/);
assert.match(words,/60,000/);assert.match(words,/48,000/);
for(const m of dense.members)assert.ok(words.includes(m.id),m.id);
console.log('Project plans passed: levels, versions, offsets, roll, elevation, escaping and '+dense.members.length+' dense labels.');
