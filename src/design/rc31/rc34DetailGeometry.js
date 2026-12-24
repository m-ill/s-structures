import {memberAxes} from '../../core/memberAxes.js';
import {stableHash} from '../../core/stableHash.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';

const primitive=p=>p.kind==='line'?{kind:'line',start:p.start,end:p.end}:
 {kind:'arc',center:p.center,u:p.u,v:p.v,radius:p.radius,sweep:p.sweep};

// One analytic path per distinct shape. For level i (zero-based), use
// phase i % 2. Add row.first + i*row.spacing + piece.planeOffset to x,
// then map from member coordinates into the global frame. For a joint,
// the origin is the bottom centre of the panel in lower column axes.
export function locateCage(model,m,d,row,p,shapes){
 const [a,b]=[m.n1,m.n2].map(id=>model.nodes.find(n=>n.id===id));
 const {x,y,z}=memberAxes(a,b,m.localAxis);
 row.axes={x,y,z};
 row.origin=row.kind==='joint'?[b.x,b.y,b.z-p.length/2]:[a.x,a.y,a.z];
 const hoop=p.outerHoop.closureGeometry;
 const shape={B:p.B,H:p.H,cover:d.cover,diameter:hoop.diameter,
  bars:d.bars.map(({y,z,diameter})=>({y,z,diameter})),
  hoop:{planeOffset:0,length:hoop.geometricCutLength,primitives:hoop.path.primitives.map(primitive)},
  phases:[0,1].map(i=>p.crossTies.pieces.filter(t=>t.sourceIndexOffset===i).map(t=>({
   mark:t.mark,bars:t.bars,planeOffset:t.planeOffset,hookAngles:t.hookAngles,tails:t.tails,
   length:t.geometricLength,primitives:t.path.primitives.map(primitive)})))};
 row.shapeId=stableHash(shape);
 if(!shapes.some(s=>s.shapeId===row.shapeId))shapes.push({shapeId:row.shapeId,...shape});
 const w=row.detail.hoopCrossTieWitness;
 if(!w)return;
 const {indices:[hi,ti],hoopSegment:i,tieSegment:j}=w;
 const tie=p.crossTies.pieces.find(t=>t.mark===w.mark);
 const position=k=>row.first+k*row.spacing;
 const hh=hoop.path.points.slice(i,i+2).map(([x,y,z])=>[position(hi)+x,y,z]);
 const tt=tie.points.slice(j,j+2).map(v=>[position(ti)+tie.planeOffset,...v]);
 const r=segmentClosest(...hh,...tt);
 const global=([a,b],f)=>row.origin.map((value,k)=>value+
  [x,y,z].reduce((sum,axis,i)=>sum+axis[k]*(a[i]+f*(b[i]-a[i])),0));
 const linear=hoop.path.segmentErrors[i]===0&&tie.segmentErrors[j]===0;
 row.hoopCrossTie={id:row.id,kind:'hoop-cross-tie',mark:w.mark,hoopLevel:hi,tieLevel:ti,
  lowerBound:row.detail.hoopCrossTieClearanceLowerBound,upperBound:w.upperBound,
  ...(linear?{hoopXYZ:global(hh,r.s),tieXYZ:global(tt,r.t)}:{})};
 // Chord points are for locating the critical bend in a drawing. The
 // bounds, not the distance between these points, govern curved paths.
 return {id:row.id,mark:w.mark,hoopChordXYZ:global(hh,r.s),tieChordXYZ:global(tt,r.t),
  hoopSegment:i,tieSegment:j,hoopSagitta:hoop.path.segmentErrors[i],tieSagitta:tie.segmentErrors[j]};
}

export function panelWitness(node,assembly){
 const rows=assembly.checks.filter(c=>c.barId?.startsWith('B')&&Number.isFinite(c.clearanceLowerBound));
 if(!rows.length)return null;
 const r=rows.reduce((a,b)=>a.clearanceLowerBound<=b.clearanceLowerBound?a:b);
 return {id:node,kind:'panel-beam-bar',bar:r.barId,mark:r.witness?.transverseMark,
  level:r.witness?.stationIndex,station:r.witness?.stationPlane,segment:r.witness?.transverseSegment,
  lowerBound:r.clearanceLowerBound,upperBound:r.clearanceUpperBound};
}
