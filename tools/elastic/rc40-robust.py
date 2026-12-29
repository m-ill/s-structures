"""C40. Section bounds in mm, MPa, kN and kN m at fixed C39 actions.
Run python -I -B -S tools/elastic/rc40-robust.py <C39-raw.json>.
No material switch, torsion waiver, beam cap or reduction in V_e.
"""
import argparse
import json
import math
from functools import lru_cache
from pathlib import Path

C39 = '960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb'
AREA = {22: 387.1, 25: 506.7, 29: 642.4}
K = 27.2 * 900 / 1000
E = 5.0


def need(ok, key):
    if not ok:
        raise ValueError(key)


def read_rows(raw):
    obj = json.loads(Path(raw).read_bytes())
    need(obj['source'] == C39 and obj['schema'] == 'C39', 'C39 reference')
    rows = obj['rows']
    ids = {f'C{f}{i}{j}' for f in (1, 2, 3) for i in (0, 1) for j in (0, 1, 2)}
    seen, shared, cases = set(), {}, {}
    for r in rows:
        k = r['id'], r['i'], r['route'], r['axis']
        name, i, method, axis = k
        need(name in ids and type(i) is int and 0 <= i < 100, k)
        need(method in ('direct', 'sway') and axis in ('X', 'Y') and k not in seen, k)
        need(all(math.isfinite(r[s]) for s in ('T', 'Pu', 'Vu', 'L', 'delta', 'e')), k)
        need(r['Vu'] >= 0 and r['Pu'] > 0 and r['T'] >= 0, k)
        need(isinstance(r['combo'], str) and r['combo'] and r['e'] in (0, .05, -.05), k)
        need(abs(r['L'] - [3.2525, 2.28, 2.25][int(name[1])-1]) < 1e-7, k)
        q = r['combo'], r['e']
        need(cases.setdefault(i, q) == q, k)
        v = r['T'], r['Pu'], r['L']
        need(shared.setdefault(k[:-1], v) == v, k)
        seen.add(k)
    need(len(seen) == 7200 and len(set(cases.values())) == 100, 'coverage')
    return rows


def positions(a, m, c, b, c22=None, b22=None):
    # Rotate actual bars, not equivalent diameters. The two projected
    # mid-face layers each contain exactly one D22 and one D25.
    group = [(a, a, 29), (m, 0, 25), (c, b, 25),
             (c if c22 is None else c22, -(b if b22 is None else b22), 22)]
    bars = []
    for _ in range(4):
        bars.extend(group)
        group = [(-z, y, d) for y, z, d in group]
    need(len(set((y, z) for y, z, _ in bars)) == 16, 'duplicate bars')
    need(all(abs(q) <= 370 for row in bars for q in row[:2]), 'outside search')
    size = sum(AREA[d] for _, _, d in bars)
    need(8100 <= size <= 48600, 'longitudinal area')

    return bars


def layout(*params):
    bars = positions(*params)

    def projected(i, sign):
        return tuple(sorted((450+sign*r[i], AREA[r[2]]) for r in bars))
    layer = projected(0, 1)
    need(all(projected(i, s) == layer for i in (0, 1) for s in (-1, 1)), 'symmetry')
    need(sorted(A for _, A in layer[:3]) == [506.7, 642.4, 642.4], 'outer layer')
    need(layer[3][0]-layer[2][0] > 2*E, 'layer separation')
    return layer


def fs(x, c, fy):
    return min(fy, max(-400, 660*(x/c-1)))


def tension_boundary(layer, fy, relative, gap=0.):
    # Test whether c <= x_i+delta+gap can occur. At gap=0, this
    # includes first possible tension in outer bar i.
    # Drop displaced concrete and take the shallowest other bars.
    # For delta < relative-E their lower bound is stationary.
    # Thereafter bound the derivative, including all active subsets.
    results = []
    for i, (x, A) in enumerate(layer[:3]):
        others = layer[:i] + layer[i+1:]
        penalty = A*gap + sum(G*max(x-y+relative+gap, 0) for y, G in others)
        derivative = K - .66*penalty/(x-E+gap)**2
        need(derivative > 0, 'nonmonotone boundary')
        t = x+E+gap
        P = K*t - (A*fs(x+E, t, fy) + sum(G*fs(y+E-relative, t, fy) for y, G in others))/1000
        results.append(P)
    return max(results)


def group(layer):
    out = {}
    for y, A in layer:
        out[y] = out.get(y, 0) + A
    return tuple(out.items())


def bracket(bars, P, fy):
    # The actual equilibrium can be discontinuous at x=0.8c. Bracket
    # ALL its roots between monotone surrogate equations. Each root of
    # a surrogate is unique. The displacement mask can only shrink.
    def bisect(dx, cover):
        def f(c):
            return K*c - sum(A*fs(y+dx, c, fy) for y, A in bars)/1000 - cover - P
        l, r = 50., 220.
        need(f(l) < 0 < f(r), 'neutral axis outside search')
        for _ in range(31):
            t = (l+r)/2
            if f(t) < 0:
                l = t
            else:
                r = t
        return l, r
    lo = bisect(-E, 0)[0]
    hi = 220.
    for _ in range(3):
        mask = sum(.034*A for y, A in bars if y-E <= .8*hi)
        hi = bisect(E, mask)[1]
    need(0 < lo <= hi, 'neutral axis bracket')
    return lo, hi


def moment_bound(bars, P):
    # Upper envelope over bar shifts, both bending signs and every
    # possible stress-block branch. Reducing about z preserves equilibrium.
    lo, hi = bracket(bars, P, 500)
    def upper(z):
        c = min(hi, max(lo, z/.8))
        moment = P*(450-z)+K*c*(z-.4*c)
        for y, A in bars:
            x1, x2 = y-E, y+E
            g = fs(x1, hi, 500) + (34 if x2 <= .8*lo else 0)
            h = fs(x2, lo, 500) + (34 if x1 <= .8*hi else 0)
            moment += A*max((x1-z)*g, (x1-z)*h, (x2-z)*g, (x2-z)*h)/1000
        return moment/1000
    ref = [.8*lo, .8*hi, .4*(lo+hi)] + [x+u for x, _ in bars[:2] for u in (-E, E)]
    return min(map(upper, ref)), lo, hi


@lru_cache(None)
def pieces(bars, shift, fy):
    # Independent exact equilibrium on each interval K*c + F - G/c = P.
    # Keep both roots when a displaced steel layer produces a downward jump.
    pts = {50., 220.}
    for y, _ in bars:
        x = y+shift
        pts.update(t for t in (x, x/.8, x*660/(660+fy), x*660/260) if 50 < t < 220)
    pts = sorted(pts)
    parts = []
    for l, h in zip(pts, pts[1:]):
        c, f, g = (l+h)/2, 0., 0.
        for y, A in bars:
            x = y+shift
            if x <= .8*c:
                f -= .034*A
            s = fs(x, c, fy)
            if -400 < s < fy:
                f += .66*A
                g += .66*A*x
            else:
                f -= A*s/1000
        parts.append((l, h, f, g))
    return parts


def exact(bars, P, shift, fy):
    solutions = []
    for l, h, F, G in pieces(bars, shift, fy):
        b = P-F
        rad = math.sqrt(b*b+4*K*G)
        c = (b+rad)/(2*K) if b >= 0 else 2*G/(rad-b)
        if not l <= c <= h:
            continue
        N, M, Q, T = K*c, K*c*(450-.4*c), 0., 0.
        for y, A in bars:
            x = y+shift
            f = A*(fs(x, c, fy)+(34 if x <= .8*c else 0))/1000
            N -= f
            M += f*(x-450)
            if x > c:
                Q += A*x
                T += A
        if abs(N-P) < 1e-6:
            solutions.append((M/1000, Q/T, c))
    need(solutions, 'no root')
    return solutions


def resistance(M, P, r, d, hoop, L=None, extra=0):
    S, p, Av, pitch = hoop
    L = r['L'] if L is None else L
    Q = max(r['Vu'], 2*M/L + extra)*1000
    T = abs(r['T'])*1e6
    tau = T*p/(1.7*S*S)
    q = T/(.75*500*.85*S)
    at = pitch*q
    need(0 <= at < 397.2 <= Av and tau*tau < 10, 'torsion outside trial')
    stress = math.hypot(Q/(900*d), tau)/math.sqrt(10)
    flow = (Q*pitch/(375*d)+at)/Av
    residual = Q*pitch/(375*d*(Av-at))
    transverse = at/397.2
    ceiling = Q/(.75*.2*(1-40/250)*40*900*d)
    spacing = pitch/min(300, d/4)
    minimum = max(.35, math.sqrt(40)/16)*900*pitch/(500*Av)
    peak = max(stress, flow, residual, transverse, ceiling, spacing, minimum)
    required = max(Q/(900*math.sqrt(10-tau*tau)), Q*pitch/(375*(Av-at)),
                   Q/(.75*.2*(1-40/250)*40*900), 4*pitch)
    smax = min(300, d/4, Av/(Q/(375*d)+q), 397.2/q if q else math.inf,
               Av*500/(max(.35, math.sqrt(40)/16)*900))
    return dict(ratio=peak, stress=stress, flow=flow, residual=residual, outerPair=transverse,
                ceiling=ceiling, spacing=spacing, minimum=minimum, Ve=Q/1000, dReq=required, sMax=smax)


def plastic(bars, z):
    # F in N, lengths in mm. Ignore compatibility and allow all steel
    # and concrete stress states within the same limits as C39.
    return (15300*z*z+sum(A*max(400*(z-y+E), 500*(y+E-z)) for y, A in bars))/1e6


# Same C39 layered projection in both directions. Use the actual
# fy=400 equilibrium, retaining the fixed-437 screen separately.
LEGACY = ((123.4, 2298.2), (201, 506.7), (295.5, 1013.4), (450, 1013.4),
          (604.5, 1013.4), (699, 506.7), (776.6, 2298.2))


def old_m(P):
    z = 123.4+5/9
    return plastic(LEGACY, z)+P*(450-z)/1000


def audit(rows, a=350, m=350, c=253, b=173, c22=None, b22=None, S=590000,
          p=3200, Av=590, s=97, upper_s=75, jig=1, depth=13, detail=None):
    need(0 < S < 810000 and 0 < p <= 4500 and 397.2 <= Av <= 794.4, 'hoop properties')
    need(0 < s <= 133.2 and 0 < upper_s <= 133.2, 'spacing')
    need(0 <= jig <= E and E <= depth <= 13, 'position tolerance')
    lay = layout(a, m, c, b, c22, b22)
    bars = group(lay)
    xy = positions(a, m, c, b, c22, b22)
    z = lay[0][0]+5/9
    plastic_part = plastic(bars, z)
    # Distinct physical layouts per axis, each reversed at the other end.
    # Only a D29 and a D25 of the first face move +5, all others -5.
    shifted, used = [], set()
    for i, (y, A) in enumerate(lay):
        move = i < 3 and A not in used
        shifted.append((y+(E if move else -E), A))
        used.add(A)
    forward = group(sorted(shifted))
    reverse = group(sorted((900-y, A) for y, A in shifted))
    d = sum(x*A for x, A in lay[3:])/sum(A for x, A in lay[3:])
    dlo, dhi = d-depth, d+depth
    low, high = min(r['Pu'] for r in rows), max(r['Pu'] for r in rows)
    guards = [tension_boundary(lay, fy, 2*jig) for fy in (400, 500)]
    independent = tension_boundary(lay, 400, 2*E)
    t0, t1 = 0., 2*E
    for _ in range(36):
        trial = (t0+t1)/2
        if tension_boundary(lay, 400, trial) < low:
            t0 = trial
        else:
            t1 = trial
    c_upper = bracket(bars, high, 500)[1]
    inner_min = lay[3][0]-E
    need(low > max(guards) and inner_min > c_upper, ('tension set', low, guards, inner_min, c_upper))
    gap, right = 0., 1.
    for _ in range(36):
        mid = (gap+right)/2
        if tension_boundary(lay, 400, 2*jig, mid) < low-1e-8:
            gap = mid
        else:
            right = mid
    samples = [[move, max(y for y, _ in lay[:3])+move, min(q[2] for q in exact(bars, low, move, 400))]
               for move in (-E, 0, E)]
    cached, summary = {}, {}
    extra_roots, roots, largest = 0, 0, 0.
    min_four = min(r['L']*1000 for r in rows)-4*dhi
    def record(kind, val, r):
        q = summary.setdefault(kind, dict(rows=0, over=0, ratio=0., floorNG=[0]*3, byFloor=[0.]*3))
        q['rows'] += 1
        f = int(r['id'][1])-1
        q['over'] += val > 1
        q['floorNG'][f] += val > 1
        q['byFloor'][f] = max(q['byFloor'][f], val)
        if val > q['ratio']:
            q.update(ratio=val, critical=[r['id'], r['i'], r['route'], r['axis']])
    peaks, pitch_cap, recovered, added = {}, [300.]*3, 0, 0
    coupling = (0.,)
    free_d = 900.
    for r in rows:
        P = r['Pu']
        if P not in cached:
            refined, lo, hi = moment_bound(bars, P)
            M = plastic_part + P*(450-z)/1000
            for fy in (400, 500):
                for shift in (-E, 0, E):
                    values = exact(bars, P, shift, fy)
                    roots += len(values)
                    extra_roots += len(values)-1
                    for mt, dt, ct in values:
                        need(abs(dt-d-shift)<1e-6 and mt <= M+1e-8, 'depth or plastic bound')
                        if fy == 500:
                            need(lo-1e-8 <= ct <= hi+1e-8 and mt <= refined+1e-8, 'enclosure')
                            largest = max(largest, mt)
                        cross = 0.
                        for u, v, diam in xy:
                            y = 450+u+shift
                            cross += v*AREA[diam]*(fs(y, ct, fy)+(34 if y <= .8*ct else 0))
                        coupling = max(coupling, (abs(cross)/1e6, P, fy, shift, mt, ct))
            alt = [max(m0 for m0, _, _ in exact(t, P, 0, 500)) for t in (forward, reverse)]
            dt = min(q[1] for t in (forward, reverse) for q in exact(t, P, 0, 400))
            need(max(alt) <= M+1e-8 and max(alt) <= refined+1e-8, 'loose-layout moment')
            cached[P] = M, refined, sum(alt)/2, dt
        M, refined, alt_m, alt_d = cached[P]
        f = int(r['id'][1])-1
        L, T = r['L'], r['T']
        pitch = s if not f else upper_s
        hoop = S, p, Av, pitch
        old_hoop = (603111.84566464, 3033.05882068113, 794.38054197538, 100)
        old_d = min(d0 for _, d0, _ in exact(LEGACY, P, 0, 400))-13
        old = resistance(old_m(P), P, r, old_d, old_hoop)
        fixed = resistance(old_m(P), P, r, 437, old_hoop)
        need((old['ratio'] > 1) == (fixed['ratio'] > 1), 'C39 depth baseline')
        val = resistance(M, P, r, dlo, hoop)
        record('reference437', fixed['ratio'], r)
        record('reference400', old['ratio'], r)
        record('candidate', val['ratio'], r)

        def ratio(moment=M, d0=dlo, capacity=Av, interval=pitch, clear=L, extra=0):
            return resistance(moment, P, r, d0, (S, p, capacity, interval), clear, extra)['ratio']
        tests = dict(refinedRatio=ratio(moment=refined), fixed437=ratio(d0=437),
                     outerOnly=ratio(capacity=397.2), fourLegs=ratio(capacity=790),
                     pitchPlusThree=ratio(interval=pitch+3), pitchPlusFour=ratio(interval=pitch+4),
                     clearMinusTen=ratio(clear=L-.010), freeShiftRatio=ratio(moment=alt_m, d0=alt_d))
        for k, x in tests.items():
            record(k, x, r)
        record('all100', ratio(interval=100), r)
        record('depthMinusOne', ratio(d0=dlo-1), r)
        record('addedPDelta', ratio(extra=abs(P*r['delta']/L)), r)
        pitch_cap[f] = min(pitch_cap[f], val['sMax'])
        free_d = min(free_d, alt_d)
        for k, x in {**val, 'Mpr':M}.items():
            if k != 'sMax':
                peaks[k] = max(peaks.get(k, 0), x)
        recovered += old['ratio']>1 and val['ratio']<=1
        added += old['ratio']<=1 and val['ratio']>1
        if detail is not None:
            detail.append(dict(id=r['id'], combo=r['combo'], i=r['i'], method=r['route'], axis=r['axis'],
                               offset=r['e'], P=P, T=T, L=L, Vu=r['Vu'], Mpr=M, d=dlo, s=pitch,
                               oldD=old_d, old=old['ratio'], **val, refinedMpr=refined, freeShiftD=alt_d, **tests))
    ref = summary['reference437']
    need(ref['floorNG'] == [0, 2400, 2400] and abs(ref['ratio']-1.260532)<1e-6, 'baseline')
    return dict(source=C39, axialKN=[low, high], fy400Guard=guards[0], fy500Guard=guards[1],
                minCompressionGap=gap, fy400Samples=samples,
                independentGuard=independent, independentProved=low>independent, innerMin=inner_min,
                relativeProofLimit=t0, freeMinD=free_d,
                maxOrthogonalKNm=dict(zip(('absM','P','fy','shift','M','neutral'), coupling)),
                cUpper=c_upper, area=sum(G for _, G in bars), d=d, dlo=dlo, dhi=dhi, fourDReserve=min_four,
                datum=dict(a=a, m=m, c=c, b=b, c22=c22, b22=b22, s=s, upper_s=upper_s, S=S, p=p,
                           Av=Av, jig=jig, err=E, depth=depth), cases=len(cached), roots=roots,
                extraRoots=extra_roots, largestSampleM=largest, peaks=peaks, sMax=pitch_cap,
                dReserve=dlo-peaks['dReq'], checks=summary, recovered=recovered, added=added,
                frameReanalysed=False, adopted=False, designTransferAllowed=False,
                fabricationApproved=False, sourceRowsReclassified=0, engineeringQualification='NOT_ESTABLISHED')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('raw')
    for name in ('a', 'm', 'c', 'b', 'c22', 'b22', 'S', 'p', 'Av', 's', 'upper-s', 'jig', 'depth'):
        ap.add_argument('--'+name, type=float, default=argparse.SUPPRESS)
    ap.add_argument('--detail', type=Path)
    args = vars(ap.parse_args())
    rows = read_rows(args.pop('raw'))
    path = args.pop('detail')
    result = []
    summary = audit(rows, **args, detail=result if path else None)
    if not args:
        checks = summary['checks']
        counts = dict(reference400=4800, candidate=0, outerOnly=7200, fourLegs=0, refinedRatio=0,
                      fixed437=7200, pitchPlusThree=80, pitchPlusFour=592,
                      clearMinusTen=48, freeShiftRatio=96, all100=4800)
        for k, n in counts.items():
            need(checks[k]['rows'] == 7200 and checks[k]['over'] == n, k)
        need(summary['recovered'] == 4800 and summary['added'] == 0, 'delta')
        need(abs(checks['candidate']['ratio']-.9972723374)<1e-7, 'peak')
        need(summary['minCompressionGap'] > .239 and summary['fourDReserve']>4.88, 'geometry')
        need(abs(summary['maxOrthogonalKNm']['absM']-4.529214)<1e-5, 'orthogonal moment')
    if path:
        with path.open('x', encoding='utf-8') as out:
            json.dump(dict(summary=summary, rows=result), out, separators=(',', ':'), allow_nan=False)
    print(json.dumps(summary, separators=(',', ':'), allow_nan=False))
