// A 6 m cantilever with prescribed resultants about the global origin.
// Keep the independently integrated forces separate from nodal actions.
import assert from 'node:assert/strict';
import {createModel,migrateToCurrent} from '../../src/core/model.js';
import {stableHash} from '../../src/core/stableHash.js';
import {solveProject} from '../../src/design/project/analysis.js';
import {balance} from '../../src/design/project/balance.js';
import {projectRequest,runProject,verifyProject} from '../../src/design/project/workflow.js';

const zero=[0,0,0,0,0,0];
const close=(a,b)=>{
 assert.equal(a.length,b.length);
 for(const [i,v] of b.entries())assert.ok(Math.abs(a[i]-v)<1e-7*Math.max(1,Math.abs(v)),a+' vs '+b);
};
const options={progress(){}};
function beam(loads,factor=1) {
 const m=createModel();
 Object.assign(m.analysisSettings,{includeSelfWeight:false,pDeltaMethod:'off'});
 m.nodes=[{id:'a',x:0,y:0,z:0,support:'fixed'},{id:'b',x:6,y:0,z:0,support:null}];
 m.members=[{id:'B',n1:'a',n2:'b',type:'frame',matId:'concrete',secId:'rc3050'}];
 m.loadCombinations=[{id:'S',type:'service',name:'S',factors:{L:factor}}];
 m.loads=loads.map((l,i)=>({id:'Q'+i,case:'L',...l.node?{}:{member:'B'},...l}));
 return migrateToCurrent(m);
}
const solve=async m=>(await solveProject(m,'model',options)).byCombo.S;
async function check(m,expected,direct=zero) {
 const before=stableHash(m),s=await solve(m),t=balance(m,s);
 assert.equal(stableHash(m),before);
 assert.ok(t.checkedNodes&&t.checkedLoad);
 assert.deepEqual(t.unverifiedLoadIds,[]);
 close(t.load,expected);
 close(t.reaction,expected.map(x=>-x));
 close(t.nodes.find(n=>n.nodeId==='b').direct,direct);
 close(t.nodes.find(n=>n.nodeId==='a').direct,zero);
 return s;
}

const point={type:'point',dir:'-z',P:7,t:.372};
for(const t of [0,.372,1])await check(beam([{...point,t}]),[0,0,-7,0,42*t,0]);
await check(beam([{type:'point',P:10,t:.25,direction:[0,3,-4]}],-1.5),[0,-9,12,0,-18,-13.5]);
await check(beam([{type:'point',P:10,t:.25,dir:'-y',coordinate:'local'}]),[0,0,-10,0,15,0]);
const rotated=beam([{type:'point',P:10,t:.25,dir:'-y',coordinate:'local'}]);
rotated.members[0].localAxis={roll:90};
await check(rotated,[0,10,0,0,0,15]);
const shifted=beam([point]);
for(const n of shifted.nodes){n.x+=3;n.y-=2;n.z+=4;}
await check(shifted,[0,0,-7,14,21+42*.372,0]);

for(const at of [0,.4,1])
 await check(beam([{type:'mmoment',at,M:6,axis:'z'}]),[0,0,0,0,-6,0]);
await check(beam([{type:'mmoment',M:8,at:.32,direction:[0,3,-4]}]),[0,0,0,0,4.8,-6.4]);
await check(beam([point,{type:'nodal',node:'b',P:5,dir:'+y'},
 {type:'nmoment',node:'b',axis:'x',M:2}]),[0,5,-7,2,42*.372,30],[0,5,0,2,0,0]);

for(const [load,force,moment] of [
 [{type:'udl',w:4},24,72],
 [{type:'udl',w:4,shape:'asc'},12,48],
 [{type:'udl',w:4,shape:'desc'},12,24],
 [{type:'udl-partial',w:4,from:.25,to:.75},12,36],
 [{type:'trapezoid',w1:2,w2:6,from:.25,to:.75},12,39],
 // Equal-and-opposite triangular halves, each 2.25 kN with a 2 m arm.
 [{type:'trapezoid',w1:3,w2:-3,from:.25,to:.75},0,-4.5]
])await check(beam([{...load,dir:'-z'}]),[0,0,-force,0,moment,0]);
const weighted=beam([{type:'udl',w:1,dir:'-z'}]);
weighted.analysisSettings.includeSelfWeight=true;
weighted.loadCombinations[0].factors.D=1;
const gravity=6*(1+.3*.5*2.4*9.80665);
await check(weighted,[0,0,-gravity,0,3*gravity,0]);
const direct=beam([point]);
direct.analysisSettings.pDeltaMethod='direct';
await check(direct,[0,0,-7,0,42*.372,0]);

// A moved force has an unchanged resultant force but a different moment.
const m=beam([point]),set=await solve(m);
assert.throws(()=>balance(beam([{...point,t:.62}]),set),{code:'PROJECT_TRANSFER_MISMATCH'});
// A large survey origin generates a large moment. It must not relax the
// comparison tolerance on the corresponding force.
const far=beam([point]);
for(const n of far.nodes)n.x+=1e6;
const scaled=await solve(far);
scaled.summary.totalLoadResultant[2]+=.5;
assert.throws(()=>balance(far,scaled),{code:'PROJECT_TRANSFER_MISMATCH'});
for(const load of [{...point,t:-.01},{...point,t:1.1},{...point,t:NaN},
 {type:'udl-partial',dir:'-z',w:3,from:.5,to:.5},
 {type:'trapezoid',dir:'-z',w1:2,w2:2,from:0,to:1.2}])
 await assert.rejects(solve(beam([load])),{code:'PROJECT_INVALID_MODEL'});

// Unsupported actions remain in the analysis. They cannot qualify the
// independent load check, and only active combination terms are reported.
const offset=beam([point]);
offset.members[0].endOffset={i:.1,j:.2};
const heat={type:'temperature',dT:10,alpha:1e-5};
for(const unsupported of [offset,beam([heat]),beam([{...point,at:.7}])]){
 const t=balance(unsupported,await solve(unsupported));
 assert.equal(t.checkedLoad,false);
 assert.deepEqual(t.unverifiedLoadIds,['Q0']);
}
const inactive=beam([point,{...heat,case:'D'}]);
await check(inactive,[0,0,-7,0,42*.372,0]);
const request=projectRequest(beam([point,heat]));
const review=await runProject(request);
verifyProject(review,request);
assert.ok(review.base.issues.some(i=>i.code==='PROJECT_LOAD_REVIEW'));
assert.deepEqual(review.base.traces[0].unverifiedLoadIds,['Q1']);
assert.equal(review.designTransferAllowed,false);
console.log('Project balance checked: member and nodal forces, couples, linear patches, signed factors, unsupported cases and load transfer mismatches.');
