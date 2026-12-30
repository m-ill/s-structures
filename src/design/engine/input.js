// Units at this boundary: member length and station x in m, section and bar
// dimensions in mm, stress in MPa, force in kN and moment in kN m. A demand
// always describes one cut of a single combination, in the native frame axes.
import {validDeepBeam} from './deepInput.js';
import {rebarCatalogProduct} from '../../materials/rebarProductCatalog.js';

export const DESIGN_VERSION='sstructures-design-v1';
export const RC_KEYS=['b','h','diameter','top','bottom','side','tie','spacing','cover'];
export const SEED_KEYS=['fy','fyt','aggregate','tolerance',...RC_KEYS.slice(2)];
export const DEFAULTS=Object.freeze({
  mode:'both',goal:'balanced',grouping:'section',step:50,span:1,target:1,
  columnSearch:'standard',columnStrain:'conservative',
  maxTrials:12,maxIterations:3,crackEnvironment:null,beamEndSpacing:false,independentLayout:false,adjustCover:true,maxMovementMm:null,deflectionLimit:250
});
export function requireInput(ok, code, detail='') {
  if (!ok) throw Object.assign(new Error(code),{code,detail});
}
export const within=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b;
const integer=(n,a,b)=>Number.isSafeInteger(n)&&within(n,a,b);
const label=s=>typeof s==='string'&&s.length<=96&&s.trim()===s&&s.length>0&&!/[\u0000-\u001f\u007f]/.test(s);
const record=o=>o&&typeof o==='object'&&!Array.isArray(o);
const keys=(o,list,context)=>{
  requireInput(record(o),'DESIGN_OBJECT_REQUIRED',context);
  for (const k of Object.keys(o)) requireInput(list.includes(k),'DESIGN_UNKNOWN_FIELD',context+'.'+k);
};
const bar=x=>{
  if (!integer(x,10,57)) return false;
  try {return rebarCatalogProduct({diameter:x}).designation==='D'+x;} catch {return false;}
};
const tests={
  b:n=>within(n,100,5000),h:n=>within(n,100,5000),
  top:n=>integer(n,2,30),bottom:n=>integer(n,2,30),side:n=>integer(n,0,20),
  diameter:bar,tie:n=>[10,13,16].includes(n),spacing:n=>within(n,25,1000),
  fy:n=>[300,400,500,600].includes(n),fyt:n=>[300,400,500].includes(n),
  cover:n=>within(n,1,500),aggregate:n=>within(n,1,100),tolerance:n=>within(n,0,50)
};
function validateSeed(seed) {
  keys(seed,SEED_KEYS,'seed');
  for(const [k,v] of Object.entries(seed)) requireInput(tests[k](v),'DESIGN_SEED_INVALID',k);
}
export function validateRc(spec) {
  requireInput(['beam','column'].includes(spec.kind)&&within(spec.fc,18,90)&&within(spec.length,0.01,1000),
    'DESIGN_MEMBER_INVALID',spec.id);
  for (const [k,test] of Object.entries(tests)) requireInput(test(spec[k])||k==='fy'&&spec.fy===550&&(!spec.basis||spec.basis==='schedule'),'DESIGN_SECTION_INVALID',spec.id+'.'+k);
  if(spec.clearLength!==undefined) requireInput(within(spec.clearLength,.01,spec.length),'DESIGN_CLEAR_LENGTH',spec.id);
  if (spec.centroidDepth!==undefined) requireInput(within(spec.centroidDepth,1,Math.min(spec.b,spec.h)/2),'DESIGN_CENTROID_INVALID',spec.id);
}

function validateSettings(input={}) {
  keys(input,[...Object.keys(DEFAULTS),'prices','compareGoals','refineNearby','fixedColumnTrials'],'settings');
  const s={...DEFAULTS,...input};
  requireInput(['both','section','reinforcement','evaluate'].includes(s.mode)&&
    ['balanced','cost','steel','concrete'].includes(s.goal)&&['section','member'].includes(s.grouping),
    'DESIGN_POLICY_INVALID');
  requireInput(['standard','perimeter'].includes(s.columnSearch)&&
    ['conservative','combined'].includes(s.columnStrain),'DESIGN_COLUMN_POLICY');
  requireInput(integer(s.step,5,500)&&integer(s.span,0,4)&&within(s.target,.1,1)&&
    integer(s.maxTrials,1,2000)&&integer(s.maxIterations,1,20)&&
    (s.maxMovementMm===null||within(s.maxMovementMm,.01,10000))&&
    (s.deflectionLimit===null||within(s.deflectionLimit,1,5000)),'DESIGN_LIMIT_INVALID');
  requireInput([null,'dry','other'].includes(s.crackEnvironment),'DESIGN_CRACK_ENVIRONMENT_INVALID');
  requireInput(typeof s.adjustCover==='boolean'&&typeof s.beamEndSpacing==='boolean'&&typeof s.independentLayout==='boolean','DESIGN_POLICY_INVALID');
  if (s.goal==='cost'||s.prices!==undefined) {
    keys(s.prices,['concrete','rebar','steel'],'prices');
    for (const k of ['concrete','rebar','steel']) requireInput(within(s.prices[k],.01,1e10),'DESIGN_PRICE_REQUIRED',k);
  }
  return s;
}

function validateCatalog(c) {
  keys(c,['beam','column','steel'],'catalog');
  for(const [kind,options] of Object.entries(c)) {
    keys(options,kind==='steel'?['sectionId']:RC_KEYS,'catalog.'+kind);
    for (const [key,values] of Object.entries(options)) {
      requireInput(Array.isArray(values)&&integer(values.length,1,64)&&new Set(values).size===values.length&&
        values.every(key==='sectionId'?label:tests[key]),'DESIGN_CATALOG_INVALID',kind+'.'+key);
    }
  }
}

export function designInput(request) {
  keys(request,['version','name','model','analysis','schedule','actionScope','settings','catalog','members','seed'],'request');
  requireInput(request.version===DESIGN_VERSION,'DESIGN_VERSION_REQUIRED');
  const native=Object.hasOwn(request,'model');
  requireInput(native!==Object.hasOwn(request,'schedule')&&
    (native?record(request.model):Array.isArray(request.schedule)),'DESIGN_SOURCE_REQUIRED');
  if (request.name!==undefined) requireInput(label(request.name),'DESIGN_NAME_INVALID');
  const settings=validateSettings(request.settings);
  requireInput(settings.compareGoals===undefined||typeof settings.compareGoals==='boolean','DESIGN_POLICY_INVALID');
  if(settings.fixedColumnTrials!==undefined)requireInput(!native&&settings.columnSearch==='perimeter'&&
    ['both','reinforcement'].includes(settings.mode)&&integer(settings.fixedColumnTrials,1,25000),
    'DESIGN_COLUMN_TRIALS');
  requireInput(settings.refineNearby===undefined||typeof settings.refineNearby==='boolean','DESIGN_POLICY_INVALID');
  requireInput(!(settings.compareGoals||settings.refineNearby)||(native&&settings.mode!=='evaluate'),'DESIGN_COMPARISON_SCOPE');
  requireInput(native?request.actionScope===undefined:request.actionScope==='strength-cuts-mm-m-kN-MPa',
    'DESIGN_ACTION_BASIS_REQUIRED');
  if(!native) {
    requireInput(request.settings?.deflectionLimit==null,'DESIGN_FIXED_ACTIONS_ONLY');
    settings.deflectionLimit=null;
    if(request.settings?.mode===undefined)settings.mode='reinforcement';
  }
  const {catalog={},members=[],seed={},analysis={}}=request;
  validateCatalog(catalog);
  validateSeed(seed);
  if(!native) requireInput(!Object.keys(seed).length&&!Object.keys(analysis).length&&settings.maxMovementMm===null,
    'DESIGN_FIXED_ACTIONS_ONLY');
  keys(analysis,['selfWeight','deadCaseId','unitWeightKNm3','beamSlabMm','columnWeight','comboTypes'],'analysis');
  requireInput(Array.isArray(members),'DESIGN_MEMBERS_REQUIRED');
  const rules=new Map();
  for(const rule of members) {
    keys(rule,['id','group','seed','locks','locked','clearLength','warping','fabrication','deepBeam'],'members');
    if(Object.hasOwn(rule,'deepBeam'))requireInput(validDeepBeam(rule.deepBeam),'DESIGN_DEEP_INVALID',rule.id);
    if(Object.hasOwn(rule,'warping'))requireInput(native&&
      ['free','restrained','fixed-free','free-fixed','unknown'].includes(rule.warping),'DESIGN_WARPING_MEMBER',rule.id);
    if(Object.hasOwn(rule,'fabrication'))requireInput(native&&
      ['erw','saw','built-up','nominal','unknown'].includes(rule.fabrication),'DESIGN_FABRICATION_MEMBER',rule.id);
    requireInput(label(rule.id)&&!rules.has(rule.id),'DESIGN_MEMBER_ID_INVALID',rule.id);
    if (rule.group!==undefined) requireInput(label(rule.group),'DESIGN_GROUP_INVALID',rule.id);
    if(rule.clearLength!==undefined)requireInput(native&&within(rule.clearLength,.01,1000),'DESIGN_CLEAR_LENGTH',rule.id);
    if (rule.seed!==undefined) {
      requireInput(native,'DESIGN_FIXED_ACTIONS_ONLY');
      validateSeed(rule.seed);
    }
    if (rule.locked!==undefined) requireInput(typeof rule.locked==='boolean','DESIGN_LOCK_INVALID',rule.id);
    if (rule.locks!==undefined) requireInput(Array.isArray(rule.locks)&&
      rule.locks.every(k=>[...RC_KEYS,'sectionId'].includes(k)),'DESIGN_LOCK_INVALID',rule.id);
    rules.set(rule.id,rule);
  }
  return {native,settings,rules,catalog,seed,analysis};
}

export function fixedFrame(schedule) {
  requireInput(integer(schedule.length,1,2000),'DESIGN_SCHEDULE_SIZE');
  const seen=new Set(),combos=new Set();
  let count=0;
  for (const row of schedule) {
    keys(row,['id','kind','clearLength','length','b','h','fc',...SEED_KEYS,'centroidDepth','legs','demands','comboIds'],'schedule');
    requireInput(label(row.id)&&!seen.has(row.id),'DESIGN_MEMBER_ID_INVALID',row.id);
    seen.add(row.id);
    validateRc(row);
    if(row.legs!==undefined) requireInput(integer(row.legs,2,12),'DESIGN_LEGS_INVALID',row.id);
    requireInput(Array.isArray(row.comboIds)&&row.comboIds.length&&row.comboIds.every(label)&&
      new Set(row.comboIds).size===row.comboIds.length&&Array.isArray(row.demands),'DESIGN_COMBOS_REQUIRED',row.id);
    const cuts=new Set(),required=new Set(row.comboIds);
    for (const d of row.demands) {
      keys(d,['comboId','side','x','N','Vy','Vz','T','My','Mz'],'demands');
      const cut=JSON.stringify([d.comboId,d.x,d.side]);
      requireInput(row.comboIds.includes(d.comboId)&&!cuts.has(cut)&&within(d.x,0,row.length)&&
        ['left','right','point'].includes(d.side)&&['N','Vy','Vz','T','My','Mz'].every(k=>within(d[k],-1e10,1e10)),
        'DESIGN_DEMAND_INVALID',row.id);
      requireInput(++count<=100000,'DESIGN_STATION_LIMIT');
      cuts.add(cut); combos.add(d.comboId); required.delete(d.comboId);
    }
    requireInput(row.demands.some(d=>['N','Vy','Vz','T','My','Mz'].some(k=>d[k]!==0)),'DESIGN_ZERO_DEMAND',row.id);
    requireInput(!required.size,'DESIGN_COMBO_MISSING',row.id);
  }
  return {members:schedule,steelMembers:[],excluded:[],summary:{
    method:'fixed',comboIds:[...combos].sort(),stationCount:count,combinations:[],warnings:['FIXED_ACTIONS']
  }};
}
