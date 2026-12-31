// Closed-form checks on synthetic, prismatic Euler–Bernoulli members (m, kN).
// Run directly with node tools/elastic/garage45-frame.mjs.
import assert from 'node:assert/strict';
import {blockLDL,blockPattern} from '../../src/compute/sparse/blockLDL.js';
import {forceField,linearCombination,solveFrame} from '../../src/design/garage/frame.js';
import {pours,solveAssembly} from '../../src/design/garage/sequence.js';

const near=(actual,expected)=>assert.ok(Number.isFinite(actual)&&
  Math.abs(actual-expected)<=1e-11+1e-9*Math.abs(expected),'received '+actual+', expected '+expected);
function vector(a,b) {
  assert.equal(a.length,b.length);
  b.forEach((x,i)=>near(a[i],x));
}
const section={E:32e6,G:13e6,A:.17,Iy:.003,Iz:.007,J:.005};
const {E,G,A,Iy,Iz,J}=section;
const L=5,P=23;
const node=(x,fixed=false,y=0,z=0)=>({id:'x'+x+'y'+y+'z'+z,x,y,z,fixed});
const edge=(i,j,props={})=>({id:i+'-'+j,i,j,section,patches:[],...props});
const force=z=>[0,0,-z,0,0,0];
const patch=(a,b,q,skew=0)=>({a,b,q,skew});
const fixed=[node(0,true),node(L,true)];
const cantilever=[node(0,true),node(L)];
const pin=[true,true,true,true,false,true]; // only global RY is free
function run(nodes,edges,keys=['p']) {
  const {results}=solveFrame({nodes,edges,stages:{section:keys}});
  for(const {info} of Object.values(results)) {
    vector(info.gap,[0,0,0,0,0,0]);
    assert.ok(info.rel<1e-10);
  }
  return results;
}

// Independent sparse oracle. A ring with one grounded spring per vertex
// has scaled stencil 3v_i - v_left - v_right. Elimination introduces fill.
{
  const scales=[1e-5,1e5,.3,27,1],n=scales.length;
  const nodes=scales.map((_,i)=>node(i,[true,true,true,true,true,true]));
  const dofs=[3,7,17,20,24];
  dofs.forEach((k,i)=>nodes[i].fixed[k%6]=false);
  const edges=scales.map((a,i)=>{
    const j=(i+1)%n,b=scales[j];
    return {indexDofs:[dofs[i],dofs[j]],kg:[[1.5*a*a,-a*b],[-a*b,1.5*b*b]]};
  });
  const pattern=blockPattern(nodes,edges);
  const F=blockLDL(nodes,edges,pattern);
  assert.equal(F.info.free,n);
  assert.ok(F.info.nonzero>2*n);
  for(const v of [[4,-2,7,1,8],[-1,2,3,-4,5]]) {
    const b=new Float64Array(6*n).fill(13),u=new Float64Array(6*n);
    dofs.forEach((k,i)=>{
      b[k]=scales[i]*(3*v[i]-v[(i+n-1)%n]-v[(i+1)%n]);
      u[k]=v[i]/scales[i];
    });
    vector(F.solve(b),u);
  }
  assert.throws(()=>blockLDL(nodes,[{indexDofs:dofs.slice(0,2),kg:[[1,1],[1,1]]},
    ...edges.slice(2,4)]),/불안정/);
  assert.throws(()=>blockPattern(nodes,[{indexDofs:[6*n]}]),/자유도/);
}

// Simultaneous axial force, torque and two perpendicular tip forces.
{
  const N=31,T=7,H=11;
  const nodes=[cantilever[0],{...cantilever[1],loads:{p:[N,H,-P,T,0,0]}}],beam=edge(0,1);
  const {p}=run(nodes,[beam]);
  vector(p.u.slice(6),[N*L/(E*A),H*L**3/(3*E*Iy),-P*L**3/(3*E*Iz),
    T*L/(G*J),P*L**2/(2*E*Iz),H*L**2/(2*E*Iy)]);
  vector(p.reactions.slice(0,6),[-N,-H,P,-T,-P*L,-H*L]);
  const mid=forceField(nodes,beam,p.ends[0],{p:1}).find(r=>r.x===L/2);
  vector([mid.N,mid.T,mid.Mz,mid.My],[-N,T,-P*L/2,H*L/2]);
}

// Vertical flexibility by virtual work. The axial and both bending
// contributions vary independently with slope and section roll.
for(const [x,y,z,roll] of [[L,0,0,90],[0,-L,0,37],[3,0,4,0],[-2.4,3.2,-3,61],[0,0,L,0]]) {
  const nodes=[node(0,true),{...node(x,false,y,z),loads:{p:force(P)}}];
  const {p}=run(nodes,[edge(0,1,{roll})]);
  const a=roll*Math.PI/180;
  const flex=(z/L)**2*L/(E*A)+(1-(z/L)**2)*L**3/(3*E)*(Math.cos(a)**2/Iz+Math.sin(a)**2/Iy);
  near(p.u[8],-P*flex);
  vector(p.reactions.slice(0,6),[0,0,P,P*y,-P*x,0]);
}

// Tip displacement due to a load at fraction t is proportional to
// t²(3-t)/6. Integrating this influence line checks more than the centroid.
{
  const a=.16,b=.63;
  const beam=edge(0,1,{patches:[patch(a,a,{point:P}),patch(a,b,{band:P}),
    patch(0,1,{rising:P},1),patch(0,1,{falling:P},-1)]});
  const r=run(cantilever,[beam],['point','band','rising','falling']);
  const F=t=>t**3-t**4/4;
  for(const [key,disp,angle] of [['point',a*a*(3-a)/6,a*a/2],
    ['band',(F(b)-F(a))/(6*(b-a)),(b**3-a**3)/(6*(b-a))],
    ['rising',11/60,1/4],['falling',1/15,1/12]]) {
    near(r[key].u[8],-disp*P*L**3/(E*Iz));
    near(r[key].u[10],angle*P*L**2/(E*Iz));
  }
}

// Exact nodal displacement and pin slopes with an explicit centre node.
{
  const nodes=[node(0,pin),{...node(L/2),loads:{p:force(P)}},node(L,pin)];
  const half={patches:[patch(0,1,{w:P/2})]};
  const {p,w}=run(nodes,[edge(0,1,half),edge(1,2,half)],['p','w']);
  for(const [r,uz,ry] of [[p,1/48,1/16],[w,5/384,1/24]]) {
    near(r.u[8],-uz*P*L**3/(E*Iz));
    near(r.u[4],ry*P*L**2/(E*Iz));
    near(r.u[16],-r.u[4]);
    near(r.u[10],0);
    near(r.info.maxNodalUzMm,-r.u[8]*1000);
    vector([r.reactions[2],r.reactions[14]],[P/2,P/2]);
  }
}

// Each patch stores its total, positive down. The maximum of a triangular
// load is off-centre and must be recovered from a shear root.
{
  const nodes=[node(0,pin),node(L,pin)];
  const beam=edge(0,1,{patches:[patch(.25,.25,{p:P}),patch(.25,.75,{partial:P}),
    patch(0,1,{up:P},1),patch(0,1,{down:P},-1),patch(0,1,{full:P})]});
  const t=1/Math.sqrt(3),m=2*t/9;
  const cases={p:[.75,.25,3/16],partial:[.5,.5,3/16],up:[1/3,t,m],down:[2/3,1-t,m],full:[.5,.5,1/8]};
  const r=run(nodes,[beam],Object.keys(cases));
  for(const [key,[left,at,moment]] of Object.entries(cases)) {
    const {ends,reactions}=r[key];
    vector([reactions[2],reactions[8],ends[0][5],ends[0][11]],[left*P,(1-left)*P,0,0]);
    const rows=forceField(nodes,beam,ends[0],{[key]:1});
    const peak=rows.reduce((x,y)=>x.Mz>y.Mz?x:y);
    near(peak.x,at*L);
    near(peak.Mz,moment*P*L);
    if(key==='p') {
      const jump=rows.filter(v=>v.x===L/4);
      vector(jump.map(v=>v.Vy),[.75*P,-.25*P]);
      near(jump[0].Mz,jump[1].Mz);
    } else near(peak.Vy,0);
  }
  const combo={p:1.3,full:-.4};
  const ends=linearCombination(combo,k=>r[k].ends[0]);
  const mid=forceField(nodes,beam,ends,combo).find(v=>v.x===L/2);
  near(mid.Mz,(1.3-.4)*P*L/8);
}

// Fixed, propped and both released. Release the correct bending plane
// after rotating the section. All checks here are global reactions.
{
  const q=[patch(0,1,{w:P}),patch(0,1,{tri:P},1)];
  for(const [roll,release,left,mi,mj] of [[0,[],.5,-1/12,1/12],[0,[11],5/8,-1/8,0],
    [0,[5],3/8,0,1/8],[0,[5,11],.5,0,0],[90,[4,10],.5,0,0]]) {
    const b=edge(0,1,{roll,patches:q,section:{...section,release}});
    const {w,tri}=run(fixed,[b],['w','tri']);
    const reactions=r=>[r.reactions[2],r.reactions[8],r.reactions[4],r.reactions[10]];
    vector(reactions(w),[left*P,(1-left)*P,mi*P*L,mj*P*L]);
    for(const k of release) near(tri.ends[0][k],0);
    if(!release.length) vector(reactions(tri),[.3*P,.7*P,-P*L/15,P*L/10]);
    if(release.length===2) vector(reactions(tri),[P/3,2*P/3,0,0]);
  }
}

// Early pins and the final restraint share the same symbolic sparsity,
// but only the post-composite load induces fixed end moments.
{
  const element=edge(0,1,{early:{...section,release:[5,11]},patches:[patch(0,1,{E:P,D:P})]});
  const mesh={nodes:fixed,edges:[element],stages:{early:['E'],section:['D']}};
  const {results}=solveAssembly({},mesh);
  const ends=linearCombination({E:1,D:1},k=>results[k].ends[0]);
  vector([results.E.ends[0][5],results.D.ends[0][5],ends[1],ends[5]],[0,P*L/12,P,P*L/12]);
}

// Tip load through a rigid extension e and lateral arm d. Unit-load work
// integrates (L+e-x)^2/EIz plus the constant torsion term d^2/GJ.
{
  const a=.72,c=-.35,e=.85,d=.47;
  const nodes=[node(0,true),{...node(a+L+e,false,c+d),loads:{p:force(P)}}];
  const b=edge(0,1,{a:[a,c,0],b:[a+L,c,0]});
  const {p}=run(nodes,[b]);
  near(p.u[8],-P*((L**3/3+e*L**2+e*e*L)/(E*Iz)+d*d*L/(G*J)));
  near(p.u[9],-P*d*L/(G*J));
  vector(p.reactions.slice(0,6),[0,0,P,P*(c+d),-P*(a+L+e),0]);
  near(p.ends[0][5],P*(L+e));
  const stub=edge(0,0,{a:[a,c,0],b:[a+L,c,0],rigid:true,patches:[patch(0,1,{p:P})]});
  const result=run([node(0,true)],[stub]).p;
  vector(result.reactions,[0,0,P,P*c,-P*(a+L/2),0]);
}

// Two vertical springs between fixed platens, middle node free in Z.
// First pour: lower spring k/2 alone. Second: k below, k/2 above.
// Complete: equal springs k. The fixed upper platen must not attract
// any of the first pour. The work load is removed at each new pour.
{
  const k=E*A/L,f=17,w=5,q=29,v=7;
  const g={sequence:'floor',layout:{levels:['lower','middle','upper'].map(id=>({id}))}};
  const nodes=[{...node(0,true),level:'lower'},
    {...node(0,true,0,2*L),level:'upper'},
    {...node(0,[true,true,false,true,true,true],0,L),level:'middle',
      loads:{E:force(f),W:force(w),D:force(13),L:force(11)}}];
  const early={...section,A:A/2};
  const edges=[edge(2,1,{index:0,kind:'column',owner:'b',early,patches:[patch(0,1,{E:q,W:v})]}),
    edge(0,2,{index:1,kind:'column',owner:'a',early})];
  const items=new Map(edges.map(e=>[e.owner,{kind:e.kind,o:{},i:e.i,j:e.j}]));
  const mesh={nodes,edges,items},seen=[];
  const F=solveAssembly(g,mesh,(level,slice)=>seen.push([level,slice.nodes.length,slice.edges.length]));
  assert.deepEqual(seen,[['middle',2,1],['upper',3,2],['complete',3,2]]);
  const [one,two]=F.history.map(h=>h.results);
  const check=(r,base,top,disp)=>{
    vector([r.reactions[2],r.reactions[8],r.u[14]],[base,top,-disp/k]);
    near(r.info.support[2],base+top);
    near(r.info.applied[2],-base-top);
  };
  check(one.E,f,0,2*f);
  check(one.W,w,0,2*w);
  check(two.E,f+q/3,2*q/3,2*f+q/3);
  check(two.W,v/3,2*v/3,v/3);
  check(F.results.D,6.5,6.5,6.5);
  check(F.results.L,5.5,5.5,5.5);
  near(one.E.ends[1][0],f);
  near(two.E.ends[1][0],f+q/3);
  near(two.W.ends[1][0],v/3);
  near(two.E.ends[0][0],q/3);
  assert.deepEqual(pours(F,2).map(r=>r.id),['erection-upper']);
  assert.equal(pours(F,1)[1].id,pours(F,2)[0].id);
  assert.deepEqual(pours(F,1).map(r=>r.patch),[{E:1.2,W:1.6},{E:1.2}]);
  assert.throws(()=>solveAssembly({...g,continuous:true},mesh),/중복/);
}

// A through column is erected in one piece. The roof nodal loads
// arrive later even when that pour introduces no new frame element.
{
  const g={sequence:'floor',layout:{levels:['base','lift','roof'].map(id=>({id}))}};
  const nodes=g.layout.levels.map(({id},i)=>({...node(0,!i,0,i*L),level:id}));
  nodes[1].loads={W:force(2)};
  nodes[2].loads={E:force(10),W:force(7),D:force(13)};
  const edges=[0,1].map(i=>edge(i,i+1,{owner:i?'high':'low',index:i,kind:'column',
    patches:[patch(0,1,{E:3})]}));
  const items=new Map(edges.map(e=>[e.owner,{kind:e.kind,i:e.i,j:e.j,holds:[],
    o:{material:'PC',x:0,y:0,b:460,h:370,erectWith:e.i?'low':undefined}}]));
  const F=solveAssembly(g,{nodes,edges,items});
  assert.deepEqual(F.history.map(r=>r.level),['lift','roof']);
  const [lift,roof]=F.history.map(r=>r.results);
  near(lift.E.reactions[2],6);
  near(lift.W.reactions[2],2);
  near(lift.W.ends[0][0],2);
  near(lift.W.ends[1][0],0);
  near(roof.E.reactions[2],16);
  near(roof.W.reactions[2],7);
  near(roof.W.u[14],-14*L/(E*A));
  for(const i of [0,1]) near(roof.W.ends[i][0],7);
  near(F.results.E.u[14],-26*L/(E*A));
  near(F.results.D.reactions[2],13);
  near(F.results.L.reactions[2],0);
  // Either construction case by itself should activate the roof.
  for(const key of ['E','W']) {
    nodes[2].loads={[key]:force(4)};
    const alt=solveAssembly(g,{nodes,edges,items});
    assert.deepEqual(alt.history.map(s=>s.level),['lift','roof']);
    near(alt.history[1].results.E.reactions[2],key==='E'?10:6);
    near(alt.history[1].results.W.reactions[2],key==='W'?4:0);
  }
  nodes[2].loads={D:force(6),W:force(0)};
  const final=solveAssembly(g,{nodes,edges,items});
  assert.deepEqual(final.history.map(s=>s.level),['lift']);
  near(final.results.D.reactions[2],6);
  items.get('high').o.h++;
  assert.throws(()=>solveAssembly(g,{nodes,edges,items}),/연속성/);
}

// Singular models, invalid releases and bad loading must fail explicitly.
{
  const beam=edge(0,1);
  assert.throws(()=>run([node(0),node(L)],[beam]),/불안정/);
  assert.throws(()=>run(cantilever,[edge(0,1,{section:{...section,release:[5,11]}})]),/미구속/);
  assert.throws(()=>run(fixed,[edge(0,1,{section:{...section,release:[4,4]}})]),/해제/);
  assert.throws(()=>run(fixed,[edge(0,1,{section:{...section,Iy:0}})]),/단면/);
  assert.throws(()=>run([node(0,true),node(0)],[beam]),/길이/);
  assert.throws(()=>run(fixed,[edge(0,0)]),/연결/);
  for(const p of [patch(.6,.4,{p:P}),patch(-.1,1,{p:P}),patch(0,1,{p:NaN}),patch(0,1,{p:P},1.1)]) {
    assert.throws(()=>run(fixed,[edge(0,1,{patches:[p]})]),/하중 구간/);
  }
  assert.throws(()=>run(fixed,[beam],['p','p']),/중복/);
  assert.throws(()=>run(fixed,[edge(0,1,{patches:[patch(0,1,{wrong:P})]})]),/사례/);
  assert.throws(()=>run([fixed[0],{...fixed[1],loads:{p:force(Infinity)}}],[beam]),/절점 하중/);
}
console.log('PASS garage sparse frame, reactions, load patches, rigid arms and staged assembly');
