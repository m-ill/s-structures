// Independent check on changing only the centre crosstie alpha, all C40
// acceptance conditions retained. Geometric comparison only; units mm.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {cage,params}=await import(pathToFileURL(resolve('tools/elastic/rc40-cage.mjs')));
const {abs,asin,sin,sqrt,hypot,max,min,PI}=Math;
const {P,m,tail}=params,T=(25.4+15.9)/2,a=P-m-T;
const G=80/3,D=15.9,delta=2;
const alpha=R=>asin(1-a/(R-T))*180/PI;
const Rof=degrees=>T+a/(1-sin(degrees*PI/180));
const H=R=>sqrt(a*(2*(R-T)-a));
const hx=R=>205+R-H(R);
// x along the inward edge from the hook arc to the centre tail, y
// toward the stem of the centre crosstie, when reverse=true.
const hook=cage(params,true)[1].primitives[1];
const u=R=>P-R+(R-tail)/sqrt(2)+hook.center[1];
const v=R=>-H(R)-(R+tail)/sqrt(2)-hook.center[2];
const gap=(x,y)=>hypot(x,y)-hook.radius-D;
const at=R=>gap(u(R),v(R));
const near=(a,b)=>assert(abs(a-b)<1e-6);
near(hook.center[1],-236.43429747943057);near(hook.center[2],-163);
near(hook.radius,40);near(abs(hook.sweep),3*PI/4);
for(const R of [Rof(.8),52,53,56,63,70,82,100,113,114]){
 const path=cage({...params,alpha:alpha(R)},true)[2],tip=path.primitives[0].start;
 near(path.primitives[1].radius,R);
 // Start of arc measured from the centre of the supported bar.
 near(m+path.primitives[2].start[1],R-50);
 near(hx(R),205+path.primitives[2].start[2]);
 near(u(R),hook.center[1]-tip[1]);near(v(R),tip[2]-hook.center[2]);
}
// R<52: nominal offset R−50 cannot absorb the 2 mm relative error.
// R>=114: hx is nondecreasing because H'(R)=a/H(R) <= 1. Thus s0
// falls below the existing 133.1 limit even with five full legs.
assert(a<H(114));
const sx=100+(350-hx(114))/3;
assert(sx<133.1);
// 52 <= R <=114: u(R) and v(R) are both decreasing, u>0 and v<=u
// so the radial projection falls inside the neighbour's 135° arc.
// Each interval upper-bounds distance using separate coordinate ranges.
assert(u(114)>max(0,v(52),hook.radius+D));
let bound=-Infinity;
for(let L=52;L<114;L++){
 const h=gap(u(L),max(abs(v(L)),abs(v(L+1))));
 assert(h>=max(at(L),at(L+1))-1e-8);
 bound=max(bound,h);
}
assert(bound-delta<G);
const baseline=Rof(.8);
console.log(JSON.stringify({baseline:{R:baseline,margin:baseline-50,gap:at(baseline)},
 requiredAlpha:alpha(52),bound,radial1:bound-delta,minGap:G,hx114:hx(114),sx114:sx,
 example:{degree:3.66,margin:Rof(3.66)-50,gap:at(Rof(3.66))},changeAlphaAlone:false},null,2));