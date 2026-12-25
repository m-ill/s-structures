// Conditional sensitivity for the R35 cage. No new steel is credited to the model.
// Re-solve the 100 load states. Vary only the transverse pitch and effective leg
// count, including counterexamples. Hold d and the longitudinal layout fixed.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {stableHash} from '../../src/core/stableHash.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35} from '../../src/design/rc31/rc35Frame.js';
import {effectiveLengths,sections35} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transfer35,transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {kdsMemberShear} from '../../src/design/rc/kdsShear.js';
import {kdsJointHoopQuantity} from '../../src/design/connection/kdsJointHoopQuantity.js';

const {abs,max}=Math;
const close=(x,y,tol=1e-8)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y)&&abs(x-y)<tol,x+' vs '+y);
const equal=(a,b)=>assert.deepStrictEqual(a,b);
const [mode,out]=process.argv.slice(2);
assert.ok((mode==='--check'&&process.argv.length===3)||
 (mode==='--csv'&&process.argv.length===4&&/\.csv$/i.test(out)),'use --check or --csv NEW.csv');
const options=[70,72].flatMap(mm=>[5,4,2].map(legs=>({mm,legs,tag:mm+'x'+legs})));
const names=['direct','sway'];
const reference=JSON.parse(readFileSync('verification/evidence/rc35/review-R35.json','utf8'));

// KDS 14 20 80 4.5.4 and 4.6.2. Independent check in mm². No four-face
// reduction. Ask the quantity function for the bare closed hoop only.
function checkCage(m){
 equal(m.axes,['X','Y']);
 const {B,H,cover,fc,fyt,tie,bars}=m;
 equal(m.loads,[]);
 equal([B,H,cover,fc,fyt,bars.length],[.675,.675,.04,40,500,16]);
 close(tie.diameter*1000,9.53);close(tie.area*1e6,71.33);
 for(const b of bars)close(b.diameter*1000,19.1);
 const boundary=4*71.33/(.09*585.47*40/500);
 close(boundary,67.685411340936);
 for(const mm of [70,72,boundary-.001,boundary+.001]){
  const q=kdsJointHoopQuantity({B,H,cover,diameter:tie.diameter,spacing:mm/1000,
   longitudinalDiameter:bars[0].diameter,fck:fc,fy:fyt,area:tie.area});
  equal([q.reductionApplied,q.designTransferAllowed,q.directions.length],[false,false,2]);
  for(const d of q.directions){
   const eq3=.3*mm*585.47*40/500*((675/595)**2-1),eq4=.09*mm*585.47*40/500;
   close(d.equations[0].requiredArea*1e6,eq3);close(d.equations[1].requiredArea*1e6,eq4);
   close(d.requiredArea*1e6,max(eq3,eq4));close(d.providedArea*1e6,142.66);
   equal(d.governingEquation,'4.5-4');equal(d.status,'NG');
   for(const legs of [5,4,2])equal(d.requiredArea<=legs*tie.area,legs===5||(legs===4&&mm<boundary));
  }
 }
}

// A hypothetical reduction of the credited steel area is not permission to
// remove a tie. With no replacement support, even the chord between the
// remaining supports is too long (14 20 50, 4.4.2(3)③).
function supportLoss(m,pairs){
 const lines=[[1,2,3,4,5],[6,7,8,9,10],[1,11,13,15,6],[5,12,14,16,10]];
 const distance=(i,j)=>{
  const a=m.bars[i-1],b=m.bars[j-1];
  return 1000*(Math.hypot(a.y-b.y,a.z-b.z)-(a.diameter+b.diameter)/2);
 };
 equal(pairs,['2:7','3:8','4:9','11:12','13:14','15:16']);
 const lost=[];
 for(const pair of pairs)for(const i of pair.split(':').map(Number)){
  const line=lines.find(a=>a.includes(i)),j=line.indexOf(i);
  assert.ok(j>0&&j<line.length-1);
  const a=line[j-1],b=line[j+1];
  assert.ok(distance(a,i)<150&&distance(i,b)<150);
  const gap=distance(a,b);
  assert.ok(gap>256.53&&gap<256.56);
  lost.push(gap);
 }
 equal(lost.length,12);
 return lost;
}

// KDS 14 20 22 4.3–4.5. Verify the production implementation using N and
// mm. Includes the optional 45-degree torsion reserve even below threshold.
// The two outer legs alone carry the closed torsional flow.
const cross=(r,spacing,legs)=>{
 const d=r.d*1e3,V=r.Ve*1e3,T=Math.abs(r.Tq)*1e6;
 const A=585.47**2,At=T*spacing/(2*.75*.85*A*500);
 // Count only two legs as a hoop. Extra perpendicular CTs require
 // independent qualification, with equal fy, depth and pitch assumed here.
 const b=legs*71.33,hoop=2*71.33*500*d/spacing,crossTies=(legs-2)*71.33*500*d/spacing;
 const Vs=hoop+crossTies,cap=.2*(1-40/250)*40*675*d;
 const limit=Vs>Math.sqrt(40)*675*d/3?d/4:d/2;
 const concrete=Math.hypot(V/(675*d),T*4*585.47/(1.7*A*A))/(.5*Math.sqrt(40));
 const av=V*spacing/(.75*500*d);
 const residual=.75*Math.min(cap,(b-2*At)*500*d/spacing);
 const shear=Math.max(spacing/limit,V/(.75*Math.min(Vs,cap)));
 const ratio=Math.max(shear,concrete,(av+2*At)/b,At/71.33,V/residual);
 const threshold=.75*Math.sqrt(40)/12*675**3/4*Math.sqrt(1-1000*r.N/(675**2*Math.sqrt(40)/3));
 // Only compare nominal stirrup properties. The ordinary member routine
 // also computes Vc, which is deliberately not used in this seismic trial.
 const check=kdsMemberShear({fck:40,fy:500,bw:675,h:675,d,Ag:675**2,Av:b,s:spacing,N:r.N,V:r.Ve});
 const minAv=Math.max(Math.sqrt(40)/16,.35)*675*spacing/500;
 close(check.minAv,minAv);assert.ok(2*71.33>minAv);
 close(check.VsProvided*1000,Vs,.00001);close(check.maxSpacing,limit);
 return {ratio,shear,concrete,At,Vs,limit,residual,threshold,torsion:T/threshold};
};
function measure(m,axis,combo,f,section){
 const d=section.d,plastic=section.sumMpr/m.clear;
 const analysis=abs(axis==='X'?f.Vy:f.Vz);
 const Ve=max(analysis,plastic);
 const r={member:m.id,axis,combo:combo.id,...f,d,Ve,analysis,plastic};
 for(const {mm,legs,tag} of options){
  const t=jointShearTrial(m,axis,combo,f,section,{spacing:mm/1000,legs});
  const k=cross(r,mm,legs);
  close(t.Ve,Ve);close(t.analysis,analysis);close(t.plastic,plastic);
  equal(t.gravityReaction,0);equal(t.torsion.neglectPermitted,true);
  close(t.proposed.Vs*1000,k.Vs,.00001);close(t.proposed.spacingLimit*1000,k.limit);
  close(t.torsion.At*1e6,k.At);close(t.torsion.combined,k.concrete);
  close(t.torsion.residual*1000,k.residual,.00001);close(t.ratio,k.ratio);
  close(t.torsion.limit*1e6,k.threshold,.00001);
  close(t.torsion.ratio,k.torsion);close(t.proposed.ratio,k.shear);
  r[tag]=t.ratio;r[tag+'V']=t.proposed.ratio;
 }
 return r;
}

const model=studyFrame('R35'),sourceHash=frameHash(model),beforeHash=stableHash(model);
equal(sourceHash,RC35_FRAMES.R35);
const frame=frame35(model),solver=transferSolver(frame);
const geometry=effectiveLengths(frame,sections35(model)),probe=sectionProbe();
const columns=Array.from(seismicMembers(model).values()).filter(m=>m.column);
equal(columns.length,18);
const lostSupports=[];
for(const m of columns){
 checkCage(m);
 const d=model.designDetails.reinforcement.find(x=>x.memberId===m.id);
 lostSupports.push(...supportLoss(m,d.crossTieBarPairs));
}
equal(lostSupports.length,216);
console.log('Clear distance lower bounds after support loss (mm)',Math.min(...lostSupports),max(...lostSupports));
const dead=solve35(frame,{model,combo:model.loadCombinations.find(r=>r.id==='D-ONLY')}).first;
const cases=studyCases(model,true),result=[];
equal(cases.length,100);
equal(new Set(cases.map(c=>c.comboId+'/'+c.offset)).size,100);
for(const c of cases){
 equal(c.combo.id,c.comboId);
 const a=solve35(frame,c),s=storyResults(frame,c,geometry,a,dead);
 const sets={direct:a.direct,sway:transfer35(frame,solver,a,s)};
 for(const method of names)for(const m of columns){
  const action=sets[method].end.get(m.id);
  const f={N:-action[0],Vy:max(abs(action[1]),abs(action[7])),Vz:-action[2],Tq:-action[3]};
  close(action[0],-action[6],1e-7);assert.ok(f.N<0);
  close(action[1],-action[7]);close(action[2],-action[8]);close(action[3],-action[9]);
  const sec=probe(m,f.N);
  for(const axis of m.axes)result.push({method,offset:c.offset,...measure(m,axis,c.combo,f,sec[axis])});
 }
}
equal(stableHash(model),beforeHash);
equal(result.length,7200);
const peaks=(rows,suffix='')=>options.map(({tag})=>{
 const values=rows.map(r=>r[tag+suffix]);
 return [Number(max(...values).toFixed(6)),values.filter(v=>v>1).length];
});
const displayed={},pure={};
for(const method of names){
 const rows=result.filter(r=>r.method===method);
 equal(rows.length,3600);
 close(max(...rows.map(r=>r['70x5'])),reference.station.summary[method].trialMax);
 displayed[method]=peaks(rows);
 equal(displayed[method].map(p=>p[1]),[0,8,3600,0,216,3600]);
 pure[method]=peaks(rows,'V');
 equal(pure[method].map(p=>p[1]),[0,0,3600,0,184,3600]);
 for(const m of columns)for(const axis of m.axes){
  const sample=rows.filter(r=>r.member===m.id&&r.axis===axis);
  equal(sample.length,100);
  const counts=['70x4V','70x4','72x4V','72x4'].map(k=>sample.filter(r=>r[k]>1).length);
  equal(counts,['C201','C211'].includes(m.id)?[0,2,46,54]:[0,0,0,0]);
 }
}
console.log('R35 7200 column-axis states, 6 variants',JSON.stringify({displayed,pure}));
const page=readFileSync('reports/rc35/index.html','utf8');
const table=JSON.parse(page.match(/const pitchResults=(\{[^\n]+\});/)[1]);
equal(table,displayed);
equal(JSON.parse(page.match(/const shearOnly=(\{[^\n]+\});/)[1]),pure);
for(const part of ['.09*mm*585.47*40/500','71.33*legs','[70,72]','[5,4,2]','정착','설계 미반영',"shear.value='2'",'legsList.indexOf(+shear.value)','횡구속과 전단 기여는 별개'])assert.ok(page.includes(part),part);

if(mode==='--csv'){
 const title=['해석','기둥','축','72x5_지배조합','편심비','N_kN_압축음수','d_mm','해석전단_kN','소성전단_kN','Ve_kN','동시비틀림_kNm',
  ...options.flatMap(({tag})=>[tag+'_여유차감_최대비',tag+'_여유차감_초과수_100중']),
  ...options.flatMap(({tag})=>[tag+'_전단단독_최대비',tag+'_전단단독_초과수_100중']),'상태'];
 const lines=[title];
 for(const method of names)for(const m of columns)for(const axis of m.axes){
  const rows=result.filter(r=>r.method===method&&r.member===m.id&&r.axis===axis);
  equal(rows.length,100);
  const p=rows.reduce((a,b)=>b['72x5']>a['72x5']?b:a);
  assert.ok(/^[A-Z0-9_.-]+$/.test(p.combo));
  lines.push([method,m.id,axis,p.combo,p.offset,p.N,p.d*1000,p.analysis,p.plastic,p.Ve,p.Tq,
   ...peaks(rows).flat(),...peaks(rows,'V').flat(),'정착 미확인 · 설계 미반영']);
 }
 equal(lines.length,73);
 writeFileSync(out,'\ufeff'+lines.map(a=>a.join(',')+'\r\n').join(''),{flag:'wx'});
}
