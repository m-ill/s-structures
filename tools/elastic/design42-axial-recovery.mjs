// Independent prismatic cantilever solutions in kN and m. No fixed-end,
// station interpolation, element-force or solver quadrature helpers.
import assert from 'node:assert/strict';
import {createModel,analyzeModel} from '../../src/index.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
import {prepareElasticAnalysis,solveElasticCombination} from '../../src/solver/elastic/stages.js';

const E=22.7e6,G=9.5e6,gamma=2.4*9.80665,stations=101;
const vertical=[0,0,4],inclined=[3,-2,6];
const checked={members:0,points:0,split:0,native:0};
function close(got,expected,label){
  const error=Math.abs(got-expected);
  assert.ok(error<=2e-12+2e-10*Math.abs(expected),label+' '+got+' vs '+expected);
}
function vector(got,expected,label){
  assert.equal(got.length,3);
  for(let k=0;k<3;k++)close(got[k],expected[k],label+' '+'xyz'[k]);
}
const dot=(v,e)=>v.reduce((sum,a,k)=>sum+a*e[k],0);
function model(shear,end,loads,gravity=false){
  const m=createModel();
  Object.assign(m.analysisSettings,{shearDeformation:shear,pDeltaMethod:'off',
    includeSelfWeight:gravity,memberStations:stations});
  const [x,y,z]=end;
  m.nodes=[{id:'A',x:0,y:0,z:0,support:'fixed'},{id:'B',x,y,z}];
  m.members=[{id:'C',n1:'A',n2:'B',matId:'concrete',secId:'rcsq400',type:'frame'}];
  m.loads=loads.map((load,i)=>({id:'Q'+i,case:'D',...(load.type==='nodal'?{node:'B'}:{member:'C'}),...load}));
  m.loadCombinations=[{id:'U',name:'U',type:'strength',factors:{D:1.2,L:1.6}},
    {id:'S',name:'S',type:'service',factors:{D:1,L:1}}];
  return m;
}
function solve(m){
  const analyzed=analyzeModel(m);
  assert.ok(analyzed.ok,JSON.stringify(analyzed.validation.errors));
  for(const r of Object.values(analyzed.byCombo)){
    assert.equal(r.summary.equilibriumOk,true);
    for(const member of Object.values(r.memberResults)){
      assert.equal(member.stationEndClosure.qualified,true);
      assert.equal(member.shape.length,stations);
      assert.equal(member.deformationRecovery.shearStrainIncluded,m.analysisSettings.shearDeformation);
    }
  }
  return analyzed.byCombo;
}

// At x the axial and shear work of a unit point force placed at s is
// proportional to min(x,s). For bending it is the integral from 0 to
// min(x,s) of (x-r)(s-r) dr. Integrate these against q(s)=a+b*s
// using exact raw moments of the load on each side of the observation.
function work(load,L,x){
  const {type,t=1,P,shape,w,from=0,to=1}=load;
  if(type==='nodal'||type==='point'){
    const s=t*L,d=Math.min(x,s);
    return [P*d,P*d*d*(3*Math.max(s,x)-d)/6];
  }
  const start=from*L,end=to*L,split=Math.min(end,Math.max(start,x));
  const p=load.w1??(shape==='asc'?0:w),q=load.w2??(shape==='desc'?0:w);
  const b=(q-p)/(end-start),a=p-b*start;
  const moment=(k,l,r)=>a*(r**(k+1)-l**(k+1))/(k+1)+b*(r**(k+2)-l**(k+2))/(k+2);
  const left=k=>moment(k,start,split),right=k=>moment(k,split,end);
  return [left(1)+x*right(0),
    (3*x*left(2)-left(3)+3*x*x*right(1)-x**3*right(0))/6];
}
function displacement(loads,end,shear,size,factors){
  const L=Math.hypot(...end),axis=end.map(t=>t/L);
  const area=size**2,I=size**4/12,As=5*area/6;
  return x=>{
    const v=[0,0,0];
    for(const load of loads){
      const [z,b]=work(load,L,x);
      const u=z/(E*area),lateral=b/(E*I)+(shear?z/(G*As):0);
      const j='xyz'.indexOf(load.dir[1]),f=factors[load.case]*(load.dir[0]==='-'?-1:1);
      for(let k=0;k<3;k++){
        const axial=axis[j]*axis[k];
        v[k]+=f*(axial*u+((k===j?1:0)-axial)*lateral);
      }
    }
    return v;
  };
}
function cantilever(name,m,end,size=.4){
  const loads=[...m.loads];
  if(m.analysisSettings.includeSelfWeight)loads.push({case:'D',type:'udl',dir:'-z',w:gamma*size**2});
  const results=solve(m),L=Math.hypot(...end),axis=end.map(t=>t/L);
  for(const {id,factors} of m.loadCombinations){
    const r=results[id],member=r.memberResults.C;
    const at=displacement(loads,end,m.analysisSettings.shearDeformation,size,factors);
    const label=name+' '+id+' '+member.deformationRecovery.formulation;
    vector(r.disp.B.slice(0,3),at(L),label+' nodal tip');
    vector(member.shape[0],r.disp.A.slice(0,3),label+' i');
    vector(member.shape.at(-1),r.disp.B.slice(0,3),label+' j');
    let max=0;
    for(const [i,v] of member.shape.entries()){
      const expected=at(L*i/(stations-1)),where=label+' station '+i;
      vector(v,expected,where);
      close(dot(v,axis),dot(expected,axis),where+' axial');
      max=Math.max(max,Math.hypot(...expected));
      checked.points++;
    }
    close(member.dmaxM,max,label+' member max');
    close(r.summary.maxDisplacement,max,label+' combination max');
    checked.members++;
  }
  return results;
}

const lateral=[{type:'nodal',dir:'+x',case:'L',P:20},{type:'nodal',dir:'-y',case:'L',P:10}];
const tip=[...lateral,{type:'nodal',dir:'-z',P:210}];
const patch=[
  {type:'point',t:.37,dir:'+z',P:32},
  {type:'udl-partial',from:.13,to:.82,dir:'-z',w:17},
  {type:'trapezoid',from:.225,to:.915,dir:'-z',w1:4,w2:27}
];

function equivalentLoads(shear){
  for(const shape of ['uniform','asc','desc']){
    // The same global force has nonzero axial and transverse projections.
    const q={type:'udl',dir:'-z',w:13.7,shape};
    const equivalent=shape==='uniform'?{type:'udl-partial',w:q.w}:
      {type:'trapezoid',w1:shape==='asc'?0:q.w,w2:shape==='desc'?0:q.w};
    const first=cantilever(shape,model(shear,inclined,[q]),inclined);
    const second=cantilever('full '+shape,model(shear,inclined,
      [{...equivalent,dir:q.dir,from:0,to:1}]),inclined);
    for(const id of ['S','U'])for(const [i,v] of first[id].memberResults.C.shape.entries())
      vector(second[id].memberResults.C.shape[i],v,shape+' equivalence '+i);
  }
}

function localAxial(shear){
  // Isolate first-order local-to-global transformation in the native
  // combination solver. A signed factor reverses the entire local load.
  const m=model(shear,inclined,patch.map(q=>({...q,coordinate:'local',dir:q.dir[0]+'x'})));
  m.loadCombinations[0].factors.D=-.8;
  const p=prepareElasticAnalysis(m);
  assert.ok(!p.terminal&&p.output.ok);
  assert.equal(p.combos.length,2);
  for(const c of p.combos){
    const r=solveElasticCombination(p,c),member=r.memberResults.C;
    assert.ok(r.ok&&r.summary.equilibriumOk&&member.stationEndClosure.qualified);
    assert.equal(member.shape.length,stations);
    for(const [i,v] of member.shape.entries()){
      const x=7*i/(stations-1);
      const u=patch.reduce((sum,q)=>sum+(q.dir[0]==='-'?-1:1)*work(q,7,x)[0],0)*c.factors.D/(E*.16);
      vector(v,inclined.map(t=>t*u/7),'local axial '+i);
      checked.points++;
    }
    vector(r.disp.B.slice(0,3),member.shape.at(-1),'local tip');
  }
}

function prescribedEnds(shear){
  const temp={type:'temperature',dT:-27,alpha:1.1e-5};
  for(const fixed of [false,true]){
    const m=model(shear,vertical,[...patch,temp]);
    const a=.00014,b=-.00021;
    m.nodes[0].prescribed={uz:a};
    if(fixed)m.nodes[1].prescribed={uz:b};
    const results=solve(m);
    for(const {id,factors} of m.loadCombinations){
      const r=results[id],L=4;
      const free=displacement(m.loads.slice(0,-1),vertical,shear,.4,factors);
      // A prescribed pair of end translations restrains free thermal
      // extension. Only the mechanical curvature of u survives.
      const slope=fixed?(b-a-free(L)[2])/L:temp.alpha*temp.dT*factors.D;
      close(r.disp.A[2],a,'prescribed start');
      if(fixed)close(r.disp.B[2],b,'prescribed end');
      for(const [i,v] of r.memberResults.C.shape.entries()){
        const x=L*i/(stations-1);
        vector(v,[0,0,a+slope*x+free(x)[2]],'thermal and support motion '+i);
        checked.points++;
      }
    }
  }
}

function fixedTransverse(shear){
  const m=model(shear,vertical,[{type:'udl-partial',from:0,to:1,w:25,dir:'+x'}]);
  Object.assign(m.nodes[1],{support:'custom',fix:[true,true,false,true,true,true]});
  const results=solve(m);
  for(const {id,factors} of m.loadCombinations){
    const q=25*factors.D,I=.4**4/12,As=.16*5/6;
    for(const [i,v] of results[id].memberResults.C.shape.entries()){
      const x=4*i/(stations-1),d=x*(4-x);
      vector(v,[q*d*d/(24*E*I)+(shear?q*d/(2*G*As):0),0,0],'fixed transverse '+i);
      checked.points++;
    }
  }
}

function splitColumn(shear){
  const m=model(shear,vertical,tip,true);
  const whole=cantilever('3D gravity and tip',m,vertical);
  // Unequal element lengths, alternating local axis sense. Added nodes
  // are free DOFs, not additional supports. Compare throughout each piece.
  const indices=[0,17,37,64,89,100];
  m.nodes=indices.map(i=>({id:i===0?'A':i===100?'B':'N'+i,x:0,y:0,z:4*i/100,
    ...(i===0?{support:'fixed'}:{})}));
  m.members=indices.slice(1).map((index,i)=>({...m.members[0],id:'M'+index,
    n1:m.nodes[i+i%2].id,n2:m.nodes[i+1-i%2].id}));
  const parts=solve(m);
  for(const {id,factors} of m.loadCombinations){
    const loads=[...m.loads,{case:'D',type:'udl',dir:'-z',w:gamma*.16}];
    const exact=displacement(loads,vertical,shear,.4,factors);
    for(const [i,index] of indices.entries()){
      vector(parts[id].disp[m.nodes[i].id].slice(0,3),whole[id].memberResults.C.shape[index],'split node '+index);
      checked.split++;
    }
    for(const part of m.members){
      const z=node=>m.nodes.find(n=>n.id===node).z,a=z(part.n1),b=z(part.n2);
      for(const [i,v] of parts[id].memberResults[part.id].shape.entries()){
        vector(v,exact(a+(b-a)*i/(stations-1)),'split '+part.id+' '+i);
        checked.points++;
      }
    }
    close(parts[id].summary.maxDisplacement,whole[id].summary.maxDisplacement,'split max');
  }
}

function nativeColumn(shear){
  for(const restrained of [false,true]){
    const m=model(shear,vertical,restrained?[{type:'udl',dir:'-z',w:11.5}]:tip,true);
    if(restrained)Object.assign(m.nodes[1],{support:'custom',fix:[false,false,true,false,false,false]});
    const saved=structuredClone(m);
    for(const side of [400,550]){
      const size=side/1000,A=size**2,L=4;
      const frame=analyzeFrame(m,side===400?[]:[{id:'C',b:side,h:side}]);
      assert.deepEqual(m,saved);
      const {summary:s}=frame;
      assert.deepEqual(s.changed,side===400?[]:['C']);
      close(s.selfWeight.beforeKN,gamma*.16*L,'original gravity');
      close(s.selfWeight.afterKN,gamma*A*L,'resized gravity');
      close(s.selfWeight.deltaKN,gamma*(A-.16)*L,'gravity change');
      const results=restrained?solve(frame.model):cantilever('resized',frame.model,vertical,size);
      for(const c of s.combinations){
        const id=c.comboId,r=results[id],factor=id==='S'?1:1.2;
        if(restrained){
          // Both axial ends fixed. The interior governs total displacement
          // even though all nodal translations and horizontal drifts are zero.
          const q=factor*(gamma*A+11.5);
          close(c.reaction[2],q*L,'support resultant');
          for(const node of ['A','B']){
            vector(r.disp[node].slice(0,3),[0,0,0],'fixed axial '+node);
            close(r.reactions[node].rz,q*L/2,'end force '+node);
          }
          for(const [i,v] of r.memberResults.C.shape.entries()){
            const x=L*i/(stations-1);
            vector(v,[0,0,-q*x*(L-x)/(2*E*A)],'restrained '+i);
            checked.points++;
          }
          close(c.maxDisplacementMm,1000*q*L**2/(8*E*A),'interior maximum');
          if(id==='S')close(c.maxServiceDeflectionMm,0,'no horizontal drift');
        }else{
          close(c.reaction[2],factor*(gamma*A*L+210),'cantilever gravity');
          if(id==='S')close(c.maxServiceDeflectionMm,1000*Math.hypot(...r.disp.B.slice(0,2)),'tip drift');
        }
        close(c.maxDisplacementMm,r.summary.maxDisplacement*1000,'native combination');
        close(id==='S'?s.maxServiceDisplacementMm:s.maxDisplacementMm,c.maxDisplacementMm,'native maxima');
        checked.native++;
      }
    }
  }
}

for(const shear of [false,true]){
  cantilever('nodal only',model(shear,vertical,tip),vertical);
  for(const q of patch)cantilever(q.type,model(shear,vertical,[q]),vertical);
  cantilever('superposed axial cuts',model(shear,vertical,patch),vertical);
  cantilever('inclined partial and trapezoid',model(shear,inclined,[...patch,
    {type:'trapezoid',from:.11,to:.73,dir:'+x',w1:24,w2:3},
    {type:'udl-partial',from:.29,to:.845,dir:'-y',w:5.3}]),inclined);
  equivalentLoads(shear);
  localAxial(shear);
  prescribedEnds(shear);
  fixedTransverse(shear);
  splitColumn(shear);
  nativeColumn(shear);
}
console.log('Prismatic frame axial and transverse recovery passed',JSON.stringify(checked));
