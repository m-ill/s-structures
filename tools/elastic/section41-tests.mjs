import assert from 'node:assert/strict';
import {evaluateSection,sectionEstimate,coverForCentroid,beamEndSpacing,prepareSectionScreen,screenSection}
 from '../../src/design/engine/section.js';
import {createKdsSectionEvaluator,evaluateKdsSection} from '../../src/design/rc/kdsStrength.js';
import {uniaxialReference,pitchReference} from './section41-reference.mjs';

const b={kind:'beam',b:450,h:650,fc:30,fy:500,fyt:400,cover:50,aggregate:20,tolerance:5,
 diameter:22,top:3,bottom:4,side:0,tie:10,spacing:150,length:5.2};
const d={comboId:'U1',x:2.6,side:'point',N:0,Vy:180,Vz:0,T:2,My:0,Mz:180};
const c={...b,kind:'column',b:550,h:620,fc:35,fyt:500,diameter:25,
 top:4,bottom:4,side:3,tie:13,spacing:135,length:3.5};
const e={comboId:'U2',x:0,N:-800,Vy:150,Vz:110,T:1.5,My:60,Mz:115};
const close=(x,y,t=1e-7)=>assert.ok(Math.abs(x-y)<=t,[x,y].join(' vs '));
const row=(r,id)=>r.checks.find(v=>v.id==='rc-'+id);
const pm=r=>row(r,'section-strength');
const context={};
const run=(s,forces=[d],options={context})=>{
 const r=evaluateSection(s,forces,options);
 assert.equal(r.designTransferAllowed,false);
 const axial=r.checks.filter(v=>v.id==='rc-axial-bound');
 assert.ok(axial.length<=1);
 if(axial.length){
  const a=axial[0];
  assert.ok(a.at.N!==0&&Math.hypot(a.at.My,a.at.Mz)>1e-9);
  close(a.ratio,Math.abs(a.at.N)/a.capacity);
 }
 assert.equal(r.checks.length-axial.length,s?.kind==='beam'&&s.h>900?10:9);
 assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
 for(const v of r.checks)if(v.status==='OK'&&v.ratio!==null)assert.ok(v.ratio<=1);
 return r;
};
const nominal={...b,tolerance:0};
const base=run(b);
assert.equal(base.status,'OK');
assert.equal(base.checkedDemands,1);
assert.equal(base.states.length,2);
assert.equal(base.barCount,7);
assert.equal(base.bars[0].designation,'D22');
close(base.bars[0].area,387.1e-6);
close(base.mainKg,7*3.04*5.2);
close(base.concreteM3,.45*.65*5.2);
close(base.steelKg,sectionEstimate(b).steelKg);
close(coverForCentroid(b,base.centroidDepth),50);
assert.ok(pm(base).forceCapacity<pm(run(nominal)).forceCapacity);

// Construction reserves affect both force checks and placement.
const crowded={...b,b:350,top:5,bottom:5};
assert.equal(row(run(crowded),'spacing').status,'NG');
assert.equal(row(run({...crowded,tolerance:0}),'spacing').status,'OK');
assert.equal(row(run({...b,cover:44}),'cover').status,'NG');
assert.equal(row(run({...b,aggregate:90}),'spacing').status,'NG');
assert.equal(row(run({...b,centroidDepth:65}),'bend').status,'NG');
assert.equal(row(run({...b,b:183,cover:45,tolerance:0,diameter:10,tie:16,top:2,bottom:2}),'bend').status,'NG');
assert.ok(sectionEstimate(crowded).steelKg>base.steelKg);
assert.equal(run({...b,legs:3}).incomplete,true);
assert.equal(row(run({...b,h:950}),'skin').reason,'BEAM_SKIN_REINFORCEMENT_REQUIRED');
assert.equal(row(run({...b,h:950,side:3}),'skin').status,'NOT_CHECKED');
assert.equal(row(run({...b,clearLength:4*b.h/1000}),'shear-y').status,'NOT_CHECKED');

// The extra end-hoop cap is never silently imposed on ordinary members.
const end=beamEndSpacing(b);
assert.equal(end.status,'NG');
close(end.capacity,base.states[1].depthY/4);
const twoDetails=run({...crowded,h:950});
for(const id of ['spacing','skin'])assert.equal(row(twoDetails,id).status,'NG');
assert.equal(beamEndSpacing({...b,spacing:end.capacity-10}).status,'OK');
assert.equal(beamEndSpacing(c).status,'NOT_CHECKED');
assert.equal(screenSection(b,[d]).feasible,true);
assert.equal(prepareSectionScreen([d],{beamEndSpacing:true})(b).feasible,false);
assert.equal(screenSection(b,[d]).status,undefined);
assert.equal(screenSection(crowded,[d]).feasible,false);
const snapshot=[{...d}],screen=prepareSectionScreen(snapshot);
snapshot[0].Mz=800;
assert.deepEqual(screen(b),screenSection(b,[d]));

// An adverse spacing *inside* the tolerance band can trigger the
// halved pitch limit even when both nominal and largest spacings pass.
const cross={...b,b:300,h:600,fc:24,cover:45,fy:400,fyt:500,diameter:19,bottom:3};
const v=[{...d,Mz:50,Vy:80,T:0}];
assert.equal(run({...cross,tolerance:0},v).status,'OK');
const detail=row(run(cross,v),'shear-y');
assert.equal(detail.reason,'SHEAR_REINFORCEMENT_SPACING_EXCEEDED');
assert.ok(detail.spacing>140&&detail.spacing<150);
assert.ok(detail.ratio>1&&detail.forceRatio<1&&detail.unit==='mm'&&detail.forceUnit==='kN');

const input={b:b.b,d:base.states[0].depthY,db:22.2,dt:9.53,fc:b.fc,fyt:b.fyt,
 Av:2*71.33,spacing:b.spacing,V:d.Vy};
const ref=pitchReference(input),shear=row(run(nominal),'shear-y');
for(const key of ['phiVc','phiVs','phiVn'])close(shear[key],ref[key]);
close(shear.maxSpacing,ref.provided);
close(beamEndSpacing(nominal).capacity,ref.endHoop);
const concrete=row(run(nominal,[{...d,Vy:10}]),'shear-y');
assert.ok(concrete.usedConcreteOnly&&concrete.phiVn<concrete.phiVnProvided);
close(concrete.phiVn,concrete.phiVc);

const T=row(base,'torsion').capacity;
const blocked=run(b,[{...d,T:-T}]);
assert.equal(blocked.status,'NOT_CHECKED');
assert.equal(row(blocked,'shear-z').status,'NOT_CHECKED');
assert.equal(row(run(b,[{...d,T:T*.999}]),'torsion').status,'OK');

// Distinguish raw force utilization from the strain limit.
const ductile=pm(run(c,[e]));
assert.equal(ductile.reason,'MINIMUM_TENSION_STRAIN_NOT_SATISFIED');
assert.ok(ductile.forceRatio<1&&ductile.ratio>1&&ductile.unit==='strain');
const axial={...e,T:0,My:0,Mz:0,Vy:0,Vz:0};
for(const N of [100000,-100000])assert.equal(pm(run(c,[{...axial,N}])).status,'NG');
const limit={...nominal,diameter:19,bottom:3};
const {forceCapacity}=pm(run(limit,[{...axial,N:1}]));
assert.equal(pm(run(limit,[{...axial,N:forceCapacity}])).status,'OK');
assert.equal(pm(run(limit,[{...axial,N:forceCapacity+.0001}])).status,'NG');
assert.equal(row(run({...c,diameter:13},[e]),'reinforcement-ratio').status,'NG');
const reversal=run(b,[{...d,Mz:-d.Mz}]);
assert.ok(pm(base).forceCapacity>pm(reversal).forceCapacity);
const xy=run(b,[{...d,My:75,Mz:0,Vy:0,Vz:50,T:0}]);
assert.equal(row(xy,'reinforcement-ratio').axis,'My');
assert.equal(pm(xy).at.My,75);

let count=0;
for(const fc of [24,30,40])for(const fy of [400,500,600])for(const sign of [-1,1]){
 const force={...d,Mz:sign*130},r=run({...nominal,fc,fy},[force]);
 const ref=uniaxialReference({b:b.b,h:b.h,fc,fy,area:387.1*(sign>0?4:3),
  oppositeArea:387.1*(sign>0?3:4),depth:b.h-r.centroidDepth,oppositeDepth:r.centroidDepth});
 assert.equal(ref.designTransferAllowed,false);
 assert.ok(ref.roots.every(z=>Math.abs(z.imbalance)<1e-10));
 assert.ok(ref.roots.some(z=>Math.abs(z.capacity-pm(r).forceCapacity)<1e-5));
 assert.ok(ref.stoppingHypothesis.imbalance<=.01+1e-12);
 count++;
}
// One point bar crossing a stress-block edge can create two distinct
// equilibria. The conservative strength and strain need not coincide.
const dual=uniaxialReference({b:375,h:715,fc:30,fy:500,area:5*387.1,oppositeArea:4*387.1,
 depth:632,oppositeDepth:83});
assert.equal(dual.roots.length,2);
const solved=pm(run({...nominal,b:375,h:715,top:4,bottom:5,centroidDepth:83}));
close(solved.forceCapacity,Math.min(...dual.roots.map(v=>v.capacity)));
close(solved.tensionStrain,Math.min(...dual.roots.map(v=>v.et)));
const tension=uniaxialReference({b:720,h:720,fc:30,fy:400,area:3*286.5,oppositeArea:7*286.5,
 depth:665,oppositeDepth:55});
assert.ok(tension.roots[0].secondaryKN<0);
assert.ok(tension.roots[0].capacity>tension.compressionOnly.capacity);
const stopped=uniaxialReference({b:465,h:705,fc:32,fy:500,area:5*387.1,oppositeArea:4*387.1,
 depth:633,oppositeDepth:72});
assert.ok(stopped.stoppingHypothesis.imbalance>.009);
assert.ok(stopped.roots.every(r=>Math.abs(r.imbalance)<1e-10));
for(const spec of [nominal,{...c,tolerance:0},{...nominal,fc:45}]){
 const f={...e,My:-75,N:0};
 const r=run(spec,[f]),p=evaluateKdsSection({B:spec.b/1000,H:spec.h/1000},r.bars,
  {fc:spec.fc,fy:spec.fy,Es:200000},{...f,signConvention:'solver-native'});
 close(pm(r).forceCapacity,p.capacity,1e-6);
 close(pm(r).forceRatio,p.ratio);
}

const bad=run(b,[{...d,Mz:700},{...d,x:4,Mz:800},{...d,comboId:'V',Mz:780},{...d,comboId:'W',T:50}]);
assert.equal(bad.status,'NG');assert.equal(bad.incomplete,true);
const fails=bad.problems.filter(x=>x.id==='rc-section-strength');
assert.equal(fails.length,2);assert.equal(fails[0].x,4);
assert.ok(bad.problems.some(x=>x.id==='rc-torsion'&&x.comboId==='W'));
assert.ok(run(crowded,[d],{stopOnFailure:true}).stoppedEarly);
assert.equal(sectionEstimate({...b,diameter:17}).steelKg,null);
for(const rows of [[],new Array(1),[null],[{...d,N:Infinity}],[{...d,T:undefined}],
 [{...d,x:7}],[{...d,signConvention:'rc-section'}],[{...d,side:'unknown'}]])
 assert.equal(run(b,rows).status,'NOT_CHECKED');
for(const spec of [null,{...b,tie:11},{...b,fy:700},{...b,fyt:600},{...b,tolerance:-1}])
 assert.equal(run(spec).status,'NOT_CHECKED');
for(const spec of [b,{...b,spacing:125},{...b,fc:35},{...b,top:5,bottom:3},c])
 assert.deepEqual(run(spec),run(spec,[d],{}));
// Fast-path parity includes non-eligible material laws, both conventions,
// a peak steel grade, nonzero axial tension and biaxial compression.
const plain=createKdsSectionEvaluator(),fast=createKdsSectionEvaluator({reuseSaturatedCompression:true});
let parity=0;
for(const [fc,fy,Es] of [[18,400,200000],[40,600,200000],[40,600,180000],[45,500,200000]]){
 const bars=base.bars.map((bar,i)=>i%2?{...bar,physicalArea:bar.area,area:bar.area*.95}:bar);
 for(const N of [-2000,-300,0,200])for(const signConvention of ['solver-native','rc-section']){
  const args=[{B:b.b/1000,H:b.h/1000},bars,{fc,fy,Es},{N,My:61,Mz:-98,signConvention}];
  assert.deepEqual(fast(...args),plain(...args));parity++;
 }
}
console.log(JSON.stringify({suite:'rectangular-section',ok:true,independentFlexuralChecks:count,parity}));
