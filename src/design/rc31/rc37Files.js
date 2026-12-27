// Export only the fixed RC37 study. A worker result may have been cloned.
// No CSV grants approval, replaces an analysis or credits cross-tie shear.
import {stableHash} from '../../core/stableHash.js';
import {RC35_FRAMES} from './rc35Models.js';
import {scan35} from './rc35Intervals.js';
import {vector36} from './rc36Fields.js';
import {endMoment} from './rc34EndMoment.js';
import {J37,require37 as need} from './rc37Model.js';
import {checkRepeat37} from './rc37Joints.js';
import {blocked37,moment37} from './rc37Scope.js';

const {min,max,abs}=Math;
const finite=Number.isFinite;
const close=(a,b)=>need(finite(a)&&finite(b)&&abs(a-b)<=1e-8,'CSV_VALUE');
const methods=['direct','sway'];
const schedule='66d43811de7f9363814e73ae263130d7859a9bcca68e26eb11ea9a153e8ee8f6';
const limits={review:'설계·시공 미승인',design_transfer_allowed:false,fabrication_approved:false,
 source_rows_reclassified:0,engineering_qualification:'NOT_ESTABLISHED'};

// No formula prefixes, hidden controls, quotes, newlines or separators.
// Negative values are emitted only from finite numbers, never string input.
function cell(v){
 if(v===null)return '';
 if(typeof v==='boolean')return v?'TRUE':'FALSE';
 if(finite(v))return String(v);
 need(typeof v==='string'&&/^[A-Za-z0-9가-힣][A-Za-z0-9가-힣 ._:/·-]*$/u.test(v),'CSV_TEXT');
 return v;
}
function csv(rows,count,source){
 need(rows.length===count,'CSV_COUNT');
 const keys=Object.keys(rows[0]),header=[...keys,...Object.keys(source),...Object.keys(limits)];
 need(new Set(header).size===header.length,'CSV_HEADER');
 const tail=[...Object.values(source),...Object.values(limits)].map(cell).join(',');
 const lines=rows.map(row=>{
  need(Object.keys(row).length===keys.length,'CSV_ROW');
  return keys.map(k=>cell(row[k])).join(',')+','+tail;
 });
 return '\uFEFF'+header.join(',')+'\r\n'+lines.join('\r\n')+'\r\n';
}
const facesKey=t=>[t.member,t.axis,t.side,t.combo,t.offset].join('/');
const id=t=>[t.member,t.combo,t.offset].join('/');
const span=(z,t)=>min(z.end,t.end)-max(z.start,t.start);
const largest=zones=>zones.reduce((a,z)=>!a||z.amount>a.amount?z:a,null);
const hits=(a,b)=>a.zones.flatMap(z=>b.zones.filter(t=>t.axis===z.axis&&span(z,t)>0).map(t=>span(z,t)));
const tags=q=>({r35_sha256:q.original.source,j37_sha256:q.proposed.source,pair_id:q.identity});
function checkSource(q){
 const a=q?.original,b=q?.proposed;
 need(q?.schema==='rc37-scope-v1'&&a?.source===RC35_FRAMES.R35&&b?.source===J37&&
  [q,a,b].every(v=>Object.entries(blocked37).every(([k,x])=>v[k]===x))&&
  [a,b].every(v=>v.divisions===8&&v.roles.length===39&&v.lengths.waiverApplied===false&&
   v.lengths.bracingVerified===false&&v.lengths.storyDirections===600),'CSV_SOURCE');
 const computed=stableHash([a.source,b.source,a.roles,b.roles,a.divisions,
  a.direct.ledger.map(r=>[id(r),r.zones.map(z=>z.axis)]),q.change.direct.rows]);
 need(q.identity===computed,'CSV_IDENTITY');
}
function sample(x){
 if(x==null)return ['해당없음',null,null];
 const {capacityRatio:v,sectionStatus:s,sectionReason:why}=x;
 if(v===undefined&&s===undefined&&why===undefined)return ['강도 미실행',null,null];
 need(finite(v)&&v>=0,'CSV_STRENGTH');
 // Older ledgers retained a ratio without the minimum-strain decision.
 if(s===undefined&&why===undefined)return ['판정 미기록',null,null];
 need((s==='NG'||s==='OK'&&v<=1&&why===null)&&(why===null||typeof why==='string'),'CSV_STATUS');
 return [s,v,why];
}
function checkRow(r,roles,method){
 const role=roles.get(r.member),col=r.role==='COMPRESSION';
 need(r.method===method&&role?.role===r.role&&role.included&&
  (col||r.role==='RESTRAINING_BEAM')&&r.offset===0&&
  /^(?:(?:MAX|MIN)-[EW][XY]-[PN]|ULS-G[12])$/.test(r.combo)&&
  finite(r.P)&&(col?r.P>0:abs(r.P)<1e-7)&&finite(r.T)&&r.hi>r.lo,'CSV_MEMBER');
 close(r.lo,role.faces[0]);close(r.hi,r.length-role.faces[1]);
 let i=0;
 for(const axis of ['My','Mz']){
  const f=r.fields[axis];
  need(f.total.length===(col&&method==='direct'?9:2),'CSV_DIVISIONS');
  const a=scan35(r.length,f.first,f.total,f.w);
  for(const t of a.zones){
   const z=r.zones[i++],w=z?.witness;
   need(z?.axis===axis&&t.zero===z.zero&&z.overClear===(min(t.end,r.hi)>max(t.start,r.lo))&&
    w&&w.x>z.start&&w.x<z.end,'CSV_ZONE');
   for(const k of ['start','end','x','before','after','amount'])close(z[k],t[k]);
   const p=moment37(r,axis,w.x);
   need(p.exceeds&&abs(p.one)>p.tolerance,'CSV_WITNESS');
   close(p.one,w.first);close(p.two,w.second);close(p.extra,w.excess);
  }
 }
 const key=method==='direct'?'mesh':'amplified';
 const plane=axis=>({axis,first:r.fields[axis].first,[key]:r.fields[axis].total,udl:r.fields[axis].w});
 const vector=vector36(r.length,plane('My'),plane('Mz'),key);
 need(i===r.zones.length&&r.over===(i>0)&&r.clear===r.zones.some(z=>z.overClear)&&
  r.vector===(vector.length>0),'CSV_ZONE_COUNT');
}
function pairs(q,method){
 need(methods.includes(method),'CSV_METHOD');
 checkSource(q);
 const a=q.original[method].ledger,b=q.proposed[method].ledger,c=q.change[method].rows;
 const roles=v=>new Map(v.roles.map(t=>[t.member,t]));
 const left=roles(q.original),right=roles(q.proposed);
 const expected=method==='direct'?1184:620;
 need([a,b].every(rows=>rows.length===702&&new Set(rows.map(id)).size===702&&
  rows.reduce((s,r)=>s+r.zones.length,0)===expected)&&c.length===702,'CSV_COVERAGE');
 return a.map((r,i)=>{
  const t=b[i],change=c[i];
  need(id(r)===id(t)&&id(r)===change.key&&r.role===t.role&&r.length===t.length,'CSV_KEY');
  checkRow(r,left,method);checkRow(t,right,method);
  const overlap=hits(r,t),type=r.over?(t.over?(overlap.length?'overlap':'relocated'):'removed'):
   (t.over?'added':'clearBoth');
  need(change.type===type,'CSV_CHANGE');
  return {r,t,type,overlap};
 });
}
function keys(r){
 return {method:r.method,combo:r.combo,ecc_fraction:r.offset,member:r.member,role:r.role,length_m:r.length};
}
function side(r,other,prefix){
 const z=largest(r.zones),x=z&&moment37(other,z.axis,z.x);
 const a={over_14:r.over,clear_over_14:r.clear,vector_over_14:r.vector,zones:r.zones.length,
  compression_kn:r.P,torsion_knm:r.T,governing_axis:z?.axis??null,governing_m:z?.x??null,
  m1_knm:z?.before??null,m2_knm:z?.after??null,excess_knm:z?.amount??null,
  other_at_same_point_m1_knm:x?.one??null,other_at_same_point_m2_knm:x?.two??null,
  other_at_same_point_over_14:x?.exceeds??null};
 return Object.fromEntries(Object.entries(a).map(([k,v])=>[prefix+'_'+k,v]));
}

export function memberCsv37(q,method='direct'){
 const rows=pairs(q,method).map(({r,t,type,overlap})=>{
  const [status,ratio,reason]=sample(largest(t.zones));
  return {...keys(r),change:type,shared_intervals:overlap.length,
   shared_mm:1000*overlap.reduce((s,v)=>s+v,0),...side(r,t,'r35'),...side(t,r,'j37'),
   j37_governing_pm_status:status,j37_governing_pm_ratio:ratio,j37_governing_pm_reason:reason};
 });
 return csv(rows,702,tags(q));
}

export function zoneCsv37(q,method='direct'){
 const rows=[];
 for(const {r,t,type} of pairs(q,method))for(const [i,z]of t.zones.entries()){
  const w=z.witness,[status,ratio,reason]=sample(z),[ws,wr,why]=sample(w);
  const first=moment37(r,z.axis,z.x);
  const candidates=r.zones.map((v,index)=>({v,index,common:span(v,z)}))
   .filter(k=>k.v.axis===z.axis).sort((a,b)=>b.common-a.common);
  const ref=candidates[0],v=ref?.v;
  rows.push({...keys(t),member_change:type,zone:i+1,axis:z.axis,start_m:z.start,end_m:z.end,
   width_mm:1000*(z.end-z.start),clear_overlap:z.overClear,contains_first_zero:z.zero,
   max_excess_m:z.x,m1_knm:z.before,m2_knm:z.after,excess_knm:z.amount,
   pm_status:status,pm_ratio:ratio,pm_reason:reason,
   witness_m:w.x,witness_m1_knm:w.first,witness_m2_knm:w.second,witness_excess_knm:w.excess,
   witness_ratio:abs(w.second/w.first),witness_pm_status:ws,witness_pm_ratio:wr,witness_pm_reason:why,
   r35_nearest_zone:ref?ref.index+1:null,r35_start_m:v?.start??null,r35_end_m:v?.end??null,
   r35_overlap_mm:ref?1000*max(0,ref.common):null,r35_gap_mm:ref?1000*max(0,-ref.common):null,
   r35_same_x_m1_knm:first.one,r35_same_x_m2_knm:first.two,r35_same_x_over_14:first.exceeds});
 }
 return csv(rows,method==='direct'?1184:620,tags(q));
}

export function faceCsv37(q){
 checkSource(q);
 const rows=[];
 for(const method of methods){
  const a=q.original[method],b=q.proposed[method],after=new Map(b.rechecked.map(t=>[facesKey(t),t]));
  need(a.events.length===4&&a.all.faceOver===4&&new Set(a.events.map(facesKey)).size===4&&
   after.size===4&&b.rechecked.length===4&&!b.events.length&&b.all.faceOver===0,'CSV_FACES');
  for(const r of a.events){
   const t=after.get(facesKey(r));
   need(t&&r.exceeds===true&&t.exceeds===false&&r.x===t.x&&r.offset===0&&r.axis==='Mz'&&
    ['BY200','BY210','BY201','BY211'].includes(r.member)&&['i','j'].includes(r.side),'CSV_FACE_KEY');
   const rev=r.member.endsWith('1');
   need(r.combo===(rev?'K3_D1.2_WY-NEG0.5':'K3_D1.2_WY0.5')&&r.side===(rev?'j':'i'),'CSV_FACE_LOAD');
   close(r.x,rev?3.0625:.3375);
   for(const f of [r,t]){
    const d=endMoment(f.one,f.two,1.4);
    close(d.extra,f.extra);close(d.ratio,f.ratio);
    need(d.exceeds===f.exceeds&&d.signReversed===f.signReversed,'CSV_FACE_CHECK');
   }
   rows.push({method,combo:r.combo,ecc_fraction:r.offset,member:r.member,axis:r.axis,side:r.side,
    x_m:r.x,r35_m1_knm:r.one,r35_m2_knm:r.two,r35_ratio:r.ratio,r35_excess_knm:r.extra,
    r35_over_14:r.exceeds,j37_m1_knm:t.one,j37_m2_knm:t.two,j37_ratio:t.ratio,
    j37_excess_knm:t.extra,j37_over_14:t.exceeds,j37_sign_reversal:t.signReversed});
  }
 }
 return csv(rows,8,tags(q));
}

// Reconnect the worker's cloned, per-level positions to the declared
// schedule. At a transition the governing spacing includes the next zone.
function direction(d,row,phase,axis,z,required){
 const g=row.directions.find(v=>v.axis===axis),paths=phase.paths.filter(p=>p.axis===axis);
 need(g&&paths.length===3&&g.detail==='OK','CSV_DIRECTION');
 close(g.requiredMm2,row.requiredMm2);close(g.providedMm2,633.5);
 const i=axis==='X'?0:3;
 for(const [j,path]of paths.entries()){
  const k=i+j,first=d.firstSides[k];
  need(path.mark==='CT'+(k+1)&&path.barPair===d.pairs[k]&&path.offsetMm===d.offsetsMm[k]&&
   path.hookAtFirst===(phase.phase?90:135)&&path.hookAtSecond===(phase.phase?135:90)&&
   path.side===(phase.phase?(first==='left'?'right':'left'):first),'CSV_HOOK');
 }
 const p=paths[0],data={required_mm2:required,provided_mm2:g.providedMm2,
  ratio:required/g.providedMm2,outer_only:required>2*126.7?'NG':'OK',
  ct_pairs:paths.map(t=>t.mark+'_'+t.barPair).join('/'),ct_offset_mm:p.offsetMm,
  ct_z_mm:z+p.offsetMm,ct_side:p.side,first_hook_deg:p.hookAtFirst,second_hook_deg:p.hookAtSecond};
 return Object.fromEntries(Object.entries(data).map(([k,v])=>[axis.toLowerCase()+'_'+k,v]));
}

export function jointCsv37(detail){
 const {declaration:d,summary:s,columns,panels,proof,joins}=detail;
 need(detail.schema==='rc37-joint-schedule-v1'&&detail.source===J37&&detail.originalFrame===false&&
  detail.status==='REVIEW_REQUIRED'&&detail.creditedShearLegs===0&&!detail.materialTestsVerified&&
  !detail.fieldFixityVerified&&detail.designTransferAllowed===false&&detail.fabricationApproved===false&&
  detail.appliedToModel===false&&detail.schedule===schedule&&stableHash(d)===schedule&&d.frame===J37&&
  columns.length===18&&panels.length===18&&joins.length===30&&s.levels===1010&&
  s.panelLevels===216&&s.checkedIntervals===1004&&s.alternateEndsChecked===6024,'CSV_SCHEDULE');
 const x=s.crossings;
 need(x?.screen?.status==='NG'&&x.screen.compactionWaiver===false&&x.screen.panelsBelow===18,'CSV_CONCRETE');
 close(x.screen.thresholdMm,d.aggregateMm*4/3);
 close(x.sameLevelMm,d.offsetsMm[0]-d.offsetsMm[3]-12.7);
 const zones=new Map([...columns,...panels].map(v=>[v.id,v]));
 const links=new Map(joins.map(v=>[v.lower+'/'+v.upper,v]));
 const rows=[];
 for(const [key,start,stations] of d.layout){
  const row=zones.get(key);
  need(row&&zones.delete(key)&&row.firstPhase===start&&row.count===stations.length&&
   row.locations.length===row.count&&row.positionsMm.length===row.count&&row.directions.length===2&&
   key===(row.inside?'N':'C')+row.floor+row.grid,'CSV_LAYOUT');
  close(row.endMm-row.baseMm,row.lengthMm);
  const height=[0,3600,6600,9600][row.floor],panel=[0,810,835,840][row.floor];
  const lower=[0,0,4005,7017.5][row.floor];
  close(row.baseMm,row.inside?height-panel/2:lower);
  close(row.endMm,row.inside?height+panel/2:height-panel/2);
  for(const [i,l]of row.locations.entries()){
   const base=row.floor===1&&!row.inside?0:row.baseMm;
   const phase=proof.phases[l.phase],z=base+l.zMm;
   need(l.level===i+1&&l.phase===(start+i)%2&&phase?.phase===l.phase&&
    Math.round(l.zMm*1e6)===stations[i]&&l.zMm>0&&l.zMm<row.lengthMm,'CSV_POSITION');
   close(l.zMm,row.positionsMm[i]);
   const pitch=max(l.belowMm??0,l.aboveMm??0);
   close(l.governingMm,pitch);
   const required=pitch*582.3*40/500*max(.3*((675/595)**2-1),.09);
   close(l.requiredMm2,required);close(row.requiredMm2,required*row.pitchMm/pitch);
   const prev=rows.at(-1),next=prev?.grid==='G'+row.grid;
   const change=next&&prev.zone!==row.id;
   if(next){
    close(l.belowMm,z-prev.z_mm);close(prev.above_mm,l.belowMm);
    checkRepeat37(proof.phases[prev.phase],phase,l.belowMm);
    if(change){
     const id=prev.zone+'/'+row.id,link=links.get(id);
     need(link&&links.delete(id)&&link.lowPhase===prev.phase&&link.highPhase===l.phase,'CSV_JOIN');
     close(link.pitchMm,l.belowMm);close(link.ctPitchMm,l.belowMm);
    }
   }else need(l.belowMm===null&&l.phase===0&&(!prev||prev.above_mm===null),'CSV_STACK');
   rows.push({grid:'G'+row.grid,floor:row.floor,zone:row.id,kind:row.inside?'접합부':'기둥',level:l.level,
    phase:l.phase,alternate_below:next?true:null,interface_below:change,base_mm:base,
    local_z_mm:l.zMm,z_mm:z,below_mm:l.belowMm,above_mm:l.aboveMm,governing_mm:pitch,
    ...direction(d,row,phase,'X',z,required),...direction(d,row,phase,'Y',z,required),
    orthogonal_same_mm:x.sameLevelMm,orthogonal_below_mm:l.belowMm==null?null:l.belowMm-31.2-12.7,
    individual_bar_limit_mm:x.screen.thresholdMm,individual_ct_screen:x.screen.status,
    compaction_waiver:x.screen.compactionWaiver,ct_shear_credit_kn:0,placement:'시공성 미확인'});
  }
 }
 need(!zones.size&&!links.size&&rows.at(-1).above_mm===null&&
  rows.filter(t=>t.kind==='접합부').length===216&&rows.filter(t=>t.alternate_below).length===1004,
  'CSV_STACK_COUNT');
 return csv(rows,1010,{j37_sha256:detail.source,schedule_sha256:detail.schedule});
}
