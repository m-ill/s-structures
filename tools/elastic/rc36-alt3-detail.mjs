// ALT3 keeps the R35 support and load rules. The geometry proposal is not
// substituted into either force path or the delivered model.
import assert from 'node:assert/strict';
import {alternative36} from '../../src/design/rc31/rc36AltModels.js';
import {frameHash} from '../../src/design/rc31/analysis.js';
import {studyCases} from '../../src/design/rc31/rc35Models.js';
import {frame35,solve35,combine} from '../../src/design/rc31/rc35Frame.js';
import {sections35,effectiveLengths} from '../../src/design/rc31/rc35Limits.js';
import {storyResults} from '../../src/design/rc31/rc35Stories.js';
import {transferSolver,transfer35} from '../../src/design/rc31/rc35Transfer.js';
import {strengthChecks} from '../../src/design/rc31/rc35Strength.js';
import {rc34DetailReview} from '../../src/design/rc31/rc34DetailReview.js';
import {evaluateJointCongestion} from '../../src/design/connection/jointCongestion.js';
import {evaluateJointHookAnchorage} from '../../src/design/connection/jointHookAnchorage.js';
import {segmentClosest} from '../../src/design/rc/repeatedPathDistance.js';

const sourceHash='97e971820fb77abcfdd53932bbf32fe1a5ac570f7d136d713e7ada91964ac843';
const {abs,max,min}=Math,eq=assert.deepStrictEqual;
const near=(a,b,t=1e-9)=>assert.ok(Number.isFinite(a)&&Number.isFinite(b)&&abs(a-b)<=t,a+' vs '+b);
const bad=rows=>rows.filter(r=>r.status!=='OK');
const sum=(rows,fn)=>rows.reduce((a,r)=>a+fn(r),0);

// Use the concurrent force state from each method for both the section
// check and the changes in axial load, shear and torsion. No envelope mixing.
export function strengths(model,onState){
 const frame=frame35(model),solver=transferSolver(frame),sections=sections35(model);
 const geometry=effectiveLengths(frame,sections),calc=strengthChecks(model,sections);
 const combo=model.loadCombinations.find(c=>c.id==='D-ONLY');
 const dead=solve35(frame,{model,combo},8).first;
 const cases=studyCases(model,true),seen=new Set();
 const route=()=>({columns:[],beams:[]});
 const direct=route(),sway=route();
 for(const c of cases){
  const {comboId,offset}=c,key=comboId+'|'+offset;
  assert.ok(!seen.has(key));seen.add(key);
  const a=solve35(frame,c,8),st=storyResults(frame,c,geometry,a,dead);
  const t=transfer35(frame,solver,a,st);
  const end=a.direct.end;
  const change=new Map([...end].map(([id,f])=>[id,combine(f,a.first.end.get(id),-1)]));
  for(const [target,state]of [[direct,{end,change}],[sway,t]]){
   const checks=calc(frame,a,state,st);
   onState?.({method:target===direct?'direct':'sway',frame,sections,c,a,state});
   for(const role of ['columns','beams']){
    const rows=checks[role];
    eq(new Set(rows.map(r=>r.memberId)).size,role==='columns'?18:21);
    for(const r of rows)target[role].push({comboId,offset,...r});
   }
  }
 }
 eq(seen.size,100);
 function peak(list,field){
  assert.ok(list.length&&list.every(r=>Number.isFinite(r[field])&&r[field]>=0));
  const r=list.reduce((a,b)=>a[field]>=b[field]?a:b);
  const {memberId,comboId,offset}=r;
  return {memberId,comboId,offset,ratio:r[field],...(field==='section'?{x:r.x,Mz:r.Mz}:{})};
 }
 function summarize({columns,beams}){
  eq([columns.length,beams.length],[1800,2100]);
  const failed=rows=>rows.filter(r=>!r.met);
  const ids=rows=>Array.from(new Set(failed(rows).map(r=>r.memberId))).sort();
  const byStory=[];
  for(const axis of ['X','Y'])for(const story of [1,2,3]){
   const group=beams.filter(r=>r.memberId.startsWith('B'+axis+story));
   eq(group.length,axis==='X'?300:400);
   byStory.push({axis,story,count:group.length,failed:failed(group).length,
    section:peak(group,'section'),shearY:peak(group,'shearY'),torsion:peak(group,'torsion')});
  }
  return {columns:columns.length,failedColumns:failed(columns).length,columnIds:ids(columns),
   i:peak(columns,'i'),j:peak(columns,'j'),beams:beams.length,failedBeams:failed(beams).length,
   beamIds:ids(beams),positions:sum(beams,r=>r.positions),section:peak(beams,'section'),
   shearY:peak(beams,'shearY'),shearZ:peak(beams,'shearZ'),torsion:peak(beams,'torsion'),byStory};
 }
 return {direct:summarize(direct),sway:summarize(sway)};
}

// Verify each pair of physical paths independently using segment distances.
// Opposite continuations in the same column or through beam are one bar.
export function longitudinal(model){
 const joints=model.designDetails.connections;
 eq(new Set(joints.map(j=>j.nodeId)).size,18);
 const rows=joints.map(j=>{
  const g=evaluateJointCongestion(model,j),bars=g.barPaths;
  eq([bars.length,g.pairCount],[38,703]);
  eq(['C','BX','BY'].map(p=>bars.filter(b=>b.id.startsWith(p)).length),[16,12,10]);
  near(j.jointMinimumClearance,.020*4/3);
  for(const b of bars){
   assert.ok(b.segments.length&&b.sagitta===0&&b.segmentErrors.every(v=>v===0));
  }
  let least=Infinity,xy=0,deficient=0,overlap=0;
  for(const [i,a]of bars.entries())for(const b of bars.slice(0,i)){
   const cross=a.id[0]==='B'&&b.id[0]==='B'&&a.id[1]!==b.id[1];
   if(cross)xy++;
   let dist=Infinity;
   for(const line of a.segments)for(const other of b.segments)
    dist=min(dist,segmentClosest(...line,...other).distance);
   const clear=dist-(a.diameter+b.diameter)/2;
   assert.ok(Number.isFinite(clear));
   least=min(least,clear);
   if(clear+1e-9<j.jointMinimumClearance){
    assert.ok(cross);
    deficient++;
    if(clear< -1e-9)overlap++;
   }
  }
  eq(xy,120);near(least,g.minimum.clearance);
  eq(deficient,g.failedPairs.length);eq(g.status,deficient?'NG':'OK');
  return {node:j.nodeId,pairs:g.pairCount,xy,deficient,overlap,leastMM:1000*least,
   requiredMM:1000*j.jointMinimumClearance,bars:g.minimum.bars};
 });
 const story=[1,2,3].map(k=>{
  const group=rows.filter(r=>r.node.startsWith('N'+k));
  eq(group.length,6);
  return {k,leastMM:min(...group.map(r=>r.leastMM)),deficient:sum(group,r=>r.deficient),
   overlap:sum(group,r=>r.overlap)};
 });
 return {joints:rows.length,pairs:sum(rows,r=>r.pairs),xy:sum(rows,r=>r.xy),
  deficient:sum(rows,r=>r.deficient),overlap:sum(rows,r=>r.overlap),
  failedJoints:rows.filter(r=>r.deficient).length,requiredMM:rows[0].requiredMM,
  leastMM:min(...rows.map(r=>r.leastMM)),story};
}

export function anchorage(model){
 const records=model.designDetails.connections.flatMap(j=>{
  const a=evaluateJointHookAnchorage(model,j);
  eq([a.status,a.checks.length],['OK',22]);
  return a.checks;
 });
 const straight=records.filter(r=>r.anchoragePath==='straight');
 const through=records.filter(r=>r.anchoragePath==='through');
 eq([records.length,straight.length,through.length,bad(records).length],[396,336,60,0]);
 for(const r of straight){
  assert.ok(r.contained&&r.farFaceReached&&r.available>0);
  near(r.ratio,r.required/r.available);
 }
 for(const r of through)near(r.ratio,r.requiredDepth/r.columnDepth);
 const ratio=group=>max(...group.map(r=>r.ratio));
 return {straight:straight.length,through:through.length,failed:0,
  straightRatio:ratio(straight),throughRatio:ratio(through)};
}

// Source checks and the rebuilt, unapproved cage have different geometries.
// Neither a transverse collision nor a missed contact is a longitudinal pair.
function detailing(model){
 const r=rc34DetailReview(model),c=r.candidate;
 eq([r.status,c.status,r.sourceHash,c.sourceHash],['NOT_CHECKED','NG',sourceHash,sourceHash]);
 for(const q of [r,c]){
  eq([q.joints.length,q.faces.length,q.columns.length],[18,42,18]);
  eq([q.fabricationApproved,q.designTransferAllowed,q.qualifiedSeismicCredit],[false,false,false]);
 }
 eq([c.appliedToModel,c.schedule.length],[false,57]);
 const ngNodes=r.joints.filter(j=>j.current['joint-confinement']==='NG').map(j=>j.node).sort();
 const expected=['N100','N101','N102','N110','N111','N112','N200','N201','N202','N210','N211','N212'];
 eq(ngNodes,expected);
 for(const j of r.joints){
  const status=expected.includes(j.node)?'NG':'OK';
  for(const k of ['joint-confinement','joint-hoop-detail'])eq(j.current[k],status);
  for(const k of ['joint-anchorage','joint-bar-congestion'])eq(j.current[k],'OK');
 }
 const list=bad(c.schedule);
 const beams=['BX10','BX11','BX12','BY100','BY101','BY110','BY111'];
 eq(list.map(b=>b.id).sort(),beams);
 for(const row of list){
  eq([row.kind,row.status,row.detail.checks.crossTieAssembly],['beam','NG','NG']);
  eq(Object.keys(row.detail.checks).filter(k=>row.detail.checks[k]!=='OK'),['crossTieAssembly']);
 }
 eq(bad(c.faces).map(f=>f.member).sort(),beams.flatMap(id=>[id,id]));
 eq(bad(c.joints).map(j=>j.node).sort(),expected);
 eq([bad(c.columns).length,c.summary.projectionCrossings],[0,0]);
 const panels=c.joints.map(j=>{
  const w=j.witness;
  const failure=expected.includes(j.node);
  eq([w.id,w.kind,j.assembly,j.status],[j.node,'panel-beam-bar',failure?'NG':'OK',failure?'NG':'OK']);
  near(w.lowerBound,j.beamClearanceLowerBound);near(w.lowerBound,w.upperBound);
  assert.ok(failure?w.upperBound<0:w.lowerBound>0);
  return {node:j.node,bar:w.bar,tie:w.mark,level:w.level,clearMM:1000*w.lowerBound,status:j.status};
 });
 const minima=[1,2,3].map(k=>min(...panels.filter(p=>p.node[1]===String(k)).map(p=>p.clearMM)));
 [-10.93553456,-.46665309,.06123417].forEach((x,i)=>near(minima[i],x,1e-6));
 return {source:{status:r.status,confinementNG:ngNodes,hoopDetailNG:ngNodes.length,
   faceProjectionCrossings:r.summary.projectionCrossings,outerOnlyShortfalls:r.summary.outerOnlyShortfalls},
  proposed:{status:c.status,appliedToModel:false,panels,minimumByFloorMM:minima,
   failedJoints:bad(c.joints).length,failedFaces:bad(c.faces).length,failedColumns:bad(c.columns).length,
   scheduleRows:c.schedule.length,failedCrossTieAssembly:beams}};
}

function check(){
 const model=alternative36('ALT3'),comparison=alternative36('ALT2');
 eq(frameHash(model),sourceHash);
 const alt2=longitudinal(comparison),alt3=longitudinal(model),anchorageChecks=anchorage(model);
 eq([alt2.failedJoints,alt2.deficient,alt2.overlap,alt3.failedJoints,alt3.deficient,alt3.overlap],[6,96,48,0,0,0]);
 near(alt2.leastMM,-12.7,1e-6);near(alt3.leastMM,28.6112422155,1e-6);
 near(anchorageChecks.straightRatio,.865057248253);
 near(anchorageChecks.throughRatio,.376296296296);
 const strength=strengths(model);
 for(const [key,col,beam,shear,torsion]of [
  ['direct',.26726353,.86344988,.49849796,.12680970],
  ['sway',.26809611,.86451646,.49827233,.12701480]
 ]){
  const r=strength[key];
  eq([r.failedColumns,r.failedBeams,r.positions],[0,0,5932]);
  eq([r.section.memberId,r.section.comboId],['BX11','MAX-EX-N']);
  near(max(r.i.ratio,r.j.ratio),col,1e-6);near(r.section.ratio,beam,1e-6);
  near(r.shearY.ratio,shear,1e-6);near(r.shearZ.ratio,0);near(r.torsion.ratio,torsion,1e-6);
 }
 const detail=detailing(model);
 eq(frameHash(model),sourceHash);
 return {schema:'rc36-alt3-detail-v1',sourceHash,status:'REVIEW_REQUIRED',
  engineeringQualification:'NOT_ESTABLISHED',appliedToModel:false,sourceRowsReclassified:0,
  designTransferAllowed:false,fabricationApproved:false,qualifiedSeismicCredit:false,
  longitudinal:{alt2,alt3},anchorage:anchorageChecks,strength,detail};
}

if(import.meta.main){
 eq(process.argv.slice(2),['--check']);
 console.log(JSON.stringify(check()));
}
