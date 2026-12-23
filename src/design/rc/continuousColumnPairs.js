import {memberAxes} from '../../core/memberAxes.js';
import {requiresOffsetAwareDesign} from '../../core/memberDesignGeometry.js';

// A zero setback is a construction joint only when both physical fragments
// continue on the same global line. Reject ambiguity, offset cages and laps.
export function continuousColumnPairs(model) {
  const latest=new Map(), ends=new Map(), result=[];
  for(const d of model.designDetails?.reinforcement||[]) {
    if(!latest.has(d.id)||latest.get(d.id).version<d.version)latest.set(d.id,d);
  }
  const nodes=new Map(model.nodes.map(n=>[n.id,n]));
  const splices=new Set((model.designDetails?.splices||[]).map(s=>s.memberId));
  for(const member of model.members) {
    const a=nodes.get(member.n1),b=nodes.get(member.n2);
    if(!a||!b||a.x!==b.x||a.y!==b.y||a.z===b.z)continue;
    for(const nodeId of [member.n1,member.n2]) {
      if(!ends.has(nodeId))ends.set(nodeId,[]);
      ends.get(nodeId).push(member);
    }
  }
  function fragment(m,side){
    if(m.type!=='frame'||m.taper||requiresOffsetAwareDesign(m)||splices.has(m.id)||
      (m.releases?.[side==='start'?'i':'j']??'rigid')!=='rigid')return;
    const rows=[...latest.values()].filter(r=>r.memberId===m.id);
    const d=rows[0];
    if(rows.length!==1||d.memberRole!=='compression-member'||d.start!==0||d.end!==1||
      !Number.isFinite(d.barStockLength)||d.barStockLength<=0||d.lapRequired!==false||
      d.reinforcementForm!=='single-deformed'||d.barCoating!=='uncoated'||!d.bars?.length||
      d[side+'FabricationShape']!=='straight'||(d[side+'Extension']??0)!==0||
      d[side==='start'?'endSetbackStart':'endSetbackEnd']!==0)return;
    const axes=memberAxes(nodes.get(m.n1),nodes.get(m.n2),m.localAxis);
    if(axes.x[2]!==1)return;
    return d.bars.map((b,i)=>({memberId:m.id,detailId:d.id,detailVersion:d.version,barIndex:i+1,
      material:d.barMaterialId,stock:d.barStockLength,catalog:d.barCatalogId,designation:b.designation,
      area:b.area,diameter:b.diameter,point:axes.y.map((v,k)=>v*b.y+axes.z[k]*b.z)}));
  }
  const match=(a,b)=>a.material===b.material&&a.catalog===b.catalog&&a.designation===b.designation&&
    a.stock===b.stock&&a.diameter>0&&a.area>0&&a.diameter===b.diameter&&a.area===b.area&&
    Math.hypot(...a.point.map((x,i)=>x-b.point[i]))<1e-9;
  for(const [nodeId,members] of ends){
    if(members.length!==2)continue;
    const lower=members.find(m=>m.n2===nodeId), upper=members.find(m=>m.n1===nodeId);
    if(!lower||!upper)continue;
    const a=fragment(lower,'end'),b=fragment(upper,'start');
    if(!a||a.length!==b?.length)continue;
    const pairs=[],remaining=new Set(b);
    for(const left of a){
      const matches=[...remaining].filter(right=>match(left,right));
      if(matches.length!==1)break;
      remaining.delete(matches[0]);
      pairs.push({a:left,b:matches[0]});
    }
    if(!remaining.size)result.push({nodeId,pairs});
  }
  return result;
}
