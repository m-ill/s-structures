import assert from 'node:assert/strict';
import {crackRows,crackScreen} from '../../src/design/engine/sectionCrack.js';
import {barLayout,dimensions} from '../../src/design/engine/sectionLayout.js';
import {evaluateSection,screenSection} from '../../src/design/engine/section.js';

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,[x,y].join(' vs '));
// Hand calculation in mm: clear surface distance 70-10+5=65,
// face pitches 162 and 108, uniform side pitch 130, reserve 10.
const s={kind:'beam',b:464,h:1050,top:3,bottom:4,side:6,fy:400,tolerance:5};
const g={inset:70,db:20};
const [face,skin]=crackRows(s,g,'dry');
assert.equal(face.id,'rc-crack');
assert.equal(skin.id,'rc-skin');
assert.equal(face.face,'top');
assert.equal(face.status,'OK');
assert.equal(skin.status,'OK');
close(face.cover,65);
close(face.demand,172);
close(skin.demand,140);
close(skin.fs,800/3);
close(skin.first,231.25);
close(skin.second,315);
close(skin.capacity,231.25);
close(crackScreen(s,g,'dry'),172/231.25);

const [wet,side]=crackRows(s,g,'other');
close(wet.capacity,132.8125);
assert.equal(wet.reason,'FLEXURAL_BAR_SPACING_EXCEEDED');
assert.equal(side.reason,'BEAM_SKIN_SPACING_EXCEEDED');
assert.equal(crackRows({...s,tolerance:0},g,'other')[1].status,'OK');
assert.equal(crackRows({...s,top:5},g,'dry')[0].face,'bottom');
const boundary={...s,b:582.5};
assert.equal(crackRows(boundary,g,'dry')[0].status,'OK');
assert.equal(crackRows({...boundary,b:582.501},g,'dry')[0].status,'NG');
close(crackScreen(boundary,g,'dry'),1);
close(crackRows({...s,fy:300,tolerance:0},{inset:30,db:20},'dry')[0].capacity,420);

const column={...s,kind:'column'};
assert.deepEqual(crackRows(column),[]);
assert.equal(crackScreen(column),0);
assert.equal(crackRows({...s,h:900},g,'dry').length,1);
assert.equal(crackRows({...s,h:900.001},g,'dry').length,2);
assert.equal(crackRows({...s,side:0},g,'dry')[1].reason,'BEAM_SKIN_REINFORCEMENT_REQUIRED');
assert.equal(crackRows({...s,side:1},g,'dry')[1].reason,'BEAM_SKIN_HALF_DEPTH_COVERAGE_REQUIRED');
assert.equal(crackRows({...s,b:950,h:905,side:2},{inset:448,db:20},'dry')[1].reason,'BEAM_SKIN_POSITION_RESERVE');
assert.ok(crackRows(s,g).every(v=>v.status==='NOT_CHECKED'));
assert.ok(Number.isFinite(crackScreen(s,g)));
assert.ok(crackScreen(s,g)>1);
const blocked=crackRows({...s,fy:600},{inset:100,db:20},'other');
assert.ok(blocked.every(v=>v.status==='NG'&&v.ratio===null&&v.capacity<0));
assert.deepEqual(JSON.parse(JSON.stringify(blocked)),blocked);

// Derive both pitches independently from the generated bar coordinates.
const maxGap=coords=>Math.max(...coords.sort((a,b)=>a-b).slice(1).map((v,i)=>v-coords[i]));
let trials=0;
for(const h of [750,900,905,1100])for(const fy of [400,500,600])
 for(const env of ['dry','other'])for(const tolerance of [0,5]){
  const spec={...s,h,fy,tolerance,cover:45,diameter:22,tie:10,spacing:125,length:6};
  const geo=dimensions(spec),bars=barLayout(spec,geo,geo.inset);
  const facePitch=Math.max(...['top','bottom'].map(k=>maxGap(bars.filter(a=>a.face===k).map(a=>1000*a.z))));
  const sidePitch=Math.max(...[-1,1].map(sign=>maxGap(bars.filter(a=>
   Math.abs(a.z*1000*sign-(spec.b/2-geo.inset))<1e-8).map(a=>1000*a.y))));
  const cc=spec.b/2-Math.max(...bars.map(a=>1000*(a.z+a.diameter/2)))+tolerance;
  const k=env==='dry'?280:210,fs=2*fy/3;
  const cap=Math.min(375*k/fs-2.5*cc,300*k/fs);
  const rows=crackRows(spec,geo,env);
  close(rows[0].demand,facePitch+2*tolerance);
  if(h>900)close(rows[1].demand,sidePitch+2*tolerance);
  for(const item of rows){
   close(item.capacity,cap);
   assert.equal(item.status,item.demand>cap?'NG':'OK');
  }
  close(crackScreen(spec,geo,env),Math.max(...rows.map(r=>r.ratio)));
  trials++;
 }
// Keep a missing exposure and a failed side spacing visible after the
// reference is merged with section strength and the candidate ordering.
const sample={kind:'beam',b:460,h:990,fc:30,fy:400,fyt:400,cover:45,aggregate:20,
 tolerance:5,diameter:19,top:4,bottom:4,side:3,tie:10,spacing:120,length:6.4};
const forces=[{comboId:'U',x:3,side:'point',N:0,Vy:140,Vz:0,T:0,My:0,Mz:200}];
for(const [crackEnvironment,status] of [[undefined,'NOT_CHECKED'],['dry','OK'],['other','NG']]){
 const options={crackEnvironment},r=evaluateSection(sample,forces,options);
 assert.equal(r.status,status);
 assert.equal(r.checks.find(v=>v.id==='rc-skin').status,status);
 assert.equal(r.incomplete,status==='NOT_CHECKED');
 assert.equal(r.problems.some(p=>p.id==='rc-skin'),status!=='OK');
 assert.equal(screenSection(sample,forces,options).feasible,status==='OK');
}
console.log(JSON.stringify({suite:'beam-spacing-and-skin',trials,integration:3,ok:true}));
