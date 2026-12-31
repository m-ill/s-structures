// Assignment stays with the individual panel, never the shared schedule.
// Recompute the design pressures on every run. Require the original detail,
// span directions and supports to match before reusing a saved bar layout.
const labels={barX:'주근',barY:'직교근',barXBottom:'주 하부',barYBottom:'직교 하부',
 barTop:'상부',barBottom:'하부',extraTop:'상부 추가',extraBottom:'하부 추가',baseBar:'기본근',
 distribution:'배력근',detailing:'연결근',extraDetailing:'추가근',extraShear:'전단근'};
function same(x,y){
 return x===y||!!(x&&y&&typeof x==='object'&&typeof y==='object'&&
  Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>Object.hasOwn(y,k)&&same(x[k],y[k])));
}
function geometry(row){
 const a=row.actions,round=v=>Number.isFinite(v)?Math.round(v*1e6)/1e6:null;
 return {level:row.level,mark:row.mark,depth:row.depth,angle:row.angle,axis:row.axis,direction:row.direction,
  support:row.support,area:round(row.area),spanM:round(a.spanM),widthMm:round(a.supportMm),transM:round(a.transSpanM),
  transWidthMm:round(a.transSupportMm),paths:(row.paths??[]).filter(x=>x.spanM>0).map(x=>x.id).sort()};
}
function readable(changes,side){
 return changes.map(c=>{
  const v=c[side],prefix=labels[c.key]+' ';
  if(!v)return prefix+'별도 표기 없음';
  if(v.spacingMm)return prefix+(v.legs?v.legs+'-':'')+'D'+v.bar+(v.alternateBar?'/D'+v.alternateBar:'')+'@'+v.spacingMm;
  return prefix+['development','lap'].map((k,i)=>v[k]?(i?'이음 ':'정착 ')+v[k]+' mm':'').filter(Boolean).join(' ');
 }).join(' · ');
}
function supported(r){
 const lines=(r.paths??[]).filter(x=>x.spanM>0);
 return lines.every(x=>typeof x.id==='string'&&x.id.trim()&&Number.isFinite(x.area)&&x.area>0)&& !r.ground&&!r.stair&&!r.supportStrip&&!r.oneWayScreen&&!(r.openArea>1e-6||r.crossArea>1e-6)&&
  r.actions?.supportMm>0&&(r.clearTransM===undefined||r.actions.transSupportMm>0)&&
  !/hold|conflict/i.test(r.confidence)&&new Set(lines.map(x=>x.id)).size>=2;
}
export function savedBars(row,q,record){
 if(!record||!supported(row)||record.detail!==q.id||!same(geometry(row),record.geometry)||
  !Array.isArray(record.changes)||!record.changes.length)return;
 const patch={};
 for(const c of record.changes){
  if(!Object.hasOwn(labels,c?.key)||Object.hasOwn(patch,c.key)||!same(q[c.key]??null,c.from)||!c.to)return;
  patch[c.key]=c.to;
 }
 return {...patch,rationale:record.reason};
}

export function commitPanels(g,original,reviewed){
 const saved=new Map(Object.entries(g.panelDesign??{})),edits=[],skipped=[];
 const seen=new Set(),duplicates=new Set();
 for(const r of reviewed){if(seen.has(r.id))duplicates.add(r.id);seen.add(r.id);}
 for(const [i,r] of reviewed.entries()){
  const {id,detail}=r,old=original[i];
  if(saved.has(id))continue;
  const failure=old.status==='NG',fill=old.fillSensitivity?.status==='NG',strand=old.strandSensitivity?.status==='NG';
  if(!failure&&!fill&&!strand)continue;
  const stub={id,kind:'panel',detail};
  let reason;
  if(!r.candidate)reason='해당 형식의 배근 후보 없음';
  else if(duplicates.has(id)||!supported(r))reason='패널 식별·지점·단변 방향 확인 필요';
  else if(!r.changes.every(c=>Object.hasOwn(labels,c.key)))reason='재료·강성 또는 자중이 달라지는 변경';
  else if([r,r.sensitivity,r.fillSensitivity,r.strandSensitivity].some(v=>v&&v.status!=='OK'&&v.status!=='REVIEW'))reason='후보의 부족·미검토 또는 민감도 검토 잔존';
  if(reason){skipped.push({...stub,reason});continue;}
  const from=readable(r.changes,'from'),to=readable(r.changes,'to');
  reason=r.rationale||(failure?'원안 부족 항목 보완':fill?'채움 하중 민감도 보완':'강연선 위치 민감도 보완');
  saved.set(id,{detail,geometry:geometry(r),changes:r.changes,reason});
  edits.push({...stub,from,to,reason});
 }
 return {input:structuredClone({...g,panelDesign:Object.fromEntries(saved)}),edits,skipped};
}
