// Separate fixed-action alternative. No reduction of Ve for joint capacity,
// Vc credit or suppression of the concurrent 4.5-1 reserve comparison.
import {cageCheck39} from './cage.js';
import {resistance39} from './bounds.js';
import {need} from './model.js';

const {min,max,abs,sqrt}=Math;
export function dense39(){
 const {stations,pitch,clearance,panels,geometry}=cageCheck39({dense:true});
 const levels=[stations.find(s=>s.zone==='shaft').z];
 for(const floor of [1,2,3]){
  const panel=stations.filter(s=>s.zone==='panel'&&s.floor===floor);
  need(panel.length===6,'DENSE_PANEL');
  levels.push(panel[0].z,panel.at(-1).z);
 }
 const floors=[1,2,3].map((floor,i)=>{
  const slice=stations.filter(h=>h.z>=levels[2*i]&&h.z<=levels[2*i+1]);
  const intervals=slice.length-1,nominal=(slice.at(-1).z-slice[0].z)/intervals;
  need(intervals===(i?33:36)&&slice.every((h,k)=>abs(h.z-slice[0].z-nominal*k)<1e-7),'DENSE_GRID');
  const s=i?nominal+10:100;
  need(s+1e-7>=nominal+10&&nominal-10-2*geometry.diameter>=clearance.required,'DENSE_GAP');
  return {floor,intervals,nominal,s,count:0,over:0,combinedOver:0,outerOver:0,oldOver:0,
   capacity:Infinity,ratio:0,combined:0,threshold:0,flow:0,outer:0,Ve:0};
 });
 need(pitch.count===124&&pitch.totalTies===7440&&panels.length===18,'DENSE_PITCH');
 return {applied:false,qualified:false,designTransferAllowed:false,depth:437,
  total: pitch.totalTies,gap:clearance.minimum,panels:clearance.panel,between:pitch.smallest,floors};
}

export function denseRow39(trial,g,v,t,T){
 const z=trial.floors[Number(g.id[1])-1];
 need(g.column&&z&&t.torsion.neglectPermitted&&t.torsion.ratio<1&&abs(T)<t.torsion.limit&&
  abs(abs(T)-t.torsion.T)<1e-8&&v.Ve>=t.analysis,'DENSE_SCOPE');
 const {s}=z,d=trial.depth;
 const alt={...g,s,st:s,minAv:max(.35,sqrt(40)/16)*g.B*s/g.fyt};
 const c=resistance39(alt,v.Ve,T,d),old=resistance39(g,v.Ve,T,d);
 const outer=resistance39({...alt,Av:2*g.one},v.Ve,T,d);
 need(d===437&&s<=100&&c.capacity>0&&c.ratio>=c.shear,'DENSE_CHECK');
 z.count++;
 z.over+=Number(c.shear>1);
 z.oldOver+=Number(old.shear>1);
 z.outerOver+=Number(outer.shear>1);
 z.combinedOver+=Number(c.ratio>1);
 z.capacity=min(z.capacity,c.capacity);
 z.Ve=max(z.Ve,v.Ve);
 z.threshold=max(z.threshold,t.torsion.ratio);
 z.ratio=max(z.ratio,c.shear);
 z.outer=max(z.outer,outer.shear);
 z.flow=max(z.flow,c.flow);
 z.combined=max(z.combined,c.ratio);
}
