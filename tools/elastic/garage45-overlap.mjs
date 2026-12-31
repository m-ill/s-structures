import assert from 'node:assert/strict';
import {deductOverlap} from '../../src/design/garage/overlap.js';
import {buildGrid} from '../../src/design/garage/grid.js';
import {loadGrid,verifyLoads} from '../../src/design/garage/loads.js';
import {solveAssembly} from '../../src/design/garage/sequence.js';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const box=(a,b,c,d)=>[[a,b],[c,b],[c,d],[a,d]];
const wall={id:'wall',material:'RC',a:[0,0],b:[6000,0],t:200};
const beam={id:'beam',material:'RC',a:[0,0],b:[6000,0],width:200,depth:500};
const slab={id:'slab',material:'RC',thickness:200,depth:200,zone:'q',span:'Y',polygon:box(0,-500,6000,500)};
const cross={...beam,a:[2000,-1000],b:[2000,1000],width:1000};

function example({v=wall,b=[],s=[],voids=[],wet=4.8}={}) {
  const bottom={id:'A',z:0,slabs:[],columns:v.t?[]:[v],walls:v.t?[v]:[],beams:[]};
  const top={id:'B',z:3000,slabs:s,columns:[],walls:[],beams:b,voids};
  const g={layout:{levels:[bottom,top]},material:{fc:30,ec:28000,weight:24},
    piles:{caps:[],walls:[],mats:[]},precast:{slabs:[],beams:[],columns:[]},
    zones:[{id:'q',depth:200,wet,finish:0,soil:0,live:1,designLive:1,work:1}]};
  const mesh=buildGrid(g), edges=mesh.edges.filter(e=>e.kind==='wall'||e.kind==='column');
  const weights=edges.map(e=>e.patches[0].q.E);
  loadGrid(g,mesh);
  const report=deductOverlap(g,mesh);
  assert.strictEqual(deductOverlap(g,mesh),report);
  const net=edges.map(e=>e.patches[0].q.E);
  close(weights.reduce((x,p,i)=>x+p-net[i],0),report.total);
  close(report.columns+report.walls,report.total);
  close(report.total,report.volume*24);
  close(mesh.ledger.columns+mesh.ledger.walls,net.reduce((x,y)=>x+y,0));
  return {g,mesh,report,edges,weights};
}

// Full-height wall and clear-span girder share one horizontal owner.
{
  const {g,mesh,report}=example({b:[beam]});
  close(report.walls,14.4);
  close(report.rows[0].centroid[0],3);
  close(report.rows[0].centroid[2],2.75);
  close(mesh.ledger.beams,14.4);
  for (const n of mesh.nodes) close(Math.abs(n.loads.E?.[3]??0)+Math.abs(n.loads.E?.[4]??0),0);
  close(mesh.ledger.total.E,mesh.ledger.beams+mesh.ledger.walls);
  verifyLoads(mesh,solveAssembly(g,mesh));
}

// A diagonal 3-4-5 m wall with only 3 m of physical girder between faces.
const diagonal={...wall,b:[3000,4000]};
close(example({v:diagonal,b:[{...beam,b:diagonal.b,faces:[[600,800],[2400,3200]]}]}).report.total,7.2);
close(example({v:{...wall,topOffset:-500},b:[beam]}).report.total,0);
close(example({v:{...wall,topOffset:-250},b:[beam]}).report.total,7.2);
close(example({b:[{...beam,offset:500}]}).report.total,0);
close(example({b:[{...beam,startOffset:0,endOffset:-300}]}).report.total,0);

// A beam and slab intersect in plan and depth. Never charge the same
// volume twice. A separate opening masks the slab but not a crossing beam.
close(example({b:[beam],s:[slab]}).report.total,14.4);
close(example({b:[{...beam,offset:-100}],s:[slab]}).report.total,17.28);
close(example({b:[cross],s:[{...slab,polygon:box(0,-500,3000,500)}]}).report.total,4.32);
const hole=box(500,-200,1500,200);
close(example({s:[{...slab,holes:[hole]}]}).report.total,4.8);
close(example({s:[slab],voids:[{polygon:hole}]}).report.total,4.8);
close(example({s:[{...slab,holes:[hole]}],voids:[{polygon:hole}]}).report.total,4.8);
close(example({b:[beam],s:[{...slab,holes:[hole]}]}).report.total,14.4);

// One half of a rotated square column meets the plate. Its removed
// centroid is off-axis and therefore adds a compensating nodal couple.
{
  const v={id:'C',material:'RC',x:0,y:0,b:1000,h:1000,rotation:45};
  const supports=[-800,800].map(y=>({...beam,id:'B'+y,width:100,a:[0,y],b:[800,y]}));
  supports.push({...beam,material:'PC',id:'join',a:[0,-800],b:[0,800]});
  const params={v,b:supports,s:[{...slab,polygon:box(0,-800,800,800)}]};
  const loads=example(params),original=example({...params,v:{...v,confidence:'hold'}});
  const {mesh,report,edges}=loads;
  const x=Math.SQRT2/6;
  close(report.columns,2.4);
  close(report.rows[0].centroid[0],x);
  close(report.rows[0].centroid[1],0);
  const n=mesh.nodes[edges[0].j];
  const E=original.mesh.nodes[edges[0].j].loads.E;
  close(n.loads.E[4]-E[4],-2.4*x);
  close(n.loads.E[3]-E[3],0);
}

// Unverified materials and loads may not reduce the vertical weight.
close(example({s:[{...slab,bearing:'ground'}]}).report.total,0);
close(example({s:[{...slab,material:'HCS'}]}).report.total,0);
close(example({s:[{...slab,confidence:'hold'}]}).report.total,0);
close(example({s:[slab],voids:[{id:'unmeasured'}]}).report.total,0);
close(example({s:[{...slab,flags:['slope-section-required']}]}).report.total,0);
close(example({b:[{...beam,flags:['step-check']}]}).report.total,0);
close(example({s:[slab],wet:3}).report.total,0);
close(example({v:{...wall,material:'PC'},b:[beam]}).report.total,0);
close(example({b:[{...beam,material:'PC'}]}).report.total,0);
close(example({s:[{...slab,polygon:box(-500,-800,1000,8000),edgeLimitM:.01}]}).report.total,0);
console.log('garage vertical concrete overlap checks passed');
