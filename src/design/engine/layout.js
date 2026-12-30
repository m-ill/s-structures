import {columnHints,pairFaces,combinationCount,boundColumnHints} from './columnCatalog.js';
import {columnStrainQualified} from '../rc/kdsStrain.js';
import {storedSeed} from './stored.js';
import {stableHash} from '../../core/stableHash.js';
import {requireInput,validateRc,RC_KEYS,SEED_KEYS} from './input.js';
import {steelShape,steelChoices} from './steel.js';

const pick=(row,keys)=>Object.fromEntries(keys.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));
const basic=['id','kind','length'];
const compare=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
export const sortedMembers=frame=>[...frame.members,...frame.steelMembers].sort(compare);
const defaults=(m)=>({
  fy:400,fyt:400,aggregate:20,cover:45,tolerance:5,
  diameter:m.kind==='beam'?19:22,top:3,bottom:3,side:m.kind==='column'?1:0,tie:10,spacing:150
});

function initialSpec(model,m,rule,input) {
  const base=pick(m,basic);
  if (m.shape&&['H','BOX','PIPE'].includes(m.shape)) {
    requireInput(!rule.seed,'DESIGN_SEED_STEEL',m.id);
    requireInput(!rule.deepBeam,'DESIGN_DEEP_MEMBER',m.id);
    requireInput(!rule.warping||m.shape==='H','DESIGN_WARPING_MEMBER',m.id);
    requireInput(!rule.fabrication||m.shape==='BOX'||m.shape==='PIPE'&&rule.fabrication!=='built-up',
      'DESIGN_FABRICATION_MEMBER',m.id);
    if(m.shape==='H')base.warping=rule.warping??'unknown';
    else base.fabrication=rule.fabrication??'unknown';
    return {...base,material:'steel',basis:'provided',...pick(m,['shape','fy','density','materialId']),
      ...steelShape(model,m,m.sectionId)};
  }
  const {basis,stored,locked}=input.native?storedSeed(m,model,input.settings):{basis:'schedule'};
  requireInput(!rule.warping,'DESIGN_WARPING_MEMBER',m.id);
  requireInput(!rule.fabrication,'DESIGN_FABRICATION_MEMBER',m.id);
  let clearLength=input.native?(rule.clearLength??stored?.clearLength):m.clearLength;
  if(rule.deepBeam){
    requireInput(m.kind==='beam','DESIGN_DEEP_MEMBER',m.id);
    const {load,supportMm}=rule.deepBeam;
    const clear=m.length-(load==='cantilever-uniform'?0:supportMm/1000);
    requireInput(clear>=.01&&(clearLength===undefined||Math.abs(clearLength-clear)<1e-8),
      'DESIGN_DEEP_SPAN',m.id);
    clearLength=clear;
    base.deepBeam={...rule.deepBeam};
  }
  if(m.kind==='column'){
    const blocked=model?.meta?.sstructuresDesignAssumptions?.members?.some(r=>r.id===m.id&&r.initialQualified===false);
    base.initialColumnQualified=!blocked&&columnStrainQualified(m,m.demands);
  }
  const spec={...base,basis,storedLock:!!locked,...(clearLength===undefined?{}:{clearLength}),material:'rc',b:m.b,h:m.h,fc:m.fc,...(input.native?
    {...defaults(m),...input.seed,...rule.seed,...stored,...(clearLength===undefined?{}:{clearLength})}:pick(m,[...SEED_KEYS,'centroidDepth','legs']))};
  validateRc(spec);
  return spec;
}
export const variableKeys=s=>s.material==='rc'?RC_KEYS:['sectionId'];
export const layoutKey=s=>JSON.stringify([...variableKeys(s).map(k=>s[k]),s.centroidDepth??null]);
export const sameLayout=(a,b)=>layoutKey(a)===layoutKey(b);
export const sectionChanged=(a,b)=>a.material==='rc'?a.b!==b.b||a.h!==b.h:a.sectionId!==b.sectionId;

function locksFor(s,rule,mode) {
  const keys=variableKeys(s);
  requireInput((rule.locks??[]).every(k=>keys.includes(k)),'DESIGN_LOCK_INVALID',s.id);
  return keys.filter(k=>s.storedLock||rule.locked||rule.locks?.includes(k)||mode==='evaluate'||
    (['b','h','sectionId'].includes(k)?mode==='reinforcement':mode==='section'));
}

// Automatic groups share *all* layout parameters, material properties, and
// dimensional locks. An explicit group may span different original sections.
export function createLayout(model,initial,input) {
  const {rules,settings:{mode,grouping}}=input,groups=new Map(),specs=[],assigned=new Map();
  for (const m of sortedMembers(initial)) {
    const rule=rules.get(m.id)??{},spec=initialSpec(model,m,rule,input);
    requireInput(!assigned.has(m.id),'DESIGN_MEMBER_ID_INVALID',m.id);
    const keys=variableKeys(spec);
    const linked=m.detailChannels?.length>0&&!input.settings.independentLayout;
    requireInput(!linked||!rule.group,'DESIGN_LINKED_GROUP',m.id);
    const fixed=linked?keys:locksFor(spec,rule,mode);
    const properties=pick(spec,['material','kind','fc','fy','fyt','aggregate','cover','tolerance','legs','shape','materialId']);
    const key=rule.group?'user:'+rule.group:grouping==='member'||linked||rule.locked||spec.storedLock?'member:'+m.id:
      'same:'+stableHash([properties,layoutKey(spec),fixed,m.detailChannels??[]]);
    if (!groups.has(key)) groups.set(key,{name:rule.group??'',members:[],properties,locks:{},keys});
    const group=groups.get(key);
    requireInput(JSON.stringify(properties)===JSON.stringify(group.properties),'DESIGN_GROUP_CONFLICT',m.id);
    for (const k of fixed) {
      requireInput(!Object.hasOwn(group.locks,k)||group.locks[k]===spec[k],'DESIGN_GROUP_LOCK_CONFLICT',m.id+'.'+k);
      group.locks[k]=spec[k];
    }
    group.members.push(specs.length);
    assigned.set(m.id,specs.length);
    specs.push(spec);
  }
  for(const id of rules.keys()) requireInput(assigned.has(id),'DESIGN_UNKNOWN_MEMBER',id);
  requireInput(specs.length>0,'DESIGN_NO_SUPPORTED_MEMBERS');
  const used=new Set([...groups.values()].map(g=>g.name));
  let sequence=1;
  for(const g of groups.values()) {
    if(!g.name) {
      while(used.has('G'+sequence)) sequence++;
      g.name='G'+sequence++;
    }
    g.fixed=g.keys.every(k=>Object.hasOwn(g.locks,k))&&g.members.every(i=>sameLayout(specs[i],specs[g.members[0]]));
    g.catalog=buildCatalog(model,g,specs,input);
    const c=g.catalog;
    g.symmetric=g.properties.material==='rc'&&g.properties.kind==='column'&&
      g.members.every(i=>specs[i].top===specs[i].bottom)&&
      !('top' in g.locks||'bottom' in g.locks||input.catalog.column?.top||input.catalog.column?.bottom);
    // A frozen layout is reproducible even when the input has unequal faces.
    if(g.properties.kind==='column'&&g.properties.material==='rc'&&input.settings.columnSearch==='perimeter'&&
      !g.fixed&&mode!=='section'){
      // Pairing generates new cages. An as-read unequal cage is still a
      // legitimate incumbent when it met the independent face constraints.
      g.retained=new Map(g.members.map(i=>specs[i]).filter(s=>s.top!==s.bottom&&
        g.keys.every(k=>c[k].includes(s[k]))).map(s=>[s.id,layoutKey(s)]));
      pairFaces(g,input.catalog.column);
      boundColumnHints(g,specs,input.catalog.column);
    }
    g.count=combinationCount(g);
    requireInput(g.count<=250000,'DESIGN_CATALOG_LIMIT',g.name);
  }
  return {specs,groups:[...groups.values()]};
}

function buildCatalog(model,g,specs,{catalog,settings}) {
  const first=specs[g.members[0]], result={};
  const values=k=>g.members.map(i=>specs[i][k]);
  const {span,step}=settings;
  if(first.material==='steel') {
    const explicit=catalog.steel?.sectionId;
    const choices=steelChoices(model,first,explicit);
    result.sectionId=choices.map(c=>c.sectionId).sort();
    g.shapes=new Map(choices.map(c=>[c.sectionId,c]));
  } else {
    const dims=k=>values(k).flatMap(v=>Array.from({length:2*span+1},(_,i)=>v+(i-span)*step))
      .filter(v=>v>=150&&v<=5000);
    const hints=first.kind==='beam'?
      {diameter:[16,19,22,25],top:[2,3,4,5],bottom:[2,3,4,5],side:[0,1]}:
      {diameter:[19,22,25,29],top:[2,3,4,5],bottom:[2,3,4,5],side:[0,1,2,3]};
    // Extend the default count range with two width-scaled pitches for
    // broad sections. These are search hints, never clearance criteria.
    const width=Math.max(...values('b'));
    if(width>=500) {
      const hintCounts=[85,65].map(p=>Math.min(30,Math.round(width/p)));
      for(const key of ['top','bottom'])hints[key].push(...hintCounts);
      if(first.kind==='beam')hints.diameter.push(29,32);
    }
    if(first.kind==='column'&&settings.columnSearch==='perimeter')columnHints(hints,k=>
      Object.hasOwn(g.locks,k)?[g.locks[k]]:catalog.column?.[k]??dims(k));
    if(first.kind==='beam'&&settings.crackEnvironment){
      const depth=Math.max(...values('h'));
      if(depth+step*span>900)hints.side=[100,140].map(p=>Math.min(20,Math.ceil(depth/p)));
    }
    // Add placement reserve without quietly reducing a specified cover.
    const required=(first.fc>=40?30:40)+first.tolerance;
    const cover=settings.adjustCover&&first.cover<required?[required]:[];
    const ranges={b:dims('b'),h:dims('h'),...hints,tie:[10,13],spacing:[75,100,125,150,200],cover};
    for(const k of RC_KEYS) {
      const explicit=catalog[first.kind]?.[k];
      result[k]=[...new Set(explicit??[...values(k),...ranges[k]])].sort((a,b)=>a-b);
    }
  }
  for(const [k,v] of Object.entries(g.locks)){
    requireInput(result[k].includes(v),'DESIGN_LOCK_OUTSIDE_CATALOG',g.name+'.'+k);
    result[k]=[v];
  }
  return result;
}

export function* candidates(group,prior) {
  const {catalog:c}=group;
  if(prior.material==='steel') {
    for(const id of c.sectionId)yield group.shapes.get(id);
    return;
  }
  for(const b of c.b) for(const h of c.h)
    for(const diameter of c.diameter) for(const top of c.top) for(const bottom of c.bottom) {
      if(group.symmetric&&top!==bottom)continue;
      for(const side of c.side) for(const tie of c.tie) for(const spacing of c.spacing) for(const cover of c.cover)
        yield {b,h,diameter,top,bottom,side,tie,spacing,cover};
    }
}
export function withLayout(spec,change) {
  const next={...spec,...change};
  // Measured centres belong to the as-read layout only. A new bar size,
  // hoop or geometry gets a complete re-layout, never the old centroid.
  if (['diameter','tie','b','h','top','bottom','side','cover'].some(k=>next[k]!==spec[k])) delete next.centroidDepth;
  return next;
}

export function outsideCatalog(group,spec) {
  if(group.retained?.get(spec.id)===layoutKey(spec))return false;
  return group.keys.some(k=>!group.catalog[k].includes(spec[k]))||
    group.symmetric&&spec.top!==spec.bottom&&!group.fixed;
}
