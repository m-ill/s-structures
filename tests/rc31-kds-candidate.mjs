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
import {selectWiderBase,requireEccentricReactions} from '../src/design/rc31/rc34BaseOption.js';
import {footingBarLayout} from '../src/design/foundation/footingBarLayout.js';
import {showCandidate} from '../src/ui/rc34Desk.js';
import {footingDrawing,bandDrawing} from '../src/report/danb/rc34Figures.js';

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
// Changing a subset of beams must update stem self-weight and the
// lateral pattern, without borrowing the original OpenSees comparison.
{
 const resize=beamDimensions=>createRc31Model({...detail,beamDimensions});
 const narrow={B:260,H:810},shallow={B:260,H:670};
 const end={...shallow,fck:30},ordinary={B:260,H:680,fck:30};
 const dims={BX20:narrow,BX21:narrow,BX22:narrow,BY100:end,BY101:shallow,BY110:end,BY111:shallow,
  BY200:ordinary,BY210:ordinary};
 const alt=resize(dims);
 assert.equal(frameHash(alt),frameHash(resize(Object.fromEntries(Object.entries(dims).reverse()))));
 assert.notEqual(inputIdentity(alt),inputIdentity(model));
 assert.equal(alt.members.filter(m=>m.matId==='RC31-FC30@1').length,4);
 const lateral=(m,id)=>m.loads.filter(r=>r.case===id).reduce((n,r)=>n+r.P,0);
 const loss=.26*24*(3*4.6*.03+4*3.4*.01);
 for(const id of ['EX','EX-NEG','EY','EY-NEG']){
  near(lateral(alt,id),239.2174656,1e-8);
  near(lateral(model,id)-lateral(alt,id),.15*loss,1e-8);
 }
 const retained=m=>m.loads.filter(r=>['WX','WY','L','S'].includes(r.case));
 assert.deepEqual(retained(alt),retained(model));
 assert.throws(()=>resize({BX20:narrow}),/MASS_OFF_CENTRE/);
 assert.throws(()=>resize({BY200:shallow}),/MASS_OFF_CENTRE/);
 assert.throws(()=>resize({C101:narrow}),/BEAM_DIMENSION_ID/);
 assert.throws(()=>resize({BX11:{B:260,H:840.5}}),/BEAM_DIMENSION_ID/);
 assert.throws(()=>resize({BX11:{...narrow,fck:31}}),/GRADE_INVALID/);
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
assert.match(bandDrawing(wider),/2 \+ 24 \+ 2개/);assert.match(bandDrawing(wider),/4 \+ 48 \+ 4개/);
assert.ok(wider.placement.marginMm>0&&wider.placement.marginMm<1);
for(const delta of [-.01,0,.01]){
 const footing={...base,columnOffsetX:delta};
 const layer=footingBarLayout(footing,'top','L'),bottom=footingBarLayout(footing,'bottom','L');
 assert.deepEqual([layer.count,layer.centerBand.count,bottom.count,bottom.centerBand.count],[28,24,56,48]);
 assert.equal(footing.reinforcement.bottomL.spacing,.115);
 near(bottom.minimumSpacing,3.178/48);assert.ok(bottom.maximumSpacing<=.115);
 const old=structuredClone(footing);old.reinforcement.topL.spacing=.22;
 const other=footingBarLayout(old,'top','L');
 if(delta)assert.equal(other.count,35);else assert.deepEqual(other.positions,layer.positions);
}
assert.equal(frameHash(model),hash);
// Missing or mislabeled eccentric reactions must never fall back to the
// nominal (zero-offset) case even if the total row count is correct.
{
 const reactions=model.nodes.filter(n=>n.support==='fixed').map(n=>({
  node:n.id,rx:0,ry:0,rz:1,rmx:0,rmy:0,rmz:0
 }));
 const rows=[];
 for(const c of model.loadCombinations){
  const pattern=['EX','EY','EX-NEG','EY-NEG'].find(id=>c.factors[id]===1);
  if(!pattern)continue;
  for(const offset of [-.05,.05]){
   const sourceHash=frameHash(eccentricModel(model,pattern,offset));
   const set=()=>({mesh:4,reactions:structuredClone(reactions)});
   rows.push({comboId:c.id,pattern,offset,sourceHash,direct:set(),linear:set()});
  }
 }
 requireEccentricReactions(model,rows);
 for(const mutate of [v=>v.pop(),v=>delete v[0].direct,v=>delete v[0].linear,
  v=>v[0].linear.reactions.pop(),v=>v[0].direct.reactions[1].node=v[0].direct.reactions[0].node,
  v=>v[0].linear.reactions[0].rmx=NaN,v=>v[0].direct.mesh=0,v=>v[0].sourceHash=hash,
  v=>v[0].offset=0,v=>v[0].comboId='ULS-G2',v=>v[1]=v[0]]){
  const bad=structuredClone(rows);mutate(bad);
  assert.throws(()=>requireEccentricReactions(model,bad),/OPTION_ECCENTRIC/);
 }
}
// The worker resets both the wrapper and the inner details before starting.
// A completed run must expose the disclosure on both the first and next run.
{
 class Option{constructor(text,value){Object.assign(this,{text,value});}}
 const fields=new Map();
 const get=id=>{
  if(!fields.has(id))fields.set(id,{hidden:true,replaceChildren(...rows){this.options=rows;this.value=rows[0]?.value;}});
  return fields.get(id);
 };
 const cut={memberId:'C100',comboId:'ULS-G1',axis:'My',x:.45,start:.44,end:.46,firstZeroX:.45,
  excess:.1,section:.14,shearY:.02,shearZ:.03,torsion:.07};
 const view={external:{matched:true,candidate:{version:'test'}},magnification:{rows:[{...cut,directStatus:'NG'}]},
  details:{candidate:{schedule:[{id:'C100',start:0,end:3.2}]}},transfer:{rows:[],columns:[]},
  baseSeismic:{rows:[{comboId:'MAX-EX-P',pattern:'EX',offset:.05,axes:[{
   memberId:'C212',axis:'My',length:3.2,ends:[
    {first:-1,second:1.1,overFive:true,overLimit:false,signReversed:true},
    {first:.01,second:.015,overFive:true,overLimit:true,signReversed:false}
   ],intervals:[{firstZero:false,maxExcess:.001}],peakLimits:[false,false]
  }]}]},
  cuts:{detail:{rows:[cut]}},summary:{direct:{NG:1},linear:{NG:0},joints:{anchorage:{}},eccentric:{cases:1,endExcess:1},
  cuts:{detail:{met:1,stations:1}},pending:{source:1,computed:1,open:0},pressure:{total:{partial:1}},option:{partial:0}}};
 for(let run=0;run<2;run++){
  get('candidate').hidden=get('detail').hidden=true;
  get('domain').value='pressure';
  showCandidate({Option},get,view,id=>id);
  assert.equal(get('candidate').hidden,false);assert.equal(get('detail').hidden,false);
  assert.equal(get('domain').value,'zones');assert.equal(get('subject').value,'C100');
  assert.match(get('valueReading').textContent,/ULS-G1 · My · NG/);
  assert.match(get('valueReading').textContent,/1차 영점 450\.000 mm/);
  assert.match(get('record').textContent,/지진 편심 1건 중 단부 1\.4배 초과 1곳/);
  get('domain').value='eccentric';
  get('domain').onchange();
  assert.equal(get('subject').value,'C212');
  assert.match(get('valueReading').textContent,/MAX-EX-P · \+5% · My/);
  assert.match(get('valueReading').textContent,/i단 .*5% 초과 · 부호 반전/);
  assert.match(get('valueReading').textContent,/j단 .*1\.4배 초과 · 5% 초과/);
 }
}
console.log('PASS RC34 KDS bounds, 72 unit actions, seismic scenarios, contact, report and receipt boundaries');
