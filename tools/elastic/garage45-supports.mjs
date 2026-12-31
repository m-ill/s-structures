import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {runProject,verifyProject} from '../../src/design/project/workflow.js';
import {projectReport} from '../../src/report/danb/projectReport.js';
import {buildGrid} from '../../src/design/garage/grid.js';
import {loadGrid} from '../../src/design/garage/loads.js';
import {solveFrame} from '../../src/design/garage/frame.js';
import {matMesh} from '../../src/design/garage/matMesh.js';
import {plateAxes,reviewElasticMat} from '../../src/design/garage/elasticMat.js';
import {resolveSupports,foundationColumns} from '../../src/design/garage/restraint.js';
import {levelGaps} from '../../src/design/garage/steps.js';
import {releaseWallHead} from '../../src/design/garage/bearing.js';
import {garageSheets} from '../../src/report/danb/garageSheets.js';

const near=(x,y,t=1e-6)=>assert.ok(Math.abs(x-y)<t,JSON.stringify({x,y,t}));
const v=[false,false,true,false,false,false];
const fixed=(id,x,y,mask=v)=>({id,x,y,z:3,fixed:mask});
const merge=(a,b,...rest)=>{
  const nodes=[a,b,...rest],map=new Map(nodes.slice(1).map((_,i)=>[i+1,0]));
  const root=i=>map.has(i)?root(map.get(i)):i;
  const rows=resolveSupports(nodes,map,root);
  const main=nodes[root(0)];
  assert.ok(nodes.every((_,i)=>root(i)===root(0)));
  return {node:main,rows};
};
assert.deepEqual(foundationColumns({columnId:'c',columnIds:['a','c']}),['c','a']);
assert.equal(merge(fixed('u',0,0),fixed('f',1,1,true)).node.id,'f');
assert.equal(merge(fixed('n',0,0,false),fixed('a',0,1)).node.id,'a');
const corners=merge(fixed('p',0,0),fixed('q',1,1),fixed('r',-1,1)).node;
assert.deepEqual(corners.fixed,[false,false,true,true,true,false]);
assert.equal(corners.bearingLine,undefined);
const {node}=merge(fixed('p',0,0),fixed('q',3,4));
assert.deepEqual(node.bearingLine,[.6,.8]);
const section={E:25e6,G:10e6,A:.25,Iy:.01,Iz:.01,J:.02};
node.loads={a:[0,0,-45,-10,20,0]}; // +10 along the support line, +20 across it
const result=solveFrame({nodes:[{id:'i',x:0,y:0,z:0,fixed:true},node],
  edges:[{id:'e',i:0,j:1,section}],stages:{section:['a']}}).results.a;
near(result.u[9],.6*10*3/(section.E*section.Iy));
near(result.u[10],.8*10*3/(section.E*section.Iy));
near(result.reactions[8],45);near(result.reactions[9],16);near(result.reactions[10],-12);

// Trace the cut at one metre all the way from the roof to the lowest wall.
const g=garageExample().garage;
const story=(id,z,walls,beams=[])=>({id,z,walls,columns:[],beams,slabs:[]});
const wall=id=>({id,mark:id,t:220,a:[0,0],b:[3000,0]});
const beam={id:'x',mark:'B',material:'RC',calc:'B',width:400,depth:540,a:[1000,-1200],b:[1000,1200]};
g.piles.caps=[];
g.layout.levels=[story('A',0,[wall('a')]),story('B',3200,[wall('b')]),story('R',6400,[],[beam])];
const m=buildGrid(g);
const points=id=>m.items.get(id).edges.filter(e=>e.kind==='wall').map(e=>e.a[0]);
assert.deepEqual(points('a'),[0,1,3]);
assert.deepEqual(points('a'),points('b'));
const count=m.nodes.length;
assert.equal(releaseWallHead(m,'b','all',false).length,1);
assert.equal(m.nodes.length,count+1);
assert.ok(m.items.get('b').edges.filter(e=>e.level==='R').every(e=>e.noBearing));
beam.offset=820;
const offset=buildGrid(g);
assert.equal(offset.gaps.length,1);near(offset.gaps[0].gap,280);
assert.equal(releaseWallHead(offset,'b','gaps').length,1);
const line=structuredClone(g);
line.layout.levels[2].beams=[{...beam,offset:0,a:[0,100],b:[3000,100]}];
line.layout.wallTies=[{beam:'x',wall:'b',role:'top',plane:[1500,100],target:[1500,0]}];
assert.ok(buildGrid(line).wallTies[0].connected);
line.layout.levels[2].beams[0].offset=25;
assert.throws(()=>buildGrid(line),/접합 위치/);
const join=levelGaps([{id:'n',level:'L',x:0,y:0}],[
  {owner:'u',i:0,j:0,kind:'beam',a:[0,0,4],b:[0,0,4]},
  {owner:'d',i:0,j:0,kind:'beam',a:[0,0,3],b:[0,0,3]},
  {owner:'c',i:0,j:0,kind:'column',a:[0,0,0],b:[0,0,4]}
],new Map(['u','d','c'].map(a=>[a,{o:{depth:500},holds:[]}])));
assert.equal(join.length,0);

// With no physical intersection at the top, no slab deduction on the beam.
function beamMass(a,b=a){
  const req=garageExample(),garage=req.garage;
  const e=garage.layout.levels[1].beams.at(-1);
  e.startOffset=a;e.endOffset=b;
  const mesh=buildGrid(garage);
  loadGrid(garage,mesh);
  return mesh.items.get(e.id).mass.deduction;
}
const mass=beamMass(0);
assert.ok(mass>0);
near(beamMass(600),0);near(beamMass(-210),0);
near(beamMass(-105),mass/2);
near(beamMass(-210,0),mass/2);

// Reaction, moment equilibrium and convergence with off-grid spring positions.
const box=[[-2300,-2300],[2300,-2300],[2300,2300],[-2300,2300]];
const f={id:'M',level:'B',depth:700,fck:30,unitWeight:24,fy:400,diameter:450,cover:100,
  bars:{x:{diameter:16,spacing:180},y:{diameter:16,spacing:180}},polygon:box,allowCompression:1200,
  piles:[-1480,1480].flatMap(x=>[-1480,1480].map(y=>({x,y})))};
const load={x:0,y:0,N:400,Mx:0,My:0},weight=4.6**2*.7*24;
const ws={service:[load],strength:[{...load,N:600,Mx:70,My:130}]};
const expects=Object.fromEntries(Object.entries(ws).map(([k,[q]])=>[k,{N:q.N+weight,factoredWeight:weight,input:q}]));
const options={h:.8,fine:.37,ratios:[.5,1,2]};
const p=reviewElasticMat(f,ws,expects,options);
assert.equal(p.status,'REVIEW',p.holds.join(' '));
assert.equal(p.passes.length,2);
for(const a of p.passes)for(const row of a.rows){
  assert.ok(row.error<1e-8);
  near(row.min,(400+weight)/4); near(row.max,(400+weight)/4);
  for(const v of row.combos.strength.residual)near(v,0);
}
const bad=reviewElasticMat({...f,piles:[{x:4000,y:500},...f.piles]},ws,expects,options);
assert.equal(bad.status,'NOT_CHECKED');
const skew=matMesh({polygon:[[0,0],[8000,1000],[7300,6000],[-700,5000]]},.65);
near(skew.area,40.7);
const axes=plateAxes({moment:{Mx:12,My:10,Mxy:3},shear:{Qx:5,Qy:6}},45);
near(axes.Mx,14);near(axes.My,8);near(axes.Mxy,-1);near(axes.Qx,11/Math.SQRT2);near(axes.Qy,1/Math.SQRT2);

// Historical marker locations and extra boundary points remain outside
// actual pile counts and every actual load, including on replay.
const req=garageExample(),a=req.garage;
req.strategy='review';
const mat={...f,mark:'mat',columnIds:a.layout.levels[0].columns.map(o=>o.id),
  polygon:[[-800,-800],[11800,-800],[11800,7800],[-800,7800]],
  piles:[0,3000,6500,10800].flatMap(x=>[0,6800].map(y=>({x,y})))};
a.piles.caps=[];
a.piles.mats=[mat];
a.matAnalysis={...options,contact:true};
a.piles.supportPlans=[{id:'M',servicePage:1,markers:6,recoveryAngle:15,issues:[],
  piles:mat.piles.slice(0,6).map(p=>({...p,reference:{printed:100,page:1,combination:'D+L'}})),
  boundary:[{x:10000,y:500,reference:{printed:25,page:1,combination:'D+L'}}]}];
const study=await runProject(req),matRow=study.base.foundations.rows[0];
assert.equal(study.base.foundations.totals.all,8);
assert.equal(matRow.study.rows.length,2);
for(const [i,w] of matRow.study.rows.entries()){
  assert.equal(w.error,undefined);
  near(w.reference,600+25*i);
  near(w.total,matRow.cases.service.N);
  assert.equal(w.actions.filter(p=>p.boundary).length,i);
}
assert.equal(matRow.study.designTransferAllowed,false);
verifyProject(JSON.parse(JSON.stringify(study)),req);
const book=projectReport(study,{selection:'base'});
assert.match(book.pages.join(''),/원해석 지점별/);
const before=structuredClone(matRow.cases);
a.piles.supportPlans[0].piles[0].reference.printed=1e8;
assert.deepEqual((await runProject(req)).base.foundations.rows[0].cases,before);

// A bent strip's empty bounding-box corner is not an enlargement sheet.
const sample=garageExample().garage;
sample.layout.levels[0].columns=[];
sample.piles.caps=[];
sample.piles.walls=[{id:'band',level:'B',piles:[],diameter:500,polygon:[[0,0],[100000,0],[100000,55000],[99000,55000],[99000,1000],[0,1000]]}];
assert.ok(!garageSheets(sample).some(x=>x.level==='B'&&x.tile==='A1'));
console.log('PASS garage support line, frame continuity, contact, rotated plate and marker plans');
