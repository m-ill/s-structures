import {stagePracticalDesignInput as stage} from '../../modeling/practicalDesignInputs.js';
import {REBAR_CATALOG_ID} from '../../materials/rebarProductCatalog.js';
import {defaultDesignParams} from '../../core/schema.js';
import {validateModel} from '../../core/model.js';
import {stableHash} from '../../core/stableHash.js';
import {analyzeFrame} from './frame.js';
import {requireInput} from './input.js';
import {storedSeed,geometryHash,reviewRequest} from './stored.js';
import {verifyDesign} from './index.js';

const note='부재 예비 검토 대안. 자재 확인, 이음·정착·횡구속·접합부 및 시공 검토 별도.';
function freshId(prefix,rows) {
  let index=1;
  while(rows?.some(r=>r.id===prefix+index))index++;
  return prefix+index;
}
function materialWriter(model) {
  const refs=new Map();
  return Fy=>{
    if(!refs.has(Fy)) {
      const grade='SD'+Fy;
      const all=['materials','globalMaterials','officeMaterials'].flatMap(k=>model[k]??[]);
      const id=freshId('Alt-'+grade+'-',all);
      stage(model,{type:'material-record',id,name:grade+' 가정',version:1,kind:'steel',grade,product:'rebar',
        E:200000,nu:.3,density:7.85,Fy,Fu:1.15*Fy,basisStatus:'assumed',
        sourceNote:note+' 입력 형식에 필요한 Fu는 1.15 Fy 가정이며 단면 판정에 사용하지 않음.',
        sourceReference:'설계 대안의 가정 재료',edition:'1'},[]);
      refs.set(Fy,id+'@1');
    }
    return refs.get(Fy);
  };
}

function stageReinforcement(model,row,ref) {
  const {spec:s,bars}=row;
  const id=freshId('Alt-R-',model.designDetails?.reinforcement);
  const fields={type:'reinforcement-record',id,version:1,name:'검토 배근 '+s.id,
    sourceNote:note+' 배치 여유 '+s.tolerance+' mm.',memberId:s.id,start:0,end:1,
    barMaterialId:ref(s.fy),stirrupMaterialId:ref(s.fyt),
    barCatalogId:REBAR_CATALOG_ID,stirrupCatalogId:REBAR_CATALOG_ID,
    barProductGrade:'SD'+s.fy,stirrupProductGrade:'SD'+s.fyt,
    bars:bars.map(({y,z,designation,nominalAreaMm2})=>({y,z,diameter:s.diameter,designation,nominalAreaMm2})),
    stirrupDiameter:s.tie,stirrupSpacing:s.spacing,stirrupLegs:2,stirrupForm:'closed-rectangular-two-leg',
    memberRole:s.kind==='beam'?'flexural-member':'compression-member',reinforcementForm:'single-deformed',
    concreteWeight:'normal',cover:s.cover/1000,aggregateMaxSize:s.aggregate/1000,
    strengthStandard:'KDS-142020-2022',detailingStandard:'KDS-142020-2022',
    // Do not tag a D-region as an ordinary shear span in the older book path.
    ...(s.deepBeam?{}:{shearStandard:'KDS-142022-2022',shearScope:'ordinary-prismatic-no-opening'}),
    torsionStandard:'KDS-142022-2022',
    spacingStandard:'KDS-142050-2022',coverStandard:'KDS-142050-2022',coverExposure:'indoor',
    chlorideExposure:'none',fireCoverRequired:0,abrasionCoverRequired:0,
    coverExternalReference:'실내 가정. 내화·마모 및 노출조건 별도 확인 필요.'};
  stage(model,fields,[]);
}

function reviewSettings(result) {
  const {settings,analysisOptions:options}=result;
  const w=result.after.analysis.selfWeight;
  const analysis={selfWeight:w.mode==='delta'?'delta':'native'};
  if(w.mode==='delta'){
    Object.assign(analysis,{deadCaseId:w.caseId,beamSlabMm:w.beamSlabMm,columnWeight:w.columnWeight});
    if(w.unitWeightKNm3!==null)analysis.unitWeightKNm3=w.unitWeightKNm3;
  }
  if(options.comboTypes)analysis.comboTypes=structuredClone(options.comboTypes);
  const verify={...structuredClone(settings),mode:'evaluate',independentLayout:false};
  delete verify.compareGoals;
  delete verify.refineNearby;
  const members=[];
  for(const {id,spec:s} of result.after.rows){
    if(s.deepBeam)members.push({id,deepBeam:{...s.deepBeam}});
    if(s.warping&&s.warping!=='unknown')members.push({id,warping:s.warping});
    if(s.fabrication&&s.fabrication!=='unknown')members.push({id,fabrication:s.fabrication});
  }
  return {analysis,settings:verify,...(members.length?{members}:{})};
}

export function proposalLimit(result) {
  if(result.mode!=='frame')return 'FIXED_ACTIONS';
  if(result.status!=='OK')return 'UNRESOLVED_CHECKS';
  if(result.after.rows.some(r=>r.links.length))return 'LINKED_DETAILS';
  return null;
}

// The app only invokes this with its own fresh worker result, never an
// imported verdict. It returns a new model, never edits the source model.
export function proposedModel(request,result) {
  verifyDesign(result,request);
  const limit=proposalLimit(result);
  requireInput(!limit,'DESIGN_COPY_BLOCKED',limit);
  const specs=result.after.rows.map(r=>r.spec);
  const frame=analyzeFrame(request.model,specs,request.analysis);
  const model=frame.model,ref=materialWriter(model);
  for(const row of result.after.rows)if(row.spec.material==='rc')stageReinforcement(model,row,ref);
  const geometry=new Map(frame.members.map(m=>[m.id,geometryHash(m)]));
  const members=specs.filter(s=>s.material==='rc').map(({id,tolerance,clearLength,initialColumnQualified})=>({
    id,geometry:geometry.get(id),tolerance,...(initialColumnQualified===false?{initialQualified:false}:{}),...(clearLength===undefined?{}:{clearLength})}));
  const record={version:1,members,review:reviewSettings(result)};
  model.meta={...model.meta,sstructuresDesignAssumptions:{...record,checksum:stableHash(record)}};
  model.projectName=String(result.name).slice(0,72)+' · 단면 검토안';
  const valid=validateModel(model);
  requireInput(valid.ok,'DESIGN_COPY_INVALID',valid.errors?.slice(0,2));
  return model;
}

// A book is upgraded on load. Compare the same effective values for
// optional fields on both sides even if the original model is sparse.
function designParams(model) {
  const d=defaultDesignParams(),v=model.designParams;
  return stableHash({global:{...d.global,...v?.global},rc:{...d.rc,...v?.rc},members:v?.members??{}});
}

export function verifyProposal(model,request,result) {
  verifyDesign(result,request);
  requireInput(designParams(model)===designParams(request.model),'DESIGN_COPY_INPUT');
  const {analysis,settings,members}=reviewRequest(model);
  requireInput(stableHash({analysis,settings,...(members?{members}:{})})===stableHash(reviewSettings(result)),'DESIGN_COPY_INPUT');
  const check=analyzeFrame(model,[],analysis);
  requireInput(stableHash(check.summary.combinations)===stableHash(result.after.analysis.combinations),
    'DESIGN_COPY_RESPONSE');
  const lines=new Map([...check.members,...check.steelMembers].map(m=>[m.id,m]));
  requireInput(lines.size===result.after.rows.length,'DESIGN_COPY_COVERAGE');
  for(const r of result.after.rows){
    const m=lines.get(r.id),s=r.spec;
    requireInput(m&&s.b===m.b&&s.h===m.h&&stableHash(m.demands)===r.actionHash,'DESIGN_COPY_ACTIONS',r.id);
    requireInput(stableHash(m.serviceByCombo??[])===r.serviceHash,'DESIGN_COPY_RESPONSE',r.id);
    const source=request.model.members.find(item=>item.id===s.id);
    requireInput(m.materialId===source.matId&&s.kind===m.kind&&m.length===s.length&&
      (s.material==='rc'?s.fc===m.fc:s.sectionId===m.sectionId&&s.fy===m.fy),'DESIGN_COPY_INPUT',r.id);
    if(s.material!=='rc')continue;
    const scope=model.meta?.sstructuresDesignAssumptions?.members?.find(x=>x.id===r.id);
    requireInput(!!scope&&(scope.initialQualified===false)===(s.initialColumnQualified===false),'DESIGN_COPY_INPUT',r.id);
    const stored=storedSeed(m,model,{}).stored;
    const properties=['top','bottom','side','diameter','tie','cover','spacing','fy','fyt','tolerance','aggregate','clearLength'];
    requireInput(stored&&properties.every(k=>s[k]===stored[k]||Math.abs(s[k]-stored[k])<1e-8),
      'DESIGN_COPY_INPUT',r.id);
    const rec=model.designDetails.reinforcement.find(d=>d.memberId===s.id);
    requireInput(rec?.bars.length===r.bars.length&&rec.bars.every((b,i)=>b.y===r.bars[i].y&&b.z===r.bars[i].z&&
      b.area===r.bars[i].area&&b.designation===r.bars[i].designation)&&
      rec.stirrups?.spacing===s.spacing/1000&&rec.stirrups.legs===2,'DESIGN_COPY_BARS',r.id);
  }
}
