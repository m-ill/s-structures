import * as numeric from './numeric.js';
import {beamPath,physicalEnds} from './rigidActions.js';
import {pours} from './sequence.js';
import { forceField, linearCombination, sectionForces } from './frame.js';
import { memberAxes } from '../../core/memberAxes.js';
import { combinations } from './loads.js';

const endForces=(F,e,c)=>linearCombination(c,k=>physicalEnds(e,F.results[k]));
const peak=(rows,get)=>rows.reduce((a,r)=>!a||get(r)>get(a)?r:a,null);
const range=(rows,k,sign=1)=>peak(rows,r=>sign*r[k]);
const high=(rows,k)=>peak(rows,r=>Math.abs(r[k]));
const match=(a,b)=>Math.abs(a-b)<1e-8;
const clamp=v=>Math.max(0,Math.min(1,v));

function envelope(rows) {
  if (!rows.length) throw new Error('검토 구간에 부재력 없음');
  const pos=range(rows,'Mz'),neg=range(rows,'Mz',-1),shear=high(rows,'Vy'),torsion=high(rows,'T');
  return {positiveKNm:Math.max(0,pos.Mz),negativeKNm:Math.max(0,-neg.Mz),shearKN:Math.abs(shear.Vy),
    maxAxial:Math.abs(high(rows,'N').N),minN:range(rows,'N',-1).N,weakKNm:Math.abs(high(rows,'My').My),
    torsionN:torsion.N,torsionKNm:Math.abs(torsion.T),pos,neg,shear,torsion};
}
function localStation(e,t) {
  return clamp((t-e.t0)/(e.t1-e.t0));
}
function applies(e,t) {
  return (e.from===undefined||t>=e.from-1e-10)&&(e.until===undefined||t<=e.until+1e-10);
}
function actionRows(nodes,edges,F,factors,combo,extra,patch=factors) {
  return edges.flatMap(e=>{
    const q=endForces(F,e,factors),cuts=extra.map(t=>localStation(e,t));
    if (e.from!==undefined) cuts.push(localStation(e,e.from));
    if (e.until!==undefined) cuts.push(localStation(e,e.until));
    const out=[];
    for (const {x,...r} of forceField(nodes,e,q,patch,cuts)) {
      const t=e.t0+x/e.len*(e.t1-e.t0);
      if (applies(e,t)) out.push(e.origin?{...r,t,combo,rigidFrom:e.origin}:{...r,t,combo});
    }
    return out;
  });
}
function faceShear(rows,t) {
  const r=rows.filter(x=>match(x.t,t));
  return {V:Math.abs(high(r,'Vy').Vy),M:high(r,'Mz').Mz};
}
function endDemand(edges,F,c,side) {
  const q=endForces(F,side?edges.findLast(e=>!e.rigid):edges.find(e=>!e.rigid),c);
  return q.slice(side?6:0,side?12:6);
}
function beamAxes(edge) {
  const p=v=>({x:v[0],y:v[1],z:v[2]});
  return memberAxes(p(edge.a),p(edge.b),{roll:edge.roll},numeric.axes);
}
function globalVertical(edge,force) {
  const ax=beamAxes(edge);
  return ax.x[2]*force[0]+ax.y[2]*force[1]+ax.z[2]*force[2];
}
function reactions(item,F,phases) {
  return [0,1].map(side=>{
    const e=side?item.edges.at(-1):item.edges[0];
    const read=(frame,c)=>endForces(frame,e,c).slice(6*side,6*side+6);
    const v={};
    for (const [key,c] of Object.entries(combinations))
      if (key!=='erection') v[key]=globalVertical(e,read(F,c));
    const cases=phases.map(({frame,id,level})=>{
      const p=read(frame,combinations.erection);
      return {combo:id,level,verticalKN:globalVertical(e,p),tensionKN:Math.max(0,(side?1:-1)*p[0])};
    });
    // The initial bearing is a distinct temporary condition. Later pours
    // can reverse the reaction and need their own simultaneous tension.
    return {...v,erection:cases[0].verticalKN,erectionTensionKN:cases[0].tensionKN,
      erectionMaxKN:range(cases,'verticalKN').verticalKN,erectionMinKN:range(cases,'verticalKN',-1).verticalKN,
      erectionMaxTensionKN:range(cases,'tensionKN').tensionKN,pours:cases};
  });
}
function frameStress(item,F) {
  const t=item.ref;
  if (t?.method!=='staged' || !item.data.valid) return;
  const list=[];
  for (const f of [.25,.5,.75]) {
    const at=item.edges.filter(e=>f>=e.t0&&f<=e.t1&&applies(e,f));
    for (const e of at.some(v=>v.recover)?at:at.slice(0,1)) {
      const s=localStation(e,f),ax={...beamAxes(e),L:e.len},z=e.len*s;
      const cut=(key,phase=F)=>sectionForces(ax,physicalEnds(e,phase.results[key]),e.patches.map(p=>({...p,w:p.q[key]||0})),z,true,s);
      const stage=pours(F,e.step)[0].frame;
      const a=cut('E',stage),full=cut('E'),d=cut('D'),l=cut('L'),w=cut('W',stage);
      list.push({t:f,earlyM:a.Mz,earlyN:a.N,postM:full.Mz-a.Mz+d.Mz+l.Mz,postN:full.N-a.N+d.N+l.N,
        workM:w.Mz,workN:w.N,...(e.origin?{rigidFrom:e.origin}:{})});
    }
  }
  return list;
}

export function beamActions(mesh,item,F,detail) {
  const path=beamPath(mesh,item,F);
  const [a,b]=item.faces??[0,1], q0=a+(b-a)*.25,q1=b-(b-a)*.25;
  const clearM=item.clearM??(b-a)*item.L;
  const extra=[a,q0,.5,q1,b];
  const calc=(key,factors=combinations[key])=>actionRows(mesh.nodes,path.edges,F,factors,key,extra);
  const inClear=v=>v.t>=a-1e-8 && v.t<=b+1e-8;
  const all=[...calc('strength'),...calc('dead')];
  const phases=pours(F,item.edges[0].step);
  const when=s=>actionRows(mesh.nodes,path.edges,s.frame,combinations.erection,s.id,extra,s.patch).filter(inClear);
  const erection=when(phases[0]);
  const usable=[...all.filter(inClear),...phases.slice(1).flatMap(when)];
  if (item.o.material!=='PC') usable.push(...erection);
  const totals={};
  for (const key of ['E','D','L','W']) totals[key]=item.edges.reduce((sum,e)=>sum+e.patches.reduce((s,p)=>s+(p.q[key]??0),0),0);
  const out=envelope(usable), eq=envelope(erection);
  const stations=(detail?.stations??[]).map(s=>{
    const test=v=>s.name==='Middle'?v.t>=q0-1e-8&&v.t<=q1+1e-8:
      s.name==='Both End'?v.t<=q0+1e-8||v.t>=q1-1e-8:s.name==='All Section'?true:
      (s.name==='End(I)')!==!!item.o.reverse?v.t<=q0+1e-8:v.t>=q1-1e-8;
    return {...envelope(usable.filter(test)),name:s.name};
  });
  return {...out,stations,spanM:item.L,clearM,totals,
    tributaryM:(item.area||0)/item.L,supportMm:1000*Math.max(0,item.L-clearM),
    wetKNm:totals.E/item.L,workKNm:totals.W/item.L,stage:phases[0].level,
    erectionPositiveKNm:eq.positiveKNm,erectionShearKN:eq.shearKN,erectionNegativeKNm:eq.negativeKNm,
    deadKNm:(totals.E+totals.D)/item.L,liveKNm:totals.L/item.L,serviceFrame:frameStress(path,F),rigidZones:path.rigidZones,
    faces:[a,b].map(t=>faceShear(usable,t)),reactions:reactions(path,F,phases)};
}

// Vertical frame local y coincides with member-plan X and local z with Y.
// Undo any 90° placement before using the fabrication table. Each tuple
// retains its own axial force, including for directional shear checks.
export function columnActions(item,F,detail) {
  const {o,L}=item;
  const flip=detail && o.b===detail.depthMm && o.h===detail.widthMm && o.b!==o.h;
  const rows=[];
  const cases=['service','strength','dead'].map(k=>({id:k,frame:F,c:combinations[k]}));
  cases.push(...pours(F,item.edges[0].step).map(s=>({...s,c:combinations.erection})));
  for (const {id:combo,frame,c,level} of cases) for (const side of [0,1]) {
    const p=endDemand(item.edges,frame,c,side),sign=side?-1:1;
    const [P,x,y,T,m,n]=p.map(v=>sign*v);
    rows.push({combo,level,side,spanM:(o.unbracedMm??L*1000)/1000,
      compressionKN:P,mxKNm:flip?-n:-m,myKNm:flip?m:-n,
      shearXKN:Math.abs(flip?y:x),shearYKN:Math.abs(flip?x:y),torsionKNm:Math.abs(T),
      compressionXKN:P,compressionYKN:P});
  }
  return rows;
}
