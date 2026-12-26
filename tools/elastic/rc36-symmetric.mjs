// A rejected counterexample. Zero column-end 5% events can coexist with
// interior moment exceedances, inadequate detailing and partial contact.
// node --no-maglev --single-threaded-gc tools/elastic/rc36-symmetric.mjs --check
// node tools/elastic/rc36-symmetric.mjs --book NEW_DIRECTORY
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {validateModel} from '../../src/core/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {studyOptions,studyCases} from '../../src/design/rc31/rc35Models.js';
import {referenceCentres} from '../../src/design/rc31/rc35Centres.js';
import {frame35,solve35,combine} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';
import {trace35} from '../../src/design/rc31/rc35Intervals.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {strengthChecks} from '../../src/design/rc31/rc35Strength.js';
import {supportChecks} from '../../src/design/rc31/rc35Contact.js';
import {rc34DetailReview} from '../../src/design/rc31/rc34DetailReview.js';
import {seismicMembers,sectionProbe} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {jointShearTrial} from '../../src/design/rc31/rc34SeismicJointShear.js';
import {rc34JointBounds} from '../../src/design/rc31/rc34SeismicJoint.js';
import {evaluateJointHookAnchorage} from '../../src/design/connection/jointHookAnchorage.js';

const sourceHash='13c413b916f24a21cfe64b597c3d1f48c26a9235881d16907185b62c29ff369d';
const {abs,max,min}=Math,eq=assert.deepStrictEqual;
const near=(x,y,t=1e-9)=>assert.ok(Number.isFinite(x)&&abs(x-y)<=t,x+' vs '+y);
const sum=xs=>xs.reduce((t,v)=>t+v,0);
const worst=(rows,k)=>rows.reduce((a,b)=>a[k]>=b[k]?a:b);

// Local [y,z] in m, keyed by axis and beam depth in mm. Check each
// generated bar before normalizing picometre differences between engines.
const centres={
 X980:[[-0.3533979076432028,-0.058396746704827356],[-0.3533979076432028,0.058397907540500046],[0.356933782223681,-0.05168774634924671],[0.356933782223681,0.05155502244193575],[-0.2120383963133286,-0.06212],[-0.2120383963133286,0.06212],[-0.0706794654377762,-0.06212],[-0.0706794654377762,0.06212],[0.0706794654377762,-0.06212],[0.0706794654377762,0.06212],[0.2150383963133286,-0.06212],[0.2150383963133286,0.06212]],
 X820:[[-0.27339829232116675,-0.0583963619529403],[-0.27339829232116675,0.0583982920331757],[0.27681470789616747,-0.05228273393975845],[0.27681470789616747,0.05215001006803959],[-0.1640383963133286,-0.06212],[-0.1640383963133286,0.06212],[-0.05467946543777619,-0.06212],[-0.05467946543777619,0.06212],[0.05467946543777619,-0.06212],[0.05467946543777619,0.06212],[0.16703839631332862,-0.06212],[0.16703839631332862,0.06212]],
 Y680:[[-0.278398258326558,-0.07089639595472287],[-0.278398258326558,0.07089825805815436],[0.2817005143831979,-0.06521680635717503],[0.2817005143831979,0.06512498666145469],[-0.13919866359444052,-0.07462],[-0.13919866359444052,0.07462],[0,-0.07462],[0,0.07462],[0.1391986635944405,-0.07462],[0.1391986635944405,0.07462]],
 X940:[[-0.3333979787209145,-0.05839667561961031],[-0.3333979787209145,0.058397978591742075],[0.336911527079112,-0.051811306174742174],[0.336911527079112,0.05167858229277051],[-0.2000383963133286,-0.06212],[-0.2000383963133286,0.06212],[-0.0666794654377762,-0.06212],[-0.0666794654377762,0.06212],[0.0666794654377762,-0.06212],[0.0666794654377762,0.06212],[0.2030383963133286,-0.06212],[0.2030383963133286,0.06212]],
 X975:[[-0.3508979158739203,-0.05839673847328396],[-0.3508979158739203,0.05839791576804121],[0.3544311991997564,-0.0517024613719883],[0.3544311991997564,0.05156973746939006],[-0.2105383963133286,-0.06212],[-0.2105383963133286,0.06212],[-0.0701794654377762,-0.06212],[-0.0701794654377762,0.06212],[0.07017946543777615,-0.06212],[0.07017946543777615,0.06212],[0.2135383963133286,-0.06212],[0.2135383963133286,0.06212]],
 Y520:[[-0.19839914503311304,-0.06589550897688355],[-0.19839914503311304,0.06589914400290901],[0.2014304881306917,-0.06111060287841488],[0.2014304881306917,0.06100504877818261],[-0.0991986635944405,-0.06962],[-0.0991986635944405,0.06962],[0,-0.06962],[0,0.06962],[0.09919866359444049,-0.06962],[0.09919866359444049,0.06962]],
 X680:[[-0.20339905802491096,-0.05839559601945139],[-0.20339905802491096,0.05839905709317505],[0.20658727822451484,-0.05314576839677982],[0.20658727822451484,0.05301304453128226],[-0.12203839631332862,-0.06212],[-0.12203839631332862,0.06212],[-0.0406794654377762,-0.06212],[-0.0406794654377762,0.06212],[0.0406794654377762,-0.06212],[0.0406794654377762,0.06212],[0.12503839631332864,-0.06212],[0.12503839631332864,0.06212]],
 X920:[[-0.323398019259403,-0.058396635076463595],[-0.323398019259403,0.05839801911170159],[0.3268988864136839,-0.051878485654458295],[0.3268988864136839,0.051745761777873114],[-0.19403839631332861,-0.06212],[-0.19403839631332861,0.06212],[-0.0646794654377762,-0.06212],[-0.0646794654377762,0.06212],[0.0646794654377762,-0.06212],[0.0646794654377762,0.06212],[0.19703839631332865,-0.06212],[0.19703839631332865,0.06212]]
};

function model(){
 const o=studyOptions('R35');
 o.rc34CoverX=.117; // Deliberately deep cover, kept only for the comparison.
 // Each storey uses identical exterior BX dimensions and four identical BY.
 const cells=[
  [[390,980],[390,820],[265,680]],
  [[390,940],[390,975],[255,520]],
  [[390,680],[390,920],[265,680]]
 ];
 for(const [id,t]of Object.entries(o.beamDimensions)){
  const i=id[1]==='Y'?2:id[3]==='1'?1:0;
  const [B,H]=cells[Number(id[2])-1][i];
  Object.assign(t,{B,H});eq(t.fck,40);
 }
 const m=createRc31Model(o);
 for(const d of m.designDetails.reinforcement){
  const id=d.memberId;
  const fixed=id.startsWith('C')?referenceCentres('R35',id):centres[id[1]+o.beamDimensions[id].H];
  eq(fixed?.length,d.bars.length);
  d.bars.forEach((bar,i)=>{
   const [y,z]=fixed[i];
   near(bar.y,y,1e-10);near(bar.z,z,1e-10);
   bar.y=y;bar.z=z;
  });
 }
 eq(frameHash(m),sourceHash);
 const check=validateModel(m);
 assert.ok(check.ok,JSON.stringify(check.errors));
 return m;
}

function book(dir){
 const m=model();
 const b=createProductBook(m,{fixtureVersion:'rc34-column-study-v1',title:'3층 RC R36 대칭 시험안 · 미채택'});
 eq(frameHash(extractProductModel(JSON.stringify(b))),sourceHash);
 mkdirSync(dir);
 writeFileSync(join(dir,'test-book.json'),JSON.stringify(b),{flag:'wx'});
 console.log('R36 symmetric reference exported',sourceHash);
}

// Independently take the first moments of all elevated D-load tributaries.
// The fixed base carries the lower half of each first-storey column.
function mass(m,f){
 const floors=m.diaphragms.map(({nodeIds},k)=>{
  const weights=new Map(nodeIds.map(id=>[id,0]));
  const put=(id,w)=>{if(weights.has(id))weights.set(id,weights.get(id)+w);};
  for(const item of m.loads.filter(l=>l.case==='D')){
   eq(item.dir,'-z');
   if(item.type==='nodal')put(item.node,item.P);
   else{
    eq(item.type,'udl');
    const beam=f.slots.get(item.member);
    for(const id of [beam.m.n1,beam.m.n2])put(id,item.w*beam.L/2);
   }
  }
  const W=sum([...weights.values()]);
  const center=axis=>sum(nodeIds.map(id=>weights.get(id)*f.nodes.get(id)[axis]))/W;
  const x=center('x'),y=center('y');
  near(x,2.3);near(y,3.4);
  return {storey:k+1,W,x,y};
 });
 const W=sum(floors.map(s=>s.W)),V=.15*W;
 for(const axis of ['EX','EY'])near(sum(m.loads.filter(l=>l.case===axis).map(l=>l.P)),V);
 return {W,V,floors};
}

function details(m){
 const review=rc34DetailReview(m),c=review.candidate;
 eq(review.sourceHash,sourceHash);eq(c.appliedToModel,false);
 const failed=rows=>rows.filter(a=>a.status!=='OK');
 const failures=rows=>failed(rows).map(a=>a.id??a.member??a.node);
 const anchorage=m.designDetails.connections.flatMap(j=>{
  const r=evaluateJointHookAnchorage(m,j);
  assert.ok(r.checks?.length);return r.checks;
 });
 const summary={status:c.status,failedJoints:failures(c.joints),failedFaces:failed(c.faces).map(a=>[a.member,a.node]),
  failedSchedules:failures(c.schedule),failedColumns:failures(c.columns),
  anchorageChecks:anchorage.length,anchorageFailed:failed(anchorage).length,
  maxAnchorageRatio:worst(anchorage,'ratio').ratio};
 eq([c.joints.length,c.faces.length,c.columns.length,c.schedule.length],[18,42,18,57]);
 eq([summary.anchorageChecks,summary.anchorageFailed],[396,0]);
 eq([summary.failedJoints.length,summary.failedFaces.length,summary.failedSchedules.length,
  summary.failedColumns.length],[18,16,8,0]);
 summary.minimumClearanceM=min(...c.joints.map(a=>a.beamClearanceLowerBound));
 summary.scheduleIssues=failed(c.schedule).map(a=>({id:a.id,status:a.status,
  issues:Object.keys(a.detail.checks).filter(k=>a.detail.checks[k]!=='OK'),
  clearM:a.detail.maxSupportedClear}));
 eq(c.status,'NG');
 return summary;
}

// A single concurrent capacity-design witness. No shear credit for
// supplemental ties. A sufficient panel bound is not a signed joint design.
function witness(m,c,run){
 const members=seismicMembers(m),probe=sectionProbe(),lookup=new Map();
 let perimeter=null;
 for(const [id,member]of members){
  const force=run.end.get(id),N=member.column?-force[0]:0,sec=probe(member,N);
  const f={N,Vy:max(abs(force[1]),abs(force[7])),Vz:-force[2],Tq:-force[3]};
  for(const axis of member.axes){
   const value=jointShearTrial(member,axis,c.combo,f,sec[axis],null);
   lookup.set(id+'|'+axis,{cases:[value]});
   if(id==='C211'&&axis==='X')perimeter={id,axis,Ve:value.Ve,capacity:value.perimeter.capacity,
    ratio:value.perimeter.ratio,additionalTieCredit:false};
  }
 }
 const bounds=rc34JointBounds(m,members,lookup);
 const joint=bounds.find(r=>r.node==='N111'&&r.axis==='Y');
 assert.ok(perimeter.ratio>2&&joint&&bounds.length===36);
 return {comboId:c.comboId,offset:c.offset,perimeter,panel:{node:joint.node,axis:joint.axis,
  upperRatio:joint.panel.ratio,signedEquilibriumVerified:false}};
}

function tally(){
 return {columnEnds:0,memberEnds:0,five:0,end14:0,base:0,total:0,intervals:0,zeroes:0,
  maxColumnRatio:0,maxBeamRatio:0,columns:{checked:0,failed:0,maxRatio:0},beams:{checked:0,failed:0,maxRatio:0}};
}

function count(h,index,traces,key,checks){
 for(const m of traces){
  const col=m.memberId.startsWith('C');
  if(m.axes.some(a=>a[key].intervals)){
   h.total++;
   if(index<18)h.base++;
  }
  for(const a of m.axes){
   h.intervals+=a[key].intervals;h.zeroes+=a[key].zeroes;
   for(const [i,v]of a.first.entries()){
    const actual=(key==='direct'?a.second:a.amplified)[i],test=endMoment(v,actual,1.05);
    h.memberEnds++;if(endMoment(v,actual,1.4).exceeds)h.end14++;
    if(col){h.columnEnds++;if(test.exceeds)h.five++;}
    if(test.ratio!==null){
     const k=col?'maxColumnRatio':'maxBeamRatio';
     h[k]=max(h[k],test.ratio);
    }
   }
  }
 }
 for(const role of ['columns','beams'])for(const a of checks[role]){
  const s=h[role],ratio=role==='beams'?max(a.section,a.shearY,a.shearZ,a.torsion):max(a.i,a.j);
  s.checked++;
  if(!a.met)s.failed++;
  if(ratio>s.maxRatio)Object.assign(s,{maxRatio:ratio,member:a.memberId,caseIndex:index});
 }
}

function check(){
 const m=model(),f=frame35(m),cases=studyCases(m,true),solver=transferSolver(f);
 const sections=sections35(m),geometry=effectiveLengths(f,sections),loads=mass(m,f);
 const support=supportChecks(m),strength=strengthChecks(m,sections),reactions=[];
 const dead=solve35(f,{model:m,combo:m.loadCombinations.find(c=>c.id==='D-ONLY')},8).first;
 const direct=tally(),sway=tally();
 let capacityWitness=null;
 const story={directions:0,qUnavailable:0,qAbove:0,unexcited:0,zeroDriftWithMs:0,
  maxMsAtZeroDrift:0,longAxes:geometry.filter(g=>!g.shortUnbraced).length};
 near(loads.W,1712.83884);
 eq(new Set(cases.map(c=>c.comboId+'|'+c.offset)).size,100);
 for(const [index,c]of cases.entries()){
  const a=solve35(f,c,8),levels=storyResults(f,c,geometry,a,dead);
  for(const s of levels){
   story.directions++;
   if(s.Q===null){eq(s.Vu,0);story.qUnavailable++;}
   if(s.byQ===false)story.qAbove++;
   if(s.unexcited)story.unexcited++;
   // All diaphragm translations and rotations are released together. The
   // orthogonal end moments can respond even at negligible in-plane drift.
   if(s.Q===null&&!s.unexcited&&s.deltaTotal<=1e-10){
    story.zeroDriftWithMs++;
    story.maxMsAtZeroDrift=max(story.maxMsAtZeroDrift,...s.columns.flatMap(q=>q.sway.map(abs)));
   }
  }
  const t=transfer35(f,solver,a,levels),traces=trace35(f,a,t);
  if(c.comboId==='K5_D1.2_EX_L_S0.2'&&c.offset===-.05)capacityWitness=witness(m,c,a.direct);
  // strengthChecks also reports the change from the first-order forces.
  // Preserve each solver's axial load and both signed moments together.
  const change=new Map([...a.direct.end].map(([id,v])=>[id,combine(v,a.first.end.get(id),-1)]));
  count(direct,index,traces,'direct',strength(f,a,{end:a.direct.end,change},levels));
  count(sway,index,traces,'sway',strength(f,a,t,levels));
  reactions.push({comboId:c.comboId,offset:c.offset,
   support:{direct:support.check(c,a.direct),sway:support.check(c,t)}});
 }
 const footings=support.summarize(reactions);
 for(const [key,h]of [['direct',direct],['sway',sway]]){
  const rows=reactions.flatMap(c=>c.support[key]);
  h.maxRz=max(...rows.map(a=>a.rz));
  eq([h.columnEnds,h.memberEnds,h.five,h.end14],[7200,15600,0,0]);
  eq([h.columns.checked,h.beams.checked,h.columns.failed,h.beams.failed],[1800,2100,0,0]);
  eq(h.intervals,h.zeroes);
  eq([footings[key].count,footings[key].partial],[600,8]);
  assert.ok(footings[key].minFull<0&&footings[key].minAreaRatio<1&&footings[key].maxPressure>0);
 }
 eq([direct.base,direct.total,direct.intervals,sway.base,sway.total,sway.intervals],
    [692,3878,6624,518,3010,4568]);
 near(direct.maxColumnRatio,1.0489069495948316,1e-7);
 near(sway.maxColumnRatio,1.0487735751632026,1e-7);
 eq([story.directions,story.qUnavailable,story.qAbove,story.unexcited,story.zeroDriftWithMs,story.longAxes],
  [600,336,0,126,48,24]);
 assert.ok(capacityWitness);
 const detail=details(m);
 eq(frameHash(m),sourceHash);
 return {schema:'rc36-symmetric-v1',sourceHash,disposition:'REJECTED',status:'REVIEW_REQUIRED',
  engineeringQualification:'NOT_ESTABLISHED',designTransferAllowed:false,fabricationApproved:false,
  groundVerified:false,bracingAccepted:false,kAccepted:false,sourceRowsReclassified:0,
  loads,story,direct,sway,detail,capacityWitness,footings:{direct:footings.direct,sway:footings.sway}};
}

const [mode,dir,...rest]=process.argv.slice(2);
assert.ok(!rest.length&&(mode==='--check'&&dir===undefined||mode==='--book'&&dir),
 '--check | --book NEW_DIRECTORY');
if(mode==='--book')book(dir);else console.log(JSON.stringify(check()));
