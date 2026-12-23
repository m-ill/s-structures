// Sufficient Coulomb check for the specified load, not the ultimate resistance.
// For a centered rectangle, t = H/A + (T/J)(-y,x) integrates to H and T.
// ||t|| - (mu/FS)q is convex for affine t and q. Its maximum on the rectangle
// is attained at a vertex. A failed trial field alone does not prove sliding.
export function fullContactTraction({contact, ledger, reaction, effectiveFriction}) {
  const base = {method:'full-contact-affine-traction', capacityQualified:false,
    designTransferAllowed:false, methodReviewRequired:true, units:{traction:'kPa', force:'kN', moment:'kN.m', length:'m'}};
  const nc = reason => ({...base, status:'NOT_CHECKED', reason});
  const points = contact?.polygon, plane = contact?.pressurePlane;
  if (!contact?.ok || contact.contact !== 'full' || !Array.isArray(points) || points.length !== 4
    || points.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite))
    || !Array.isArray(plane) || plane.length !== 3 || !plane.every(Number.isFinite))
    return nc('SLIDING_FULL_CONTACT_RECTANGLE_REQUIRED');
  const {totalN:N, totalMx:Mx, totalMy:My, totalMz:T} = ledger ?? {};
  const {rx:Hx, ry:Hy} = reaction ?? {};
  if (!ledger?.ok || ![N,Mx,My,T,Hx,Hy,effectiveFriction].every(Number.isFinite)
    || !(N > 0 && effectiveFriction > 0 && effectiveFriction <= 1))
    return nc('SLIDING_CONCURRENT_ACTIONS_REQUIRED');
  const a = Math.abs(points[0][0]), b = Math.abs(points[0][1]);
  if (!(a > 0 && b > 0) || points.some(([x,y]) => Math.abs(x) !== a || Math.abs(y) !== b)
    || new Set(points.map(([x,y]) => Math.sign(x)+','+Math.sign(y))).size !== 4)
    return nc('SLIDING_FULL_CONTACT_RECTANGLE_REQUIRED');

  const A = 4*a*b, Ix = A*b*b/3, Iy = A*a*a/3, J = Ix+Iy;
  const [q0,qx,qy] = plane;
  const matches = (x,y) => Number.isFinite(x) && Math.abs(x-y) <= 1e-9*Math.max(1,Math.abs(y));
  if (!Number.isFinite(J) || !(J > 0) || !matches(A*q0,N) || !matches(Ix*qy,Mx) || !matches(-Iy*qx,My))
    return nc('SLIDING_NORMAL_EQUILIBRIUM_REQUIRED');
  const vertices = points.map(([x,y]) => {
    const tx = Hx/A - T*y/J, ty = Hy/A + T*x/J, pressure = q0+qx*x+qy*y;
    const demand = Math.hypot(tx,ty), capacity = effectiveFriction*pressure;
    return {x,y,tx,ty,pressure,demand,capacity,ratio:demand/capacity};
  });
  if (vertices.some(v => v.capacity <= 0 || !Object.values(v).every(Number.isFinite)))
    return nc('SLIDING_STRICTLY_POSITIVE_PRESSURE_REQUIRED');

  // Integrate the recovered linear coefficients from the four vertices.
  const sum = fn => vertices.reduce((s,v) => s+fn(v),0);
  const recovered = {Hx:A*sum(v => v.tx)/4, Hy:A*sum(v => v.ty)/4,
    T:A*sum(v => v.x*v.ty-v.y*v.tx)/12};
  if (!matches(recovered.Hx,Hx) || !matches(recovered.Hy,Hy) || !matches(recovered.T,T))
    return nc('SLIDING_TRACTION_EQUILIBRIUM_REQUIRED');
  const governing = vertices.reduce((x,y) => x.ratio >= y.ratio ? x : y);
  return {...base, status:'CALCULATED', admissible:governing.ratio <= 1,
    area:A, polarMoment:J, vertices, governing, recovered, effectiveFriction};
}
