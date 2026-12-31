import {stableHash} from '../core/stableHash.js';
import {resolveSectionRecord} from '../materials/registry.js';

const ref=r=>r.id+'@'+r.version;
const key=(memberId,id)=>JSON.stringify([memberId,id]);
const field='reinforcementSectionHistory';
const check=ok=>{
  if(!ok)throw Object.assign(new Error('REINFORCEMENT_SECTION_HISTORY_INVALID'),
    {code:'REINFORCEMENT_SECTION_HISTORY_INVALID'});
};

// Bind the geometry and the exact stored version. This is a consistency
// check, not an authority to select a different section for an active row.
function binding(row,section){
  check(section&&['RECT','SQUARE'].includes(section.shape));
  const secId=ref(section);
  return {memberId:row.memberId,reinforcementId:ref(row),secId,
    checksum:stableHash([row,secId,section.shape,section.params])};
}

// Called only on a committed candidate copy after validating its source.
// Previously unbound older rows have been replayed successfully in the
// source section. Keep their last verified geometry, not a guessed origin.
export function retainReinforcementSections(source,next,memberIds){
  const entries=next.meta?.[field]??[];
  const bound=new Set(entries.map(e=>key(e.memberId,e.reinforcementId)));
  const members=new Map(source.members.map(m=>[m.id,m]));
  for(const row of source.designDetails.reinforcement){
    if(!memberIds.has(row.memberId)||bound.has(key(row.memberId,ref(row))))continue;
    const sec=resolveSectionRecord(source,members.get(row.memberId)?.secId);
    entries.push(binding(row,sec));
  }
  if(entries.length)next.meta={...next.meta,[field]:entries};
}

export function historicalSections(model){
  const entries=model?.meta?.[field];
  if(entries===undefined)return null;
  const rows=model.designDetails?.reinforcement;
  check(Array.isArray(rows)&&Array.isArray(entries)&&entries.length>0&&
    entries.length<=rows.length&&rows.length<=10000);
  const latest=new Map(),details=new Map(),index=new Map();
  for(const row of rows){
    check(row&&Number.isInteger(row.version));
    if(!latest.has(row.id)||row.version>latest.get(row.id).version)latest.set(row.id,row);
    details.set(key(row.memberId,ref(row)),row);
  }
  for(const entry of entries){
    check(entry&&typeof entry.secId==='string'&&Object.keys(entry).length===4);
    const id=key(entry.memberId,entry.reinforcementId),row=details.get(id);
    check(row&&!index.has(id));
    const active=latest.get(row.id);
    check(active.memberId===row.memberId&&active.version>row.version);
    const expected=binding(row,resolveSectionRecord(model,entry.secId));
    check(expected.secId===entry.secId&&expected.checksum===entry.checksum);
    index.set(id,entry.secId);
  }
  return index;
}

// Splice versions and host cage versions are independent. The explicit
// reinforcement reference, never the lap's version number, identifies its host.
export function replayMembers(model,index,channel,record){
  if(!index||!['reinforcement','splices'].includes(channel))return model.members;
  const id=channel==='reinforcement'?ref(record):record.reinforcementId;
  const secId=index.get(key(record.memberId,id));
  return secId?model.members.map(m=>m.id===record.memberId?{...m,secId}:m):model.members;
}
