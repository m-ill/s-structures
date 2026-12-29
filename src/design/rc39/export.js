import {C39,need} from './model.js';
import {cage39,cagePaths39,cageStations39} from './cage.js';
import {jointBeams39,beamPaths39} from './anchor.js';
import {blocked37} from '../rc31/rc37Scope.js';

function encode(row){
 return row.map(x=>{
  if(typeof x==='number'){need(Number.isFinite(x),'CSV');return String(x);}
  const v=String(x??'');
  return '"'+(/^[\s]*[=+@-]/.test(v)?"'":'')+v.replaceAll('"','""')+'"';
 }).join(',');
}

export function csv39(rows,route,zones=false){
 need(rows.length>0&&['direct','sway'].includes(route),'EXPORT');
 const data=[['C39 SHA256','해석','부재','조합','편심 %','기본','변화',...(zones?
  ['입력','축','시작 m','끝 m','지배 m','1차 kNm','전체 kNm','초과 kNm','순경간','내부점 m','1차 kNm','전체 kNm','단면비','단면 상태']:
  ['C38 구간 수','C39 구간 수','순경간 내','공통 축과 위치']),'설계 전송']];
 for(const t of rows){
  const base=[C39,route,t.member,t.combo,100*t.offset,t.base,t.type];
  if(!zones)data.push([...base,t.before.length,t.zones.length,t.clear,t.overlap,false]);
  else for(const [key,regions]of [['C38',t.before],['C39',t.zones]])for(const z of regions){
   const w=z.witness;
   data.push([...base,key,z.axis,z.start,z.end,z.x,z.before,z.after,z.amount,z.overClear,
    w?.x,w?.first,w?.second,w?.capacityRatio,w?.sectionStatus??'NOT_CHECKED',false]);
  }
 }
 return '\ufeff'+data.map(encode).join('\r\n')+'\r\n';
}

export function coordinates39(d){
 need(d.source===C39&&d.designTransferAllowed===false,'EXPORT');
 const g=cage39(),paths=list=>list.map(t=>({
  axis:t.axis,kind:t.kind??t.role,side:t.side,diameter:t.diameter,index:t.index,
  geometry:t.primitives.map(p=>p.kind==='line'?{kind:p.kind,start:p.start,end:p.end}:p)
 }));
 return {source:C39,schema:'rc39-geometry-review-v1',...blocked37,status:'REVIEW_REQUIRED',
  note:'검산용 기준 좌표. 실측·제작·가공 지시 전송 금지.',units:'mm except mat (m)',
  columns:g.columns,columnStationLevels:cageStations39(),
  tolerance:d.cage.tolerance,beamInspection:d.anchors.beam.inspection,
  denseAlternative:{applied:false,qualified:false,designTransferAllowed:false,levels:cageStations39(true)},panelAxes:['height','X','Y'],
  templates:[false,true].map(reverse=>({reverse,paths:paths(cagePaths39(reverse))})),
  joints:d.cage.panels.map(({floor,nx,ny})=>({node:'N'+floor+nx+ny,
   beams:paths(jointBeams39(g.width,g.cover,nx,ny,floor))})),
  spans:d.dimensions.flatMap((dim,i)=>['X','Y'].map((axis,k)=>{
   const z=beamPaths39(axis,900,dim[2*k],dim[2*k+1],i+1);
   return {floor:i+1,axis,schedule:z.schedule,bars:z.bars,hoops:paths(z.hoops),ties:z.ties.map(paths)};
  })),mat:d.mat.geometry};
}
