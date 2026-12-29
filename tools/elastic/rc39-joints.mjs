// Verify and embed only the drawing data for the C39 review supplement.
// Model coordinates are [height, X, Y] in mm. All gap tests run on the
// original paths before rounding the coordinates for the illustration.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {Script} from 'node:vm';
import {cageCheck39,cagePaths39} from '../../src/design/rc39/cage.js';
import {C39,dims39} from '../../src/design/rc39/model.js';
import {jointBeams39} from '../../src/design/rc39/anchor.js';
import {gap} from '../../src/design/rc31/rc38Paths.js';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} / ${b}`);
const r=n=>{assert.ok(Number.isFinite(n));return Math.round(n*1e4)/1e4};
const xyz=([h,x,y])=>[r(x),r(y),r(h)];
const proof=cageCheck39({hX:dims39.map(t=>t[1]),hY:dims39.map(t=>t[3])});
const {geometry:g,clearance,stations,panels}=proof;
assert.deepEqual([g.width,g.columns.length,panels.length],[900,16,18]);
assert.equal(panels.reduce((n,p)=>n+p.unresolved,0),0);
const pool=[],idx=new Map();
const path=t=>{
 const k={axis:t.axis,role:t.role??t.kind,db:t.diameter,pts:t.points.map(xyz)};
 const id=JSON.stringify(k);
 if(!idx.has(id)){idx.set(id,pool.length);pool.push(k)}
 return idx.get(id);
};
const forms=[false,true].map(k=>cagePaths39(k));
const ties=forms.map(a=>a.map(path));
const columns=g.columns.map(t=>[t.y,t.z,t.diameter]);
// Recover the first draft at the same path indices. Each path is a
// rigid translation, so all chord error bounds remain unchanged.
const oldLevels=[-335,-201,-67,67,201,335];
const oldY={X:[-271.85,-141.95,-7.95,141.95,271.85],Y:[-259.15,-126.05,7.95,126.05,259.15]};
const before=b=>{
 const h=oldY[b.axis][Math.floor(b.index/2)];
 const dy=b.axis==='X'?Math.sign(b.points[0][2])*1.5:0;
 return {...b,points:b.points.map(([,x,y])=>[h,x,y+dy])};
};
const joints=panels.map(p=>{
 const {floor,nx,ny,control}=p;
 const rows=stations.filter(t=>t.zone==='panel'&&t.floor===floor);
 const beams=jointBeams39(g.width,g.cover,nx,ny,floor);
 const name='N'+floor+nx+ny;
 const anchor=[control.beam,control.bar,xyz(control.a),xyz(control.b),r(control.low)];
 near(control.low,p.nominalAxial);
 const levels=rows.map(t=>[r(t.z-[3600,6600,9600][floor-1]),+t.reverse]);
 assert.equal(levels.length,6);
 assert.equal(beams.length,20);
 const prior=floor===1?beams.map(before):[];
 const hits=[],each=[];
 for(const [i,[h,rev]] of levels.entries()){
  let best=Infinity,closest;
  for(const [j,t] of forms[rev].entries())for(const [k,b] of beams.entries()){
   const axisGap=Math.abs(t.plane+h-b.points[0][0])-(t.diameter+b.diameter)/2;
   assert.ok(axisGap>=clearance.required+10);
   let old;
   if(floor===1){
    const delta=Math.abs(t.plane+oldLevels[i]-prior[k].points[0][0])-(t.diameter+b.diameter)/2;
    if(delta<clearance.required+10){
     const u=gap(t,prior[k],oldLevels[i]),lo=Math.max(delta,u.low);
     if(u.high<clearance.required+10)old=[r(lo),xyz(u.a),xyz(u.b),r(u.high)];
     else assert.ok(lo>=clearance.required+10);
    }
   }
   if(!old&&axisGap>=best)continue;
   const v=gap(t,b,h),low=Math.max(axisGap,v.low);
   const rec=[i,j,k,r(low),xyz(v.a),xyz(v.b),r(v.high)];
   if(old)hits.push([...rec,...old]);
   if(low<best){best=low;closest=rec}
  }
  assert.ok(closest&&best>=clearance.required+5+p.tieError);
  each.push(closest);
 }
 assert.equal(p.independent5Failures,0);
 assert.equal(hits.length,floor===1?(ny===1?62:60):0);
 assert.ok(hits.every(h=>h[3]-10>=clearance.required&&h[10]-10<clearance.required));
 near(r(Math.min(...each.map(c=>c[3]))),r(p.nominalTies));
 hits.sort((a,b)=>a[7]-b[7]||a[3]-b[3]||a[0]-b[0]||a[2]-b[2]||a[1]-b[1]);
 return {name,floor,nx,ny,levels,hits,each,anchor,beam:beams.map(path),prior:prior.map(path),
  jig:r(p.clear),ind:r(p.independent5),limit:p.tieError,extra:r(p.extended)};
});
assert.equal(joints.reduce((n,p)=>n+p.hits.length,0),364);
assert.equal(joints.filter(p=>p.hits.length).length,6);
const payload={book:C39,designTransferAllowed:false,fabricationApproved:false,
 need:clearance.required,station:r(clearance.station),ind:r(clearance.independent5),
 columns,ties,pool,joints,oldLevels};
const json=JSON.stringify(payload).replaceAll('<','\\u003c');
const [arg,target,...rest]=process.argv.slice(2);
assert.ok(!rest.length&&(arg==='--check'&&!target||arg==='--output'&&target));
const src='docs/checks/rc39-joints.html';
const text=(await readFile(src,'utf8')).replaceAll('\r\n','\n');
const start='<script type="application/json" id="data">',end='</script>';
const [prefix,slot,...extra]=text.split(start);
assert.ok(slot&&extra.length===0&&slot.indexOf(end)>0);
const html=prefix+start+json+slot.slice(slot.indexOf(end));
const scripts=[...html.matchAll(/<script>([\s\S]+?)<\/script>/g)];
assert.equal(scripts.length,1);
new Script(scripts[0][1]);
if(arg==='--check')assert.ok(text===html,'C39 drawing differs from checked paths or pair records');
else await writeFile(target,html,{flag:'wx'});
console.log(JSON.stringify({book:C39,nodes:joints.length,revisedPairs:joints.map(p=>p.hits.length),paths:pool.length,bytes:Buffer.byteLength(html)}));
