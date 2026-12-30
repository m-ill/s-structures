import {createModel} from '../../src/core/model.js';
import {analyzeFrame} from '../../src/design/engine/frame.js';
// Stdout is consumed by the optional independent OpenSeesPy check.
const m=createModel();
Object.assign(m.analysisSettings,{includeSelfWeight:true,shearDeformation:false});
const node=(k,i,j)=>'절점/'+k+i+j;
const xs=[0,4.7,10.15],ys=[0,4.15],zs=[0,3.4,6.75];
for(const [k,z] of zs.entries())for(const [i,x] of xs.entries())for(const [j,y] of ys.entries()){
 const id=node(k,i,j);
 m.nodes.push({id,x,y,z,support:k===0?'fixed':null});
 if(k){
  m.loads.push({id:'W-X-'+id,case:'W',type:'nodal',node:id,dir:'+x',P:(3.2+i)*k});
  m.loads.push({id:'W-Y-'+id,case:'W',type:'nodal',node:id,dir:'-y',P:(1.6+j*.45)*k});
 }
}
m.loadCases.push({id:'W',name:'W',type:'wind'});
m.loadCombinations=Object.entries({
 G:{D:1.2,L:1.6},REV:{D:.9,W:-.8},S:{D:1,L:1,W:.5},S2:{D:1,W:-.65}
}).map(([id,factors])=>({id,name:id,type:id.startsWith('S')?'service':'strength',factors}));
const specs=[];
for(let k=1;k<=2;k++)for(let i=0;i<3;i++)for(let j=0;j<2;j++){
 for(const axis of ['Z','X','Y']){
  if(axis==='X'&&i===2||axis==='Y'&&j===1)continue;
  const id='구조 '+axis+k+i+j, steel=axis==='X'&&i===1||axis==='Z'&&i===2,
   n1=node(axis==='Z'?k-1:k,i,j),n2=node(k,i+Number(axis==='X'),j+Number(axis==='Y'));
  m.members.push({id,n1,n2,type:'frame',matId:steel?'steel':'concrete',secId:steel?'h300':axis==='Z'?'rcsq400':'rc3050'});
  if(axis!=='Z'){
   m.loads.push({id:'D-'+id,type:'udl',case:'D',dir:'-z',member:id,w:steel?6.4:9.2});
   m.loads.push({id:'L-'+id,type:'point',case:'L',dir:'-z',member:id,t:.37,P:17.6+i+j});
  }
  if(j===0&&k===1||axis==='X'&&i===0&&k===2)specs.push(steel?{id,sectionId:'h400'}:{id,b:axis==='Z'?500:350,h:axis==='Z'?500:575});
 }
}
const pack=specs=>{const {members,steelMembers,summary}=analyzeFrame(m,specs);return {summary,members:[...members,...steelMembers]}};
const before=pack([]),after=pack(specs);
process.stdout.write(JSON.stringify({specs,before,after}));
