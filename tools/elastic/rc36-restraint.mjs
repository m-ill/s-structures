// node --no-maglev --single-threaded-gc tools/elastic/rc36-restraint.mjs --check
// Optional --raw tmp/rc35 uses existing OpenSees & SciPy files. No downloads.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {review35} from '../../src/design/rc31/rc35Review.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {qRoute,amplification,amplifiedEnds,bracedMoments} from '../../src/design/rc31/rc35Limits.js';
import {restraint36,restraintCsv36} from '../../src/design/rc31/rc36Restraint.js';
import {slender36,setup36,replay36,member36} from '../../src/design/rc31/rc36RestraintChecks.js';
import {tangent36} from '../../src/design/rc31/rc36RestraintElastic.js';
import {published36,external36} from './rc36-restraint-external.mjs';

const near=(x,y,t=1e-10)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=t,x+' vs '+y);
const guard=f=>assert.throws(f,/^Error: RC36_RESTRAINT_/);
function boundaries(){
 const g={lu:22,r:1,k:1},at=(ends,h=g)=>slender36(h,ends);
 assert.equal(at([1,1]).longSway,false);
 assert.equal(at([1,1],{...g,k:1.000001}).longSway,true);
 assert.equal(at([1,1]).shortBraced,true);
 assert.equal(at([1,1],{...g,lu:22.00001}).shortBraced,false);
 assert.equal(at([-10,-10]).bracedLimit,22);
 assert.equal(at([10,-10]).bracedLimit,40);
 assert.equal(at([-3,12]).bracedLimit,37);
 assert.equal(at([-3,-12]).bracedLimit,31);
 assert.equal(at([0,0]).ratio,null);assert.equal(at([0,0]).bracedLimit,22);
 assert.equal(at([0,12]).bracedLimit,34);
 guard(()=>at([1,1],{...g,k:.999999}));
 guard(()=>at([1,1],{...g,r:0}));guard(()=>at([1,NaN]));
 assert.equal(qRoute(100,0,3,0).Q,null);
 assert.equal(qRoute(100,0,3,.03,10).qFactor,null);
 assert.equal(qRoute(100,1e-12,3,.03,10).byQ,null);
 assert.equal(qRoute(100,-10,3,.015).byQ,true);
 assert.equal(qRoute(100,-10,3,.01501).byQ,false);
 near(qRoute(100,10,3,.1).qFactor,1.5);
 assert.equal(qRoute(100,10,3,.10001).qFactor,null);
 assert.equal(amplification(75,100).delta,null);
 assert.equal(amplification(80,100).delta,null);
 assert.deepEqual(amplifiedEnds([-8,4],[5,-2],1.25),[-1.75,1.5]);
 assert.equal(endMoment(-100,105,1.05).exceeds,false);
 assert.equal(endMoment(100,-105.001,1.05).exceeds,true);
 assert.equal(endMoment(0,1e-5,1.4).ratio,null);
 assert.equal(endMoment(0,1e-5,1.4).exceeds,true);
 const b=bracedMoments({h:.675,lu:3.2,EI8:200000,bracedSlenderness:16},100,[0,0],150);
 near(b.minimum,3.525);assert.equal(b.betaDns,1);assert.equal(b.Cm,1);
 assert.ok(b.minimumGoverns&&b.Mc>b.minimum&&b.exceedsRaw);
 const H=3.6,EI=360000,S=4700000,v=tangent36(H,EI,S,0);
 near(v.T,H/(1/S+H**2/(12*EI)),1e-8);near(v.R,4*EI/H);
 const one=tangent36(H,EI,S,1000);
 assert.ok(one.T<v.T&&one.R<v.R);
 guard(()=>tangent36(H,EI,S,v.pole));guard(()=>tangent36(H,EI,S,-1));
 guard(()=>tangent36(H,EI,NaN,100));
}

function changed(source,result){
 let rejected=0;
 const fail=f=>{guard(f);rejected++;};
 for(const change of [{designTransferAllowed:true},{trial:'C675'},{sourceHash:'bad'},{divisions:4},
  {cases:source.cases.slice(1)},{status:'OK'},{engineeringQualification:'CHECKED'}]){
  fail(()=>restraint36({...source,...change}));
 }
 const geometry=structuredClone(source.geometry);
 geometry[0].k=1;
 fail(()=>restraint36({...source,geometry}));
 const cases=source.cases.slice();
 cases[1]=cases[0];
 fail(()=>restraint36({...source,cases}));
 const system=setup36(source);
 for(const mutate of [
  s=>s.direction='Y',s=>s.columns.pop(),s=>s.columns[1]=s.columns[0],
  s=>s.columns[0].axis='My',s=>s.columns[0].first[0]*=-1,s=>s.columns[0].sway[1]*=-1,
  s=>s.columns[0].P*=1000,s=>s.columns[0].Pdirect=NaN,s=>s.columns[0].direct.reverse(),
  s=>s.columns[0].braced.minimum*=1000,s=>s.columns[0].braced.betaDns=0,
  s=>s.sumPu*=1000,s=>s.delta0*=1000,s=>s.Vu*=-1,s=>s.Q=0,s=>s.deltaS=1,
  s=>s.columns[0].overFive[0]=true
 ]){
  const c=structuredClone(source.cases[0]);
  mutate(c.stories[0]);
  fail(()=>replay36(system,c,0));
 }
 const caseIndex=result.stories.find(s=>s.unexcited).index;
 for(const mutate of [s=>s.Q=0,s=>s.byQ=true,s=>s.unexcited=false,s=>s.qFactor=1]){
  const c=structuredClone(source.cases[caseIndex]);
  mutate(c.stories.find(s=>s.unexcited));
  fail(()=>replay36(system,c,caseIndex));
 }
 const c=source.cases[0],replay=replay36(system,c,0);
 for(const mutate of [a=>a.mesh[4]+=.01,a=>a.sway.intervals++,a=>a.second.reverse(),a=>a.amplified[1]=NaN]){
  const member=structuredClone(c.members[0]);mutate(member.axes[0]);
  fail(()=>member36(system,replay,member,0));
 }
 fail(()=>restraintCsv36({...result,kAccepted:true}));
 fail(()=>restraintCsv36(result,'other'));
 return rejected;
}

function coverage(r){
 const s=r.summary;
 for(const [k,v]of Object.entries({
  cases:100,storyDirections:600,columnAxes:3600,columnEnds:7200,memberEnds:15600,
  qAvailable:264,qUnavailable:336,qAboveLimit:0,zeroShearHorizontal:120,zeroShearCombined:162,
  unexcited:174,unexcitedCalculated:174,unexcitedAxes:1044,unexcitedDirectIntervals:912,unexcitedSwayIntervals:0,
  rootExceeds:3076,unexcitedRootExceeds:912,directFive:8,swayFive:50,commonFive:0,directCancellation:8,swayCancellation:50,
  continuousFive:8,directFiveMismatch:0,shortBraced:3600,longSway:3600,minimumGoverns:808,
  trialFive:130,trial7Five:192,trialEnds14:4,trial7Ends14:4,trialIntervals:4006,trialZeroes:4006
 }))assert.equal(s[k],v,k);
 assert.ok(s.firstGapMax<1e-9&&s.directGapMax<3e-7&&s.stationGapMax<3e-7);
 assert.ok(s.unexcitedMsMax<1e-9&&s.unexcitedSwayChange<1e-9&&s.unexcitedDirectChange>.012);
 assert.deepEqual(r.byStory.map(a=>[a.directFive,a.swayFive,a.trialFive,a.unexcited]),
  [[0,8,20,36],[4,8,8,22],[0,0,8,36],[0,32,60,22],[0,0,6,36],[4,2,28,22]]);
 assert.deepEqual(r.trialEndEvents.map(a=>[a.memberId,a.axis,a.end]),
  [['BY100','Mz','i'],['BY110','Mz','i'],['BY101','Mz','j'],['BY111','Mz','j']]);
 near(r.stability.frameChart.multiplier,.4921443576527);
 near(r.stability.fraction,.492144);
 near(s.trialDeltaMax,1.01457412196632);
 assert.equal(r.kAccepted,false);assert.equal(r.bracingAccepted,false);
 assert.equal(r.designTransferAllowed,false);assert.equal(r.sourceRowsReclassified,0);
 for(const a of r.axes){
  assert.equal(a.axis,a.direction==='X'?'Mz':'My');
  assert.equal(a.directIntervals,a.rootExceeds?1:0);
  assert.ok(a.trialK>a.k&&a.trialSlenderness>a.slenderness&&a.trialDelta>a.deltaS);
  if(a.unexcited)assert.ok(a.Q===null&&a.deltaQ===null&&a.deltaS>1&&a.msMax<1e-9);
 }
 for(const k of ['axes','stories']){
  const lines=restraintCsv36(r,k).trimEnd().split('\r\n');
  assert.equal(lines.length,r[k].length+1);
  assert.ok(lines[0].startsWith('\ufeff"모델"'));
  const n=lines[0].split(',').length;
  assert.ok(lines.every(line=>!line.includes('undefined')&&!line.includes('NaN')&&line.split(',').length===n));
 }
}

const [mode,dir,...rest]=process.argv.slice(2);
assert.ok(!rest.length&&(mode==='--raw'?dir:!dir&&(!mode||mode==='--check')),'expected [--check | --raw FOLDER]');
boundaries();
const source=dir?JSON.parse(readFileSync(join(dir,'frame-R35.json'),'utf8')):review35('R35');
const r=restraint36(source);
coverage(r);
const identities=published36(r),rejected=changed(source,r);
console.log(JSON.stringify({schema:r.schema,status:r.status,summary:r.summary,stability:r.stability,
 identities,rejected,external:dir?external36(r,dir):'published-identities-only'}));
