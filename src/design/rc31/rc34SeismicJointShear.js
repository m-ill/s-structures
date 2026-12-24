import {stableHash} from '../../core/stableHash.js';
import {resolveSectionRecord} from '../../materials/registry.js';
import {kdsTorsionThreshold} from '../rc/kdsTorsion.js';
import {near,sum,largest,requireJoint} from './rc34SeismicJointSection.js';

// The original layout and the physical clear-span candidate are different
// designs. Only use the latter's nominal cross ties after the local 3-D review.
export function seismicCages(model,details,sourceHash,members) {
 const c=details?.candidate;
 if(!c)return null;
 const cages=new Map(),rebar=new Map(model.designDetails.reinforcement.map(d=>[d.memberId,d]));
 const detailHash=stableHash(model.members.map(m=>[m,resolveSectionRecord(model,m.secId),rebar.get(m.id)]));
 requireJoint(details.sourceHash===sourceHash&&c.sourceHash===sourceHash&&
  c.modelDetailHash===detailHash&&details.modelDetailHash===detailHash&&c.appliedToModel===false&&
  c.schedule?.length===57&&c.shapes&&stableHash([sourceHash,c.schedule,c.shapes])===c.scheduleHash&&
  c.columns?.length===18&&c.faces?.length===42&&c.joints?.length===18,'CAGE_IDENTITY');
 if(c.status!=='OK')return null;
 for(const m of members.values()){
  const row=c.schedule.find(x=>x.id===m.id&&x.kind===(m.column?'column':'beam'));
  const d=rebar.get(m.id);
  requireJoint(row?.status==='OK'&&row.detail?.status==='OK'&&near(row.end-row.start,m.clear)&&
   near(row.count*row.spacing,m.clear)&&row.spacing>0&&row.spacing<=m.tie.spacing+1e-10&&
   near(row.first-row.start,row.spacing/2)&&near(row.end-row.last,row.spacing/2)&&
   stableHash(d.crossTieBarPairs)===stableHash(row.pairs),'CAGE_COVERAGE');
  if(!m.column){
   const faces=c.faces.filter(v=>v.member===m.id);
   requireJoint(faces.length===2&&m.nodes.every(n=>faces.some(f=>f.node===n&&f.status==='OK')),'BEAM_FACE');
   cages.set(m.id,{spacing:row.spacing,legs:2,firstHoop:row.spacing/2});
   continue;
  }
  const col=c.columns.find(v=>v.member===m.id),q=col?.amount;
  requireJoint(col?.status==='OK'&&col.detail?.status==='OK'&&near(col.clear,m.clear)&&
   q?.nominalStatus==='OK'&&near(q.spacing,row.spacing)&&q.directions.length===2&&
   q.directions.every(v=>v.legs===5&&near(v.nominal,v.legs*m.tie.area)&&v.ratio<=1+1e-10)&&
   d.crossTieBarPairs.length===6,'CROSS_TIE_QUANTITY');
  const panels=c.joints.filter(j=>m.nodes.includes(j.node));
  requireJoint(panels.length===(m.nodes[0].startsWith('N0')?1:2)&&panels.every(j=>
   j.status==='OK'&&j.assembly==='OK'&&j.links.some(l=>l.member===m.id&&l.status==='OK'&&
    l.pitch<=.07+1e-10)&&j.amount.spacing<=.07+1e-10)&&row.spacing<=.07+1e-10,'PANEL_INTERFACE');
  // 70 mm envelopes both column zones and the boundary half-pitches.
  cages.set(m.id,{spacing:.07,legs:5,firstHoop:row.spacing/2});
 }
 return cages;
}

// KDS 14 20 22 §§4.3.1, 4.3.2, 4.3.4. Vc is set to zero throughout the
// study, including cases not triggering 14 20 80 §§4.4.4(2), 4.5.5(2).
function resistance(m,axis,d,{spacing,legs},Ve) {
 const bw=axis==='Y'&&m.column?m.H:m.B;
 const Vs=legs*m.tie.area*m.fyt*d/spacing*1000;
 const maxVs=.2*(1-m.fc/250)*m.fc*bw*d*1000;
 const half=Vs>Math.sqrt(m.fc)/3*bw*d*1000;
 const pitch=Math.min(d/2,.6)/(half?2:1);
 const capacity=.75*Math.min(Vs,maxVs);
 const ratio=Math.max(Ve/capacity,spacing/pitch);
 requireJoint([capacity,Ve,spacing,pitch,ratio].every(n=>Number.isFinite(n)&&n>0),'SHEAR_RESISTANCE');
 return {legs,spacing,Vs,maxVs,capacity,ratio,spacingLimit:pitch,spacingRatio:spacing/pitch,
  strengthRatio:Ve/capacity,governing:Ve/capacity>=spacing/pitch?'strength':'spacing'};
}

// KDS 14 20 22 4.4.1 applies to the concurrent elastic torsion. Even when
// it permits neglect, check a separate transverse reserve using 4.5.1–2
// at 45 degrees. Only the closed outer pair carries torsional flow. Never
// count a cross tie as a closed torsion hoop. No minimum/detail waiver is
// issued outside the threshold. A longitudinal redesign would be needed.
function torsionTrial(m,axis,f,d,Ve,steel) {
 const {B,H,fc,fy,fyt,cover,tie}=m,T=Math.abs(f.Tq);
 const check=kdsTorsionThreshold({B,H,fck:fc,lambda:1,N:f.N,T});
 requireJoint(Number.isFinite(check.threshold)&&check.threshold>0,'TORSION_SCOPE');
 const threshold={T,limit:check.threshold,ratio:check.ratio,neglectPermitted:check.status==='OK'};
 if(!steel)return threshold;
 const x=B-2*cover-tie.diameter,y=H-2*cover-tie.diameter;
 requireJoint(x>0&&y>0,'TORSION_CORE');
 const Aoh=x*y,Ao=.85*Aoh,ph=2*(x+y),bw=m.column&&axis==='Y'?H:B;
 const {spacing,legs,maxVs}=steel;
 const At=T*spacing/(2*.75*Ao*fyt*1000);
 const available=legs*tie.area-2*At;
 const residual=.75*Math.min(maxVs,Math.max(0,available)*fyt*1000*d/spacing);
 const combined=Math.hypot(Ve/(bw*d),T*ph/(1.7*Aoh*Aoh))/(.75*2*Math.sqrt(fc)/3*1000);
 const transverse=(Ve*spacing/(.75*fyt*1000*d)+2*At)/(legs*tie.area);
 const demandRatio=Math.max(combined,transverse,At/tie.area);
 const reserveRatio=check.status==='OK'&&residual>0&&At<=tie.area?
  Math.max(demandRatio,Ve/residual):null;
 return {...threshold,At,available,residual,combined,transverse,demandRatio,reserveRatio,
  additionalLongitudinal:At/spacing*ph*fyt/fy,closedLegRatio:At/tie.area};
}

export function jointShearTrial(m,axis,combo,f,section,cage) {
 const gravity=sum(m.loads,l=>l.w*(combo.factors[l.case]??0));
 // Full uniform gravity, identical physical end sections, opposite plastic
 // curvatures. Reversal swaps which support takes the larger absolute shear.
 const q=gravity*m.clear/2,plastic=section.sumMpr/m.clear;
 const analysis=Math.abs(m.column&&axis==='Y'?f.Vz:f.Vy);
 const Ve=Math.max(analysis,plastic+q);
 const perimeter=resistance(m,axis,section.d,m.tie,Ve);
 const proposed=cage?resistance(m,axis,section.d,cage,Ve):null;
 const torsion=torsionTrial(m,axis,f,section.d,Ve,proposed);
 const axial=Math.max(0,-f.N);
 const earthquake=Object.keys(combo.factors).some(id=>/^E[XY]/.test(id));
 const low=axial<=m.axialLimit/2;
 return {combo:combo.id,axis,earthquake,axial,analysis,plastic,gravityReaction:q,Ve,
  section,zeroVcTrigger:earthquake&&plastic>=Ve/2&&(m.column?axial<m.axialLimit/2:low),
  perimeter,proposed,torsion,ratio:proposed&&torsion.reserveRatio!=null?
   Math.max(proposed.ratio,torsion.reserveRatio):null};
}

export function shearSummary(m,axis,cases,cage) {
 const gov=largest(cases,v=>v.ratio??v.perimeter.ratio);
 const peak=largest(cases,v=>v.axial),worst=largest(cases,v=>v.perimeter.ratio);
 const ratio=cases.every(r=>r.ratio!==null)?gov.ratio:null;
 const torsion=largest(cases,v=>v.torsion.ratio);
 const combined=cage?largest(cases,v=>v.torsion.demandRatio):null;
 return {member:m.id,axis,column:m.column,clear:m.clear,cases:cases.length,
  seismicCases:cases.filter(v=>v.earthquake).length,zeroVcTriggers:cases.filter(v=>v.zeroVcTrigger).length,
  overLimit:ratio===null?null:cases.filter(v=>v.ratio>1).length,
  torsionReview:cases.filter(v=>!v.torsion.neglectPermitted).length,
  torsion:{combo:torsion.combo,...torsion.torsion},
  combined:combined?{combo:combined.combo,Ve:combined.Ve,...combined.torsion}:null,
  perimeterMinCapacity:Math.min(...cases.map(v=>v.perimeter.capacity)),
  perimeterMaxPitchRatio:Math.max(...cases.map(v=>v.perimeter.spacingRatio)),
  perimeterOverLimit:cases.filter(v=>v.perimeter.ratio>1).length,
  maxPu:peak.axial,axialLimit:m.axialLimit,overAxialThreshold:peak.axial>m.axialLimit,
  ratio,governing:gov,maxPerimeterRatio:worst.perimeter.ratio,firstHoop:cage?.firstHoop??null,
  status:ratio===null?'NOT_CHECKED':ratio>1?'NG':'OK',methodReviewRequired:true};
}
