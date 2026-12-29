// Run from the repository root under Node 24. Independent geometry only.
// The fixed query imports an in-memory candidate. The ordinary module
// and its dependencies retain their normal identities. Nothing is written.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

assert.equal(process.argv.length,2);
const file=pathToFileURL(resolve('src/design/rc39/anchor.js'));
const target=new URL('?c39-levels=127-v1',file);
const folders=[new URL('.',file),new URL('.',import.meta.url)];
const inventory=()=>folders.map(url=>readdirSync(url).sort());
const files=inventory(),bytes=readFileSync(file);
const normalize=s=>Buffer.from(s).toString('utf8').replaceAll('\r\n','\n');
const hash=s=>createHash('sha256').update(s).digest('hex');
const source=normalize(bytes),base=hash(source);
assert.equal(base,'84d591074cb078e86ceae1dbe2bf7d673606de466888b27b28a889e35ba4498a');
const from="  return {y,z:s*(floor===1&&axis==='X'?58.5:barHalfWidth),diameter,area,designation};";
const to="  return {y:i===0||i===4?Math.sign(y)*(axis==='X'?[277.95,273.55,274.85]:[265.25,260.85,262.15])[floor-1]:y,z:s*(floor===1&&axis==='X'?58.5:barHalfWidth),diameter,area,designation};";
const rows=source.split('\n');
assert.deepEqual(rows.flatMap((v,i)=>v===from?[i+1]:[]),[24]);
assert(!rows.includes(to));
rows[23]=to;
const overlay=rows.join('\n'),candidate=hash(overlay);
assert.equal(candidate,'7e3267473a7f07880b1cf0121455de483056c5cec968443c5a407e8f78e13dd3');

const original=await import(file.href);
const {C39,dims39,detail39}=await import(new URL('model.js',file));
const {columns39}=await import(new URL('cage.js',file));
assert.equal(C39,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
const shapes=dims39.flatMap(([bx,hx,by,hy],i)=>[['X',i+1,bx,hx],['Y',i+1,by,hy]]);
const positions=a=>shapes.map(([axis,f])=>a.bars39(axis,f));
const before=positions(original);
let loads=0,a;
const hook=registerHooks({load(url,context,next){
 const result=next(url,context);
 if(url!==target.href)return result;
 assert.equal(++loads,1);
 assert.equal(result.format,'module');
 assert.equal(normalize(result.source),source);
 return {...result,source:overlay};
}});
try{a=await import(target.href);}finally{hook.deregister();}
assert.equal(loads,1);
assert.notEqual(a,original);
const {colB,cover,roofHead}=detail39;
const {abs,max,min,hypot,sign,PI}=Math;
const near=(x,y)=>assert(abs(x-y)<1e-7,[x,y].join(' vs '));
const G=80/3;
let changes=0,totalChanges=0,sets=0,lengthDelta=0,nominalLength=0,inspection;
const sections=shapes.map(([axis,f,B,H],i)=>{
 const x=axis==='X',count=x?3:4,dy=[0,5.8,4.5][f-1];
 const proposed=a.bars39(axis,f);
 assert.equal(proposed.length,10);
 for(const [j,b] of proposed.entries()){
  const {y,...rest}=before[i][j];
  const {y:now,...other}=b;
  assert.deepEqual(other,rest);
  const moved=dy>0&&b.diameter===12.7;
  near(now,y-(moved?sign(y)*dy:0));
  if(now!==y){assert(moved);changes++;totalChanges+=count;}
 }
 const g=a.beamAudit39(axis,colB,B,H,f);
 const {Aoh,ph}=g.hoop,old=original.beamHoop39(axis,f);
 near(Aoh,old.Aoh-2*old.w*dy);near(ph,old.ph-4*dy);
 const s=original.beamSchedule39(axis,colB);
 near(g.s,s.s);
 assert.equal(g.n,s.n);
 assert(g.reserve>=0&&g.coverAt5>=40&&g.firstMax<=50&&g.supportAt2<150);
 inspection??={...g.inspection,jig:g.jig};
 assert.deepEqual(inspection,{...g.inspection,jig:g.jig});
 assert(g.inspection.status==='NOT_CHECKED'&&g.closure>g.inspection.closureRelative);
 assert(g.adjacent7<G&&g.unbound5<G);
 const reference=original.beamPaths39(axis,colB,B,H,f);
 const difference=g.cut[0]-reference.hoops[0].centerlineLength;
 near(difference,-4*dy);
 for(const [k,t] of reference.ties[0].entries())near(g.cut[k+1],t.centerlineLength);
 nominalLength+=count*s.n*g.cut.reduce((u,v)=>u+v,0);
 sets+=count*s.n;lengthDelta+=count*s.n*difference;
 return {axis,f,count,outer:proposed[9].y,Aoh,ph,S:Aoh-5*ph,p:ph+10*PI,
  pitch:g.s,local:g.local,firstMax:g.firstMax,cover:g.coverAt5,supported:g.supportAt2,
  adjacent:g.adjacent,internal:g.internal-2*g.jig,closure:g.closure,reserve:g.reserve,
  cut:g.cut[0],difference};
});
assert.deepEqual([changes,totalChanges,sets],[16,56,1062]);
near(lengthDelta,-14584.8);
assert(abs(nominalLength-lengthDelta-2840929.91302626)<1e-5);
const volumeFactor=PI*9.53**2/4/1e9;
const d10={nominalLength,geometricM3:nominalLength*volumeFactor,deltaGeometricM3:lengthDelta*volumeFactor};
near(min(...sections.map(t=>t.cover)),40.23086953782261);
near(max(...sections.map(t=>t.supported)),149.34906214976485);
assert(min(...sections.map(t=>t.cover))-1<40&&max(...sections.map(t=>t.supported))+1>150);

// A vertical column bar projects to one point. Bound each chord with
// a rectangle, including the sagitta, an extra +5 at the free tip and
// independent ±5 per horizontal coordinate for each of the two bars.
const rods=columns39();
assert.equal(rods.length,16);assert.equal(rods.filter(t=>t.designation==='D29').length,4);
let pairs=0,axial=Infinity,witness=Infinity;
function plan(beam){
 const {points,diameter,segmentErrors}=beam;
 assert.equal(segmentErrors.length,points.length-1);
 assert(segmentErrors.every(e=>Number.isFinite(e)&&e>=0));
 const spine=points.slice();
 if(beam.kind==='hook'){
  const end=beam.primitives.at(-1);
  spine.push(end.end.map((v,i)=>v+5*end.endTangent[i]));
 }
 for(const bar of rods){
  const radii=(diameter+bar.diameter)/2;
  for(let i=1;i<spine.length;i++){
   const a=spine[i-1],b=spine[i];
   const offset=(x,k)=>max(0,min(a[k],b[k])-x-10,x-max(a[k],b[k])-10);
   axial=min(axial,hypot(offset(bar.y,1),offset(bar.z,2))-radii-(segmentErrors[i-1]??0));
  }
  // This tip line crosses the rod's transverse coordinate, so the
  // perpendicular distance here is attained, not just a box bound.
  if(beam.kind==='hook'){
   const t=beam.primitives.at(-1),k=beam.axis==='X'?1:2,l=3-k;
   const p=[0,bar.y,bar.z];
   near(t.start[k],t.end[k]);
   if((t.start[l]-p[l])*(t.end[l]-p[l])<0)
    witness=min(witness,abs(t.start[k]-p[k])-10-radii);
  }
  pairs++;
 }
}
let joints=0,tied=0,hooked=0,straight=0,through=0;
let tension=0,compression=0,throughRatio=0,discontinuous=Infinity,tail=Infinity,behind=Infinity,cross=Infinity;
for(let floor=1;floor<=3;floor++)for(const i of [0,1])for(const j of [0,1,2]){
 const panelH=dims39[floor-1][1],above=floor===3?panelH/2+roofHead:3000;
 const paths=a.jointBeams39(colB,cover,i,j,floor);
 const r=a.jointAudit39(i,j,{colB,cover,panelH,above,below:3000,floor});
 assert.equal(paths.length,20);assert.equal(r.crossings.contacts,20);
 near(r.crossings.freeAt5,-10);
 tied+=r.crossings.contacts;cross=min(cross,r.crossings.at5);joints++;
 for(const [k,p] of paths.entries()){
  const t=r.records[k];
  assert.equal(p.kind,t.kind);
  plan(p);
  if(t.kind==='through'){through++;throughRatio=max(throughRatio,t.ratio);assert(t.ratio<1);continue;}
  tension=max(tension,t.ratio);compression=max(compression,t.compressionRatio);
  if(t.kind==='hook'){
   hooked++;
   near(t.tail,158);near(t.insideRadius+t.d/2,45);
   tail=min(tail,t.tail-5-12*t.d);
   discontinuous=min(discontinuous,t.side,t.vertical);behind=min(behind,t.beyond);
  } else straight++;
 }
}
assert.deepEqual([joints,tied,pairs,hooked,straight,through],[18,360,5760,120,180,60]);
near(axial,26.85);near(axial,witness);
assert(axial>=G&&witness-.2<G&&cross>=G&&tension<=1&&compression<=1);
assert(tail>=0&&discontinuous>=70&&behind>=40);
assert.equal(await import(file.href),original);
assert.deepEqual(positions(original),before);
assert.deepEqual(readFileSync(file),bytes);assert.deepEqual(inventory(),files);
console.log(JSON.stringify({schema:'C39-hook-levels-1',basis:C39,base,candidate,loads,
 sourceLine:24,changes,totalChanges,sets,lengthDelta,d10,inspection,sections,
 joints,tied,pairs,hooked,straight,through,tension,compression,throughRatio,discontinuous,behind,tail,cross,
 axial,independent51:witness-.2,originalUnchanged:true,filesAdded:0,
 panelLevelsChecked:false,strengthChecked:false,asBuilt:'NOT_CHECKED',sourceRowsReclassified:0,adopted:false,
 fabricationApproved:false,designTransferAllowed:false,status:'REVIEW_REQUIRED'}));
