"""C39 only. Supplementary static transfer screen, kN, mm and kN m.
The caps include a chosen beam model and are not approval or a KDS ruling.
"""
import argparse
from collections import Counter, defaultdict
from functools import lru_cache
from itertools import product
import json
from math import asin, cos, hypot, inf, isfinite, pi, radians, sin, sqrt
from pathlib import Path

SOURCE = "960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb"
HEIGHT = (3.6, 3., 3.)
BOT = (0., .695/2, .745/2)
TOP = (.695/2, .745/2, .755/2)
L = tuple(h-a-b for h, a, b in zip(HEIGHT, BOT, TOP))
ROUTES = ("direct", "sway")
ARMS = ("00", "01", "02", "10", "11", "12")
S25, S29 = 506.7, 642.4
EDGE = 450-326.6
BARS, Z = (S25, S25, S29, S29, S25), (EDGE,)*4+(201.,)
K = .85*40*900*.8/1000
G = tuple(.66*s for s in BARS)
AREA = 12*S25+4*S29
YIELD = .5*(AREA-sum(BARS))
YQ = .5*(450*AREA-sum(a*b for a, b in zip(BARS, Z)))
AOH, PH = 580000., 3050.
# Lower bound on the projected outer pair plus the two spanning D16
# cross ties. The centre tie does not contribute to shear resistance.
AV = 794.38054


def need(ok, msg):
    if not ok:
        raise ValueError(msg)


def near(x, y, tol=1.e-7):
    need(abs(x-y) < tol, (x, y))


def section(pu, shifts, rest):
    """Five linear bars adjacent to compression. Eleven tensile yield bars."""
    z = [v+s for v, s in zip(Z, shifts, strict=True)]
    S = sum(a*b for a, b in zip(G, z))
    D = pu+YIELD-sum(G)
    c = (D+sqrt(D*D+4*K*S))/(2*K)
    need(125 < c < 144 and .8*c < EDGE-5, "steel or displaced block")
    M = (450*pu-.4*K*c*c+sum(a*b*b for a, b in zip(G, z))/c-S+YQ+rest*YIELD)/1000
    total = 450*AREA+sum(a*b for a, b in zip(BARS, shifts))+2*YIELD*rest
    excluded = [i for i in range(4) if z[i] <= c]
    d = (total-sum(BARS[i]*z[i] for i in excluded))/(AREA-sum(BARS[i] for i in excluded))
    return c, M, d


def depth_limits(offset):
    # Largest Pu at which a subset of the four nearest bars can be in
    # compression and at least one of the remaining bars is still in tension.
    c = EDGE+offset
    base = K*c-YIELD-G[-1]*(196/c-1)
    pairs = []
    for i, j in product(range(3), repeat=2):
        area = i*S25+j*S29
        load = base+.66*area*2*offset/c if i+j < 4 else inf
        centroid = 450+(450-EDGE)*area/(AREA-area)
        pairs.append((load, centroid, 4-i-j))
    return sorted(pairs)


LIMITS = {u: depth_limits(u) for u in (4, 4.5, 5)}


def depth_bound(pu, u):
    return next((z, n) for p, z, n in LIMITS[u] if pu <= p+1.e-8)


@lru_cache(None)
def independent(pu):
    # M is separately convex in each of the five elastic depths. All
    # yielded bars move to their largest depth in the upper moment bound.
    cap = max(section(pu, d, 5)[1] for d in product((-5, 5), repeat=5))
    depth = depth_bound(pu, 5)[0]
    return cap, depth


def screen(row, d, V):
    # Leave Vc at zero. Reserve two At in the outside pair only. pitch in mm.
    t = row["T"]*1.e6
    x = .75*2*sqrt(40)/3
    tau = t*PH/(1.7*AOH*AOH)
    at = t*100/(2*.75*.85*AOH*500)
    available = AV-2*at
    limit = .2*(1-40/250)*40*900*d
    vs = AV*500*d/100
    pitch = min(d/2, 600)/(2 if vs > sqrt(40)/3*900*d else 1)
    threshold = .75*sqrt(40)/12*(900**4/3600)*sqrt(1+row["Pu"]*1000/(900**2*sqrt(40)/3))
    near(t/threshold, row["threshold"])
    need(t < threshold and at < 198.6 and tau < x and pitch >= 100, "torsion or pitch")
    residual = .75*min(limit, available*500*d/100)/1000
    cap = min(residual, .9*d*sqrt(x*x-tau*tau))
    steel = V/residual
    stress = hypot(V/(.9*d), tau)/x
    return cap, stress, max(stress, steel, 100/pitch, at/198.6)


def upper(pq, J):
    # Positive target shear. The cut of a neighbouring story can resist
    # either sign. The opposite sign exposes the full range for cancellation.
    D, U = [inf]*3, [inf, inf, J[2]]
    for i in (0, 1):
        p, q = pq[i]
        v = min((p+q)/L[i], (D[i]+q)/(L[i]+BOT[i]))
        D[i+1] = J[i]+q+TOP[i]*v
    for i in (2, 1):
        p, q = pq[i]
        v = min((p+q)/L[i], (U[i]+p)/(L[i]+TOP[i]))
        U[i-1] = J[i-1]+p+BOT[i]*v
    return [min((p+q)/L[i], (q+D[i])/(L[i]+BOT[i]),
                (p+U[i])/(L[i]+TOP[i]), (D[i]+U[i])/HEIGHT[i])
            for i, (p, q) in enumerate(pq)]


def solve(pairs, J):
    # Alternating signs of neighbouring projections, never an imposed
    # same-sign story shear. Reversing swaps the two column face capacities.
    rows = [upper([f if k % 2 == rev else f[::-1] for k, f in enumerate(pairs)], J)
            for rev in (0, 1)]
    return list(map(max, *rows))


def joint(row, beams, actions):
    total = 0
    node = "N"+row["id"][1:]
    count = 0
    for b in beams[node]:
        a = actions[row["route"], row["i"], b["id"]]
        need(all(isfinite(a[k]) and a[k] >= 0 for k in ("w", "T", "Vu")), "beam loads")
        if row["axis"] != b["axis"]:
            total += a["T"]
            continue
        count += 1
        m = max(b["sec"][q]["probable"] for q in ("positive", "negative"))
        w, span = a["w"], b["L"]
        near(span, 3.7 if b["axis"] == "X" else 2.5)
        shear = max(2*m/span+w*span/2, a["Vu"]+.45*w)
        total += m+.45*shear+w*.45**2/2
    need(1 <= count <= 2 and 1 <= len(beams[node])-count <= 2, "beam count")
    return total


def lines(data):
    need(data["source"] == SOURCE and data["schema"] == "C39", "C39 input")
    beams = defaultdict(list)
    for b in data["beams"]:
        for node in b["nodes"]:
            beams[node].append(b)
    acts = {(r["route"], r["i"], r["id"]): r for r in data["beamActions"]}
    rows = {(r["route"], r["i"], r["id"], r["axis"]): r for r in data["rows"]}
    need(len(data["beams"]) == 21 and len(beams) == 18 and len(data["columns"]) == 18, "members")
    need(len(acts) == len(data["beamActions"]) == 4200 and len(rows) == len(data["rows"]) == 7200, "coverage")
    identity = {}
    for route, i, arm, axis in product(ROUTES, range(100), ARMS, "XY"):
        line = [rows[route, i, "C"+k+arm, axis] for k in "123"]
        for k, r in enumerate(line):
            case = r["combo"], r["e"]
            need(identity.setdefault(i, case) == case, "case identity")
            need(all(isfinite(r[key]) and r[key] >= 0 for key in ("Vu", "T", "Pu")), "actions")
            near(r["L"], L[k])
            for j, m, d in ((0, "Mp", "d"), (5, "lowMpr", "lowD"), (-5, "shiftMinus", "shiftD")):
                _, value, depth = section(r["Pu"], [j]*5, j)
                near(value, r[m], .001)
                near(depth, r[d])
            near(r["Mn"], r["Mp"], .001)
            near(r["Ve"], max(r["Vu"], (r["Mn"]+r["Mp"])/L[k]))
        yield line, [joint(r, beams, acts) for r in line]
    need(len(set(identity.values())) == 100, "distinct cases")


def independent_lp(pairs, joints, target):
    # Alternative six-variable system (3 shears and 3 centre moments).
    # Symmetric box only. SciPy is optional, no installation is attempted.
    import numpy as np
    from scipy.optimize import linprog
    v, b = np.eye(6)[:3], np.eye(6)[3:]
    lo, hi = np.array(BOT)[:, None], np.array(TOP)[:, None]
    t = np.array(HEIGHT)[:, None]*v-b
    j = t.copy()
    j[:2] += b[1:]
    a = np.vstack((b-lo*v, t-hi*v, j))
    a = np.vstack((a, -a))
    m = [p for p, q in pairs if p == q]
    need(len(m) == 3, "symmetric LP")
    rhs = np.array((m+m+joints)*2)
    sol = linprog(-v[target], A_ub=a, b_ub=rhs, bounds=(None, None), method="highs")
    need(sol.success, "LP optimum")
    x, y = sol.x, -sol.ineqlin.marginals
    err = max(float(max(a@x-rhs)), float(max(-y)), float(max(abs(a.T@y-v[target]))),
              abs(float(y@rhs-x[target])))
    need(err < 1.e-7, "LP feasibility or duality")
    return float(x[target]), err


def conditional_lp(pairs, joints, threshold, capacity):
    # Rebuild the second-story limits using six face moments. Each of
    # four independently imposed constraints must just reach capacity.
    import numpy as np
    from scipy.optimize import linprog
    p, q = np.eye(6)[:3], np.eye(6)[3:]
    v = (p+q)/np.array(L)[:, None]
    B, T = p+np.array(BOT)[:, None]*v, q+np.array(TOP)[:, None]*v
    J = T.copy()
    J[:2] += B[1:]
    constraints = [("reverse3", [-v[2]]), ("lowerMoment", [-T[0]]),
                   ("upperMoment", [-B[2]]), ("both", [-T[0], -B[2]])]
    for key, added in constraints:
        rhs = joints*2+[threshold[key]]*len(added)
        sol = linprog(-v[1], A_ub=np.vstack([J, -J, *added]), b_ub=rhs,
                      bounds=[(-m, m) for m, _ in pairs]*2, method="highs")
        need(sol.success, "conditional LP")
        near(-sol.fun, capacity)
        yield abs(sol.fun+capacity)


def metrics():
    return dict(counts=[0]*3, after=[0]*3, peak=[0.]*3, capped=[0.]*3, total=[0.]*3,
                reserveIn=[inf]*3, reserveOut=[inf]*3,
                elasticFloor=0, roofMargin=inf, thresholdAt=None, second=None)


def shape():
    # Independent evaluation of one projected octant. An arbitrary distortion
    # need not be a scaled copy of the contour.
    P, t = 396.8, (15.9+28.6)/2
    w = radians(127)
    r = t+(P-326.6-t)/(1-cos(w))
    a, b = 326.6-(r-t)*sin(w), P-r
    phi = pi/4+asin((b-a)/(sqrt(2)*r))
    side = a+r*sin(phi)
    near(side, b+r*cos(phi))
    ph = 8*(a+r*phi)
    area = 8*(a*P+r*sin(phi)*(b+r*cos(phi)/2)+r*r*phi/2-side*side/2)
    need(area*(1-5/P)**2 >= AOH and ph*(1+5/P) <= PH, "scaled contour")
    return dict(Aoh=area, ph=ph)


def reversal(line, j, pairs):
    # Conditional only. First or third story can supply a counter-moment.
    row = line[1]
    v = screen(row, 437, 0)[0]
    h, k, g = (z for z, _ in pairs)
    a, b, t = BOT[1], TOP[1], TOP[2]
    D = j[0]+h*(1+2*a/L[0])
    U = j[1]+g+b*(g+j[2])/(L[2]+t)

    def force(lo, hi):
        return min(2*k/L[1], (k+lo)/(L[1]+a), (k+hi)/(L[1]+b), (lo+hi)/3)

    left = max((L[1]+a)*v-k, 3*v-U)-j[0]
    right = max((L[1]+b)*v-k, 3*v-D)-j[1]
    both = max(left, right, (3*v-j[0]-j[1])/2)
    r = max((right-j[2])/3, (right-g)/b)
    near(force(j[0]+left, U), v)
    near(force(D, j[1]+min(j[2]+3*r, g+b*r)), v)
    near(force(j[0]+both, j[1]+both), v)
    no1, no3 = force(j[0]+h, U), force(D, j[1]+j[2])
    need(no1 > v > no3 > row["Vu"] and r > 0, "conditional sign screen")
    return dict(lowerMoment=left, upperMoment=right, both=both, reverse3=r,
                no1=screen(row, 437, no1)[2], no3=screen(row, 437, no3)[2])


def actual(shears, ends):
    s = shears[1]
    sign = 0 if abs(s) < 1.e-8 else (1 if s > 0 else -1)
    return dict(reverse1=max(0, -sign*shears[0]), reverse3=max(0, -sign*shears[2]),
                lower=max(0, -sign*ends[0][1]), upper=max(0, sign*ends[2][0]),
                absolute3=abs(shears[2]), absLower=abs(ends[0][1]), absUpper=abs(ends[2][0]),
                **{f"couple{i+1}": abs(q-p-h*v) for i, ((p, q), h, v)
                   in enumerate(zip(ends, HEIGHT, shears))})


def check_ends(line, native, audit):
    route = line[0]["route"]
    ends, v = [r["endMom"] for r in line], [r["signedV"] for r in line]
    info = actual(v, ends)
    info["residual"] = 0.
    for i, (p, q) in enumerate(ends):
        near(abs(v[i]), line[i]["Vu"])
        # Direct second-order forces include the geometric couple.
        delta = line[i]["delta"]
        if route != "direct":
            near(delta, 0)
        err = abs(q-p-HEIGHT[i]*v[i]+line[i]["Pu"]*delta)
        near(err, 0)
        info["residual"] = max(info["residual"], err)
    audit[route].append(info)
    if native is not None:
        i = line[0]
        case = native["cases"][i["combo"]+"|"+str(round(100*i["e"]))]
        z = 2 if i["axis"] == "X" else 0
        for r, pair in zip(line, ends):
            for x, y in zip(pair, case[route]["ends"][r["id"]][z:z+2]):
                near(x, y)
        if route == "direct":
            first = [case["first"]["ends"][r["id"]][z:z+2] for r in line]
            audit["first"].append(actual([(q-p)/h for (p, q), h in zip(first, HEIGHT)], first))


def range_table(items):
    def stats(values):
        return [min(values), max(values), sum(v > 1.e-8 for v in values)]
    return {route: {key: stats([r[key] for r in rows]) for key in rows[0]}
            for route, rows in items.items()}


def analyze(data, lp=False, native=None):
    limits, audit = defaultdict(list), defaultdict(list)
    if native is not None:
        need(native["sourceHash"] == SOURCE and len(native["cases"]) == 100, "native ledger")
    summary = {route: {m: metrics() for m in ("nominal13", "parallel5", "independent5",
                "depth13", "stack18", "jig4Depth13", "jig45Depth13", "forced437")} for route in ROUTES}
    counts = {route: [Counter() for _ in L] for route in ROUTES}
    jigs = {str(u): dict(thresholds=[max(p for p, z, n in values if n == k) for k in range(1, 5)],
                         possible={r: [[0]*5 for _ in L] for r in ROUTES})
            for u, values in LIMITS.items()}
    solutions, residue, conditional, error = 0, 0, 0, 0
    for line, j in lines(data):
        route = line[0]["route"]
        bounds = [independent(r["Pu"]) for r in line]
        pairs = [(m, m) for m, _ in bounds]
        for k, (_, d) in enumerate(bounds):
            counts[route][k][round(d, 3)] += 1
            for u in LIMITS:
                jigs[str(u)]["possible"][route][k][depth_bound(line[k]["Pu"], u)[1]] += 1
        check_ends(line, native, audit)
        limits[route].append(reversal(line, j, pairs))
        cap = solve(pairs, j)
        if lp:
            for k in range(3):
                check, err = independent_lp(pairs, j, k)
                near(check, cap[k])
                residue = max(residue, err, abs(check-cap[k]))
                solutions += 1
            for gap in conditional_lp(pairs, j, limits[route][-1], screen(line[1], 437, 0)[0]):
                conditional += 1
                error = max(error, gap)
        for name, item in summary[route].items():
            if name == "nominal13":
                face = [(r["Mp"], r["Mn"]) for r in line]
                d = [r["d"]-13 for r in line]
            elif name == "parallel5":
                face = [(r["lowMpr"], r["shiftMinus"]) for r in line]
                d = [min(r["lowD"], r["shiftD"]) for r in line]
            elif name == "forced437":
                face, d = pairs, [437.]*3
            elif name.startswith("jig"):
                # Tighten only the normal coordinate of the closest four
                # bars on each face. Keep the wider +/-5 moment envelope.
                face = pairs
                u = 4 if name == "jig4Depth13" else 4.5
                d = [depth_bound(r["Pu"], u)[0]-13 for r in line]
            else:
                face = pairs
                amount = {"independent5": 5, "depth13": 13, "stack18": 18}[name]
                d = [z-amount for _, z in bounds]
            cut = cap if face is pairs else solve(face, j)
            roof = min(sum(face[2])/L[2], (max(face[2])+j[2])/(L[2]+TOP[2]))
            near(roof, cut[2])
            for k, r in enumerate(line):
                original = max(r["Vu"], sum(face[k])/L[k])
                used = max(r["Vu"], cut[k])
                need(used <= original+1.e-7, "increased shear")
                capacity, _, before = screen(r, d[k], original)
                _, stress, ratio = screen(r, d[k], used)
                item["reserveIn"][k] = min(item["reserveIn"][k], capacity-original)
                item["reserveOut"][k] = min(item["reserveOut"][k], capacity-used)
                item["counts"][k] += int(before > 1)
                item["after"][k] += int(ratio > 1)
                item["peak"][k] = max(item["peak"][k], before)
                item["capped"][k] = max(item["capped"][k], stress)
                item["total"][k] = max(item["total"][k], ratio)
                item["elasticFloor"] += int(cut[k] < r["Vu"])
                if k == 2 and original > capacity:
                    margin = (L[2]+TOP[2])*capacity-max(face[2])-j[2]
                    if margin < item["roofMargin"]:
                        item["roofMargin"] = margin
                        item["thresholdAt"] = [r["i"], r["id"], r["axis"], j[2]]
                        near(max(r["Vu"], (j[2]+max(face[2])+margin)/(L[2]+TOP[2])), capacity)
                if k == 1 and ratio > 1 and ratio == item["total"][k]:
                    item["second"] = dict(id=r["id"], i=r["i"], axis=r["axis"], combo=r["combo"],
                                          e=r["e"], Pu=r["Pu"], d=d[k], J=j, Vu=r["Vu"], Ve=used)
    for route, rows in summary.items():
        for name, item in rows.items():
            if item["roofMargin"] == inf:
                item["roofMargin"] = None
            need(item["elasticFloor"] == 0, "check elastic floor")
            need(item["after"][0] == item["after"][2] == 0, "story 1 or roof")
            need(item["after"][1] == {"depth13": 48, "stack18": 48, "forced437": 1200}.get(name, 0), "story 2")
        need(jigs["4"]["possible"][route][2] == [732, 204, 264, 0, 0], "roof jig")
        need(jigs["4.5"]["possible"][route][1][0] == 1200, "second jig")
    # Incipient all-tension threshold with tensile stress capped at fy.
    fy400 = {}
    for offset, z in ((0, 201), (4, 196), (5, 196)):
        c = EDGE+offset
        fy400[str(offset)] = K*c-.8*YIELD-S25*min(.4, .66*(z/c-1))
    near(fy400["0"], 480.112)
    return dict(source=SOURCE, jigs=jigs, tension400=fy400, reversal=range_table(limits),
                observed=range_table(audit), reversalLp=conditional, reversalResidual=error, status="REVIEW_REQUIRED", sourceRowsReclassified=0,
                designTransferAllowed=False, engineeringQualification="NOT_ESTABLISHED",
                shape=shape(), lp=solutions, residual=residue, depths=counts, results=summary)


def self_test():
    # Even a zero-strength roof connection need not imply zero shear.
    p = [(10., 10.), (10., 10.), (1., 1.)]
    near(solve(p, [0., 0., 0.])[2], 1/(L[2]+TOP[2]))
    near(solve(p, [100., 100., 100.])[2], 2/L[2])
    # Moving every bar together misses an all-tension configuration.
    load = 43.03727936311941
    need(section(load, [5]*5, 5)[0] > EDGE+5, "uniform")
    need(section(load, [5]*4+[-5], -5)[0] < EDGE+5, "independent")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--lp", action="store_true")
    parser.add_argument("--native", type=Path)
    args = parser.parse_args()
    self_test()
    output = analyze(json.loads((args.folder/"raw.json").read_bytes()), args.lp,
                     json.loads(args.native.read_bytes()) if args.native else None)
    print(json.dumps(output, allow_nan=False, separators=(",", ":")))
