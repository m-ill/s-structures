// The last bit of transcendental functions varies across engines. Use
// identical IEEE-754 operations in this workflow, including the frame axes
// and concrete block normals. Never round a force or a utilization for replay.
const half=Math.PI/2;
const hi=1.5707963267341256,lo=6.077100506506192e-11; // pi/2 split for small rotations

export function axes(t) {
  if (!Number.isFinite(t)||Math.abs(t)>1e6) throw new RangeError('회전각 범위 확인');
  const q=Math.round(t/half);
  const a=(t-q*hi)-q*lo,x=a*a;
  // Maclaurin on |a| <= pi/4 through orders 18 and 19.
  const c=1-x*(1/2-x*(1/24-x*(1/720-x*(1/40320-x*(1/3628800-x*(1/479001600-
    x*(1/87178291200-x*(1/20922789888000-x/6402373705728000))))))));
  const s=a-a*x*(1/6-x*(1/120-x*(1/5040-x*(1/362880-x*(1/39916800-x*(1/6227020800-
    x*(1/1307674368000-x*(1/355687428096000-x/121645100408832000))))))));
  switch (q&3) {
    case 1:return [-s,c];
    case 2:return [-c,-s];
    case 3:return [s,-c];
    default:return [c,s];
  }
}

export function cos(t) {return axes(t)[0];}
export function sin(t) {return axes(t)[1];}
export function atan2(y,x) {
  if (![x,y].every(Number.isFinite))return NaN;
  if (y===0)return (x<0||Object.is(x,-0))?(Object.is(y,-0)?-Math.PI:Math.PI):y;
  if (x===0)return y<0?-half:half;
  const u=Math.abs(y),v=Math.abs(x);
  if (u===v) return (y<0?-1:1)*(x<0?3:1)*(Math.PI/4);
  let t=u>v?v/u:u/v;
  // Two half-angles reduce the series argument to at most tan(pi/16).
  for (let i=0;i<2;i++) t/=1+Math.sqrt(1+t*t);
  let a=0;
  for (let i=27;i>=1;i-=2) a=1/i-t*t*a;
  a*=4*t;
  if (u>v) a=half-a;
  if (x<0) a=Math.PI-a;
  return y<0?-a:a;
}
export function acos(x) {return atan2(Math.sqrt((1-x)*(1+x)),x);}
export function cbrt(value) {
  if (!Number.isFinite(value)||!value) return value;
  let s=value<0?-1:1, x=Math.abs(value);
  while (x>=8) {x/=8;s*=2;}
  while (x<1) {x*=8;s/=2;}
  let r=1.5;
  for (let i=0;i<8;i++) r+=(x/(r*r)-r)/3;
  return s*r;
}
