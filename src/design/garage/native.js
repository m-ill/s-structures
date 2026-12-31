import {migrateToCurrent} from '../../core/migration.js';
import {createPracticeModel} from '../../core/modelFactory.js';

// Editable native centreline index for the model viewer. The exact offsets,
// stages, panel actions and independent plate supports belong to the project
// request in the same product book. A regular frame solve cannot replay it.
export function nativeGeometry(mesh,sourceHash) {
  const nodes=mesh.nodes.map(n=>({id:n.id,x:n.x,y:n.y,z:n.z,...(n.fixed===true?
    {support:'fixed'}:n.fixed?{support:'custom',fix:[...n.fixed]}:{support:null})}));
  const members=[],sections=new Map(),materials=new Map(),pairs=new Map();
  const hidden=[];
  const edges=[...mesh.edges].sort((a,b)=>Number(a.kind==='collector')-Number(b.kind==='collector'));
  for (const e of edges) {
    if (e.i===e.j) {hidden.push(e.id);continue;}
    const pair=[e.i,e.j].sort((a,b)=>a-b).join('/');
    if (pairs.has(pair)) {
      pairs.get(pair).additional.push(e.id);
      continue;
    }
    const {o}=mesh.items.get(e.owner),s=e.section;
    const beam=e.kind==='beam',col=e.kind==='column';
    const b=beam?o.width:col?o.h:1000*Math.sqrt(12*s.Iy/s.A);
    const h=beam?o.depth:col?o.b:1000*Math.sqrt(12*s.Iz/s.A);
    const key=[b,h,s.A,s.Iy,s.Iz,s.J].join('/');
    if (!sections.has(key)) sections.set(key,{id:'GS'+(sections.size+1),version:1,
      name:(o.material??'RC')+' '+Math.round(b)+'×'+Math.round(h),type:'RECT',dims:{B:b,H:h},
      A:s.A,Iz:s.Iz,Iy:s.Iy,Zz:2000*s.Iz/h,Zy:2000*s.Iy/b,J:s.J});
    const fc=e.fc??o.fc??24,k=[fc,s.E].join('/');
    if(!materials.has(k)) materials.set(k,{id:'GM'+(materials.size+1),version:1,
      name:'콘크리트 '+fc+' MPa',E:s.E/1000,G:s.G/1000,Fy:fc,Fu:fc,density:2.4});
    const row={id:e.id,type:'frame',n1:nodes[e.i].id,n2:nodes[e.j].id,
      matId:materials.get(k).id,secId:sections.get(key).id,roll:e.roll??0,
      owner:e.owner,mark:o.mark??o.id,additional:[]};
    pairs.set(pair,row);members.push(row);
  }
  return migrateToCurrent(createPracticeModel({nodes,members,sections:[...sections.values()],materials:[...materials.values()],
    garageProjection:{sourceHash,hidden,scope:'geometry-only',replayIn:'project-review'}}));
}
