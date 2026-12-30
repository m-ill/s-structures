import {hWarping} from '../../src/design/engine/steelWarping.js';
import {kdsSteelTorsion} from '../../src/design/engine/steelTorsion.js';
import {createModel} from '../../src/core/model.js';
import {sectionOf,materialOf} from '../../src/core/catalogs.js';

const m=createModel(),material=materialOf(m,'steel');
let seed=52906;
const r=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32;};
// Deterministic, synthetic loads. Compare every continuous interval against
// 99 interior points per cell as a separate check of the critical cuts.
const cases=[],direct=[];
for(let i=0;i<120;i++){
 const id=['h200','h300','h400','h500','h400w','h300w'][i%6],s=sectionOf(m,id);
 const {B:b,H:h,tw,tf}=s.params;
 const L=10**(r()*4-1),spec={length:L,b,h,tw,tf,shape:'H'};
 const breaks=[0,...Array.from({length:i%6},()=>L*r()).sort((x,y)=>x-y),L];
 const torques=breaks.slice(1).map(()=>Math.round((r()-.5)*1e4)/1e3);
 for(const warping of ['free','restrained','fixed-free','free-fixed']){
  const cuts=[];
  for(const [i,T] of torques.entries()){
   const a=breaks[i],b=breaks[i+1];
   cuts.push({x:a,side:'right',T},{x:a+(b-a)*r(),side:'point',T},{x:b,side:'left',T});
  }
  const evaluate=hWarping(s,material,{...spec,warping},cuts);
  if(evaluate.reason)throw Error(evaluate.reason);
  const samples=cuts.map(c=>{const d=evaluate.at(c);return {x:c.x,T:c.T,sv:d.torqueSV,w:d.torqueW,b:d.bimoment,n:d.sigmaW,t:d.tauW};});
  const peaks=evaluate.peaks();
  const augmented=cuts.concat(peaks.map(x=>({x,T:torques[breaks.findIndex(z=>z>x)-1],side:'point'})));
  for(let i=0;i<torques.length;i++){
   const a=breaks[i],b=breaks[i+1];
   for(let j=1;j<100;j++)augmented.push({x:a+(b-a)*j/100,T:torques[i],side:'point'});
  }
  const f=hWarping(s,material,{...spec,warping},augmented);
  const peakRows=augmented.slice(0,cuts.length+peaks.length).map(c=>f.at(c));
  const allRows=augmented.map(c=>f.at(c));
  for(const k of ['torqueSV','torqueW','bimoment','sigmaW','tauW','tauSV']){
   const mx=rows=>Math.max(...rows.map(row=>Math.abs(row[k])));
   if(mx(peakRows)+1e-8<mx(allRows))throw Error(JSON.stringify({k,breaks,torques,peaks,warping,peak:mx(peakRows),sample:mx(allRows)}));
  }
  cases.push({id,spec,warping,breaks,torques,samples,J:s.J});
 }
}
for(let i=0;i<1200;i++){
 const pipe=i%2===0,t=2+Math.floor(r()*30),h=(12+Math.floor(280*r()))*t,b=pipe?h:(14+Math.floor(20*r()))*t;
 const s={shape:pipe?'PIPE':'BOX',t,b,h,length:.3+Math.floor(3e3*r())/10,fy:[235,275,345,355,460][i%5],
  E:200000+5000*(i%3),T:(r()-.5)*1e3,fabrication:pipe?'unknown':['saw','erw','unknown','built-up'][(i-1)/2%4]};
 const row=kdsSteelTorsion(s);
 direct.push({s,r:row.ratio,c:row.capacity,f:row.torsion?.Fcr,eq:row.torsion?.branch,x:row.torsion?.interactionRequired});
}
if(process.argv.includes('--json'))process.stdout.write(JSON.stringify({cases,direct}));
else console.log(JSON.stringify({suite:'steel-torsion-extrema',cases:cases.length,direct:direct.length,ok:true}));
