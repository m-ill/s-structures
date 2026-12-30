import {materialOf,sectionOf} from '../../core/catalogs.js';
import {validateModel} from '../../core/model.js';
import {SOLVER_UNIT_POLICY,validateUnits} from '../../core/units.js';
import {rcReinforcementDependency} from '../../core/rcStiffnessContract.js';
import {resolveMemberOffsetKinematics} from '../../solver/memberOffsets.js';
import {stagePracticalDesignInput} from '../../modeling/practicalDesignInputs.js';

export function ensure(test,code,detail=null) {
 if(!test) throw Object.assign(Error(code),{code,detail});
}
const positive=n=>Number.isFinite(n)&&n>0;
const safeId=id=>typeof id==='string'&&id.trim()===id&&id&&!['__proto__','constructor','prototype'].includes(id);

// Reject data that native migration could silently coerce, discard, or replace
// with example defaults. Only current native models enter this adapter.
export function checkFrameInput(model) {
 ensure(model&&Array.isArray(model.members)&&model.members.length,'FRAME_MEMBERS_REQUIRED');
 for(const k of ['members','nodes','loadCases','loads','loadCombinations'])
  ensure(Array.isArray(model[k])&&model[k].every(row=>safeId(row?.id)),'FRAME_ID_INVALID',k);
 ensure(model.nodes.every(n=>[n.x,n.y,n.z??0].every(Number.isFinite)),'FRAME_COORDINATES_INVALID');
 ensure(model.members.every(m=>m.enabled!==false),'FRAME_DISABLED_MEMBER');
 ensure(!validateUnits(model.units).length&&Object.entries(SOLVER_UNIT_POLICY).every(
  ([k,v])=>model.unitSystem?.internal?.[k]===v),'FRAME_UNITS_INVALID');
 const config=model.analysisSettings;
 ensure(config&&typeof config.includeSelfWeight==='boolean','FRAME_SETTINGS_INVALID');
 ensure(rcReinforcementDependency(model).reinforcementIndependent,'FRAME_STIFFNESS_UNSUPPORTED');
 ensure(config.selfWeight?.enabled===undefined||config.selfWeight.enabled===config.includeSelfWeight,
  'FRAME_WEIGHT_CONFLICT');
 ensure(config.memberStations===undefined||Number.isSafeInteger(config.memberStations)&&config.memberStations>0,
  'FRAME_STATIONS_INVALID');
 ensure(config.pDeltaMethod==null||['off','direct'].includes(config.pDeltaMethod),'FRAME_METHOD_UNSUPPORTED');
 ensure(!config.includeGeometricStiffness||config.pDeltaMethod==='direct','FRAME_METHOD_UNSUPPORTED');
 const result=validateModel(model);
 ensure(result.ok,'FRAME_MODEL_INVALID',result.errors.slice(0,5));
 return result.warnings.map(w=>w.code);
}

function detailChannels(details={},m) {
 const linked=r=>r.memberId===m.id||r.memberIds?.includes(m.id)||[m.n1,m.n2].includes(r.nodeId);
 return ['reinforcement','splices','connections','foundations','profiles'].filter(
  key=>details[key]?.some(r=>key==='profiles'||linked(r)));
}
function memberRow(model,m,nodes) {
 const section=sectionOf(model,m.secId),material=materialOf(model,m.matId);
 const units=material.propertyUnits??{};
 ensure(['N/mm2','N/mm²','MPa'].includes(units.E??'MPa')&&
  ['N/mm2','N/mm²','MPa'].includes(units.G??'MPa')&&
  ['t/m3','t/m³'].includes(units.rho??'t/m3')&&(section.dimensionUnit??'mm')==='mm',
  'FRAME_UNITS_INVALID',m.id);
 const steel=material.kind==='steel',rc=material.kind==='concrete';
 const {shape,params:p,A,Iy,Iz,J}=section;
 const {id,n1,n2}=m;
 const skip=reason=>({id,reason,shape,sectionId:m.secId,materialId:m.matId});
 if((m.type??'frame')!=='frame'||(m.behavior??'frame')!=='frame')return skip('NON_FRAME');
 if(!rc&&!steel)return skip('MATERIAL_SCOPE');
 if(m.taper||m.foundation||m.foundationId||m.customProps&&Object.keys(m.customProps).length)
  return skip('NON_PRISMATIC_OR_OVERRIDDEN');
 if(!(steel?['H','BOX','PIPE']:['RECT','SQUARE']).includes(shape)||!p)return skip('SECTION_SCOPE');
 const axes=resolveMemberOffsetKinematics(m,nodes.get(n1),nodes.get(n2),section);
 ensure(axes.ok,'FRAME_AXES_INVALID',id);
 if(axes.applied)return skip('END_OFFSET');
 const {x,y,z,L:length}=axes.ax;
 const role=m.design?.role??m.role??'auto';
 const kind=role==='auto'?(Math.abs(x[2])>.7?'column':'beam'):role;
 if(!['beam','column'].includes(kind))return skip('ROLE_SCOPE');
 const b=p.B??p.D,h=p.H??b,tw=p.tw??p.t,tf=p.tf??p.t;
 const fc=material.strength?.concrete?.fck,{Fy:fy,Fu:fu}=material.strength?.steel??{};
 if(![A,Iy,Iz,J,length,b,h,material.density,...(steel?[tw,tf,fy,fu]:[fc])].every(positive))
  return skip('PROPERTY_SCOPE');
 if(rc&&[A-b*h/1e6,Iy-h*b**3/12e12,Iz-b*h**3/12e12].some(v=>Math.abs(v)>1e-10))
  return skip('MODIFIED_SECTION_PROPERTIES');
 return {id,kind,n1,n2,roleBasis:role==='auto'?'geometry':'declared',shape,b,h,
  ...(steel?{tw,tf,fy,fu}:{fc}),sectionId:m.secId,materialId:m.matId,length,
  area:A,iy:Iy,iz:Iz,j:J,density:material.density,localAxes:{x,y,z},
  detailChannels:detailChannels(model.designDetails,m)};
}

export function frameInventory(model) {
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const members=[],steelMembers=[],excluded=[];
 for(const m of model.members){
  const row=memberRow(model,m,nodes);
  (row.reason?excluded:row.fc?members:steelMembers).push(row);
 }
 for(const channel of ['links','slabs','shells'])for(const {id} of model[channel]??[])
  excluded.push({id,channel,reason:'NON_FRAME'});
 return {members,steelMembers,excluded};
}

// A new project record isolates edited members from unedited users of the
// original section. Never copy A/Iy/Iz/J from a section of a different size.
export function resizeFrame(model,inventory,specs) {
 ensure(Array.isArray(specs),'FRAME_SPECS_INVALID');
 const targets=new Map([...inventory.members,...inventory.steelMembers].map(row=>[row.id,row]));
 const byId=new Map(model.members.map(m=>[m.id,m]));
 const records=new Map(),used=new Set(),changed=[];
 for(const s of specs){
  const row=targets.get(s?.id);
  ensure(row&&!used.has(row.id),'FRAME_SPEC_TARGET',s?.id);
  used.add(row.id);
  const m=byId.get(row.id);
  if(row.fc){
   const {b,h}=s;
   ensure(positive(b)&&positive(h),'FRAME_DIMENSIONS_INVALID',row.id);
   if(row.b===b&&row.h===h)continue;
   const key=b+'x'+h;
   if(!records.has(key)){
    const taken=id=>['sections','globalSections','officeSections'].some(k=>model[k]?.some(r=>r.id===id));
    let id='RC-'+key,serial=0;
    while(taken(id))id='RC-'+key+'-'+(++serial);
    stagePracticalDesignInput(model,{type:'section-record',id,name:'RC '+key,version:1,
     shape:'RECT',B:b,H:h,dimensionUnit:'mm',sourceNote:'설계 대안의 직사각형 단면 치수'},[]);
    records.set(key,id+'@1');
   }
   m.secId=records.get(key);
  }else{
   ensure(safeId(s.sectionId),'FRAME_SECTION_ID_INVALID',row.id);
   if(row.sectionId===s.sectionId)continue;
   try{ensure(sectionOf(model,s.sectionId).shape===row.shape,'FRAME_SECTION_SCOPE',s.sectionId);}
   catch{ensure(false,'FRAME_SECTION_UNSUPPORTED',s.sectionId);}
   m.secId=s.sectionId;
  }
  changed.push(row.id);
 }
 const next=frameInventory(model);
 const ids=new Set([...next.members,...next.steelMembers].map(r=>r.id));
 ensure(changed.every(id=>ids.has(id)),'FRAME_SECTION_UNSUPPORTED',next.excluded);
 return {next,changed};
}
