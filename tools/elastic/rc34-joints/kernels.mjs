// Compare the independent principal-plane Python audit against individual
// numerical kernels. Report production eligibility separately and make no
// change to the shared frame, sections, support rules or source gates.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=p=>import(pathToFileURL(resolve('src',p)).href);
const {frameHash}=await load('design/rc31/analysis.js');
const {resolveSectionRecord,resolveMaterialRecord}=await load('materials/registry.js');
const {kdsStressBlock}=await load('design/rc/kdsStrength.js');
const {seismicMembers,sectionProbe}=await load('design/rc31/rc34SeismicJointSection.js');
const {jointAnchorageEvidence}=await load('design/rc31/rc34SeismicJointAnchorage.js');
const {jointShearTrial}=await load('design/rc31/rc34SeismicJointShear.js');
const [source,out,target,...runs]=process.argv.slice(2);
assert(/^(P|T|W|J0|S40|C675)$/.test(target)&&runs.every(k=>['linear','direct'].includes(k)));
const here=pathToFileURL(resolve(out)+sep);
const folder=pathToFileURL(resolve(source,'fit'+target)+sep);
const read=(root,file)=>JSON.parse(fs.readFileSync(new URL(file,root)));
const model=read(folder,'test-book.json').pages[0].model;
const hash=frameHash(model);
assert.equal(target==='C675',hash==='9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3');
const obs=read(here,target+'-material-static.json');
assert.equal(obs.sourceHash,hash);
const output={sourceHash:hash,scope:'individual numerical kernels only',designTransferAllowed:false};
try{output.recognizedMemberCount=seismicMembers(model).size;}catch(e){output.existingScopeError=e.message;}
const material=k=>resolveMaterialRecord(model,k);
const nodes=new Map(model.nodes.map(v=>[v.id,v]));
const joints=new Map(model.designDetails.connections.map(v=>[v.nodeId,v]));
const members=new Map();
const probe=sectionProbe();
for(const x of model.members){
 const d=model.designDetails.reinforcement.find(t=>t.memberId===x.id);
 const r=resolveSectionRecord(model,x.secId);
 const {B,H}=r.properties;
 const fc=material(x.matId).strength.concrete.fck;
 const law=kdsStressBlock(fc);const code=obs.stressBlock[String(fc)];
 for(const k of ['alpha','beta','epscu'])assert.equal(code[k],law[k]);
 assert.equal(code.stressMPa,law.alpha*fc);
 const steel=material(d.barMaterialId),tie=material(d.stirrupMaterialId);
 const [p,q]=[x.n1,x.n2].map(n=>nodes.get(n));
 const column=x.id[0]==='C',panel=column?'jointPanelHeight':'jointWidth';
 const clear=Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z)-[p,q].reduce((sum,node)=>sum+(joints.get(node.id)?.[panel]??0)/2,0);
 const axes=column?['X','Y']:[x.id[1]];
 const m={id:x.id,B,H,fc,fy:steel.strength.steel.Fy,Es:steel.elastic.E,
   fyt:tie.strength.steel.Fy,cover:d.cover,tie:d.stirrups,bars:d.bars,axes,column,
   loads:model.loads.filter(z=>z.member===x.id),clear,axialLimit:B*H*fc*100};
 members.set(x.id,m);
}
const anchors=jointAnchorageEvidence(model,members);
const a=obs.anchorage,trial=a.scenarios.nominal;
assert.equal(anchors.straightBars,a.straight);assert.equal(anchors.throughPairs,a.throughPairs);
const statistics={};
function match(k,one,two,eps){
 const error=Math.abs(one-two);statistics[k]=Math.max(statistics[k]??0,error);
 assert(Number.isFinite(error)&&error<=eps,k+' gap '+error+' vs limit '+eps);
}
match('tension',anchors.tension.ratio,trial.worstTension.ratio,1e-10);
match('compression',anchors.compression.compressionRatio,trial.worstCompression.compressionRatio,1e-10);
match('through',anchors.crossing.ratio,a.throughRatio,1e-10);
const distinct=new Map();
function compare(a,b,id){
 for(const side of ['negative','positive']){
  for(const field of ['probable','design']){
   const choices=b[side].distinctRoots?.[field]??[{moment:b[side][field],depth:b[side].neutralDepth}];
   const difference=q=>field==='probable'?Math.abs(a[side].neutralDepth-q.depth):Math.abs(a[side][field]-q.moment);
   const active=choices.reduce((r,t)=>difference(r)<=difference(t)?r:t);
   if(choices.length>1)distinct.set([id,side,field].join('-'),{
    id,side,field,choice:choices.indexOf(active),alternatives:choices,
    momentAboveLowest:a[side][field]-choices[0].moment,
    depthChange:active.depth-choices[0].depth});
   match(field,a[side][field],active.moment,.002);
   if(field==='probable')match('neutralDepth',a[side].neutralDepth,active.depth,.00001);
  }
  for(const field of ['d','tensionArea'])match(field,a[side][field],b[side][field],.00001);
  assert.equal(a[side].tensionBars,b[side].tensionBars);
 }
}
for(const q of Object.values(obs.beamGroups)){
 const m=members.get(q.example);compare(probe(m,0)[m.axes[0]],q.section,m.id);
}
output.beamGroups=Object.keys(obs.beamGroups).length;
output.staticErrors={...statistics};output.runs={};
for(const run of runs){
 const results=read(here,target+'-material-'+run+'.json');
 const book=read(folder,run+'.json');
 assert.equal(results.sourceHash,hash);assert.equal(book.sourceHash,hash);
 const checks=[];
 for(const o of results.representative){
  const m=members.get(o.member);
  const combo=model.loadCombinations.find(v=>v.id===o.combo);
  const force=book.responses.find(r=>r.id===o.combo).forces.find(r=>r.id===m.id);
  const sec=probe(m,m.column?force.N:0)[o.axis];
  compare(sec,o.section,m.id);
  const cage=m.column?{spacing:.070,legs:5}:{spacing:m.clear/(m.id[1]==='X'?60:42),legs:2};
  const v=jointShearTrial(m,o.axis,combo,force,sec,cage);
  match('Ve',v.Ve,o.Ve,.002);match('torsion',v.torsion.ratio,o.torsion,1e-8);
  match('perimeter',v.perimeter.ratio,o.perimeter,3e-6);
  if(v.ratio!==null)match('ratio',v.ratio,o.ratio,3e-6);
  checks.push({id:o.member,axis:o.axis,combo:o.combo,ratio:v.ratio});
 }
 assert.equal(checks.length,57);
 output.runs[run]={checked:checks.length,unresolved:checks.filter(z=>z.ratio===null),maxAbsoluteErrors:{...statistics}};
}
output.distinctRoots=[...distinct.values()];
output.singleRootAgreement=output.distinctRoots.every(r=>r.choice===0);
fs.writeFileSync(new URL(target+'-kernel.json',here),JSON.stringify(output,null,2)+'\n',{flag:'wx'});
console.log(target,JSON.stringify(output));
