import {unsupportedInteriorContact} from './changesCage.js';
import {resolveMaterialRecord,resolveSectionRecord} from '../../materials/registry.js';
import {validDemand} from '../engine/sectionScreen.js';
import {total,quantities} from '../engine/score.js';
import {latestDetails} from '../evaluation/practicalEvaluation.js';
import {evaluateProvidedMember} from '../rc/providedMember.js';
import {evaluateProvidedKdsDetailing} from '../rc/kdsDetailing.js';
import {evaluateProvidedKdsShear} from '../rc/kdsShear.js';
import {kdsBarSpacing} from '../rc/kdsSpacing.js';
import {withSpecialFrameConfinement} from '../rc/specialFrameConfinement.js';
import {stirrupDistribution} from '../rc/stirrupDistribution.js';
import {reinforcementRegionsAt} from '../rc/reinforcementRegions.js';
import {byMember,coordinates,requireChange} from './changesInput.js';

const strength='rc-section-strength',ratio='rc-reinforcement-ratio',spacing='rc-spacing';
const shear=['rc-shear-y','rc-shear-z'];
const evaluated=r=>['OK','NG'].includes(r.status)&&!r.incomplete;
const active=r=>r.status!=='N_A';
const specialFace=r=>r.checkId==='rc-confinement'&&
  (r.specialFrame?.checks??r.special??[]).some(c=>c.id==='beam-minimum-face-steel'&&c.status==='NG');
export const actionable=r=>r.status==='NG'&&([strength,ratio,spacing,...shear].includes(r.checkId)||specialFace(r));

function validateDemand(row,t,length,details) {
  const d=row.concurrentDemand;
  const zones=validDemand(d,length)?reinforcementRegionsAt(details,d.x/length,d.side):[];
  const at=zones[0];
  requireChange(evaluated(row)&&d?.memberId===t.memberId&&d?.comboId===row.comboId&&
    d.signConvention==='solver-native'&&zones.length===1&&
    (row.detailId==null&&row.detailVersion==null||row.detailId===at.id&&row.detailVersion===at.version),
    'PROJECT_CURRENT_SECTION_DEMAND_REQUIRED',t.memberId);
  return d;
}

// The recorded force vectors are retained at their own cut and side. These
// are ordering controls only. The accepted model still needs a fresh analysis
// and all practical checks, including every station and connected component.
export function controlInputs(model,records,targets,links,ids) {
  const details=latestDetails(model,'reinforcement');
  const strengthIds=model.loadCombinations.filter(c=>c.enabled!==false&&c.type==='strength').map(c=>c.id);
  return ids.map(id=>{
    const rows=(records.get(id)??[]).filter(active);
    const t=targets.get(id),length=links.axes.get(id).L;
    const zones=byMember(details,id),select=checkId=>rows.filter(r=>r.checkId===checkId);
    const source=select(strength);
    requireChange(strengthIds.length&&source.length===strengthIds.length&&strengthIds.every(comboId=>
      source.some(r=>r.comboId===comboId)),'PROJECT_STRENGTH_COVERAGE_REQUIRED',id);
    const tuple=r=>validateDemand(r,t,length,zones);
    const demands=source.map(tuple);
    const min=select(ratio),useMin=min.some(evaluated);
    // Recheck both bending directions actually observed on this member. A
    // single minimum-steel governing row often hides the opposite face.
    const minDemands=min.filter(r=>evaluated(r)&&r.concurrentDemand).map(tuple);
    minDemands.push(...demands);
    if(t.role==='beam')for(const row of rows) {
      const d=row.concurrentDemand;
      if(d&&evaluated(row)&&[...shear,'rc-torsion'].includes(row.checkId)&&
        Math.abs(d.N)<=1e-8&&Math.abs(d.My)<=1e-8&&Math.abs(d.Mz)>1e-10)
        minDemands.push(tuple(row));
    }
    const shears=shear.flatMap(select);
    const shearDemands=shears.filter(r=>r.concurrentDemand&&evaluated(r)).map(tuple);
    requireChange(!shears.some(r=>r.status==='NG'&&(!evaluated(r)||!r.concurrentDemand)),
      'PROJECT_CURRENT_SHEAR_DEMAND_REQUIRED',id);
    const failed=source.filter(r=>r.status==='NG');
    const reference=(failed.length?failed:source).reduce((a,b)=>(b.ratio??-1)>(a.ratio??-1)?b:a);
    return {id,length,demands,minDemands,
      shearDemands,useMin,reference:{memberId:id,comboId:reference.comboId,x:reference.concurrentDemand.x,
        side:reference.concurrentDemand.side??'point',status:reference.status,ratio:reference.ratio??null}};
  });
}

// Straight bar runs and concrete volume for comparing the same members.
// Deliberately exclude fabrication, hooks, transverse steel and lap extras.
// The price function and units are shared with the section search.
export function estimate(model,targets,inputs) {
  const details=latestDetails(model,'reinforcement');
  return total(inputs.map(({id,length})=>{
    const {B,H}=targets.get(id);
    let steelKg=0;
    for(const d of byMember(details,id)) {
      const rho=resolveMaterialRecord(model,d.barMaterialId)?.elastic?.rho;
      for(const b of d.bars) {
        const unitMass=b.unitMassKgPerM??b.area*rho*1000;
        requireChange(Number.isFinite(unitMass)&&unitMass>0,'DESIGN_QUANTITY_UNKNOWN',id);
        steelKg+=unitMass*length*(d.end-d.start);
      }
    }
    return quantities({id,material:'rc'},{concreteM3:B*H*length/1e6,steelKg});
  }));
}

export function screenControls(model,targets,inputs,{completeOnly=false}={}) {
  const rows=latestDetails(model,'reinforcement');
  const result=[];
  for(const {id,length,demands,minDemands,shearDemands,useMin} of inputs) {
    const t=targets.get(id),details=byMember(rows,id),member=model.members.find(m=>m.id===id);
    const add=(checkId,test)=>{
      requireChange(test&&evaluated(test),'PROJECT_CANDIDATE_EVIDENCE_REQUIRED',id,checkId);
      result.push({memberId:id,checkId,status:test.status,ratio:Number.isFinite(test.ratio)?test.ratio:null});
    };
    for(const d of details)add(spacing,kdsBarSpacing({...coordinates(t),role:d.memberRole,aggregate:d.aggregateMaxSize,
      bars:d.bars,barLayerGroups:d.barLayerGroups}));
    if(completeOnly&&result.some(r=>r.status!=='OK'))return null;
    if(t.role==='beam') {
      requireChange(!details.some(d=>unsupportedInteriorContact(d,t)),'PROJECT_HOOP_FACE_REVIEW',id);
      const section=resolveSectionRecord(model,member.secId);
      const prepared={reinforcement:Object.fromEntries(details.map(d=>[d.id+'@'+d.version,
        {stirrupDistribution:stirrupDistribution(d,length*(d.end-d.start))}]))};
      const extra=withSpecialFrameConfinement(model,member,details,section,length,demands,prepared,{});
      if(extra.specialFrame)add('rc-confinement',extra.specialFrame);
    }
    if(completeOnly&&result.some(r=>r.status!=='OK'))return null;
    if(useMin)add(ratio,evaluateProvidedKdsDetailing(model,member,details,minDemands)[ratio]);
    if(shearDemands.length) {
      const provided=evaluateProvidedKdsShear(model,member,details,shearDemands);
      for(const key of shear)add(key,provided[key]);
    }
    if(completeOnly&&result.some(r=>r.status!=='OK'))return null;
    add(strength,evaluateProvidedMember(model,member,details,demands)[strength]);
  }
  return result;
}
