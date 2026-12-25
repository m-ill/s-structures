// RC35 beam demands only. Input signs are already in section convention.
// Run from repository root: node --no-maglev tools/elastic/rc35-beam-audit.mjs
// --check [detail|R35 <local trace -beams.csv or JSON demand list>].
// With no extra arguments, check the 16 pinned section/sign cases only.
// Reuse the independent strip integrals in rc35-ray-reference.mjs.
// Numerical roots are candidates; completeness and design approval are not inferred.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {sections35} from '../../src/design/rc31/rc35Limits.js';
import {createKdsSectionEvaluator} from '../../src/design/rc/kdsStrength.js';
import {independent,auditPaths,readTrace} from './rc35-ray-reference.mjs';
const {abs,hypot,min,max}=Math;
const near=(a,b,t)=>assert.ok(abs(a-b)<t,a+' ~ '+b);

const hashes={detail:'65f5f359541ceadf22916b74ed3c635a7229984d10f8bc7643008d44f6888097',
 R35:'071703e382bb6dc90e85e58c68d17c3950b8406afce6ee9e677e1059570b03bc'};

function checkTrace(v,r,minimum){
 const [initiallyBalanced,verified,first,selected,largest,ratio,axial,sine]=v;
 const {N,My,Mz}=r.sectionDemand,q=r.equilibrium,b=r.rayRecovery,u=hypot(q.My,q.Mz);
 assert.equal(initiallyBalanced,b?.initiallyBalanced??true);
 assert.equal(verified,b?.verified??1);
 near(first,b?.initialCapacity??u,1e-9);near(selected,u,1e-9);
 near(largest,b?.capacityMax??u,1e-9);near(selected,minimum,1e-6);
 near(ratio,r.ratio,1e-12);near(axial,abs(q.N-N)/max(1,abs(N)),1e-12);
 near(sine,abs(q.My*Mz-q.Mz*My)/(u*hypot(My,Mz)),1e-12);
}

// When |nz/ny| <= 0.02, a block reaching even one bar compresses
// at least B*(nearest cover - 0.02*B). Its steel has stress <= -132 MPa.
// This local bound does not exclude responses at other orientations.
function compressionMargin({geometry:{B,H},bars}){
 const d=H/2-max(...bars.map(b=>abs(b.y)));
 const C=34000*B*(d-.02*B);
 assert.ok(bars.every(b=>b.area===.0001267&&(b.physicalArea??b.area)===b.area));
 const T=1000*bars[0].area*(400*bars.length-(400+132-34));
 assert.ok(C>T);
 return C-T;
}

function anchors(trial){
 const raw=readFileSync('verification/fixtures/rc35/beam-anchors.json');
 assert.equal(createHash('sha256').update(raw).digest('hex'),
  '1a76b14041ed8c3970158471034c02dd3caa4bbaa108f2fb0e99fd2506f22ebe');
 const f=JSON.parse(raw);
 assert.equal(f.version,'rc35-beam-stations-v1');
 assert.equal(f.designTransferAllowed,false);
 assert.equal(f[trial].sourceHash,RC35_FRAMES[trial]);
 assert.equal(f[trial].traceHash,hashes[trial]);
 return f[trial].rows;
}

export function auditBeamRays(trial,rows,observed){
 assert.ok(Object.hasOwn(hashes,trial));
 const quick=rows===undefined,examples=anchors(trial);
 if(quick)rows=examples;
 if(!quick)assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),hashes[trial],
  'The signed demands or station inventory differ from the fixed RC35 trace');
 if(observed)assert.equal(observed.length,rows.length);
 const origin=studyFrame(trial);
 assert.equal(frameHash(origin),RC35_FRAMES[trial]);
 const sec=sections35(origin),groups=new Map(),lookup=new Map(),ids=new Set();
 const ics=studyCases(origin,true).slice(0,trial==='detail'?18:100);
 const cases=new Set(ics.map(c=>c.comboId+'|'+c.offset));
 const model={curves:new Map(),evaluate:createKdsSectionEvaluator()};
 const stats={trial,designTransferAllowed:false,exhaustiveRootProof:false,
  localCompressionMarginKN:Infinity,traceChecked:0,sourceHash:RC35_FRAMES[trial],inputHash:hashes[trial],direct:0,sway:0,
  tested:0,comparisons:0,multiple:0,inside:0,maxCapacityDifference:0,maxSin:0,maxRelativeAxial:0,
  maxIndependentSin:0,maxIndependentAxial:0,maxRatio:0,minGapMM:Infinity,maxDirection:0};
 for(const v of rows){
  const [id,method,combo,offset,member,axis,index,x,label,N,My,Mz]=v;
  const s=sec.get(member);
  assert.ok(v.length===12&&id===trial&&['direct','sway'].includes(method)&&cases.has(combo+'|'+offset));
  assert.ok(member.startsWith('B')&&s&&axis==='Mz'&&[1,2].includes(index)&&x>=0&&x<=s.length+1e-10);
  assert.ok(['component','start','end','eighth'].includes(label)&&N===0&&hypot(My,Mz)>1e-9&&abs(My/Mz)<1e-10);
  const token=v.slice(0,8).join('|');
  assert.ok(!ids.has(token));ids.add(token);
  if(!lookup.has(member)){
   lookup.set(member,JSON.stringify([s.geometry,s.mat,s.bars.map(b=>[b.y,b.z,b.area,b.physicalArea])]));
   stats.localCompressionMarginKN=min(stats.localCompressionMarginKN,compressionMargin(s));
  }
  const key=lookup.get(member)+'|'+Math.sign(Mz);
  if(!groups.has(key))groups.set(key,{
   peak:-1,representative:null});
  const g=groups.get(key);
  if(abs(My/Mz)>g.peak){g.peak=abs(My/Mz);g.representative=v;}
  stats[method]++;
 }
 if(!quick)assert.deepEqual([stats.direct,stats.sway,groups.size],trial==='detail'?[6360,3360,4]:[34980,22020,12]);
 assert.equal(groups.size,trial==='detail'?4:12);
 const wide=new Set([...groups.values()].map(a=>a.representative));
 assert.deepEqual([...wide],examples);

 for(const [i,row] of rows.entries()){
  const [,,,,memberId,,,,,N,My,Mz]=row,s=sec.get(memberId),d={memberId,N,My,Mz};
  const full=wide.has(row),roots=independent(d,s,full);
  if(!roots.length)throw Error('No verified root '+JSON.stringify(row));
  const [r]=roots;
  const current=auditPaths(d,model,s,r.capacity,stats,full);
  if(observed){checkTrace(observed[i],current,r.capacity);stats.traceChecked++;}
  stats.tested++;
  stats.multiple+=Number(roots.length>1);stats.inside+=Number(roots.some(v=>v.mask));
  stats.maxIndependentSin=max(stats.maxIndependentSin,r.sine);
  stats.maxIndependentAxial=max(stats.maxIndependentAxial,r.axial);
  stats.minGapMM=min(stats.minGapMM,r.gap*1000);
  stats.maxDirection=max(stats.maxDirection,abs(My/Mz));
 }
 assert.equal(stats.comparisons,2*rows.length+2*wide.size);
 assert.equal(stats.multiple,0,'additional verified roots');
 assert.equal(stats.inside,0,'bar inside compression block');
 return stats;
}
if(import.meta.main){
 const [mode,trial,path,...extra]=process.argv.slice(2);
 assert.ok(mode==='--check'&&!extra.length);
 if(!trial&&!path){
  const groups=['detail','R35'].map(id=>auditBeamRays(id));
  assert.equal(groups[0].tested+groups[1].tested,16);
  assert.equal(groups[0].comparisons+groups[1].comparisons,64);
  console.log('RC35 beam verification: 16 section/sign cases, 64 path comparisons');
 }else{
  assert.ok(Object.hasOwn(hashes,trial)&&path);
  const {rows,observed}=path.endsWith('.json')?{rows:JSON.parse(readFileSync(path,'utf8'))}:readTrace(path);
  console.log(JSON.stringify(auditBeamRays(trial,rows,observed)));
 }
}
