// C39 elevation study only. Coordinates, bar sizes and tolerances in mm.
import assert from 'node:assert/strict';
import {C39,dims39} from '../../src/design/rc39/model.js';
import {jointBeams39} from '../../src/design/rc39/anchor.js';
import {cage39,cagePaths39,cageStations39} from '../../src/design/rc39/cage.js';
import {gap} from '../../src/design/rc31/rc38Paths.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

const {min,max,abs}=Math,eq=(a,b)=>assert(abs(a-b)<1e-7);
const datums=[3600,6600,9600],g=cage39(),D=g.diameter,planes=[-D/2,D/2];
const limit=50,required=4*20/3,actual=[100,78.5,80],gradeNominal=[90,2311.5/33,70];
const schedule=[
 // First and last interior midplanes, subdivisions, absolute errors
 // for the first, intermediate and last midplanes respectively.
 [26,3211.4,35,4,4,.7],[3988.6,6189.5,31,.7,3.5,2.5],[7010.5,9186.5,31,2.5,4,4]
];
function alternative(extra,plan){
 const rows=[],layout=plan?.layout;
 const put=(z,e,zone,floor)=>rows.push({z,e,zone,floor,reverse:rows.length%2===1});
 for(const h of [...g.embed].reverse())put(-h,5,'embed',0);
 schedule.forEach(([lo,hi,n,a,b,c],i)=>{
  n+=extra;
  if(layout){
   if(i){lo=datums[i-1]+layout[i-1].q;a=layout[i-1].e;}
   hi=datums[i]-layout[i].q;c=layout[i].e;
  }
  for(let j=0;j<=n;j++)put(lo+(hi-lo)*j/n,j===0?a:j===n?c:b,'shaft',i+1);
  const levels=i===0?[-328.5,-206.1,-68.7,68.7,206.1,328.5]:plan?.middle?.[i-1]??g.panel;
  for(const [k,h] of levels.entries()){
   const end=layout&&(k===0||k===5&&i<2);
   put(datums[i]+(end?Math.sign(h)*layout[i].p:h),
    end?layout[i].e:(plan?.others??(i===0 ? .7 : .5)),'panel',i+1);
  }
 });
 put(datums[2]+g.roofStation,5,'roof',3);
 return rows;
}

// A projected crossing between straight portions makes the vertical
// separation exact. Use interior parameters, not tangent extrapolation.
function crosses(a,b){
 assert(a.kind==='line'&&b.kind==='line');
 const flat=p=>[0,p[1],p[2]];
 const {distance,s,t}=segmentClosest(flat(a.start),flat(a.end),flat(b.start),flat(b.end));
 return distance<1e-7&&min(s,t)>0&&max(s,t)<1;
}

// Optional stronger test: below each joint, can one common shaft
// station satisfy both beam faces? Retain the stack order, plane offset,
// transverse paths and the panel end between the bottom D13 and the shaft.
function sameFaceLimit(nodes,forms,req=required){
 for(const [j,ties] of forms.entries()){
  const edge=(p,axis)=>p.find(t=>t.axis===axis&&t.role==='edge').primitives[2];
  assert(crosses(edge(ties,'Y'),edge(forms[1-j],'X')));
  for(const {beams} of nodes)for(const b of [beams[0],beams[10]]){
   eq(b.diameter,12.7);
   assert(ties.some(t=>t.axis!==b.axis&&t.role==='hoop'&&crosses(t.primitives[2],b.primitives[0])));
  }
 }
 const result=dims39.map(([,H,,h],i)=>{
  const {beams}=nodes.find(t=>t.i===i);
  const c=D/2+(D+12.7)/2+req;
  const outside=-level(beams[0])+c,inside=-level(beams[10])-c;
  const firstMin=H/2+D/2,firstMax=h/2+limit-D/2;
  return {outside,inside,firstMin,firstMax,
   reserve:firstMax-outside-2*D-req,withoutEnd:firstMin-inside};
 });
 assert(result[1].withoutEnd>139);
 return result;
}

// Both directions belong to the same station. Require each centerline
// to stay on the clear-span side, then compare with the nearer-side test.
function first(rows,face,sign){
 const data=rows.map(({z,e})=>({d:sign*(z-face),e}));
 function distance(offset){
  let nominal=Infinity,worst=Infinity,either=Infinity,loose=Infinity;
  for(const t of data){
   const d=t.d+sign*offset;
   if(d>=0)nominal=min(nominal,d);
   if(d>=t.e)worst=min(worst,d+t.e);
   if(d>=5)loose=min(loose,d+5);
   either=min(either,abs(d)+t.e);
  }
  assert([nominal,worst,either,loose].every(Number.isFinite));
  return {nominal,worst,either,loose};
 }
 const both=e=>min(...data.map(t=>{
  const margin=e??t.e;
  return t.d>=D/2+margin?t.d+D/2+margin:Infinity;
 }));
 const common=both();
 assert(Number.isFinite(common));
 return {face,X:distance(planes[0]),Y:distance(planes[1]),
  sameStation:common,sameNominal:both(0),sameAt5:both(5),within50:common<=limit};
}

function pitches(rows,adjusted,forms,req){
 const intervals=[0,0,0],nominal=[0,0,0],upper=[0,0,0],panel=[0,0,0],panelAt5=[0,0,0];
 let gapMin=Infinity,loose=Infinity,raft=0,control;
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],s=b.z-a.z,e=a.e+b.e,k=b.floor-1;
  assert(s>0&&b.reverse!==a.reverse);
  gapMin=min(gapMin,s-e-2*D);
  if(s-10-2*D<loose){
   loose=s-10-2*D;
   control={a,b,s};
  }
  // The original panel and raft also impose independent inter-station
  // gauges. Never use these caps to reduce the adverse clearance loss.
  if(b.zone==='embed')raft=max(raft,s+1);
  else if(a.zone==='panel'&&b.zone==='panel'){
   panel[k]=max(panel[k],s+(adjusted?e:3));
   panelAt5[k]=max(panelAt5[k],s+10);
  }else if(a.zone!=='embed'&&b.zone!=='roof'){
   intervals[k]++;nominal[k]=max(nominal[k],s);
   upper[k]=max(upper[k],s+e);
  }
 }
 const {a,b,s}=control;
 // Opposite planes from successive stations cross in plan. A chord
 // upper bound can independently demonstrate insufficient clearance.
 const edge=(row,axis)=>forms[+row.reverse].find(t=>t.role==='edge'&&t.axis===axis);
 const witness=gap(edge(b,'X'),edge(a,'Y'),s-10);
 assert(witness.low<=loose+1e-7&&witness.high>=loose-1e-7);
 assert(gapMin>=req&&raft<=141);
 const base=rows.findIndex(r=>r.zone==='shaft'),u=rows[base],v=rows[base+1];
 const bottom=u.z+D/2+u.e,halfSpacing=(v.z-u.z-u.e-v.e)/2;
 assert(bottom<=halfSpacing&&bottom<=limit);
 const roof=rows.at(-1),last=rows.at(-2);
 const head=datums[2]+dims39[2][1]/2+g.roofHead;
 const overrun=head-g.roofCover-g.roofEndError-(roof.z+D+roof.e);
 const roofPitch=roof.z-last.z+roof.e+last.e;
 assert(overrun>0&&roofPitch<=actual[2]);
 return {intervals,nominal,upper,panel,panelAt5,raft,minimumClear:gapMin,base:{bottom,halfSpacing},
  roof:{overrun,roofPitch},withinGradeNominal:nominal.every((s,i)=>s<=gradeNominal[i]+1e-7),
  withinGrade:upper.every((s,i)=>s<=actual[i]+1e-7)&&max(...panel)<=139,
  independent5:{minimumClear:loose,lower:a.z,upper:b.z,upperBound:witness.high,
   provenShort:witness.high<req}};
}

function beamClear(rows,forms,beams,datum,adjusted,req){
 let minimum=Infinity,loose=Infinity,proven=0,unresolved=0,upper=Infinity,checks=0,panelChecks=0;
 for(const bar of beams){
  const z=level(bar);
  assert(bar.points.every(t=>abs(t[0]-bar.points[0][0])<1e-7));
  const beamError=bar.error??(adjusted&&datum===3600&&bar.diameter===12.7 ? .7 : 5);
  for(const r of rows){
   const dz=r.z-datum;
   for(const t of forms[+r.reverse]){
    const h=abs(dz+t.plane-z)-(D+bar.diameter)/2;
    minimum=min(minimum,h-r.e-beamError);loose=min(loose,h-10);
    checks++;
    if(r.zone==='panel'&&r.floor===datums.indexOf(datum)+1)panelChecks++;
    if(h-10<req){
     const bound=gap(t,bar,dz-10*Math.sign(dz+t.plane-z),bar.shift??0);
     upper=min(upper,bound.high);
     if(bound.high<req)proven++;
     else if(bound.low<req)unresolved++;
    }
   }
  }
 }
 assert(minimum>=req&&panelChecks===1200&&checks===rows.length*200);
 return {minimum,checks,panelChecks,independent5:{verticalBound:loose,proven,unresolved,
  witness:Number.isFinite(upper)?upper:null}};
}

function evaluate(rows,adjusted,forms,nodes,plan){
 const req=plan?.req??required,pitch=pitches(rows,adjusted,forms,req);
 const panels=datums.map((datum,i)=>{
  const [B,H,W,h]=dims39[i];
  assert(H>=h);
  const faces=depth=>({below:first(rows,datum-depth/2,-1),
   above:i===2?null:first(rows,datum+depth/2,1)});
  const ties=rows.filter(r=>r.floor===i+1&&r.zone==='panel');
  assert(ties.length===6);
  const tolerance=plan?{errors:ties.map(t=>t.e)}:{e:ties[0].e};
  return {datum,X:[B,H],Y:[W,h],z:ties.map(t=>t.z-datum),...tolerance,
   deepest:faces(H),localY:faces(h)};
 });
 const joints=nodes.map(({id,i,beams,mat})=>{
  const panel=panels[i];
  const clear=beamClear(rows,forms,beams,panel.datum,adjusted,req);
  return {id,...(mat?{mat}:{}),through:beams.filter(b=>b.kind==='through').length,...panel,clear};
 });
 const summary=key=>{
  const sides=joints.flatMap(t=>[t[key].below,t[key].above]).filter(Boolean);
  assert(sides.length===30);
  const distances=sides.flatMap(r=>[r.X,r.Y]);
  return {ends:sides.length,nominalPlanesOver:distances.filter(r=>r.nominal>limit).length,
   worstPlanesOver:distances.filter(r=>r.worst>limit).length,
   sameStationOver:sides.filter(r=>!r.within50).length,
   peakSame:max(...sides.map(t=>t.sameStation)),either:max(...distances.map(t=>t.either)),
   peakAt5:max(...sides.map(t=>t.sameAt5))};
 };
 const deepest=summary('deepest'),localY=summary('localY');
 const axisPairs=joints.flatMap(j=>['below','above'].filter(side=>j.deepest[side])
  .map(side=>max(j.deepest[side].X.worst,j.localY[side].Y.worst)));
 const matched={peak:max(...axisPairs),endsOver:axisPairs.filter(v=>v>limit).length};
 const clear=min(...joints.map(t=>t.clear.minimum));
 const failures=joints.reduce((n,t)=>n+t.clear.independent5.proven,0);
 assert(max(deepest.either,localY.either)<=limit);
 if(plan){
  assert(pitch.withinGrade&&pitch.withinGradeNominal&&pitch.independent5.provenShort&&failures>0);
  assert(deepest.sameStationOver===0&&localY.sameStationOver===0&&matched.endsOver===0);
  assert(joints.every(t=>t.clear.independent5.unresolved===0));
 }else if(adjusted){
  assert(pitch.withinGrade&&pitch.independent5.provenShort&&failures===96);
  assert(joints.every(t=>t.clear.independent5.unresolved===0));
  eq(pitch.independent5.upperBound,18.3);
  eq(pitch.minimumClear,26.9);eq(pitch.independent5.minimumClear,18.3);
  eq(deepest.peakSame,49.75);eq(clear,26.9);
  assert(deepest.sameStationOver===0&&localY.sameStationOver===30&&matched.endsOver===18);
  eq(localY.peakSame,80.45);eq(matched.peak,64.55);
 }else{
  assert(!pitch.withinGrade&&deepest.nominalPlanesOver>0&&failures===0);
 }
 return {perColumn:rows.length,stations:rows.length*6,pitch,deepest,localY,matched,
  minimumBeamClear:clear,independent5BeamPairsBelow:failures,joints};
}


// Keep both D13s at the crossing together. An X-only shift is tested
// against the original Y centerline at every intended contact.
const proposal=[
 {p:327.5,q:386.6,move:0,e:.2},
 {p:323.8,q:383.65,move:5.8,e:.5},
 {p:325.8,q:386.25,move:4.5,e:.5}
];
const level=b=>b.points[0][0]+(b.shift??0);
function pairedNodes(nodes,layout){
 return nodes.map(({i,id,beams})=>{
  const {move,e}=layout[i];
  const shifted=beams.map(b=>b.diameter===12.7?
   {...b,shift:-Math.sign(level(b))*move,error:e}:b);
  let contacts=0,onlyX=0,minOther=Infinity,others=0,approach=0;
  for(const [k,b] of shifted.entries())for(const a of shifted.slice(0,k)){
   const radius=(a.diameter+b.diameter)/2;
   const raw=abs(level(a)-level(b))-radius;
   if(a.axis!==b.axis&&Math.floor(a.index/2)===Math.floor(b.index/2)){
    assert(a.axis==='X'&&crosses(a.primitives[0],b.primitives[0]));
    eq(raw,0);contacts++;
    const penetration=radius-abs(level(a)-b.points[0][0]);
    if(a.diameter===12.7){
     eq(penetration,move);
     if(penetration>1e-7)onlyX++;
     // Opposed errors at a nominal contact cause interpenetration.
     // Require a bound pair with one common elevation displacement.
     approach=max(approach,radius-abs(abs(level(a)-level(b))-2*e));
    }
   }else{
    // Preserve independent 5 mm per noncontact path even if the
    // final elevation gauge for D13 is tighter.
    const dist=raw-10>=required?raw:gap(a,b,a.shift??0,b.shift??0).low;
    minOther=min(minOther,dist-10);others++;
   }
  }
  assert(contacts===20&&others===170&&onlyX===(i===0?0:8)&&minOther>=required);
  eq(approach,2*e);
  return {i,id,beams:shifted,mat:{contacts,onlyX,minOther,others,independentD13Overlap:approach}};
 });
}
function pairedStudy(nodes,forms,plan){
 const {layout,req}=plan,trial=pairedNodes(nodes,layout),rows=alternative(1,plan);
 const result=evaluate(rows,true,forms,trial,plan);
 const bounds=sameFaceLimit(trial,forms,req).map((v,i)=>{
  const {p,q,e,move}=layout[i],b=trial.find(n=>n.i===i).beams;
  // Lower panel end, first shaft hoop and bottom pair, in that order.
  const outside=(p-v.outside)/2,between=(q-p-2*D-req)/2;
  const fixed=min(outside,between,q-v.firstMin,v.firstMax-q);
  const free=min(v.reserve/5,(v.firstMax-v.firstMin)/2);
  const reserve=min(2*(outside-e),2*(between-e),q-v.firstMin-e,v.firstMax-q-e);
  assert(fixed>=e&&free>=fixed-1e-7&&reserve>0);
  // Verify that it is the designated station q on both beam faces
  // and on both sides of each joint, not an intervening panel tie.
  for(const j of result.joints.filter(t=>t.datum===datums[i])){
   for(const side of i===2?['below']:['below','above']){
    eq(j.deepest[side].sameStation,q-j.X[1]/2+D/2+e);
    eq(j.localY[side].sameStation,q-j.Y[1]/2+D/2+e);
   }
  }
  return {p,q,e,move,x:-level(b[0]),y:-level(b[10]),fixed,free,reserve,
   fullBarOutside:q-v.firstMin-D/2-e};
 });
 const symmetricRoof=g.roofStation-layout[2].p+5+layout[2].e;
 assert(symmetricRoof>actual[2]&&bounds[2].fullBarOutside<0);
 const onlyXPenetrations=trial.reduce((s,n)=>s+n.mat.onlyX,0);
 assert(onlyXPenetrations===96&&result.perColumn===127);
 return {...result,bounds,required:req,symmetricRoof,onlyXPenetrations,contactRequired:true,
  adopted:false,asBuilt:'NOT_CHECKED',fabricationApproved:false,designTransferAllowed:false};
}

// Separate 19 mm aggregate sensitivity. Changing aggregate does not
// relax the measured confinement cap. The middle four move as a group.
function sensitivity19(nodes,forms){
 const plan={req:4*19/3,others:.65,layout:proposal.map((p,i)=>({...p,e:.65,q:i?p.q:386.3}))};
 const unadjusted=pitches(alternative(1,plan),true,forms,plan.req);
 eq(unadjusted.panel[1],139.3);eq(unadjusted.panel[2],139.3);
 assert(!unadjusted.withinGrade);
 const two=[-345,-206.4,-68.8,68.8,206.4,345];
 const symmetric=pitches(alternative(1,{...plan,middle:[two,two]}),true,forms,plan.req);
 eq(symmetric.panel[2],139.9);assert(!symmetric.withinGrade);
 const three=two.map(x=>abs(x)===345?x:x+1);
 const result=pairedStudy(nodes,forms,{...plan,middle:[two,three]});
 eq(result.pitch.minimumClear,25.7);eq(result.minimumBeamClear,26);
 eq(result.localY.peakSame,49.9);eq(result.pitch.panel[1],138.9);
 assert(result.pitch.minimumClear<required&&result.minimumBeamClear<required);
 return {...result,unadjustedPanel:unadjusted.panel,symmetricPanel:symmetric.panel,requiredMeasuredAggregateLimit:19,
  sensitivityOnly:true};
}

export function heights39(){
 assert.deepEqual(dims39,[[250,695,265,690],[265,745,250,685],[250,755,295,690]]);
 const forms=[false,true].map(r=>cagePaths39(r));
 for(const ties of forms){
  assert(ties.length===10);
  for(const t of ties){
   eq(t.diameter,D);eq(t.plane,planes[t.axis==='X'?0:1]);
   assert(t.points.every(q=>abs(q[0]-t.plane)<1e-7));
  }
 }
 const nodes=[];
 for(let i=0;i<3;i++)for(let x=0;x<2;x++)for(let y=0;y<3;y++){
  const beams=jointBeams39(g.width,g.cover,x,y,i+1);
  assert(beams.length===20&&beams.filter(b=>b.kind==='through').length===(y===1?10:0));
  nodes.push({i,id:'J-N'+(i+1)+x+y,beams});
 }
 const prior=dense=>evaluate(cageStations39(dense).map(t=>({...t,e:5})),false,forms,nodes);
 const original=prior(false),dense=prior(true);
 const shifted=evaluate(alternative(0),true,forms,nodes);
 const added=evaluate(alternative(1),true,forms,nodes);
 assert.deepEqual([original,dense,shifted,added].map(v=>v.perColumn),[110,124,124,127]);
 assert(!shifted.pitch.withinGradeNominal&&added.pitch.withinGradeNominal);
 assert.deepEqual([original,dense].map(t=>t.deepest.nominalPlanesOver),[42,24]);
 assert.deepEqual([original,dense,shifted,added].map(t=>t.pitch.intervals),
  [[36,26,26],[36,33,33],[36,33,33],[37,34,34]]);
 eq(dense.pitch.upper[1],2311.5/33+10);
 const same=sameFaceLimit(nodes,forms);
 eq(same[1].reserve,-2.183333333333333);
 const paired=pairedStudy(nodes,forms,{layout:proposal,req:required});
 eq(paired.pitch.minimumClear,26.9);eq(paired.minimumBeamClear,26.9);
 eq(paired.localY.peakSame,49.75);eq(paired.pitch.independent5.minimumClear,17.3);
 eq(paired.bounds[0].fixed,.31666666666667);
 eq(paired.bounds[1].fixed,2/3);eq(paired.bounds[2].fixed,.8);
 const g19=sensitivity19(nodes,forms);
 assert.deepEqual([paired,g19].map(r=>r.independent5BeamPairsBelow),[420,412]);
 return {schema:'C39-heights-1',basis:C39,units:'mm',planes,limit,required,actual,gradeNominal,
  originalError:5,priorPanelIncrease:3,raftIncrease:1,sameFaceLimit:same,
  adjusted:{schedule,extraSubdivision:[0,1],panelError:[.7,.5,.5],firstD13Error:.7,otherBeamError:5},
  original,dense,shifted,added,paired,g19,scope:'ELEVATIONS_ONLY',status:'NOT_CHECKED',adopted:false,asBuilt:'NOT_CHECKED',
  slabDetail:'NOT_CHECKED',jointDetail:'NOT_CHECKED',localFaceRule:'UNRESOLVED',
  anchorage:'NOT_CHECKED',loadsRecalculated:false,engineeringQualification:'NOT_ESTABLISHED',
  fabricationApproved:false,designTransferAllowed:false,sourceRowsReclassified:0};
}
if(import.meta.main){
 assert.equal(process.argv.length,2);
 console.log(JSON.stringify(heights39()));
}
