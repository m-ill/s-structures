import {stableHash} from '../../core/stableHash.js';
import {blocked37,moment37} from './rc37Scope.js';
import {beamPaths38} from './rc38Beams.js';
import {cage38,columns38} from './rc38Paths.js';
import {C38,footingLevels38,need38 as need} from './rc38Model.js';
import {read38} from './rc38Packet.js';
import {methods38} from './rc38Review.js';
import {geometry38,trace38} from './rc38Summary.js';

export function match38(name,value){
 need(stableHash(read38()[name])===stableHash(value),'MISMATCH_'+name);
}
function csv(rows){
 const cell=v=>{
  if(typeof v==='number'){
   need(Number.isFinite(v),'CSV_NUMBER');
   return String(v);
  }
  const s=String(v??'');
  need(!/^[\s]*[=+@-]/.test(s),'CSV_TEXT');
  return '"'+s.replaceAll('"','""')+'"';
 };
 return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
}

export function ledger38(s,kind='pairs',basicOnly=false){
 match38('scope',trace38(s));
 const rows=methods38.flatMap(k=>s.rows[k].filter(r=>!basicOnly||r.isBase));
 need(rows.length===(basicOnly?1404:7800)&&['pairs','zones','cuts'].includes(kind),'EXPORT_MODE');
 const header=['method','member','combo','eccentricity','nominal','change_vs_J37'];
 const fields=r=>[r.method,r.member,r.combo,r.offset,Number(r.isBase),r.change];
 if(kind==='pairs')return csv([[...header,'J37_over','C38_over','J37_clear_span_over','C38_clear_span_over',
  'J37_intervals','C38_intervals','C38_length_m','face_i_m','face_j_m','C38_compression_kN','C38_T_kNm','status'],
  ...rows.map(r=>[...fields(r),+r.previous.over,+r.over,+r.previous.clear,+r.clear,r.previous.zones.length,
   r.zones.length,r.length,r.lo,r.hi,r.P,r.T,'REVIEW_REQUIRED'])]);
 if(kind==='cuts')return csv([[...header,'model','axis','location','x_m','first_kNm','total_kNm','difference_kNm','over'],
  ...rows.flatMap(r=>[r.previous,r].flatMap((a,i)=>['My','Mz'].flatMap(axis=>
   [0,a.lo,a.hi,a.length].map((x,n)=>{
    const t=moment37(a,axis,x);
    return [...fields(r),i?'C38':'J37',axis,['i','face-i','face-j','j'][n],x,t.one,t.two,t.extra,+t.exceeds];
   }))))]);
 return csv([[...header,'model','axis','start_m','end_m','has_clear_span','peak_m','first_kNm','total_kNm','excess_kNm',
  'finite_m','finite_first_kNm','finite_total_kNm','finite_excess_kNm'],
  ...rows.flatMap(r=>[r.previous,r].flatMap((a,i)=>a.zones.map(z=>[
   ...fields(r),i?'C38':'J37',z.axis,z.start,z.end,+z.overClear,z.x,z.before,z.after,z.amount,
   z.witness?.x,z.witness?.first,z.witness?.second,z.witness?.excess])))]);
}

function shape(path){
 return {diameter:path.diameter,centerline:path.centerlineLength,
  primitives:path.primitives.map(p=>p.kind==='line'?{kind:p.kind,start:p.start,end:p.end}:
   {kind:p.kind,center:p.center,radius:p.radius,u:p.u,v:p.v,sweep:p.sweep})};
}
// Coordinates are useful for independent inspection. No ProductBook,
// stock order, design-input command or qualified fabrication export.
export function coordinates38(detail){
 match38('geometry',geometry38(detail));
 const {joints:j,base}=detail,g=cage38();
 const beams=j.beams.map(({ids,axis,floor,n,s,first,last,phase})=>{
  const {hoops,ties,bars,B,H}=beamPaths38(floor,axis);
  const phases=hoops.map((p,i)=>({outer:shape(p),ties:ties[i].map(shape)}));
  const stations=Object.fromEntries(ids.map(id=>[id,Array.from({length:n},(_,i)=>({
   outer:first+i*s,ties:last+i*s,phase:(i+phase[id])%2}))]));
  return {ids,axis,floor,B,H,bars,phases,stations};
 });
 return {schema:'rc38-coordinates-review-v1',source:C38,schedule:j.schedule,
  status:'REVIEW_REQUIRED',...blocked37,units:['mm','mm2','rad'],origin:{
   column:'[height, X, Y] about each column axis. Shaft levels above base. Footing depths below z=0.',
   panel:'H, X and Y are layer heights above soffit of X beam. H denotes the six hoop reference planes.',
   beam:'[station, y upward, z transverse] about section centre. Stations from i-face. Phases indexed from zero.',
   arc:'center + radius*(u*cos(t) + v*sin(t)), t from 0 to sweep',
   caveat:'SYNTHETIC. Straight anchorage only. No released construction detail.'},
  columnBars:columns38(g),columnHoops:g.hoops.map(shape),columns:j.columns,
  panels:j.panels,interfaces:j.interfaces,beams,footingLevels:footingLevels38,base};
}
