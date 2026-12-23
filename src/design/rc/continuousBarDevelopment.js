// Only credit the adjacent straight part of a matched physical bar. In
// particular a distant hook tail is never counted as development length.
export function continuousBarDevelopment(model,member,detail,i,prepared){
  const nc=reason=>({reason});
  if(!Number.isFinite(detail.barStockLength)||detail.barStockLength<=0||detail.lapRequired!==false)
    return nc('UNSPLICED_BAR_STOCK_LENGTH_REQUIRED');
  const lookup=(id,v,index)=>prepared?.reinforcement?.[`${id}@${v}`]?.bars?.[index];
  const bar=lookup(detail.id,detail.version,i);
  if(!(bar?.cutLength>0))return nc('UNSPLICED_PHYSICAL_BAR_GEOMETRY_REQUIRED');
  const run={cutLength:bar.cutLength,start:0,end:0,fragments:1,physicalBarId:bar.physicalBarId??null};
  if(!bar.physicalBarId)return run;
  const record=prepared.throughBarSchedule?.records?.find(r=>r.id===bar.physicalBarId);
  if(record?.status!=='OK'||!(record.cutLength>0))return nc('CONTINUOUS_BAR_SCHEDULE_REQUIRED');
  run.cutLength=record.cutLength;
  run.fragments=record.sourceFragments.length;
  for(const f of record.sourceFragments){
    if(f.memberId===member.id)continue;
    const peer=model.members.find(m=>m.id===f.memberId);
    const other=lookup(f.detailId,f.version,f.barIndex-1);
    const row=model.designDetails.reinforcement.find(d=>d.id===f.detailId&&d.version===f.version);
    if(!peer||row?.barStockLength!==detail.barStockLength||row.lapRequired!==false||
      other?.physicalBarId!==bar.physicalBarId||!other.points?.length)return nc('CONTINUOUS_BAR_STOCK_AND_ENDS_REQUIRED');
    for(const [side,node] of [['start',member.n1],['end',member.n2]]){
      if(peer.n1!==node&&peer.n2!==node)continue;
      const pts=peer.n1===node?other.points:[...other.points].reverse();
      if(run[side]!==0||pts.length<2||Math.abs(pts[0][1]-pts[1][1])>1e-10)
        return nc('UNIQUE_STRAIGHT_DEVELOPMENT_PATH_REQUIRED');
      const available=Math.abs(pts[1][0]-pts[0][0]);
      if(!(available>0)||!Number.isFinite(available))return nc('UNIQUE_STRAIGHT_DEVELOPMENT_PATH_REQUIRED');
      run[side]=available;
    }
  }
  return run;
}
