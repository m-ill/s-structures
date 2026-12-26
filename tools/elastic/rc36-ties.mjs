import assert from 'node:assert/strict';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {studyFrame,studyOptions,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {trialFrame36,trialOptions36,RC36_HASH,RC36_D13_HASH} from '../../src/design/rc31/rc36Model.js';
import {detailCages} from '../../src/design/rc31/rc34DetailCage.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {kdsMemberShear} from '../../src/design/rc/kdsShear.js';
import {reviewD13Geometry36} from '../../src/design/rc31/rc36TieGeometry.js';
import {auditHooks36} from '../../src/design/rc31/rc36TieHooks.js';
import {nominalTie36} from '../../src/design/rc31/rc36TieShear.js';
import {reviewTies36,trialTies36} from '../../src/design/rc31/rc36Ties.js';

const {abs,min,max,hypot,sqrt}=Math;
const equal=assert.deepStrictEqual;
function close(a,b,eps=1e-7){
 assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<eps,a+' vs '+b);
}

function badInputs(){
 assert.throws(()=>trialTies36({approved:true}),/PROGRESS/);
 for(const x of [null,{},[]])assert.throws(()=>reviewD13Geometry36(x),/OPTIONS/);
 for(const test of [{fck:30},{B:NaN},{H:'815'},{credit:true}]){
  const q=trialOptions36();
  Object.assign(q.beamDimensions.BX10,test);
  assert.throws(()=>reviewD13Geometry36(q),/BEAM_DIMENSIONS/);
 }
 const dimensions=trialOptions36();
 dimensions.fck=35;
 assert.throws(()=>reviewD13Geometry36(dimensions),/OPTIONS/);
 const input={diameterMm:9.53,pitchMm:70,legs:4,dMm:460,veKN:650,puKN:320,tKNm:-3};
 const r=nominalTie36(input);
 close(r.singleVsKN,71.33*500*460/70/1000);
 close(r.hypotheticalCtVsKN,2*r.singleVsKN);
 equal([r.creditedCtVsKN,r.designTransferAllowed],[null,false]);
 for(const [k,v] of Object.entries(input))for(const bad of [null,undefined,NaN,Infinity,String(v)]){
  assert.throws(()=>nominalTie36({...input,[k]:bad}),/SECTION_INPUT/);
 }
 for(const test of [{legs:1},{legs:2.5},{legs:6},{pitchMm:0},{pitchMm:180},{dMm:640},{diameterMm:15.9},
  {puKN:-1},{veKN:-1},{tKNm:1e5}])assert.throws(()=>nominalTie36({...input,...test}),/RC36_TIE_/);
 const model=studyFrame('R35'),m=seismicMembers(model).get('C201');
 const d=model.designDetails.reinforcement.find(v=>v.memberId===m.id);
 const {p}=detailCages()(d,{B:m.B,H:m.H,length:m.clear,count:32,offsets:[-.018,-.017,-.019,.0195,.0195,.0195]});
 const proof=auditHooks36(d,p);
 equal(proof.phases.flat().length,12);
 for(const k of [0,1,2,3,4,5]){
  for(const phase of [0,1]){
   const i=k+phase*6;
   for(const damage of [t=>t.tails[0]-=.001,t=>t.insideRadius-=.001,t=>t.hookAngles.reverse(),
    t=>t.hookSide=t.hookSide==='left'?'right':'left',t=>t.path.primitives[1].center[1]+=.001,
    t=>t.path.primitives[4].end[2]+=.001,t=>t.points[1][0]+=.001,t=>t.bars.reverse(),
    t=>t.distribution.first+=.01,t=>t.planeOffset=NaN,t=>t.sourceIndexOffset=1-phase]){
    const pieces=p.crossTies.pieces.slice();
    pieces[i]=structuredClone(pieces[i]);damage(pieces[i]);
    assert.throws(()=>auditHooks36(d,{...p,crossTies:{pieces}}),/RC36_TIE_/);
   }
   const pieces=p.crossTies.pieces.filter((_,j)=>j!==i);
   assert.throws(()=>auditHooks36(d,{...p,crossTies:{pieces}}),/COUNT/);
  }
  const loss=proof.omissions[k];
  equal([loss.axis,loss.support,loss.samePitch,loss.designTransferAllowed],[k<3?'X':'Y','NG',false,false]);
  assert.ok(loss.unsupported.every(b=>b.gapMm>256.53&&b.gapMm<256.56));
 }
}

function checkZone(row,g){
 const db=g.diameterMm,area=db>10?126.7:71.33;
 equal([row.firstPhase,row.lastPhase],[0,1]);
 assert.ok(row.count%2===0&&row.hookContacts===12*row.count&&row.supportedClearMm<150);
 assert.ok(row.endClearMm>0&&row.interLevelMm>0&&row.layerGapMm>0);
 close(row.straightClearMm,row.minPitchMm-db);
 assert.ok(row.firstMm<=row.minPitchMm/2+1e-8&&row.lastEdgeMm<=row.minPitchMm/2+1e-8);
 const q=row.confinement;
 equal([q.governing,q.qualified],['4.5-4',false]);
 const eq3=.30*(595-db)*row.pitchMm*40/500*((675/595)**2-1);
 const eq4=.09*(595-db)*row.pitchMm*40/500;
 close(q.requiredMm2,max(eq3,eq4));close(q.closedMm2,2*area);
 close(q.conditionalMm2,5*area);close(q.spacingLimitMm,114.6);
 assert.ok(q.hxMm<=350&&q.conditionalRatio<=1);
 for(const v of q.scenarios){
  equal(v.qualified,false);
  close(v.areaMm2,(2+v.crossTieLegs)*area);
  close(v.limitMm,min(114.6,v.areaMm2*row.pitchMm/eq4));
  close(v.ratio,eq4/v.areaMm2);equal(v.areaStatus,v.ratio>1?'NG':'OK');
 }
}

function layout(g,trial){
 equal([g.status,g.geometryStatus,g.appliedToModel,g.designTransferAllowed,g.fabricationApproved],
  ['REVIEW_REQUIRED','OK',false,false,false]);
 equal([g.columns.length,g.panels.length,g.interfaces.length],[18,18,30]);
 equal(g.hookContacts,12*g.levels);
 for(const t of g.hooks.phases.flat()){
  equal([t.creditedShearLegs,t.shearQualification],[0,'NOT_ESTABLISHED']);
  equal(t.ends.map(e=>e.angle),t.phase?[90,135]:[135,90]);
  for(const e of t.ends){
   close(e.insideRadiusMm,g.diameterMm*2);
   close(e.tailMm,max(e.angle===135?75:0,6*g.diameterMm));
   close(e.edgeMm,40);
   assert.ok(e.contactFraction>=-1e-8&&e.contactFraction<=1+1e-8);
  }
 }
 for(const c of g.columns)checkZone(c,g);
 for(const v of g.interfaces){
  equal([v.lowPhase,v.highPhase],[1,0]);
  assert.ok(v.alternating&&v.gapMm>0&&v.confinement.conditionalRatio<1);
  assert.ok(v.pitchMm<=g.columns.find(c=>c.id===v.member).shearPitchMm+1e-8);
 }
 for(const p of g.panels){
  checkZone(p,g);
  equal([p.levelsMm.length,p.pairs,p.reductionApplied,p.anchorage],[12,1848,false,'OK']);
  close(p.pitchMm,max(...p.levelsMm.slice(1).map((z,k)=>z-p.levelsMm[k])));
  assert.ok(p.witness.lowerMm>0&&p.witness.lowerMm<=p.witness.upperMm+1e-8);
  assert.ok(p.longitudinalClearMm>=p.requiredLongitudinalMm);
  if(g.id!=='D13')continue;
  const q=p.obstruction;
  assert.ok(q.obstructed&&p.minimumClosedLevels>p.count);
  let low=q.fromMm;
  for(const w of q.witnesses){
   assert.ok(low>=w.fromMm&&low<=w.toMm);
   for(const x of [w.fromMm,w.toMm])close(hypot(x-w.centerMm,w.horizontalMm)-w.radiusMm,-.1);
   low=w.toMm;
  }
  assert.ok(low>=q.toMm&&p.confinement.minimumLegs===3);
 }
 equal(g.panels.filter(p=>p.independentPlane).length,3);
 equal(g.panels.reduce((s,p)=>s+p.pairs,0),33264);
 equal(g.aggregate.crossingAndPlacement,'NOT_CHECKED');
 equal(g.aggregate.parallelScreen,g.id==='dense'?'NG':'OK');
 if(g.id==='D13'){
  equal(g.levels,1008);close(g.massKg,7323.8593364,.0001);
  close(g.minGapMm,trial?2.80170768:3.43202081);
  close(g.offsetsMm[0],trial?15.6:16.2);close(g.aggregate.parallelLowerMm,27.14932011);
  const p=g.panelConfinement;
  close(p.closedLimitMm,60.44039918);equal(p.secondPlaneBlocked,18);
  equal(p.scenarios.map(v=>[v.crossTieLegs,v.panelNG,v.axisNG]),[[0,18,36],[1,0,0],[3,0,0]]);
  close(g.aggregate.allParallelLowerMm,26.69537274);
  assert.ok(g.columns.every(c=>c.confinement.closedRatio<1));
  assert.ok(g.tolerance[0].unintendedGapLowerMm>0&&g.tolerance[1].unintendedGapLowerMm<0);
  assert.ok(g.tolerance[0].parallelLowerMm<g.aggregate.requiredMm);
 }
}

function forces(r,trial){
 const model=trial?trialFrame36():studyFrame('R35');
 const d13=trial?trialFrame36(13):createRc31Model({...studyOptions('R35'),columnHoop:13,closureSeparation:.016});
 const members=seismicMembers(model),probe=sectionProbe(),seen=new Map();
 for(const v of r.variants){
  const rows=r.columns.filter(c=>c.variant===v.id);
  equal([v.checks,v.designTransferAllowed,v.zeroVcTriggers,v.overAxialThreshold],[7200,false,4320,0]);
  equal(new Set(rows.map(c=>[c.method,c.member,c.axis].join('/'))).size,72);
  equal(rows.length,72);close(max(...rows.map(t=>t.maxReserve)),v.maxReserve);
  assert.ok(v.maxTorsion<1&&v.maxPuKN<1822.5);
  for(const method of ['direct','sway']){
   const m=v.byMethod[method],set=rows.filter(c=>c.method===method);
   equal([m.checks,m.shearNG,m.reserveNG],[3600,v.shearNG/2,v.reserveNG/2]);
   for(const k of ['shearNG','reserveNG'])equal(set.reduce((a,c)=>a+c[k],0),m[k]);
   for(const member of ['C201','C211'])for(const axis of ['X','Y']){
    const c=set.find(t=>t.member===member&&t.axis===axis);
    equal(c.checks,100);
    if(v.id==='70x4')equal([c.shearNG,c.reserveNG],[0,2]);
    if(v.id==='72x4')equal([c.shearNG,c.reserveNG],[46,54]);
    if(v.id==='D13+5')equal([c.shearNG,c.reserveNG],[0,4]);
    if(!['D13','70x4'].includes(v.id))continue;
    const row=c.governing,base=members.get(member);
    const d=d13.designDetails.reinforcement.find(v=>v.memberId===member);
    const col=v.id==='D13'?{...base,bars:d.bars,tie:d.stirrups}:base;
    const key=[v.id,member,row.puKN].join('/');
    if(!seen.has(key))seen.set(key,probe(col,-row.puKN));
    const sec=seen.get(key)[axis];
    close(row.dMm,sec.d*1000);close(row.mprPositiveKNm,sec.positive.probable);
    close(row.mprNegativeKNm,sec.negative.probable);close(row.veKN,max(row.analysisKN,sec.sumMpr/col.clear));
   }
  }
  for(const c of rows){
   const w=c.governing;
   equal([w.method,w.member,w.axis,w.legs,w.creditedCtVsKN],[c.method,c.member,c.axis,v.legs,null]);
   assert.ok(w.combo&&[-.05,0,.05].includes(w.offset)&&w.basis==='plastic');
   close(w.veKN,(w.mprPositiveKNm+w.mprNegativeKNm)*1000/w.clearMm);
   close(w.vsKN,w.closedVsKN+w.hypotheticalCtVsKN);
   close(w.singleVsKN,w.closedVsKN/2);
   close(w.remainingKN,.75*min(w.capKN,(w.areaMm2-2*w.reserveAtMm2)*500*w.dMm/w.pitchMm/1000));
   const check=kdsMemberShear({fck:40,fy:500,bw:675,h:675,d:w.dMm,Ag:675**2,
    Av:w.areaMm2,s:w.pitchMm,N:-w.puKN,V:w.veKN});
   close(check.VsProvided,w.vsKN);close(check.minAv,w.minimumAvMm2);
   close(check.maxSpacing,w.spacingLimitMm);close(w.reserve,c.maxReserve);
  }
 }
 const get=id=>r.variants.find(v=>v.id===id);
 const d=get('D13');
 equal([d.shearNG,d.reserveNG,d.legs,d.governing.member,d.governing.axis],[0,0,2,'C201','Y']);
 close(d.maxShear,trial?.913556619:.913804315);
 close(d.maxReserve,trial?.920681401:.920851802);
 equal([get('D13+2').reserveNG,get('D13+5').shearNG,get('D13+5').reserveNG],[0,0,32]);
 if(!trial){
  const expected=[[0,0],[0,16],[4800,4800],[7200,7200],[0,0],[368,432],[4800,4832],[7200,7200]];
  equal(r.variants.slice(0,8).map(v=>[v.shearNG,v.reserveNG]),expected);
  close(get('70x4').confinement.limitIfSameLegsMm,67.68541134);
  close(get('70x4').maxReserve,1.00038126);close(get('72x5').maxReserve,.82316849);
  for(const id of ['uniform','nonuniform']){
   equal([get(id).reserveNG,get(id+'x2').shearNG],[0,7200]);
  }
  equal(get('dense').reserveNG,0);
 }
}

function run(trial){
 let last=0;
 const r=(trial?trialTies36:reviewTies36)((i,total,label,offset)=>{
  assert.ok(i>=last&&i<=total&&label&&Number.isFinite(offset));last=i;
 });
 equal(last,trial?101:104);
 equal([r.schema,r.status,r.designTransferAllowed,r.appliedToModel,r.fabricationApproved,r.engineeringQualification],
  ['rc36-ties-v1','REVIEW_REQUIRED',false,false,false,'NOT_ESTABLISHED']);
 equal(r.sourceHash,trial?RC36_HASH:RC35_FRAMES.R35);
 if(trial)equal(r.d13SourceHash,RC36_D13_HASH);
 equal([r.source.seismicGradeVerified,r.source.materialTestsVerified,r.source.originalDetailQualified],[false,false,false]);
 equal([r.summary.columnChecks,r.summary.verifiedShearCrossTies,r.summary.selected],[7200,0,null]);
 equal([r.geometry.length,r.variants.length],trial?[1,3]:[4,16]);
 close(r.changes.maxMainShiftMm,7.10931742);close(r.changes.beamShorteningMm,3.17);
 for(const g of r.geometry)layout(g,trial);
 if(!trial){
  const [u,n,d]=r.geometry;
  close(u.minGapMm,.53297872);close(n.minGapMm,2.15290374);close(n.minBeamGapMm,2.22007982);
  close(d.minGapMm,1.61898885);close(d.aggregate.straightClearMm,24.2590625);
  equal([r.rejected[0].id,r.rejected[0].member,r.rejected[0].status],['D16','C201','NG']);
  assert.ok(r.rejected[0].upperGapMm< -7.8);
 }
 forces(r,trial);
 return r;
}

const [cmd,format,...extra]=process.argv.slice(2);
assert.ok(!extra.length&&['--check','--trial','--baseline'].includes(cmd)&&
 (format===undefined||format==='--json'),'rc36-ties.mjs --check | --trial | --baseline [--json]');
badInputs();
const records=(cmd==='--check'?[true,false]:[cmd==='--trial']).map(run);
if(format==='--json')console.log(JSON.stringify(records));
else for(const r of records){
 console.log(r.frame,r.sourceHash,r.status);
 for(const g of r.geometry)console.log(g.id,'levels',g.levels,'gap mm',g.minGapMm.toFixed(5),
  'parallel screen',g.aggregate.parallelScreen,'panels NG (0/1/3 CT)',g.panelConfinement.scenarios.map(s=>s.panelNG).join('/'));
 for(const v of r.variants)console.log(v.id,v.checks,'shear/reserve over limit',v.shearNG,v.reserveNG,
  'peak ratios',v.maxShear.toFixed(7),v.maxReserve.toFixed(7),v.governing.member,v.governing.axis);
}
