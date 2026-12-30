// A simply supported H section with simultaneous triangular loads in two
// directions. The controlling interaction lies between both moment extrema
// and the ordinates of the 21- and 81-station grids.
import assert from 'node:assert/strict';
import {createModel} from '../../src/core/model.js';
import {runDesign,DESIGN_VERSION} from '../../src/design/engine/index.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';

const close=(u,v)=>assert.ok(Math.abs(u-v)<1e-10*Math.max(1,Math.abs(v)),u+' vs '+v);
const L=5,z=17.1,y=4.28;
function request(stations,{mode='evaluate',axial=0,reverse=false,uniform=false}={}){
 const m=createModel();
 Object.assign(m.analysisSettings,{includeSelfWeight:false,shearDeformation:false,memberStations:stations});
 m.nodes=[{id:'A',x:0,y:0,z:0,support:'pin'},
  {id:'C',x:L,y:0,z:0,support:'custom',fix:[false,true,true,false,false,false]}];
 m.members=[{id:'B',n1:'A',n2:'C',matId:'steel',secId:mode==='evaluate'?'h300':'h250',type:'frame'}];
 m.loads=[{id:'z',type:'udl',member:'B',w:z,dir:'-z',shape:uniform?'uniform':'asc',case:'L'},
  {id:'y',type:'udl',member:'B',w:reverse?-y:y,dir:'-y',shape:uniform?'uniform':'desc',case:'L'}];
 if(axial)m.loads.push({id:'axial',type:'udl',member:'B',w:axial,dir:'-x',case:'L'});
 m.loadCombinations=[{id:'S',name:'service',type:'service',factors:{D:1,L:1}}];
 return {version:DESIGN_VERSION,model:m,analysis:{selfWeight:'add'},settings:{mode,deflectionLimit:100},
  catalog:{steel:{sectionId:['h250','h300','h400']}}};
}

// H300 catalog A, elastic moduli, density, and allowable stress in kN,m.
// Mz=q L² t(1-t)/2 + z L² (t-t³)/6, |My|=y L² t(1-t)(2-t)/6.
// |N|=|axial| L (1-t). Solve the interaction derivative independently.
function oracle(axial=0){
 const q=.004678*7.85*9.80665,Pa=.004678*156700,Maz=.000481*156700,May=.0000677*156700;
 const a=.5*(-z/Maz+y/May),b=-q/Maz-y/May,c=(q/2+z/6)/Maz+y/(3*May)-Math.abs(axial)/(L*Pa);
 const t=2*c/(-b+Math.sqrt(b*b-4*a*c));
 assert.ok(t>0&&t<1&&2*a*t+b<0);
 const Mz=L**2*(q*t*(1-t)/2+z*t*(1-t*t)/6);
 const My=L**2*y*t*(1-t)*(2-t)/6,N=Math.abs(axial)*L*(1-t);
 return {x:L*t,Mz,My,N,ratio:N/Pa+Mz/Maz+My/May};
}
for(const [stations,axial,reverse] of [[21,0,false],[81,0,false],[21,10,false],[21,-10,true]]){
 const r=runDesign(request(stations,{axial,reverse}));
 const c=r.after.rows[0].checks.find(c=>c.id==='steel-interaction'),ref=oracle(axial);
 assert.equal(c.at.comboId,'S');
 close(c.at.x,ref.x);
 for(const key of ['N','My','Mz'])close(Math.abs(c.at[key]),ref[key]);
 close(c.ratio,ref.ratio);
 assert.equal(c.status,'NG');
 assert.equal(r.status,'NG');
}
for(const n of [21,81]){
 const r=runDesign(request(n,{mode:'section'}));
 assert.equal(r.status,'OK');
 assert.equal(r.after.rows[0].spec.sectionId,'h400');
 assert.ok(r.replayed);
 assert.equal(r.catalogReview.total,3);
 assert.equal(r.catalogReview.checked,3);
 assert.equal(r.catalogReview.scope,'all');
 const q=request(n,{mode:'section'});
 q.settings.maxTrials=2;
 q.settings.refineNearby=true;
 const x=runDesign(q);
 assert.equal(x.catalogReview.scope,'nearby');
 assert.equal(x.catalogReview.checked,2);
 assert.equal(x.truncated,true);
 assert.equal(x.after.rows[0].spec.sectionId,'h400');
}

// Both moment extrema coincide for uniform loads. A duplicate service
// point would perturb the station list and the action hash needlessly.
const req=request(21,{uniform:true});
req.model.loadCombinations.push({id:'U',name:'strength',type:'strength',factors:{D:1,L:1}});
const {demands}=analyzeFrame(req.model,[],req.analysis).steelMembers[0];
const cuts=id=>demands.filter(t=>t.comboId===id).map(t=>[t.x,t.side,t.N,t.My,t.Mz]);
assert.ok(cuts('U').length>=21);
assert.deepEqual(cuts('S'),cuts('U'));
console.log(JSON.stringify({suite:'steel-interaction-extrema',peak:oracle(),ok:true}));
