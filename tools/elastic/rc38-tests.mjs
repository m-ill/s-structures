import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {stableHash} from '../../src/core/stableHash.js';
import {trial38,C38} from '../../src/design/rc31/rc38Model.js';
import {joints38,aggregate38} from '../../src/design/rc31/rc38Joints.js';
import {detail38,scope38,methods38} from '../../src/design/rc31/rc38Review.js';
import {moment37,runScope37} from '../../src/design/rc31/rc37Scope.js';
import {ledger38,coordinates38} from '../../src/design/rc31/rc38Exports.js';
import {reference38} from '../../src/design/rc31/rc38Reference.js';
import {read38} from '../../src/design/rc31/rc38Packet.js';
import {report38} from '../../src/report/danb/rc38Report.js';
import {chart38,moments38} from '../../src/report/danb/rc38Draw.js';
import {standaloneReport,DANB_TEMPLATE} from '../../src/report/danb/reportKit.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';

assert.deepEqual(process.argv.slice(2),['--check']);
const d=read38(),book=trial38(),r=detail38(book);
assert.equal(d.source,C38);
assert.throws(()=>runScope37(book),/SOURCE/);
const modified=structuredClone(book);
modified.loads[0].P+=.00001;
assert.throws(()=>joints38(modified),/SOURCE/);
assert.throws(()=>scope38({book:modified}),/SOURCE/);
for(const k of ['designTransferAllowed','fabricationApproved','bracingVerified','waiverApplied','appliedToModel']){
 const data={...d,[k]:true};
 assert.throws(()=>read38({data,digest:stableHash(data)}),/REFERENCE/);
}
const bad=structuredClone(reference38);
bad.data.scope.trial.direct.basic.over=0;
assert.throws(()=>read38(bad),/REFERENCE/);
assert.equal(d.geometry.schedule,'b2236ba2448f96fcee8ad460af5aaf34c6486c883b7137aa3d7eb28f6e148aef');
const j=r.joints,coordinates=coordinates38(r);
assert.equal(j.roof.length,6);
assert.ok(j.roof.every(t=>t.hoopCover>62.95&&t.barCover===40));
assert.ok(j.panels.every(p=>p.aggregate.status==='OK'&&Math.abs(p.minimum-26.81)<1e-7&&
 p.areasValid&&p.layers.length===6&&p.layers.every(h=>h.high>=h.low)));
assert.equal(j.panels.reduce((n,p)=>n+p.pairs,0),11340);
assert.ok(j.support.sameHoop>677&&j.support.noDiamondLimit<119&&j.limit>145);
assert.deepEqual(j.support.check.map(t=>t.ids.length),[4,8,4]);
assert.ok(!coordinates.fabricationApproved&&!coordinates.designTransferAllowed&&!coordinates.appliedToModel);
assert.equal(coordinates.base.extensionStatus,'NG');
assert.ok(r.base.extensionRatio>1.43&&r.base.extensionRatio<1.431);
assert.ok(r.base.original<0&&r.base.minGap>80/3&&!r.base.groundVerified);
for(const [g,t,ok] of [[20,0,true],[20,.07,true],[20,.072,false],[20,1,false],[25,0,false],[16,1,true]]){
 assert.equal(j.panels.filter(p=>aggregate38(p.minimum,g,t).status==='OK').length,ok?18:0);
}
assert.equal(aggregate38(80/3,20).status,'OK');
assert.equal(aggregate38(80/3-1e-9,20).status,'NG');
for(const args of [[NaN],[Infinity],[20,0],[20,20,-1],[40,NaN],[40,18,Infinity]])
 assert.throws(()=>aggregate38(...args),/AGGREGATE_INPUT/);
for(const [a,b,expected]of [[0,0,false],[0,.001,true],[10,14,false],[10,-14.000001,true]])
 assert.equal(endMoment(a,b,1.4).exceeds,expected);

const s=scope38({book}),n={pairs:0,zones:0,nonzero:0};
assert.deepEqual(s.changes.direct.removed,['C111/MIN-EX-N/0','C101/MIN-EX-P/0']);
assert.deepEqual(Object.values(s.changes.direct.basic),[16,674,10,2,0]);
assert.deepEqual(Object.values(s.changes.direct.all),[52,3786,28,30,4]);
assert.equal(s.trial.direct.basic.clear,s.baseline.direct.basic.clear);
for(const k of methods38){
 const a=s.trial[k].all;
 assert.equal(a.endOver+a.faceOver+a.over5,0);
 assert.equal(a.intervals,k==='direct'?6296:3728);
 assert.equal(a.over,k==='direct'?3842:2694);
 assert.equal(s.rows[k].length,3900);
 assert.equal(s.foundation[k].partial,16);
 for(const r of s.rows[k]){
  n.pairs++;
  for(const z of r.zones){
   n.zones++;
   const w=z.witness,x=w.x;
   assert.ok(x>z.start&&x<z.end&&w.excess>0&&z.zero);
   const t=moment37(r,z.axis,x),plot=moments38(r,z.axis,x);
   assert.ok(t.exceeds&&t.one===w.first&&t.two===w.second&&Math.abs(t.one)>t.tolerance);
   assert.ok(Math.abs(plot.a-t.one)<1e-9&&Math.abs(plot.b-t.two)<1e-9);
   n.nonzero++;
  }
 }
}
assert.deepEqual(n,{pairs:7800,zones:10024,nonzero:10024});
assert.equal(s.lengths.undefinedQ,336);
assert.equal(s.lengths.observed,264);
for(const basic of [true,false]){
 for(const name of ['pairs','zones','cuts']){
  const lines=ledger38(s,name,basic).trim().split('\r\n');
  const length=name==='zones'?methods38.reduce((sum,k)=>sum+s.trial[k][basic?'basic':'all'].intervals+
   s.baseline[k][basic?'basic':'all'].intervals,0):(basic?1404:7800)*(name==='cuts'?16:1);
  assert.equal(lines.length,length+1);
  const columns=lines[0].split(',').length;
  assert.ok(lines.every(l=>l.split(',').length===columns&&!/undefined|NaN|Infinity/.test(l)));
 }
}
assert.throws(()=>ledger38(s,'unknown'),/EXPORT_MODE/);
const {strength:t}=d;
assert.deepEqual(methods38.map(k=>t.routes[k].sections.count),[41931,24196]);
assert.equal(t.planes.length,36);
assert.equal(t.reserve,'NG');assert.ok(t.area<1&&t.corners>1.76);
for(const k of methods38){
 const stats=t.routes[k];
 assert.equal(stats.sections.failures,0);
 for(const key of ['critical','nonzero','columnShear','beamShear','torsion','panel','hierarchy','steelFlow',
  'elasticBeam','elasticColumn','biaxialColumn'])assert.equal(stats[key].over,0);
 assert.equal(stats.columnReserve.over,1940);assert.equal(stats.sensitivity.over,3600);
 assert.ok(stats.columnReserve.ratio>1.049&&stats.columnReserve.ratio<1.05);
 assert.ok(stats.steelFlow.ratio>.955&&stats.steelFlow.ratio<.956);
}

const report=report38(),html=await standaloneReport(report,{preview:true});
assert.equal(report.pages.length,13);
assert.equal(report.template,DANB_TEMPLATE);
assert.equal(report.status,'REVIEW_REQUIRED');
assert.equal(report.reviewHash,reference38.digest);
for(const t of ['26.810','26.667','0.143','1.04917','692 → 690','1,940','피복','설계 보류','미확정',
 '테두리보는 96개','내부보는 24개','4.4-14','1.43012','OpenSees','SciPy','66,127',report.reviewHash.slice(0,20)])
 assert.ok(html.includes(t),t);
assert.doesNotMatch(report.pages.join(''),/NaN|undefined|Infinity|file:\/\//);
assert.doesNotMatch(html,/<script\b/i);
const chart=chart38(s.rows.direct[0],'My');
assert.ok(chart.includes('1.4배 초과')&&!chart.includes('NaN'));
const pdf=readFileSync('verification/evidence/rc38/rc38-danb.pdf');
assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
assert.equal(createHash('sha256').update(pdf).digest('hex'),'2eef60d5392877f82ffd0db485dde380193a048bfcc926bd55178b27f354866a');
console.log('RC38',n,'geometry, evidence binding, all CSV inventories, report and negative controls passed.');
