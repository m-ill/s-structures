"""C40. Rational enclosure of the tension set with a tilted strain plane.

Use python -I -B -S tools/elastic/rc40-tilt.py <C39-raw.json>.
This identifies bars in any equilibrium in a specified transverse moment
band. It does not certify existence, biaxial resistance or construction.
"""
import argparse
import json
import math
import runpy
from fractions import Fraction as F
from pathlib import Path

core = runpy.run_path(str(Path(__file__).with_name('rc40-robust.py')))
need = core['need']
bars = [(450+x, y, F(str(core['AREA'][d]))) for x, y, d in core['positions'](350, 350, 253, 173)]
AREA = sum(A for x, y, A in bars)
Z = F(0)
ONE = F(1)
D = 2
P_MIN, P_MAX = F('43.037279'), F('589.127154')


def block(q1, q2, c1, c2):
    # t=450-y. Inside the block, (1-q)x+qt <= a=0.8c.
    # Enclose area and its first moment about t=450, positive near t=0.
    a, b = F(4, 5)*c1, F(4, 5)*c2
    shapes = []
    for u, v, swap in ((q1, q2, False), (1-q2, 1-q1, True)):
        if 900*u <= b:
            v = min(v, b/900)
            # Trapezoid. A decreases with u, as a<=400<450.
            lo = max(Z, 900*(a-450*v)/(1-v))
            hi = 900*(b-450*u)/(1-u)
            if swap:
                # lo<=405000, hence A*(450-A/1800) is increasing.
                mu = lo*(450-lo/1800)-30375000*(v/(1-v))**2
            else:
                mu = 60750000*u/(1-u)
            shapes.append((lo, hi, mu))
    u, v = max(q1, a/900), min(q2, 1-a/900)
    if u <= v:
        # Corner triangle. Its centroid satisfies t=a/(3q)<=300.
        peak = min(max(u, F(1, 2)), v)
        lo = a*a/(2*peak*(1-peak))
        hi = b*b/(2*min(u*(1-u), v*(1-v)))
        shapes.append((lo, hi, lo*(450-min(300, b/(3*u)))))
    f = F(34, 1000)
    return (min(x for x, _, _ in shapes)*f, max(x for _, x, _ in shapes)*f,
            min(x for _, _, x in shapes)*f)


def forces(x, v, A, fy, q1, q2, c1, c2, err):
    # Independent +/-err at every bar and both coordinates. Because the
    # weights are nonnegative and sum to one, |delta w|<=err as well.
    t = 450-v-x
    w1 = x+min(t*q1, t*q2)-err
    w2 = x+max(t*q1, t*q2)+err
    g = max(-400, min(fy, 660*(w1/c2-1)))
    h = max(-400, min(fy, 660*(w2/c1-1)))
    r1 = (g+(34 if 5*w2 <= 4*c1 else 0))*A/1000
    r2 = (h+(34 if 5*w1 <= 4*c2 else 0))*A/1000
    return w1, w2, r1, r2


def enclose(fy, sign, limit, gap):
    # The 90-degree copies cover the four axial projections. Reflection
    # would exchange mixed diameters, so both signs must still be tested.
    stack = [(Z, ONE, F(60), F(500))]
    force, transverse, classified = 0, 0, 0
    boxes = 0
    while stack:
        q1, q2, c1, c2 = stack.pop()
        boxes += 1
        need(boxes < 20000, 'unresolved box')
        p0, p1, mu = block(q1, q2, c1, c2)
        if p0-fy*AREA/1000 > P_MAX:
            force += 1
            continue
        edge, inner = Z, F(1000)
        for x, v, A in bars:
            y = sign*v
            w1, w2, r1, r2 = forces(x, y, A, fy, q1, q2, c1, c2, D)
            if x == 100:
                edge = max(edge, w2)
            else:
                inner = min(inner, w1)
            p0 -= r2
            p1 -= r1
            mu -= max(y*r1+D*abs(r1), y*r2+D*abs(r2))
        if p0 > P_MAX or p1 < P_MIN:
            force += 1
        elif mu > limit:
            transverse += 1
        elif 101*q2 < 1 and c1-edge > gap and inner-c2 > gap:
            classified += 1
        elif (q2-q1)*900 > c2-c1:
            q = (q1+q2)/2
            stack.extend([(q, q2, c1, c2), (q1, q, c1, c2)])
        else:
            c = (c1+c2)/2
            stack.extend([(q1, q2, c, c2), (q1, q2, c1, c)])
    need(classified > 0 and 2*(force+transverse+classified)-1 == boxes, 'box count')
    return dict(fy=fy, sign=sign, boxes=boxes, forceExcluded=force,
                transverseExcluded=transverse, classified=classified, unresolved=0)


def sample(shift, target):
    # At P_min, f=400, assume yielded inner bars, elastic outer bars
    # outside the concrete block. Eliminate tilt k with the transverse
    # moment balance. Then re-evaluate the actual block and all bar forces.
    edge = sum(A for x, _, A in bars if x == 100)
    I = sum(A*y*y for x, y, A in bars if x == 100)
    lo, hi = F(100), F(110)
    for _ in range(58):
        C = (lo+hi)/2
        k = shift*(F('24.48')*C-target)/(2065500+13770*shift+F('.66')*I/C)
        u = (100+shift+(450-shift)*k)/C-1
        p = F('24.48')*C-13770*k-F('.4')*(AREA-edge)-F('.66')*edge*u
        if p < target:
            lo = C
        else:
            hi = C
    q, c = k/(1+k), C/(1+k)
    p, _, mu = block(q, q, c, c)
    M = block(1-q, 1-q, c, c)[2]
    depth, size = Z, Z
    distances = []
    for x, v, A in bars:
        y, X = v+shift, x+shift
        w, _, f, _ = forces(X, y, A, 400, q, q, c, c, 0)
        p -= f
        mu -= f*y
        M += f*(X-450)
        if x == 100:
            distances.append((c-w)/(1-q))
        if w > c:
            depth += X*A
            size += A
    need(abs(p-target) < F(1, 10**10) and abs(mu) < F(1, 10**7), 'sample residual')
    need((min(distances) > 0) == (shift == 2), 'sample tension set')
    return dict(shift=shift, P=float(p), C=float(C), slope=float(k), mainKNm=float(M/1000),
                orthogonalKNm=float(mu/1000), minGapX=float(min(distances)), d=float(depth/size))


def report(rows):
    low = F(str(min(r['Pu'] for r in rows)))
    high = F(str(max(r['Pu'] for r in rows)))
    need(P_MIN <= low <= high <= P_MAX, 'P range')
    need(AREA == F('8171.6') and len([x for x, _, _ in bars if x == 100]) == 3, 'section')
    # c<=60: the strip width is at most 96. All bars at w>=98 have
    # tensile stress >=400. c>=500: the compressed square is >=400x400.
    need(min(min(x, 450-abs(y))-D for x, y, _ in bars) >= 98, 'projection')
    need(F('.034')*96*900-F('.4')*AREA < P_MIN, 'lower domain')
    need(F('.034')*400**2-F('.5')*AREA > P_MAX, 'upper domain')
    cases = []
    for limit, gap in ((0, F('.5')), (4530, F('.1'))):
        cases.append(dict(orthogonalKNm=limit/1000, minGap=float(gap), slopeBelow=.01,
                          tests=[enclose(f, s, limit, gap) for f in (400, 500) for s in (-1, 1)]))
    ends = {}
    for r in rows:
        vals = r['endMom']
        need(len(vals) == 2 and all(map(math.isfinite, vals)), 'end components')
        for j, val in enumerate(vals):
            ends.setdefault((r['id'], r['i'], r['route'], j), {})[r['axis']] = abs(val)
    need(len(ends) == 7200 and all(len(v) == 2 for v in ends.values()), 'end pairs')
    outside = sum(min(v.values()) > 4.53 for v in ends.values())
    need(outside == 2900, 'both computed components outside trial')
    return dict(source=core['C39'], finalXY=D, jig=1, common=1, independentEnvelope=True,
                axialKN=[float(P_MIN), float(P_MAX)], cases=cases,
                movedBoth=[sample(d, low) for d in (2, 5)],
                endPairs=len(ends), bothComponentsAbove4530Nm=outside,
                existenceCertified=False, actualBiaxialCapacityChecked=False,
                designTransferAllowed=False, fabricationApproved=False)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('raw')
    data = report(core['read_rows'](ap.parse_args().raw))
    print(json.dumps(data, separators=(',', ':'), allow_nan=False))
