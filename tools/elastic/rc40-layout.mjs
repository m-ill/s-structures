// C40. Full two-level cages and beam ends. All distances in mm from
// the surveyed column centreline and local joint datums.
import assert from 'node:assert/strict';
import {a as beams,dims39,shapes} from './rc39-hook-layout.mjs';
import {trial40,C40,nominal,limits,edges,cover} from './rc40-model.mjs';
import {columns,cage,cage40} from './rc40-cage.mjs';
const {abs,sign,max,min,hypot}=Math;
const G=80/3,D=15.9,datum=[3600,6600,9600],outside=[386.6,383.65,386.25],tol=[.2,.5,.5];
const near=(a,b)=>assert(abs(a-b)<1e-7,[a,b].join(' vs '));
export function elevations40(){
 const rows=[],ranges=[];
 function put(z,e,zone,floor){
  rows.push({z,e,zone,floor,reverse:!!(rows.length%2)});
 }
 for(const [v,e] of [[540,4],[465,4],[385,4],[289,3.5],[161,1.5],[32,1.5]])put(-v,e,'embed',0);
 for(let i=0;i<3;i++){
  const floor=i+1,L=i?datum[i-1]+outside[i-1]:32,U=datum[i]-outside[i];
  const n=i?33:36,err=i?3.5:4,start=rows.length;
  for(let j=0;j<=n;j++)put(L+j*(U-L)/n,j===n?tol[i]:j===0?(i?tol[i-1]:1.5):err,'shaft',floor);
  const range=rows.slice(start);
  const s=max(...range.slice(1).map((v,j)=>v.z-range[j].z+v.e+range[j].e));
  assert(s<=limits[i]&&(U-L)/n<=nominal[i]);
  ranges.push({floor,L,U,n:n+1,pitch:(U-L)/n,actual:s,limit:limits[i]});
  const p=edges[i];
  for(const [j,x] of [-p,-198.75,-66.25,66.25,198.75,i===2?331.25:p].entries())
   put(datum[i]+x,j===0||j===5&&i<2?tol[i]:.3,'panel',floor);
 }
 put(10001,3,'head',3);
 assert.equal(rows.length,130);
 let gap=Infinity,pitch=0;
 for(const [j,v] of rows.slice(1).entries()){
  const before=rows[j],delta=v.z-before.z,e=v.e+before.e;
  assert(delta>0&&v.reverse!==before.reverse);
  gap=min(gap,delta-e-2*D);
  pitch=max(pitch,delta+e);
 }
 assert(gap>=G&&pitch<=133.2&&rows[5].e-rows[5].z+D<=50&&rows[6].e+rows[6].z+D<=50);
 // One nominal hoop centre per pair of contacting layers. Separately
 // report the alternatives of the outer plane and the whole body.
 const ends=outside.map((q,i)=>{
  const [,x,,y]=dims39[i],hi=max(x,y)/2,lo=min(x,y)/2;
  const center=q+tol[i]-lo,farPlane=center+D/2,wholeOut=q-tol[i]-D-hi;
  const nearPlane=q-tol[i]-D/2-hi;
  assert(center<=50&&nearPlane>=0);
  return {floor:i+1,q,center,nearPlane,farPlane,wholeOut};
 });
 const roofCover=9600+377.5+120-(rows.at(-1).z+3+D);
 assert(roofCover>=40&&rows[0].z+rows[0].e+D<=-300);
 return {rows,ranges,gap,pitch,ends,roofCover,stations:rows.length*6,pieces:rows.length*60};
}

// Elevation shifts are only for the D13 layers. Every point of each
// beam path lies in one plane, even on the 90-degree hook. A rectangular
// enclosure of each chord plus sagitta bounds its distance to a long bar.
function plan(beam,bar,colError){
 const {points,diameter,segmentErrors}=beam;
 assert.equal(segmentErrors.length,points.length-1);
 const spine=points.slice();
 if(beam.kind==='hook'){
  const end=beam.primitives.at(-1);
  spine.push(end.end.map((v,i)=>v+5*end.endTangent[i]));
 }
 let least=Infinity;
 for(let i=1;i<spine.length;i++){
  const a=spine[i-1],b=spine[i],r=5+colError;
  const sep=(x,k)=>max(0,min(a[k],b[k])-x-r,x-max(a[k],b[k])-r);
  least=min(least,hypot(sep(bar.x,1),sep(bar.y,2))-(diameter+bar.diameter)/2-(segmentErrors[i-1]??0));
 }
 return least;
}
export function field40(){
 const gauge=cage40(),elevation=elevations40(),model=trial40(),bars=columns();
 const {rows}=elevation,forms=[cage(),cage(undefined,true)];
 const result=[],ends=[],beamSets=[],loose=[],panels=[];
 let paired=0,tied=0,axial=Infinity,axial5=Infinity,across=Infinity,joints=0,checks=0;
 assert(elevation.pitch<=gauge.pitchLimit);
 for(const [axis,f,B,H]of shapes){
  const group=model.designDetails.reinforcement.filter(t=>t.memberId.startsWith('B'+axis+f));
  assert.equal(group.length,axis==='X'?3:4);
  for(const r of group){
   const target=beams.bars39(axis,f);
   assert.equal(r.bars.length,target.length);
   for(const b of target)assert.equal(r.bars.filter(z=>z.designation===b.designation&&
    abs(z.y*1000-b.y)<1e-7&&abs(z.z*1000-b.z)<1e-7).length,1);
   for(const side of ['start','end'])if(r[side+'Extension']>0)near((r[side+'Extension']-r.cover)*1000,450-cover-D);
  }
  const g=beams.beamAudit39(axis,900,B,H,f);
  assert(g.reserve>=0&&g.coverAt5>=40&&g.firstMax<=50&&g.supportAt2<150);
  beamSets.push({axis,f,count:g.n*group.length,cover:g.coverAt5,supported:g.supportAt2,first:g.firstMax,reserve:g.reserve});
 }
 assert.equal(beamSets.reduce((n,r)=>n+r.count,0),1062);
 for(let k=0;k<3;k++){
  const floor=k+1,panelH=dims39[k][1],above=floor===3?panelH/2+120:3000;
  const stations=rows.filter(r=>r.zone==='panel'&&r.floor===floor);
  const minBefore=checks;
  for(let x=0;x<2;x++)for(let y=0;y<3;y++){
   const paths=beams.jointBeams39(900,cover,x,y,floor),node='N'+floor+x+y;
   const c=model.designDetails.connections.find(j=>j.nodeId===node);
   near(c.jointCover*1000,cover);
   near(c.jointFirstStart*1000,panelH/2+stations[0].z-datum[k]);
   near(c.jointFirstEnd*1000,panelH/2-stations.at(-1).z+datum[k]);
   const r=beams.jointAudit39(x,y,{colB:900,cover,panelH,above,below:3000,floor});
   assert.equal(paths.length,20);assert.equal(r.crossings.contacts,20);
   tied+=r.crossings.contacts;across=min(across,r.crossings.at5);joints++;
   ends.push(...r.records);
   let least=Infinity,panelAxial=Infinity,free5=Infinity;
   for(const beam of paths){
    const z=beam.points[0][0],e=beam.diameter===12.7?tol[k]:1;
    for(const p of beam.points)near(p[0],z);
    for(const bar of bars){
     panelAxial=min(panelAxial,plan(beam,bar,2));
     axial5=min(axial5,plan(beam,bar,5));paired++;
    }
    // All six stations. The bound also holds after horizontal motion.
    for(const v of stations)for(const tie of forms[Number(v.reverse)]){
     const d=abs(v.z-datum[k]+tie.plane-z)-(D+beam.diameter)/2;
     least=min(least,d-e-v.e);free5=min(free5,d-10);
     checks++;
    }
   }
   // Adjacent shaft and roof stations have larger separation from
   // every beam layer than the two extremal panel stations.
   const outside=rows.filter(t=>!stations.includes(t));
   const bound=min(...outside.map(v=>abs(v.z-datum[k])-v.e-D))-
    max(...paths.map(b=>abs(b.points[0][0])+1+b.diameter/2));
   assert(bound>least&&least>=G&&panelAxial>=G,node+' '+[bound,least,panelAxial]);
   panels.push({node,least,free5,panelAxial,bound});
   axial=min(axial,panelAxial);loose.push(free5);
  }
  assert.equal(checks-minBefore,7200);
  result.push(min(...panels.slice(-6).map(p=>p.least)));
 }
 const count=k=>ends.filter(t=>t.kind===k).length;
 assert.deepEqual([joints,tied,paired,count('hook'),count('straight'),count('through'),checks],
  [18,360,5760,120,180,60,21600]);
 const terminal=ends.filter(t=>t.kind!=='through'),hooks=terminal.filter(t=>t.kind==='hook');
 const anchorage={tension:max(...terminal.map(t=>t.ratio)),compression:max(...terminal.map(t=>t.compressionRatio)),
  through:max(...ends.filter(t=>t.kind==='through').map(t=>t.ratio)),
  side:min(...hooks.map(t=>min(t.side,t.vertical))),behind:min(...hooks.map(t=>t.beyond)),
  tail:min(...hooks.map(t=>t.tail-5-12*t.d))};
 const minimum=min(elevation.gap,gauge.station,across,axial,...result);
 assert(minimum>=G&&min(...loose)<G&&max(anchorage.tension,anchorage.compression,anchorage.through)<=1);
 return {source:C40,gauge,elevation,joints,paired,tied,checks,result,minimum,axial,axial5,across,
  independent5:min(...loose),panels,beamSets,anchorage,asBuilt:'NOT_CHECKED',fabricationApproved:false,
  confinement:'REVIEW_INTERNAL_HOOP_AND_CENTRE_DATUM',designTransferAllowed:false};
}
if(import.meta.main)console.log(JSON.stringify(field40()));
