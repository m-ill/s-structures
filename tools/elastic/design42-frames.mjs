import assert from 'node:assert/strict';
import {runDesign,verifyDesign,DESIGN_VERSION as version} from '../../src/design/engine/index.js';
import {verifyProposal} from '../../src/design/engine/proposedModel.js';
import {alternativeBook,importRequest} from '../../src/ui/design/project.js';
import {designReport} from '../../src/report/danb/designReport.js';
import {createModel} from '../../src/core/model.js';
function frame({P=200,F=7}={}){
  const model=createModel();
  Object.assign(model.analysisSettings,{includeSelfWeight:true,shearDeformation:false});
  model.loadCases=[{id:'D',type:'dead',name:'Dead'}];
  model.loadCombinations=[{id:'D1',type:'strength',name:'Design',factors:{D:1.4}},
    {id:'D2',type:'service',name:'Service',factors:{D:1}}];
  model.nodes=[{id:'i',x:0,y:0,z:0,support:'fixed'},{id:'j',x:0,y:0,z:3,support:null}];
  model.members=[{id:'C1',n1:'i',n2:'j',type:'frame',matId:'concrete',secId:'rcsq400'}];
  model.loads=[{id:'A',node:'j',type:'nodal',dir:'-z',case:'D',P},
    {id:'B',node:'j',type:'nodal',dir:'+x',case:'D',P:F}];
  return {version,model,analysis:{selfWeight:'native'},settings:{mode:'both',goal:'steel',
      columnSearch:'perimeter',columnStrain:'combined',maxTrials:24,maxIterations:1},
    catalog:{column:{b:[300,400],h:[300,400],diameter:[19,22],top:[2,3],side:[0,1],
      tie:[10],cover:[45],spacing:[150]}}};
}

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-8*Math.max(1,Math.abs(y)),x+' vs '+y);
function check(q){
 const input=structuredClone(q),r=runDesign(q);
 assert.deepEqual(q,input);
 verifyDesign(JSON.parse(JSON.stringify(r)),q);
 assert.equal(r.replayed,true);
 assert.equal(r.columnReview.scope,'coordinate');
 assert.equal(r.designTransferAllowed,false);
 assert.equal(r.after.summary.lateralReview,1);
 assert.equal(r.after.rows[0].columnLateral.status,'NOT_CHECKED');
 const g=r.columnReview.items[0];
 assert.equal(g.total,32);
 assert(g.checked<=q.settings.maxTrials);
 assert.equal(g.checked,g.ng+g.unknown+g.feasible+g.frameBlocked);
 assert.equal(g.total,g.checked+g.rejected+g.deferred+g.dominated+g.unavailable+g.shearRejected+g.repeatRejected);
 const html=designReport(r).pages.join('');
 assert(html.includes('기둥 주근 수와 철근량')&&html.includes('횡지지 추가 확인'));
 return r;
}

{
 const q=frame(),r=check(q);
 assert.equal(r.status,'OK');
 const row=r.after.rows[0],s=row.spec,section=row.checks.find(x=>x.id==='rc-section-strength');
 assert.deepEqual([s.b,s.h,s.top,s.bottom,s.side,s.diameter],[300,300,2,2,0,19]);
 assert(!s.initialColumnQualified&&row.strainAudit.qualified&&!row.strainAudit.combined);
 assert.notEqual(r.before.rows[0].actionHash,row.actionHash);
 const U=1.4*(200+3*.3*.3*2.4*9.80665);
 close(row.strainAudit.maxPuKN,U);
 close(Math.hypot(section.at.My,section.at.Mz),7*1.4*3);
 const EI=22.7e6*.3**4/12;
 const dx=1000*7*3**3/(3*EI);
 const dz=1000*(200+3*.3*.3*2.4*9.80665/2)*3/(22.7e6*.3**2);
 close(r.after.analysis.maxServiceDisplacementMm,Math.hypot(dx,dz));
 const {book}=alternativeBook(q,r);assert(book);
 const restored=importRequest(JSON.parse(JSON.stringify(book)));
 verifyProposal(restored.model,q,r);
 const replay=runDesign(restored);
 assert.equal(replay.after.rows[0].spec.initialColumnQualified,false);
 assert.equal(replay.after.rows[0].strainAudit.combined,false);
 assert.equal(replay.after.rows[0].actionHash,row.actionHash);
 // A user-supplied fixed-action budget cannot expand native frame limits.
 q.settings.fixedColumnTrials=2001;
 assert.throws(()=>runDesign(q),{code:'DESIGN_COLUMN_TRIALS'});
}
{
 const q=frame({P:400,F:65});q.settings.maxTrials=32;
 const r=check(q);
 assert(r.after.rows[0].strainAudit.combined);
 assert(r.columnReview.items[0].frames>0);
 assert.equal(r.status,'NG');
 assert.equal(r.catalogReview.total,32);
 assert.equal(r.catalogReview.checked,32);assert.equal(r.catalogReview.feasible,0);
 assert.equal(alternativeBook(q,r).limit,'UNRESOLVED_CHECKS');
}
{
 const q=frame();Object.assign(q.settings,{goal:'cost',prices:{concrete:130,rebar:2,steel:2},
   compareGoals:true,refineNearby:true,maxTrials:3});
 const r=check(q);
 assert.equal(r.comparison.trials.length,4);
 assert.equal(r.comparison.trials.filter(t=>t.selected).length,1);
 assert.equal(r.catalogReview.scope,'nearby');
 assert.equal(r.truncated,true);
 const {book}=alternativeBook(q,r);
 assert(book);const copy=importRequest(book);
 assert(!copy.settings.refineNearby&&!copy.settings.compareGoals);
 assert.equal(runDesign(copy).status,'OK');
}
// A locked member keeps its section, not its old forces, when its two
// supporting columns change together. Check the redistributed load path.
{
 const q=frame({P:160,F:12}),m=q.model;
 q.settings.columnStrain='conservative';
 m.nodes.push({id:'u',x:4,y:0,z:0,support:'fixed'},{id:'v',x:4,y:0,z:3});
 m.members.push({...m.members[0],id:'C2',n1:'u',n2:'v'},
   {id:'G',n1:'j',n2:'v',type:'frame',matId:'concrete',secId:'rc3050'});
 m.loads.push({id:'C',node:'v',type:'nodal',dir:'-z',case:'D',P:100},
   {id:'W',member:'G',type:'udl',dir:'-z',case:'D',w:8});
 q.members=[{id:'C1',group:'pair'},{id:'C2',group:'pair'},{id:'G',locked:true}];
 const r=runDesign(q);
 verifyDesign(r,q);
 assert.equal(r.status,'OK');
 assert.deepEqual(r.changed,['C1','C2']);
 const [a,b,g]=r.after.rows,old=r.before.rows.find(x=>x.id==='G');
 for(const col of [a,b])assert.deepEqual([col.spec.b,col.spec.h,col.spec.top,col.spec.side],[300,300,2,0]);
 assert.deepEqual(g.spec,old.spec);
 assert.notEqual(g.actionHash,old.actionHash);
 assert(Math.abs(g.forceRatio-old.forceRatio)>.001);
 assert(r.after.analysis.maxServiceDisplacementMm>r.before.analysis.maxServiceDisplacementMm);
 close(r.before.summary.concreteM3-r.after.summary.concreteM3,2*3*(.4**2-.3**2));
 const {book}=alternativeBook(q,r);assert(book);
 const copy=importRequest(JSON.parse(JSON.stringify(book)));
 verifyProposal(copy.model,q,r);
 assert.deepEqual(runDesign(copy).after.rows.map(x=>x.actionHash),r.after.rows.map(x=>x.actionHash));
}
console.log('Native column reanalysis, independent cantilever actions, policy guard, catalog replay passed.');
