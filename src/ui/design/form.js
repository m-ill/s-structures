import {DEFAULTS} from '../../design/engine/input.js';
import {inspectFrame} from '../../design/engine/frame.js';
import {label} from '../../report/danb/designLabels.js';

const seed={fy:400,fyt:400,cover:45,aggregate:20,tolerance:5,spacing:150};
const settingDefaults=fixed=>fixed?{...DEFAULTS,mode:'reinforcement',deflectionLimit:null}:DEFAULTS;
const optionalSeed=['diameter','tie','top','bottom','side'];
const rates={concrete:'priceConcrete',steel:'priceSteel',rebar:'priceRebar'};
const numbers=['target','maxIterations','maxTrials','step','span','maxMovementMm','deflectionLimit'];
const flags=['beamEndSpacing','independentLayout','adjustCover'];
function options(select,values,active) {
  select.replaceChildren();
  for(const [value,title] of values) {
    const option=select.ownerDocument.createElement('option');
    option.textContent=title;
    option.value=value;
    select.appendChild(option);
  }
  select.value=active??'';
}

export function displayFields(get) {
  get('crossField').hidden=get('weightField').hidden||get('mode').value==='evaluate';
  get('prices').hidden=get('goal').value!=='cost';
  const varies=['both','reinforcement'].includes(get('mode').value);
  get('columnSearch').disabled=!varies;
  get('fixedBudget').hidden=!get('weightField').hidden||!varies||get('columnSearch').value!=='perimeter';
  get('columnHelp').textContent=!varies?'주근 수를 바꾸려면 배근 변경을 선택하세요.':
    get('columnSearch').value==='perimeter'?
    (get('mode').value==='both'?'폭·높이는 아래 증분과 단계에 따릅니다. ':'단면은 고정합니다. ')+
    '상하 각 면은 모서리를 포함하고 측면은 중간근만 셉니다. 정밀 후보 한도가 작으면 결과가 제한됩니다.':
    '상하 대칭을 선택하면 주근 개수를 넓혀 목표값이 낮은 후보부터 검토합니다.';
  get('weightHelp').textContent=({
    add:'원래 고정하중에 부재 자중이 없을 때 선택합니다.',delta:'고정하중에 원래 자중이 들어 있을 때 선택합니다. 차이만 더합니다.',
    native:'기존 모델에서 계산하는 자중을 새 단면으로 다시 산정합니다.'
  })[get('weight').value]??'중복을 피하려면 기존 하중에 부재 자중이 들어 있는지 확인하세요.';
  get('weightOptions').hidden=get('dead').disabled=get('weight').value!=='delta';
}
export function fill(get,source) {
  const fixed=!!source.schedule;
  const inventory=fixed?{members:source.schedule,steelMembers:[],excluded:[],weight:{choices:[],deadCases:[]}}:inspectFrame(source.model);
  const {members,steelMembers,excluded,weight}=inventory;
  const config={...settingDefaults(fixed),...source.settings};
  const rows=[...members,...steelMembers];
  const rules=structuredClone(source.members??[]);
  get('project').textContent=source.name||source.model?.projectName||'현재 구조 모델';
  get('scope').textContent='RC '+members.length+'개 · 강재 '+steelMembers.length+'개 · 제외 '+excluded.length+'개';
  get('weightField').hidden=fixed;
  get('serviceFields').hidden=fixed;
  get('rcFields').hidden=!members.length;
  get('seedBlock').hidden=fixed;
  get('columnBlock').hidden=!members.some(m=>m.kind==='column');
  get('columnBlock').open=!get('columnBlock').hidden&&(config.columnSearch==='perimeter'||config.columnStrain==='combined');
  get('linked').hidden=!rows.some(m=>m.detailChannels?.length);
  get('deadLabel').hidden=weight.deadCases.length<=1;
  options(get('weight'),[...weight.enabled?[]:[['','자중 처리 선택']],...weight.choices.map(v=>[v,label(v)])],
    source.analysis?.selfWeight??(weight.enabled?'native':''));
  const multiple=weight.deadCases.length>1;
  options(get('dead'),[...multiple?[['','케이스 선택']]:[],...weight.deadCases.map(id=>[id,id])],
    source.analysis?.deadCaseId??(multiple?'':weight.caseId));
  for(const key of ['unitWeightKNm3','beamSlabMm'])get(key).value=source.analysis?.[key]??'';
  get('columnWeight').value=source.analysis?.columnWeight??'udl';
  const comboFields=get('comboFields'),doc=comboFields.ownerDocument;
  comboFields.replaceChildren();
  for(const c of source.model?.loadCombinations??[]) {
    if(c.enabled===false||c.type&&c.type!=='user')continue;
    const field=doc.createElement('label'),select=doc.createElement('select');
    field.textContent=c.id;
    select.dataset.combo=c.id;
    options(select,[['','분류 선택'],['strength','강도'],['service','사용']],source.analysis?.comboTypes?.[c.id]);
    field.append(select);
    comboFields.append(field);
  }
  get('comboOptions').hidden=!comboFields.childElementCount;
  for(const key of ['mode','goal','grouping','columnSearch','columnStrain',...numbers])get(key).value=config[key]??'';
  get('fixedColumnTrials').value=config.fixedColumnTrials??'';
  get('crackEnvironment').value=config.crackEnvironment??'';
  get('compareGoals').checked=config.compareGoals===true;
  get('refineNearby').checked=config.refineNearby===true;
  for(const key of flags)get(key).checked=config[key]===true;
  for(const [k,id] of Object.entries(rates))get(id).value=config.prices?.[k]??'';
  for(const [k,v] of Object.entries(seed))get(k).value=source.seed?.[k]??v;
  for(const k of optionalSeed)get(k).value=source.seed?.[k]??'';
  get('catalog').value=JSON.stringify(source.catalog??{},null,2);
  get('query').value=get('filter').value='';
  get('filter').disabled=true;
  displayFields(get);
  return {source,rows,inventory,rules,fixed};
}

function number(get,k,optional=false) {
  const field=get(k);
  if(optional&&field.value==='')return null;
  const value=Number(field.value);
  if(!field.value.trim()||!Number.isFinite(value)||!field.checkValidity()){
    field.closest('details')?.setAttribute('open','');
    field.focus();
    throw Error('숫자 입력 범위를 확인하세요. '+(field.parentElement?.textContent??k).trim());
  }
  return value;
}
// An unchanged imported JSON request must keep its original hash. Do not
// materialize implicit engine defaults just because a control displays them.
// Keep explicit values, including zero, false, null, and explicit empty lists.
function preserveDefaults(req,source,key,defaults) {
  const fields=req[key],input=source[key]??{};
  for(const [name,value] of Object.entries(defaults)) {
    if(!Object.hasOwn(input,name)&&fields[name]===value)delete fields[name];
  }
  if(!Object.hasOwn(source,key)&&!Object.keys(fields).length)delete req[key];
}

export function requestFrom(get,form){
  const {source,rules,fixed,inventory}=form;
  const settings={...source.settings};
  for(const k of ['mode','goal','grouping','columnSearch','columnStrain'])settings[k]=get(k).value;
  if(fixed&&!get('fixedBudget').hidden&&get('fixedColumnTrials').value.trim())
    settings.fixedColumnTrials=number(get,'fixedColumnTrials');
  else delete settings.fixedColumnTrials;
  settings.crackEnvironment=get('crackEnvironment').value||null;
  for(const k of flags)settings[k]=get(k).checked;
  for(const key of ['compareGoals','refineNearby']){
    if(!fixed&&settings.mode!=='evaluate'&&get(key).checked)settings[key]=true;
    else if(settings[key]!==false)delete settings[key];
  }
  for(const k of numbers)settings[k]=number(get,k,['maxMovementMm','deflectionLimit'].includes(k));
  if(settings.goal==='cost'){
    settings.prices={};
    for(const [k,id] of Object.entries(rates))settings.prices[k]=number(get,id);
  }else if(source.settings?.goal==='cost')delete settings.prices;
  let catalog;
  try{catalog=JSON.parse(get('catalog').value||'{}');}
  catch{throw Error('후보 규격의 JSON 문법을 확인하세요.');}
  const req={...source,settings,catalog,members:rules};
  preserveDefaults(req,source,'settings',settingDefaults(fixed));
  if(!Object.hasOwn(source,'members')&&!rules.length)delete req.members;
  if(!Object.hasOwn(source,'catalog')&&catalog&&typeof catalog==='object'&&
    !Array.isArray(catalog)&&!Object.keys(catalog).length)delete req.catalog;
  if(!fixed) {
    const selfWeight=get('weight').value;
    if(!selfWeight)throw Error('자중 포함 여부를 확인한 뒤 자중 처리를 선택하세요.');
    req.analysis={...source.analysis,selfWeight};
    for(const select of get('comboFields').querySelectorAll('[data-combo]')) {
      const id=select.dataset.combo;
      if(!select.value) {
        get('comboOptions').open=true;
        select.focus();
        throw Error(id+' 하중조합의 용도를 지정하세요.');
      }
      req.analysis.comboTypes={...req.analysis.comboTypes,[id]:select.value};
    }
    if(selfWeight==='delta'){
      if(!get('dead').value)throw Error('자중을 포함한 고정하중 케이스를 선택하세요.');
      req.analysis.deadCaseId=get('dead').value;
      for(const key of ['unitWeightKNm3','beamSlabMm']) {
        const value=number(get,key,true);
        if(value===null)delete req.analysis[key];
        else req.analysis[key]=value;
      }
      req.analysis.columnWeight=get('columnWeight').value;
    }
    else {
      for(const k of ['unitWeightKNm3','beamSlabMm','columnWeight'])delete req.analysis[k];
      if(req.analysis.deadCaseId!==inventory.weight.caseId)delete req.analysis.deadCaseId;
    }
    const {enabled,deadCases,caseId}=inventory.weight;
    preserveDefaults(req,source,'analysis',{
      ...(enabled?{selfWeight:'native'}:{}),
      ...(deadCases.length===1?{deadCaseId:caseId}:{}),columnWeight:'udl'
    });
    if(inventory.members.length) {
      req.seed={...source.seed};
      for(const k of Object.keys(seed))req.seed[k]=number(get,k);
      for(const k of optionalSeed){
        const value=number(get,k,true);
        if(value===null)delete req.seed[k];
        else req.seed[k]=value;
      }
      preserveDefaults(req,source,'seed',seed);
    }
  }
  return structuredClone(req);
}

export function setMemberRule(form,i,key,value) {
  const id=form.rows[i].id;
  let rule=form.rules.find(r=>r.id===id);
  if(!rule){rule={id};form.rules.push(rule);}
  if(value)rule[key]=value;else delete rule[key];
  if(Object.keys(rule).length===1)form.rules.splice(form.rules.indexOf(rule),1);
}
