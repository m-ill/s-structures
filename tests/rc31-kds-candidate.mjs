import assert from 'node:assert/strict';
import {stableHash} from '../src/core/stableHash.js';
import {createRc31Model} from '../src/design/rc31/model.js';
import {frameHash} from '../src/design/rc31/analysis.js';
import {rc31Book} from '../src/design/rc31/exports.js';
import {RC31_REQUEST,RC33_REQUEST,RC34_REQUEST} from '../src/design/rc31/workflow.js';
import {magnifiedAxis,restrainingActions} from '../src/design/rc31/rc34Magnification.js';
import {seismicIndex,driftSensitivity,eccentricModel} from '../src/design/rc31/rc34Seismic.js';
import {energyIndex} from '../src/design/rc31/rc34Energy.js';
import {constrainedFrame,worstBeamMoment} from '../src/design/rc31/rc34Redistribution.js';
import {perimeterShear} from '../src/design/rc31/rc34Cuts.js';
import {baseContactLimit} from '../src/design/rc31/rc34BasePlan.js';
import {inputIdentity,cutIdentity,fingerprint} from '../src/design/rc31/rc34Reference.js';
import {record} from '../src/design/rc31/rc34ReferenceData.js';
import {DETAIL_CHANGES,RC34_VERSION,runRcPilot,validateRc34} from '../src/design/rc31/rc34Workflow.js';
import {pressurePlane} from '../src/design/rc31/rc34Pressure.js';
import {bearingCombinations,bearingStudy} from '../src/design/rc31/rc34Bearing.js';
import {selectWiderBase} from '../src/design/rc31/rc34BaseOption.js';
import {footingBarLayout} from '../src/design/foundation/footingBarLayout.js';
import {footingDrawing} from '../src/report/danb/rc34Figures.js';

const near=(a,b,tol=1e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<tol,a+' vs '+b);
assert.deepEqual([RC31_REQUEST,RC33_REQUEST,RC34_REQUEST].map(r=>r.version),[1,2,3]);
assert.deepEqual(RC34_REQUEST,{...RC33_REQUEST,maxCorrections:2,version:3,detailStudy:true});
await assert.rejects(runRcPilot({...RC34_REQUEST,approve:true}),/REQUEST/);
await assert.rejects(runRcPilot(RC34_REQUEST,{signal:AbortSignal.abort()}),/CANCELLED/);
assert.throws(()=>validateRc34({},{},{},{live:true}),/FRESH_STUDY/);
const trial={columnWidth:.66,mainX:13,sideX:13,sideY:13,footingBottomSpacing:100};
const detail={...trial,...DETAIL_CHANGES};
const original=createRc31Model(trial),model=createRc31Model(detail),hash=frameHash(model);
assert.equal(inputIdentity(original),record.stages.trial.input);
assert.equal(inputIdentity(model),record.stages.detail.input);
assert.notEqual(inputIdentity(original),inputIdentity(model));
assert.equal(frameHash(rc31Book(detail,hash,RC34_VERSION).pages[0].model),hash);
assert.throws(()=>rc31Book(trial,hash,RC34_VERSION),/IDENTITY/);
for(const invalidate of [m=>m.loads[0].w=10,m=>m.analysisSettings.shearDeformation=false,
 m=>m.diaphragms.splice(0,1),m=>m.nodes[0].x+=.001,m=>m.members[0].releases.i='hinged']){
 const changed=structuredClone(model);invalidate(changed);
 assert.notEqual(inputIdentity(changed),record.stages.detail.input);
}
const axis=(a,b,p=300)=>magnifiedAxis(a,b,p,.66,30008,3.6);
const single=axis(50,100),reverse=axis(-100,50),zero=axis(0,0);
near(single.Cm,.8);near(reverse.Cm,.4);near(reverse.M1,-50);near(axis(-100,-50).M1,50);
near(single.EI,.2*30008*1000*.66**4/12,1e-8);
near(single.Pc,Math.PI**2*single.EI/3.6**2,1e-8);
assert.equal(single.delta,1);
assert.equal(zero.Cm,1);assert.equal(zero.minimumGoverns,true);assert.equal(zero.rawRatio,null);
near(zero.Mc,300*.0348/(1-300/(.75*single.Pc)));
assert.equal(zero.aboveRawLimit,true);
assert.equal(axis(1,zero.minimum).minimumGoverns,false);
assert.equal(axis(0,0,.75*single.Pc).reason,'NONPOSITIVE_DENOMINATOR');
assert.equal(axis(0,0,.5*single.Pc).status,'NG');
for(const p of [0,-1,Infinity,NaN])assert.throws(()=>axis(0,0,p),/COLUMN_INPUT/);
const ends=[{My:1,Mz:2},{My:3,Mz:4}];
assert.deepEqual(restrainingActions('BX10',ends),{load:[2,4],twist:[1,3]});
assert.deepEqual(restrainingActions('BY100',ends),{load:[1,3],twist:[2,4]});
assert.throws(()=>restrainingActions('C101',ends),/AXIS_TRANSFER/);
const active={column:true,member:'C100',perimeterMinCapacity:5,perimeterMaxPitchRatio:1,cases:18,clear:3.18};
const columns={members:['X','Y'].map(axis=>({...active,axis}))};
assert.deepEqual(perimeterShear(columns,'C100',-5,5.01).map(v=>v.status),['OK','NG']);
assert.throws(()=>perimeterShear({members:columns.members.slice(0,1)},'C100',0,0),/SOURCE/);
const K=[[2,0],[0,2]],G=[[.1,.08],[.08,.1]];
near(energyIndex(K,G).rho,.09);
near(energyIndex(K,G).amplification,1/.91);
assert.equal(energyIndex(K,K).amplification,null);
assert.throws(()=>energyIndex([[1,2],[2,1]],G),/ENERGY_INPUT/);
assert.throws(()=>energyIndex(K,[[1,0],[1,1]]),/ENERGY_INPUT/);
const matrix=constrainedFrame(model);
assert.deepEqual([matrix.K.length,matrix.elements.length,matrix.modes.length],[63,39,72]);
for(const m of matrix.modes){
 const [a,b]=m.axis==='My'?[2,4]:[1,5];
 near(m.force[a]+m.force[6+a],0);
 const L=matrix.elements.find(e=>e.m.id===m.id).L;
 near(m.force[b]+m.force[6+b]+(b===4?-1:1)*L*m.force[6+a],0);
}
// All signs enumerated independently, including interior moment maxima.
const vector=(i,j,k)=>{const row=Array(12).fill(0);row[5]=i;row[1]=j;row[7]=k;return row;};
for(const w of [-7,-2,0,2,7])for(const a of [-3,-1,0,1,3]){
 const L=3,base=vector(a,w,w),modes=[vector(1,.9,-.9),vector(.55,-1,1),vector(-1,-.5,.5)];
 let best=0;
 for(let mask=0;mask<8;mask++){
  let p=-a,q=w;
  for(const [i,r] of modes.entries()){
   const sg=mask>>i&1?1:-1;p-=sg*r[5];q+=sg*r[1];
  }
  for(const x of [0,L,...(w?[q*L/(2*w)]:[])])if(x>=0&&x<=L)best=Math.max(best,Math.abs(p+q*x-w*x*x/L));
 }
 near(worstBeamMoment(base,modes,L).Mz,best);
}
const d=driftSensitivity(1,3,.05,.06,0);
near(d.driftRatioBound,1);assert.equal(d.driftBoundMet,true);
assert.equal(driftSensitivity(1,3,.05,.06,.001).driftBoundMet,false);
assert.throws(()=>driftSensitivity(1,3,.01,.02,1),/DRIFT_INPUT/);
assert.throws(()=>driftSensitivity(1.4,3,.01,.02,.02),/DRIFT_INPUT/);
assert.throws(()=>seismicIndex(1,0,3,.001,1),/INDEX/);
near(seismicIndex(1000,100,3,.012,1.2).theta,1/30);
for(const id of ['EX','EX-NEG','EY','EY-NEG'])for(const offset of [-.05,0,.05]){
 const m=eccentricModel(model,id,offset),loads=m.loads.filter(x=>x.case===id);
 const total=loads.reduce((s,x)=>s+x.P,0);
 const [key,centre,dim]=id[1]==='X'?['y',3.4,7.2]:['x',2.3,5];
 const eccentricity=loads.reduce((s,x)=>s+x.P*(m.nodes.find(n=>n.id===x.node)[key]-centre),0)/total;
 near(eccentricity,dim*offset);
}
assert.equal(frameHash(model),hash);
const foot=model.designDetails.foundations[0];
assert.throws(()=>footingDrawing(foot,{layers:[{face:'bottom',axis:'B',depth:.09}]}),/LAYER_DEPTH/);
const limit=baseContactLimit(3,240,200,-55,45);
near(limit.perAxisMm,50);near(limit.radiusMm,Math.sqrt(2)*50);near(limit.oneAxisMm,100);
assert.throws(()=>baseContactLimit(3,240,200,-75,45),/CONTACT|OFFSET/);
const cut={comboId:'G',memberId:'X',axis:'Mz',index:1,N:10,Vy:2,Vz:-3,T:.1,My:11,Mz:5};
for(const k of ['N','Vy','Vz','T','My','Mz','index'])
 assert.notEqual(cutIdentity({rows:[cut]}),cutIdentity({rows:[{...cut,[k]:cut[k]+1}]}));
const sign=[['A',1,4,'NG',1,0,0,2]],zone=[['A|1',true,false,1,1.5,3,1.4]];
const f=fingerprint(sign,zone);
assert.notEqual(f.signedPeaks,fingerprint([['A',1,4,'NG',1,0,2,0]],zone).signedPeaks);
assert.notEqual(f.boundaries,fingerprint(sign,[['A|1',true,true,1,1.5,3,1.4]]).boundaries);
assert.equal(stableHash(record),stableHash(structuredClone(record)));
// Normal-force equilibrium with rectangular bases, singular boundary and
// a triangular pressure block with known compression length of 2.5 m.
const centered=pressurePlane(3,2,150,0,0);
near(centered.qMaxKPa,25);near(centered.qMinKPa,25);near(centered.areaRatio,1);
for(const sign of [-1,1]){
 const t=pressurePlane(3,2,150,0,100*sign);
 assert.equal(t.partial,true);near(t.qMaxKPa,60);near(t.qMinKPa,0);
 near(t.areaM2,5);near(t.trialMinKPa,-25/3);near(t.planeKPa[1],-24*sign);
 for(const Mx of [10,20,30,60]){
  const a=pressurePlane(3,2,150,Mx,100*sign),b=pressurePlane(2,3,150,-100*sign,-Mx);
  assert.ok(a.partial&&a.areaM2<5&&a.momentResidualKNm<1e-7&&a.forceResidualKN<1e-7);
  near(a.areaM2,b.areaM2);near(a.qMaxKPa,b.qMaxKPa);
 }
}
assert.equal(pressurePlane(3,2,150,0,-75).partial,false);
assert.equal(pressurePlane(3,2,150,0,-75.01).partial,true);
for(const x of [[3,2,150,0,225],[3,2,-1,1,0],[3,2,0,1,2],[3,2,NaN,1,2],[3,2,3,Infinity,0]])
 assert.throws(()=>pressurePlane(...x),/CONTACT/);
const combos=bearingCombinations();
assert.equal(new Set(combos.map(c=>c.comboId)).size,52);
assert.deepEqual(Array.from({length:8},(_,i)=>combos.filter(c=>!c.offset&&c.equation===i+8).length),[1,1,1,1,8,8,4,4]);
for(const c of combos){
 assert.ok(!c.offset||c.pattern.startsWith('E')&&Math.abs(c.offset)===.05);
 if(c.pattern)near(c.k,(c.pattern[0]==='W'?.65:.7)*(c.equation===13?.75:1));
 assert.equal(c.d,c.equation>13?.6:1);
}
for(const k of ['uniformOverburdenPressure','uniformBuoyancyPressure','columnOffsetX','columnOffsetY']){
 const m=structuredClone(model);m.designDetails.foundations[0][k]=.01;
 const mock={sourceHash:frameHash(m)};
 assert.throws(()=>bearingStudy(m,mock,mock),/UNSUPPORTED_OFFSET_OR_PRESSURE/);
}
const basis={summary:{widening:{candidate:{widthMm:3910},maxWidthMm:4380}}};
const wider=selectWiderBase(model,basis),base=wider.foundations[0];
assert.equal(wider.uniform.status,'NG');assert.equal(wider.widthMm,4240);
assert.ok(wider.placement.marginMm>0&&wider.placement.marginMm<1);
for(const delta of [-.01,0,.01]){
 const footing={...base,columnOffsetX:delta};
 const layer=footingBarLayout(footing,'top','L'),bottom=footingBarLayout(footing,'bottom','L');
 assert.deepEqual([layer.count,layer.centerBand.count,bottom.count,bottom.centerBand.count],[28,24,70,60]);
 const old=structuredClone(footing);old.reinforcement.topL.spacing=.22;
 const other=footingBarLayout(old,'top','L');
 if(delta)assert.equal(other.count,35);else assert.deepEqual(other.positions,layer.positions);
}
assert.equal(frameHash(model),hash);
console.log('PASS RC34 KDS bounds, 72 unit actions, seismic scenarios, contact, report and receipt boundaries');
