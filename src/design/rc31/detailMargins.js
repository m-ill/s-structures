import {resolveSectionRecord} from '../../materials/registry.js';
import {stirrupDistribution} from '../rc/stirrupDistribution.js';
import {frameHash} from './analysis.js';
import {createRc31Model} from './model.js';

// The centre-line check alone does not describe the steel's position.
// Project circular hoop and cross-tie bodies on the local longitudinal axis.
// No clash or code decision follows from this one-dimensional projection.
export function beamFaceProjections(model){
 const nodes=new Map(model.nodes.map(n=>[n.id,n]));
 const rows=[];
 for(const beam of model.members.filter(m=>m.id.startsWith('B'))){
  const a=nodes.get(beam.n1),b=nodes.get(beam.n2),length=Math.hypot(b.x-a.x,b.y-a.y);
  const cage=model.designDetails.reinforcement.filter(r=>r.memberId===beam.id);
  if(cage.length!==1||a.z!==b.z||(a.x!==b.x&&a.y!==b.y)||!(length>0))throw Error('RC33_BEAM_DETAIL');
  const d=cage[0],radius=d.stirrups.diameter/2,positions=stirrupDistribution(d,length).positions;
  const offsets=d.crossTiePlaneOffsets?.map(x=>String(x).trim()!==''&&x!==null?Number(x):NaN);
  if(!positions?.length||!offsets?.length||offsets.length!==d.crossTieBarPairs?.length||
     !Number.isFinite(radius)||radius<=0||!offsets.every(Number.isFinite))throw Error('RC33_HOOP_STATIONS');
  for(const [i,node] of [a,b].entries()){
   const below=model.members.filter(m=>m.id.startsWith('C')&&m.n2===node.id);
   const p=below.length===1?resolveSectionRecord(model,below[0].secId)?.params:null;
   const foot=below.length===1?nodes.get(below[0].n1):null;
   if(!(p?.B>0&&p.B===p.H&&foot?.x===node.x&&foot.y===node.y&&foot.z<node.z))throw Error('RC33_SUPPORT_FACE');
   const distance=x=>(i?length-x:x)-p.B/2000;
   const first=Math.min(...positions.map(distance).filter(x=>x>=0));
   const gap=offset=>Math.min(...positions.map(x=>Math.abs(distance(x+offset))))-radius;
   const hoop=gap(0),crossTie=Math.min(...offsets.map(gap));
   if(![first,hoop,crossTie].every(Number.isFinite))throw Error('RC33_FACE_DISTANCE');
   rows.push({member:beam.id,node:node.id,first,hoop,crossTie,projectionCrosses:Math.min(hoop,crossTie)<0});
  }
 }
 if(rows.length!==42)throw Error('RC33_BEAM_FACE_SCOPE');
 return rows;
}

export function contactLimit(run){
 const rows=run.footingReview.rows;
 const keys=new Set(rows.map(r=>r.comboId+'|'+r.entityId));
 if(keys.size!==126||keys.size!==rows.length)throw Error('RC33_CONTACT_SCOPE');
 for(const combo of run.comboIds)for(const f of run.footingReview.footings)
  if(!keys.has(combo+'|foundation:'+f.nodeId))throw Error('RC33_MISSING_CONTACT');
 if(!rows.every(r=>r.contact?.ok===true&&r.contact.contact==='full'&&Number.isFinite(r.contact.qmin)))return null;
 const min=Math.min(...rows.map(r=>r.contact.qmin));
 const governing=rows.filter(r=>Math.abs(r.contact.qmin-min)<1e-8)
  .map(r=>({comboId:r.comboId,node:r.entityId.slice('foundation:'.length)}));
 return {min,governing};
}

export function detailMargins(packet,study){
 const selected=packet.selected,direct=packet[selected],linear=study[selected];
 const model=createRc31Model(selected==='trial'?packet.proposed:packet.initial);
 if(frameHash(model)!==direct.sourceHash||linear.sourceHash!==direct.sourceHash)
  throw Error('RC33_DETAIL_SOURCE');
 const faces=beamFaceProjections(model);
 const contacts=pair=>({before:contactLimit(pair.before),selected:contactLimit(pair[selected])});
 return {faces,direct:contacts(packet),linear:contacts(study),designTransferAllowed:false};
}

export function marginNotes(margins){
 const pressure=x=>x?x.min.toFixed(3):'전면 접촉 미확인';
 const range=r=>pressure(r.before)+' → '+pressure(r.selected);
 const governing=[...new Set(margins.direct.selected?.governing.map(r=>r.comboId)??[])].join(', ');
 const crosses=margins.faces.filter(r=>r.projectionCrosses).length;
 const gap=axis=>{
  const faces=margins.faces.filter(f=>f.member.startsWith('B'+axis));
  if(!faces.length)throw Error('RC33_BEAM_ORIENTATION');
  return (1000*Math.min(...faces.map(f=>Math.min(f.hoop,f.crossTie)))).toFixed(3);
 };
 return [
  ['최소 모서리 접지압','초기 → 선택 · 2차 '+range(margins.direct)+' kPa · 1차 '+range(margins.linear)+' kPa'],
  ['기초 접촉 한계',(governing?'2차 지배 '+governing+' · ':'')+'전면 접촉 가정의 계산값이며 지반 안전율은 별도 확인'],
  ['보 양단 지점면 투영','후프·크로스타이 몸통 '+crosses+' / '+margins.faces.length+'곳 교차 · 투영 순거리 최솟값 X보 '+gap('X')+' mm, Y보 '+gap('Y')+' mm'],
  ['상세 적용 범위','하부 정사각 기둥에 직교하는 보 · 면 안팎 구분 없이 중심에서 면까지 거리 − 반지름 · 음수는 투영 겹침, 3차원 간섭 및 시공 오차 별도 확인']
 ];
}
