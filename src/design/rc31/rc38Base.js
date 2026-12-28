import {baseSection} from './rc34BaseStrength.js';
import {footingBarLayout} from '../foundation/footingBarLayout.js';
import {frameHash} from './analysis.js';
import {C38,need38 as need,footingLevels38,dims38} from './rc38Model.js';
import {cage38,columns38,gap,line} from './rc38Paths.js';
import {clear38} from './rc38Contacts.js';
import {blocked37} from './rc37Scope.js';

const {abs,min,max}=Math;

// Six fixed-base comparisons. A uniform top mat in the native Book cannot
// represent the trial: keep the failed grid and the actual coordinates.
// No adjustment of foundation stiffness in the superstructure analysis.
export function base38(model){
 need(frameHash(model)===C38,'BASE_SOURCE');
 const f=model.designDetails.foundations,base=f.map(a=>baseSection(model,a));
 need(f.length===6&&f.every(a=>a.B===3.178&&a.L===a.B&&a.thickness===.79&&a.cover===.09&&
  a.columnEmbedmentLength===.62&&a.columnWidth===.8&&a.columnDepth===.8&&a.aggregateMaxSize===.02&&
  a.columnDevelopmentAbove===.6&&a.reinforcement.topB.diameter===.0159&&
  ['B','L'].every(k=>a.reinforcement['bottom'+k].spacing===.075)),'FOOTING_TEMPLATE');
 const g=cage38(),cols=columns38(g);
 const topDiameter=25.4,bottomDiameter=12.7,cover=90,span=3178,edge=span/2-cover;
 const out=edge-topDiameter/2;
 const side=[90,403,...Array.from({length:4},(_,i)=>403+(out-403)*(i+1)/4)];
 const top=[...side.map(v=>-v).reverse(),...side];
 const spacing=max(...top.slice(1).map((x,i)=>x-top[i]));
 const topDepths=[119.5,222.5],bottomDepths=[790-cover-bottomDiameter/2,790-cover-1.5*bottomDiameter-27.3];
 const members=model.designDetails.reinforcement.filter(d=>d.memberId.startsWith('C3'));
 need(members.length===6&&members.every(d=>d.endExtension===.48&&d.endSetbackEnd===.04&&
  !d.lapRequired&&d.barStockLength===12),'STOCK_INPUT');
 const topExtension=1000*(members[0].endExtension-members[0].endSetbackEnd);
 const roofLength=topExtension+min(dims38[2][1],dims38[2][3])/2;
 const stockLength=620+9600+topExtension;
 let minimumHoop=Infinity,minimumColumn=Infinity;
 const layers=[];
 for(const i of [0,1]){
  const axis=i?'L':'B';
  const bottom=f.map(q=>footingBarLayout(q,'bottom',axis));
  need(bottom.every(r=>r.status==='OK'&&r.count===bottom[0].count&&r.minimumSpacing*1000>=bottomDiameter+clear38),
   'LOWER_MAT');
  for(const x of top){
   const p=line(...[-edge,edge].map(t=>[-topDepths[i],...(i?[x,t]:[t,x])]),topDiameter);
   for(const c of cols)minimumColumn=min(minimumColumn,abs(x-(i?c.y:c.z))-(topDiameter+c.diameter)/2);
   for(const h of footingLevels38)for(const q of g.hoops)minimumHoop=min(minimumHoop,gap(q,p,-h).low);
  }
  layers.push({axis,bottom:bottom[0].positions.map(v=>v*1000-span/2),top,topDepth:topDepths[i],bottomDepth:bottomDepths[i]});
 }
 const bottomGap=min(bottomDepths[0]-bottomDepths[1]-bottomDiameter,
   bottomDepths[1]-620-bottomDiameter/2, bottomDepths[1]-topDepths[1]-(topDiameter+bottomDiameter)/2);
 const topGap=min(topDepths[1]-topDepths[0]-topDiameter,...top.slice(1).map((v,i)=>v-top[i]-topDiameter));
 const minGap=min(minimumHoop,minimumColumn,bottomGap,topGap);
 const required=max(...base.map(t=>t.below))*1000;
 const above=max(...base.map(t=>t.above))*1000;
 const original=min(...base.map(t=>1000*t.assembly.minClear));
 // KDS 14 20 22 §4.11.2. Bottom bars must extend h+ld beyond the
 // critical perimeter if counted in this punching shear model.
 const d=(bottomDepths[0]+bottomDepths[1])/2,ld=1000*max(...base.map(t=>t.ld));
 const available=edge-(800+d)/2,extensionRatio=(790+ld)/available;
 need(original<0&&minGap>=clear38&&required<=620&&above<=600&&roofLength>=above&&
    stockLength<=12000&&extensionRatio>1,'FOOTING_TRIAL');
 return {count:f.length,topDiameter,bottomDiameter,spacing,topGap,bottomGap,minimumColumn,minimumHoop,
  layers,minGap,required,above,embedment:620,roofLength,stockLength,d,ld,available,extensionRatio,
  original,matStatus:'NOT_CHECKED',extensionStatus:'NG',groundVerified:false,...blocked37};
}
