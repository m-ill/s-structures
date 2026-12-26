// Concurrent checks of the changed section centres and the separate explicit
// hoop schedule. A strength check never cancels a second-order exceedance.
import assert from 'node:assert/strict';
import {fit36,fitHash,fitCounts,fitSchedule} from './rc36-fit-model.mjs';
import {strengths,longitudinal,anchorage} from './rc36-alt3-detail.mjs';
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {rc34JointBounds} from '../../src/design/rc31/rc34SeismicJoint.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {nominalTie36} from '../../src/design/rc31/rc36TieShear.js';
import {columnMoments} from '../../src/design/rc31/rc35Frame.js';
import {physicalEnds} from '../../src/design/rc31/rc35Stories.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {scan35} from '../../src/design/rc31/rc35Intervals.js';
import {arrayMoment} from '../../src/design/rc31/rc35Fields.js';
import {createKdsSectionEvaluator} from '../../src/design/rc/kdsStrength.js';

const {abs,max}=Math,eq=assert.deepStrictEqual;
const near=(a,b,t=1e-7)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<t,a+' vs '+b);
function tally(){return {count:0,over:0,ratio:0};}
function record(group,ratio,at){
 assert.ok(Number.isFinite(ratio)&&ratio>=0);
 group.count++;if(ratio>1)group.over++;
 if(ratio>group.ratio)Object.assign(group,{ratio,at});
}
// On purpose hold the original Ve, torsion and axial force fixed while
// varying only the spacing and depth in the resistance calculation.
function stressCases(){
 return [[56,38,38],fitCounts,[58,40,38]].flatMap(levels=>
  [0,.5,1,2,5].map(loss=>({levels,loss,extra:5,byStory:[0,0,0],...tally()})));
}
function cases(){
 return {denser:tally(),column:tally(),beam:tally(),end:{count:0,over:0},column5:{count:0,over:0},points:tally(),pairs:0,basicPairs:0,
  flexure:tally(),panel:tally(),applicable:0,planes:new Set()};
}

// The R34 section guard checks a D10 input. Use it on its own fixture only.
// The second frame has exactly the same axes, loads, concrete and bar grades.
// Supply the new section bars, stirrups and spacing to every calculation.
function checkedSections(model){
 const base=alternative36('ALT3'),members=seismicMembers(base);
 const {designDetails:b,...old}=base,{designDetails:d,...next}=model;
 eq(old,next);
 for(const [id,m]of members){
  const a=b.reinforcement.find(r=>r.memberId===id),v=d.reinforcement.find(r=>r.memberId===id);
  for(const key of ['barMaterialId','stirrupMaterialId','cover','strengthStandard'])eq(a[key],v[key]);
  eq(a.bars.map(t=>[t.area,t.diameter]),v.bars.map(t=>[t.area,t.diameter]));
  const {clear,column}=m;
  const n=column?[56,38,38][id[1]-1]:id[1]==='X'?(id[2]==='1'?66:60):(id[2]==='1'?46:42);
  const spacing=column?clear/n:(clear-.029-.022)/(n-1);
  near(v.stirrups.diameter,column ? .0127 : .00953,1e-10);
  near(v.stirrups.area,column ? .0001267 : .00007133,1e-10);
  eq(v.stirrups.legs,2);
  members.set(id,{...m,bars:v.bars,tie:{...v.stirrups,spacing},firstHoop:column?spacing/2:.029});
 }
 return members;
}

function jointAndStations(model){
 const members=checkedSections(model),probe=sectionProbe(),evaluate=createKdsSectionEvaluator();
 const routes={direct:cases(),sway:cases()},sensitivity=stressCases();
 const basic=new Set(model.loadCombinations.filter(c=>c.type==='strength').map(c=>c.id));
 eq(basic.size,18);
 function onState({method,frame,sections,c,a,state}){
  const r=routes[method],lookup=new Map(),{comboId,offset}=c;
  for(const e of frame.elements){
   const id=e.m.id,m=members.get(id),s=sections.get(id),v=state.end.get(id),L=e.L;
   const N=e.col?-v[0]:0,T=-v[3],w=e.col?0:a.loads.udl.get(id);
   const f={N,Vy:max(abs(v[1]),abs(v[7])),Vz:-v[2],Tq:T};
   near(N,-v[0]);near(-v[1]+w*L,v[7]);near(-v[2],v[8]);near(T,v[9]);
   if(e.col)assert.ok(N<0);
   const sec=probe(m,N),at={id,comboId,offset},spacing=m.tie.spacing;
   for(const axis of m.axes){
    const t=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing});
    assert.ok(t.torsion.neglectPermitted&&t.ratio!==null);
    lookup.set(id+'|'+axis,{cases:[t]});
    const dMm=sec[axis].d*1000;
    const mark={...at,axis,pitchMm:spacing*1000,dMm,Ve:t.Ve,T};
    record(e.col?r.column:r.beam,t.ratio,mark);
    if(!e.col)continue;
    const args={diameterMm:12.7,pitchMm:spacing*1000,legs:2,dMm,veKN:t.Ve,puKN:-N,tKNm:T};
    const control=nominalTie36(args);
    near(t.ratio,control.reserve);near(t.proposed.Vs,control.vsKN);
    const pitchMm=m.clear*1000/fitCounts[id[1]-1];
    const dense=nominalTie36({...args,pitchMm});
    const check=jointShearTrial(m,axis,c.combo,f,sec[axis],{legs:2,spacing:pitchMm/1000});
    near(dense.reserve,check.ratio);near(dense.vsKN,check.proposed.Vs);
    record(r.denser,dense.reserve,{...mark,pitchMm});
    for(const row of sensitivity){
     const i=Number(id[1])-1,pitchMm=m.clear*1000/row.levels[i]+row.extra;
     const trial=nominalTie36({...args,pitchMm,dMm:dMm-row.loss});
     record(row,trial.reserve,{...mark,method,pitchMm,dMm:dMm-row.loss});
     if(trial.reserve>1)row.byStory[i]++;
    }
   }
   const first=a.first.end.get(id),cols=e.col&&method==='direct'?columnMoments(e,a.direct):null;
   const y=cols?.My??physicalEnds(v,'My'),z=cols?.Mz??physicalEnds(v,'Mz');
   let pair=false;
   for(const axis of ['My','Mz']){
    const q=scan35(L,physicalEnds(first,axis),axis==='My'?y:z,axis==='My'?0:w);
    const one=physicalEnds(first,axis),two=axis==='My'?y:z;
    for(const i of [0,1]){
     const before=one[i],after=two[i*(two.length-1)];
     eq(q.ends[i],endMoment(before,after,1.4).exceeds);
     r.end.count++;if(q.ends[i])r.end.over++;
     if(e.col){
      r.column5.count++;
      if(endMoment(before,after,1.05).exceeds)r.column5.over++;
     }
    }
    for(const zone of q.zones){
     // Use the most adverse 1.4× excess coordinate of each interval, not
     // the largest capacity ratio in a different case, axis or station.
     const {x}=zone,My=arrayMoment(y,x,L),Mz=arrayMoment(z,x,L)+w*x*(L-x)/2;
     near(axis==='My'?My:Mz,zone.after);
     const check=evaluate(s.geometry,s.bars,s.mat,{N,T,My,Mz,signConvention:'solver-native'});
     assert.ok(['NG','OK'].includes(check.status));
     record(r.points,check.ratio,{...at,axis,x,N,My,Mz});
     pair=true;
    }
   }
   if(pair){r.pairs++;if(basic.has(comboId)&&offset===0)r.basicPairs++;}
  }
  eq(lookup.size,57);
  const rows=rc34JointBounds(model,members,lookup);eq(rows.length,36);
  for(const j of rows){
   const mark={node:j.node,axis:j.axis,comboId,offset};
   eq(j.cases,1);r.planes.add(j.node+'|'+j.axis);
   r.applicable+=j.axialThresholdCases;
   record(r.flexure,j.relation.ratio,{...mark,column:j.relation.column,beam:j.relation.beam});
   record(r.panel,j.panel.ratio,{...mark,demand:j.panel.envelope,capacity:j.panel.capacity});
  }
 }
 const sections=strengths(model,onState);
 for(const r of Object.values(routes))r.planes=r.planes.size;
 return {sections,routes,sensitivity};
}
eq(process.argv.slice(2),['--check']);
const model=fit36();
const result={schema:'rc36-fit-strength-v1',fitHash,fitSchedule,status:'REVIEW_REQUIRED',appliedToModel:false,
 qualifiedCtShearLegs:0,sourceRowsReclassified:0,designTransferAllowed:false,fabricationApproved:false,
 longitudinal:longitudinal(model),anchorage:anchorage(model),...jointAndStations(model)};
eq(frameHash(model),fitHash);
const {longitudinal:g,anchorage:h}=result;
eq([g.joints,g.pairs,g.deficient,g.overlap,g.failedJoints],[18,12654,0,0,0]);
near(g.leastMM,28.19923877);near(g.requiredMM,80/3);
eq([h.straight,h.through,h.failed],[336,60,0]);near(h.straightRatio,.87131506);near(h.throughRatio,.3762963);
for(const [key,base,pairs,points,five,beam,column,crit,strong,panel]of [
 ['direct',688,3844,6444,16,.877554934,.268409007,.224296463,.660023957,.896878469],
 ['sway',454,2744,3876,24,.878638936,.269245047,.225190494,.660016625,.896887187]
]){
 const r=result.routes[key],s=result.sections[key];
 eq([s.positions,s.columns,s.beams,s.failedBeams,s.failedColumns],[5932,1800,2100,0,0]);
 near(s.section.ratio,beam,1e-6);near(max(s.i.ratio,s.j.ratio),column,1e-6);
 eq([r.basicPairs,r.pairs,r.applicable,r.planes],[base,pairs,0,36]);
 eq([r.end.count,r.end.over,r.column5.count,r.column5.over],[15600,0,7200,five]);
 for(const [v,count,ratio]of [[r.column,3600,.922355],[r.beam,2100,.786463855],
  [r.points,points,crit],[r.flexure,3600,strong],[r.panel,3600,panel]]){
  eq([v.count,v.over],[count,0]);near(v.ratio,ratio,1.5e-6);
 }
}
eq(result.sensitivity.slice(0,5).map(t=>t.over),[0,32,32,32,80]);
for(const trial of result.sensitivity){
 eq(trial.count,7200);
 eq(trial.byStory,[0,trial.over,0]);
 if(trial.levels[1]===40)eq(trial.over,0);
}
for(const path of Object.values(result.routes)){
 eq([path.denser.count,path.denser.over],[3600,0]);
 assert.ok(path.denser.ratio<path.column.ratio);
}
near(result.sensitivity[4].ratio,1.010493899,1e-6);
near(result.sensitivity[9].ratio,.963780767,1e-6);
near(result.sensitivity[14].ratio,.963780767,1e-6);
console.log(JSON.stringify(result));
