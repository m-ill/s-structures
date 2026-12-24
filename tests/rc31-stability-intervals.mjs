// Analytic cut fields, independent of the RC31 geometry and load cases.
import assert from 'node:assert/strict';
import {compareFirstSecondOrderMoments} from '../src/solver/pdelta/momentComparison.js';
import {memberForceFromRecovery} from '../src/solver/memberForceField.js';
import {compareReanalysis,proposeCorrections} from '../src/design/rc31/workflow.js';
const L=1,ax={L,x:[1,0,0],y:[0,1,0],z:[0,0,1]};
const near=(x,y)=>assert.ok(Math.abs(x-y)<=2e-12,x+' vs '+y);
const load=(jump,a=.5)=>({type:'moment',axis:'y',a,M:jump});
function source([offset=0,slope=0,square=0],loads=[]){
 const endForces=Array(12).fill(0);
 endForces[4]=offset;endForces[2]=slope;
 const input={version:'member-force-recovery-v1',endForces,L,
  spanLoads:square?[{type:'udl',q:[0,0,2*square]},...loads]:loads};
 const My=[0,L].map(x=>memberForceFromRecovery(input,x).My);
 return {ok:true,memberResults:{M:{ax,xs:[0,L],My,Mz:[0,0],forceRecoveryInput:input}}};
}
function check(f,s,j1=[],j2=[]){
 const a=source(f,j1),b=source(s,j2);
 const run=compareFirstSecondOrderMoments(a,b,{includePeaks:true});
 const ordinary=compareFirstSecondOrderMoments(a,b);
 assert.equal(run.members.M.status,ordinary.members.M.status);
 assert.equal(run.members.M.intervalCoverageVerified,true);
 assert.equal(run.designTransferAllowed,false);
 const y=run.members.M.axes.My;
 assert.equal(!!y.exceedanceCount,!!y.diagnostic.intervals.length);
 assert.equal(!!y.exceedanceCount,y.governing.excess>y.governing.tolerance);
 return y;
}
const e=1e-9,k=1.4,threshold=(k+e)/(1-e);
const bounds=(f,s,expected,j1,j2)=>{
 const t=check(f,s,j1,j2).diagnostic;
 assert.equal(t.intervals.length,expected.length);
 t.intervals.forEach(({start,end},i)=>{near(start,expected[i][0]);near(end,expected[i][1]);});
 return t;
};
bounds([0],[0],[]);bounds([0],[e],[]);bounds([1],[k],[]);
const plateau=bounds([0],[2*e],[[0,1]]);
assert.ok(plateau.intervals[0].physicalEnd&&plateau.intervals[0].firstZero);
const radius=(.35*(1-e)-e)/k;
const centre=bounds([-.5,1],[.35],[[.5-radius,.5+radius]]);
assert.equal(centre.intervals[0].firstZero,true);
assert.equal(centre.intervals[0].physicalEnd,false);
near(centre.intervals[0].firstZeroX,.5);
near(centre.intervals[0].maxExcess,.35);
const q=Math.sqrt(1-threshold/2);
const peak=bounds([1],[0,8,-8],[[(1-q)/2,(1+q)/2]]);
assert.ok(peak.peakExcesses.some(p=>p.x===.5));
assert.equal(peak.intervals[0].firstZero,false);
const w=(2-threshold)/4;
bounds([1],[-2,4],[[0,w],[1-w,1]]);
const gap=e/(.6-2*e);
bounds([-.5,1],[-1,2],[[0,.5-gap],[.5+gap,1]]);
const c=(.9+.8*e)/(2.4-e);
for(const sign of [-1,1])bounds([-.5*sign,sign],[-.2*sign,sign],[[c,1]]);
const right=(1.1-3.5*e)/(2.4-e);
assert.equal(check([10],[13]).maximumFiniteRatio,13/14);
assert.ok(check([10,-2e-15],[12,4]).diagnostic.peakExcesses.some(p=>p.field==='firstOrder'&&p.x===1));
const internal=check([10,10],[13.9,15,-1]).diagnostic;
assert.equal(internal.intervals.length,1);
near(internal.intervals[0].maxExcess,.15);
assert.equal(internal.intervals[0].firstZero,false);
assert.equal(internal.intervals[0].physicalEnd,false);
// Although 2.5 < 1.4 * 2, the first physical end is over the limit.
const shift=bounds([1,1],[2.5,-1],[[0,right]]);
assert.ok(shift.ends[0].exceeds&&!shift.ends[1].exceeds);
bounds([2,-1],[1.5,1],[[1-right,1]]);
bounds([1],[2],[[0,.5]],[],[load(-1)]);
bounds([1],[2],[[0,.5],[.5,1]],[],[load(-4)]);
const split=bounds([5e-10],[1e-4],[[0,.5],[.5,1]],[load(-5e-10)],[load(1e-4)]);
assert.deepEqual(split.intervals.map(z=>z.firstZero),[false,true]);
assert.equal(check([0,1],[e,1.45-e]).governing.x,1);
// Subtraction of values around 1 kN.m would round an exact 1e-9
// residual across the boundary, so keep it inside by half a tolerance.
assert.equal(check([1,-1],[1.45,e/2-1.45]).governing.x,0);
const toAxis=(axis,y)=>({axis,diagnostic:y.diagnostic,exceedances:y.exceedanceCount});
const yz=check([-.5,1],[.01]);
const row=y=>({entityId:'C302',comboId:'U',checkId:'rc-stability',status:'NG',ratio:null,
 incomplete:false,moments:[toAxis('My',y),toAxis('Mz',yz)]});
const run=(hash,y)=>({sourceHash:hash,comboIds:['U'],rows:[row(y)]});
const before=run('original',check([1,1],[2.5,-1])),changes=proposeCorrections(before.rows);
assert.deepEqual(changes.map(c=>c.area),['COLUMNS']);
const fixed=compareReanalysis(before,run('new',check([1],[1])),changes);
assert.ok(fixed.accepted);assert.equal(fixed.repairedEnds.length,1);
assert.equal(fixed.resolved.length,0);assert.equal(fixed.remaining.length,1);
assert.equal(compareReanalysis(before,run('bad',check([2,-1],[1.5,1])),changes).accepted,false);
assert.equal(compareReanalysis(before,run('bad',check([1],[0,8,-8])),changes).accepted,false);
assert.equal(compareReanalysis(before,run('bad',check([1,1],[2.5,-1])),changes).accepted,false);
const lost=run('bad',check([1],[1]));delete lost.rows[0].moments;
assert.equal(compareReanalysis(before,lost,changes).accepted,false);
const worsened=run('bad',check([1],[1]));
worsened.rows[0].moments[1]=toAxis('Mz',check([-.5,1],[15]));
assert.equal(compareReanalysis(before,worsened,changes).accepted,false);
console.log('PASS signed intervals, physical ends, jumps, zero boundaries, nonzero controls and correction guard');
