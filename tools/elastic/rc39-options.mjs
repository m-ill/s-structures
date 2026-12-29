// Recompute a compact shortlist, not the full exploratory search. No bar
// or soil check for a different geometry can be reused from the trial.
import assert from 'node:assert/strict';
import {trial39,dims39,C39} from '../../src/design/rc39/model.js';
import {bars39} from '../../src/design/rc39/anchor.js';
import {baseRcFrame} from '../../src/design/rc31/profile.js';
import {RC31_PRELIMINARY} from '../../src/design/rc31/model.js';
import {studyOptions} from '../../src/design/rc31/rc35Models.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {frameScope} from '../../src/design/rc31/rc37Scope.js';
const cases=[
 ['uniform',900,Array(3).fill([265,710,265,690])],
 ['narrow',850,dims39],
 ['wide',950,dims39],
 ['A',900,[[250,695,290,685],[280,735,250,685],[250,750,295,690]]],
 ['B',900,[[250,695,290,685],[280,735,250,685],[255,745,295,690]]],
 ['C39',900,dims39]
];
function evaluate([name,b,dims]){
 const span=Math.min(...dims.map((p,i)=>(3400-b)/4-(p[3]/2+bars39('Y',i+1).at(-1).y+13)));
 if(span<0)return {name,b,dims,span,selected:false,qualification:false,reason:'CLEAR_SPAN_TRIAL'};
 const model=trial39();
 const cfg={...RC31_PRELIMINARY,...studyOptions('R35'),columnWidth:b/1000,roofHead:.12};
 for(const [id,v]of Object.entries(cfg.beamDimensions)){
  const p=dims[Number(id[2])-1],j=id[1]==='X'?0:2;
  v.B=p[j];v.H=p[j+1];
 }
 const geometry=baseRcFrame(cfg);
 for(const k of ['sections','loads','materials','nodes','loadCombinations'])model[k]=geometry[k];
 for(const m of model.members)m.secId=geometry.members.find(v=>v.id===m.id).secId;
 for(const joint of model.designDetails.connections){
  joint.jointWidth=joint.jointDepth=b/1000;
  const p=dims[Number(joint.nodeId[1])-1];
  joint.jointPanelHeight=Math.max(p[1],p[3])/1000;
 }
 for(const f of model.designDetails.foundations)f.columnWidth=f.columnDepth=b/1000;
 const source=frameHash(model);
 if(name==='C39')assert.equal(source,C39);
 const r=frameScope(model,source);
 const values=v=>[v.basic.over,v.all.over,v.all.faceOver,v.all.endOver,v.all.over5];
 return {name,b,dims,x:values(r.direct),y:values(r.sway),span,selected:name==='C39',qualification:false};
}
const results=cases.map(x=>{const r=evaluate(x);console.log(r.name,r.x,r.y,r.span);return r;});
const selected=results.at(-1);
assert.deepEqual(selected.x,[686,3796,0,0,0]);
assert.deepEqual(selected.y,[432,2636,0,0,0]);
assert.ok(selected.span>=0&&results[2].span<0);
