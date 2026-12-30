import {requireInput} from './input.js';

// Enumerate paired faces once. The count on each broad face includes both
// corners; side counts are intermediate bars on EACH of the two other faces.
// These are search limits only. Each actual cage must pass the detail checks.
export function columnHints(hints,dims) {
  const count=(key,start,end,corner)=>{
    const width=Math.max(0,...dims(key));
    const upper=Math.max(start,Math.min(end,Math.ceil(width/70)-corner));
    return Array.from({length:upper-start+1},(_,i)=>i+start);
  };
  hints.top=hints.bottom=count('b',2,30,0);
  hints.side=count('h',0,20,2);
  hints.diameter=[19,22,25,29,32];
}

// An explicit list or a lock on either face constrains the shared count.
// Never silently change a conflicting lock or pair disjoint user lists.
export function pairFaces(group,explicit) {
  const {catalog:c,locks}=group;
  const top=Object.hasOwn(locks,'top')||!!explicit?.top;
  const bottom=Object.hasOwn(locks,'bottom')||!!explicit?.bottom;
  const counts=top&&bottom?c.top.filter(v=>c.bottom.includes(v)):top?c.top:bottom?c.bottom:
    [...new Set([...c.top,...c.bottom])].sort((a,b)=>a-b);
  requireInput(counts.length,'DESIGN_COLUMN_FACE_CONFLICT',group.name);
  c.top=[...counts];
  c.bottom=[...counts];
  group.symmetric=true;
  group.perimeter=true;
}

export const combinationCount=g=>g.keys.reduce(
  (n,k)=>n*(g.symmetric&&k==='bottom'?1:g.catalog[k].length),1);

// When generated hints create a large product, retain the input choices,
// locked values and user lists. Thin only *generated* count hints, one at a
// time from the densest part of the range. A thinned menu is never exhaustive.
export function boundColumnHints(g,specs,explicit={}) {
  const original=combinationCount(g),limit=250000;
  if(original<=limit)return;
  const c=g.catalog;
  const generated=['top','side'].filter(k=>![k,...(k==='top'?['bottom']:[])].some(key=>
    Object.hasOwn(g.locks,key)||explicit[key]));
  const locked=new Map(generated.map(k=>[k,new Set([c[k][0],c[k].at(-1),...g.members.flatMap(i=>
    k==='top'?[specs[i].top,specs[i].bottom]:[specs[i].side])])]));
  while(combinationCount(g)>limit){
    let next;
    for(const k of generated)for(let i=1;i<c[k].length-1;i++){
      if(locked.get(k).has(c[k][i]))continue;
      const rank=(c[k][i+1]-c[k][i-1])/c[k].length;
      if(!next||next.rank>=rank)next={k,i,rank};
    }
    if(!next)break;
    c[next.k].splice(next.i,1);
    if(next.k==='top')c.bottom=c.top.slice();
  }
  if(combinationCount(g)<original)g.hintsBeforeLimit=original;
}
