// C38 geometry sensitivity only. Local axes [panel height,X,Y], mm.
import {bentBarPath3d} from '../../src/design/rc/bentBarPath3d.js';
const {abs,max,min,hypot,sqrt,PI}=Math;
const D=15.9,core=337.8,G=80/3,eps=1e-7;
const need=(ok,message)=>{if(!ok)throw Error('RC38_HOOK_'+message)};
const near=(a,b)=>abs(a-b)<eps;

function pathMm(segments,diameter,maxAngle=PI/24){
 const p=bentBarPath3d(segments,{maxAngle});
 need(p.status==='OK'&&p.checks.every(t=>t.status==='OK'),'PATH');
 const units={length:'mm'};
 return {...p,units,reportSummary:{...p.reportSummary,units},diameter};
}

export function signs38(node){
 need(/^N[123][01][012]$/.test(node),'NODE');
 return [node[2]==='1'?-1:1,node[3]==='2'?-1:1];
}

export function mirror38(p,[a,b]){
 need(abs(a)===1&&abs(b)===1,'MIRROR');
 const f=([h,x,y])=>[h,a*x,b*y];
 const body=p.primitives.map(t=>t.kind==='line'
  ?{kind:'line',start:f(t.start),end:f(t.end)}
  :{kind:'arc',center:f(t.center),u:f(t.u),v:f(t.v),radius:t.radius,sweep:t.sweep});
 const res=pathMm(body,p.diameter);
 need(near(res.centerlineLength,p.centerlineLength)&&res.points.length===p.points.length&&
   res.points.every((q,i)=>q.every((v,j)=>near(v,f(p.points[i])[j]))),'ISOMETRY');
 return res;
}

// Same exterior reach of the bend's outside surface as the reference
// straight bar end. A full-width return leg would be outside this scope.
export function beamHook38(rod,{angle=180,R=87}={}){
 need(/^B[XY]/.test(rod.id)&&near(rod.path.diameter,D)&&rod.seg.length===2,'BAR');
 need([90,180].includes(angle)&&R>=3.5*D&&R<core-D/2,'BEND');
 const i=rod.id.startsWith('BX')?1:2,j=3-i;
 const q=rod.seg.find(v=>near(abs(v[i]),core)),start=rod.seg.find(v=>v!==q);
 need(q&&near(abs(q[j]),55)&&near(q[j],start[j])&&near(q[0],start[0])&&near(start[i]*Math.sign(q[i]),-400),'END');
 const b=Math.sign(q[i]),c=Math.sign(q[j]),axis=(s,t)=>i===1?[s*b,t*c]:[t*c,s*b];
 const pos=(s,t)=>[q[0],...axis(s,t)];
 const x=core-D/2-R,y=55+R;
 const a={kind:'arc',center:pos(x,y),u:[0,...axis(0,-1)],v:[0,...axis(1,0)],radius:R,sweep:angle*PI/180};
 const l=angle===180?max(4*D,60):12*D;
 const tail=angle===180?[pos(x,y+R),pos(x-l,y+R)]:[pos(x+R,y),pos(x+R,y+l)];
 const path=pathMm([{kind:'line',start,end:pos(x,55)},a,{kind:'line',start:tail[0],end:tail[1]}],D,PI/36);
 need(near(path.primitives[2].length,l)&&near((b>0?path.bounds.max[i]:-path.bounds.min[i])+D/2,core),'REACH');
 return path;
}

// Necessary conditions for any planar constant-radius 90° hook with a
// straight tail, anywhere within the panel. Inclination and radius can
// differ in the two bars. No conclusion for shorter reach or a moved hoop.
export function ninetyLimits38({rows,corner,exteriorSide,flatHalf}){
 const y=core-D/2,rMin=3.5*D,tail=12*D;
 const limit=G+(D+25.4)/2,dc=sqrt(limit**2-(y-corner)**2),maxSide=corner-dc;
 need(corner+dc>y&&flatHalf>=maxSide,'SIDE_BLOCK');
 const rr=G+(D+22.2)/2,r=sqrt(rr**2-(exteriorSide-y)**2);
 const free=rows.map(({h,H})=>max(H[0]-r,h-H.at(-1)-r,
   ...H.slice(1).map((x,i)=>x-H[i]-2*r)));
 const U=max(...free),sin=U/tail,cos=sqrt(1-sin**2),tan=sin/cos;
 const outEnd=55+(rMin+tail)*cos,inPlane=max(0,110-2*rMin*cos);
 const inAxial=110*tan,inUpper=hypot(inAxial,inPlane);
 need(U>0&&sin<1&&outEnd>maxSide&&inUpper<G+D,'NOT_EXCLUDED');
 return {y,rMin,tail,corner,maxSide,flatHalf,exteriorSide,pitchCap:max(...rows.map(t=>t.h/6)),
   r,freeHeight:U,maxAbsSin:sin,minAbsCos:cos,outEnd,inPlane,inAxial,inUpper,inRequired:G+D,
   scope:'FULL_REACH_STRAIGHT_12DB_WITHIN_PANEL_PLANAR_90_REFLECTED_EXTERIOR'};
}
