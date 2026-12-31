import {stableHash} from '../../core/stableHash.js';

// Original worksheet properties stay separate from editable project inputs.
// Only fields with an explicit consumer in the action/section kernels are
// exposed here. Replacing the fabrication schedule requires opening a
// new source with the corresponding layout dimensions.
const positive=n=>Number.isFinite(n)&&n>0;
const pct=n=>positive(n)&&n<100;
const nonnegative=n=>Number.isFinite(n)&&n>=0;
const density=['단위중량','kN/m³',positive];
const tension={
  strandCoverMm:['하부 강연선 중심','mm',positive],
  jackingPct:['긴장률','%',pct],
  initialLossPct:['초기 손실','%',nonnegative],
  additionalLossPct:['추가 손실','%',nonnegative]
};
const footing={
  depth:['기초 두께','mm',positive],cover:['피복','mm',positive],
  allowCompression:['허용 압축','kN/본',positive],allowTension:['허용 인발','kN/본',nonnegative],
  unitWeight:density
};
const families={
  beams:['PC 보',{unitWeight:density,topCenterMm:['상부근 중심','mm',positive],...tension}],
  columns:['PC 기둥',{unitWeight:density,centerMm:['주근 중심','mm',positive]}],
  slabs:['중공판',{unitWeight:density,pcArea:['제품 순단면적','mm²',positive],pcI:['제품 단면2차모멘트','mm⁴',positive],
    pcY:['단면 도심','mm',positive],...tension}],
  caps:['PHC 독립기초',{...footing,firstLayer:['최하단 배근 방향','축',a=>a==='x'||a==='y']}],
  mats:['매트',{...footing,axialStiffnessKNm:['본당 축강성','kN/m',positive]}],
  walls:['벽 하부 기초',footing]
};
const pcKeys=['beams','columns','slabs'];
const optional=k=>k==='axialStiffnessKNm'||k==='firstLayer';
function list(g,key){
  return (pcKeys.includes(key)?g.precast:g.piles)[key];
}
export function details(g) {
  return Object.entries(families).flatMap(([key,[title]])=>list(g,key).map((r,index)=>({
    key,title,index,id:r.id,mark:r.mark,item:r.spec??r
  })));
}
export function detailFields({item,key}) {
  return Object.entries(families[key][1]).filter(([k])=>Number.isFinite(item[k])||optional(k))
    .map(([code,[label,unit,check]])=>({code,label,unit,check,value:item[code]??null}));
}
export function edits(g) {
  const out=[];
  for (const d of details(g)) for (const f of detailFields(d)) {
    const before=d.item.originalInputs?.[f.code];
    if(before!==undefined&&before!==f.value)out.push({...d,...f,before});
  }
  return out;
}

const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const historyError=()=>{throw Error('최초 입력 이력을 직접 변경할 수 없습니다.');};
function checkSection(key,q) {
  for(const [k,[name,,valid]] of Object.entries(families[key][1]))
    if(Object.hasOwn(q,k)&&!valid(q[k])&&!(k==='axialStiffnessKNm'&&q[k]===null))throw Error(name+' 범위 확인');
  const height=q.depthMm??q.depth;
  if(2*(q.centerMm??q.cover??0)>=Math.min(q.widthMm??q.width??height,height)||
     (q.strandCoverMm??0)>=(q.pcDepthMm??height)||(q.topCenterMm??0)>=height||
     (q.initialLossPct??0)+(q.additionalLossPct??0)>=100)
    throw Error('피복·철근 중심거리 또는 손실률 확인');
  if(key==='slabs'){
    const {pcDepthMm:h,widthMm:b,pcArea:a,pcY:y,pcI:i}=q;
    // A horizontal slice cannot exceed b. The centroid needs at least
    // a/(2b) room on each side, and the section fits inside the gross box.
    if(![h,b,a,y,i].every(positive)||y>=h||a>2*b*Math.min(y,h-y)||
      i>b*h**3/12||i>a*y*(h-y)||i<a**3/(12*b*b))throw Error('중공판 단면 성질과 외곽 치수 확인');
  }
}
function setValue(q,k,v) {
  if(optional(k)&&v===null)delete q[k];
  else q[k]=v;
}
// A newly opened file supplies its own baseline. Check that the recorded
// values can actually be restored, without claiming to verify provenance.
function original(key,item) {
  const h=item.originalInputs;
  if(h===undefined)return item;
  if(!record(h)||!Object.keys(h).length)historyError();
  const q={...item},fields=detailFields({key,item});
  for(const [k,v] of Object.entries(h)){
    const f=fields.find(x=>x.code===k);
    if(!f||f.value===v)historyError();
    setValue(q,k,v);
  }
  delete q.originalInputs;
  checkSection(key,item);
  checkSection(key,q);
  return q;
}
export function validateDetailHistory(g){
  for(const {key,item,index} of details(g)){
    const row=list(g,key)[index];
    if(key==='caps'&&Object.hasOwn(item,'firstLayer')&&!['x','y'].includes(item.firstLayer))
      throw Error('파일캡 최하단 배근 방향은 X 또는 Y를 지정하세요.');
    if(key==='caps'&&item.layerNote!==undefined&&(typeof item.layerNote!=='string'||item.layerNote.length>100))
      throw Error('파일캡 적층 근거는 100자 이내로 입력하세요.');
    if(row!==item&&(pcKeys.includes(key)||Object.hasOwn(row,'originalInputs')))historyError();
    original(key,item);
  }
}
function changed(d,changes) {
  const fields=detailFields(d),q={...d.item},history={...d.item.originalInputs};
  original(d.key,d.item);
  for(const [k,v] of Object.entries(changes)){
    const f=fields.find(x=>x.code===k);
    if(!f)throw Error('변경 항목 확인');
    if(v===f.value)continue;
    if(!Object.hasOwn(history,k))history[k]=f.value;
    setValue(q,k,v);
    if(v===history[k])delete history[k];
  }
  checkSection(d.key,q);
  if(Object.keys(history).length)q.originalInputs=history;
  else delete q.originalInputs;
  return q;
}
export function applyDetail(g,index,changes) {
  const d=details(g)[index];
  if(!d)throw Error('상세 위치 확인');
  const q=changed(d,changes),items=list(g,d.key),o=items[d.index];
  items[d.index]=o.spec?{...o,spec:q}:q;
}
export function originalPrecast(catalog){
  const out={...catalog};
  for(const k of pcKeys)out[k]=catalog[k].map(q=>original(k,q));
  return out;
}

const replacement=()=>{throw Error('원표·일람 또는 상세 ID 변경은 새 원본을 파일 열기로 불러오세요.');};
function referenceData(g) {
  const {rc,piles,precast,plates,walls}=g;
  return [rc.beamCases,rc.columnCases,precast.connections,
    plates.slabs.map(({candidate,...q})=>q),piles.references,piles.matTables,piles.ground?.table,walls.references];
}
// Only edit the newly parsed JSON. Match records by family and ID so
// reordering cannot move the audit trail onto another product or support.
export function reconcileDetails(before,next) {
  if(!next?.precast||!next.piles||!next.plates||!next.rc||!next.walls)replacement();
  if(stableHash(referenceData(before))!==stableHash(referenceData(next)))replacement();
  const id=d=>d.key+'/'+d.id;
  const rows=new Map(details(before).map(d=>[id(d),d]));
  for(const d of details(next)){
    const a=rows.get(id(d)),q=d.item;
    if(!a||a.item.id!==q.id||
      !!list(before,d.key)[a.index].spec!==!!list(next,d.key)[d.index].spec)replacement();
    if(d.key==='caps'&&a.item.layerNote!==q.layerNote)replacement();
    rows.delete(id(d));
    const values=Object.fromEntries(detailFields(a).map(f=>[f.code,
      optional(f.code)&&!Object.hasOwn(q,f.code)?null:q[f.code]]));
    if(detailFields(d).some(f=>!Object.hasOwn(values,f.code)))replacement();
    const updated=changed(a,values);
    // A stale copy may have lost all or part of its history. Derive it
    // from the active record, never from user-supplied "original" values.
    const h=q.originalInputs;
    if(h!==undefined&&(!record(h)||Object.entries(h).some(([k,v])=>
      a.item.originalInputs?.[k]!==v&&updated.originalInputs?.[k]!==v)))historyError();
    if(updated.originalInputs)q.originalInputs=updated.originalInputs;
    else delete q.originalInputs;
    for(const [k,v] of Object.entries(values))if(optional(k)&&v===null)delete q[k];
    if(pcKeys.includes(d.key)){
      const {candidate,...left}=q,{candidate:unused,...right}=updated;
      if(stableHash(left)!==stableHash(right))replacement();
    }else checkSection(d.key,q);
  }
  if(rows.size)replacement();
  validateDetailHistory(next);
}
