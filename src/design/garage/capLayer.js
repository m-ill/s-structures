// Recheck both layers with the exact same simultaneous actions. Do not
// rotate the plan, transpose the X/Y bars, or silently select a winner.
const controls=['depth','spaceX','spaceY','strainX','strainY','momentX','momentY',
  'oneWayX','oneWayY','columnPunching','pilePunching'];

function envelope(firstLayer,results) {
  const peaks={},failures=[],incomplete=[];
  let dx,dy;
  for(const [combo,r] of results) {
    const map=new Map(r.checks.map(c=>[c.id,c]));
    if(map.size!==r.checks.length)throw Error('적층 비교 항목 중복 · '+combo);
    for(const id of controls){
      const c=map.get(id);
      if(!c||c.status==='NOT_CHECKED')incomplete.push({combo,id});
      if(c?.status==='NG')failures.push({combo,id});
      if(!c)continue;
      if(id==='momentX')dx=c.d;
      if(id==='momentY')dy=c.d;
      if(peaks[id]?.unbounded)continue;
      if(c.status==='NG'&&!Number.isFinite(c.ratio))
        peaks[id]={combo,ratio:null,unbounded:true,demand:c.demand,capacity:c.capacity};
      else if(Number.isFinite(c.ratio)&&(!peaks[id]||c.ratio>peaks[id].ratio))
        peaks[id]={combo,ratio:c.ratio,demand:c.demand,capacity:c.capacity};
    }
  }
  const status=failures.length?'NG':!results.length||incomplete.length?'NOT_CHECKED':'REVIEW';
  return {firstLayer,dx,dy,peaks,failures,incomplete,status};
}

export function capLayerStudy(spec,cases,recheck) {
  if(!spec)return;
  const applied=spec.firstLayer??'x',opposite=applied==='x'?'y':'x';
  if(applied!=='x'&&applied!=='y')throw Error('파일캡 철근 적층 방향 확인');
  const strength=Object.entries(cases).filter(([id])=>id!=='service');
  const other=strength.map(([id,r])=>{
    const alt=recheck(opposite,id);
    if(!alt||r.piles.length!==alt.piles.length||
        r.piles.some((p,i)=>p.reaction!==alt.piles[i].reaction))
      throw Error('적층 비교 중 말뚝 반력 변경 · '+spec.id);
    return [id,alt];
  });
  const base=envelope(applied,strength),alternative=envelope(opposite,other);
  const key=({id,combo})=>combo+'/'+id;
  const before=new Set(base.failures.map(key));
  const additional=alternative.failures.filter(c=>!before.has(key(c)));
  return {base,alternative,additional,assumed:spec.firstLayer===undefined,
    cases:strength.length,adopted:false,designTransferAllowed:false};
}
