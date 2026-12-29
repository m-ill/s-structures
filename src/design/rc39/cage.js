import {bentBarPath3d} from '../rc/bentBarPath3d.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';
import {arcBarContactCoverage} from '../rc/arcBarContactCoverage.js';
import {selfGap39} from './self.js';
import {gap,line,self} from '../rc31/rc38Paths.js';
import {jointBeams39} from '../rc39/anchor.js';

// RC39 reference cage. All dimensions are in mm, bar areas in mm².
// Coordinates of a complete path are [elevation, X, Y]. Each local bar
// uses the same transverse coordinates [y,z] as the section solver.
const {abs,asin,atan2,ceil,cos,hypot,max,min,PI,sin,sqrt}=Math;
const B=900, D=15.9, L=25.4, T=(D+L)/2, As=198.6;
const a=326.6, b=154.5, c=326.6, d=249, P=396.8, cover=45.25;
// A single circular 135° terminal wraps the corner bar at 127°.
const TA=(D+28.6)/2,theta=127*PI/180,R=TA+(P-a-TA)/(1-cos(theta));
const x0=a-(R-TA)*sin(theta), y0=P-R;
const turns=PI/4+asin((y0-x0)/(R*sqrt(2))),corner=x0+R*sin(turns);
const straight=8*x0;
const half=D/2, minimumGap=20*4/3, tail=100.4;
const check=(ok,key)=>{if(!ok)throw Error('RC39_CAGE_'+key)};

export function columns39(){
 const bars=[];
 for(const s of [-1,1]){
  for(const t of [-1,1])bars.push([a*s,a*t],[c*s,b*t],[b*s,c*t]);
  bars.push([d*s,0],[0,d*s]);
 }
 return bars.sort((p,q)=>atan2(p[1],p[0])-atan2(q[1],q[0])).map(([y,z])=>
  abs(y)===a&&abs(z)===a?{y,z,diameter:28.6,area:642.4,designation:'D29'}:{y,z,diameter:L,area:506.7,designation:'D25'});
}

export function cage39(){
 // Integrate a straight segment and the circular part to the actual
 // crossing. Across the eight octants the central triangles cancel.
 const Aoh=8*(x0*P+R*sin(turns)*(y0+R*cos(turns)/2)+R**2*turns/2-corner**2/2);
 const ph=straight+8*R*turns;
 check(turns>0&&turns<PI/2&&near(cover,B/2-P-half),'BOUNDARY');
 // Only the straight strips are added here. Omitting curved offsets
 // gives a lower bound for the confined area without a corner waiver.
 const Ach=Aoh+straight*half;
 return {columns:columns39(),width:B,cover,half:P,corner,closure:[corner,corner],radii:[R,R],Aoh,ph,Ach,
  actualAsh:5*As,diameter:D,area:As,clearPitch:90,panelPitch:138,
  actualPitch:100,actualPanelPitch:141,
  credit:{outer:2*As,fullDepth:4*As,perAxis:4,centerExcluded:true,fyMax:500,
   slope,slopeLimit,edgeStem,outerReach:B/2+corner-5,edgeReach:B/2+P-5,projectedFullDepth:As*(2+2*cos(slope)**2),
   projectedMinimum:2*As*(cos(atan2(2,2*x0-2))**2+cos(slopeLimit)**2),conditional:true,criterion:'D16_STANDARD_HOOK_AND_FULL_DEPTH'},
  firstPanel:[-343.5,-206.1,-68.7,68.7,206.1,343.5],panel:[-345,-207,-69,69,207,345],embed:[45,185,325,430,535],
  first:26,embedDepth:705,roofCover:45,roofEndError:3,roofHead:120,roofStation:415};
}
const plus=(p,q,k=1)=>p.map((x,i)=>x+k*q[i]);
const near=(v,w)=>abs(v-w)<1e-7;
// Common external tangent of two unequal circular hooks at the outer rods.
const beta=[.22,13.94].map(v=>v*PI/180);
const radii=beta.map(h=>T+(P-c-T)/(1-sin(h)));
const edgeX=2*P-radii[0]-radii[1];
const edgeY=(radii[0]-T)*cos(beta[0])-(radii[1]-T)*cos(beta[1]);
const slope=atan2(edgeY,edgeX)+asin((radii[1]-radii[0])/hypot(edgeX,edgeY));
const edgeStem=sqrt(edgeX**2+edgeY**2-(radii[1]-radii[0])**2);
// The straight axis endpoints are controlled to 1 mm each in the jig.
const slopeLimit=abs(slope)+atan2(2,edgeStem-2);
const centerR=[84.8,50.3],centerAngle=[66.55,45.65].map(v=>v*PI/180);
const centerRise=centerR.map((v,i)=>v-(v-T)*cos(centerAngle[i]));
const centerSlope=-asin((centerRise[0]+centerRise[1])/(2*d));
const rotate=(u,v,h)=>u.map((x,i)=>x*cos(h)+v[i]*sin(h));

// Each outer piece has two seismic hooks on separate corner bars.
// Each interior piece changes its 135° end at every successive station.
// The 3D basis uses constant axial planes. Thus a crossing cannot be a
// penetration when the two planes are spaced exactly one tie diameter.
function member(axis,role,side,reverse,level){
 const outer=role==='hoop',edge=role==='edge';
 const sense=(reverse?-1:1)*side;
 const angle=outer?0:edge?slope:centerSlope;
 const plane=level+(axis==='X'?-half:half);
 const vector=(x,y)=>axis==='X'?[0,sense*x,side*y]:[0,side*y,sense*x];
 const point=(x,y)=>plus([plane,0,0],vector(x,y));
 const end=s=>{
  const seismic=outer||s===1,j=s>0?1:0;
  const r=outer?R:edge?radii[j]:centerR[j];
  const turn=outer?theta:edge?beta[j]+s*angle:centerAngle[j];
  // Positive and negative bends at opposite ends of the center tie
  // allow the shaft to cross between the two outer return hooks.
  const z=outer||edge?1:-s;
  const u=vector(-z*sin(angle),z*cos(angle)),v=vector(s*cos(angle),s*sin(angle));
  const sweep=seismic?3*PI/4:PI/2;
  const rod=point(s*(outer?a:edge?c:d),outer?a:edge?b:0);
  const center=plus(rod,rotate(u,v,turn),(outer?TA:T)-r);
  const start=plus(center,u,r);
  const U=rotate(u,v,sweep),V=rotate(v,u,-sweep);
  const extension=outer?tail:96.4;
  const bendEnd=plus(center,U,r),tip=plus(bendEnd,V,extension);
  const arc={kind:'arc',center,radius:r,u,v,sweep};
  return {start,tail:s<0?{kind:'line',start:tip,end:bendEnd}:{kind:'line',start:bendEnd,end:tip},
   arc:s<0?{...arc,u:U,v:V,sweep:-sweep}:arc};
 };
 const left=end(-1),right=end(1);
 const path=bentBarPath3d([left.tail,left.arc,{kind:'line',start:left.start,end:right.start},
  right.arc,right.tail],{maxAngle:PI/80});
 check(path.status==='OK','PATH');
 const stem=path.primitives[2],across=axis==='X'?2:1;
 const station=(stem.start[across]+stem.end[across])/2;
 return {...path,axis,role,side,station,angle,plane,diameter:D,units:{length:'mm'}};
}

export function cagePaths39(reverse=false,level=0){
 check(typeof reverse==='boolean'&&Number.isFinite(level),'PATH_INPUT');
 return ['X','Y'].flatMap(axis=>[['hoop',-1],['edge',-1],['center',1],['edge',1],['hoop',1]]
  .map(([role,side])=>member(axis,role,side,reverse,level)));
}

// Proof of a contact uses the exact analytic arc or straight segment.
// Chords alone can suggest a small penetration at a perfect tangency.
function binds(path,x,y){
 return path.primitives.some(p=>{
  if(p.kind==='line'){
   const v=[path.plane,x,y];
   return segmentClosest(p.start,p.end,v,v).distance<1e-7;
  }
  if(!near(hypot(x-p.center[1],y-p.center[2]),p.radius))return false;
  const dot=w=>(x-p.center[1])*w[1]+(y-p.center[2])*w[2];
  const h=atan2(dot(p.v),dot(p.u));
  return h>=min(0,p.sweep)-1e-7&&h<=max(0,p.sweep)+1e-7;
 });
}

function crossing(x,y){
 const u=x.role==='hoop',v=y.role==='hoop';
 if((u&&y.role==='center')||(v&&x.role==='center'))return null;
 let point;
 if(u&&v)point=[corner*y.side,corner*x.side];
 else if(u||v){
  const edge=u?y:x,side=u?x.side:y.side;
  const arc=edge.primitives.find(t=>t.kind==='arc'&&t.center[u?2:1]*side>0);
  point=u?[arc.center[1],side*P]:[side*P,arc.center[2]];
 }else{
  const p=x.primitives[2],q=y.primitives[2];
  const {s}=segmentClosest(p.start,p.end,q.start,q.end);
  point=p.start.slice(1).map((a,i)=>a+s*(p.end[i+1]-a));
 }
 check(near(y.plane-x.plane,D)&&binds(x,...point)&&binds(y,...point),'MISSING_TIE');
 return point;
}

function tails(p,q){
 let low=Infinity;
 for(const i of [0,4])for(const j of q.role==='hoop'?[0,4]:[2]){
  const a=p.primitives[i],b=q.primitives[j];
  low=min(low,segmentClosest(a.start,a.end,b.start,b.end).distance-D);
 }
 return low;
}

function contactProof(reverse,assemblyError){
 const bars=columns39(),paths=cagePaths39(reverse);
 const axes=bars.map(({y,z,diameter})=>line([-200,y,z],[200,y,z],diameter));
 const detail={bars:bars.map(({y,z,diameter})=>({y:y/1000,z:z/1000,diameter:diameter/1000}))};
 const prepared={stirrupDistribution:{status:'OK',explicitEnds:true,count:1,first:0,last:0,spacing:1},
  bars:detail.bars.map(p=>({points:[[-.2,p.y],[.2,p.y]],cutLength:.4,segmentErrors:[0]}))};
 const supports=[],knots=[];
 let minOther=Infinity,minBetween=Infinity,parallelEnds=Infinity,returnClear=Infinity,control=null;
 for(const [i,p] of paths.entries()){
  const pp=p.primitives;
  const k=p.axis==='X'?1:2;
  const reach=min(p.bounds.max[k],-p.bounds.min[k]);
  if(p.role==='edge')check(near(reach,P),'FULL_DEPTH');
  if(p.role==='hoop')check(reach>=corner&&reach>a+TA,'CORNER_ENCLOSURE');
  const arcs=[pp[1],pp[3]].map(q=>({...q,radius:q.radius/1000,center:q.center.map(z=>z/1000)}));
  const result=arcBarContactCoverage(detail,prepared,{arcs,diameter:D/1000});
  check(result.status==='OK'&&result.checks.every(r=>r.contactedBarIndices.length===1),'CONTACT');
  const ids=result.checks.map(q=>q.contactedBarIndices[0]-1);
  const bends=arcs.map(q=>abs(q.sweep)*180/PI);
  const required=p.role==='hoop'?270:225;
  check(ids[0]!==ids[1]&&near(bends[0]+bends[1],required)&&bends.every(h=>near(h,90)||near(h,135)),'BEND');
  const hookLengths=[pp[0].length,pp[4].length];
  check(min(...hookLengths)-(p.role==='hoop'?5:1)>=max(75,6*D)-1e-8&&min(pp[1].radius,pp[3].radius)>=2.5*D,'HOOK');
  check(self(p)>minimumGap&&selfGap39(p).low>2*assemblyError,'SELF_CLEARANCE');
  for(const [k,axis] of axes.entries()){
   const side=ids.indexOf(k);
   if(side===-1){minOther=min(minOther,gap(p,axis).low);continue}
   // For the intended arc the analytic contact above is exact.
   // Test every other piece against this same longitudinal rod.
   for(const [j,part] of p.primitiveIndices.entries()){
    if(part===1+2*side)continue;
    const {distance}=segmentClosest(p.points[j],p.points[j+1],...axis.points);
    check(distance-p.segmentErrors[j]>=(axis.diameter+D)/2-1e-7,'BAR_OVERLAP');
   }
  }
  supports.push({axis:p.axis,role:p.role,station:p.station,ids,bends,hookLengths,cutLength:p.centerlineLength,
   radii:[pp[1].radius,pp[3].radius],reach,stem:pp[2].length,angle:p.angle});
  for(let j=0;j<i;j++){
   const q=paths[j],hit=p.axis===q.axis?null:crossing(q,p);
   if(hit){
    knots.push({pair:[j,i],point:hit});
    // An intentional crossing does not excuse a different close approach
    // at either return. Check parallel corner tails and both center ends.
    if(p.role==='hoop'&&q.role==='hoop')parallelEnds=min(parallelEnds,tails(p,q));
    if(p.role==='center')returnClear=min(returnClear,tails(p,q));
    if(q.role==='center')returnClear=min(returnClear,tails(q,p));
    continue;
   }
   const dist=gap(p,q);
   if(dist.low<minBetween){minBetween=dist.low;control={pair:[i,j],...dist}}
  }
 }
 check(new Set(supports.flatMap(h=>h.ids)).size===16&&knots.length===21,'COVERAGE');
 const nominal=min(minOther,minBetween,parallelEnds,returnClear);
 return {reverse,supports,knots,minOther,minBetween,parallelEnds,returnClear,control,nominal,
  clear:nominal-2*assemblyError,independent4:nominal-8,independent5:nominal-10,independent10:nominal-20};
}

function floorTriplet(value,key){
 const t=Array.isArray(value)?value:[value,value,value];
 check(t.length===3&&t.every(n=>Number.isFinite(n)&&n>0&&n<1200),key);
 return t;
}

// One uninterrupted line from the raft to the roof. Alternate the ends
// through each transition, not only within one storey or one panel.
export function cageStations39(dense=false){
 check(typeof dense==='boolean','STATION_MODE');
 const {embed,first,panel,firstPanel,roofStation}=cage39(),stations=[];
 function put(z,zone,floor){
  const reverse=stations.length%2===1;
  stations.push({z,zone,floor,reverse});
 }
 const fill=(lo,hi,floor)=>{
  const n=dense&&floor>=2?33:ceil((hi-lo)/90);
  for(let i=1;i<n;i++)put(lo+(hi-lo)*i/n,'shaft',floor);
 };
 for(const value of embed.slice().reverse())put(-value,'embed',0);
 put(first,'shaft',1);
 for(const [i,center] of [3600,6600,9600].entries()){
  const levels=i===0?firstPanel:panel;
  fill(stations.at(-1).z,center+levels[0],i+1);
  for(const h of levels)put(center+h,'panel',i+1);
 }
 put(9600+roofStation,'roof',3);
 return stations;
}

function pitchProof(stations,roofHeight){
 const {first:firstLevel,roofHead,roofCover,roofEndError,embedDepth}=cage39();
 let nominal=0,worst=0,shaft=0,smallest=Infinity,shaftLower=Infinity,embed=0;
 for(let i=1;i<stations.length;i++){
  const lo=stations[i-1],hi=stations[i];
  check(hi.reverse!==lo.reverse,'ALTERNATION');
  const s=hi.z-lo.z;
  const panel=lo.zone==='panel'&&hi.zone==='panel',raft=hi.zone==='embed';
  const increase=panel?3:raft?1:10;
  nominal=max(nominal,s);worst=max(worst,s+increase);
  if(!panel&&!raft&&lo.zone!=='embed'){
   shaft=max(shaft,s+increase);
   if(lo.z===firstLevel)shaftLower=s-10;
  }
  if(raft)embed=max(embed,s+increase);
  smallest=min(smallest,s-10-2*D);
 }
 const first=stations.find(h=>h.zone==='shaft').z+half+5;
 const top=9600+roofHeight/2+roofHead;
 const high=stations.at(-1).z+D+5,low=stations[0].z-D-5;
 const topEnd=top-roofCover,anchored=topEnd-roofEndError-high;
 check(shaft<=100&&worst<=141&&smallest>=minimumGap,'PITCH');
 check(first<=shaftLower/2&&Number.isFinite(shaftLower)&&low>=-embedDepth+5&&anchored>=0&&top-high>=40,'ENDS');
 return {nominal,worst,shaft,embed,smallest,first,halfPitch:shaftLower/2,
  top,topEnd,topTieHigh:high,rodOverrun:anchored,embeddedLow:low,
  count:stations.length,totalCount:6*stations.length,
  totalTies:60*stations.length,firstAboveSlab:'SLAB_REINFORCEMENT_NOT_MODELED'};
}

// Separate manufacturing acceptance for the tied station from final
// placement and from the actual measured pitch between successive ties.
function confinement(geometry,phases,s,assemblyError){
 const {Aoh,ph,columns,corner}=geometry;
 for(const [i,h] of phases[0].supports.entries()){
  const alt=phases[1].supports[i];
  check(h.ids.every((k,j)=>k===alt.ids[1-j]&&(h.role==='hoop'||h.bends[j]!==alt.bends[1-j])),'HOOK_REVERSAL');
 }
 const chord=max(...columns.map((p,i)=>{
  const q=columns[(i+1)%columns.length];
  return hypot(p.y-q.y,p.z-q.z);
 }));
 const supported=chord-L+2*assemblyError;
 // Adjacent supported bar centers projected normally onto the actual
 // rounded side. Subtracting one diameter after the arc integral is
 // more conservative than projecting the near sides of both bars.
 const arcClear=x0-(b-assemblyError)+R*asin((a+assemblyError-x0)/R)-(L+28.6)/2;
 // For oblique ties evaluate the actual distance on common stem runs.
 // It is affine in the running coordinate, so one of its ends governs.
 const spacing=['X','Y'].map(axis=>{
  const k=axis==='X'?1:2;
  const runs=cagePaths39().filter(p=>p.axis===axis).map(p=>{
   const {start:a,end:b}=p.primitives[2];
   return {lo:min(a[k],b[k]),hi:max(a[k],b[k]),value:x=>
    a[3-k]+(x-a[k])*(b[3-k]-a[3-k])/(b[k]-a[k])};
  });
  return max(...runs.slice(1).map((p,i)=>{
   const q=runs[i],lo=max(p.lo,q.lo),hi=min(p.hi,q.hi);
   check(hi>lo,'STEM_PROJECTION');
   return max(p.value(lo)-q.value(lo),p.value(hi)-q.value(hi));
  }));
 });
 const hx=max(...spacing)+2*assemblyError;
 const pitchLimit=min(B/4,6*L,150,max(100,100+(350-hx)/3));
 // Compare the usual rounded parallel-curve estimate with a deliberately
 // reduced lower bound, even if all four sides lose 5 mm of core.
 const rounded=Aoh+ph*half+PI*half**2;
 const adverseCore=Aoh+straight*(half-5);
 const bc=2*(P+5),k=s*bc*40/500;
 const required=[.3*(B*B/adverseCore-1)*k,.09*k];
 const need=max(...required);
 check(cover-5>=40&&B/2-corner-half+5<=100,'COVER');
 const area=columns.reduce((a,p)=>a+p.area,0);
 check(area>=.01*B*B&&area<=.06*B*B,'LONGITUDINAL_RATIO');
 const projected=As*(2+2*cos(slope)**2+cos(centerSlope)**2);
 const projectedMinimum=min(...phases.map(({supports})=>As*supports.slice(0,5)
  .reduce((v,p)=>v+cos(abs(p.angle)+atan2(2,p.stem-2))**2,0)));
 check(projectedMinimum>=need&&pitchLimit>=s&&hx<=350&&max(arcClear,supported)<150,'CONFINEMENT');
 return {chord,supported,arcClear,independent5:chord-L+10,hx,spacing,pitchLimit,
  s,rounded,adverseCore,bc,required,need,fck:40,fyt:500,
  projected,projectedMinimum,outerOnly:2*As,withoutCenter:4*As,margin:projectedMinimum-need,
  minCover:cover-5,maxCover:cover+5,cornerProjection:B/2-corner-half+5,
  noFourFaceReduction:true,unassistedSide:2*a-28.6,area};
}

// Perpendicular beam mats and column ties each lie in constant-elevation
// planes. Their axial separation is a rigorous lower bound over the whole
// arc. Refine borderline pairs with a chord/sagitta distance enclosure.
function panelProof(floor,nx,ny,stations,forms,height,beamHeight){
 const datum=[3600,6600,9600][floor-1];
 const rows=stations.filter(t=>t.zone==='panel'&&t.floor===floor);
 const beams=jointBeams39(B,cover,nx,ny,floor);
 check(rows.length===6&&beams.length===20,'PANEL_INPUT');
 const bars=columns39().map(({y,z,diameter})=>line([-600,y,z],[600,y,z],diameter));
 let longitudinal=Infinity,transverse=Infinity,extended=Infinity,checks=0;
 let independent5Failures=0,unresolved=0,control=null,positions=0;
 // The beam and station may independently move 5 mm. The separate
 // station-to-station pitch increase still must not exceed 3 mm.
 const tieError=5;
 for(const [i,beam] of beams.entries()){
  const zb=beam.points[0][0];
  check(beam.points.every(p=>near(p[0],zb)),'SLOPING_BEAM');
  const h=beam.axis==='X'?height:beamHeight;
  check(abs(zb)+beam.diameter/2+5+40<=h/2,'BEAM_LEVEL');
  let extra=null;
  if(beam.kind==='hook'){
   const last=beam.primitives.at(-1);
   extra=line(last.end,plus(last.end,last.endTangent,5),beam.diameter);
  }
  for(const [k,bar] of bars.entries()){
   const dist=gap(beam,bar);
   if(dist.low<longitudinal){longitudinal=dist.low;control={beam:i,bar:k,...dist}}
   extended=min(extended,dist.low,extra?gap(extra,bar).low:Infinity);
  }
  for(const row of rows){
   const local=row.z-datum;
   for(const tie of forms[Number(row.reverse)]){
    const bound=abs(local+tie.plane-zb)-(D+beam.diameter)/2;
    let low=bound;
    checks++;
    if(bound<minimumGap+10){
     const exact=gap(tie,beam,local);
     low=max(low,exact.low);
     if(exact.high<minimumGap+10)independent5Failures++;
     else if(low<minimumGap+10)unresolved++;
    }
    transverse=min(transverse,low);
    if(low<minimumGap+5+tieError)positions++;
   }
  }
 }
 const clear=min(longitudinal-10,transverse-5-tieError,extended-10);
 check(clear>=minimumGap&&positions===0&&checks===1200,'PANEL_CLEARANCE');
 return {floor,nx,ny,checks,nominalAxial:longitudinal,nominalTies:transverse,
  extended,control,clear,tieError,independent5Failures,unresolved,
  independent4:min(longitudinal,transverse)-8,independent5:min(longitudinal,transverse)-10,independent10:min(longitudinal,transverse)-20,
  stacked:min(longitudinal,transverse)-12};
}

export function cageCheck39({hX=[695,745,755],hY=[690,685,690],dense=false}={}){
 const X=floorTriplet(hX,'X'),Y=floorTriplet(hY,'Y');
 const geometry=cage39(),stations=cageStations39(dense),assemblyError=1;
 const forms=[cagePaths39(),cagePaths39(true)];
 const phases=[false,true].map(r=>contactProof(r,assemblyError));
 const pitch=pitchProof(stations,max(X[2],Y[2]));
 const confinementCheck=confinement(geometry,phases,pitch.worst,assemblyError);
 const panels=[];
 for(let f=1;f<=3;f++)for(let nx=0;nx<2;nx++)for(let ny=0;ny<3;ny++)
  panels.push(panelProof(f,nx,ny,stations,forms,X[f-1],Y[f-1]));
 const station=min(...phases.map(p=>p.clear)),panel=min(...panels.map(p=>p.clear));
 const minimum=min(station,panel,pitch.smallest);
 check(minimum>=minimumGap&&panels.length===18,'G20');
 return {geometry,stations,phases,pitch,confinement:confinementCheck,panels,
  clearance:{required:minimumGap,station,panel,minimum,
   independent4:min(...phases.map(p=>p.independent4),...panels.map(p=>p.independent4)),
   independent5:min(...phases.map(p=>p.independent5),...panels.map(p=>p.independent5)),
   independent10:min(...phases.map(p=>p.independent10),...panels.map(p=>p.independent10)),
   stacked:min(...phases.map(p=>p.nominal-12),...panels.map(p=>p.stacked)),
   stackedTwo:min(...phases.map(p=>p.nominal-14),...panels.map(p=>p.stacked-2)),
   allContacts:0,aggregate13:4*13/3,parallelMinimum:25},
  tolerance:{jig:assemblyError,final:5,firstPanel:5,raftPitch:1,panelPitch:3},
  statuses:{geometry:'OK',asBuilt:'NOT_CHECKED',fabricationApproved:false,
   independent5:'NG',allCrossings:'NG',shearCredit:'CONDITIONAL',confinementCredit:'CONDITIONAL',slabDetail:'NOT_CHECKED'}};
}
