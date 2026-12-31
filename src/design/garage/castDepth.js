// Vertical section at the actual connection station. Member endpoints
// carry their physical elevations, including offsets from the rigid node.
const eps=1e-5;
const mm=x=>Math.round(1e6*x)/1e6;
const valid=(...v)=>v.every(Number.isFinite);

function ends(item,levels) {
  const first=item.edges?.[0],last=item.edges?.at(-1);
  if (first||last) {
    const a=first?.a?.[2],b=last?.b?.[2];
    if (valid(a,b)) return {a:1000*a,b:1000*b,source:'mesh'};
    return;
  }
  const k=levels.findIndex(l=>l.id===item.level);
  if (k<0) return;
  const z=levels[k].z,o=item.o;
  if (item.kind==='column') {
    const top=levels[k+1]?.z,baseOffset=o.baseOffset??0,topOffset=o.topOffset??0;
    if (valid(z,top,baseOffset,topOffset)) return {a:z+baseOffset,b:top+topOffset,source:'layout'};
  } else {
    const s=o.startOffset??o.offset??0,t=o.endOffset??o.offset??0;
    if (valid(z,s,t)) return {a:z+s,b:z+t,source:'layout'};
  }
}

function overlap(beam,host) {
  const bottom=Math.max(beam.bottom,host.bottom),top=Math.min(beam.top,host.top);
  const depth=top-bottom;
  const state=depth < -eps?'gap':depth<=eps?'face':depth>=beam.top-beam.bottom-eps?'full':'partial';
  return {state,overlapMm:depth>eps?mm(depth):0,gapMm:depth < -eps?mm(-depth):0,
    overlapTopMm:depth>eps?mm(top):null,overlapBottomMm:depth>eps?mm(bottom):null};
}

export function castDepth(g,beam,side,column,support) {
  const missing={state:'unknown',source:'unknown',beamTopMm:null,beamBottomMm:null,
    columnTopMm:null,columnBottomMm:null,columnState:'unknown',offsetMm:null,overlapMm:null,gapMm:null};
  const levels=Array.isArray(g.layout?.levels)?g.layout.levels:[];
  const z=ends(beam,levels),c=ends(column,levels);
  if (!z||!c||c.b<=c.a) return missing;
  const top=side?z.b:z.a,bottom=top-beam.o.depth;
  if (!valid(top,bottom,c.a,c.b)||top<=bottom) return missing;
  const member={top,bottom},band={top:c.b,bottom:c.a},contact=overlap(member,band);
  const out={...contact,source:z.source===c.source?z.source:'mixed',
    beamTopMm:mm(top),beamBottomMm:mm(bottom),columnTopMm:mm(c.b),columnBottomMm:mm(c.a),
    offsetMm:mm(top-c.b),columnState:contact.state};
  if (support.kind!=='beam') return out;

  // A shared bearing needs a common band in all three members. Interpolate
  // the girder top at the RC beam end, without extending an inclined seat.
  const {a,b,depth,id}=support.o,p=side?beam.o.b:beam.o.a;
  const h=ends(support,levels);
  if (!h||!valid(h.a,h.b,depth,a?.[0],a?.[1],b?.[0],b?.[1])||depth<=0) return missing;
  const dx=b[0]-a[0],dy=b[1]-a[1],len2=dx*dx+dy*dy;
  if (!(len2>eps*eps)) return missing;
  const u=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len2;
  if (!Number.isFinite(u)||(u<0||u>1)&&h.b!==h.a) return missing;
  const level=h.a+(h.b-h.a)*u;
  const girder={top:level,bottom:level-depth};
  if (out.source!==h.source) out.source='mixed';
  out.girder={id,topMm:mm(level),bottomMm:mm(level-depth),...overlap(member,girder)};
  return {...out,...overlap(member,{top:Math.min(c.b,girder.top),bottom:Math.max(c.a,girder.bottom)})};
}

// Require the entire bar diameter to lie in the common vertical interval.
// The measured room is a geometric upper bound. It cannot confirm a splice,
// confinement, cover, anchorage capacity or the actual casting sequence.
export function castBarDepth(section,top,bottom,layerClear) {
  const {state,beamTopMm,beamBottomMm,overlapTopMm:high,overlapBottomMm:low}=section;
  function inside(row,above) {
    let total=0,count=0;
    const step=row.layers.length===1?0:(row.last-row.edge)/(row.layers.length-1);
    for (const [i,n] of row.layers.entries()) {
      total+=n;
      if (state==='unknown'||high===null||low===null) continue;
      const d=row.edge+i*step,z=above?beamTopMm-d:beamBottomMm+d;
      if (z-row.diameter/2>=low-eps&&z+row.diameter/2<=high+eps) count+=n;
    }
    return {total,count:state==='unknown'?null:count,inside:state==='unknown'?null:count===total};
  }
  const a=inside(top,true),b=inside(bottom,false);
  let room=null;
  if (b.inside) {
    const ceiling=beamTopMm-top.last-top.diameter/2-layerClear;
    const start=beamBottomMm+bottom.last-bottom.diameter/2;
    room=mm(Math.max(0,Math.min(high,ceiling)-Math.max(low,start)));
  }
  return {topBars:a.total,topInside:a.count,bottomBars:b.total,bottomInside:b.count,
    topPath:a.inside,bottomPath:b.inside,bendAvailableMm:room};
}
