// Hyundai Steel, Products Guide PART 02, H Section, metric KS/JIS '90.
// Units: H, B, tw, tf, r in mm; A in cm²; Ix, Iy in cm⁴. Manufacturer
// strong-axis Ix is S-Structures Iz. These rows supply the root radius only.
const guide = 'https://www.hyundai-steel.com/kr/down/2017_ProductGuide_Part2.pdf';
const rolled = new Map([
  ['h200', [200, 100, 5.5,  8, 11,  27.16,  1840,  134, 7]],
  ['h300', [300, 150, 6.5,  9, 13,  46.78,  7210,  508, 7]],
  ['h400', [400, 200,   8, 13, 16,  84.12, 23700, 1740, 8]],
  ['h500', [500, 200,  10, 16, 20, 114.20, 47800, 2140, 8]],
]);

export function catalogRootFillet(snapshot, inputUnit) {
  const row = rolled.get(snapshot.id);
  if (!row || snapshot.version !== 1 || inputUnit !== 'mm') return null;
  if (snapshot.source?.db && snapshot.source.db !== 'legacy-section-catalog-v1') return null;
  const [H, B, tw, tf, r, area, Ix, Iy, page] = row;
  // The startup model stores a local copy of the legacy row without a db id.
  if (snapshot.name?.replaceAll('×', 'x') !== `H-${H}x${B}x${tw}x${tf}`) return null;
  const properties = snapshot.properties || snapshot;
  const equal = (value, expected) => typeof value === 'number' && Math.abs(value - expected) <= 8 * Number.EPSILON * expected;
  for (const dims of [snapshot.params, snapshot.dims].filter(Boolean)) {
    if (dims.H !== H || dims.B !== B || dims.tw !== tw || dims.tf !== tf) return null;
    if (Object.keys(dims).some(key => !['H', 'B', 'tw', 'tf'].includes(key))) return null;
  }
  if (!equal(properties.A, area * 1e-4) || !equal(properties.Iz, Ix * 1e-8) ||
      !equal(properties.Iy, Iy * 1e-8) || Number(properties.Iyz ?? 0) !== 0) return null;
  return { radius: r * 0.001, origin: 'hyundai-steel-metric-h', reference: guide + '#page=' + page };
}

// One quadrant of a root fillet is a square minus a quarter disk. In unit
// coordinates x,y measured from the disk centre, integrate x²+y² >= 1 in
// each square cell. The stored area, centroid and second moments are exact
// area integrals. Stress evaluation uses the centroid of each refined cell.
const arc = x => Math.sqrt(Math.max(0, 1 - x * x));
function primitive(x, top, bottom) {
  const x2 = x * x, x3 = x2 * x;
  const curved = bottom == null;
  const r = curved ? arc(x) : bottom;
  const a = curved ? Math.asin(x) : 0;
  const i0 = curved ? (x * r + a) / 2 : bottom * x;
  const i1 = curved ? -(r ** 3) / 3 : bottom * x2 / 2;
  const i2 = curved ? (a - x * r * (1 - 2 * x2)) / 8 : bottom * x3 / 3;
  const j0 = curved ? x - x3 / 3 : bottom ** 2 * x;
  const j1 = curved ? x2 / 2 - x2 ** 2 / 4 : bottom ** 2 * x2 / 2;
  const k0 = curved ? i0 - i2 : bottom ** 3 * x;
  return [top * x - i0, top * x2 / 2 - i1, (top ** 2 * x - j0) / 2,
    top * x3 / 3 - i2, (top ** 3 * x - k0) / 3, (top ** 2 * x2 / 2 - j1) / 2];
}

function cellMoments(x0, x1, y0, y1) {
  const moments = [0, 0, 0, 0, 0, 0];
  const split = arc(y0);
  function integrate(a, b, bottom) {
    if (!(b > a)) return;
    const left = primitive(a, y1, bottom);
    const right = primitive(b, y1, bottom);
    for (let i = 0; i < moments.length; ++i) moments[i] += right[i] - left[i];
  }
  integrate(Math.max(x0, arc(y1)), Math.min(x1, split), null);
  integrate(Math.max(x0, split), x1, y0);
  return moments;
}

export function addHRootFibers({ H, tw, tf }, r, divisions, materialId, fibers) {
  const y0 = H / 2 - tf - r, z0 = tw / 2 + r;
  for (let i = 0; i < divisions; ++i) {
    for (let j = 0; j < divisions; ++j) {
      if ((i + 1) ** 2 + (j + 1) ** 2 <= divisions ** 2) continue;
      const left = i / divisions, right = (i + 1) / divisions;
      const low = j / divisions, high = (j + 1) / divisions;
      const [a, x, y, xx, yy, xy] = cellMoments(left, right, low, high);
      const area = r * r * a;
      const IyOrigin = r * r * (z0 * z0 * a - 2 * z0 * r * y + r * r * yy);
      const IzOrigin = r * r * (y0 * y0 * a + 2 * y0 * r * x + r * r * xx);
      const product = r * r * (y0 * z0 * a + r * (z0 * x - y0 * y) - r * r * xy);
      for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const ya = sy * (y0 + r * left), yb = sy * (y0 + r * right);
        const za = sz * (z0 - r * low), zb = sz * (z0 - r * high);
        fibers.push({
          id: 'F' + (fibers.length + 1),
          y: sy * (y0 + r * x / a), z: sz * (z0 - r * y / a), area,
          materialId, region: 'root-fillet', cellType: 'fillet-cell',
          bounds: { minY: Math.min(ya, yb), maxY: Math.max(ya, yb), minZ: Math.min(za, zb), maxZ: Math.max(za, zb) },
          integration: { IyOrigin, IzOrigin, IyzOrigin: sy * sz * product },
          metadata: { radius: r, i, j, divisions },
        });
      }
    }
  }
}
