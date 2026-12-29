// Independent alternative for C39. The adopted cage and checks are unchanged.
import assert from 'node:assert/strict'
import {C39} from '../../src/design/rc39/model.js'
import {cageCheck39,cagePaths39} from '../../src/design/rc39/cage.js'
import {gap,line} from '../../src/design/rc31/rc38Paths.js'
import {jointBeams39} from '../../src/design/rc39/anchor.js'
import {arcBarContactCoverage} from '../../src/design/rc/arcBarContactCoverage.js'
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js'
import {selfGap39} from '../../src/design/rc39/self.js'
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js'
const {hypot,abs,min,max,atan2,cos,sin,asin,acos,PI}=Math
const P=396.8,c=326.6,d=249,T=(15.9+25.4)/2,rad=PI/180
const add=(a,b,t=1)=>a.map((x,i)=>x+t*b[i])
const rot=(a,b,t)=>add(a.map(v=>v*cos(t)),b,sin(t))
const proposal=[175,72,56.5,146,90,72.5,45,63.2,26]
function forms(reverse=false,z=proposal){
 const [a,b,e,f,y,r,l,u,v]=z
 // The 135 return reaches P after its first quarter. Solve the
 // 90 return contact angle for a horizontal common tangent. The
 // intermediate radius change then places the entire 90 tail at P.
 const t=asin((f+(b-f)*sin(y*rad)-(P-c))/(b-T))
 const w=acos(1-(b-T)/(a-T)*(1-cos(t)))
 const x=asin((P-c+(a-T)*sin(w)-e)/(a-e))/rad
 const R=[a,b],outer=[e,f],split=[x*rad,y*rad],Rc=[r,l],turn=[u*rad,v*rad]
 const beta=R.map((s,i)=>asin((s*sin(split[i])+outer[i]*(1-sin(split[i]))-(P-c))/(s-T)))
 const X=2*c-R.reduce((k,s,i)=>k+(s-T)*sin(beta[i]),0)
 const Y=(a-T)*cos(beta[0])-(b-T)*cos(beta[1])
 const slope=atan2(Y,X)+asin((b-a)/hypot(X,Y))
 const center=-asin(Rc.reduce((k,s,i)=>k+s-(s-T)*cos(turn[i]),0)/(2*d))
 assert(Math.abs(slope)<1e-12&&beta[0]>slope&&split[0]>beta[0]&&split[1]>beta[1])
 return cagePaths39(reverse).map(p=>{
  if(p.role==='hoop')return p
  const {axis,role,side,plane,diameter}=p,edge=role==='edge',angle=edge?slope:center
  const vec=(s,t)=>axis==='X'?[0,s*side*(reverse?-1:1),side*t]:[0,t*side,s*side*(reverse?-1:1)]
  function end(sign){
   const i=sign>0?1:0,h=edge?1:-sign
   const A=vec(-h*sin(angle),h*cos(angle)),B=vec(sign*cos(angle),sign*sin(angle))
   const anchor=add([plane,0,0],vec(sign*(edge?c:d),edge?154.5:0))
   const contact=edge?beta[i]+sign*angle:turn[i],arcLength=(i?135:90)*rad
   const r=edge?R[i]:Rc[i],s=edge?outer[i]:r
   const j=edge?split[i]+sign*angle:arcLength
   assert(contact>0&&contact<j&&j<=arcLength)
   const normal=t=>rot(A,B,t),tangent=t=>rot(B,A,-t)
   const f0=add(anchor,normal(contact),T-r),f1=add(f0,normal(j),r-s)
   const root=add(f1,normal(arcLength),s)
   const begin=add(f0,A,r),tip=add(root,tangent(arcLength),96.4)
   const arcs=edge?[[f0,r,0,j],[f1,s,j,arcLength]]:[[f0,r,0,j]]
   const curved=(i?arcs:arcs.reverse()).map(([center,radius,k,m])=>({
     kind:'arc',center,radius,u:normal(i?k:m),v:tangent(i?k:m),sweep:sign*(m-k)
   }))
   const line={kind:'line',start:i?root:tip,end:i?tip:root}
   return {begin,parts:i?[...curved,line]:[line,...curved]}
  }
  const left=end(-1),right=end(1)
  const result=bentBarPath3d([...left.parts,{kind:'line',start:left.begin,end:right.begin},...right.parts],{maxAngle:PI/120})
  assert.equal(result.status,'OK',result.reason)
  return {...result,axis,role,side,angle,plane,diameter}
 })
}
const stem=p=>p.primitives[p.primitives.length>>1]
const ends=p=>[p.primitives[0],p.primitives.at(-1)]


const eq=(v,w)=>assert(abs(v-w)<1e-7,`${v} vs ${w}`)
const ref=cageCheck39(),g=ref.geometry,q=ref.confinement,D=g.diameter,half=D/2,req=80/3
const axes=g.columns.map(b=>line([-200,b.y,b.z],[200,b.y,b.z],b.diameter))
const detail={bars:g.columns.map(t=>({y:t.y/1000,z:t.z/1000,diameter:t.diameter/1000}))}
const prepared={stirrupDistribution:{status:'OK',explicitEnds:true,count:1,first:0,last:0,spacing:1},
 bars:detail.bars.map(t=>({points:[[-.2,t.y],[.2,t.y]],cutLength:.4,segmentErrors:[0]}))}
const closest=(a,b)=>segmentClosest(a.start,a.end,b.start,b.end)
function planar(v,p){
 const w=[p.start[0],...v]
 if(p.kind==='line')return segmentClosest(p.start,p.end,w,w).distance
 const dot=a=>(v[0]-p.center[1])*a[1]+(v[1]-p.center[2])*a[2]
 const rad=hypot(dot(p.u),dot(p.v)),a=atan2(dot(p.v),dot(p.u))
 if(a>=min(0,p.sweep)&&a<=max(0,p.sweep))return abs(rad-p.radius)
 return min(...[p.start,p.end].map(t=>hypot(t[1]-v[0],t[2]-v[1])))
}
const on=(p,v)=>min(...p.primitives.map(t=>planar(v,t)))
function wire(p,s){
 assert(p.axis==='X'&&s.axis==='Y')
 const a=p.role==='hoop',b=s.role==='hoop'
 if((a&&s.role==='center')||(b&&p.role==='center'))return null
 let v,tail
 if(a&&b)v=[s.side*g.corner,p.side*g.corner]
 else if(a||b){
  const out=a?p:s,edge=a?s:p,j=a?2:1,k=3-j,sg=out.side
  const arc=edge.primitives.find(q=>q.kind==='arc'&&abs(q.center[j]+sg*q.radius-sg*g.half)<1e-7)
  assert(arc)
  v=a?[arc.center[k],sg*g.half]:[sg*g.half,arc.center[k]]
  eq(planar(v,arc),0);eq(planar(v,stem(out)),0)
  const i=edge.primitives.indexOf(arc)===1?0:1
  const t=ends(edge)[i]
  const [near,far]=(i?[t.start,t.end]:[t.end,t.start]).map(w=>{
   assert(w[k]>min(stem(out).start[k],stem(out).end[k])&&w[k]<max(stem(out).start[k],stem(out).end[k]))
   return hypot(D,g.half-sg*w[j])-D
  })
  assert(far>=near&&near>=0)
  if(i===0){eq(near,0);eq(far,0);assert(hypot(D-.01,0)<D)}else assert(near-2>req+1)
  tail={angle:i?135:90,near,far}
 }else{
  const x=stem(p),r=closest(x,stem(s))
  eq(r.distance,D);assert(r.s>0&&r.s<1&&r.t>0&&r.t<1)
  v=x.start.slice(1).map((w,i)=>w+r.s*(x.end[i+1]-w))
 }
 eq(on(p,v),0);eq(on(s,v),0);eq(s.plane-p.plane,D)
 return {v,tail}
}
function check(reverse){
 const all=forms(reverse),contact=[],linked=[],outside=[]
 let main=1e5,free=1e5,returns=1e5,parallel=1e5,cover=1e5,self=1e5,control
 for(const [i,t]of all.entries()){
  const p=t.primitives,mid=p.indexOf(stem(t)),isEdge=t.role==='edge'
  assert(t.status==='OK'&&t.checks.every(v=>v.status==='OK')&&t.diameter===15.9)
  assert(t.points.every(v=>abs(v[0]-t.plane)<1e-7))
  eq(t.plane,t.axis==='X'?-half:half)
  for(const k of [1,2])cover=min(cover,450-max(-t.bounds.min[k],t.bounds.max[k])-half-5)
  const k=t.axis==='X'?1:2
  if(isEdge){eq(t.bounds.max[k],g.half);eq(t.bounds.min[k],-g.half)}
  self=min(self,selfGap39(t).low)
  // Preserve the separate end-to-end clearance check, now including
  // both radii at each edge bend, not only the last arc of the hook.
  const a=t.primitiveIndices.indexOf(mid),b=t.primitiveIndices.lastIndexOf(mid)+1
  const fullEnd=(i,j)=>({points:t.points.slice(i,j+1),segmentErrors:t.segmentErrors.slice(i,j),diameter:D})
  assert(gap(fullEnd(0,a),fullEnd(b,t.segmentErrors.length)).low>req+2)
  const arcs=[p[mid-1],p[mid+1]].map(a=>({...a,radius:a.radius/1000,center:a.center.map(x=>x/1000)}))
  const r=arcBarContactCoverage(detail,prepared,{arcs,diameter:D/1000})
  assert(r.status==='OK'&&r.checks.every(v=>v.contactedBarIndices.length===1))
  const ids=r.checks.map(v=>v.contactedBarIndices[0]-1)
  assert.deepEqual(ids,ref.phases[Number(reverse)].supports[i].ids)
  for(const [j,L] of [p.slice(1,mid),p.slice(mid+1,-1)].entries()){
   assert(L.every(a=>a.kind==='arc'&&a.radius-half>=(isEdge?3:2)*D))
   const bend=L.reduce((v,a)=>v+abs(a.sweep)*180/PI,0)
   eq(bend,j===1||t.role==='hoop'?135:90)
   const tail=ends(t)[j].length
   eq(tail-(t.role==='hoop'?5:1),6*D)
   contact.push({id:ids[j],bend})
  }
  for(const [j,b]of g.columns.entries()){
   const h=on(t,[b.y,b.z])-(b.diameter+D)/2
   if(ids.includes(j))eq(h,0)
   else main=min(main,h,gap(t,axes[j]).low)
  }
  for(let j=0;j<i;j++){
   const u=all[j],hit=u.axis!==t.axis&&wire(u,t)
   if(!hit){
    const dist=gap(t,u)
    if(dist.low<free){free=dist.low;control={pair:[i,j],near:t.primitiveIndices[dist.i],other:u.primitiveIndices[dist.j],...dist}}
    continue
   }
   linked.push(hit)
   if(hit.tail)outside.push(hit.tail)
   if(t.role==='hoop'&&u.role==='hoop')for(const a of ends(t))for(const b of ends(u))parallel=min(parallel,closest(a,b).distance-D)
   for(const [v,w]of [[t,u],[u,t]])if(v.role==='center')for(const a of ends(v))returns=min(returns,closest(a,stem(w)).distance-D)
  }
 }
 assert(contact.length===20&&new Set(contact.map(t=>t.id)).size===16&&linked.length===21)
 assert(outside.filter(o=>o.angle===90).length===4&&outside.filter(o=>o.angle===135).length===4)
 eq(cover,40.25);assert(self>2)
 // In addition to the old comparison, gauge every 135 tail from
 // its tangent point. These ends no longer need a tail exemption.
 const priorScope=min(main,free,returns,parallel)
 const terminal=min(...outside.filter(x=>x.angle===135).map(x=>x.near))
 const nominal=min(priorScope,terminal),margin=nominal-2-req
 assert(margin>1)
 const meta=[]
 for(const axis of ['X','Y']){
  const j=axis==='X'?1:2,k=3-j,r=all.filter(t=>t.axis===axis)
  let spacing=0,ash=0,av=0
  for(const [i,t] of r.entries()){
   const w=stem(t),dx=w.end[j]-w.start[j],dy=w.end[k]-w.start[k]
   eq(abs(atan2(abs(dy),abs(dx))),abs(t.angle))
   const credit=g.area*cos(abs(t.angle)+atan2(2,w.length-2))**2
   ash+=credit;if(t.role!=='center')av+=credit
   if(!i)continue
   const a=stem(r[i-1]),b=stem(t)
   const l=max(...[a,b].map(z=>min(z.start[j],z.end[j])))
   const h=min(...[a,b].map(z=>max(z.start[j],z.end[j])))
   assert(h>l)
   for(const x of [l,h]){
    const y=o=>o.start[k]+(x-o.start[j])*(o.end[k]-o.start[k])/(o.end[j]-o.start[j])
    // A transverse offset at a common abscissa is bounded by the
    // jig tolerance times sec(theta) for each of the two stems.
    spacing=max(spacing,y(b)-y(a)+1/cos(r[i-1].angle)+1/cos(t.angle))
   }
  }
  const hx=spacing
  const pitch=min(150,100+(350-hx)/3,900/4,6*25.4)
  assert(hx<350&&pitch>=ref.pitch.worst&&av>=g.credit.projectedMinimum&&ash>=q.need)
  meta.push({axis,hx,pitch,av,ash})
 }
 const sizes=all.slice(1,3).map(t=>({role:t.role,length:t.centerlineLength,angle:t.angle,
  stem:stem(t).length,radii:t.primitives.filter(p=>p.kind==='arc').map(a=>a.radius),
  sweeps:t.primitives.filter(p=>p.kind==='arc').map(a=>abs(a.sweep)*180/PI)}))
 const total=rows=>rows.reduce((v,t)=>v+t.centerlineLength,0)
 return {main,free,parallel,returns,priorScope,terminal,nominal,margin,control,cover,self,meta,contact,outside,
         knots:linked.length,sizes,changePerSet:total(all)-total(cagePaths39(reverse))}
}
eq(ref.clearance.station-req,.093131874925)
assert(ref.statuses.asBuilt==='NOT_CHECKED'&&!ref.statuses.fabricationApproved)
assert(q.arcClear<150&&q.supported<150&&q.withoutCenter<q.need)
const phases=[false,true].map(check)
for(const [i,t]of phases[0].contact.entries()){
 const a=phases[1].contact[i^1]
 assert(t.id===a.id&&(t.bend!==a.bend||[0,4,5,9].includes(i>>1)))
}
let pairs=0,clear=Infinity
for(const {floor,nx,ny}of ref.panels){
 const z=[3600,6600,9600][floor-1]
 const mats=jointBeams39(g.width,g.cover,nx,ny,floor)
 for(const m of mats)for(const s of ref.stations.filter(v=>v.floor===floor&&v.zone==='panel')){
  for(const dir of [-1,1]){
   clear=min(clear,abs(s.z-z+dir*half-m.points[0][0])-(D+m.diameter)/2-10)
   pairs+=5
  }
 }
}
assert(pairs===21600&&clear>=req);eq(clear,26.9)
assert.equal(C39,'960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb')
const projection=forms(false).filter(p=>p.role==='edge'&&p.axis==='X').slice(0,1)
 .map(t=>t.points.map(p=>p.slice(1)))
assert.equal(projection.length,1)
const report={projection,source:C39,adopted:false,asBuilt:'NOT_CHECKED',sourceRowsReclassified:0,status:'NOT_CHECKED',fabricationApproved:false,designTransferAllowed:false,
 proposal,priorMargin:ref.clearance.station-req,required:req,panels:{pairs,clear,overall:ref.clearance.panel},
 count:ref.pitch.totalCount,returnGauge:'90_CONTACT_FULL_LENGTH_REQUIRED',minimumTailAsBuilt:95.4,
 changeM:ref.pitch.totalCount*phases[0].changePerSet/1000,
 pitch:ref.pitch.worst,ashRequired:q.need,priorShear:g.credit.projectedMinimum,phases}

console.log(JSON.stringify({...report,phases:phases.slice(0,1).map(({contact,outside,...v})=>({...v,ends:[outside[0],outside[1]]}))}))
