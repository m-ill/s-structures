import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {runProject} from '../../src/design/project/workflow.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {hollowTransferStudy} from '../../src/design/garage/hollowTransfer.js';

// Independent synthetic worksheet. 4 lower and 2 upper strands with equal
// effective strain. Compare to the width-free algebraic increment by hand.
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,x+' != '+y);
const add=0.75*6*500*3*240**2/(84*.145*11*300*1000);
const rounded=x=>Math.round(x*100)/100;
const cell=(id,printed,computed,unit='kN',digits=2,page=3)=>({id,printed,computed,digits,page,unit,basis:'worksheet'});
const groups=[{diameterMm:11,area:300},{diameterMm:14,area:200}];
const values={model:false,item:{kind:'slab',method:'hollow',pcDepthMm:300,coverMm:60,fc:36,
 pcArea:150000,webCount:6,webThicknessMm:30,hollowDetail:{bondStartMm:0},
 strands:[{face:'bottom',count:4,diameterMm:11},{face:'top',count:2,diameterMm:14}]},
 forces:{prestress:{fpe:900,pe:450,transfer:478.5,groups}},result:{comparisons:[
  cell('vcConstruct',32.4,32.4),cell('vcConstructP',rounded(32.4+add),32.4*(1+3/14)),
  cell('transfer',478.5,478.5,'mm',1,2),cell('pe',450,450,'kN',2,2)
 ]}};
const saved=structuredClone(values);
const study=fn=>{const r=structuredClone(saved);fn(r);return hollowTransferStudy(r);};
const q=hollowTransferStudy(values);
assert.deepEqual(values,saved);
assert.equal(q.status,'REVIEW');
assert.equal(q.designTransferAllowed,false);
assert.equal(q.settingsConfirmed,false);
assert.equal(q.mixed,true);
assert.equal(q.intervalCompatible,true);
assert.equal(q.nominalMatch,true);
assert.equal(q.transferMatch,true);
assert.equal(q.baseMatch,true);
near(q.addedKN,add);
near(q.nuKN,450*240/478.5);
near(q.separateAddedKN,add*(3/5+2/5*11/14));
assert.ok(q.addedKN>q.separateAddedKN);
assert.ok(q.reason.includes('증가'));
const uniform=study(r=>{r.item.strands[1].diameterMm=11;r.forces.prestress.groups[1].diameterMm=11;});
assert.equal(uniform.mixed,false);
near(uniform.addedKN,uniform.separateAddedKN);
const lower=study(r=>{r.item.pcArea=90000;});
assert.ok(lower.reason.includes('감소'));
near(lower.addedKN,q.addedKN);
const smallerWidth=study(r=>{r.item.webThicknessMm=29;r.result.comparisons[0].computed=31.32;});
near(smallerWidth.addedKN,q.addedKN);
assert.equal(smallerWidth.intervalCompatible,true);
assert.equal(smallerWidth.nominalMatch,false);
assert.equal(smallerWidth.baseMatch,false);
const off=study(r=>{r.result.comparisons[1].printed+=1;});
assert.equal(off.intervalCompatible,false);
assert.equal(off.nominalMatch,false);
near(off.valueKN,q.valueKN);
assert.equal(study(r=>delete r.item.hollowDetail).assumedBondStart,true);
assert.equal(study(r=>r.model=true),undefined);
assert.equal(study(r=>delete r.model),undefined);
assert.equal(study(r=>r.item.kind='beam'),undefined);
assert.equal(study(r=>r.result.comparisons.splice(1,1)),undefined);
assert.equal(study(r=>r.result.comparisons[2].printed=480).transferMatch,false);
for(const mutate of [
 r=>r.result.comparisons.pop(),
 r=>r.result.comparisons.push(r.result.comparisons[1]),
 r=>r.result.comparisons[0].page=5,
 r=>r.result.comparisons[0].basis='actual',
 r=>r.result.comparisons[0].digits=-1,
 r=>r.result.comparisons[1].unit='N',
 r=>r.forces.prestress.groups[0].area=NaN,
 r=>r.forces.prestress.groups[1].area=301,
 r=>r.item.hollowDetail.bondStartMm=30,
 r=>r.item.strands[0].bondStartMm=10,
 r=>r.item.strands[0].face='top',
 r=>r.item.strands[0].count=0,
 r=>r.item.pcDepthMm=0,
 r=>r.item.webCount=1.5,
 r=>r.forces.prestress.fpe=Infinity,
 r=>r.result.comparisons[3].printed=451
])assert.equal(study(mutate).status,'NOT_CHECKED');
// Populate the reference table in a synthetic book. Compare against its
// own hand-derived section and keep the diagnostic out of the design.
const req=garageExample();
const fpe=1860*.7*.8,lt=.145*fpe/3*12.7,pe=500*fpe/1000;
const vc=.75*Math.sqrt(40)*200*210/6000;
const delta=vc*pe*1000*210/(lt*14*200*240);
req.garage.precast.slabs[0].printed={
  transfer:[rounded(lt),2,1],pe:[rounded(pe),2,1],vcConstruct:[rounded(vc),2,2],
  vcConstructP:[rounded(vc+delta),2,2]
};
const model=await runProject(req);
const record=model.reference.rows.flatMap(r=>r.comparisons).find(c=>c.transferStudy);
assert.equal(record.transferStudy.nominalMatch,true);
near(record.transferStudy.addedKN,delta);
assert.equal(record.group,'different');
const pages=projectReport(model,{selection:'trial'}).pages.join('\n');
assert.match(pages,/거치 전단 · 전달 구간 가설/);
assert.match(pages,/전달 구간 대조의 적용 조건/);
assert.equal(model.designTransferAllowed,false);
console.log('hollow transfer diagnostic passed');
