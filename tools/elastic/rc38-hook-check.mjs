// Counterfactual geometry for hooked D16 ends. No automatic KDS credit.
import assert from 'node:assert/strict';
import {cage38,columns38,gap} from '../../src/design/rc31/rc38Paths.js';
import {columnContacts38} from '../../src/design/rc31/rc38Contacts.js';
import {rows,C38,dims38,db,core,AB} from './rc38-panel-cases.mjs';
import {beamHook38,mirror38,ninetyLimits38,signs38} from './rc38-hook.mjs';

const {min,max,hypot,sqrt,abs}=Math,G=80/3;
const near=(a,b)=>abs(a-b)<1e-6;
const g=cage38(),cols=columns38(g);
const orientations=new Map(),R=87;
const tallies=(id='')=>({id,low:Infinity,count:0});
function include(record,best,fields){
 assert(Number.isFinite(best.low));
 const n=record.count+1;
 if(best.low<record.low)Object.assign(record,best,fields);
 record.count=n;
}

function oriented(signs){
 const name=signs.join(',');
 if(orientations.has(name))return orientations.get(name);
 const hoops=g.hoops.map(p=>mirror38(p,signs));
 const geometry=columnContacts38({hoops},cols);
 const identities=cols.map(p=>cols.findIndex(t=>near(t.y,signs[0]*p.y)&&near(t.z,signs[1]*p.z))+1);
 assert(!identities.includes(0)&&new Set(identities).size===16);
 const exterior=[];
 for(const axis of [1,2]){
  const sign=-signs[axis-1],cross=3-axis;
  const t=hoops[0].primitives.find(t=>t.kind==='line'&&near(t.start[0],0)&&near(t.end[0],0)&&
    near(t.start[axis],sign*348.9)&&near(t.end[axis],sign*348.9)&&t.start[cross]*t.end[cross]<0);
  assert(t,'missing far straight side');
  exterior.push({sign,axis,flatHalf:min(abs(t.start[cross]),abs(t.end[cross]))});
 }
 const v={signs,hoops,exterior,geometry,identities};
 orientations.set(name,v);return v;
}

const boundary=tallies('boundary'),reflected=tallies('anchor'),otherBars=tallies('straight'),
 cageVsStraight=tallies('straight-hoop'),corner=tallies('90-corner');
const map=new Map();
function check(row,mirror,angle){
 const signs=mirror?signs38(row.node):[1,1],{hoops,exterior}=oriented(signs);
 if(mirror){
  const key=row.node.slice(2);
  if(map.has(key))assert.deepEqual(map.get(key),signs);
  map.set(key,signs);
 }
 const hooks=row.rods.map(rod=>{
  const axis=rod.id.startsWith('BX')?1:2,i=3-axis;
  const p=beamHook38(rod,angle===180?{R}:{angle,R:3.5*db});
  if(mirror){
   const end=rod.seg.find(t=>near(abs(t[axis]),core));
   assert(Math.sign(end[axis])===exterior[axis-1].sign);
   assert(p.bounds.min[0]>=db/2&&p.bounds.max[0]<=row.h-db/2);
   assert(max(abs(p.bounds.min[i]),abs(p.bounds.max[i]))<=core-db/2);
  }
  return {id:rod.id,path:p};
 });
 const straight=row.bars.filter(v=>!row.rods.includes(v));
 const bars=[...straight,...hooks],inspected=mirror&&angle===180;
 const byBar=hooks.map(v=>tallies(v.id));
 for(let i=0;i<bars.length;i++){
  const a=bars[i],target=i<straight.length?null:byBar[i-straight.length];
  for(let j=0;j<i;j++){
   const b=bars[j],who=j<straight.length?null:byBar[j-straight.length];
   if(b.id===a.id||(!target&&!inspected))continue;
   // For 90°, testing column bars alone already fails every end.
   if(!target||angle===180||b.id.startsWith('C')){
    const result=gap(a.path,b.path);
    if(target){
     include(target,result,{other:b.id});
     if(who)include(who,result,{other:a.id});
     if(angle===90)include(corner,result,{node:row.node,aId:a.id,bId:b.id});
    }else include(otherBars,result,{node:row.node,aId:a.id,bId:b.id});
   }
  }
  if(angle!==180||a.id.startsWith('C')||!target&&!inspected)continue;
  for(const [idx,z]of row.H.entries())for(const [k,p]of hoops.entries()){
   const data={node:row.node,aId:a.id,other:'H'+(k+1),tier:idx+1,z};
   const result=gap(a.path,p,0,z);
   include(target??cageVsStraight,result,data);
  }
  if(inspected&&target){
   // The axial envelope includes the stirrup radius. The nearest
   // exterior column cage is at least 34 mm from the panel.
   const beyond=min(a.path.bounds.min[0],row.h-a.path.bounds.max[0])+34-
    max(...hoops.map(p=>max(abs(p.bounds.min[0]),abs(p.bounds.max[0]))+p.diameter/2))-db/2;
   include(boundary,{low:beyond},{node:row.node,aId:a.id});
  }
 }
 if(inspected)for(const p of byBar)include(reflected,p,{node:row.node});
 return {node:row.node,signs,passed:byBar.filter(v=>v.low>=G).length,count:byBar.length,
  min:min(...byBar.map(t=>t.low)),byBar,...(inspected&&process.argv.includes('--details')?
   {anchors:hooks.map(b=>({id:b.id,primitives:b.path.primitives}))}:{})};
}

const baseline=rows.map(t=>check(t,false,180));
const cases=rows.map(t=>check(t,true,180));
const ninety=rows.map(t=>check(t,true,90));
const limits=ninetyLimits38({rows,corner:cols[0].y,exteriorSide:348.9,
 flatHalf:min(...[...orientations.values()].flatMap(o=>o.exterior.map(v=>v.flatHalf)))});
const summary=a=>({panels:a.filter(t=>t.passed===t.count).length,ends:a.reduce((n,t)=>n+t.passed,0),
 min:min(...a.map(t=>t.min))});
const unchanged=summary(baseline),trial=summary(cases),horizontal90=summary(ninety);
const perimeter=cases.flatMap(t=>t.byBar).filter(t=>!/^BX.1:/.test(t.id)).length;
const hookBasis=max(8*db,150,400*db/(5.4*sqrt(40))),straightRequired=3.5*hookBasis;
const straightUnbent=400+core-db/2-R,straightEquivalent=straightUnbent-(400-core)*(1-1/1.6);
const bestStraight=400+core-db/2-3.5*db-(400-core)*(1-1/1.6);
const status={C38,dims38,scope:'INDEPENDENT_PANEL_GEOMETRY_ONLY',adopted:false,qualified:false,
 unresolved:['KDS142080_4_6_4_180','KDS142052_4_1_5_5','INTEGRITY_CONTINUITY_AND_AREA',
 'STIRRUP_ANCHORAGE','HX_SUPPORT','SAME_HOOP_150','ASSEMBLY','PLACEMENT_TOLERANCE','END_ZONE','FOUNDATION'],
 limit:G,rodEnds:120,perimeter,horizontal90,limits,corner,
 horizontal180:{original:unchanged,mirrored:trial,R,insideRadius:R-db/2,tail:4*db,
  reach:core,bendStart:core-db/2-R,returnOffset:55+2*R,returnEnd:core-db/2-R-4*db,
  exteriorEndCover:400-core,faces:Object.fromEntries(map),
  basis52:max(8*db,150,.24*db*400/sqrt(40)),hookBasis,straightRequired,straightUnbent,straightEquivalent,bestStraight,straightLower:2.5*hookBasis,
  pairArea:2*AB,maxNegRequired:12*AB,maxPosRequired:8*AB},
 support:[...orientations.values()].map(t=>({signs:t.signs,ids:t.geometry.check.map(c=>c.ids),
  closure:min(...t.geometry.check.map(c=>c.closure)),minOther:min(...t.geometry.check.map(c=>c.minOther))})),
 minima:{reflected,otherBars,cageVsStraight,boundary}};
assert.equal(unchanged.ends,90);
assert.equal(trial.panels,18);
assert.equal(trial.ends,120);
assert.equal(horizontal90.ends,0);
assert.equal(perimeter,96);
assert.equal(map.size,6);
assert.equal(orientations.size,4);
assert(near(trial.min,27)&&Object.values(status.minima).every(t=>t.count>0&&t.low>=G));
assert(straightEquivalent<straightRequired&&straightUnbent<straightRequired&&bestStraight<straightRequired);
assert(reflected.count===120&&otherBars.count===9642&&cageVsStraight.count===5400&&boundary.count===120);
assert.throws(()=>beamHook38(rows[0].rods[0],{R:55.6}),/BEND/);
assert.throws(()=>beamHook38(rows[0].rods[0],{angle:135}),/BEND/);
assert.throws(()=>signs38('N1100'),/NODE/);
assert.throws(()=>mirror38(g.hoops[0],[1,0]),/MIRROR/);
console.log(JSON.stringify(process.argv.includes('--details')?
 {status,cases,baseline,ninety,cages:[...orientations.values()].map(t=>({signs:t.signs,identity:t.identities,
 paths:t.hoops.map(v=>v.primitives)}))}:status,null,2));
