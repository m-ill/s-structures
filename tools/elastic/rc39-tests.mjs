import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolvePublicAsset} from '../../server/staticAssets.mjs';
import {stableHash} from '../../src/core/stableHash.js';
import {C39,trial39} from '../../src/design/rc39/model.js';
import {validate39,match39} from '../../src/design/rc39/packet.js';
import {reference39} from '../../src/design/rc39/reference.js';
import {strength39} from '../../src/design/rc39/strength.js';
import {review39} from '../../src/design/rc39/review.js';
import {denseRow39} from '../../src/design/rc39/dense.js';
import {resistance39,reserve39} from '../../src/design/rc39/bounds.js';
import {coordinates39,csv39} from '../../src/design/rc39/export.js';
import {report39} from '../../src/report/danb/rc39Report.js';
import {jointDiagram39,beamDiagram39} from '../../src/report/danb/rc39Draw.js';
import {development} from '../../src/design/rc31/rc34BaseStrength.js';
import {DANB_TEMPLATE} from '../../src/report/danb/reportKit.js';

const eq=assert.deepStrictEqual;
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<1e-6);
// Equivalent representations at the D19 threshold must use the same
// size factor. The independent values make both sides of the cut observable.
function diameterBoundary(){
 const bars=[['D16',15.9,198.6,.8],['D19',19.1,286.5,.8],['D25',25.4,506.7,1]];
 for(const [designation,mm,area,gamma] of bars)for(const top of [false,true]){
  const db=Number((mm/1000).toFixed(4)),cover=.03;
  const expected=.9*db*400*gamma*(top?1.3:1)/(Math.sqrt(40)*Math.min(2.5,cover/db));
  for(const diameter of [db,mm/1000]){
   const result=development({designation,diameter,area:area/1e6},40,cover,top);
   assert.ok(Math.abs(result-expected)<1e-12,[designation,diameter,top,result,expected]);
  }
 }
 assert.throws(()=>development({designation:'D19',diameter:.0222,area:.0002865},40,.03),/BAR_DIAMETER/);
}
diameterBoundary();
function reject(edit,rehash=true){
 const clone=structuredClone(reference39);
 edit(clone.data);
 if(rehash)clone.digest=stableHash(clone.data);
 assert.throws(()=>validate39(clone),/REFERENCE/);
}
export function verifyReview39({result:r,rows,native}){
 const d=validate39(reference39);
 const a=r.strength.routes.direct,b=r.strength.routes.sway;
 assert.equal(r.status,'NG');assert.equal(r.source,C39);
 eq([a.sections.count,b.sections.count,a.sections.failures,b.sections.failures],[41944,24280,0,0]);
 for(const [mode,cases,intervals,over] of [['direct',3796,6302,686],['sway',2636,3770,432]]){
  const data=rows[mode],z=r.comparison[mode],t=r.strength.routes[mode];
  eq([z.after.all.over,z.after.all.intervals,z.after.basic.over],[cases,intervals,over]);
  eq([t.panel.over,t.hierarchy.over,t.beam.ratio.over,t.column.ratio.over],[0,0,0,0]);
  eq([t.column.closedOnly.over,t.transfer.reversed,t.transfer.joint[1].over],[3600,76,1200]);
  eq([z.after.all.endOver,z.after.all.faceOver,z.after.all.over5,z.after.all.peakOver],[0,0,0,0]);
  eq(t.dense.floors.map(v=>[v.intervals,v.count,v.oldOver,v.over,v.combinedOver,v.outerOver]),
   [[36,1200,0,0,0,1200],[33,1200,1200,0,1200,1200],[33,1200,1200,0,1200,1200]]);
  for(const f of t.dense.floors)assert(f.threshold<.09&&f.flow<1&&f.ratio<=1);
  eq(t.transfer.minus13.map(u=>u.over),[0,1200,1200]);
  eq(t.transfer.reversalTrial.map(u=>u.over),[0,0,0]);
  eq(data.filter(x=>x.base).length,702);
  eq(data.length,3900);
  eq(new Set(data.map(x=>[x.member,x.combo,x.offset].join('|'))).size,3900);
  const zones=data.flatMap(t=>t.zones);
  eq(zones.length,intervals);eq(native[mode].length,intervals);
  for(const p of zones)assert(p.start<p.x&&p.x<p.end&&p.zero&&p.witness&&p.witness.excess>0&&
   p.witness.first!==0&&p.witness.sectionStatus==='OK'&&p.sectionStatus==='OK'&&p.capacityRatio<=1);
  for(const mode2 of [false,true]){
   const arr=csv39(data,mode,mode2).trim().split('\r\n');
   eq(arr.length,1+(mode2?intervals+z.before.all.intervals:3900));
   assert(arr.slice(1).every(s=>s.includes(C39)&&s.endsWith('"false"')));
   assert.doesNotMatch(arr.join(''),/undefined|Infinity|NaN/);
  }
 }
 const pairs=r.comparison.direct.change.basic;
 eq([pairs.kept,pairs.removed,pairs.added,pairs.clearBoth],[686,4,0,12]);
 near(b.column.stress.ratio,.99224407366);near(a.beam.stress.ratio,.799455965);
 assert.equal(tipMin(r),true);
 const g=r.strength.geometry.find(t=>t.id==='C211'&&t.axis==='X');
 const u=b.column.stress.at;
 near(b.dense.floors[1].ratio,.9639592090922);
 near(b.dense.floors[1].combined,1.26053246);
 near(r.detail.columns.groups[1].measured25Margin,28.823784);
 assert.throws(()=>denseRow39(b.dense,g,u,{torsion:{neglectPermitted:true,T:1,limit:1,ratio:1}},1),/DENSE_SCOPE/);
 assert.throws(()=>denseRow39(b.dense,g,u,{torsion:{neglectPermitted:false}},1),/DENSE_SCOPE/);
 near(resistance39(g,u.Ve,u.T,g.d).stress,b.column.stress.ratio);
 assert.ok(resistance39(g,u.Ve,u.T,437).stress>1.25);
 assert.ok(resistance39({...g,Av:2*g.one},u.Ve,u.T,g.d).flow>1.9);
 assert.throws(()=>reserve39(g,{torsion:{neglectPermitted:true}},g.threshold,0),/DEPTH/);
 assert.throws(()=>reserve39(g,{torsion:{neglectPermitted:false}},400,0),/THRESHOLD/);
 const bad=structuredClone(r);bad.strength.routes.direct.sections.failures=1;
 assert.throws(()=>match39(bad,d),/REPLAY/);
 const sample={...rows.direct[0],member:'=A1'};
 assert.ok(csv39([sample],'direct').includes("'=A1"));
 const {cage,anchors}=r.detail;
 assert.equal(cage.panels.reduce((s,q)=>s+q.independent5Failures+q.unresolved,0),0);
 for(const p of cage.panels){
  near(p.independent5,26.85);near(p.nominalTies-10,p.floor===1?26.9:27.2);
 }
 near(anchors.beam.minClearAt5,26.927639512);near(anchors.beam.coverAt5,40.230869538);
 assert(anchors.beam.unbound5<cage.clearance.required);
 near(cage.clearance.minimum,26.75979854);near(cage.clearance.independent5,18.75979854);
 assert.equal(r.detail.cage.statuses.asBuilt,'NOT_CHECKED');
 assert.equal(r.strength.qualifiedShear,false);
 assert.equal(r.strength.combinedReserve,'CONDITIONAL');
 console.log('C39: signed intervals, CSV and change ledgers, assembly limits and d sensitivity verified');
}
function tipMin(r){
 const {columns,mat:m}=r.detail,t=columns.groups[1];
 eq([columns.count,t.designation,t.count,m.reference.extensionCount,m.reference.partial],[96,'D29',24,6,56]);
 near(t.baseMargin,3.823784);near(t.measured40Margin,13.823784);
 assert(t.extendedBaseMargin<0&&t.extendedRoofMargin<0&&t.beamRuleMargin<0);
 near(m.geometry.bottom.deepestMargin,.211382575);
 eq(m.over,[]);eq(m.square.over,[]);eq(m.groundVerified,false);
 return m.geometry.placement.gap29>.0286&&m.geometry.placement.clear5<.02*4/3;
}

if(import.meta.main){
 for(const version of [35,36,37,38,39]){
  const path='/src/ui/rc'+version+'/index.html';
  assert.match(resolvePublicAsset(process.cwd(),path)?.contentType??'',/^text\/html/,path);
 }
 // A separate on-demand download on Pages, excluded from the small local ZIPs.
 const printout=new URL('../../reports/rc39/rc39-danb.pdf',import.meta.url);
 if(existsSync(printout)||process.argv.includes('--require-pdf')){
  const bytes=readFileSync(printout);
  eq(createHash('sha256').update(bytes).digest('hex'),'4bc42a04bc71a5026e003ddbf9ea6216cf22a6b412809b2700c75e930cb53168');
 }
 const d=validate39(reference39),k=coordinates39(d);
 eq(k.beamInspection.tail135,[75,80,85]);eq(k.beamInspection.tail90,[57.4,57.7,58]);
 eq(k.beamInspection.closureRelative,1);
 eq([k.joints.length,k.columnStationLevels.length,k.spans.length],[18,110,6]);
 eq([k.denseAlternative.applied,k.denseAlternative.qualified,k.denseAlternative.levels.length],[false,false,124]);
 assert(k.denseAlternative.levels.every((t,i)=>t.reverse===!!(i%2)));
 reject(z=>{z.cage.panels[0].independent5Failures=1;});
 reject(z=>{z.cage.panels[0].tieError=3;});reject(z=>{z.cage.panels[0].unresolved=1;});
 reject(z=>{z.anchors.beam.inspection.status='OK';});reject(z=>{z.supplement.material.adopted=true;});
 reject(z=>{z.supplement.thick[0].adopted=true;});
 reject(z=>{z.strength.direct.dense.qualified=true;});
 reject(z=>{z.strength.sway.dense.floors[1].combinedOver=0;});
 eq([k.designTransferAllowed,k.fabricationApproved,k.appliedToModel],[false,false,false]);
 for(const p of d.cage.panels){
  const svg=jointDiagram39(p);
  assert(svg.includes('N'+p.floor+p.nx+p.ny+' · '));
  assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
 }
 for(const floor of [1,2,3])for(const axis of ['X','Y'])
  assert.doesNotMatch(beamDiagram39({axis,floor}),/NaN|undefined|Infinity/);
 const invalid=trial39();
 invalid.designDetails.reinforcement[0].bars[0].y+=.0001;
 assert.throws(()=>strength39(invalid),/SOURCE/);
 reject(x=>x.mat.groundVerified=true);reject(x=>x.fabricationApproved=true);
 reject(x=>x.kdsRatioRuling=true);reject(x=>x.external.nominal.direct--);
 reject(x=>x.sourceRowsReclassified=1);reject(x=>x.strength.sway.column.stress=0,false);
 const paper=report39(),body=paper.pages.join('');
 eq([paper.template,paper.status,paper.pages.length,paper.sourceHash],[DANB_TEMPLATE,'REVIEW_REQUIRED',18,C39]);
 assert.doesNotMatch(body,/undefined|NaN|Infinity|file:|[a-z]:\\|<script/i);
 for(const term of ['686','2,400','26.760','211.38','0.99224','C211','강막','33구간','4,800','28.82','364','57.7','408','940','960','기초','지그','설계 보류'])assert(body.includes(term),term);
 for(const divisions of [4,16]){
  const t=review39({divisions,full:false});
  eq(t.result.strength,null);
  for(const method of ['direct','sway']){
   const a=t.result.comparison[method],b=d.comparison[method];
   eq(a.change,b.change);
   for(const tag of ['basic','all'])for(const key of ['over','clear','intervals','finiteWitnesses','endOver','faceOver','over5'])
    eq(a.after[tag][key],b.after[tag][key]);
  }
 }
 console.log('C39: 18 panels, negative cases, 18-page DANB output, 4- and 16-division runs verified');
}
