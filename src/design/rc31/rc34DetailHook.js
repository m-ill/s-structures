import {bentBarPath3d} from '../rc/bentBarPath3d.js';

// One end is a seismic hook, the other a 90° standard tie hook. Swap
// the bar carrying the 90° hook at every level. Mirroring the body alone
// would leave two 135° hooks and would not demonstrate end alternation.
// KDS 14 20 01 §1.4, 14 20 50 §4.1.1(2), 14 20 80 §4.5.4(1)③.
export function rc34DetailHook(piece,phase,{B,H,cover}){
 const {u,n}=piece.path,db=piece.diameter;
 if(![0,1].includes(phase)||!(db>0&&db<=.016&&piece.tail>=Math.max(.075,6*db)&&piece.insideRadius>=2*db))
  throw Error('RC34_CROSS_TIE_HOOK_SCOPE');
 const arcs=piece.path.arcs.map(a=>({...a}));
 if(phase===0)arcs[1].lo=0;
 else arcs[0].hi=Math.PI;
 const tails=phase===0?[piece.tail,6*db]:[6*db,piece.tail];
 const vector=t=>[0,...u.map((v,i)=>v*Math.cos(t)+n[i]*Math.sin(t))];
 const bends=arcs.map(a=>({kind:'arc',center:[0,...a.center],radius:a.radius,
  u:vector(a.hi),v:vector(a.hi+Math.PI/2),sweep:a.lo-a.hi}));
 const at=(a,t,L=0)=>[0,...a.center].map((c,i)=>c+a.radius*vector(t)[i]+L*vector(t+Math.PI/2)[i]);
 const [a,b]=arcs;
 const path=bentBarPath3d([
  {kind:'line',start:at(a,a.hi,tails[0]),end:at(a,a.hi)},bends[0],
  {kind:'line',start:at(a,a.lo),end:at(b,b.hi)},bends[1],
  {kind:'line',start:at(b,b.lo),end:at(b,b.lo,-tails[1])}
 ]);
 if(path.status!=='OK')throw Error('RC34_HOOK_PATH');
 const points=path.points.map(v=>v.slice(1)),lines=path.primitives.filter(p=>p.kind==='line').map(p=>[p.start.slice(1),p.end.slice(1)]);
 const edge=Math.min(...[H,B].map((w,i)=>w/2-Math.max(path.bounds.max[i+1],-path.bounds.min[i+1])))-db/2;
 const parts=['start-tail','start-hook','body','end-hook','end-tail'];
 let index=0;
 const partRanges=path.primitives.map((p,i)=>[parts[i],index,index+=p.steps]);
 return {mark:piece.mark,bars:piece.bars,diameter:db,insideRadius:piece.insideRadius,
  hookSide:piece.hookSide,hookAngles:phase===0?[135,90]:[90,135],tails,planeOffset:piece.planeOffset,
  path:{u,n,lines,arcs,primitives:path.primitives},points,segmentErrors:path.segmentErrors,partRanges,
  geometricLength:path.centerlineLength,clearCover:edge,sourceMark:piece.sourceMark,
  distribution:piece.distribution,sourceIndexOffset:piece.sourceIndexOffset,sourceIndexStride:2,
  status:edge>=cover-1e-10?'OK':'NG',fabricationApproved:false};
}
