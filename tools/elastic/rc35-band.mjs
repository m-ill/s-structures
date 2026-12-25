// R35 trial only. Supplemental bar counts never change the stored design.
import assert from 'node:assert/strict';
import {runFootingStudy} from './rc35-footings.mjs';
import {footingBarLayout} from '../../src/design/foundation/footingBarLayout.js';

const balanced=process.argv[2]==='--balance';
const [B,L,H]=balanced?[3890,3170,585]:[3950,3175,585];
const plans={
 nominal:[B,L,H,0,0],
 leastContact:[B-5,L-5,H-5,-10,-10],
 shortExtension:[B+5,L-5,H+5,-10,10]
};
function prepare(g){
 if(balanced){
  g.reinforcement.topB.spacing=.1413;
  Object.assign(g.reinforcement.topL,{diameter:19.1/1000,area:.0002865,unitMassKgPerM:2.25,designation:'D19'});
 }
 Object.assign(g.reinforcement.topL,{spacing:.320,minimumCenterCount:22});
 Object.assign(g.reinforcement.bottomL,{spacing:.160,minimumCenterCount:44});
}

function gaps(){
 return {columnClearMm:Infinity,parallelClearMm:Infinity,parallelMarginMm:Infinity,
  sideCoverMm:Infinity,oppositeCoverMm:Infinity};
}
function recordGaps(out,trial,mesh,grid){
 out.columnClearMm=Math.min(out.columnClearMm,grid.minGapMm);
 out.parallelMarginMm=Math.min(out.parallelMarginMm,grid.spacingMarginMm);
 for(const [i,key] of ['topB','topL','bottomB','bottomL'].entries()){
  const r=mesh.reinforcement[key].diameter/2,width=key.endsWith('B')?trial.L:trial.B;
  const {positions}=footingBarLayout(mesh,key.slice(0,-1),key.at(-1));
  out.parallelClearMm=Math.min(out.parallelClearMm,grid.pitch[i][0]-2*r*1000);
  out.sideCoverMm=Math.min(out.sideCoverMm,(positions[0]-r)*1000);
  out.oppositeCoverMm=Math.min(out.oppositeCoverMm,(width-positions.at(-1)-r)*1000);
 }
}
function minimumRecord(model,q,at,{design,fields,pressure,check,items,round,near},minQ){
 assert.deepEqual(at.dimensions,plans.leastContact);
 assert.equal(at.node,'N002');assert.equal(at.method,'sway');
 assert.equal(at.combo,'MIN-EY-N');assert.equal(at.offset,-.05);
 const m=design(model,'leastContact');
 const f=m.designDetails.foundations.find(g=>g.nodeId===at.node);
 const c=q.values.find(s=>s.comboId===at.combo&&s.offset===at.offset);
 const combo=m.loadCombinations.find(s=>s.id===at.combo);
 const reactions=Object.fromEntries(c.supports.map(s=>[
  s.node,Object.fromEntries(fields.map((k,i)=>[k,s[at.method][i]]))
 ]));
 const p=pressure(f,c,reactions[at.node]),row=check(m,f,{combo,reactions});
 near(p.trialMinKPa,minQ);
 assert.ok(row.result.every(v=>v.complete));
 return {signedReaction:fields.map(k=>round(reactions[at.node][k])),
  deadFactor:c.factors.D,slabWeightFactored:round(p.N-reactions[at.node].rz),
  base:['N','Mx','My','Mz'].map(k=>round(p[k])),
  trialMin:round(p.trialMinKPa),qMax:round(p.qMaxKPa),
  ratios:Object.fromEntries(items.map((k,i)=>[k,round(row.result[i].ratio)]))};
}
function rejectInvalidCounts(f){
 const modified=(key,n)=>{
  const g=structuredClone(f);
  g.reinforcement[key].minimumCenterCount=n;
  return footingBarLayout(g,key.slice(0,-1),key.at(-1));
 };
 for(const n of [0,-1,1.5,99,'22',null]){
  assert.equal(modified('topL',n).status,'NOT_CHECKED');
 }
 assert.equal(modified('topB',22).status,'NOT_CHECKED');
 assert.equal(modified('bottomL',98).status,'NOT_CHECKED');
 const automatic=structuredClone(f);
 delete automatic.reinforcement.topL.minimumCenterCount;
 const base=footingBarLayout(automatic,'top','L');
 assert.deepEqual(modified('topL',1).positions,base.positions);
 assert.equal(base.centerBand.count,balanced?18:17);
 return base.centerBand.count;
}
function screen(model,q,api){
 const {design,bars,extension,pressure,methods,fields,round,near}=api;
 const f=design(model,'nominal').designDetails.foundations[0];
 const {topL,bottomL}=f.reinforcement;
 assert.equal(topL.minimumCenterCount,22);assert.equal(bottomL.minimumCenterCount,44);
 assert.equal(topL.designation,balanced?'D19':'D16');
 near(topL.area,balanced ? .0002865 : .0001986);near(bottomL.area,.0001267);
 let regenerated=Infinity,fixed=Infinity,ratio=0,ratioFixed=0,layouts=0,minExtension=Infinity;
 let minQ=Infinity,at=null,actions=0,plan=Infinity,maxQ=0,maxAt=null;
 let criticalMargin=null,criticalHeld=null;
 const maxPitch=[0,0,0,0],minPitch=Array(4).fill(Infinity);
 const centralCounts=new Set(),regeneratedGaps=gaps(),fixedGaps=gaps();
 for(let b=B-5;b<=B+5;b++)for(let l=L-5;l<=L+5;l++)for(const x of [-10,10])for(const y of [-10,10]){
  const trial={...f,thickness:(H-5)/1000,B:b/1000,L:l/1000,columnOffsetX:x/1000,columnOffsetY:y/1000};
  plan=Math.min(plan,4600-b-20,3400-l-20);
  const grid=bars(model,trial),held=bars(model,trial,f);
  assert.ok(grid.positionOK&&held.positionOK);
  recordGaps(regeneratedGaps,trial,trial,grid);
  recordGaps(fixedGaps,trial,f,held);
  assert.deepEqual(grid.counts,[22,24,32,48]);
  assert.deepEqual(held.centre,[22,44]);assert.deepEqual(grid.centre,[22,44]);
  near(grid.fraction,round(24/22*2*l/(b+l)));
  near(held.fraction,grid.fraction);
  for(const [n,pair] of grid.pitch.entries()){
   maxPitch[n]=Math.max(maxPitch[n],pair[1]);minPitch[n]=Math.min(minPitch[n],pair[0]);
  }
  if(grid.marginMm<regenerated)criticalMargin=[b,l,x,y,...grid.critical];
  if(held.marginMm<fixed)criticalHeld=[b,l,x,y,...held.critical];
  // Independent reconstruction in mm. Each exterior strip carries one
  // top or two bottom bars, with no variation in the integer counts.
  for(const [face,n,m] of [['top',22,1],['bottom',44,2]]){
   const out=footingBarLayout(trial,face,'L'),edge=face==='top'?(balanced?99.55:97.95):96.35;
   const start=(b-l)/2+x;
   const pts=(lo,hi,k)=>Array.from({length:k},(_,z)=>lo+(hi-lo)*(2*z+1)/(2*k));
   const expected=[...pts(edge,start,m),...pts(start,start+l,n),...pts(start+l,b-edge,m)];
   assert.equal(out.count,expected.length);
   out.positions.forEach((pos,z)=>near(pos*1000,expected[z]));
  }
  layouts++;
  centralCounts.add(grid.centre.join('/'));
  ratio=Math.max(ratio,grid.fraction);ratioFixed=Math.max(ratioFixed,held.fraction);
  regenerated=Math.min(regenerated,grid.marginMm);fixed=Math.min(fixed,held.marginMm);
  for(const h of [H-5,H+5]){
   const g={...trial,thickness:h/1000};
   minExtension=Math.min(minExtension,extension(g));
   if(![B-5,B+5].includes(b)||![L-5,L+5].includes(l))continue;
   for(const c of q.values)for(const s of c.supports)for(const method of methods){
    const [rx,ry,rz,mx,my]=s[method],N=rz+2.4*9.80665*g.B*g.L*g.thickness*c.factors.D;
    const tx=mx+rz*g.columnOffsetY-g.thickness*ry,ty=my-rz*g.columnOffsetX+g.thickness*rx;
    const trialQ=(N-6*(Math.abs(tx)/g.L+Math.abs(ty)/g.B))/(g.B*g.L);
    const high=(N+6*(Math.abs(tx)/g.L+Math.abs(ty)/g.B))/(g.B*g.L);
    assert.ok(rz>0&&trialQ>0&&Number.isFinite(high));
    if(high>maxQ+1e-10){
      maxQ=high;maxAt={dimensions:[b,l,h,x,y],combo:c.comboId,offset:c.offset,node:s.node,method};
    }
    if(trialQ<minQ-1e-10){
     const p=pressure(g,c,Object.fromEntries(fields.map((field,z)=>[field,s[method][z]])));
     near(trialQ,p.trialMinKPa);
     minQ=trialQ;
     at={dimensions:[b,l,h,x,y],combo:c.comboId,offset:c.offset,node:s.node,method};
    }
    actions++;
   }
  }
 }
 assert.ok(actions===57600&&layouts===484&&plan===(balanced?205:200)&&minQ>0&&minExtension>0);
 for(const g of [fixedGaps,regeneratedGaps]){
  for(const key of Object.keys(g))g[key]=round(g[key]);
  assert.ok(g.sideCoverMm>=90&&g.oppositeCoverMm>=90&&g.parallelMarginMm>0);
 }
 assert.ok(Math.max(ratio,ratioFixed)<.99);
 const minimum=minimumRecord(model,q,at,api,minQ);
 return {layouts,actions,minQ:round(minQ),at,plan,ratio,ratioFixed,
  maxQ:round(maxQ),maxAt,regenerated,fixed,minPitch,maxPitch,
  regeneratedGaps,fixedGaps,criticalMargin,criticalHeld,minExtensionMm:round(minExtension),
  centralCounts:[...centralCounts].sort(),automaticTopCenterCount:rejectInvalidCounts(f),minimum,
  distributionBasis:'provided-central-share-only',outerRequiredAreaVerified:false,
  fabricationApproved:false,adopted:false};
}

if(import.meta.main)runFootingStudy(process.argv.slice(balanced?3:2),{
 version:balanced?'rc35-footing-balance-v1':'rc35-footing-band-v1',plans,prepare,screen
});
