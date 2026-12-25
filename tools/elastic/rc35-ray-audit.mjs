// RC35 section regression. Run from the repository root with --check.
// Demand tuples are frozen at f0dc5bda. This does not regenerate frame loads,
// qualify a design, or prove that numerical root finding is exhaustive.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {sections35} from '../../src/design/rc31/rc35Limits.js';
import {createKdsSectionEvaluator} from '../../src/design/rc/kdsStrength.js';
import {independent,auditPaths,readTrace} from './rc35-ray-reference.mjs';
const {abs,hypot,max}=Math;

const [mode,...traceArgs]=process.argv.slice(2);
assert.equal(mode,'--check');
assert.ok(!traceArgs.length||traceArgs.length===2&&['detail','R35'].includes(traceArgs[0])&&traceArgs[1],
 'Pass --check or --check <trial> <columns.csv>');
const HASH='b4733d005a3cb8a372ae196ddff66a5dbb65baf80c4009e48df12f4a47a06526';
const columns=['trial','group','method','comboId','offset','memberId','axis','index','x',
 'N','My','Mz','legacySin','legacyCapacity','rootCount','minimum','masks'];
const expected={detail:{residual:[10,6,14],adjacent:[16,0,10],principal:[0,0,4]},
 R35:{residual:[122,29,8],adjacent:[20,4,4],principal:[32,8,4]}};
const near=(x,y,t)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<t,
 'Expected '+x+' within '+t+' of '+y);

function modelData(trial) {
 const model=studyFrame(trial);
 assert.equal(frameHash(model),RC35_FRAMES[trial]);
 const cases=studyCases(model,true).slice(0,trial==='detail'?18:100);
 const keys=new Set(cases.map(c=>c.comboId+'|'+c.offset));
 assert.equal(keys.size,trial==='detail'?18:100);
 return {keys,sections:sections35(model),curves:new Map(),evaluate:createKdsSectionEvaluator()};
}
function decode(raw) {
 assert.ok(raw.length<=100000);
 assert.equal(createHash('sha256').update(raw).digest('hex'),HASH,'ray fixture SHA-256');
 return JSON.parse(raw);
}
function validate(packet,models) {
 assert.equal(packet.version,'rc35-ray-fixtures-v1');
 assert.equal(packet.baseline,'f0dc5bda');
 assert.equal(packet.sectionConvention,'rc-section');
 assert.equal(packet.designTransferAllowed,false);
 assert.equal(packet.engineeringQualification,'NOT_ESTABLISHED');
 assert.equal(packet.exhaustiveRootProof,false);
 assert.equal(packet.sourceRowsReclassified,0);
 assert.deepEqual(packet.fields,columns);
 assert.deepEqual(packet.units,{x:'m',N:'kN',My:'kN.m',Mz:'kN.m',capacity:'kN.m'});
 assert.equal(packet.rows.length,291);
 const inventory={},ids=new Set(),stations=new Set(),rows=[];
 for(const trial of Object.keys(expected)){
  assert.equal(packet.sourceHash[trial],RC35_FRAMES[trial]);
  inventory[trial]={residual:[0,0,0],adjacent:[0,0,0],principal:[0,0,0]};
 }
 for(const tuple of packet.rows){
  assert.equal(tuple.length,columns.length);
  const row=Object.fromEntries(columns.map((k,i)=>[k,tuple[i]]));
  const {trial,group,method,comboId,offset,memberId,axis,index,x,N,My,Mz,
   legacySin,legacyCapacity,rootCount,minimum,masks}=row;
  assert.ok(Object.hasOwn(models,trial)&&Object.hasOwn(expected[trial],group));
  const model=models[trial],s=model.sections.get(memberId);
  assert.ok(model.keys.has(comboId+'|'+offset)&&['direct','sway'].includes(method));
  assert.ok(['My','Mz'].includes(axis)&&Number.isInteger(index)&&index>0);
  assert.ok(memberId.startsWith('C')&&s&&x>=0&&x<=s.length+1e-10);
  assert.ok([offset,x,N,My,Mz,legacySin,legacyCapacity,minimum].every(Number.isFinite));
  assert.ok(N<0&&hypot(My,Mz)>1e-9&&minimum>0&&legacyCapacity>0&&legacySin>=0&&legacySin<=1);
  assert.ok([2,3,4].includes(rootCount)&&masks.length===rootCount&&new Set(masks).size===rootCount);
  assert.ok(masks.every(i=>Number.isInteger(i)&&i>=0&&i<65536));
  // Principal-axis cases retain the station of their axial force only.
  const source=JSON.stringify([trial,method,comboId,offset,memberId,axis,index,x,N]);
  if(group==='principal'){
   assert.ok(stations.has(source)&&My*Mz===0&&hypot(My,Mz)===1);
  }else if(group==='residual')stations.add(source);
  const id=group==='principal'?JSON.stringify([source,My,Mz]):source;
  assert.ok(!ids.has(id),'duplicate ray input');ids.add(id);
  assert.ok(group==='residual'?legacySin>1e-7:legacySin<1e-8&&legacyCapacity-minimum>1e-5);
  inventory[trial][group][rootCount-2]++;
  rows.push(row);
 }
 assert.deepEqual(inventory,expected);
 return rows;
}

function match(row,roots) {
 assert.equal(roots.length,row.rootCount,'root count');
 assert.deepEqual(roots.map(r=>r.mask),row.masks,'active steel sets');
 near(roots[0].capacity,row.minimum,1e-8);
}

function rejectMutations(packet,models,row,roots){
 const fail=edit=>{
  const p=structuredClone(packet);edit(p);
  assert.throws(()=>validate(p,models),assert.AssertionError);
 };
 fail(p=>p.rows.pop());
 fail(p=>p.rows[0]=p.rows[1]);
 fail(p=>p.rows[0][columns.indexOf('offset')]=.25);
 fail(p=>p.rows[0][columns.indexOf('legacySin')]=0);
 fail(p=>p.rows[0][columns.indexOf('rootCount')]++);
 fail(p=>p.designTransferAllowed=true);
 fail(p=>p.sourceHash.R35=p.sourceHash.detail);
 assert.throws(()=>match(row,roots.slice(1)),assert.AssertionError);
 assert.throws(()=>match({...row,minimum:row.minimum+.01},roots),assert.AssertionError);
 assert.throws(()=>match({...row,masks:row.masks.toReversed()},roots),assert.AssertionError);
}

const fixture='verification/fixtures/rc35/ray-fixtures.json';
const bytes=readFileSync(fixture),packet=decode(bytes);
assert.throws(()=>decode(Buffer.concat([bytes,Buffer.from(' ')])),/SHA-256/);
const models=Object.fromEntries(Object.keys(expected).map(k=>[k,modelData(k)]));
const rows=validate(packet,models);
const stats={samples:rows.length,roots:0,comparisons:0,maxCapacityDifference:0,maxSin:0,maxRelativeAxial:0};
for(const row of rows){
 try{
  const model=models[row.trial],section=model.sections.get(row.memberId);
  const roots=independent(row,section);
  match(row,roots);
  if(row===rows[0])rejectMutations(packet,models,row,roots);
  stats.roots+=roots.length;
  auditPaths(row,model,section,roots[0].capacity,stats);
 }catch(error){
  console.error('RC35 ray input',row);
  throw error;
 }
}
assert.equal(stats.roots,717);
assert.equal(stats.comparisons,1164);
// Strict residual descent can stall at the change in compressed corner.
// Keep the physical near-axis load. A unit principal-axis demand is different.
const corners=[
 ['C102',-281.170124763194,-.00035700979412423006,-19.290042092205958,4,545.481099814974],
 ['C211',-279.12812608153774,.01972288376270015,-7.957200134955119,2,544.9195405143312]
];
for(const [memberId,N,My,Mz,rootCount,minimum]of corners){
 const row={memberId,N,My,Mz,rootCount},m=models.R35,section=m.sections.get(memberId);
 const roots=independent(row,section);
 assert.equal(roots.length,rootCount);
 near(roots[0].capacity,minimum,1e-8);
 auditPaths(row,m,section,minimum,stats);
 stats.roots+=roots.length;
 stats.samples++;
}
assert.equal(stats.roots,723);
assert.equal(stats.comparisons,1172);
console.log('RC35 section rays, numerical regression only',stats);

// Optional offline check. The original column loads are identified before
// any numerical work, including order, component, station and section sign.
// The larger CSV is generated locally, never fetched during app startup.
function checkTrace(trial,file){
 const reference={
  detail:{n:8366,counts:[7278,618,55,415],changed:30,lower:446,anchors:56,
   hash:'e12cc508ceea1d1283f8cb9bf892b017c56bffdaf16fa46a1974c5ec93acebe2'},
  R35:{n:48812,counts:[41852,4033,1221,1706],changed:159,lower:4212,anchors:187,
   hash:'ca3842db1e71ebc9c72f83f647ce4447f405cfdae44b2ed472e96c828167d427'}
 }[trial];
 const model=models[trial],{rows:loads,observed}=readTrace(file);
 assert.equal(loads.length,reference.n);
 const records=loads.map((r,i)=>[...r,...observed[i]]);
 const hash=createHash('sha256').update(JSON.stringify(loads)).digest('hex');
 assert.equal(hash,reference.hash,'input, order, count or model mismatch');
 const identify=([m,id,o,member,axis,index,x])=>JSON.stringify([m,id,o,member,axis,index,x]);
 const pinned=new Map(rows.filter(r=>r.trial===trial&&r.group!=='principal')
  .map(r=>[identify([r.method,r.comboId,r.offset,r.memberId,r.axis,r.index,r.x]),r]));
 assert.equal(pinned.size,reference.anchors);
 const count=[0,0,0,0];
 let lowest=0,highest=0,maxSingle=0,maxMultiple=0,maxSine=0,maxAxial=0,changed=0,found=0,lower=0;
 for(const f of records){
  const [,,,,memberId,,,,,N,My,Mz,balanced,n,original,selected,largest,ratio,axial,sine]=f;
  assert.ok(axial>=0&&axial<=1e-7&&sine>=0&&sine<=1e-7);
  assert.ok(selected>0&&largest>=selected&&original>0&&Number.isInteger(n)&&n>=1&&n<=4);
  near(hypot(My,Mz)/selected,ratio,1e-12);
  const guide=pinned.get(identify(f.slice(1,8)));
  if(guide){
   assert.deepEqual([N,My,Mz],[guide.N,guide.My,guide.Mz]);
   assert.equal(guide.group==='residual',!balanced);
   near(original,guide.legacyCapacity,1e-8);
   near(selected,guide.minimum,1e-6);
   assert.equal(n,guide.rootCount);
   pinned.delete(identify(f.slice(1,8)));
  }else assert.equal(balanced,true);
  const roots=independent({N,My,Mz},model.sections.get(memberId));
  assert.equal(n,roots.length,'solution count at '+f.slice(0,9).join('/'));
  const a=abs(roots[0].capacity-selected),b=abs(roots.at(-1).capacity-largest);
  // A single equilibrated solution retains the original axial stopping
  // tolerance. Multiple solutions use a tighter simultaneous iteration.
  assert.ok(max(a,b)<(n===1?5e-5:1e-6),'capacity at '+f.slice(0,9).join('/'));
  if(n===1)maxSingle=max(maxSingle,a);else maxMultiple=max(maxMultiple,a);
  lowest=max(lowest,a);highest=max(highest,b);
  maxAxial=max(maxAxial,axial);maxSine=max(maxSine,sine);
  count[n-1]++;found+=n;
  if(!balanced)changed++;
  else if(original-selected>1e-5)lower++;
 }
 assert.equal(pinned.size,0);
 assert.deepEqual(count,reference.counts);
 assert.equal(changed,reference.changed);
 assert.equal(lower,reference.lower);
 console.log(JSON.stringify({trial,inputSha256:hash,checked:records.length,count,found,changed,lower,
  matched:reference.anchors,lowest,highest,maxSingle,maxMultiple,maxSine,maxAxial,designTransferAllowed:false}));
}
if(traceArgs.length)checkTrace(...traceArgs);
