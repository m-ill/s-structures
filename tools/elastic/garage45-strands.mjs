// Original synthetic two-bay example. No construction document or site data.
import assert from 'node:assert/strict';
import {garageExample} from '../../src/design/garage/example.js';
import {runProject,verifyProject} from '../../src/design/project/workflow.js';
import {precastLoads,strandSensitivity} from '../../src/design/garage/precast.js';
import {drawingStudy} from '../../src/design/garage/drawingStudy.js';

const near=(x,y)=>assert.ok(Number.isFinite(x)&&Math.abs(x-y)<1e-8*Math.max(1,Math.abs(y)),String(x)+' vs '+y);
const req=garageExample(),g=req.garage,beam=g.precast.beams[0];
beam.page=12;
beam.schedulePage=3;
const result=await runProject(req),v=result.trial;
const members=v.members.filter(m=>m.detail===beam.id);
assert.equal(members.length,3);
assert.deepEqual(drawingStudy(g,v),[]);
assert.deepEqual(drawingStudy({...g,strandStudies:[]},v),[]);
const row=(count,yMm)=>({face:'bottom',diameterMm:beam.strands[0].diameterMm,count,yMm});
const source='시험용 예시 도면 D-12';
const spec={id:beam.id,page:beam.page,schedulePage:beam.schedulePage,source,strands:[row(2,45),row(3,115)]};
const candidate={...g,strandStudies:[spec]};
const freeze=obj=>{
  if(obj&&typeof obj==='object'&&!Object.isFrozen(obj)){
    Object.freeze(obj);
    for(const value of Object.values(obj))freeze(value);
  }
  return obj;
};
freeze(candidate);freeze(v);
const same=drawingStudy(candidate,v);
assert.deepEqual(same,drawingStudy(candidate,v));
assert.equal(same.length,members.length);
const full={...req,garage:candidate},withStudy=await runProject(full);
const replay=verifyProject(JSON.parse(JSON.stringify(withStudy)),full);
assert.deepEqual(replay.studies.strands,JSON.parse(JSON.stringify(drawingStudy(candidate,result.base))));
assert.equal(replay.studies.adopted,false);
assert.deepEqual(withStudy.reference,result.reference);
assert.deepEqual(withStudy.base.members,result.base.members);
assert.deepEqual(withStudy.trial.members,result.trial.members);
const span=x=>[Math.min(...x),Math.max(...x)];
for(const x of same){
  const m=members.find(q=>q.id===x.id),a=m.actions;
  assert.equal(x.source,source);
  assert.equal(x.adopted,false);
  assert.equal(x.designTransferAllowed,false);
  assert.equal(x.changesCount,false);
  assert.equal(x.detail,beam.id);
  assert.equal(x.status,'REVIEW');
  assert.equal(x.study.count,5);
  assert.ok(x.study.positiveKNm<x.base.positiveKNm);
  assert.equal(x.study.negativeKNm,x.base.negativeKNm);
  assert.equal(x.base.pe,x.study.pe);
  const {pc,composite}=precastLoads(beam,a);
  for(const [q,y] of [[x.base,beam.strandCoverMm],[x.study,(2*45+3*115)/5]]){
    near(q.bottomY,y);
    const pj=beam.strands[0].areaMm2*q.count*beam.fpu*beam.jackingPct/1e5;
    const pi=pj*(1-beam.initialLossPct/100),pe=pj*(1-(beam.initialLossPct+beam.additionalLossPct)/100);
    near(q.pj,pj);near(q.pi,pi);near(q.pe,pe);
    near(q.pjPerStrandKN,pj/q.count);
    near(q.transfer,.145*pe*1000/(q.count*beam.strands[0].areaMm2)*q.diameterMm/3);
    assert.ok(q.transferMarginMm>=0);
    // Independent superposition at the three cuts, positive compression.
    const service=[],work=[],flange=[];
    for(const z of a.serviceFrame){
      for(const edge of [0,pc.h]){
        const hp=(edge-pc.y)/(pc.Iz*1e12),hc=(edge-composite.y)/(composite.Iz*1e12);
        const fromE=(pe+z.earlyN)*1e3/pc.areaMm2+(pe*(y-pc.y)*1e3+z.earlyM*1e6)*hp;
        work.push(fromE+z.workM*1e6*hp+z.workN*1e3/pc.areaMm2);
        service.push(fromE+z.postM*1e6*hc+z.postN*1e3/composite.areaMm2);
      }
      const n=Math.cbrt((beam.castFc+beam.castOffset)/(beam.fc+beam.ecOffset));
      flange.push(n*(z.postM*(composite.h-composite.y)*1e-6/composite.Iz+z.postN*1e3/composite.areaMm2));
    }
    for(const [values,limits] of [[work,q.erectionMPa],[service,q.serviceMPa],[flange,q.castTopMPa]]){
      span(values).forEach((y,i)=>near(limits[i],y));
    }
    for(const range of [q.initialMPa,q.lineErectionMPa,q.lineServiceMPa])assert.ok(range[0]<range[1]);
  }
  const alt={source,strands:spec.strands.map(s=>({...s,areaMm2:beam.strands[0].areaMm2}))};
  const old=strandSensitivity({...beam,strandAlternative:alt},a);
  near(old.positiveKNm,x.study.positiveKNm);
  near(old.erectionPositiveKNm,x.study.erectionPositiveKNm);
}
const countChange={...spec,strands:[row(4,50),row(3,110)]};
const more=drawingStudy({...g,strandStudies:[countChange]},v);
for(const q of more){
  assert.ok(q.changesCount&&!q.adopted);
  near(q.study.pe/q.base.pe,7/5);
  near(q.study.pjPerStrandKN,q.base.pjPerStrandKN);
  near(q.study.transfer,q.base.transfer);
  assert.ok(q.holds.some(x=>x.includes('수량 변경')&&x.includes('정착')));
}
// Separate usage must never relax the original fixed-count study.
assert.equal(strandSensitivity({...beam,strandAlternative:{source,strands:countChange.strands.map(
  s=>({...s,areaMm2:beam.strands[0].areaMm2}))}},members[0].actions).status,'NOT_CHECKED');
const one=()=>({members:[structuredClone(members[0])]});
const failure=one();failure.members[0].actions.erectionShearKN=1e7;
const hi=drawingStudy(candidate,failure)[0];
assert.equal(hi.status,'NG');
assert.ok(hi.study.ng.includes('erectShear'));
assert.ok(hi.base.ng.includes('erectShear'));
const again=one();
again.members[0].actions.stageStress=[{t:1e4,service:1e8}];
const saved=structuredClone(again);
assert.deepEqual(drawingStudy(candidate,again)[0].study,same[0].study);
assert.deepEqual(again,saved);

function incomplete(data){
  assert.ok(data.length);
  for(const r of data){
    assert.equal(r.status,'NOT_CHECKED');
    assert.equal(r.adopted,false);
    assert.ok(r.holds.length&&!r.study);
  }
}
for(const patch of [{source:''},{page:11},{schedulePage:5},{id:'missing'},{id:''},{jackingPct:80},
  {strands:[]},{strands:[row(-1,40)]},{strands:[row(1.2,45)]},{strands:[row(1,1)]},
  {strands:[row(2,35),row(3,35)]},{strands:[row(100,40)]},{strands:[row(1,beam.pcDepthMm)]},
  ...[{diameterMm:12.6},{areaMm2:101},{bondStartMm:46},{face:'top'},{yMm:null},{yMm:Infinity},{z:1}]
    .map(change=>({strands:[{...row(1,55),...change}]}))])
  incomplete(drawingStudy({...g,strandStudies:[{...spec,...patch}]},v));
for(const list of [false,[null],[spec,spec]])incomplete(drawingStudy({...g,strandStudies:list},v));
incomplete(drawingStudy(candidate,{members:[]}));
for(const mutate of [
  m=>m.id='unknown',m=>m.width++,m=>m.page++,m=>m.material='RC',m=>delete m.actions,
  m=>delete m.actions.serviceFrame,m=>m.actions.serviceFrame.pop(),
  m=>m.actions.serviceFrame[0].postM=NaN,m=>delete m.actions.erectionShearKN,
  m=>m.actions.spanM=2.3,m=>m.actions.spanM=1.5
]){
  const input=one();
  mutate(input.members[0]);
  incomplete(drawingStudy(candidate,input));
}
console.log('Verified independent strand-count and elevation scenarios, frame stress, transfer and invalid evidence.');
