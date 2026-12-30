import {buildLoadAudit} from '../../loads/loadAudit.js';
import {resolveLoadDirection} from '../../loads/fixedEnd/common.js';
import {buildEquilibriumSummary,createSelfWeightLoads} from '../../solver/linear3dPost.js';
import {ensure} from './frameInput.js';

const fields=['P','w','w1','w2','M','dT','dTtop','dTbot','pressure','q'];
const effect=l=>fields.some(k=>Number.isFinite(l[k])&&l[k]!==0);
const forces=['udl','udl-partial','trapezoid','point','nodal'];
const dead=c=>c.type==='dead'||c.id==='D'&&(!c.type||c.family==='D');
const all=rows=>[...rows.members,...rows.steelMembers];
const tagged=(l,c)=>c?.id==='D-SW'||[l.variant,c?.variant,l.source,l.sourceId,l.generatedBy].some(
 s=>typeof s==='string'&&/self[-_ ]?weight|^자중$|^SW$/i.test(s));

export function gravityOptions(model) {
 const enabled=model.analysisSettings.includeSelfWeight;
 const deadCases=model.loadCases.filter(c=>c.enabled!==false&&dead(c)).map(c=>c.id);
 const byId=new Map(model.loadCases.map(c=>[c.id,c]));
 const loads=model.loads.filter(l=>byId.get(l.case)?.enabled!==false&&effect(l)&&tagged(l,byId.get(l.case)));
 const explicit=loads.map(l=>l.id),explicitCases=[...new Set(loads.map(l=>l.case))];
 return {enabled,explicitCases,caseId:deadCases[0]??null,deadCases,explicit,
  choices:enabled?['native']:explicit.length?['delta']:['delta','add']};
}

export function validateFrameLoads(model,base,options,warnings) {
 const combos=model.loadCombinations.filter(c=>c.enabled!==false);
 const disabled=new Set(model.loadCases.filter(c=>c.enabled===false).map(c=>c.id));
 ensure(combos.length,'FRAME_COMBINATIONS_REQUIRED');
 if(combos.length!==model.loadCombinations.length)warnings.add('DISABLED_COMBINATIONS_EXCLUDED');
 const declaredTypes=options.comboTypes??{};
 ensure(typeof declaredTypes==='object'&&!Array.isArray(declaredTypes)&&Object.keys(declaredTypes).every(
  id=>combos.some(c=>c.id===id)&&['strength','service'].includes(declaredTypes[id])),
  'FRAME_COMBO_TYPE_REQUIRED');
 ensure(model.loads.some(l=>!disabled.has(l.case)&&effect(l)),'FRAME_LOAD_REQUIRED');
 const cases=new Set(),rows=new Map(all(base).map(r=>[r.id,r])),gravityCases=new Set();
 for(const l of model.loads){
  if(disabled.has(l.case))continue;
  ensure(l.enabled!==false,'FRAME_DISABLED_LOAD',l.id);
  ensure(l.case&&fields.every(k=>l[k]===undefined||Number.isFinite(l[k])),'FRAME_LOAD_INVALID',l.id);
  if(l.type==='udl')ensure(['uniform','asc','desc'].includes(l.shape??'uniform'),'FRAME_LOAD_SHAPE',l.id);
  if(forces.includes(l.type)){
   const row=rows.get(l.member),dir=resolveLoadDirection(l,row?.localAxes);
   if(!l.member||row)ensure(dir.ok,'FRAME_LOAD_DIRECTION',l.id);
   if(!l.direction&&!l.dir)warnings.add('LOAD_DIRECTION_DEFAULTED');
   const value=l.type==='trapezoid'?(l.w1+l.w2)/2:l.w??l.P;
   if(dir.ok&&dir.global[2]*value<0)gravityCases.add(l.case);
   // Flag common rounding of manual and density-based member weights.
   // Tolerance identifies a question for the user, never a load to remove.
   if(row&&l.type==='udl'&&(!l.shape||l.shape==='uniform')&&base.weight.deadCases.includes(l.case)&&
      (base.weight.enabled||options.selfWeight==='add')&&dir.global[2]===-Math.sign(value)&&
      [row.density*9.80665,...(row.fc?[24]:[])].some(unit=>
        Math.abs(Math.abs(value)-row.area*unit)<=Math.max(.005,row.area*unit*.005))){
    ensure(l.variant==='superimposed','FRAME_WEIGHT_DUPLICATE_CANDIDATE',{loadId:l.id,caseId:l.case});
    warnings.add('COINCIDENT_SUPERIMPOSED_WEIGHT_REVIEW');
   }
  }
  if(effect(l))cases.add(l.case);
 }
 // The model's canonical spelling for a moment includes a period.
 const audit=buildLoadAudit({...model,loads:model.loads.map(l=>['mmoment','nmoment'].includes(l.type)&&
  ['kN.m','kN·m'].includes(l.unit)?{...l,unit:'kN*m'}:l)});
 ensure(!audit.summary.errorCount&&!audit.unitMismatches.length,'FRAME_LOAD_AUDIT',
  audit.issues.filter(i=>i.severity==='error'||i.code==='load-unit-mismatch').map(i=>i.code));
 for(const i of audit.issues)if(i.severity==='warning')warnings.add(i.code);
 const types=new Map();
 for(const c of combos){
  const values=Object.values(c.factors);
  ensure(values.every(Number.isFinite)&&values.some(v=>v!==0),'FRAME_FACTORS_INVALID',c.id);
  ensure(!Object.keys(c.factors).some(id=>c.factors[id]&&disabled.has(id)),'FRAME_DISABLED_CASE',c.id);
  const declared=Object.hasOwn(declaredTypes,c.id)?declaredTypes[c.id]:null;
  const kind=c.type==='user'||!c.type?declared:c.type;
  ensure(['service','strength'].includes(kind)&&(!declared||declared===kind),'FRAME_COMBO_TYPE_REQUIRED',c.id);
  types.set(c.id,kind);
 }
 ensure(!base.members.length||[...types.values()].includes('strength'),'FRAME_STRENGTH_REQUIRED');
 for(const id of cases)ensure(combos.some(c=>c.factors[id]),'FRAME_LOAD_CASE_UNUSED',id);
 return {types,cases,gravityCases};
}

// A manual D load may include stems below a slab and column weight lumped
// at the two joints. These conventions are selected explicitly by the caller.
function physicalWeight(row,options) {
 const unit=row.fc&&options.unitWeightKNm3!==undefined?options.unitWeightKNm3:row.density*9.80665;
 const slab=row.fc&&row.kind==='beam'?(options.beamSlabMm??0):0;
 ensure(Number.isFinite(unit)&&unit>0&&Number.isFinite(slab)&&slab>=0&&slab<row.h,'FRAME_WEIGHT_BASIS',row.id);
 return unit*(row.area-row.b*slab/1e6)*row.length;
}

export function applyFrameWeight(model,base,next,{types,cases,gravityCases},options,warnings) {
 const weight=gravityOptions(model);
 const mode=options.selfWeight??(weight.enabled?'native':null);
 ensure(mode,'FRAME_WEIGHT_REQUIRED',weight);
 ensure(weight.choices.includes(mode),'FRAME_WEIGHT_CONFLICT',weight);
 const manual=mode==='delta',caseId=options.deadCaseId??weight.caseId;
 ensure(weight.deadCases.includes(caseId)&&
  (manual?weight.deadCases.length===1||options.deadCaseId:caseId===weight.caseId),'FRAME_DEAD_CASE_REQUIRED',weight);
 const required=base.members.length?'strength':[...types.values()].includes('service')?'service':'strength';
 ensure(model.loadCombinations.some(c=>types.get(c.id)===required&&c.factors[caseId]>0),'FRAME_GRAVITY_COMBO_REQUIRED',caseId);
 if(!manual)cases.add(caseId);
 for(const c of model.loadCombinations)if(types.has(c.id))
  ensure(Object.keys(c.factors).some(id=>c.factors[id]&&cases.has(id)),'FRAME_EMPTY_COMBINATION',c.id);
 let baseDeadKN=null;
 if(manual){
  ensure(weight.explicitCases.every(id=>id===caseId),'FRAME_WEIGHT_CASE_MISMATCH',weight.explicitCases);
  ensure(gravityCases.has(caseId),'FRAME_BASE_WEIGHT_REQUIRED',caseId);
  ensure(['udl','lumped'].includes(options.columnWeight??'udl'),'FRAME_WEIGHT_BASIS');
  ensure((options.unitWeightKNm3===undefined||Number.isFinite(options.unitWeightKNm3)&&options.unitWeightKNm3>0)&&
   (options.beamSlabMm===undefined||Number.isFinite(options.beamSlabMm)&&options.beamSlabMm>=0),
   'FRAME_WEIGHT_BASIS');
  // Check only the load resultant here. Reactions and equilibrium are
  // obtained separately from the actual solves for every combination.
  const fixed=model.loads.filter(l=>l.case===caseId);
  const vertical=buildEquilibriumSummary(model.nodes,model.members,fixed,{}).totalLoad?.[2];
  ensure(Number.isFinite(vertical),'FRAME_BASE_WEIGHT_UNRESOLVED',caseId);
  baseDeadKN=-vertical;
  warnings.add('MANUAL_DEAD_LOAD_BASIS');
 }else{
  ensure(!weight.explicit.length,'FRAME_WEIGHT_DUPLICATED',weight.explicit);
  ensure(['beamSlabMm','columnWeight','unitWeightKNm3'].every(k=>options[k]===undefined),'FRAME_WEIGHT_BASIS');
  model.analysisSettings.includeSelfWeight=true;
  const generated=createSelfWeightLoads(model);
  const reserved=new Set(generated.map(l=>l.id));
  ensure(!model.loads.some(l=>reserved.has(l.id)),'FRAME_WEIGHT_ID_CONFLICT');
  ensure(generated.length&&generated.every(l=>l.case===caseId),'FRAME_DEAD_CASE_REQUIRED',weight);
  if(gravityCases.has(caseId))warnings.add('SUPERIMPOSED_DEAD_LOAD_REVIEW');
 }
 const source=new Map(all(base).map(r=>[r.id,r]));
 const ids=new Set(model.loads.map(l=>l.id));
 let serial=0,beforeKN=0,afterKN=0,addedLoads=0;
 for(const r of all(next)){
  const before=physicalWeight(source.get(r.id),options),after=physicalWeight(r,options),change=after-before;
  beforeKN+=before;afterKN+=after;
  if(!manual||change===0)continue;
  const append=load=>{
   let id;do{id='sw-delta-'+(++serial);}while(ids.has(id));
   const sign=change>0?-1:1;
   model.loads.push({id,...load,dir:sign<0?'-z':'+z',direction:[0,0,sign],coordinate:'global',
    case:caseId,source:'design-self-weight-delta',sourceMemberId:r.id});
   ids.add(id);addedLoads++;
  };
  if(r.kind==='column'&&options.columnWeight==='lumped'){
   for(const node of [r.n1,r.n2])append({type:'nodal',node,P:Math.abs(change)/2,unit:'kN'});
  }else append({type:'udl',member:r.id,w:Math.abs(change)/r.length,unit:'kN/m'});
 }
 ensure(Number.isFinite(beforeKN)&&Number.isFinite(afterKN),'FRAME_WEIGHT_BASIS');
 ensure(!manual||baseDeadKN+Math.max(1,beforeKN)*1e-9>=beforeKN,
  'FRAME_BASE_WEIGHT_INSUFFICIENT',{baseDeadKN,beforeKN});
 return {mode,caseId,baseDeadKN,beforeKN,afterKN,deltaKN:afterKN-beforeKN,addedLoads,scope:'design-members',
  unitWeightKNm3:options.unitWeightKNm3??null,beamSlabMm:options.beamSlabMm??0,columnWeight:options.columnWeight??'udl'};
}
