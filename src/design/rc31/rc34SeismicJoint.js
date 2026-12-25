import {frameHash} from './analysis.js';
import {getKcscRuleSources} from '../../metadata/kcscRuleSources.js';
import {stableHash} from '../../core/stableHash.js';
import {largest,near,requireJoint,sectionProbe,seismicMembers,sum} from './rc34SeismicJointSection.js';
import {jointShearTrial,seismicCages,shearSummary} from './rc34SeismicJointShear.js';
import {jointAnchorageEvidence,seismicEvidence} from './rc34SeismicJointAnchorage.js';

function memberChecks(model,run,sections,cages) {
 const responses=new Map(run.responses.map(r=>[r.id,r]));
 const loads=model.loadCombinations.filter(c=>c.type==='strength');
 const analyses=loads.map(combo=>{
  const r=responses.get(combo.id);
  const forces=new Map(r?.forces?.map(f=>[f.id,f]));
  requireJoint(r?.mesh?.converged===true&&/^[a-f0-9]{64}$/.test(r.profileHash)&&
   r.profileHash===run.responses[0].profileHash&&
   r.forces.length===39&&forces.size===39,'RESPONSE_COVERAGE');
  return {combo,forces};
 });
 requireJoint(loads.length===18&&responses.size===21&&run.responses.length===21&&
  model.loadCombinations.every(c=>responses.has(c.id)),'COMBINATION_COVERAGE');
 const probe=sectionProbe(),members=[],lookup=new Map();
 for(const m of sections.values()){
  const values=analyses.map(({combo,forces})=>{
   const f=forces.get(m.id);
   requireJoint(f&&[f.N,f.Vy,f.Vz,f.Tq].every(Number.isFinite)&&
    (m.column?f.N<0:Math.abs(f.N)<1e-8),'MEMBER_ACTION');
   const sec=probe(m,m.column?f.N:0);
   return {combo,f,sec};
  });
  for(const axis of m.axes){
   const cage=cages?.get(m.id);
   const cases=values.map(({combo,f,sec})=>jointShearTrial(m,axis,combo,f,sec[axis],cage));
   const row=shearSummary(m,axis,cases,cage);
   requireJoint(row.seismicCases===8,'SEISMIC_COMPONENTS');
   members.push(row);
   lookup.set(m.id+'|'+axis,{cases,row});
  }
 }
 return {members,lookup};
}

// KDS 14 20 80 4.5.2, 4.6.1 and 4.6.3. Minimum column design strengths
// versus maximum beam design strengths (both signs), by concurrent Pu.
// Retain the strength comparison below the axial applicability threshold.
// A non-passing sufficient bound alone cannot settle the signed equilibrium.
function plane(j,axis,columns,beams,lookup) {
 const get=m=>lookup.get(m.id+'|'+axis);
 const checks=get(columns[0]).cases.map(({combo},i)=>{
  const at=m=>get(m).cases[i];
  const column=sum(columns,m=>at(m).section.minDesign);
  const beam=sum(beams,m=>at(m).section.maxDesign);
  const applicable=columns.some(m=>at(m).axial>m.axialLimit);
  return {combo,column,beam,applicable,ratio:1.2*beam/column};
 });
 const relation=largest(checks,r=>r.ratio);
 const h=j.jointDepth,b=j.jointWidth;
 // The centred orthogonal frame has square columns, and no framing beam
 // covers 3/4 of a face. No panel confinement enhancement is taken.
 const width=Math.min(b,...beams.map(v=>v.B+h)),area=width*h;
 const capacity=.75*Math.sqrt(columns[0].fc)*area*1000;
 const steel=beams.map(m=>{
  const sec=get(m).cases[0].section;
  const tensionArea=Math.max(sec.negative.tensionArea,sec.positive.tensionArea);
  const allArea=sum(m.bars,t=>t.area);
  return {member:m.id,tensionArea,allArea,force:1.25*m.fy*tensionArea*1000,
   allForce:1.25*m.fy*allArea*1000};
 });
 // Mid-depth side bars can develop tension. Give no credit for subtracting
 // column shear. Also retain an adverse column-shear sign sensitivity.
 const force=sum(steel,v=>v.force),allForce=sum(steel,v=>v.allForce);
 const adjacent=Math.max(...columns.flatMap(m=>get(m).cases.map(r=>r.Ve)));
 const envelope=allForce+adjacent;
 const panel={steel,force,allForce,adjacent,envelope,width,area,capacity,phi:.75,
  coefficient:1,ratio:envelope/capacity,allBarsRatio:allForce/capacity,
  tensionPlusShearRatio:(force+adjacent)/capacity};
 const ratio=Math.max(relation.ratio,panel.ratio);
 requireJoint([ratio,panel.ratio,relation.ratio].every(v=>v>0&&Number.isFinite(v)),'JOINT_RESULT');
 return {node:j.nodeId,axis,relation,panel,ratio,axialThresholdCases:checks.filter(r=>r.applicable).length,
  cases:checks.length,status:ratio>1?'NOT_CHECKED':'OK',methodReviewRequired:true};
}

function jointChecks(model,sections,lookup) {
 const result=[];
 for(const j of model.designDetails.connections){
  const attachments=[...sections.values()].filter(m=>m.nodes.includes(j.nodeId));
  const columns=attachments.filter(m=>m.column),beams=attachments.filter(m=>!m.column);
  requireJoint(j.memberIds.length===attachments.length&&attachments.every(m=>j.memberIds.includes(m.id))&&
   columns.length>=1&&columns.length<=2&&columns.every(m=>near(m.B,j.jointWidth)&&near(m.H,j.jointDepth))&&
   beams.every(m=>m.B<.75*j.jointWidth)&&near(j.jointPanelHeight,Math.max(...beams.map(m=>m.H))),'PANEL_GEOMETRY');
  for(const axis of ['X','Y']){
   const group=beams.filter(m=>m.axis===axis);
   requireJoint(group.length>=1&&group.length<=2,'FRAME_PLANE');
   result.push(plane(j,axis,columns,group,lookup));
  }
 }
 return result;
}

// Also used on one concurrent RC35 load case at a time.
export {jointChecks as rc34JointBounds};

function totals(members,joints,anchorage) {
 const beams=members.filter(v=>!v.column),columns=members.filter(v=>v.column);
 const worst=rows=>{
  const r=largest(rows,v=>v.ratio??v.maxPerimeterRatio);
  const p=r.governing.proposed,t=r.governing.torsion;
  const control=!p||r.ratio==null?null:t.reserveRatio>p.ratio+1e-12?'combined':p.governing;
  return {member:r.member,axis:r.axis,combo:r.governing.combo,ratio:r.ratio,Ve:r.governing.Ve,
   capacity:p?.capacity??null,governing:control,strengthRatio:p?.strengthRatio??null,
   spacingRatio:p?.spacingRatio??null,residual:t.residual??null,reserveRatio:t.reserveRatio??null};
 };
 const peak=field=>{
  const v=largest(joints,j=>j[field].ratio);
  return {node:v.node,axis:v.axis,ratio:v[field].ratio};
 };
 const torsion=largest(members,m=>m.torsion.ratio);
 const combined=members.every(m=>m.combined)?largest(members,m=>m.combined.demandRatio):null;
 const ng=members.filter(v=>v.status==='NG').length+Number(anchorage.status==='NG');
 const unresolved=[...members,...joints].filter(v=>v.status==='NOT_CHECKED').length;
 return {status:ng?'NG':unresolved?'NOT_CHECKED':'OK',ng,unresolved,
  beamAxes:beams.length,columnAxes:columns.length,panels:joints.length,
  memberCases:sum(members,r=>r.cases),earthquakeCases:sum(members,r=>r.seismicCases),
  panelCases:sum(joints,r=>r.cases),thresholdCases:sum(joints,r=>r.axialThresholdCases),
  perimeterExceeded:sum(members,r=>r.perimeterOverLimit),
  candidateExceeded:members.some(r=>r.overLimit===null)?null:sum(members,r=>r.overLimit),
  torsionReview:sum(members,r=>r.torsionReview),
  torsion:{member:torsion.member,axis:torsion.axis,...torsion.torsion},
  combined:combined?{member:combined.member,axis:combined.axis,...combined.combined}:null,
  maximumPu:Math.max(...columns.map(r=>r.maxPu)),axialLimit:Math.min(...columns.map(r=>r.axialLimit)),
  beam:worst(beams),column:worst(columns),columnBeam:peak('relation'),panel:peak('panel'),
  beamX:worst(beams.filter(m=>m.axis==='X')),beamY:worst(beams.filter(m=>m.axis==='Y')),
  anchorage,
  tensionPlusShearMax:Math.max(...joints.map(v=>v.panel.tensionPlusShearRatio)),
  allBarsMax:Math.max(...joints.map(v=>v.panel.allBarsRatio))};
}

export function rc34SeismicJoint(model,run,detailReview) {
 const sourceHash=frameHash(model);
 requireJoint(run?.sourceHash===sourceHash&&Array.isArray(run.responses),'INPUT_HASH');
 const sections=seismicMembers(model),cages=seismicCages(model,detailReview,sourceHash,sections);
 const {members,lookup}=memberChecks(model,run,sections,cages);
 const joints=jointChecks(model,sections,lookup),anchorage=jointAnchorageEvidence(model,sections);
 const summary=totals(members,joints,anchorage);
 requireJoint(members.length===57&&joints.length===36&&sourceHash===frameHash(model),'SCOPE');
 return {version:'rc34-kds-special-frame-trial-v1',sourceHash,
  responseHash:stableHash(run.responses),scheduleHash:cages?detailReview.candidate.scheduleHash:null,
  members,joints,summary,evidence:seismicEvidence(cages,summary),
  methodReviewRequired:true,designTransferAllowed:false,appliedToModel:false,
  status:'NOT_CHECKED',units:{length:'m',force:'kN',moment:'kN.m',stress:'MPa',area:'m2'},
  references:getKcscRuleSources(['142080','142020','142022','142010','142052']),
  clauses:['142080 1.5, 4.1.5, 4.4.4, 4.5.1, 4.5.2, 4.5.5, 4.6.1, 4.6.3–4.6.4','142052 4.1.3',
   '142020 4.1.1, 4.1.2','142022 4.3.1–4.3.4, 4.4.1, 4.5.1–4.5.2','142010 4.2.3(2)'],
  limitations:['Conditional numerical comparison on the synthetic rectangular frame only',
   'Slab participation, signed joint equilibrium and actual seismic steel certification pending',
   'Elastic torsion threshold and transverse reserve sensitivity only. No torsion detailing or capacity-level torque qualification',
   'Candidate cage qualification, fabrication and independent approval pending']};
}
