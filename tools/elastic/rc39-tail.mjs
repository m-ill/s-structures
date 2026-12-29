// Synthetic C39. Run with Node 24 from the repository root. No writes.
// Only straight free ends are varied. No change to the Book, shell,
// transverse steel credit, tolerances, bends or anchorage verdicts.
import assert from 'node:assert/strict';
import {C39,dims39} from '../../src/design/rc39/model.js';
import {beamPaths39,beamAudit39} from '../../src/design/rc39/anchor.js';
import {selfGap39} from '../../src/design/rc39/self.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
import {gap} from '../../src/design/rc31/rc38Paths.js';
import {contacts38,clear38} from '../../src/design/rc31/rc38Contacts.js';
assert.equal(C39,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
const {abs,hypot,max,min,sqrt,sign}=Math,db=9.53,jig=2,place=5,G=80/3;
const near=(a,b)=>assert(abs(a-b)<1e-7,[a,b].join(' vs '));
near(clear38,G);
// 1F-X CTs connecting the two outer D16 rows stay at 57.7±0.3.
const old=[57.4,57.7,58],wide=[58,63,68],retain=[57.5,61.5,65.5];
const fixed=(key,j)=>key==='X1'&&j!==1;
const shift=(p,x)=>[p[0]+x,p[1],p[2]];
const part=(p,k)=>{
 const start=p.primitiveIndices.indexOf(k),end=p.primitiveIndices.lastIndexOf(k)+1;
 assert(start>=0&&end>start);
 return {diameter:p.diameter,points:p.points.slice(start,end+1),segmentErrors:p.segmentErrors.slice(start,end)};
};
function resize(ct,phase,length){
 const q=structuredClone(ct.primitives);
 const tail=phase?q[0]:q.at(-1),free=phase?'start':'end',fixed=phase?'end':'start';
 assert(tail.kind==='line'&&length>=6*db);
 tail[free]=tail[fixed].map((v,i)=>v+(tail[free][i]-v)*length/tail.length);
 const path=bentBarPath3d(q);
 assert.equal(path.status,'OK');
 return {...path,diameter:db,units:{length:'mm'}};
}

// Both side bearings are physical and the 90° tail is fully seated.
// Check the seventh tail contact at finite, interior parameters.
function internal(h,ties,off){
 const legs=h.primitives.flatMap((p,k)=>p.kind==='line'&&abs(p.start[1]-p.end[1])>100?[k]:[]);
 assert.equal(legs.length,2);
 let clearance=Infinity,bearings=0;
 for(const [j,t]of ties.entries()){
  const p=t.primitives;
  near(abs(off[j]),db);
  assert(t.points.every(v=>abs(v[0])<1e-8));
  for(const k of legs){
   const leg=h.primitives[k],side=sign(leg.start[2]);
   const arc=[p[1],p[3]].find(a=>sign(a.center[2])===side);
   const apex=[0,arc.center[1],arc.center[2]+side*arc.radius];
   near(hypot(...arc.center.map((v,i)=>v-apex[i])),arc.radius);
   assert(t.points.some(x=>x.every((v,i)=>abs(v-apex[i])<1e-7)));
   function check(q){
    near(q[2],leg.start[2]);near(q[2],leg.end[2]);
    near(leg.start[0],0);near(leg.end[0],0);
    assert((q[1]-leg.start[1])*(q[1]-leg.end[1])<0);
   }
   check(apex);
   if(abs(arc.sweep)<2){
    const end=arc===p[1]?p[0]:p.at(-1);
    check(end.start);check(end.end);
   }
   bearings++;
  }
  for(const [k,u]of h.primitives.entries()){
   if(legs.includes(k))continue;
   if(j===2&&k===0){
    const v=abs(p[1].sweep)>2?p[0]:p.at(-1);
    const r=segmentClosest(u.start,u.end,shift(v.start,off[j]),shift(v.end,off[j]));
    near(r.distance,db);assert(min(r.s,r.t)>0&&max(r.s,r.t)<1);
    bearings++;
   }else clearance=min(clearance,gap(part(h,k),t,0,off[j]).low);
  }
  for(let i=0;i<j;i++)clearance=min(clearance,gap(t,ties[i],off[j],off[i]).low);
 }
 assert.equal(bearings,7);
 return clearance;
}

function verify(key,B,H,baseline,range){
 const [axis,n]=key,floor=Number(n),ob=baseline;
 const shifts=[0,...ob.offsets];
 let inside=Infinity,adjacent=Infinity,cover=Infinity,support=0,self=Infinity,ctSelf=Infinity;
 const ends=[];
 for(const cut of [-1,0,1]){
  const {hoops,ties,bars,schedule}=beamPaths39(axis,900,B,H,floor,11,undefined,cut);
  assert.equal(schedule.n,ob.n);
  near(schedule.s,ob.s);assert.deepEqual(schedule.offsets,ob.offsets);
  const lengths=[0,1,2].map(j=>(fixed(key,j)?old:range)[cut+1]);
  const groups=hoops.map((hoop,i)=>[hoop,...ties[i].map((t,j)=>resize(t,i,lengths[j]))]);
  for(const [i,row]of groups.entries()){
   const [outer,...ct]=row;
   const h=contacts38(outer,bars,{faces:true});
   assert.equal(h.ids.length,10);
   support=max(support,h.maxSupported+2*jig);
   self=min(self,h.closure,selfGap39(outer).low);
   inside=min(inside,internal(outer,ct,schedule.offsets)-2*jig);
   for(const [j,t]of ct.entries()){
    const c=contacts38(t,bars,{ct:true});
    assert.deepEqual(c.ids,[3+j*2,4+j*2]);
    near(c.bends[i],135);near(c.bends[1-i],90);
    near(c.tails[i],80+5*cut);near(c.tails[1-i],lengths[j]);
    assert(t.primitives.every(p=>p.kind==='line'||p.radius>=2.5*db-1e-8));
    near(t.centerlineLength,ties[i][j].centerlineLength+lengths[j]-old[cut+1]);
    ctSelf=min(ctSelf,selfGap39(t).low);
    inside=min(inside,c.minOther-2*jig);
   }
   if(!cut)ends[i]=ct.map(t=>abs(t.primitives[1].sweep)<2?0:1);
   for(const [j,t]of row.entries()){
    const b=t.bounds;
    cover=min(cover,min(B/2-max(b.max[2],-b.min[2]),H/2-max(b.max[1],-b.min[1]))-db/2-place);
    for(const [k,u]of groups[1-i].entries()){
     const pos=schedule.s+shifts[k];
     assert(t.bounds.max[0]+shifts[j]<u.bounds.min[0]+pos-2*place);
     adjacent=min(adjacent,gap(t,u,shifts[j],pos).low-2*place,gap(t,u,shifts[j],pos-2*place).low);
    }
   }
  }
 }
 for(let k=0;k<2;k++)assert.deepEqual(ends[k].map(s=>s?'positive-z':'negative-z'),ob.phases[k]);
 near(cover,ob.coverAt5);near(support,ob.supportAt2);near(self,ob.closure);
 assert(cover>=40&&support<150&&self>1&&ctSelf>2*jig);
 assert(inside>=G&&adjacent>=G&&ob.far>=G&&ob.firstMax<=50&&ob.local<81&&ob.face>=0);
 // Even within one length interval, all bearings occur before the
 // shortest free end. Interference is bounded by both longest ends.
 const count=axis==='X'?3:4,lines=axis==='X'?3:2,spans=count/lines;
 let changes=0,across=0;
 for(let k=0;k<lines;k++)for(let i=1;i<ob.n*spans;i++){
  assert(ends[i%2].every((v,j)=>v!==ends[1-i%2][j]));
  changes+=3;if(i===ob.n)across+=3;
 }
 return {key,inside,adjacent,cover,support,self,ctSelf,changes,across,sets:count*ob.n,
  fixed:count*ob.n*[0,1,2].filter(j=>fixed(key,j)).length};
}

// A true endpoint pair gives an upper bound on the physical minimum.
// The jig screen reserves 2 mm at each point *in addition* to checking
// these fixed endpoints. It is not an assertion that a 4 mm movement
// parallel to the chord is compatible with every tied contact.
function witnesses(){
 const a=beamPaths39('X',900,250,695,1,11,undefined,1);
 const h=a.hoops[1],leg=h.primitives[5],y=a.bars[6].y;
 const rise=leg.start[1]-y;
 near(leg.start[1],242.71943144422568);near(y,145.35);
 const bound=r=>rise-sqrt((db+G+r)**2-db**2);
 const endpoint=(L,r=0)=>hypot(db,rise-L-r)-db;
 const upperNoMotion=bound(0),upperWithReserve=bound(4);
 near(upperWithReserve,58.31880902778895);
 assert(endpoint(59,4)<G&&endpoint(63)<G&&endpoint(68)<G&&endpoint(75)<G);
 // Try all eight combinations of body direction with the same 90°-side
 // sequence. For an inward upper tail, the upper CT body nearly hits the
 // closure instead. Both witnesses are on non-bearing segments.
 let outward=0,inward=0,worst=0;
 for(let n=0;n<8;n++){
  const sides=[0,1,2].map(k=>(n>>k)&1?'left':'right');
  const src=beamPaths39('X',900,250,695,1,11,sides,1);
  for(const phase of [0,1]){
   const ct=resize(src.ties[phase][2],phase,68),outer=src.hoops[phase];
   const off=src.schedule.offsets[2];
   const r=sides[2]==='left'?gap(part(outer,4),ct,0,off):
    gap(part(outer,0),part(ct,2),0,off);
   if(sides[2]==='left')outward++;else inward++;
   assert(r.high<G&&r.low>0);
   worst=max(worst,r.high);
  }
 }
 // Replacing both ends by coplanar 135° hooks is not the required 90°
 // alternation. With the longest 85 mm tips it even overlaps in X1.
 const R=2.5*db,W=a.W;
 const double135=2*(W-R+(R-85)/Math.SQRT2)-db;
 assert(double135<0&&6*db<=old[0]&&old[2]<upperWithReserve);
 return {sixDb:6*db,upperNoMotion,upperWithReserve,free68:endpoint(68),
  free75:endpoint(75),move4at59:endpoint(59,4),double135,outward,inward,worst};
}

const cases=[];
for(const [i,[wx,hx,wy,hy]]of dims39.entries())for(const [axis,B,H]of [['X',wx,hx],['Y',wy,hy]]){
 const a=beamAudit39(axis,900,B,H,i+1),key=axis+(i+1);
 const b=verify(key,B,H,a,retain),c=verify(key,B,H,a,wide);
 assert(b.inside>=a.internal-4-1e-7&&b.adjacent>=a.adjacent-1e-7,key+' retained margin');
 cases.push({...c,oldInside:a.internal-4,retainInside:b.inside});
}
const sum=k=>cases.reduce((n,v)=>n+v[k],0);
const summary={sets:sum('sets'),fixed:sum('fixed'),wide:sum('sets')*3-sum('fixed'),
 alternations:sum('changes'),across:sum('across'),contactPoints:sum('sets')*7};
assert.deepEqual(summary,{sets:1062,fixed:372,wide:2814,alternations:3141,across:18,contactPoints:7434});
near(min(...cases.map(r=>r.inside)),26.92763951198);
near(min(...cases.map(r=>r.adjacent)),28.98570535461);
const sumLengthM=range=>summary.wide*(range[1]-old[1])/1000;
console.log(JSON.stringify({source:C39,summary,cases,ranges:{old,retain,wide},
 addedLengthM:[sumLengthM(retain),sumLengthM(wide)],counterexamples:witnesses(),
 status:'REVIEW_REQUIRED',adopted:false,sourceRowsReclassified:0,fieldStatus:'NOT_CHECKED',designTransferAllowed:false,fabricationApproved:false}));
