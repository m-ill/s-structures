// Three frozen RC34 examples plus a separate, unadopted comparison.
// Never import the document being edited or promote a study to a design.
import {createRc31Model} from './model.js';
import {referenceCentres} from './rc35Centres.js';
import {frameHash} from './analysis.js';
import {eccentricModel} from './rc34Seismic.js';

export const RC35_FRAMES=Object.freeze({
 detail:'5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948',
 S40:'8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358',
 C675:'9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3',
 R35:'2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59'
});
export function require35(ok,label){
 if(!ok)throw Error('RC35_'+label);
}

export function studyOptions(trial='detail'){
 require35(typeof trial==='string'&&Object.hasOwn(RC35_FRAMES,trial),'MODEL');
 const variant=trial==='R35',large=trial==='C675'||variant;
 const config={
  columnWidth:large?.675:.66,beamDepthY:.68,fck:40,mainX:13,sideX:13,sideY:13,
  footingWidth:3.178,footingThickness:.585,footingEmbedment:.40,footingBottomSpacing:95,
  rc34Layout:true,footingCover:.09,footingTopSpacing:142,footingMaterialId:'RC31-FC40@1',
  rc34Plane:.024,rc34CoverX:.052,rc34CoverY:.042
 };
 if(trial!=='detail'){
  const all={};
  for(let i=1;i<=3;i++){
   const B=i===1?260:i===2&&!large?272:274;
   const H=variant?[810,835,840][i-1]:i===3?840:i===1&&!large?819:820;
   for(const j of [0,1,2])all['BX'+i+j]={B,H,fck:40};
   for(const j of [0,1])for(const k of [0,1])
    all['BY'+i+j+k]=variant?{B:[266,265,266][i-1],H:i===1?660:680,fck:40}:
     {B:[260,265,266][i-1],H:i<3?665:large?680:682,fck:40};
  }
  config.beamDimensions=all;
 }
 return config;
}

export function studyFrame(trial='detail'){
 const m=createRc31Model(studyOptions(trial));
 // The iterative spatial fit differs by a few picometres across JS
 // engines. Restore only these frozen fixtures' recorded centres, after
 // checking every generated point. The complete identity still has to match.
 for(const d of m.designDetails.reinforcement){
  const fixture=referenceCentres(trial,d.memberId);
  require35(fixture?.length===d.bars.length,'BAR_COUNT');
  d.bars.forEach((bar,i)=>{
   const [y,z]=fixture[i];
   require35(Math.max(Math.abs(y-bar.y),Math.abs(z-bar.z))<=1e-10,'BAR_POSITION');
   bar.y=y;bar.z=z;
  });
 }
 require35(frameHash(m)===RC35_FRAMES[trial],'SOURCE_CHANGED');
 return m;
}

// Expand only the example's D,L,S,W,E families. Drop non-dead terms
// independently and deduplicate physical factor vectors, not their names.
// Negative directions are distinct load patterns, not negative factors.
export function extraFactors(model){
 const base=model.loadCombinations.filter(c=>c.type==='strength');
 const key=f=>JSON.stringify(Object.entries(f).sort(([a],[b])=>a<b?-1:a>b?1:0));
 const ids=new Set(base.map(c=>key(c.factors))),extra=[];
 const directions=kind=>['X','Y'].flatMap(d=>[kind+d,kind+d+'-NEG']);
 const family=(eq,D,options)=>{
  const terms=Object.entries(options);
  for(let mask=0;mask<(1<<terms.length);mask++){
   const factors={D};
   for(const [i,[name,value]]of terms.entries())if(mask&(1<<i))factors[name]=value;
   const signature=key(factors);
   if(ids.has(signature))continue;
   ids.add(signature);
   const label=Object.entries(factors).map(([id,v])=>id+(v===1?'':v)).join('_');
   extra.push({id:'K'+eq+'_'+label,type:'strength',factors});
  }
 };
 family(1,1.4,{});
 family(2,1.2,{L:1.6,S:.5});
 family(3,1.2,{S:1.6,L:1});
 for(const w of directions('W')){
  family(3,1.2,{S:1.6,[w]:.5});
  family(4,1.2,{[w]:1,L:1,S:.5});
  family(6,.9,{[w]:1});
 }
 for(const e of directions('E')){
  family(5,1.2,{[e]:1,L:1,S:.2});
  family(7,.9,{[e]:1});
 }
 require35(ids.size===60&&extra.length===42,'LOAD_VECTORS');
 return extra;
}

export function studyCases(model,extended=false){
 const nominal=model.loadCombinations.filter(r=>r.type==='strength');
 const cases=[],shifts=new Map();
 function add(combo,offset=0){
  const [pattern]=Object.keys(combo.factors).filter(id=>/^E[XY](-NEG)?$/.test(id));
  let current=model;
  if(offset){
   require35(pattern&&combo.factors[pattern]===1,'EARTHQUAKE');
   const key=pattern+'|'+offset;
   if(!shifts.has(key))shifts.set(key,eccentricModel(model,pattern,offset));
   current=shifts.get(key);
  }
  cases.push({model:current,combo,comboId:combo.id,offset});
 }
 for(const c of nominal)add(c);
 for(const c of nominal)if(c.id.includes('-E'))for(const offset of [-.05,.05])add(c,offset);
 require35(cases.length===34&&nominal.length===18,'LOAD_COUNT');
 if(extended){
  const added=extraFactors(model);
  for(const c of added)add(c);
  for(const c of added)if(Object.keys(c.factors).some(id=>/^E[XY]/.test(id)))
   for(const offset of [-.05,.05])add(c,offset);
  require35(cases.length===100,'ADDITIONAL_COUNT');
 }
 return cases;
}
