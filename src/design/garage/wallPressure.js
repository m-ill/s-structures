// GL depth in mm, pressure in kPa. The profile starts at ground level,
// which can be above the slab. Integrate the clipped piecewise-linear load.
const finite=(...xs)=>xs.every(Number.isFinite);
const mix=(a,b,x)=>a.pressure+(b.pressure-a.pressure)*(x-a.depth)/(b.depth-a.depth);

function slice(profile,top,bottom) {
  if (!Array.isArray(profile) || profile.length<2 || !finite(top,bottom) || bottom<=top ||
      profile.some((p,i)=>!finite(p?.depth,p?.pressure) || p.pressure<0 || (i && p.depth<=profile[i-1].depth)) ||
      (profile[0].depth>top && profile[0].depth!==0) || profile.at(-1).depth<bottom) return;
  const part=top<0 && profile[0].depth===0 ? [{depth:top,pressure:0},{depth:Math.min(0,bottom),pressure:0}]:[];
  for (let i=1;i<profile.length;i++) {
    const a=profile[i-1],b=profile[i],lo=Math.max(top,a.depth),hi=Math.min(bottom,b.depth);
    if (lo>=hi) continue;
    if (!part.length || (i===1 && part.at(-1).depth===lo)) part.push({depth:lo,pressure:mix(a,b,lo)});
    part.push({depth:hi,pressure:mix(a,b,hi)});
  }
  return part;
}

function integrate(part,end=part.at(-1).depth) {
  const start=part[0].depth;
  let force=0,first=0;
  for (let i=1;i<part.length;i++) {
    const a=part[i-1],b=part[i],z=Math.min(end,b.depth);
    if (a.depth===b.depth) continue;
    if (z<=a.depth) break;
    const len=(z-a.depth)/1000, p=a.pressure, q=mix(a,b,z), w=.5*(p+q)*len;
    first+=w*(a.depth-start)/1000+len*len*(p+2*q)/6;
    force+=w;
  }
  return {force,first};
}

// Signed hogging moments are negative. This is equilibrium with known boundary
// moments, and does not estimate the rotational stiffness of a slab support.
export function wallStripForces(profile,span) {
  const {top,bottom,Mtop,Mbottom}=span||{};
  const part=slice(profile,top,bottom);
  if (!part || !finite(Mtop,Mbottom)) return null;
  const {force,first}=integrate(part), L=(bottom-top)/1000;
  const Vtop=force+(Mbottom-Mtop-first)/L, Vbottom=force-Vtop;
  const at=depth=>{
    if (!finite(depth) || depth<top || depth>bottom) return;
    const z=(depth-top)/1000,q=integrate(part,depth),V=Vtop-q.force;
    return {V,M:Mtop+V*z+q.first};
  };
  let lo=top,hi=bottom;
  for (let k=0;k<50;k++) {
    const mid=(lo+hi)/2;
    if (at(mid).V>0) lo=mid;
    else hi=mid;
  }
  const peakDepth=(lo+hi)/2;
  if (!finite(force,first,Vtop,Vbottom,at(peakDepth).M)) return null;
  return {force,first,Mtop,Mmid:at(peakDepth).M,Mbottom,Vtop,Vbottom,peakDepth,at,
    equilibrium:{V:Vtop+Vbottom-force,M:at(bottom).M-Mbottom}};
}

export function garageWallLoads(segment,item) {
  const {id,mark,level,a,b}=segment||{};
  const r={id,mark,level,caseId:item?.id,combination:item?.combination,loads:[],holds:[],
    resultant:null,centroid:null,designTransferAllowed:false,scope:'lateral-reference'};
  const zone=Array.isArray(item?.zones) && item.zones.find(z=>z?.level===level);
  const part=zone && slice(item.profile,zone.top,zone.bottom);
  const length=Array.isArray(a)&&Array.isArray(b)&&finite(a[0],a[1],b[0],b[1]) ?
    Math.hypot(b[0]-a[0],b[1]-a[1]):0;
  if (!part || !mark || mark!==item?.mark || !(length>0) || !finite(length)) {
    r.holds.push('벽체 형식·구간·토압도 확인');
    return r;
  }
  const {force,first}=integrate(part), h=zone.bottom-zone.top;
  if (!finite(force*length,first*length,h*force*length)) {
    r.holds.push('토압·길이 수치 범위 확인');
    return r;
  }
  r.loads=part.map(p=>({...p,height:zone.bottom-p.depth}));
  r.centroid=force>0?h-1000*first/force:null;
  r.resultant=force*length/1000;
  r.length=length;
  r.baseMoment=(force*h/1000-first)*length/1000;
  r.units={depth:'mm',height:'mm',centroid:'mm above base',pressure:'kPa',resultant:'kN',baseMoment:'kN·m'};
  if (item.kind==='panel' && Math.abs(length-item.width)>1)
    r.holds.push('실제 유효폭·부벽·지지조건 확인');
  if (segment.t!==item.schedule?.thickness) r.holds.push('도면 두께와 일람 불일치');
  r.holds.push('토압 작용면·지하수위·동시 하중조합 확인');
  return r;
}

// Some diagrams sample pressures only at analysis nodes. Preserve the
// continuous solution separately, particularly at a step in pressure at GL.
export function sampledWallStrip(profile,span,n) {
  if (!Number.isInteger(n) || n<1 || n>500) return;
  const {top,bottom}=span||{};
  if (!slice(profile,top,bottom)) return;
  const nodes=Array.from({length:n+1},(_,i)=>{
    const depth=i===n?bottom:top+(bottom-top)*i/n;
    const j=profile.findIndex(p=>p.depth>=depth);
    const pressure=j===0?(depth<profile[0].depth?0:profile[0].pressure):mix(profile[j-1],profile[j],depth);
    return {depth,pressure};
  });
  const strip=wallStripForces(nodes,span);
  if (!strip) return;
  return {...strip,peak:Math.max(...nodes.map(p=>strip.at(p.depth).M)),divisions:n};
}
