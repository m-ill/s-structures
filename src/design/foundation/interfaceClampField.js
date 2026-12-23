// Optional static field for bars crossing a rectangular concrete interface.
// Each area-proportional shear vector is spread uniformly on a nonoverlapping
// annulus about that bar. The shear resultant and torque are unchanged. Extra
// clamp tension and equal concentric bearing cancel in axial force and moment.
// This is a sufficient field under the stated idealizations, not a KDS
// interaction equation or a prediction of slip, cracking or compatibility.
export function interfaceClampField({footing, detail, normalTransfer, distribution, allocation, friction}) {
  const base = {method:'local-friction-annuli', methodReviewRequired:true, designTransferAllowed:false,
    capacityQualified:false, units:{length:'m', area:'m2', force:'kN', stress:'MPa'}};
  const nc = reason => ({...base, status:'NOT_CHECKED', reason});
  const normal = normalTransfer?.normalTransfer, forces = distribution?.barForces;
  if (normalTransfer?.status !== 'OK' || normal?.status !== 'OK' || distribution?.status !== 'CALCULATED'
      || allocation?.status !== 'OK' || friction?.status !== 'OK'
      || !Number.isFinite(normal.residual) || normal.residual > 1e-8
      || !Number.isFinite(distribution.equilibriumResidual) || distribution.equilibriumResidual > 1e-9)
    return nc('COLUMN_INTERFACE_EQUILIBRIUM_REQUIRED');
  if (!Array.isArray(forces) || !forces.length || forces.length > 100
      || forces.length !== detail?.bars?.length || forces.length !== allocation.rows?.length
      || forces.some((p,i) => p.barIndex !== i+1 || p.area !== detail.bars[i].area
        || allocation.rows[i].barIndex !== i+1 || ![p.x,p.y,p.resultant].every(Number.isFinite) || p.resultant < 0))
    return nc('COLUMN_INTERFACE_BAR_MAPPING_REQUIRED');
  const {concreteLimit, steelTensionLimit, Ec} = normal.limits ?? {};
  const {phi, mu, stressLimit} = friction;
  const {columnWidth:B,columnDepth:L} = footing;
  if (![B,L,concreteLimit,steelTensionLimit,Ec,phi,mu,stressLimit].every(x => Number.isFinite(x) && x > 0)
    || !Array.isArray(normal.strain) || normal.strain.length !== 3 || !normal.strain.every(Number.isFinite))
    return nc('COLUMN_INTERFACE_STRESS_LIMITS_REQUIRED');

  // Bound the initial pressure by the largest compression anywhere on the
  // full section in the same normalized affine strain field used by the solver.
  const [e0,ey,ez] = normal.strain;
  const peakCompression = Math.min(concreteLimit,Math.max(0,Ec*(Math.abs(ey)+Math.abs(ez)-e0)));
  const rows = [];
  for (const [i,p] of forces.entries()) {
    const outer = Math.min(B/2-Math.abs(p.x), L/2-Math.abs(p.y),
      ...forces.map((q,j) => i === j ? Infinity : Math.hypot(p.x-q.x,p.y-q.y)/2));
    // Omit a central disk of radius at least one full bar diameter. The
    // annulus therefore excludes the steel already used in the axial model.
    const inner = Math.max(detail.bars[i].diameter, 2*Math.sqrt(p.area/Math.PI));
    if (!(outer > inner && inner > 0)) return nc('COLUMN_INTERFACE_CLEAR_ANNULUS_REQUIRED');
    const area = Math.PI*(outer**2-inner**2), shear = p.resultant;
    const clamp = shear/(phi*mu), bearing = clamp/(1000*area), shearStress = shear/(1000*area);
    const reserved = allocation.rows[i];
    const barRatio = (reserved.normalRequiredArea + Math.max(reserved.frictionRequiredArea,
      clamp/(steelTensionLimit*1000)))/p.area;
    // Use a common linear budget for local bearing plus interface shear.
    // No reduction for beneficial axial compression or steel compression.
    const stressRatio = (peakCompression+bearing)/concreteLimit + shearStress/(phi*stressLimit);
    const ratio = Math.max(stressRatio,barRatio);
    if (![area,clamp,bearing,shearStress,ratio].every(Number.isFinite)) return nc('COLUMN_INTERFACE_NUMERIC_RANGE_REQUIRED');
    rows.push({barIndex:p.barIndex, inner, outer, area, shear, clamp, bearing, shearStress, barRatio, stressRatio, ratio});
  }
  const governing = rows.reduce((a,b) => a.ratio >= b.ratio ? a : b);
  return {...base, status:'CALCULATED', admissible:governing.ratio <= 1, ratio:governing.ratio,
    governingBarIndex:governing.barIndex, peakCompression, concreteLimit, shearLimit:phi*stressLimit, rows};
}
