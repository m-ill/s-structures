// End-to-end public fixture. Screen, CLI and replay use the same request.
import assert from 'node:assert/strict';
import {applyDetail,details,edits,originalPrecast} from '../../src/design/garage/details.js';
import {garageExample} from '../../src/design/garage/example.js';
import {runProject,verifyProject,defaultSelection} from '../../src/design/project/workflow.js';
import {projectReadout,projectTrace,focusMember} from '../../src/design/project/inspect.js';
import {readProject,projectBook,acceptReplay} from '../../src/ui/project/files.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {stableHash} from '../../src/core/stableHash.js';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<=tol,JSON.stringify({a,b}));
const request=garageExample();
const saved=JSON.stringify(request);
const log=[];
const result=await runProject(request,{onProgress:p=>log.push(p)});
assert.equal(JSON.stringify(request),saved);
const r=verifyProject(JSON.parse(JSON.stringify(result)),request);
const {base:b,trial:t}=r;
assert.ok(b&&t);
assert.equal(defaultSelection(r),'trial');
assert.equal(r.projectStatus,'PENDING_REVIEW');
assert.equal(r.designTransferAllowed,false);
assert.equal(r.journal.length,1);
assert.equal(r.journal[0].analysis,'rerun');
assert.notEqual(b.sourceHash,t.sourceHash);
assert.equal(r.comparison.actionsChanged,false); // Only bar spacing changed.
assert.deepEqual(r.comparison.regressions,[]);
assert.ok(b.summary.counts.NG>t.summary.counts.NG);
for(const s of ['base','trial']){
  const stages=log.filter(x=>x.pass===s).map(x=>x.stage);
  for(const k of ['loads','analysis','panels','members','joints'])assert.ok(stages.includes(k),k);
  const v=r[s];
  assert.deepEqual(v.diagnostics.map(q=>q.cases.map(x=>x.key)),[['E','W'],['D','L']]);
  assert.ok(v.diagnostics.every(q=>q.cases.every(x=>x.rel<1e-8&&x.err<1e-6)));
  for(const {input,applied,reaction} of Object.values(v.ledger.balance)){
    near(input,applied);near(input,reaction);
  }
  assert.equal(v.members.length,13);
  assert.equal(v.panels.length,2);
  assert.equal(v.summary.hollow,1);
  near(v.panels[0].area,6.4*7);
  near(v.panels[1].area,4.6*7);
  for(const p of v.panels)near(p.area,p.paths.reduce((a,x)=>a+x.area,0));
  near(v.ledger.openArea,0);
  near(v.ledger.total.L,(6.4*3.5+4.6*2.5)*7);
  near(v.ledger.total.W,11*7*2);
  near(v.ledger.total.D,(6.4*1.25+4.6*1.45)*7);
  const f=v.foundations;
  assert.equal(f.totals.calculated,24);
  near(f.totals.applied,v.ledger.total.E+v.ledger.total.D+v.ledger.total.L);
  near(f.totals.reaction,f.totals.applied+6*3*3*.9*24);
  for(const row of f.rows)for(const c of Object.values(row.cases)){
    near(c.piles.reduce((s,p)=>s+p.reaction,0),c.N);
    assert.equal(c.designTransferAllowed,false);
  }
  const col=v.demand.groups.find(x=>x.kind==='column');
  const [P,Mx,My,Vx,Vy]=col.fields;
  const key=x=>[x.member,x.combo,x.side];
  assert.deepEqual(key(P),key(Mx));
  assert.deepEqual(key(P),key(My));
  for(const x of [P,Mx,My,Vx,Vy]){
    const action=v.members.find(m=>m.id===x.member).actions.find(a=>a.combo===x.combo&&a.side===x.side);
    near(x.computed,x===P?action.compressionKN:Math.abs(action[x.key]));
    if(x===Vx||x===Vy)near(x.concurrent,action.compressionKN);
  }
  near(Vx.printedAxial,680);
  near(Vy.printedAxial,750);
}
const focus=focusMember(t),path=projectTrace(t,focus);
assert.equal(focus.memberId,'L1');
assert.ok(path.path.base&&path.path.steps.length>=3);
const query={revision:t.id,...focus,comboId:'strength',supportId:path.path.base};
const info=projectReadout(r,'trial',query);
assert.ok(info.trace.foundation.N>0);
assert.equal(info.trace.foundation.id,path.path.base);
near(info.trace.floor.area,6.4*7);
assert.equal(info.trace.factors.L,1.6);
assert.equal(info.trace.foundation.calculated,info.trace.foundation.count);
near(info.trace.foundation.reactions.reduce((s,v)=>s+v.reaction,0),info.trace.foundation.N);
const nextPile=projectReadout(r,'trial',{...query,offset:1,limit:1}).trace.foundation.reactions;
assert.deepEqual(nextPile,info.trace.foundation.reactions.slice(1,2));
nextPile[0].reaction=-1e9;
assert.equal(verifyProject(r,request).digest,r.digest);
assert.throws(()=>projectReadout(r,'base',query),/STALE/);
assert.throws(()=>projectTrace(t,{...focus,supportId:'not-connected'}),/SUPPORT/);
const note='<img onerror="boom"> & test';
const book=projectBook(request,r,'trial',{comment:note,focus});
const again=readProject(JSON.stringify(book));
assert.equal(again.replay.comment,note);
assert.equal(again.request.analysis,'garage');
acceptReplay(again.replay,await runProject(again.request));
const report=projectReport(r,{selection:'trial',comment:note,focus});
assert.deepEqual(report.index[0],['구조 평면도',1]);
const pages=report.pages.join('\n');
assert.match(pages,/&lt;img/);
const toc=report.index.find(([label])=>label==='계산서 개요')[1];
assert.ok(toc>4);
assert.ok(report.pages[0].includes('#pj-page-'+toc+'"'));
for(const title of ['중공판 단면','PC 보 단면','PC 기둥 단면','PHC 독립기초 평면'])
  assert.ok(report.pages.slice(0,toc-1).some(p=>p.includes(title)&&p.includes('<svg')),title);
assert.doesNotMatch(pages,/onerror="boom"|undefined|NaN|\[object Object\]/);
assert.ok(report.pages.length>=20);
book.projectReview.request.garage.zones[0].live++;
assert.throws(()=>readProject(book),/BOOK_CHANGED/);
const altered=structuredClone(r);
altered.trial.foundations.rows[0].cases.service.N++;
assert.throws(()=>verifyProject(altered,request),/RESULT_CHANGED/);

// A change in the load must reach an actual support. Worksheet values must
// only change the comparison, never the new analysis or the selected bars.
const update=async f=>{
  const req=JSON.parse(saved);
  f(req.garage);
  return runProject(req);
};
const high=await update(g=>g.zones[0].live+=1);
near(high.base.foundations.totals.reaction-b.foundations.totals.reaction,6.4*7);
assert.notEqual(stableHash(high.base.joints),stableHash(b.joints));
assert.notEqual(stableHash(high.base.members),stableHash(b.members));
assert.throws(()=>acceptReplay(again.replay,high),/REPLAY_CHANGED/);
const fake=await update(g=>g.precast.columns[0].reference.compressionKN=8e6);
for(const field of ['panels','members','joints','foundations','ledger']){
  assert.equal(stableHash(fake.base[field]),stableHash(b[field]),field);
}
assert.notEqual(stableHash(fake.base.demand),stableHash(b.demand));
const lock=await update(g=>g.design={lockPanels:true,lockBeams:true});
assert.equal(lock.trial,null);
const guarded=await update(g=>g.layout.levels[1].slabs[1].locked=true);
assert.equal(guarded.trial,null);
for(const invalid of [
 g=>g.layout.units='m',g=>g.layout.levels[1].beams[0].id='L1',
 g=>g.zones[0].live=-1,g=>g.layout.levels[1].slabs[0].zone='missing',
 g=>g.layout.levels[1].slabs[0].calc='G',g=>g.layout.levels[1].beams[2].id='constructor',
 g=>g.layout.levels[0].columns[3].x=NaN,g=>g.layout.levels[1].z=0,
 g=>g.piles.caps[0].spec.piles=[],g=>g.matAnalysis={fine:0}
])await assert.rejects(()=>update(invalid));
// Shared fabrication edits must flow to loads and real reactions. Preserve
// worksheet inputs independently, and accept deletion by restoring a value.
const fixture=JSON.parse(saved).garage;
const find=k=>details(fixture).findIndex(d=>d.key===k);
const slab=find('slabs'),col=find('columns'),cap=find('caps');
const original=stableHash(fixture);
for (const [i,v] of [[slab,{pcArea:9999999}],[slab,{pcI:-1}],[slab,{jackingPct:100}],
  [col,{centerMm:225}],[cap,{cover:451}],[slab,{initialLossPct:90}],[cap,{piles:[]}]]){
  assert.throws(()=>applyDetail(fixture,i,v));
  assert.equal(stableHash(fixture),original);
}
applyDetail(fixture,col,{centerMm:70});
applyDetail(fixture,slab,{unitWeight:26});
applyDetail(fixture,cap,{depth:1000});
assert.equal(edits(fixture).length,3);
assert.deepEqual(originalPrecast(fixture.precast),request.garage.precast);
const changed=await runProject({...request,garage:fixture});
assert.notEqual(changed.inputHash,r.inputHash);
assert.equal(stableHash(changed.reference),stableHash(r.reference));
assert.notEqual(stableHash(changed.base.members),stableHash(b.members));
near(changed.base.panels[0].load.values.E,5.9);
near(changed.base.foundations.totals.selfWeight-b.foundations.totals.selfWeight,3*3*.1*24);
near(changed.base.foundations.totals.reaction-b.foundations.totals.reaction,27.5058);
const editedBook=projectBook({...request,garage:fixture},changed,'base');
acceptReplay(readProject(editedBook).replay,changed);
applyDetail(fixture,col,{centerMm:65});
applyDetail(fixture,slab,{unitWeight:25});
applyDetail(fixture,cap,{depth:900});
assert.equal(edits(fixture).length,0);
assert.equal(stableHash(fixture),original);

const abort=new AbortController();
abort.abort();
await assert.rejects(()=>runProject(request,{signal:abort.signal}),{name:'AbortError'});
console.log('garage chain OK',t.id,report.pages.length,'pages',t.summary.counts);
