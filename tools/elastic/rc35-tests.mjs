import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {alignmentK,criticalLoad,bracedMoments,amplification,qRoute,storyRoute,amplifiedEnds,
 effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {factor35,frame35,solve35,rest} from '../../src/design/rc31/rc35Frame.js';
import {physicalEnds,storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transfer35,transferSolver,couple} from '../../src/design/rc31/rc35Transfer.js';
import {scan35,segment,peakValues} from '../../src/design/rc31/rc35Intervals.js';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {request35,read35,bind35} from '../../src/design/rc31/rc35Results.js';
import {referenceCentres} from '../../src/design/rc31/rc35Centres.js';
import {compare} from './rc35-replay.mjs';
import {practicalCommandFromRecord} from '../../src/modeling/practicalInputContract.js';
import {stagePracticalDesignInput} from '../../src/modeling/practicalDesignInputs.js';
import {validateModel} from '../../src/core/model.js';
import {footingBarLayout} from '../../src/design/foundation/footingBarLayout.js';
import {bandInputs,splitStudy} from '../../src/design/rc31/rc35Bands.js';

const eq=assert.deepEqual,throws=assert.throws;
function near(a,b,tol=1e-10){
 assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol,a+' vs '+b);
}

// Closed-form values, including the alignment chart's removable pole.
eq(alignmentK(0,0),1);
near(alignmentK(12/Math.PI,12/Math.PI),2);
near(alignmentK(1,3),alignmentK(3,1));
assert.ok(alignmentK(1,3)>alignmentK(0,3));
throws(()=>alignmentK(-1,2),/ALIGNMENT/);
throws(()=>alignmentK(Infinity,2),/ALIGNMENT/);
near(criticalLoad(40,2,5),.4*Math.PI**2);
for(const x of [0,-1,NaN,.9])throws(()=>criticalLoad(100,x,2),/CRITICAL/);
near(amplification(15,100).delta,1.25);
eq(amplification(15,100,.5).delta,1);
for(const n of [75,76])eq(amplification(n,100).delta,null);
throws(()=>amplification(1,0),/AMPLIFICATION/);
const g={h:.5,lu:3,EI8:10000,bracedSlenderness:29};
const braced=end=>bracedMoments(g,100,end,60);
const single=braced([25,50]),double=braced([25,-50]),small=braced([0,0]);
eq([single.ratio,single.limit,single.shortBraced],[.5,28,false]);near(single.Cm,.8);
eq([double.ratio,double.limit,double.shortBraced],[-.5,40,true]);near(double.Cm,.4);
eq([small.ratio,small.Cm,small.limit,small.minimum,small.minimumGoverns],[null,1,22,3,true]);
near(small.Mc,3/(1-100/(.75*Math.PI**2*10000/1.6/9)));
eq(bracedMoments(g,100,[0,0],200).betaDns,1);
eq(bracedMoments({...g,EI8:1},100,[10,3],50).Mc,null);
eq(amplifiedEnds([-5,3],[10,-5],1.2),[7,-3]);
throws(()=>amplifiedEnds([1,1],[2,2],.99),/SWAY_INPUT/);
eq(physicalEnds(couple(2,4,-10,-8,2),'My'),[2,10]);
eq(physicalEnds(couple(2,4,-10,-8,2),'Mz'),[-4,-8]);
const v=couple(2,4,-10,-8,2);
eq([v[1],v[2],v[7],v[8]],[-2,4,2,-4]);
throws(()=>couple(1,2,3,4,0),/COUPLE/);

// No division by a vanishing net shear or first-order moment.
for(const val of [0,1e-11,-1e-11]){
 const z=qRoute(100,val,3,.01,20);
 eq([z.Q,z.byQ,z.qFactor,z.qReason],[null,null,null,'ZERO_SHEAR']);
}
eq(qRoute(100,-10,2,.01).byQ,true);
eq(qRoute(100,-10,2,.01001).byQ,false);
near(qRoute(1,1,3,1).qFactor,1.5);
eq(qRoute(1,1,3,1.01).qReason,'Q_ABOVE_1_5');
eq(qRoute(1,1,3,3).qReason,'Q_DENOMINATOR');
throws(()=>qRoute(1,1,3,.1,0),/SHEAR_SCALE/);
throws(()=>qRoute(1,1,3,-.1),/Q_INPUT/);
eq([storyRoute(null,false),storyRoute(.05,true),storyRoute(.05,false),storyRoute(.051,true)],
 ['SWAY','BOTH','Q','ENDS']);
eq(endMoment(0,1e-10,1.05).exceeds,false);
eq(endMoment(0,-.01,1.4).ratio,null);eq(endMoment(0,-.01,1.4).exceeds,true);
eq(endMoment(10,-14,1.4).signReversed,true);
eq(endMoment(10,-14,1.4).exceeds,false);eq(endMoment(-10,10.50001,1.05).exceeds,true);

// Check an over-limit zone crossing a column mesh boundary, a pure end
// failure, exact equality, and a parabolic beam with two internal zeros.
const mid=scan35(2,[-1,1],[-.9,.1,1.1]);
eq(mid.zones.length,1);eq(mid.ends,[false,false]);eq(mid.zones[0].zero,true);
near(mid.zones[0].x,1);near(mid.zones[0].amount,.1);
near(mid.zones[0].start,1-.1/2.4,1e-8);near(mid.zones[0].end,1+.1/.4,1e-8);
const end=scan35(5,[2,2],[2,4]);
eq(end.ends,[false,true]);eq(end.zones[0].zero,false);near(end.zones[0].x,5);
eq(scan35(4,[1,1],[1.4,1.4]).zones,[]);
const beam=scan35(4,[-3,-3],[-2.9,-2.9],2);
eq(beam.zones.map(z=>z.zero),[true,true]);near(beam.zones[0].x,1);near(beam.zones[1].x,3);
near(peakValues(segment(-3,-3,4,2))[1].value,1);
throws(()=>scan35(4,[1,2],[1,2,3],3),/MOMENTS/);
throws(()=>scan35(4,[1,NaN],[1,2]),/MOMENTS/);
near(factor35([[2,-1],[-1,2]])([3,0])[0],2);
throws(()=>factor35([[1,1],[1,1]]),/NONPOSITIVE/);
throws(()=>factor35([[2,-1],[0,2]]),/ASYMMETRY/);

// Frozen, read-only command. Reject stale or forged model and station ids.
const req=request35('R35','stations');
eq(read35(JSON.parse(JSON.stringify(req))),req);
for(const x of [null,[],{...req,apply:true},{...req,action:'apply'},{...req,trial:'detail'},
 {...req,sourceHash:'0'.repeat(64)},{...req,depth:'auto'},{...req,trial:'__proto__'},Object.create(req)]){
 throws(()=>read35(x),/RC35_/);
}
throws(()=>studyFrame('constructor'),/RC35_MODEL/);
throws(()=>compare({zero:NaN},{zero:0}));
throws(()=>compare({a:1,b:0},{a:1}));
throws(()=>compare({a:1},{a:0}));
const model=studyFrame('R35'),frame=frame35(model),cases=studyCases(model,true);
eq(rest.length,54);eq(cases.length,100);eq(studyCases(model).length,34);
const centres=referenceCentres('R35','C100');centres[0][0]=123;
assert.notEqual(referenceCentres('R35','C100')[0][0],123);
eq(new Set(cases.map(c=>c.comboId+'|'+c.offset)).size,100);
const extra=JSON.parse(readFileSync(new URL('../../verification/evidence/rc35/additional.json',import.meta.url)));
eq(cases.slice(34).map(c=>({comboId:c.comboId,offset:c.offset,factors:c.combo.factors})),extra);
const geometry=effectiveLengths(frame,sections35(model));
eq(geometry.length,36);assert.ok(geometry.every(g=>g.slenderness>22));
const dead=solve35(frame,{model,combo:model.loadCombinations.find(c=>c.id==='D-ONLY')}).first;
const c=cases.find(c=>c.offset===0&&c.comboId==='K5_D1.2_EX_L_S0.2');
const a=solve35(frame,c),stories=storyResults(frame,c,geometry,a,dead);
throws(()=>solve35(frame,c,5),/MESH/);
eq(stories.length,6);
assert.ok(stories.some(s=>s.Q===null&&s.route==='SWAY'&&s.overFive>0));
assert.ok(stories.filter(s=>s.direction==='X').every(s=>s.Q>0&&s.Q<=.05));
const solver=transferSolver(frame),t=transfer35(frame,solver,a,stories);
assert.ok(t.globalError<1e-7&&t.jointError<1e-7&&t.elementError<1e-7&&t.axialError<1e-7);
throws(()=>transfer35(frame,solver,a,stories,'bogus'),/SWAY_FACTORS/);
const altered=stories.map(s=>({...s,deltaS:1}));
throws(()=>transfer35(frame,solver,a,altered),/PRESCRIBED_ENDS/);
const unit=transfer35(frame,solver,a,altered.map(s=>({...s,columns:s.columns.map(c=>({...c,amplified:c.first}))})));
for(const [id,w]of unit.end)w.forEach((x,i)=>near(x,a.first.end.get(id)[i]));
for(const s of stories)for(const col of s.columns){
 const z=physicalEnds(t.end.get(col.memberId),col.axis);
 for(const j of [0,1]){
  near(col.first[j],col.locked[j]+col.sway[j]);
  near(col.amplified[j],z[j]);
 }
}
eq(frameHash(model),RC35_FRAMES.R35);
const roll=JSON.parse(readFileSync(new URL('../../verification/evidence/rc35/review-R35.json',import.meta.url)));
// The compact report has no raw rows. Exercise the handshake using the
// declared counts and deterministic synthetic cuts, not an empty station
// result. The replay test independently binds all real demands.
const frameMembers=frame.elements.map(e=>({memberId:e.m.id}));
const r={...roll.frame,
 schema:'rc35-review-v1',cases:cases.map(q=>({comboId:q.comboId,offset:q.offset,members:frameMembers})),geometry};
const d={...r,schema:'rc35-stations-v1',appliedToModel:false,summary:roll.station.summary,
 cases:r.cases.map(({comboId,offset})=>({comboId,offset}))};
for(const method of ['direct','sway']){
 const s=d.summary[method];
 for(const c of d.cases)c[method]={rows:frameMembers.map(m=>({...m,method,cuts:[]}))};
 for(let i=0;i<s.intervals;i++){
  const recovered=i<s.recoveredCuts,lowerFound=!recovered&&i<s.recoveredCuts+s.lowerCuts;
  const axial=i>=s.intervals-s.axialCuts;
  d.cases[i%100][method].rows[Math.floor(i/100)%39].cuts.push({
   N:-150,My:axial?0:3,Mz:axial?0:4,section:.5,momentCapacity:axial?null:10,
   localSolutions:axial?0:i<s.multipleCuts?2:1,recovered,lowerFound});
 }
}
bind35(r,d);
const corruptRow=f=>{
 const cases=d.cases.slice(),first=cases[0]=structuredClone(cases[0]);
 f(first,first.direct.rows[0],first.direct.rows[0].cuts[0]);
 throws(()=>bind35(r,{...d,cases}),/RC35_SECTION/);
};
for(const mutate of [
 c=>delete c.direct,c=>c.sway.rows.pop(),(c,v)=>v.memberId='unrelated',
 (c,v)=>v.method='sway',(c,v)=>v.cuts=null,(c,v)=>v.cuts[0]=null,
 (c,v,z)=>z.localSolutions=-1,(c,v,z)=>z.recovered=false,(c,v,z)=>z.lowerFound=true,
 (c,v,z)=>z.N=NaN,(c,v,z)=>z.My='3',(c,v,z)=>z.Mz=0,
 (c,v,z)=>z.momentCapacity=0,(c,v,z)=>z.section=.1
])corruptRow(mutate);
for(const prop of ['multipleCuts','lowerCuts','recoveredCuts','axialCuts']){
 const summary=structuredClone(d.summary);
 summary.sway[prop]++;
 throws(()=>bind35(r,{...d,summary}),/RC35_SECTION_EQUILIBRIUM/);
}
for(const corrupt of [{sourceHash:RC35_FRAMES.detail},{designTransferAllowed:true},{groundVerified:true},
 {status:'OK'},{fabricationApproved:true},{appliedToModel:true},{cases:d.cases.slice().reverse()}]){
 throws(()=>bind35(r,{...d,...corrupt}),/RC35_/);
}
// A canonical read/write must retain explicit reinforcement counts. A
// lower request cannot remove bars required by the ordinary distribution.
for(const kind of ['band','balance']){
 const book=structuredClone(model),f=book.designDetails.foundations[0];
 Object.assign(f,{B:kind==='balance'?3.890:3.95,L:kind==='balance'?3.170:3.175,thickness:.585,
  columnOffsetX:0,columnOffsetY:0,barDistribution:'kds-centered-band'});
 f.reinforcement.topB.spacing=.1415;
 bandInputs(f,kind);
 assert.ok(validateModel(book).ok);
 const cmd=practicalCommandFromRecord('foundation-record',f);
 eq([cmd.topMinimumCenterCountL,cmd.bottomMinimumCenterCountL],[22,44]);
 const copy=JSON.parse(JSON.stringify(book));
 stagePracticalDesignInput(copy,cmd,[]);
 assert.ok(validateModel(copy).ok);
 for(const edit of [{topMinimumCenterCountL:1.5},{bottomMinimumCenterCountL:99},
  {barDistribution:'uniform'},{topMinimumCenterCountB:10},{bottomMinimumCenterCountL:98}]){
  throws(()=>stagePracticalDesignInput(structuredClone(copy),{...cmd,...edit,version:2},[]));
 }
 const z=splitStudy(book,f);
 eq(z.grids,484);
 const large=kind==='band';
 eq([z.top.over,z.bottom.over],large?[484,484]:[0,0]);
 eq(z.bottom.nominal.counts,[2,44,2]);eq(z.top.nominal.counts,[1,22,1]);
 // Closed form with the adverse 10 mm transverse offset and large thickness.
 const B=large?3955:3895,L=large?3170:3165;
 const demand=.002*B*590*((B-L)/2+10)/(B+L);
 near(z.top.maxSide,demand/(large?198.6:286.5));
 near(z.bottom.maxSide,demand/(2*126.7));
 const top=f.reinforcement.topL;
 delete top.minimumCenterCount;
 const auto=footingBarLayout(f,'top','L').count;
 top.minimumCenterCount=1;eq(footingBarLayout(f,'top','L').count,auto);
 top.minimumCenterCount=0;eq(footingBarLayout(f,'top','L').status,'NOT_CHECKED');
}
eq(frameHash(model),RC35_FRAMES.R35);
console.log('RC35 signed actions, stability, intervals, frozen inputs and fail-closed controls OK');
