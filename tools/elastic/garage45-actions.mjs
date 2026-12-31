import assert from 'node:assert/strict';
import {beamActions} from '../../src/design/garage/actions.js';
import {beamPath,physicalEnds} from '../../src/design/garage/rigidActions.js';
import {solveFrame,sectionForces} from '../../src/design/garage/frame.js';
import {solveAssembly} from '../../src/design/garage/sequence.js';
import {memberAxes} from '../../src/core/memberAxes.js';

const near=(v,x)=>assert.ok(Number.isFinite(v)&&Math.abs(v-x)<2e-8*(1+Math.abs(x)),v+' expected '+x);
const section={E:31e6,G:12e6,A:.16,Iy:.006,Iz:.018,J:.004};
const nodesAt=(xs,fix=true)=>xs.map((x,i)=>({id:'N'+i,x,y:0,z:0,fixed:fix,loads:{}}));
const stages={section:['E','D','L','W']};
const patch=(k,p,a=0,b=1,skew=0)=>({a,b,q:{[k]:p},skew});
function line(xs,links,w=0,faces=[0,1]){
  const L=xs.at(-1);
  const edges=xs.slice(1).map((x,k)=>{
    const i=links[k],j=links[k+1],len=x-xs[k];
    return {index:k,id:'line'+k,kind:'beam',owner:'B',section,early:section,i,j,
      rigid:i===j,a:[xs[k],0,0],b:[x,0,0],len,t0:xs[k]/L,t1:x/L,
      patches:w?[patch('E',w*len)]:[]};
  });
  return {o:{id:'B',material:'RC'},edges,L,clearM:(faces[1]-faces[0])*L,faces,holds:[],kind:'beam'};
}
function solve(nodes,item,more=[]){
  const mesh={nodes,edges:[...item.edges,...more],stages};
  const F=solveFrame(mesh),snap=structuredClone(F.results);
  const out=beamActions(mesh,item,F);
  assert.deepEqual(F.results,snap);
  return {mesh,F,out,path:beamPath(mesh,item,F)};
}
const xyz=([x,y,z])=>({x,y,z});
function at(e,result,s){
  const ax=memberAxes(xyz(e.a),xyz(e.b),{roll:e.roll});
  const patches=e.patches.map(p=>({...p,w:p.q.E||0}));
  return sectionForces(ax,physicalEnds(e,result),patches,s*ax.L,true,s);
}
function continuous(path,F){
  for (let j=1;j<path.edges.length;j++){
    const a=at(path.edges[j-1],F.results.E,1),b=at(path.edges[j],F.results.E,0);
    for(const k of ['N','Vy','Vz','T','My','Mz']) near(a[k],b[k]);
  }
}

// A fixed elastic interval with two loaded end arms, each in several
// pieces. The arm moment includes the elastic reaction times the offset.
{
  const L=6.7,a=1.93,b=.48,l=L-a-b,w=17.5,R=w*l/2;
  const item=line([0,.61,a,L-b,L-.18,L],[0,0,0,1,1,1],w);
  item.ref={method:'staged'};item.data={valid:true};
  const {out,F,path,mesh}=solve(nodesAt([0,L]),item);
  const fallback=beamActions(mesh,{...item,faces:undefined,clearM:undefined},F);
  assert.deepEqual(fallback.faces,out.faces);
  near(fallback.clearM,item.L);
  const M=x=>-w*l*l/12-R*x-w*x*x/2;
  assert.deepEqual(out.rigidZones.map(v=>v.kind),['end-I','end-J']);
  near(out.totals.E,w*L);
  for(const [i,d] of [a,b].entries()){
    near(out.reactions[i].service,R+w*d);
    near(out.reactions[i].erection,1.2*(R+w*d));
    near(out.reactions[i].erectionMaxKN,out.reactions[i].erection);
    near(out.reactions[i].erectionMinKN,out.reactions[i].erection);
    near(out.faces[i].V,1.4*(R+w*d));
    near(out.faces[i].M,1.4*M(d));
    near(out.reactions[i].service,F.results.E.reactions[6*i+2]);
  }
  near(out.positiveKNm,1.4*w*l*l/24);
  near(out.serviceFrame[0].earlyM,M(a-L/4));
  near(out.serviceFrame[0].postM,0);
  const faces=[.2/L,1-.1/L],inside=beamActions(mesh,{...item,faces},F);
  near(inside.faces[0].M,1.4*M(a-.2));
  near(inside.faces[1].V,1.4*(R+w*(b-.1)));
  continuous(path,F);
}

// A point and a skewed patch on the first rigid arm plus a separate
// nodal load on the same master. Only the beam contributes to bearing.
{
  const item=line([0,.7,4.5],[0,0,1]);
  const nodes=nodesAt([0,4.5]);
  nodes[0].loads.E=[0,0,-31,0,0,0];
  item.edges[0].patches=[patch('E',27,.1,.9,-.75),patch('E',11,.45,.45)];
  const {out,F,path}=solve(nodes,item);
  near(out.reactions[0].service,38);
  near(out.reactions[1].service,0);
  near(F.results.E.reactions[2],69);
  near(out.faces[0].M,-1.4*.7*(27*(.5-.8*.75/6)+11*.45));
  near(out.faces[0].V,1.4*38);
  continuous(path,F);
}

// Two bending planes and axial transfer on a sloping, rolled member.
{
  const L=4.6,m=.13,nodes=nodesAt([0,L]);
  nodes[1].z=L*m;
  const item=line([0,.43,L-.22,L],[0,0,1,1],14);
  item.L*=Math.hypot(1,m);item.clearM=item.L;
  for (const e of item.edges){
    e.roll=24;e.a[2]=m*e.a[0];e.b[2]=m*e.b[0];e.len*=Math.hypot(1,m);
  }
  item.ref={method:'staged'};item.data={valid:true};
  const {out,F,path}=solve(nodes,item);
  const e=item.edges[1];
  near(out.serviceFrame[0].earlyM,at(e,F.results.E,(.25-e.t0)/(e.t1-e.t0)).Mz);
  for(const i of [0,1]) near(out.reactions[i].service,F.results.E.reactions[6*i+2]);
  continuous(path,F);
}

// Internal stubs can be through, supported at one known coordinate, or
// attached at multiple physical points sharing a master. Never sum the
// two continuations or count one patch twice.
{
  const item=line([0,1.8,2.2,2.7,6],[0,1,1,1,2],12);
  const nodes=nodesAt([0,2.35,6]);
  nodes[1].fixed=false;
  const free=solve(nodes,item);
  assert.equal(free.out.rigidZones[0].kind,'through');
  continuous(free.path,free.F);
  nodes[1].fixed=true;
  const fixed=solve(nodes,item),z=fixed.out.rigidZones[0];
  assert.equal(z.kind,'transfer');
  near(z.cut,2.35/6);
  const sides=fixed.path.edges.filter(e=>e.t0<z.cut&&e.t1>z.cut);
  assert.equal(sides.length,2);
  const [i,j]=sides.map(e=>at(e,fixed.F.results.E,(z.cut-e.t0)/(e.t1-e.t0)));
  near(j.Vy-i.Vy,fixed.F.results.E.reactions[8]);
  const span=beamActions(fixed.mesh,{...item,faces:[2.1/6,2.6/6]},fixed.F);
  near(span.faces[0].V,1.4*12*(1.8/2+.3));
  near(span.faces[1].V,1.4*12*((6-2.7)/2+.1));
  nodes.push({...nodesAt([2.7])[0],y:2});
  const other={index:4,i:1,j:3,a:[2.7,0,0],b:[2.7,2,0],section,patches:[patch('E',38)]};
  const mixed=solve(nodes,item,[other]);
  assert.equal(mixed.out.rigidZones[0].kind,'unresolved');
  assert.equal(item.holds.length,1);
  near(mixed.out.totals.E,72);
  near(mixed.out.reactions[0].service,12*1.8/2);
  near(mixed.out.reactions[1].service,12*(6-2.7)/2);
  assert.ok(mixed.path.edges.some(v=>v.origin==='I')&&mixed.path.edges.some(v=>v.origin==='J'));
}

// Construct two floors. The lower member retains its original E and
// receives the induced effect of the upper W, not its old W a second time.
function floors(upperWork){
  const nodes=[];
  const levels=['base','first','last'];
  for (const [k,level] of levels.entries()) for(const x of [0,5])
    nodes.push({id:level+x,level,x,y:0,z:3*k,fixed:!k,loads:{}});
  const item=line([0,.4,5],[2,2,3],8);
  for(const e of item.edges){
    e.a[2]=3;e.b[2]=3;
    e.patches.push(patch('W',e.len*2));
  }
  const edges=[...item.edges],items=new Map([['B',item]]);
  for(const [i,j] of [[0,2],[1,3],[2,4],[3,5],[4,5]]){
    const id='part'+edges.length,kind=i===4?'beam':'column';
    const pt=i=>[nodes[i].x,0,nodes[i].z];
    const e={id,index:edges.length,i,j,kind,owner:id,section,a:pt(i),b:pt(j),
      patches:kind==='beam'?[patch('W',upperWork,.15,.15)]:[]};
    items.set(id,{o:{id},kind,edges:[e]});edges.push(e);
  }
  const mesh={nodes,edges,items,stages};
  const F=solveAssembly({sequence:'floor',layout:{levels:levels.map(id=>({id}))}},mesh);
  const out=beamActions(mesh,item,F);
  return {out,F};
}
{
  const base=floors(0),loaded=floors(1450),[a,b]=loaded.out.reactions;
  assert.equal(a.pours.length,2);
  assert.deepEqual(a.pours.map(v=>v.level),['first','last']);
  for(const [side,v] of [a,b].entries()){
    const ref=base.out.reactions[side],later=loaded.F.history.at(-1).results;
    near(v.erection,ref.erection);
    near(v.erectionTensionKN,ref.erectionTensionKN);
    near(v.erection,v.pours[0].verticalKN);
    near(v.erectionTensionKN,v.pours[0].tensionKN);
    near(v.erectionMaxKN,Math.max(...v.pours.map(p=>p.verticalKN)));
    near(v.erectionMinKN,Math.min(...v.pours.map(p=>p.verticalKN)));
    near(v.erectionMaxTensionKN,Math.max(...v.pours.map(p=>p.tensionKN)));
    const force=k=>later.E.ends[1][6*side+k]*1.2+later.W.ends[1][6*side+k]*1.6;
    near(v.pours[1].verticalKN,force(1)+(side?0:.4*8*1.2));
    near(v.pours[1].tensionKN,Math.max(0,(side?1:-1)*force(0)));
    assert.ok(Math.abs(v.pours[1].verticalKN-ref.pours[1].verticalKN)>1);
  }
  near(a.erection+b.erection,5*(8*1.2+2*1.6));
  near(a.pours[1].verticalKN+b.pours[1].verticalKN,5*8*1.2);
  assert.ok(a.erection>0&&a.erectionMinKN<0&&b.erectionMaxKN>b.erection);
  assert.ok(a.erectionMaxTensionKN>a.erectionTensionKN);
}
console.log('Verified rigid beam equilibrium, single bearing transfer and simultaneous pour reactions.');
