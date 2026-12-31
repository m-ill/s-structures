import assert from 'node:assert/strict';
import {boundaryStudy} from '../../src/design/garage/boundaryStudy.js';

const rect=h=>[[-2000,-2000],[2000,-2000],[2000,h],[-2000,h]];
const mat={id:'T',polygon:rect(2000),depth:800,fck:26,unitWeight:22.5,diameter:400};
const source='Synthetic example';
const piles=[-1000,1000].flatMap(y=>[-1000,1000].map(x=>({
  x,y,reference:{page:5,combination:'D+L',printed:400}
})));
const patch={id:'pad',zone:'L',uniform:true,x:0,y:0,area:4,q:{D:20,L:8},
  region:[[-1000,-1000],[1000,-1000],[1000,1000],[-1000,1000]]};
const service={selfWeight:288,input:{N:1285},N:1573};
const row={id:'T',plate:{k0:90000},direct:[patch],cases:{service},
  sourceActions:[{id:'a',x:0,y:0,N:1257,Mx:0,My:0}]};
const v={foundations:{rows:[row]}};
const edit={id:'pad',zone:'H'};
const g={matAnalysis:{h:1,fine:.5},piles:{mats:[mat],supportPlans:[{id:'T',servicePage:5,piles}]},
  zones:[{id:'H',depth:0,wet:0,finish:3,soil:0,live:19}],
  boundaryStudies:[{id:'T',source,page:5,
    outlines:[{id:'extension',source,polygon:rect(2500)}],
    boundaries:[{id:'edge',source,points:[[-1000,2000],[1000,2000]]},
      {id:'dup',source,points:[[0,2000],[0,2000]]}],
    variants:[{},{boundary:'edge'},{replace:edit},{zone:'H'},{outline:'extension',ratio:2},
      {replace:edit,zone:'H'},{outline:'extension',boundary:'edge'},{boundary:'dup'},
      {replace:{id:'bad',zone:'H'}}].map((p,i)=>({id:'option-'+i,label:'Case '+i,source,...p}))}]};
const original=structuredClone({g,v});
const report=boundaryStudy(g,v)[0],a=report.variants;
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y);
assert.deepEqual({g,v},original);
assert.deepEqual(boundaryStudy({},v),[]);
assert.equal(report.designTransferAllowed,false);
assert.equal(a[0].points,4);
assert.equal(a[0].edgePoints,0);
near(a[0].weight,288);
near(a[0].total,1573);
near(a[0].observedN,1600);
near(a[0].meanAbs,6.75);
near(a[0].medianRelative,6.75/400);
for(const p of a[0].positions) near(p.computed,1573/4);
assert.equal(a[1].edgePoints,2);
assert.ok(a[1].edgeN>0);
near(a[1].observedN,1600);
near(a[2].directN,88);
near(a[3].directN,352);
near(a[4].weight,324);
near(a[4].k,180000);
near(a[4].originalArea,16);
near(a[4].area,18);
for(const q of a.slice(0,5)){
  assert.equal(q.designTransferAllowed,false);
  assert.equal(q.status,'NOT_CHECKED');
  assert.ok(q.equilibrium<1e-7);
  near(q.pileN+q.edgeN,q.total);
  near(q.frameN+q.directN+q.weight,q.total);
}
for(const q of a.slice(5)){
  assert.ok(q.holds.length);
  assert.equal(q.positions,undefined);
}
const changed=structuredClone(g);
changed.piles.supportPlans[0].piles[0].reference.printed=-100;
const next=boundaryStudy(changed,v)[0].variants;
for(const [i,q] of next.slice(0,5).entries()){
  assert.deepEqual(q.positions.map(p=>p.computed),a[i].positions.map(p=>p.computed));
  assert.deepEqual(q.edgeReactions,a[i].edgeReactions);
  near(q.observedN,1100);
}
const invalid=structuredClone(v);
invalid.foundations.rows[0].cases.service.N++;
assert.ok(boundaryStudy(g,invalid)[0].variants.every(q=>q.positions===undefined));
function reject(change){
  const input=structuredClone(g),spec=input.boundaryStudies[0];
  spec.variants=[spec.variants[1]];
  change(input,spec);
  const [q]=boundaryStudy(input,v);
  assert.equal(q.designTransferAllowed,false);
  assert.ok(q.holds?.length||q.variants.length>0&&q.variants.every(a=>a.holds.length&&!a.positions));
}
reject(z=>z.boundaryStudies={});
reject(z=>z.boundaryStudies.push(z.boundaryStudies[0]));
reject((z,s)=>s.variants=null);
reject((z,s)=>s.variants=[null]);
reject((z,s)=>s.variants.push(s.variants[0]));
reject((z,s)=>s.boundaries.push(s.boundaries[0]));
reject((z,s)=>s.outlines.push(s.outlines[0]));
reject((z,s)=>s.variants=Array.from({length:25},(_,i)=>({...s.variants[0],id:String(i)})));
reject((z,s)=>z.boundaryStudies=Array.from({length:7},(_,i)=>({...s,id:String(i),
  variants:Array.from({length:7},(_,j)=>({...s.variants[0],id:String(j)}))})));
reject((z,s)=>s.boundaries[0].points=Array.from({length:129},(_,i)=>[i*10,2000]));
reject(z=>z.piles.supportPlans[0].piles=Array(257).fill(piles[0]));
reject(z=>z.matAnalysis.fine=.001);
reject(z=>z.piles.mats[0].polygon=rect(500000));
reject(z=>z.piles.mats[0].polygon=rect(2000).map(q=>q.map(x=>x*7.5)));
reject((z,s)=>s.variants[0].source='');
reject((z,s)=>s.boundaries[0].source='');
console.log('garage boundary diagnostics and ledger isolation passed');
