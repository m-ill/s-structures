// Synthetic C39. Run with Node 24 from the repository root. No writes.
// Separate sensitivity for the two outer X1 D10 cross ties. Preserve
// every hoop, bar, plane offset, material and nominal beam section.
import assert from 'node:assert/strict';
import {C39,dims39} from '../../src/design/rc39/model.js';
import {beamPaths39,beamAudit39} from '../../src/design/rc39/anchor.js';
import {selfGap39} from '../../src/design/rc39/self.js';
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';
import {gap} from '../../src/design/rc31/rc38Paths.js';
import {contacts38,clear38} from '../../src/design/rc31/rc38Contacts.js';
assert.equal(C39,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb');
const {abs,hypot,max,min,sign}=Math,db=9.53,jig=2,place=5,G=80/3;
const near=(a,b)=>assert(abs(a-b)<1e-7,[a,b].join(' vs '));
near(clear38,G);
// No bar is modified in the source model.
const old=[57.4,57.7,58],wide=[58,63,68],retain=[57.5,61.5,65.5];
const curved=(key,j)=>key==='X1'&&j!==1;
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

// Genuine CT arc contacts even if no tessellation point is the apex.
// A tilted free extension replaces continuous seating along the leg by
// a tangent point. Do not claim the original straight-tail seating.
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
   const arc=[p[1],p.at(-2)].find(a=>sign(a.center[2])===side);
   const apex=[0,arc.center[1],arc.center[2]+side*arc.radius];
   near(hypot(...arc.center.map((v,i)=>v-apex[i])),arc.radius);
   const dot=w=>w.reduce((sum,v,k)=>sum+v*(apex[k]-arc.center[k]),0);
   const angle=Math.atan2(dot(arc.v),dot(arc.u));
   assert(angle/arc.sweep>=-1e-7&&angle/arc.sweep<=1+1e-7);
   function check(q){
    near(q[2],leg.start[2]);near(q[2],leg.end[2]);
    near(leg.start[0],0);near(leg.end[0],0);
    assert((q[1]-leg.start[1])*(q[1]-leg.end[1])<0);
   }
   check(apex);
   if(abs(arc.sweep)<2&&p.length===5){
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

function verify(key,B,H,baseline,range,theta=50,leg=10,radius=34){
 const [axis,n]=key,floor=Number(n),ob=baseline;
 const shifts=[0,...ob.offsets];
 let inside=Infinity,adjacent=Infinity,other=Infinity,cover=Infinity,support=0,self=Infinity,ctSelf=Infinity;
 const ends=[];
 for(const cut of [-1,0,1]){
  const {hoops,ties,bars,schedule}=beamPaths39(axis,900,B,H,floor,11,undefined,cut);
  assert.equal(schedule.n,ob.n);
  near(schedule.s,ob.s);assert.deepEqual(schedule.offsets,ob.offsets);
  const lengths=Array(3).fill(range[cut+1]);
  const groups=hoops.map((hoop,i)=>[hoop,...ties[i].map((t,j)=>curved(key,j)?bowed(t,theta,lengths[j],radius,leg):resize(t,i,lengths[j]))]);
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
    if(!curved(key,j))near(t.centerlineLength,ties[i][j].centerlineLength+lengths[j]-old[cut+1]);
    else{
     const p=t.primitives;
     assert.equal(p.length,8);near(p[i?2:5].length,leg);
     for(const end of [1,6])near(hypot(...p[end].center.map((v,k)=>v-ties[i][j].primitives[end===1?1:3].center[k])),0);
     for(const [k,v]of p.entries())if(k){
      near(hypot(...p[k-1].end.map((x,r)=>x-v.start[r])),0);
      near(hypot(...p[k-1].endTangent.map((x,r)=>x-v.startTangent[r])),0);
     }
     for(const a of t.primitives.slice(2,-2))if(a.kind==='arc')assert(a.radius>=3.5*db&&abs(a.sweep)<Math.PI/2);
    }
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
     const bound=min(gap(t,u,shifts[j],pos).low-2*place,gap(t,u,shifts[j],pos-2*place).low);
     adjacent=min(adjacent,bound);
     if(j||k)other=min(other,bound);
     else{
      near(t.bounds.max[0],11);near(u.bounds.min[0],0);
     }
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
 return {key,inside,adjacent,other,planeBound:min(other,ob.s-11-2*place-db),cover,support,self,ctSelf,changes,across,sets:count*ob.n,
  changed:count*ob.n*[0,1,2].filter(j=>curved(key,j)).length};
}


// Local coordinates from the 90° bend centre. The first axis points to
// the other bend centre. The second points outward in the section.
// A 10 mm tangent separates the 90° hook and the first reverse bend.
// Return exactly to the previous straight by solving its ordinate.
function bowed(t,angle,L,radius=34,leg=10){
 const p=t.primitives,first=Math.abs(p[1].sweep)<2,front=p[first?1:p.length-2],back=p[first?p.length-2:1];
 const sy=Math.sign(front.center[1]-p[2].start[1]),sz=Math.sign(back.center[2]-front.center[2]),D=Math.abs(back.center[2]-front.center[2]);
 const v=(x,y)=>[0,sy*y,sz*x],point=(x,y)=>[0,front.center[1]+sy*y,front.center[2]+sz*x];
 const line=(x,y,u,w)=>({kind:'line',start:point(x,y),end:point(u,w)});
 const arc=(x,y,r,a,b,theta)=>({kind:'arc',center:point(x,y),radius:r,u:v(Math.cos(a),Math.sin(a)),v:v(Math.cos(b),Math.sin(b)),sweep:theta});
 const {PI,sin,cos,acos,SQRT1_2:k}=Math,R=radius,r=front.radius,tail=(first?p.at(-1):p[0]).length;
 const h=angle*PI/180,s=sin(h),c=cos(h);
 const a=acos(1-((R-r)*(1-c)+leg*s)/(2*R)),E=(R-r)*s+leg*c+2*R*sin(a);
 assert(E<D&&a>0&&a+h<PI/2);
 const out=[
  line(-r*c+L*s,r*s+L*c,-r*c,r*s),
  arc(0,0,r,PI-h,PI*1.5-h,PI/2),
  line(-r*s,-r*c,-r*s+leg*c,-r*c-leg*s),
  arc((R-r)*s+leg*c,(R-r)*c-leg*s,R,-PI/2-h,-h,h+a),
  arc(E,-r-R,R,PI/2+a,a,a),
  line(E,-r,D,-r),
  arc(D,0,r,-PI/2,0,.75*PI),
  line(D+r*k,r*k,D+(r-tail)*k,(r+tail)*k)
 ];
 function flip(a){
  if(a.kind==='line')return {kind:'line',start:a.end,end:a.start};
  const {u,v,sweep:f}=a;return {...a,u:u.map((x,i)=>x*cos(f)+v[i]*sin(f)),v:u.map((x,i)=>x*sin(f)-v[i]*cos(f))};
 }
 const q=bentBarPath3d(first?out:out.reverse().map(flip),{maxAngle:PI/100});
 if(q.status!=='OK')throw Error(q.reason);
 return {...q,diameter:9.53};
}
function challenge(theta=50,leg=10,length=65.5){
 const {ties,hoops,schedule}=beamPaths39('X',900,250,695,1,11,undefined,1);
 const h=hoops[1],t=ties[1],top=bowed(t[2],theta,length,34,leg),bottom=bowed(t[0],theta,length,34,leg);
 const up=gap(part(h,16),part(top,0),0,schedule.offsets[2]);
 const dn=gap(bottom,t[1],schedule.offsets[0],schedule.offsets[1]);
 const tail=gap(part(top,0),part(top,7));
 // Record sensitivity if the tied leg were no longer a bearing plane.
 // The same paired legs as in C39 carry both contacts; the entire CT
 // lies on a plane db away, so the ideal wires can touch but not overlap.
 const side=k=>gap(part(h,5),part(top,k),0,schedule.offsets[2]);
 return {theta,leg,length,topUpper:up.high-4,bottomUpper:dn.high-4,
  selfUpper:tail.high,shortLink:side(2).low,reverseBend:side(3).low};
}

const bad=[challenge(48),challenge(54),challenge(50,11),challenge(50,10,76),challenge(50,10,80)];
assert(bad[0].topUpper<G&&bad[1].bottomUpper<G&&bad[2].bottomUpper<G);
assert(bad[3].selfUpper<4&&bad[4].selfUpper<0);
const contact=challenge();
assert(contact.shortLink>0&&contact.shortLink<4&&contact.reverseBend>4&&contact.reverseBend<G);
const base=[];
for(const [i,[wx,hx,wy,hy]]of dims39.entries())for(const [axis,B,H]of [['X',wx,hx],['Y',wy,hy]])
 base.push([axis+(i+1),B,H,beamAudit39(axis,900,B,H,i+1)]);
function trial(range){
 const rows=base.map(r=>verify(...r,range));
 const sum=k=>rows.reduce((s,v)=>s+v[k],0),least=k=>min(...rows.map(v=>v[k]));
 assert.deepEqual(['sets','changed','changes','across'].map(sum),[1062,372,3141,18]);
 const a=beamPaths39('X',900,250,695,1).ties[1][2];
 const p=bowed(a,50,range[1]);
 const extra=(372*(p.centerlineLength-a.centerlineLength)+2814*(range[1]-old[1]))/1000;
 return {range,changedShape:sum('changed'),total:sum('sets')*3,contacts:7*sum('sets'),
  switches:sum('changes'),across:sum('across'),X1:rows[0],minInside:least('inside'),minAdjacent:least('adjacent'),
  minCover:least('cover'),maxSupport:max(...rows.map(v=>v.support)),minClosure:least('self'),
  minCTSelf:least('ctSelf'),cut:p.centerlineLength,extraMetres:extra};
}
const primary=trial(retain),wider=trial(wide);
const original=beamPaths39('X',900,250,695,1).ties[1][2];
const trace=t=>t.points.map(p=>p.slice(1));
const projection=[trace(original),trace(bowed(original,50,retain[1]))];
near(primary.X1.inside,27.27290041969);near(wider.minInside,27.10874655929);
console.log(JSON.stringify({source:C39,adopted:false,sourceRowsReclassified:0,projection,primary,wider,contact,bad,screen:'GEOMETRY_ONLY',
 actualTieCapacity:'NOT_CHECKED',standardHook:'NOT_CHECKED',siteFit:'NOT_CHECKED',
 fullLengthBearing:false,designTransferAllowed:false,fabricationApproved:false}));
