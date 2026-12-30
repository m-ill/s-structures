// Exercise the actual field reader with plain controls, without DOM or network dependencies.
import assert from 'node:assert/strict';
import {DESIGN_VERSION as version,runDesign,verifyDesign} from '../../src/design/engine/index.js';
import {designInput} from '../../src/design/engine/input.js';
import {stableHash} from '../../src/core/stableHash.js';
import {designExample} from '../../src/ui/design/examples.js';
import {fill,requestFrom,setMemberRule} from '../../src/ui/design/form.js';

function controls(q){
  const doc={createElement:()=>({ownerDocument:doc,dataset:{},append(){},appendChild(){},replaceChildren(){},
    get value(){return this.raw??'';},set value(v){this.raw=String(v);},
    querySelectorAll:()=>[],checkValidity:()=>true,focus(){}})};
  const fields=new Map();
  function get(k){
    if(!fields.has(k))fields.set(k,doc.createElement());
    return fields.get(k);
  }
  designInput(q);
  const form=fill(get,q);
  const read=()=>requestFrom(get,form);
  return {form,get,read};
}
function roundtrip(q){
  const saved=structuredClone(q),{form,get,read}=controls(q);
  const output=read();designInput(output);
  assert.deepEqual(output,saved);assert.equal(stableHash(output),stableHash(q));
  assert.notEqual(output,q);
  get('target').value='0.91';
  const revised=read();
  assert.equal(revised.settings.target,.91);assert.notEqual(stableHash(revised),stableHash(q));
  get('target').value='1';assert.deepEqual(read(),saved);
  assert.deepEqual(q,saved);
  return {form,get,read};
}
for(const name of ['column','deep','torsion']){
  const q=designExample(name),{form,get,read}=roundtrip(q);
  const recorded=runDesign(q);verifyDesign(recorded,read());
  get('span').value='0';assert.equal(read().settings.span,0);
  assert.throws(()=>verifyDesign(recorded,read()),{code:'DESIGN_INPUT_CHANGED'});
  get('span').value='1';verifyDesign(recorded,read());
  if(name==='column'){
    setMemberRule(form,0,'locks',['tie']);assert.deepEqual(read().members,[{id:'C1',locks:['tie']}]);
    setMemberRule(form,0,'locks',null);assert.deepEqual(read(),q);
    get('spacing').value='125';assert.deepEqual(read().seed,{spacing:125});
  }
}

const native=designExample('column');
delete native.analysis;delete native.settings;delete native.catalog;
const {get,read}=roundtrip(native);
for(const literal of ['null','[]','0']){
  get('catalog').value=literal;
  assert.throws(()=>designInput(read()),{code:'DESIGN_OBJECT_REQUIRED'});
}
const explicit={...native,settings:{target:1,span:0,maxMovementMm:null,beamEndSpacing:false,
  compareGoals:false,refineNearby:false,prices:{concrete:120,steel:10,rebar:8}},
  seed:{spacing:150,cover:45},catalog:{},analysis:{selfWeight:'native',deadCaseId:'D'},members:[]};
roundtrip(explicit);
const deep=designExample('deep');
deep.model.loadCases.push({id:'D2',name:'other',type:'dead'});
const fields=controls(deep);
assert.throws(fields.read,/고정하중 케이스/);
for(const id of ['D','D2']){
  fields.get('dead').value=id;
  assert.deepEqual(fields.read().analysis,{selfWeight:'delta',deadCaseId:id});
}
const fixed={version,actionScope:'strength-cuts-mm-m-kN-MPa',
  schedule:[{id:'C',kind:'column',b:500,h:500,fc:35,fy:400,fyt:400,cover:45,aggregate:20,tolerance:0,
    diameter:22,top:3,bottom:3,side:1,tie:10,spacing:100,length:3,comboIds:['U'],
    demands:[{comboId:'U',side:'point',x:0,N:-500,Vy:0,Vz:0,T:0,My:0,Mz:15}]}]};
roundtrip(fixed);
roundtrip({...fixed,settings:{mode:'both',columnSearch:'perimeter',fixedColumnTrials:500,
  deflectionLimit:null,columnStrain:'conservative'}});
console.log('Design form request hashes, explicit defaults, edits and dead-case selection passed.');
