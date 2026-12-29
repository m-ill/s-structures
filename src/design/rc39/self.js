// Non-local contact within a single continuous open bar, in mm.
// A hook can clear its mate and still intersect the approach to that
// mate. Include the entire path, including both legs of every offset.
import {bentBarPath3d} from '../rc/bentBarPath3d.js';
import {segmentClosest} from '../rc/repeatedPathDistance.js';

const {abs,ceil,cos,min,sin}=Math;
export function selfGap39({diameter:d,primitives}){
 const ref=bentBarPath3d(primitives);
 if(ref.status!=='OK'||!Number.isFinite(d)||d<=0)throw Error('RC39_SELF_PATH');
 // The validated tangent is continuous and each radius is >= 2d.
 // Below 2.5d of centreline travel, the chord projection on the
 // initial tangent is at least cos(1.25) times the travel. A final
 // normal disc of radius d/2 reaches at most 1/4 of that travel
 // along that tangent. The nearby normal discs therefore cannot meet.
 const pieces=[];
 let s=0;
 for(const [index,p] of ref.primitives.entries()){
  const arc=p.kind==='arc',radius=arc?p.radius:Infinity;
  if(radius<2*d)throw Error('RC39_SELF_BEND');
  const n=ceil(p.length/min(.48*d,.04*radius)),l=p.length/n;
  if(!Number.isSafeInteger(n)||n<=0||n+pieces.length>4096)throw Error('RC39_SELF_LIMIT');
  const point=t=>arc?p.center.map((x,i)=>x+radius*(p.u[i]*cos(t*p.sweep)+p.v[i]*sin(t*p.sweep))):
   p.start.map((x,i)=>x+t*(p.end[i]-x));
  const error=arc?radius*(1-cos(abs(p.sweep)/(2*n))):0;
  let a=p.start;
  for(let j=1;j<=n;j++){
   const b=point(j/n);
   pieces.push({a,b,index,s,end:s+l,error,l});
   a=b;s+=l;
  }
 }
 // Only discard a pair when its whole station interval is local, or
 // when the distance between its starts minus both actual arc lengths
 // cannot improve the current lower bound. Include both sagitta errors.
 let low=Infinity,witness=null;
 for(let i=0;i<pieces.length;i++){
  const u=pieces[i],a=u.a;
  for(let j=i+1;j<pieces.length;j++){
   const v=pieces[j],b=v.a;
   if(v.end-u.s<2.5*d-1e-7)continue;
   const r=low+d+u.l+v.l+1e-5;
   if((a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2>r*r)continue;
   const {distance}=segmentClosest(a,u.b,b,v.b);
   const e=u.error+v.error+1e-5,gap=distance-d-e;
   if(gap<low){low=gap;witness={i:u.index,j:v.index,upper:gap+2*e}}
  }
 }
 if(!witness||!Number.isFinite(low))throw Error('RC39_SELF_MISSING');
 return {low,...witness};
}
