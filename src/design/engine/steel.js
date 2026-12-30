// Service-combination allowable stresses and a separate KDS torque check.
// Never feed factored forces to the allowable-stress adapter.
import {SECTIONS_CATALOG,materialOf,sectionOf} from '../../core/catalogs.js';
import {resolveSectionRecord} from '../../materials/registry.js';
import {checkSteelMember} from '../steel.js';
import {requireInput} from './input.js';
import {reviewSteelTorsion} from './steelTorsionReview.js';

export function steelShape(model, member, sectionId) {
  const raw=resolveSectionRecord(model,sectionId);
  requireInput(raw?.shape===member.shape,'DESIGN_STEEL_SHAPE',sectionId);
  const section=sectionOf(model,sectionId);
  requireInput(section.params,'DESIGN_STEEL_SECTION_INVALID',sectionId);
  const {B,H,D,t,tw,tf}=section.params;
  const info={sectionId,b:B??D,h:H??D,tw:tw??t,tf:tf??t,area:section.A};
  requireInput([info.b,info.h,info.tw,info.tf,section.A,member.density].every(x=>Number.isFinite(x)&&x>0),
    'DESIGN_STEEL_SECTION_INVALID',sectionId);
  return info;
}

export function steelChoices(model,spec,explicit) {
  const ids=explicit??[...new Set([spec.sectionId,...SECTIONS_CATALOG.filter(s=>s.type===spec.shape).map(s=>s.id)])];
  const rows=ids.filter(id=>{
    const record=resolveSectionRecord(model,id);
    requireInput(record&&['H','BOX','PIPE'].includes(record.shape),'DESIGN_STEEL_SECTION_INVALID',id);
    return record.shape===spec.shape;
  }).map(id=>steelShape(model,spec,id));
  requireInput(rows.length,'DESIGN_STEEL_SHAPE',spec.shape);
  return rows;
}

export const steelQuantity=spec=>({steelKg:spec.area*spec.length*spec.density*1000,concreteM3:0});

export function evaluateSteel(model,spec,rows,onForce,allRows=rows) {
  const {id,sectionId,materialId,length:L}=spec;
  const member=model.members.find(m=>m.id===id);
  const section=sectionOf(model,sectionId), material=materialOf(model,materialId);
  const results=new Map(), problems=new Map();
  const record=(key,status,ratio,demand,capacity,unit,at,reason=null,torsion=null,failedLimits=null)=>{
    const check={id:key,status,ratio,demand,capacity,unit,at,reason,...(torsion?{torsion}:{})};
    if(failedLimits?.length)check.failedLimits=failedLimits;
    if(status!=='NOT_CHECKED'&&Number.isFinite(ratio))onForce?.(ratio,at,key,failedLimits);
    const prev=results.get(key);
    const severity={NG:3,NOT_CHECKED:2,OK:1};
    if(!prev||severity[status]>severity[prev.status]||
      (status===prev.status&&(ratio??demand)>(prev.ratio??prev.demand))) results.set(key,check);
    if(status!=='OK'){
      const part=JSON.stringify([key,at?.comboId,status]);
      if(!problems.has(part)||problems.get(part).ratio<ratio)
        problems.set(part,{id:key,status,ratio,reason,comboId:at?.comboId??null,x:at?.x??null});
    }
  };
  const service=rows.filter(d=>!d.comboType||d.comboType==='service');
  if(!service.length) record('steel-service','NOT_CHECKED',null,null,null,'',null,'SERVICE_COMBINATION_REQUIRED');
  for(const d of service) {
    const demand={L,ax:{x:[0,0,spec.kind==='column'?1:0]},Nmax:Math.abs(d.N),
      Vymax:Math.abs(d.Vy),Vzmax:Math.abs(d.Vz),Mymax:Math.abs(d.My),Mzmax:Math.abs(d.Mz)};
    const r=checkSteelMember(member,demand,section,material,model.designParams);
    for(const c of r.checks) {
      if(c.id==='steel-deflection') continue; // Recovered separately after the full solve.
      const unit=c.id.includes('flexure')||c.id==='steel-ltb-mcr'?'kN·m':
        ['steel-axial','steel-shear-y','steel-shear-z'].includes(c.id)?'kN':'–';
      const bad=![c.ratio,c.demand,c.capacity].every(Number.isFinite)||c.capacity<=0||
        c.id==='steel-ltb-mcr'&&r.messages.some(m=>m.code==='STEEL_LTB_INPUT_REQUIRED');
      // The legacy routine sums unlike actions in its display value for
      // interaction. Keep the concurrent dimensionless ratio instead.
      record(c.id,bad?'NOT_CHECKED':c.ratio>1?'NG':'OK',bad?null:c.ratio,
        bad?null:c.id==='steel-interaction'?c.ratio:c.demand,bad?null:c.capacity,unit,d,
        bad?'STEEL_CAPACITY_REQUIRED':null);
    }
  }
  reviewSteelTorsion(spec,section,material,model,
    service.concat(allRows.filter(d=>d.comboType==='strength')),
    (c,d)=>record(c.id,c.status,c.ratio,c.demand,c.capacity,c.unit,d,c.reason,c.torsion,c.failedLimits));
  const checks=[...results.values()];
  const ratios=checks.map(c=>c.ratio).filter(Number.isFinite);
  const ratio=ratios.length?Math.max(...ratios):null;
  const list=[...problems.values()];
  const incomplete=list.some(c=>c.status==='NOT_CHECKED');
  return {status:list.some(c=>c.status==='NG')?'NG':incomplete?'NOT_CHECKED':'OK',
    incomplete,ratio,forceRatio:ratio,checks,problems:list,bars:[],...steelQuantity(spec)};
}
