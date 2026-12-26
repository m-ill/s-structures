// R36 ALT4 is a rejected, symmetric beam-size sensitivity. Never replace the
// 692 R35 member-cases or promote the six differences to design credit.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compareCoordinates} from './rc36-alternatives.mjs';
import {join} from 'node:path';

import {createProductBook,extractProductModel} from '../../src/ui/indexNativePersistence.js';
import {validateModel} from '../../src/core/model.js';
import {evaluateRcJoint} from '../../src/design/connection/rcJoint.js';
import {createRc31Model} from '../../src/design/rc31/model.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {studyOptions,studyFrame,studyCases,RC35_FRAMES} from '../../src/design/rc31/rc35Models.js';
import {referenceCentres} from '../../src/design/rc31/rc35Centres.js';
import {frame35,solve35,norm,combine} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {transferSolver} from '../../src/design/rc31/rc35Transfer.js';
import {supportChecks} from '../../src/design/rc31/rc35Contact.js';
import {seismicMembers} from '../../src/design/rc31/rc34SeismicJointSection.js';
import {endMoment} from '../../src/design/rc31/rc34EndMoment.js';
import {solveTrial36} from '../../src/design/rc31/rc36Trial.js';
import {sweep36} from '../../src/design/rc31/rc36Sweep.js';
import {fields36} from '../../src/design/rc31/rc36Fields.js';

const {abs,min,max}=Math,eq=assert.deepStrictEqual;
const near=(v,w,tol=1e-9)=>assert.ok(Number.isFinite(v)&&Number.isFinite(w)&&abs(v-w)<=tol,v+' vs '+w);
const hash='5b0533f725befb1ad2cb10e43b821a3cf5d6731ea682a765f5b73be450ea1992';
const dimensions={
 X1e:[275,652],X1i:[250,610],Y1:[266,510],
 X2e:[250,770],X2i:[250,683],Y2:[251,583],
 X3e:[250,718],X3i:[274,835],Y3:[264,618]
};
const group=id=>id.slice(1,3)+(id[1]==='Y'?'':id[3]==='1'?'i':'e');
// Only restore a known centre after checking the generated coordinate.
// Round-off in the iterative bar fit can differ across V8 platforms.
const centres={
 X1e:[[-0.25439844007423246,-0.06589621416570575],[-0.25439844007423246,0.06589843969094981],[0.2576845436643444,-0.060286547027808446],[0.2576845436643444,0.06018099293132256],[-0.15263839631332865,-0.06962000000000003],[-0.15263839631332865,0.06962000000000003],[-0.05087946543777622,-0.06962000000000003],[-0.05087946543777622,0.06962000000000003],[0.05087946543777622,-0.06962000000000003],[0.05087946543777622,0.06962000000000003],[0.15563839631332865,-0.06962000000000003],[0.15563839631332865,0.06962000000000003]],
 X1i:[[-0.23339864658975917,-0.053396007594277275],[-0.23339864658975917,0.05339864604977573],[0.2367690687809091,-0.047496392347158446],[0.2367690687809091,0.047339300426315956],[-0.1400383963133286,-0.05712000000000001],[-0.1400383963133286,0.05712000000000001],[-0.04667946543777621,-0.05712000000000001],[-0.04667946543777621,0.05712000000000001],[0.046679465437776235,-0.05712000000000001],[0.046679465437776235,0.05712000000000001],[0.1430383963133286,-0.05712000000000001],[0.1430383963133286,0.05712000000000001]],
 Y1:[[-0.19339923876791246,-0.07139541520317536],[-0.19339923876791246,0.07139923763077116],[0.19629030524093916,-0.06698525924284257],[0.19629030524093916,0.06689466379203843],[-0.0966986635944405,-0.07512],[-0.0966986635944405,0.07512],[0,-0.07512],[0,0.07512],[0.09669866359444049,-0.07512],[0.09669866359444049,0.07512]],
 X2e:[[-0.3133980637021716,-0.053396590628272796],[-0.3133980637021716,0.053398063534353175],[0.3169205610879133,-0.046782051262243454],[0.3169205610879133,0.04662495932509617],[-0.1880383963133286,-0.05712000000000001],[-0.1880383963133286,0.05712000000000001],[-0.0626794654377762,-0.05712000000000001],[-0.0626794654377762,0.05712000000000001],[0.0626794654377762,-0.05712000000000001],[0.0626794654377762,0.05712000000000001],[0.19103839631332864,-0.05712000000000001],[0.19103839631332864,0.05712000000000001]],
 X2i:[[-0.26989831723718155,-0.05339633703150422],[-0.26989831723718155,0.05339831693436723],[0.2733540013697702,-0.047121715057490056],[0.2733540013697702,0.046964623136761405],[-0.16193839631332863,-0.05712000000000001],[-0.16193839631332863,0.05712000000000001],[-0.05397946543777621,-0.05712000000000001],[-0.05397946543777621,0.05712000000000001],[0.05397946543777621,-0.05712000000000001],[0.05397946543777621,0.05712000000000001],[0.16493839631332863,-0.05712000000000001],[0.16493839631332863,0.05712000000000001]],
 Y2:[[-0.22989868654498144,-0.06389596762714327],[-0.22989868654498144,0.06389868597323445],[0.2331220604829944,-0.0585135795190761],[0.2331220604829944,0.05840165751224588],[-0.11494866359444049,-0.06762],[-0.11494866359444049,0.06762],[0,-0.06762],[0,0.06762],[0.11494866359444048,-0.06762],[0.11494866359444048,0.06762]],
 X3e:[[-0.2873982015009814,-0.053396452791716786],[-0.2873982015009814,0.053398201264871],[0.29088425623807923,-0.04697349400723877],[0.29088425623807923,0.04681640208479985],[-0.1724383963133286,-0.05712000000000001],[-0.1724383963133286,0.05712000000000001],[-0.05747946543777621,-0.05712000000000001],[-0.05747946543777621,0.05712000000000001],[0.05747946543777621,-0.05712000000000001],[0.05747946543777621,0.05712000000000001],[0.17543839631332858,-0.05712000000000001],[0.17543839631332858,0.05712000000000001]],
 X3i:[[-0.34589793286890763,-0.06539672147655543],[-0.34589793286890763,0.06539793275667581],[0.34938084175964756,-0.05895039559430878],[0.34938084175964756,0.05884330133891432],[-0.2075383963133286,-0.06912000000000003],[-0.2075383963133286,0.06912000000000003],[-0.0691794654377762,-0.06912000000000003],[-0.0691794654377762,0.06912000000000003],[0.0691794654377762,-0.06912000000000003],[0.0691794654377762,0.06912000000000003],[0.2105383963133286,-0.06912000000000003],[0.2105383963133286,0.06912000000000003]],
 Y3:[[-0.24739850316982603,-0.07039615105404005],[-0.24739850316982603,0.07039850274101574],[0.2506034358982014,-0.06506343663656917],[0.2506034358982014,0.06497036775187497],[-0.12369866359444052,-0.07412],[-0.12369866359444052,0.07412],[0,-0.07412],[0,0.07412],[0.12369866359444051,-0.07412],[0.12369866359444051,0.07412]]
};
export function alt4Model(){
 const opt=studyOptions('R35');
 for(const [id,d] of Object.entries(opt.beamDimensions))[d.B,d.H]=dimensions[group(id)];
 const m=createRc31Model(opt);
 for(const d of m.designDetails.reinforcement){
  const id=d.memberId,points=id.startsWith('C')?referenceCentres('R35',id):centres[group(id)];
  eq(d.bars.length,points.length);
  d.bars.forEach((b,i)=>{
   const [y,z]=points[i];
   near(b.y,y,1e-10);near(b.z,z,1e-10);
   b.y=y;b.z=z;
  });
 }
 eq(frameHash(m),hash);
 const valid=validateModel(m);
 assert.ok(valid.ok,JSON.stringify(valid.errors));
 return m;
}
function book(model){
 const b=createProductBook(model,{fixtureVersion:'rc34-column-study-v1',title:'3층 RC R36 ALT4 보 단면 비교 · 미채택'});
 const bytes=JSON.stringify(b);
 eq(frameHash(extractProductModel(bytes)),hash);
 return bytes;
}

// Recompute line loads, D above the six fixed supports, centres of mass,
// and both seismic distributions independently from R35's floor pressures.
function gravity(model,r35,sys){
 for(const key of ['nodes','materials','massSources','diaphragms','analysisSettings','loadCombinations'])
  eq(model[key],r35[key]);
 for(const key of ['ground','foundations'])eq(model.designDetails[key],r35.designDetails[key]);
 const bars=model.designDetails.reinforcement,ref=r35.designDetails.reinforcement;
 const steel=d=>d.bars.map(({y,z,...bar})=>bar);
 for(const d of bars){
  const prior=ref.find(r=>r.memberId===d.memberId);
  if(d.memberId[0]==='C'){
   // The generated roof termination checks the shallower top beam.
   // This critical plane is neither the panel height nor the buckling length.
   const end=sys.frame.slots.get(d.memberId).L-min(dimensions.X3e[1],dimensions.Y3[1])/2000;
   near(d.anchorageEndCriticalX,end);
   eq({...d,anchorageEndCriticalX:prior.anchorageEndCriticalX},prior);
  }
  eq([d.cover,d.stirrups,steel(d)],[prior.cover,prior.stirrups,steel(prior)]);
 }
 const floor=[1,2,3].map(k=>({k,w:0,mx:0,my:0,z:sys.frame.nodes.get('N'+k+'00').z}));
 const a=sys.frame.nodes.get('N100'),b=sys.frame.nodes.get('N112');
 const cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
 function add(node,w){
  const n=sys.frame.nodes.get(node),f=floor[Number(node[1])-1];
  if(!f)return;
  f.w+=w;f.mx+=w*(n.x-cx);f.my+=w*(n.y-cy);
 }
 eq(model.loads.length,r35.loads.length);
 const lateral=l=>/^E[XY](-NEG)?$/.test(l.case);
 const priorSections=sections35(r35);
 for(const [i,l]of model.loads.entries()){
  const prior=r35.loads[i];
  if(lateral(l)){
   eq({...l,P:0},{...prior,P:0});continue;
  }
  if(l.case==='D'&&l.type==='udl'){
   const id=l.member,{L,m}=sys.frame.slots.get(id),{B,H}=priorSections.get(id).geometry;
   const [b,h]=dimensions[group(id)];
   const w=prior.w-24*B*(H-.15)+24*b*(h-150)/1e6;
   eq({...l,w:0},{...prior,w:0});near(l.w,w);
   add(m.n1,w*L/2);add(m.n2,w*L/2);
  }else{
   eq(l,prior);
   if(l.case==='D')add(l.node,l.P);
  }
 }
 const sum=fn=>floor.reduce((t,v)=>t+fn(v),0);
 const W=sum(f=>f.w),V=.15*W,denom=sum(f=>f.w*f.z);
 for(const f of floor){
  near(f.mx,0);near(f.my,0);
  const forces=model.loads.filter(l=>lateral(l)&&l.node[1]===String(f.k));
  eq(forces.length,24);
  for(const l of forces)near(l.P,V*f.w*f.z/denom/6);
 }
 near(W,1558.938984);near(V,233.8408476);
 return {W,V,weights:floor.map(f=>f.w)};
}

function system(model){
 const frame=frame35(model),sections=sections35(model),geometry=effectiveLengths(frame,sections);
 const solver=transferSolver(frame),combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo},8).first;
 const spans=new Map(),joints=new Map(model.designDetails.connections.map(j=>[j.nodeId,j]));
 for(const [id,{column,clear}]of seismicMembers(model)){
  const {m,L}=frame.slots.get(id);
  const face=node=>{
   if(frame.nodes.get(node).support==='fixed')return 0;
   const j=joints.get(node);
   return (column?j.jointPanelHeight:j.jointWidth)/2;
  };
  const start=face(m.n1),end=L-face(m.n2);
  near(end-start,clear,1e-10);
  spans.set(id,{start,end});
 }
 return {frame,geometry,solver,dead,sections,spans,joints};
}

// The directional lengths use the beams in that plane. Physical panel
// boundaries use the deepest connected beam, independently at each node.
function lengths({frame,geometry,sections,spans,joints}){
 const odd=[],depth=new Map();
 for(const [node,j]of joints){
  const {memberIds,jointPanelHeight:h,reinforcement}=j;
  const beams=memberIds.filter(id=>id[0]==='B');
  for(const axis of ['X','Y']){
   const ids=beams.filter(id=>id[1]===axis);
   assert.ok(ids.length);
   const d=dimensions[group(ids[0])][1]/1000;
   for(const id of ids){
    const {B,H}=sections.get(id).geometry;
    near(B,dimensions[group(id)][0]/1000);near(H,d);
   }
   depth.set(node+axis,d);
  }
  near(h,max(depth.get(node+'X'),depth.get(node+'Y')));
  const count=Math.round(h/reinforcement.spacing);
  near(h,reinforcement.spacing*count);
  if(count%2)odd.push(node);
 }
 eq(odd.sort(),['N101','N111','N200','N202','N210','N212','N300','N302','N310','N312']);
 let different=0;
 for(const g of geometry){
  const {memberId:id,direction:d,lower,upper}=g;
  const {m,L}=frame.slots.get(id),{start,end}=spans.get(id);
  near(lower.depth,frame.nodes.get(m.n1).support==='fixed'?0:depth.get(m.n1+d));
  near(upper.depth,depth.get(m.n2+d));
  near(g.lu,L-(lower.depth+upper.depth)/2);
  near(g.slenderness,g.k*g.lu/(.3*.675));
  if(abs(g.lu-(end-start))>1e-10){eq(d,'Y');different++}
  assert.equal(g.shortUnbraced,false);
 }
 eq([geometry.length,different],[36,18]);
 const range=k=>[min(...geometry.map(g=>g[k])),max(...geometry.map(g=>g[k]))];
 return {odd:odd.length,different,slenderness:range('slenderness'),k:range('k')};
}

// Count component, vector and clear-span sets separately. Do not turn
// a vanishing first-order denominator into an automatic pass.
// Compare JS and external events by every key, and every boundary of the
// nominal direct method by its distance from the physical i-end.
function evidence(counts,sweep,intervals){
 const read=name=>readFileSync(new URL('../../verification/evidence/rc36/ALT4-'+name,import.meta.url));
 const sha=b=>createHash('sha256').update(b).digest('hex');
 const bytes=read('summary.json');
 eq(sha(bytes),'42f09911893248c83658c75f380f21facf5d40d819136b6510727a082e10cbf8');
 eq(sha(read('history.json')),'99b0bcf3b1b2a39718ddd4a47871ba23a3299e3f6d2043e7b1d12b70b2bf6e55');
 const ext=JSON.parse(bytes);
 eq([ext.trial,ext.sourceHash,ext.designTransferAllowed,ext.sourceCasesReclassified],['ALT4',hash,false,0]);
 for(const k of ['direct','sway']){
  for(const [key,name]of [['all','extended100'],['basis','original18']]){
   const x=counts[key][k],y=ext[k][name];
   eq([x.members,x.clear,x.vector,x.intervals,x.vectorIntervals,x.overFive,x.overForty],
    [y.memberCases,y.clearSpanCases,y.vectorMembers,y.component,y.vector,y.columnFive,y.allForty]);
  }
  for(const [name,flag]of [['columnFiveKeys','five'],['allFortyKeys','over']]){
   const keys=sweep.events.filter(x=>x.method===k&&x[flag])
    .map(x=>[x.comboId,100*x.offset,x.memberId,x.axis,x.end].join('|')).sort();
   eq(keys,ext[k][name]);
  }
 }
 const delta={};
 for(const solver of ['opensees','scipy']){
  const csv=read(solver+'.csv');
  eq(sha(csv),ext.csvSHA256[solver]);
  delta[solver]=compareCoordinates(intervals,csv,solver==='opensees'?1e-7:6e-6);
 }
 return delta;
}

function collect(model,sys,trial){
 const intervals=[];
 const methods=['direct','sway'],rows=[],basis=new Map(),foundation=supportChecks(model);
 const empty=()=>({My:0,Mz:0,clear:0,ends:0,largestRatio:0});
 const counts={basis:{direct:empty(),sway:empty()},all:{direct:empty(),sway:empty()}};
 const cases=studyCases(model,true).slice(0,trial?100:18);
 eq(cases.length,trial?100:18);
 const errors={iterations:0,axial:0,equilibrium:0,transfer:0};
 for(const [i,c]of cases.entries()){
  const {comboId,offset}=c;
  const {analysis:a,transfer:t,stories,members}=solveTrial36(sys,c);
  eq(a.direct.divisions,8);
  errors.iterations=max(errors.iterations,a.direct.iterations);
  errors.axial=max(errors.axial,a.direct.axialResidual);
  errors.equilibrium=max(errors.equilibrium,norm(combine(a.direct.balance,a.loads.all,-1)));
  errors.transfer=max(errors.transfer,t.jointError,t.globalError,t.elementError,t.axialError);
  if(trial)rows.push({comboId,offset,stories,members,
   support:{direct:foundation.check(c,a.direct),sway:foundation.check(c,t)}});
  for(const m of members)for(const method of methods){
   const id=m.memberId,{start,end}=sys.spans.get(id),zones=fields36(m,method);
   const cuts=[...zones.My,...zones.Mz],clear=cuts.some(r=>r.start<end&&r.end>start);
   for(const stats of i<18?[counts.basis[method],counts.all[method]]:[counts.all[method]]){
    if(clear)stats.clear++;
    for(const axis of m.axes){
     if(zones[axis.axis].length)stats[axis.axis]++;
     const two=method==='direct'?axis.second:axis.amplified;
     for(const k of [0,1]){
      const v=endMoment(axis.first[k],two[k],1.4);
      stats.ends++;
      if(v.ratio!==null&&v.ratio>stats.largestRatio){
       stats.largestRatio=v.ratio;
       stats.at=[comboId,offset,id,axis.axis,'ij'[k],axis.first[k],two[k]];
      }
     }
    }
   }
   if(i<18&&method==='direct'){
    eq(offset,0);
    if(trial)for(const kind of ['My','Mz','vector'])for(const [j,v] of zones[kind].entries()){
     const area=v.end<=start?'i':v.start>=end?'j':v.start>=start&&v.end<=end?'span':'cross';
     intervals.push({trial:'ALT4',combo:comboId,member:id,kind,index:j+1,startM:v.start,endM:v.end,area});
    }
    const key=comboId+'|'+id;
    assert.ok(!basis.has(key));
    basis.set(key,{flag:cuts.length>0,clear,axes:['My','Mz'].filter(k=>zones[k].length)});
   }
  }
 }
 eq(basis.size,702);
 assert.ok(errors.axial<1e-8&&errors.equilibrium<1e-7&&errors.transfer<1e-7);
 if(!trial)return {basis};
 const summary=sweep36(rows),soil=foundation.summarize(rows);
 eq([summary.sourceRowsReclassified,summary.bracingAccepted,summary.kAccepted,soil.groundVerified],[0,false,false,false]);
 for(const key of ['basis','all'])for(const method of methods){
  const v=summary[key][method],p=counts[key][method];
  eq([p.My+p.Mz,p.ends,v.ends],[v.axes,key==='basis'?2808:15600,0]);
  Object.assign(p,{members:v.cases,axes:v.axes,intervals:v.intervals,vector:v.vectorCases,
   vectorIntervals:v.vectorIntervals,firstZero:v.zeroes,undefinedRatio:v.endsUndefined,
   overFive:v.five,overForty:v.ends,peakOver:v.peakOver});
 }
 const partial=methods.map(k=>soil[k].partial);
 return {basis,counts,partial,errors,stability:summary.stability,solverMm:evidence(counts,summary,intervals)};
}

function differences(source,trial){
 const n=rows=>Array.from(rows.values()).filter(r=>r.flag).length;
 eq([n(source),n(trial)],[692,686]);
 const removed=[];
 for(const [key,before]of source){
  const after=trial.get(key);
  if(before.flag===after.flag)continue;
  eq([before.flag,after.flag],[true,false]);
  removed.push([key,before.axes,before.clear]);
 }
 eq(removed.length,6);
 return removed.sort(([a],[b])=>a<b?-1:a>b?1:0);
}

function jointChecks(model){
 const joints=model.designDetails.connections;
 eq(new Set(joints.map(j=>j.nodeId)).size,18);
 let pairs=0,anchors=0,least=Infinity;
 for(const j of joints){
  // Static checks on the supplied D10 schedule only. No load-specific
  // joint equilibrium or seismic capacity is inferred from a null set.
  const r=evaluateRcJoint(model,j,null);
  const h=r['joint-hoop-detail'],c=r['joint-confinement'];
  const g=r['joint-bar-congestion'],a=r['joint-anchorage'];
  eq([g.status,g.pairCount,g.failedPairs.length,a.status,a.checks.length],['OK',703,0,'OK',22]);
  eq([c.status,c.reason],['NG','JOINT_HOOP_AREA_INSUFFICIENT']);
  eq([h.status,h.reason,h.transverseLongitudinalAssembly.status],
   ['NG','JOINT_TRANSVERSE_LONGITUDINAL_COLLISION','NG']);
  assert.ok(a.checks.every(t=>t.status==='OK')&&g.minimum.clearance>=j.jointMinimumClearance);
  pairs+=g.pairCount;anchors+=a.checks.length;least=min(least,g.minimum.clearance);
 }
 eq([pairs,anchors],[12654,396]);near(least*1000,27.1601068565,1e-6);
 return {pairs,anchors,minimumClearMM:least*1000,insufficientHoops:18,collisionsAtJoints:18};
}

function check(model){
 const reference=studyFrame('R35'),sys=system(model);
 const weight=gravity(model,reference,sys),length=lengths(sys);
 const {basis,counts,partial,errors,stability,solverMm}=collect(model,sys,true);
 const removed=differences(collect(reference,system(reference),false).basis,basis);
 eq(removed,[
  ['MAX-EX-N|C311',['Mz'],true],['MAX-EX-P|C301',['Mz'],true],
  ['MIN-EX-N|C111',['Mz'],false],['MIN-EX-N|C211',['Mz'],true],
  ['MIN-EX-P|C101',['Mz'],false],['MIN-EX-P|C201',['Mz'],true]
 ]);
 const summary=({members,My,Mz,clear,intervals,vector,vectorIntervals,overFive,undefinedRatio,firstZero,peakOver})=>{
  eq([firstZero,peakOver],[intervals,0]);
  return [members,My,Mz,clear,intervals,vector,vectorIntervals,overFive,undefinedRatio];
 };
 eq(summary(counts.basis.direct),[686,240,658,686,1154,418,674,10,816]);
 eq(summary(counts.basis.sway),[504,188,376,472,718,308,462,8,816]);
 eq(summary(counts.all.direct),[3836,1356,3636,3828,6378,2278,3664,64,4464]);
 eq(summary(counts.all.sway),[2932,980,2412,2836,4322,1768,2698,76,4464]);
 near(counts.all.direct.largestRatio,1.31291775117,1e-7);
 near(counts.all.sway.largestRatio,1.39721284104,1e-7);
 eq(partial,[16,20]);
 eq([stability.qAvailable,stability.qUnavailable,stability.neither,stability.shortBraced],[264,336,12,3600]);
 eq([endMoment(0,0,1.4).ratio,endMoment(0,1e-6,1.4).exceeds,endMoment(1,-1.4,1.4).exceeds],
  [null,true,false]);
 const details=jointChecks(model);
 eq([frameHash(model),frameHash(reference)],[hash,RC35_FRAMES.R35]);
 console.log(JSON.stringify({trial:'ALT4',sourceHash:hash,referenceHash:RC35_FRAMES.R35,
  weight,length,counts,partial,errors,stability,removed,details,solverMm,status:'REJECTED',
  designTransferAllowed:false,sourceRowsReclassified:0,groundVerified:false,
  fabricationApproved:false,bracingAccepted:false,kAccepted:false,appliedToModel:false}));
}

if(import.meta.main){
 const [mode,dir,...extra]=process.argv.slice(2);
 assert.ok(!extra.length&&(mode==='--check'&&dir===undefined||mode==='--book'&&dir),
  'rc36-alt4.mjs --check | --book NEW_DIRECTORY');
 const model=alt4Model(),bytes=book(model);
 if(mode==='--book'){
  mkdirSync(dir);
  writeFileSync(join(dir,'test-book.json'),bytes,{flag:'wx'});
  console.log('ALT4',hash);
 }else check(model);
}
