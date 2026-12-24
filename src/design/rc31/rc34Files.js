import {offsetRows} from './rc34OffsetStability.js';
import {rc31Csv} from './workflow.js';

function csv(rows){
 const fields=Object.keys(rows[0]);
 const encode=v=>'"'+String(v??'').replaceAll('"','""')+'"';
 return '\uFEFF'+[fields,...rows.map(r=>fields.map(k=>r[k]))].map(r=>r.map(encode).join(',')).join('\r\n')+'\r\n';
}

export const detailLabels=[
 '상세 후보 모델','상세 후보 검토 원본 · 대용량 JSON','후보 2차 검토표 CSV','후보 1차 검토표 CSV',
 'NG별 KDS 확대·보 검산 CSV','기둥 양축 계산 CSV','지진 편심·안정계수 CSV','횡철근 제안 일람 CSV',
 '횡철근 형상·좌표 JSON','내진전단·접합부 CSV','기초 126개 검산 CSV','기초 지반 검토 요청 JSON','미검토별 보완 근거 CSV',
 '2차 초과 위치별 동시 단면력 CSV','재분배 부재력 JSON','기둥 변형·균열 CSV','횡구속 판정과 단부 예외 CSV',
 '골조 에너지 검산 CSV','OpenSees 대조 기록 JSON','후보 지점별 검토 CSV','허용응력용 기초 접촉 비교 CSV','직사각형 기초 대안 JSON','편심 16조합 골조 확대 CSV'
];

function audit(detail){
 const transfer=new Map([...detail.transfer.rows,...detail.transfer.columns].map(r=>[r.comboId+'|'+r.memberId,r]));
 const index=new Map(detail.comparison.originalLedger.map(r=>[r.comboId+'|'+r.memberId,r]));
 return detail.magnification.rows.map(r=>{
  const p=index.get(r.comboId+'|'+r.memberId),t=transfer.get(r.comboId+'|'+r.memberId);
  return {combo:r.comboId,member:r.memberId,role:r.role,previous_direct:p.directStatus,direct:r.directStatus,
   previous_intervals:p.zones,intervals:r.zones,previous_methods_met:p.met,methods_met:r.met,
   prior_span_clear:p.clearSpanScreen,clear_m:r.clear,limit_4h_m:r.limit,clear_span:r.clearSpanScreen,
   section_ratio:r.sectionCheck?.maxRatio,vy_kN:r.Vy,vz_kN:r.Vz,torque_kNm:r.T,
   shear_y:r.checks?.[0].ratio,shear_z:r.checks?.[1].ratio,
   full_increment_sensitivity:r.fullIncrement?.met,full_increment_reason:r.fullIncrement?.checks.find(c=>c.reason)?.reason,
   redistributed_section:t.sectionRatio,redistributed_shear_y:t.shearY,redistributed_shear_z:t.shearZ,
   redistributed_torsion:t.torsionRatio,redistributed_met:t.met,matched_record:detail.external.matched,design_transfer:false};
 });
}
function columns(rows){
 return rows.filter(r=>r.role==='column').flatMap(r=>['My','Mz'].map(axis=>{
  const a=r.axes[axis];
  return {combo:r.comboId,member:r.memberId,axis,Pu_kN:r.sectionCheck?-r.sectionCheck.N:null,
   m_i_kNm:a.a,m_j_kNm:a.b,EI_kNm2:a.EI,Pc_kN:a.Pc,M1_kNm:a.M1,M2_kNm:a.M2,
   Mmin_kNm:a.minimum,minimum_governs:a.minimumGoverns,Cm:a.Cm,denominator:a.denominator,
   delta:a.delta,Mc_kNm:a.Mc,Mc_over_raw:a.rawRatio,over_raw_limit:a.aboveRawLimit,
   local_magnifier:a.status,method_review:true};
 }));
}
function schedule(rows){
 return rows.map(r=>({group:r.kind,id:r.id,shape:r.shapeId,axis_start_m:r.start,axis_end_m:r.end,
  first_m:r.first,last_m:r.last,count:r.count,pitch_mm:1000*r.spacing,hoops_before:r.original.levels,
  hoops_proposed:r.proposed.levels,cross_ties:r.proposed.ties,nominal_m:r.proposed.length,
  nominal_kg:r.proposed.mass,alternating_ends:'135/90',geometry:r.status,fabrication_approved:false}));
}
function jointRows(j){
 const row=(type,member,axis,cases,combo,ratio,status)=>({type,member,axis,cases,combo,ratio,status,method_review:true});
 return [...j.members.map(m=>row('shear',m.member,m.axis,m.cases,m.governing.combo,m.ratio,m.status)),
  ...j.joints.flatMap(p=>['panel','relation'].map(k=>row(k,p.node,p.axis,p.cases,p[k].combo,p[k].ratio,p.status)))];
}

function serviceRows(study){
 return study.rows.flatMap(r=>['direct','linear'].map(mode=>{
  const v=r[mode];
  return {member:r.memberId,combo:r.comboId,mode,chord_bound_mm:v.chord.boundMm,delta_mm:v.increment.boundMm,
   axial_mm:v.shorteningMm,source_mm:v.sourceDemandMm,source_error_mm:v.deltaMm,drift_mm:v.swayMm,
   sustained:r.sustained,crack_case:r.crackComboId,crack_bound_mm:v.crack?.widthBoundMm,
   elastic_tension_MPa:v.crack?.maxElasticCornerMPa,review:true,design_transfer:false};
 }));
}
export function detailFiles(v,book){
 if(!v)return [];
 if(v.sourceHash!==v.direct.sourceHash||v.sourceHash!==v.linear.sourceHash||v.selected!==false||
    v.designTransferAllowed!==false||v.summary.direct.NG!==v.direct.summary.counts.NG)
  throw Error('RC34_EXPORT_SOURCE');
 return [
  ['detail-book.json',()=>JSON.stringify(book(v.proposed,v.sourceHash,v.version))],
  ['detail-review.json',()=>JSON.stringify(v)],
  ['detail-direct.csv',()=>rc31Csv(v.direct)],['detail-linear.csv',()=>rc31Csv(v.linear)],
  ['detail-actions.csv',()=>csv(audit(v))],['detail-columns.csv',()=>csv(columns(v.magnification.rows))],
  ['detail-earthquake.csv',()=>csv(v.seismic.rows)],
  ['detail-ties.csv',()=>csv(schedule(v.details.candidate.schedule))],
  ['detail-shapes.json',()=>JSON.stringify(v.details)],
  ['detail-joints.csv',()=>csv(jointRows(v.joints))],
  ['detail-bases.csv',()=>csv(v.base.rows.map(r=>({
   combo:r.comboId,foundation:r.entityId,purpose:r.purpose,N_kN:r.N,Mx_kNm:r.mx,My_kNm:r.my,
   qMin_kPa:r.qMin,qMax_kPa:r.qMax,edge_kNm:r.edgeMoment,gap_mm:r.minGapMm,
   punching:r.punching?.ratio,interaction:r.punching?.interaction,transfer:r.transfer?.ratio,
   sliding:r.service?.slidingBound,source_aggregate:r.aggregate,ground_approved:false})))],
  ['detail-ground.json',()=>JSON.stringify(v.direct.footingReview,null,2)],
  ['detail-open.csv',()=>csv(v.ledger.rows.map(r=>({...r,missing:r.missing.join('|')})))],
  ['detail-cuts.csv',()=>csv(['trial','detail'].flatMap(stage=>v.cuts[stage].rows.map(r=>({stage,...r}))))],
  ['detail-redistribution.json',()=>JSON.stringify(v.transfer)],
  ['detail-service.csv',()=>csv(serviceRows(v.service))],
  ['detail-restraint.csv',()=>csv(v.restraint.rows.map(r=>({...r,exceptions:JSON.stringify(r.exceptions)})))],
  ['detail-energy.csv',()=>csv(v.energy.rows.flatMap(r=>['direct','linear'].map(mode=>({combo:r.comboId,mode,...r[mode]}))))],
  ['detail-opensees.json',()=>JSON.stringify(v.external,null,2)],
  ['detail-contact.csv',()=>csv(v.base.rows.map(r=>({
   combo:r.comboId,foundation:r.entityId,simultaneous_mm:r.contactLimit.perAxisMm,radial_mm:r.contactLimit.radiusMm,
   one_axis_mm:r.contactLimit.oneAxisMm,range_x_mm:r.contactLimit.xRangeMm.join('|'),
   range_y_mm:r.contactLimit.yRangeMm.join('|'),field_tolerance_approved:false}))) ],
  ['detail-bearing.csv',()=>csv(v.pressure.rows.map(({planeKPa,...r},i)=>{
   const w=v.option.service[i];
   return {...r,pressure0:planeKPa[0],gradientX:planeKPa[1],gradientY:planeKPa[2],
    option_B_mm:v.option.summary.widthMm,option_N:w.N,option_min_kPa:w.qMinKPa,
    option_max_kPa:w.qMaxKPa,option_partial:w.partial,soil_approved:false};
  }))],
  ['detail-base-option.json',()=>JSON.stringify(v.option)],
  ['detail-offsets.csv',()=>csv(offsetRows(v.baseSeismic))]
 ];
}
