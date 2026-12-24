"""Read an RC34 RUN and derive conditional contact demands for a soil engineer.

python tools/elastic/rc34-ground-envelope.py RUN --output ground-envelope.json
Python 3.11+, standard library. RUN contains detail-book.json, detail-review.json.
No soil properties or allowable values are assigned. This diagnostic cannot
approve a design, change the analysis model or close an external review.
"""
import argparse
import itertools
import json
import math
from hashlib import sha256
from pathlib import Path
import runpy

AXES = ("rx", "ry", "rz", "rmx", "rmy", "rmz")
SQUARE = [(-1., -1.), (1., -1.), (1., 1.), (-1., 1.)]
POSITIONS = [(0, 0), *itertools.product((-10, 10), repeat=2)]
SERVICE = ("D-ONLY", "SLS-DL", "SLS-G")
LATERAL = [a + b + c for a in "WE" for b in "XY" for c in ("", "-NEG")]


def need(ok, reason):
    if not ok:
        raise ValueError(reason)


def index(rows, key):
    result = {r[key]: r for r in rows}
    need(len(result) == len(rows), "duplicate " + key)
    return result


def solve3(A, b):
    m = [row + [v] for row, v in zip(A, b, strict=True)]
    for i in range(3):
        pivot = max(range(i, 3), key=lambda k: abs(m[k][i]))
        m[i], m[pivot] = m[pivot], m[i]
        need(abs(m[i][i]) > 1e-13, "degenerate contact")
        m[i] = [v / m[i][i] for v in m[i]]
        for j in range(3):
            if i != j:
                m[j] = [v - m[j][i]*z for v, z in zip(m[j], m[i])]
    return [row[-1] for row in m]


def positive_region(c):
    # Normalized coordinates u,v in [-1,1]. The active region is a half-plane
    # intersected with this square. Boundary terms vanish there since q=0.
    a, b, d = c
    polygon = []
    for (x, y), (z, w) in zip(SQUARE, SQUARE[1:] + SQUARE[:1]):
        f, g = a+b*x+d*y, a+b*z+d*w
        if f >= 0:
            polygon.append((x, y))
        if f*g < 0:
            t = f/(f-g)
            polygon.append((x+t*(z-x), y+t*(w-y)))
    need(len(polygon) >= 3, "empty contact")
    # Green's theorem, zeroth to second moments divided by nominal area 4.
    area = X = Y = XX = XY = YY = 0.
    for (x, y), (z, w) in zip(polygon, polygon[1:] + polygon[:1]):
        k = (x*w-y*z)/4
        area += k/2
        X += k*(x+z)/6
        Y += k*(y+w)/6
        XX += k*(x*x+x*z+z*z)/12
        YY += k*(y*y+y*w+w*w)/12
        XY += k*((x+z)*(y+w)+x*y+z*w)/24
    return polygon, [[area, X, Y], [X, XX, XY], [Y, XY, YY]]


def strips(c, rx, ry):
    # Independent check without a polygon. Split at intersections with v=±1.
    # Inner strip integrals are analytic. Cubic q*r² gives quartics in u.
    a, b, d = c
    edges = [-1., 1.]
    if b:
        edges += [u for u in ((d-a)/b, (-d-a)/b) if -1 < u < 1]
    area = F = X = Y = J = 0.
    for lo, hi in itertools.pairwise(sorted(edges)):
        for point, weight in ((-math.sqrt(.6), 5/9), (0, 8/9), (math.sqrt(.6), 5/9)):
            x = .5*(lo+hi+point*(hi-lo))
            alpha = a+b*x
            if alpha+abs(d) <= 0:
                continue
            cut = min(1., max(-1., -alpha/d)) if d else 0.
            lower, upper = (cut if d > 0 else -1.), (cut if d < 0 else 1.)
            y, h = (lower+upper)/2, upper-lower
            w = (hi-lo)*weight*h/8
            p = alpha+d*y
            area += w
            F += w*p
            X += w*x*p
            Y += w*(y*p+d*h*h/12)
            J += w*(rx**2*x*x*p+ry**2*((y*y+h*h/12)*p+d*y*h*h/6))
    return area, F, X, Y, J


def contact(B, L, N, Mx, My):
    # q = (N/(BL)) max(0, c0 + c1 u + c2 v).
    need(B > 0 and L > 0 and all(map(math.isfinite, (B,L,N,Mx,My))), "geometry or loads")
    rx, ry, mean = B/2, L/2, N/(B*L)
    need(N > 0 and abs(My) < N*rx and abs(Mx) < N*ry, "resultant beyond base")
    target = [1., -My/(N*rx), Mx/(N*ry)]
    c = [1., 3*target[1], 3*target[2]]
    trial = mean*(1-abs(c[1])-abs(c[2]))
    for iteration in range(25):
        poly, G = positive_region(c)
        err = [sum(a*b for a, b in zip(row, c))-v for row, v in zip(G, target)]
        if max(map(abs, err)) <= 2e-13:
            break
        step = solve3(G, err)
        c = [a-b for a, b in zip(c, step)]
    else:
        raise ValueError("compression-only Newton equilibrium")
    area, F, X, Y, J = strips(c, rx, ry)
    force = abs(N*(F-1))
    moment = max(abs(N*rx*X+My), abs(N*ry*Y-Mx))
    need(0 < area <= 1+1e-12 and abs(area-G[0][0]) < 1e-11 and
         max(force, moment) < 1e-7, "strip verification")
    qmax = mean*(c[0]+abs(c[1])+abs(c[2]))
    ratio = G[0][0]
    record = dict(trialMinKPa=trial, qMinKPa=max(0., trial), qMaxKPa=qmax,
                  areaM2=B*L*ratio, areaRatio=ratio, partial=trial < 0,
                  planeKPa=[mean*c[0], mean*c[1]/rx, mean*c[2]/ry],
                  forceResidualKN=force, momentResidualKNm=moment, iterations=iteration)
    return record, poly, J


def evaluate(B, L, H, action, weight, dx, dy):
    hx, hy, p, mx, my, mz = action
    need(H > 0 and weight > 0 and all(map(math.isfinite, (*action,H,weight,dx,dy))),
         "load transfer values")
    x, y = dx/1000, dy/1000
    n = p+weight
    mx, my, mz = mx-H*hy+y*p, my+H*hx-x*p, mz+x*hy-y*hx
    row, poly, r2 = contact(B, L, n, mx, my)
    ex, ey = -my/n, mx/n
    # For q>=0 choose traction q*[H/N + alpha*(-(y-ey), x-ex)].
    # The affine vector norm attains its supremum at a contact vertex.
    # This gives a sufficient bound for effective mu, NOT soil capacity.
    polar = n*(r2-ex*ex-ey*ey)
    need(p > 0 and polar > 0, "reaction or polar moment")
    T = mz-ex*hy+ey*hx
    alpha = T/polar
    low = max(math.hypot(hx, hy)/n, abs(T)/math.sqrt(n*polar))
    high = max(math.hypot(hx/n-alpha*(v*L/2-ey), hy/n+alpha*(u*B/2-ex)) for u, v in poly)
    need(high+1e-12 >= low and math.isfinite(high), "friction interval")
    return dict(dxMm=dx, dyMm=dy, N=n, P=p, Hx=hx, Hy=hy, Mx=mx, My=my, Mz=mz,
                **row, muNecessary=low, muSufficient=high)


def reactions(case, nodes):
    rows = index(case["reactions"], "node")
    need(rows.keys() == nodes, "six concurrent supports required")
    return {i: [rows[i][k] for k in AXES] for i in nodes}


def combine(factors, node, loads):
    return [math.fsum(f*loads[name][node][i] for name, f in factors.items())
            for i in range(6)]


def equilibrium(model, case, values, arm=0):
    # Check each individual load pattern about the global origin.
    nodes, members = index(model["nodes"], "id"), index(model["members"], "id")
    xyz = lambda i: [nodes[i][k] for k in "xyz"]
    terms = []

    def add(at, action):
        x, y, z = at
        a, b, c, d, e, f = action
        terms.append((a, b, c, d+y*c-z*b, e+z*a-x*c, f+x*b-y*a))

    for node, r in values.items():
        add(xyz(node), r)
    applied = 0
    for load in model["loads"]:
        if load["case"] != case:
            continue
        if load["type"] == "nodal":
            pos, p = xyz(load["node"]), load["P"]
        else:
            need(load["type"] == "udl" and not arm, "required load model")
            m = members[load["member"]]
            i, j = xyz(m["n1"]), xyz(m["n2"])
            pos = [(x+y)/2 for x, y in zip(i, j)]
            p = load["w"]*math.dist(i, j)
        vector = [0.]*6
        axis = "xyz".index(load["dir"][1])
        vector[axis] = p if load["dir"][0] == "+" else -p
        if arm:
            pos[1-axis] += arm
        add(pos, vector)
        applied += p
    error = max(abs(math.fsum(col)) for col in zip(*terms))
    need(applied > 0 and error < 1e-6, "global equilibrium " + case)
    return applied, error


def source_actions(model, results, feet):
    linear = results["linear"]
    refs = index(linear["responses"] + linear["extra"], "id")
    nodes = set(feet)
    profile = refs["D-ONLY"]["profileHash"]
    need(all(r["mesh"]["converged"] and r["profileHash"] == profile for r in refs.values()),
         "first-order stiffness or mesh")
    basis = {}
    for k in LATERAL:
        need(refs[k]["factors"] == {k: 1}, "pure lateral forces")
        basis[k] = reactions(refs[k], nodes)
    d, dl, total = [reactions(refs[k], nodes) for k in SERVICE]
    basis["D"] = d
    for k, hi, lo in (("L", dl, d), ("S", total, dl)):
        basis[k] = {n: [a-b for a, b in zip(hi[n], lo[n])] for n in nodes}
    cases = index(model["loadCombinations"], "id")
    need(len(cases) == len(linear["responses"]) == 21 and
         {c["id"] for c in cases.values() if c["type"] == "service"} == set(SERVICE) and
         [cases[k]["factors"] for k in SERVICE] == [{"D":1}, {"D":1,"L":1}, {"D":1,"L":1,"S":1}],
         "gravity basis")
    err = 0
    for k, case in cases.items():
        for node, row in reactions(refs[k], nodes).items():
            rebuilt = combine(case["factors"], node, basis)
            err = max(err, *(abs(a-b) for a, b in zip(rebuilt, row)))
    need(err < 1e-7, "linear superposition mismatch")
    checks = {k: equilibrium(model, k, a) for k, a in basis.items()}
    seismic = results["seismic"]
    plan = seismic["assumptions"]["plan"]
    need(plan == [5, 7.2] and len(seismic["runs"]) == 12, "accidental eccentricity")
    extra, residual = {}, 0
    for r in seismic["runs"]:
        k, t = r["pattern"], r["offset"]
        need((k, t) not in extra and k in LATERAL and k[0] == "E" and t in (-.05, 0, .05) and
             abs(r["arm"]-t*plan[1 if k[1]=="X" else 0]) < 1e-12, "eccentric action")
        need(r["mesh"] == refs[k]["mesh"]["divisions"] and
             (r["inputHash"] == results["sourceHash"]) == (t == 0) and
             (t or r["profileHash"] == profile), "eccentric source or reference mesh")
        forces = index(r["forces"], "id")
        field = {}
        for n, f in feet.items():
            end = forces[f["columnMemberId"]]["end"]
            field[n] = [end[j] for j in (1, 2, 0, 4, 5, 3)]
            if not t:
                need(max(abs(a-b) for a, b in zip(field[n],basis[k][n])) < 1e-7, "end mapping")
        residual = max(residual, equilibrium(model, k, field, r["arm"])[1])
        extra[k, t] = field
    # Offsets change only the specified load line. The zero-offset case
    # physically and algebraically lies at the midpoint in a linear model.
    for k in (k for k in LATERAL if k[0]=="E"):
        for n in nodes:
            for x, y, z in zip(extra[k,-.05][n], basis[k][n], extra[k,.05][n]):
                need(abs(x+z-2*y)<1e-7, "eccentric superposition")
    proof = dict(rebuiltComponents=756, maximumRebuildError=err,
                 maximumResultantError=max(residual, *(v[1] for v in checks.values())),
                 appliedKN={k:v[0] for k,v in checks.items()})
    return basis, extra, proof


def combinations():
    # KDS 41 12 00:2022 1.7.2(1), restricted to D,L,S,W,E in this example.
    for equation, factors in enumerate(({"D":1}, {"D":1,"L":1}, {"D":1,"S":1},
                                        {"D":1,"L":.75,"S":.75}), start=8):
        yield equation, "", 0, factors
    for k in LATERAL:
        wind = k[0] == "W"
        scale = .65 if wind else .7
        for offset in ((0,) if wind else (0,-.05,.05)):
            yield 12, k, offset, {"D":1, k:scale}
            yield 13, k, offset, {"D":1, "L":.75, "S":.75, k:.75*scale}
            yield 14 if wind else 15, k, offset, {"D":.6, k:scale}


def assemble(model, data, feet, weight):
    basis, extra, proof = source_actions(model, data, feet)
    rows, patterns = [], []
    for eq, k, t, factors in combinations():
        key = dict(equation=eq, pattern=k, offset=t)
        patterns.append(dict(**key, factors=factors))
        forces = {**basis, k:extra[k,t]} if t else basis
        for node, f in sorted(feet.items()):
            action = combine(factors, node, forces)
            for dx, dy in POSITIONS:
                record = evaluate(f["B"], f["L"], f["thickness"], action, weight*factors["D"], dx, dy)
                rows.append(dict(**key, node=node, **record))
    need(len(rows)==1560 and len(patterns)==52, "coverage")
    return rows, patterns, proof


def verify_scopes(exports, reader):
    """Reproduce only the review-request scopes. A digest does not authenticate a reviewer."""
    footings, combos = index(exports["footings"], "nodeId"), index(exports["combinations"], "id")
    ground, = exports["ground"]
    ground = {k:v for k,v in ground.items() if k!="version" and not k.startswith("review")}
    hashes = set()
    for row in exports["rows"]:
        if row["purpose"] != "service":
            continue
        f = dict(footings[row["entityId"].removeprefix("foundation:")])
        del f["version"]
        f["groundId"] = f["groundId"].split("@")[0]
        scope = dict(version=row["scopeVersion"], footing=f, ground=ground,
                     combo=combos[row["comboId"]], reaction=row["reaction"],
                     loadLedger=row["loadLedger"], contact=row["contact"])
        digest = sha256(reader["canonical"](scope).encode()).hexdigest()
        need(scope["version"]=="p25-ground-review-scope-v2-load-contact" and
             digest==row["scopeHash"], "service scope mismatch")
        hashes.add(digest)
    need(len(hashes)==18, "distinct review requests")


def service_requests(model, data, feet, weight):
    # Only these saved SECOND-order service cases own external scopes. No
    # additional combination or perturbed reaction inherits an approval.
    direct = data["direct"]
    review = direct["footingReview"]
    rows, pressure, external = [], {}, set()
    checks = {"foundation-ground-review","foundation-settlement","foundation-differential-settlement"}
    need(review["status"] == "PENDING_REVIEW" and review["designTransferAllowed"] is False and
         review["footings"] == model["designDetails"]["foundations"] and
         review["ground"] == model["designDetails"]["ground"] and
         review["combinations"] == model["loadCombinations"] and
         review["ground"][0]["basisStatus"] == "assumed","pending review only")
    for src in review["rows"]:
        if src["purpose"] != "service":
            continue
        case = src["comboId"]
        node = src["entityId"].removeprefix("foundation:")
        f = feet[node]
        need(case in SERVICE and f["id"]+"@"+str(f["version"]) == src["footingId"],
             "service footing identity")
        details = index(src["checks"], "checkId")
        for check in checks:
            need(details[check]["status"] == "NOT_CHECKED", "external evidence changed")
            external.add((case, src["entityId"], check))
        B, L, H = f["B"], f["L"], f["thickness"]
        r = src["reaction"]
        ledger = src["loadLedger"]
        component, = ledger["components"]
        need(data["physical"][case]["method"] == "direct" and
             data["physical"][case]["reactions"][node] == r and
             ledger["columnOffsetX"] == ledger["columnOffsetY"] == 0 and
             ledger["gravity"] == 9.80665 and component["caseId"] == "D" and
             component["kind"] == "self-weight" and component["factor"] == 1,
             "service reaction or load ledger")
        q = evaluate(B,L,H,[r[k] for k in AXES],weight,0,0)
        need(not q["partial"] and abs(q["qMinKPa"]-src["contact"]["qmin"])<1e-7 and
             abs(q["qMaxKPa"]-src["contact"]["qmax"])<1e-7 and
             abs(q["N"]-src["loadLedger"]["totalN"])<1e-7,"service pressure")
        slope = 6*q["P"]*(1/B+1/L)/(1000*B*L)
        need(q["qMinKPa"] >= 10*slope, "service pressure requires contact re-solve")
        mean = pressure[node,case] = q["N"]/(B*L)
        rows.append(dict(node=node, footing=src["footingId"], case=case, scopeHash=src["scopeHash"],
                         meanGrossKPa=mean, grossKPaPerAxisMm=slope,
                         grossPeakAt10MmKPa=q["qMaxKPa"]+10*slope,
                         grossToeAt10MmKPa=q["qMinKPa"]-10*slope, **q))
    original = [r for r in data["ledger"]["rows"] if r["group"]=="externalGround"]
    need(len(rows)==len(pressure)==18 and len(original)==len(external)==54 and
         all(r["computed"] is False and r["sourceStatus"]=="NOT_CHECKED" for r in original) and
         external=={(r["comboId"],r["entityId"],r["checkId"]) for r in original},
         "54 unreviewed service checks")
    # Independent supports a,b, common settlement datum and time. The
    # pressure contrast below is NOT differential settlement or a stress
    # increment at depth. No soil modulus or limiting movement is assumed.
    nodes = index(model["nodes"], "id")
    pairs = []
    for i,j in itertools.combinations(sorted(feet),2):
        dx,dy = [abs(nodes[i][k]-nodes[j][k]) for k in ("x","y")]
        gap = math.hypot(max(0.,dx-B),max(0.,dy-L))
        pairs.append(dict(a=i,b=j,distanceM=math.hypot(dx,dy),edgeGapM=gap,
                          meanGrossAminusBKPa={c:pressure[i,c]-pressure[j,c] for c in SERVICE}))
    return rows, pairs


def identity(row):
    return [row[k] for k in ("equation","pattern","offset","node","dxMm","dyMm")]


def envelope(rows):
    def peak(key, fn=max):
        v = fn(rows,key=lambda r:r[key])
        return {"value":v[key],"key":identity(v)}
    return dict(count=len(rows),partial=sum(r["partial"] for r in rows),
                minContactRatio=peak("areaRatio",min), minTrialKPa=peak("trialMinKPa",min),
                minGrossKPa=peak("qMinKPa",min),
                maxGrossKPa=peak("qMaxKPa"),maxMuNecessary=peak("muNecessary"),
                maxMuSufficient=peak("muSufficient"))


def summary(rows):
    groups = {}
    for eccentric,name in ((False,"restricted28"), (True,"accidental24")):
        block = [r for r in rows if bool(r["offset"])==eccentric]
        groups[name] = {label:envelope([r for r in block if bool(r["dxMm"])==shift])
                        for label,shift in (("center",False),("corner10",True))}
    groups["perSupport"] = {n:envelope([r for r in rows if r["node"]==n])
                            for n in sorted({r["node"] for r in rows})}
    groups["all"] = envelope(rows)
    groups["maxForceResidualKN"] = max(r["forceResidualKN"] for r in rows)
    groups["maxMomentResidualKNm"] = max(r["momentResidualKNm"] for r in rows)
    return groups


def plan_bounds(rows, B, L):
    # N=P+w*B*L. Solve qmin=0 for the width, holding L, w, reactions
    # and column shift fixed. Each equation retains its own D multiplier.
    def threshold(r):
        a = (r["N"]-r["P"])/B
        b = r["P"]-6*abs(r["Mx"])/L
        c = 6*abs(r["My"])
        s = math.sqrt(b*b+4*a*c)
        width = 2*c/(s+b) if b > 0 else (s-b)/(2*a)
        need(abs(a*width**2+b*width-c)<1e-8, "width inversion")
        return width

    def full(r):
        return 6*(abs(r["My"])/B+abs(r["Mx"])/L)/r["N"]

    def limit(r):
        # Negative margin indicates loss of contact at the center already.
        return 1000*(1-full(r))*r["N"]/(6*r["P"]*(1/B+1/L))

    governing = max(rows, key=threshold)
    toe = max(rows, key=full)
    offset = min((r for r in rows if not r["dxMm"]),key=limit)
    return dict(minimumWidthM=threshold(governing), widthKey=identity(governing),
                maxKernRatio=full(toe), kernKey=identity(toe),
                exM=-toe["My"]/toe["N"], eyM=toe["Mx"]/toe["N"],
                fullContactPerAxisMm=limit(offset) if limit(offset)>=0 else None,
                centerAlreadyPartial=limit(offset)<0, shiftKey=identity(offset))


def analyze(model, data):
    feet = index(model["designDetails"]["foundations"], "nodeId")
    nodes = index(model["nodes"], "id")
    need(len(feet)==6 and all(nodes[k]["support"]=="fixed" and nodes[k]["z"]==0 for k in feet)
         and {(nodes[k]["x"],nodes[k]["y"]) for k in feet} ==
         set(itertools.product((0,4.6),(0,3.4,6.8))), "RC34 support arrangement")
    dims, = {(f["B"],f["L"],f["thickness"],f["materialId"]) for f in feet.values()}
    B,L,H,material = dims
    need(B in (3.178,4.24) and L==3.178 and H==.585 and
         all(f["reactionBasis"]=="superstructure-only" and f["footingWeightCaseId"]=="D"
             and f["reactionMomentReference"]=="column-center"
             and f["reactionVerticalReference"]=="footing-top" for f in feet.values()),
         "unsupported geometry or reactions")
    mat, = [m for m in model["materials"] if m["id"]+"@"+str(m["version"])==material]
    need(mat["propertyUnits"]["rho"]=="t/m3" and mat["elastic"]["rho"]>0, "density")
    unit = mat["elastic"]["rho"]*9.80665
    weight = unit*B*L*H
    service, pairs = service_requests(model, data, feet, weight)
    rows, patterns, proof = assemble(model, data, feet, weight)
    width = 4.24 if B==3.178 else 3.178
    other = {k:dict(f,B=width) for k,f in feet.items()}
    alt_weight = unit*width*L*H
    trial, _, _ = assemble(model, data, other, alt_weight)
    alternative = dict(B=width,L=L,H=H, weightKN=alt_weight, deltaWeightKN=alt_weight-weight,
                       gapXM=4.6-width, gapYM=3.4-L, summary=summary(trial),
                       limits=plan_bounds(trial,width,L))
    return dict(geometry=dict(B=B,L=L,H=H,weightKN=weight,unitWeightKNm3=unit),
                externalPending=54, service=service, pairs=pairs, proof=proof,
                combinations=patterns, rows=rows, summary=summary(rows),
                limits=plan_bounds(rows,B,L), alternative=alternative)


NOTES = dict(
    basis="KDS 41 19 00:2024 4.2, KDS 41 12 00:2022 1.7.2(1) eqs 8-15, D L S W E only. "
          "No allowable increase. Confirm all loads, earth/water, hazard, vertical and orthogonal seismic effects, "
          "soil interaction, editions and site combinations. No code or site compliance finding.",
    service="18 original direct second-order gravity cases only. grossKPaPerAxisMm assumes adverse "
            "simultaneous shifts of equal magnitude in X and Y, valid for full contact.",
    rows="First-order fixed supports. 28 restricted combinations plus 24 accidental eccentricity sensitivities. "
         "offset is fraction of transverse span. Center plus four ±10 mm column shifts, not construction limits. "
         "Key order equation,pattern,offset,node,dxMm,dyMm. No second-order superposition.",
    units="Lengths m unless marked mm, reactions kN, moments kN.m. B along X, L along Y. P=column, "
          "N=P+factored centered footing weight. ex=-My/N, ey=Mx/N. q=max(0,a+b*x+c*y) kPa.",
    contact="Rigid planar compression-only diagnostic with uniform relative stiffness. trialMinKPa is "
            "unclipped full-plane trial. areaM2 is the compressed polygon, not effective bearing capacity area. "
            "Pressure is gross with model actions only. Verify gross vs net definitions, excavation relief, "
            "backfill, groundwater, effective stress, eccentricity and allowable edge vs average pressures.",
    limits="Minimum X width for nonnegative pressure at all samples, fixed L and column forces. "
           "maxKernRatio=6(|ex|/B+|ey|/L). fullContactPerAxisMm inverts simultaneous X/Y shifts. "
           "Alternative adjusts centered weight only. No reanalysis, bar, strength or site approval.",
    friction="Effective mu/FS needed if only distributed Coulomb friction carries both shear and torsion. "
             "muNecessary is a lower bound. muSufficient constructs a balanced traction field. "
             "Confirm interface, effective compression, safety factors, cyclic response and sliding separately.",
    settlement="KDS 11 50 05. Provide soil profile and stress history, staged sustained loads, interacting "
               "foundations, immediate, primary and secondary settlement versus time at a common datum. "
               "Pairwise gross pressure differences are not settlements. Verify total, differential movements "
               "and angular distortion under common cases, times and project-specific limits.")


def run(root, review):
    reader = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
    content = review.read_bytes()
    raw = json.loads(content,parse_float=reader["Literal"],object_pairs_hook=reader["unique"])
    digest = raw.pop("digest")
    need(sha256(reader["canonical"](raw).encode()).hexdigest()==digest, "review digest")
    verify_scopes(raw["direct"]["footingReview"],reader)
    del raw
    data = json.loads(content)
    need(data["version"]=="rc34-kds-candidate-v1" and data["selected"] is False and
         data["designTransferAllowed"] is False and data["engineeringQualification"]=="NOT_ESTABLISHED"
         and data["disposition"]=="REVIEW_REQUIRED" and
         all(data[k]["sourceHash"]==data["sourceHash"] for k in ("direct","linear","seismic")),
         "unqualified RC34 review only")
    preflight = "scope" in data
    need(not preflight or data["scope"]=="numerical preflight, no receipt", "unsupported input scope")
    model = reader["book_model"](root/"detail-book.json",data,data["version"])
    return dict(version="rc34-ground-envelope-v1", sourceHash=data["sourceHash"],
                reviewDigest=digest, preflight=preflight, designTransferAllowed=False,
                disposition="REVIEW_REQUIRED", engineeringQualification="NOT_ESTABLISHED",
                notes=NOTES, **analyze(model,data))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("run",type=Path)
    cli.add_argument("--review",type=Path,help="Alternative digest-bound review path")
    cli.add_argument("--output",type=Path,help="Write full result to a new file")
    args = cli.parse_args()
    result = run(args.run,args.review or args.run/"detail-review.json")
    if args.output:
        text = json.dumps(result,ensure_ascii=False,allow_nan=False,separators=(",",":"))
        with args.output.open("x",encoding="utf-8") as file:
            file.write(text+"\n")
    print(json.dumps(dict(sourceHash=result["sourceHash"],preflight=result["preflight"],
                          externalPending=result["externalPending"],primary=result["summary"]["all"],
                          alternative=result["alternative"]["summary"]["all"],
                          limits=result["alternative"]["limits"],designTransferAllowed=False)))
