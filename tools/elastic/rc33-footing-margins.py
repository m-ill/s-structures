"""Numerical margins for the fixed six-footing RC33 example. Standard library only.

python -B rc33-footing-margins.py RUN --self-test --prefix OUT/margin-

Read the original four exports in RUN. Without --prefix no files are written.
The prefix's parent directory must already exist. No overwrite is allowed.
The signed edge moments describe resultant position. Corner pressure loss is
a separate full-contact boundary. Neither supplies a regulatory safety factor.
"""
import argparse
import csv
from decimal import Decimal
import hashlib
from itertools import combinations, product
import json
import math
from pathlib import Path
from typing import NamedTuple

STAGES = {"before": "before-book.json", "trial": "selected-book.json"}
METHODS = {"direct": "review.json", "first": "first-order.json"}
AXES = ("xMinus", "xPlus", "yMinus", "yPlus")
SIGNS = tuple(product((-1, 1), repeat=2))
CORNERS = ("xMinus_yMinus", "xMinus_yPlus", "xPlus_yMinus", "xPlus_yPlus")
REACTIONS = ("rx", "ry", "rz", "rmx", "rmy", "rmz")
PENDING = {"foundation-ground-review", "foundation-settlement", "foundation-differential-settlement"}
EPS = 1e-8  # Numerical comparison only, never a design allowance.
GRAVITY = 9.80665


class Resultant(NamedTuple):
    n: float   # kN, compression positive
    x: float   # N times ex = -My at base, kN m
    y: float   # N times ey = +Mx at base, kN m


class Rect(NamedTuple):
    x: float
    y: float
    b: float
    l: float


def need(ok, message):
    if not ok:
        raise ValueError(message)


def finite(v):
    return type(v) in (float, int) and math.isfinite(v)


def same(a, b, label, tolerance=EPS):
    need(finite(a) and finite(b) and abs(a-b) <= tolerance, label + " mismatch")


def index(rows, *keys):
    d = {}
    for row in rows:
        key = tuple(row[k] for k in keys)
        key = key[0] if len(keys) == 1 else key
        need(key not in d, "duplicate " + str(key))
        d[key] = row
    return d


def unique(pairs):
    d = dict(pairs)
    need(len(d) == len(pairs), "duplicate JSON key")
    return d


def read(path):
    def invalid(_):
        raise ValueError("nonfinite JSON")
    raw = path.read_bytes()
    return json.loads(raw, object_pairs_hook=unique, parse_constant=invalid), hashlib.sha256(raw).hexdigest()


class Literal(str):
    """Preserve JS number spelling when binding each export to its own Book."""


def canonical(obj):
    if type(obj) is Literal:
        need(math.isfinite(float(obj)), "nonfinite number")
        return str(obj)
    if isinstance(obj, dict):
        return "{" + ",".join(canonical(k)+":"+canonical(obj[k]) for k in sorted(obj)) + "}"
    if isinstance(obj, list):
        return "[" + ",".join(map(canonical, obj)) + "]"
    return json.dumps(obj, ensure_ascii=False, allow_nan=False)


def load_model(path, reference):
    raw = path.read_bytes()
    book = json.loads(raw, parse_float=Literal, object_pairs_hook=unique)
    need(book["fixtureVersion"] == "rc31-elastic-pilot-v2" and len(book["pages"]) == 1, "wrong fixture")
    source = book["pages"][0]["model"]
    for case in source["analysisCases"]:
        for key in ("lastRun", "status", "staleReason"):
            case.pop(key, None)
    need(hashlib.sha256(canonical(source).encode()).hexdigest() == reference, "Book source hash")
    model = json.loads(raw)["pages"][0]["model"]
    units = model["units"]
    need((units["length"], units["force"], units["moment"]) == ("m", "kN", "kN.m")
         and model["analysisSettings"]["pDeltaMethod"] == "direct", "original model and units")
    return model


def corners(r, b, l):
    # Linear pressure in the local footing plane. Valid as actual contact
    # pressure only where all four corners remain in compression.
    return [(r.n+6*(sx*r.x/b+sy*r.y/l))/(b*l) for sx, sy in SIGNS]


def edges(r, b, l):
    # Positive towards the inside of each edge. An X-face rotates about Y.
    return [r.n*b/2+r.x, r.n*b/2-r.x, r.n*l/2+r.y, r.n*l/2-r.y]


def pressure_to_edge_moments(q, b, l):
    # Exact integral of a corner-interpolated pressure times distance to
    # each edge. Each corner shape function has area A/4 and centroid
    # (sx*B/6, sy*L/6). This uses the EXPORTED pressure, not the reaction.
    result = [0.]*4
    for pressure, (sx, sy) in zip(q, SIGNS):
        load = pressure*b*l/4
        for i, arm in enumerate((b*(3+sx)/6, b*(3-sx)/6, l*(3+sy)/6, l*(3-sy)/6)):
            result[i] += load*arm
    return result


def base(r, h, weight):
    need(all(finite(r[k]) for k in REACTIONS), "invalid reaction")
    return Resultant(r["rz"]+weight, -r["rmy"]-h*r["rx"], r["rmx"]-h*r["ry"])


def signed_gap(a, b):
    # Axis-aligned rectangles, no overhangs or excavation allowances.
    # Negative distance is the least axis translation to remove overlap.
    gx = abs(a.x-b.x)-(a.b+b.b)/2
    gy = abs(a.y-b.y)-(a.l+b.l)/2
    gap = math.hypot(max(gx, 0.), max(gy, 0.)) if max(gx, gy) > 0 else max(gx, gy)
    ix = min(a.x+a.b/2, b.x+b.b/2)-max(a.x-a.b/2, b.x-b.b/2)
    iy = min(a.y+a.l/2, b.y+b.l/2)-max(a.y-a.l/2, b.y-b.l/2)
    area = max(ix, 0.)*max(iy, 0.)
    # Independent closest-point calculation for separated rectangles.
    # Intersecting intervals include containment and crossed rectangles.
    if ix >= 0 and iy >= 0:
        check = -min(a.x+a.b/2-(b.x-b.b/2), b.x+b.b/2-(a.x-a.b/2),
                     a.y+a.l/2-(b.y-b.l/2), b.y+b.l/2-(a.y-a.l/2))
    else:
        check = math.inf
        for p, r in ((a, b), (b, a)):
            for sx, sy in SIGNS:
                x, y = p.x+sx*p.b/2, p.y+sy*p.l/2
                px = min(r.x+r.b/2, max(r.x-r.b/2, x))
                py = min(r.y+r.l/2, max(r.y-r.l/2, y))
                check = min(check, math.hypot(x-px, y-py))
    same(gap, check, "signed plan distance", 1e-12)
    return gx, gy, gap, area


def layout(stage, model, footings, width=None):
    fixed = index([n for n in model["nodes"] if n.get("support") == "fixed"], "id")
    need(fixed.keys() == footings.keys() and len(fixed) == 6, "fixed support scope")
    rects = {}
    for n, f in footings.items():
        pos = fixed[n]
        need(pos["z"] == 0 and f["foundationType"] == "isolated"
             and (f["B"], f["L"], f["thickness"]) == (3.15, 3.15, .6)
             and f["materialId"] == "concrete@1" and f["footprintClearance"] == .2
             and f.get("columnOffsetX", 0) == f.get("columnOffsetY", 0) == 0
             and f["reactionVerticalReference"] == "footing-top"
             and f["reactionMomentReference"] == "column-center"
             and f["footingWeightCaseId"] == "D" and f["reactionBasis"] == "superstructure-only",
             "unsupported footing assumption")
        rects[n] = Rect(pos["x"], pos["y"], width or f["B"], width or f["L"])
    nearest = dict.fromkeys(rects, math.inf)
    rows = []
    for i, j in combinations(sorted(rects), 2):
        gx, gy, gap, area = signed_gap(rects[i], rects[j])
        target = max(footings[n]["footprintClearance"] for n in (i, j))
        for n in (i, j):
            nearest[n] = min(nearest[n], gap)
        rows.append(dict(stage=stage, supportA=i, supportB=j, xGap_m=gx, yGap_m=gy,
                         signedGap_m=gap, overlap_m2=area, specifiedGap_m=target,
                         clearanceMargin_m=gap-target,
                         relation="overlap" if gap < 0 else "touch" if gap == 0 else "apart"))
    need(len(rows) == 15, "pair scope")
    return nearest, rows


def reactions(responses, combos, nodes):
    indexed = index(responses, "id")
    need(indexed.keys() == combos.keys(), "reaction case coverage")
    grouped = {i: index(r["reactions"], "node") for i, r in indexed.items()}
    need(all(g.keys() == nodes for g in grouped.values()), "reaction support coverage")
    return grouped


def get_split(run, combos, footings):
    # These are real, independently solved gravity and signed E/W patterns
    # in the first-order packet. Direct results must never be interpolated.
    extra = index(run["extra"], "id")
    components = reactions(run["extra"], extra, footings.keys())
    split, used = {}, set()
    for cid, combo in combos.items():
        factors = combo["factors"]
        patterns = [k for k in factors if k not in ("D", "L", "S")]
        if not patterns:
            continue
        lat, = patterns
        gv = {k: v for k, v in factors.items() if k != lat}
        gr, = [k for k, v in extra.items() if v["factors"] == gv]
        need(combo["type"] == "strength" and factors[lat] == 1 and extra[lat]["factors"] == {lat: 1}
             and set(gv) <= {"D", "L", "S"}, "horizontal factor scope")
        used.update((lat, gr))
        split[cid] = (lat, components[gr], components[lat])
    need(len(split) == 16 and len(extra) == 11 and used == extra.keys(), "missing load component")
    for family in ("EX", "EY", "WX", "WY"):
        for node in footings:
            for k in REACTIONS:
                same(components[family][node][k], -components[family+"-NEG"][node][k],
                     "opposite signed reactions", 1e-6)
    return split


def match_contact(r, row, b, l):
    # Compute signed edge moments from factored load resultants and again
    # from the independent pressure integration.
    contact, ledger = row["contact"], row["loadLedger"]
    need(ledger["ok"] is True and ledger["columnOffsetX"] == ledger["columnOffsetY"] == 0 and
         ledger["distribution"] == "uniform-centered-over-entire-footing" and
         contact["ok"] is True and contact["contact"] == "full", "unsupported footprint or contact")
    need(r.n > 0, "positive compression required")
    same(r.n, ledger["totalN"], "vertical load")
    same(-r.x, ledger["totalMy"], "signed My")
    same(r.y, ledger["totalMx"], "signed Mx")
    same(r.x/r.n, contact["ex"], "ex")
    same(r.y/r.n, contact["ey"], "ey")
    same(b*l, contact["area"], "area")
    a, gx, gy = contact["pressurePlane"]
    reported = [a+sx*gx*b/2+sy*gy*l/2 for sx, sy in SIGNS]
    q = corners(r, b, l)
    need(min(q) > 0, "outside full-contact domain")
    same(min(q), contact["qmin"], "corner minimum")
    same(max(q), contact["qmax"], "corner maximum")
    for i, val in enumerate(q):
        same(val, reported[i], "signed corner " + CORNERS[i])
    reconstructed = pressure_to_edge_moments(reported, b, l)
    edge = edges(r, b, l)
    error = max(abs(x-y) for x, y in zip(edge, reconstructed))
    same(error, 0., "edge moment integral")
    return q, edge, error


def check_source(run, model, combos, footings):
    review = run["footingReview"]
    need(run["designTransferAllowed"] is False and run["globalMethodQualified"] is False and
         review["designTransferAllowed"] is False and review["combinations"] == model["loadCombinations"]
         and review["footings"] == model["designDetails"]["foundations"]
         and review["ground"] == model["designDetails"]["ground"], "footing source")
    need(review["status"] in ("NG", "PENDING_REVIEW") and review["units"]["pressure"] == "kPa"
         and review["ground"][0]["basisStatus"] == "assumed"
         and review["summary"]["externalReviewCount"] == 18, "external verification is pending")
    cases = index(review["rows"], "comboId", "entityId")
    need(cases.keys() == {(cid, "foundation:"+n) for cid in combos for n in footings},
         "missing foundation case")
    checks = index([x for x in run["rows"] if x["checkId"].startswith("foundation-")],
                   "comboId", "entityId", "checkId")
    return cases, checks


def case_record(stage, method, cid, combo, node, f, reaction, row, checks, nearest, weight):
    entity = "foundation:" + node
    need(row["purpose"] == combo["type"] and row["footingId"] == f["id"]+"@"+str(f["version"])
         and row["groundId"] == f["groundId"], "foundation identity")
    need(all(finite(row["reaction"][k]) and row["reaction"][k] == reaction[k] for k in REACTIONS),
         "reaction transfer")
    b, l, h = f["B"], f["L"], f["thickness"]
    r = base(reaction, h, weight)
    q, edge, error = match_contact(r, row, b, l)
    embedded = index(row["checks"], "checkId")
    for key in ("foundation-plan-clearance", "foundation-overturning"):
        original, detail = checks[cid, entity, key], embedded[key]
        need(original["status"] == detail["status"] and
             original["codeStatus"] == detail["codeStatus"] == "NOT_ESTABLISHED",
             "scope of reported check " + key)
        same(original["ratio"], detail["ratio"], key)
    overturn = embedded["foundation-overturning"]
    clearance = embedded["foundation-plan-clearance"]
    need("CODE_STABILITY_FACTORS_PENDING" in overturn["reason"] and
         clearance["methodReviewRequired"] is True, "pending review flags")
    need(nearest > 0, "original footprint overlap")
    same(nearest, clearance["minimumClearance"], "nearest pair")
    same(f["footprintClearance"]/nearest, clearance["ratio"], "clearance utilization")
    same(1-min(min(edge[:2])/(r.n*b/2), min(edge[2:])/(r.n*l/2)), overturn["ratio"],
         "edge vs reported resultant")
    need(checks[cid, entity, "foundation-code-compliance"]["status"] ==
         embedded["foundation-code-compliance"]["status"] == "NOT_CHECKED",
         "aggregate review status")
    if combo["type"] == "service":
        need(all(embedded[k]["status"] == checks[cid, entity, k]["status"] == "NOT_CHECKED"
                 for k in PENDING), "external ground status")
    # First zero under *one* change at a time. Keep the two bending moments
    # fixed for a vertical reduction, or hold N and the other moment fixed.
    drop = r.n-6*(abs(r.x)/b+abs(r.y)/l)
    same(drop, min(q)*b*l, "corner pressure reserve")
    same(min(corners(Resultant(r.n-drop, r.x, r.y), b, l)), 0., "vertical boundary")
    dmy, dmx = b*drop/6, l*drop/6
    same(min(corners(Resultant(r.n, abs(r.x)+dmy, r.y), b, l)), 0., "My boundary")
    same(min(corners(Resultant(r.n, r.x, abs(r.y)+dmx), b, l)), 0., "Mx boundary")
    return dict(stage=stage, method=method, comboId=cid, support=node, purpose=combo["type"],
                N_kN=r.n, Mx_kNm=r.y, My_kNm=-r.x, ex_m=r.x/r.n, ey_m=r.y/r.n,
                **{a+"_distance_m": v/r.n for a, v in zip(AXES, edge)},
                **{a+"_edge_kNm": v for a, v in zip(AXES, edge)},
                **{k+"_kPa": v for k, v in zip(CORNERS, q)},
                nearestEdge=AXES[edge.index(min(edge))], nearestEdge_m=min(edge)/r.n,
                minimumEdgeMoment_kNm=min(edge),
                criticalCorner=CORNERS[q.index(min(q))], qMin_kPa=min(q), qMax_kPa=max(q),
                verticalDropToZero_kN=drop, increaseAbsMxToZero_kNm=dmx, increaseAbsMyToZero_kNm=dmy,
                edgeUtilization=overturn["ratio"], contactUtilization=1-drop/r.n,
                pressureIntegralError_kNm=error, sourceOverturning=overturn["status"],
                sourceClearance=clearance["status"], sourceCodeStatus=overturn["codeStatus"],
                sourceAggregate=embedded["foundation-code-compliance"]["status"])


def first_zero(start, slope):
    need(all(v > 0 for v in start), "gravity outside linear contact")
    candidates = [(-v/d, i) for i, (v, d) in enumerate(zip(start, slope)) if d < 0]
    if not candidates:
        return None, None
    scale, i = min(candidates)
    need(finite(scale) and scale > 0, "nonfinite horizontal boundary")
    return scale, i


def add(g, h, alpha):
    return Resultant(*(x+alpha*y for x, y in zip(g, h)))


def horizontal_limit(g, h, b, l):
    # Scale the entire signed horizontal case including its vertical reaction.
    # Never scale the gravity load or the footing self-weight with alpha.
    scale, ix = first_zero(corners(g, b, l), corners(h, b, l))
    if scale is None:
        return None, None, None
    def pressure(alpha):
        return min(corners(add(g, h, alpha), b, l))
    boundary = add(g, h, scale)
    need(boundary.n > 0 and min(edges(boundary, b, l)) > 0, "degenerate boundary")
    same(min(corners(boundary, b, l)), 0., "first zero corner")
    # Independently search the biaxial contact boundary, without choosing
    # a corner in advance. Stresses after loss of contact are not reported.
    lo, hi = 0., 1.
    def reserve(alpha):
        v = add(g, h, alpha)
        return v.n-6*(abs(v.x)/b+abs(v.y)/l)
    while reserve(hi) > 0:
        hi *= 2
        need(math.isfinite(hi), "no finite bracket")
    for _ in range(58):
        mid = (lo+hi)/2
        if reserve(mid) > 0:
            lo = mid
        else:
            hi = mid
    error = abs((lo+hi)/2-scale)
    same(error, 0., "contact boundary search")
    need(pressure(scale*(1-1e-6)) > 0 and pressure(scale*(1+1e-6)) < 0,
         "missing sign change at boundary")
    return scale, CORNERS[ix], error


def labels(rows, key):
    low = min(r[key] for r in rows)
    return ";".join(sorted(r["comboId"]+"/"+r["support"] for r in rows if abs(r[key]-low) <= EPS))


def exact_mm(metres):
    mm = Decimal(str(metres))*1000
    need(mm == mm.to_integral_value(), "grid not on whole millimetres")
    return int(mm)


def plan_boundary(model, pairs, width):
    # Compare squared distances in exact whole mm for the given grid.
    # Report, but do not adopt, the raw binary64 '<' comparison.
    nodes = index(model["nodes"], "id")
    below, at, raw_below, discrepancies = [], [], [], []
    for row in pairs:
        i, j = row["supportA"], row["supportB"]
        pair = i+"/"+j
        dx, dy = (abs(exact_mm(nodes[i][axis])-exact_mm(nodes[j][axis]))-width for axis in "xy")
        threshold = exact_mm(row["specifiedGap_m"])
        squared = max(dx, 0)**2+max(dy, 0)**2
        if squared < threshold**2:
            below.append(pair)
        if squared == threshold**2:
            at.append(pair)
        measured = row["signedGap_m"]
        same(max(0., measured)*1000, math.sqrt(squared), "grid Euclidean distance")
        raw = measured < row["specifiedGap_m"]
        if raw:
            raw_below.append(pair)
        if raw != (squared < threshold**2):
            discrepancies.append(pair)
    return dict(pairsBelowGap=len(below), pairsAtGap=len(at), rawBinaryLessCount=len(raw_below),
                rawComparisonDifferences=len(discrepancies), differencePairs=";".join(discrepancies),
                rawMinimumGap_m=repr(min(row["signedGap_m"] for row in pairs)))


def sensitivity(stage, model, combos, footings, reactions_by_case, split, density, original):
    # Geometric sensitivity, not a redesign. Hold every superstructure
    # reaction fixed and change only plan dimensions and the associated mass.
    sizes, patterns = [], []
    for mm in (3150, 3200, 3250, 3300):
        side = mm/1000
        nearest, pairs = layout(stage, model, footings, side)
        distance = min(nearest.values())*1000
        target = 1000*max(f["footprintClearance"] for f in footings.values())
        # In this grid the nearest spacing is exactly representable in mm.
        # Require the geometric result to agree with the independent grid.
        gap = round(distance)
        same(distance, gap, "integer mm gap")
        same(gap+mm, 3400, "nearest grid spacing")
        service, strength, bounds = [], [], []
        least_distance = math.inf
        for cid, combo in combos.items():
            for n, f in footings.items():
                factor = combo["factors"]["D"]
                own = density*GRAVITY*side**2*f["thickness"]*factor
                r = reactions_by_case[cid][n]
                v = base(r, f["thickness"], own)
                q = corners(v, side, side)
                near = min(edges(v, side, side))/v.n
                least_distance = min(least_distance, near)
                current = dict(comboId=cid, support=n, qMin_kPa=min(q), qMax_kPa=max(q))
                (service if combo["type"] == "service" else strength).append(current)
                if mm == 3150:
                    same(current["qMin_kPa"], original[cid, n]["qMin_kPa"], "baseline pressure")
                    same(near, original[cid, n]["nearestEdge_m"], "baseline resultant")
                if cid not in split:
                    continue
                pattern, gravity, horizontal = split[cid]
                g = base(gravity[n], f["thickness"], own)
                h = base(horizontal[n], f["thickness"], 0.)
                for k in REACTIONS:
                    same(gravity[n][k]+horizontal[n][k], r[k], "signed component sum", 1e-6)
                for q1, q2 in zip(corners(add(g, h, 1.), side, side), q):
                    same(q1, q2, "unit horizontal pressure")
                alpha, critical, error = horizontal_limit(g, h, side, side)
                need(alpha is not None and alpha > 1, "unexpected horizontal probe domain")
                hit = CORNERS.index(critical)
                entry = dict(stage=stage, comboId=cid, support=n, pattern=pattern,
                             qMinObserved_kPa=min(q), criticalCorner=critical,
                             gravityCorner_kPa=corners(g, side, side)[hit],
                             signedIncrement_kPa=corners(h, side, side)[hit],
                             firstZeroScale=alpha, boundarySearchError=error)
                bounds.append(entry)
                if mm == 3150:
                    patterns.append(entry)
        need((len(service), len(strength), len(bounds)) == (18, 108, 96), "width sensitivity coverage")
        margin = gap-round(target)
        metrics = plan_boundary(model, pairs, mm)
        sizes.append(dict(stage=stage, method="first", side_mm=mm, thickness_mm=600,
                          unfactoredSelfWeight_kN=side**2*.6*density*GRAVITY,
                          unfactoredSelfPressure_kPa=.6*density*GRAVITY,
                          minGap_mm=gap, declaredGap_mm=round(target), signedGapMargin_mm=margin,
                          gapPosition="at" if margin == 0 else "above" if margin > 0 else "below",
                          **metrics,
                          overlapPairs=sum(p["overlap_m2"] > 0 for p in pairs),
                          minService_kPa=min(x["qMin_kPa"] for x in service),
                          maxService_kPa=max(x["qMax_kPa"] for x in service),
                          minStrength_kPa=min(x["qMin_kPa"] for x in strength),
                          maxStrength_kPa=max(x["qMax_kPa"] for x in strength),
                          minCornerCases=labels(strength+service, "qMin_kPa"),
                          minEdgeDistance_m=least_distance,
                          firstZeroScale=min(x["firstZeroScale"] for x in bounds),
                          firstZeroCases=labels(bounds, "firstZeroScale"),
                          maxSearchDifference=max(x["boundarySearchError"] for x in bounds),
                          designChangeApplied=False, capacityAndSoil="NOT_CHECKED"))
    return sizes, patterns


def summarize(run, cases):
    counts = run["summary"]["counts"]
    for status in ("NG", "NOT_CHECKED"):
        need(counts[status] == sum(r["status"] == status for r in run["rows"]), "source disposition")
    return dict(supportCases=len(cases), sourceNG=counts["NG"], sourceNotChecked=counts["NOT_CHECKED"],
                sourceFootingStatus=run["footingReview"]["status"],
                sourceFoundationNG=sum(r["status"] == "NG" and r["checkId"].startswith("foundation-")
                                       for r in run["rows"]),
                groundPendingRows=3*sum(c["purpose"] == "service" for c in cases),
                minPressureKPa=min(c["qMin_kPa"] for c in cases), minPressureCases=labels(cases, "qMin_kPa"),
                minDistanceToEdgeM=min(c["nearestEdge_m"] for c in cases),
                minSignedEdgeMomentKNm=min(c["minimumEdgeMoment_kNm"] for c in cases),
                minVerticalDropToZeroKN=min(c["verticalDropToZero_kN"] for c in cases),
                maxEdgeUtilization=max(c["edgeUtilization"] for c in cases),
                maxContactUtilization=max(c["contactUtilization"] for c in cases),
                maxPressureIntegralErrorKNm=max(c["pressureIntegralError_kNm"] for c in cases))


def pressure_change(before, after, method):
    # At a fixed 3.15 m footprint, split the observed change into
    # axial load and two *absolute* moment terms, including corner changes.
    side = 3.15
    normal = (after["N_kN"]-before["N_kN"])/side**2
    mx, my = (-6*(abs(after[k])-abs(before[k]))/side**3 for k in ("Mx_kNm", "My_kNm"))
    same(normal+mx+my, after["qMin_kPa"]-before["qMin_kPa"], "observed pressure decomposition")
    return {method+"AxialEffect_kPa": normal, method+"MxEffect_kPa": mx, method+"MyEffect_kPa": my}


def compare_cases(data):
    # Compare only actually observed states. No scaling a Direct solution.
    rows = []
    for cid, n in sorted(data["before", "direct"]):
        bf, tf = (data[k, "first"][cid, n] for k in STAGES)
        bd, td = (data[k, "direct"][cid, n] for k in STAGES)
        rows.append(dict(comboId=cid, support=n, purpose=tf["purpose"],
                          beforeFirstMin_kPa=bf["qMin_kPa"], trialFirstMin_kPa=tf["qMin_kPa"],
                          beforeDirectMin_kPa=bd["qMin_kPa"], trialDirectMin_kPa=td["qMin_kPa"],
                          beforeDirectMinusFirst_kPa=bd["qMin_kPa"]-bf["qMin_kPa"],
                          trialDirectMinusFirst_kPa=td["qMin_kPa"]-tf["qMin_kPa"],
                          firstTrialMinusBefore_kPa=tf["qMin_kPa"]-bf["qMin_kPa"],
                          directTrialMinusBefore_kPa=td["qMin_kPa"]-bd["qMin_kPa"],
                          firstEdgeDistanceChange_m=tf["nearestEdge_m"]-bf["nearestEdge_m"],
                          directEdgeDistanceChange_m=td["nearestEdge_m"]-bd["nearestEdge_m"],
                          **pressure_change(bf, tf, "first"), **pressure_change(bd, td, "direct")))
    return rows


def run_audit(folder):
    packets, digests = {}, {}
    for key, name in METHODS.items():
        packets[key], digests[key] = read(folder/name)
    need(packets["direct"]["version"] == "rc31-elastic-pilot-v2" and
         packets["first"]["version"] == "rc33-first-order-study-v1" and
         packets["direct"]["selected"] == packets["first"]["directSelected"] == "trial" and
         packets["direct"]["engineeringQualification"] == "NOT_ESTABLISHED" and
         packets["first"]["disposition"] == "REVIEW_REQUIRED" and
         all(p["designTransferAllowed"] is False for p in packets.values()), "paired review required")
    tables = {k: [] for k in ("cases", "layout", "lateral", "widths")}
    observed, reports, hashes = {}, {}, {}
    for stage, book in STAGES.items():
        source = packets["direct"][stage]["sourceHash"]
        need(source == packets["first"][stage]["sourceHash"], "unpaired stage")
        hashes[stage] = source
        model = load_model(folder/book, source)
        combos = index(model["loadCombinations"], "id")
        need(len(combos) == 21 and sum(c["type"] == "service" for c in combos.values()) == 3
             and sum(c["type"] == "strength" for c in combos.values()) == 18, "combination scope")
        footings = index(model["designDetails"]["foundations"], "nodeId")
        density, = [m["density"] for m in model["materials"] if m["id"] == "concrete" and m["version"] == 1]
        need(density == 2.4, "material density")
        nearest, plan = layout(stage, model, footings)
        tables["layout"].extend(plan)
        for method, packet in packets.items():
            run = packet[stage]
            forces = reactions(run["responses"], combos, footings.keys())
            cases, checks = check_source(run, model, combos, footings)
            group = {}
            for cid, combo in combos.items():
                for n, f in footings.items():
                    weight = f["B"]*f["L"]*f["thickness"]*density*GRAVITY*combo["factors"]["D"]
                    row = cases[cid, "foundation:"+n]
                    group[cid, n] = case_record(stage, method, cid, combo, n, f, forces[cid][n], row,
                                                checks, nearest[n], weight)
            observed[stage, method] = group
            tables["cases"].extend(group.values())
            reports[stage+"_"+method] = summarize(run, list(group.values()))
            if method == "first":
                sizes, probes = sensitivity(stage, model, combos, footings, forces,
                                            get_split(run, combos, footings), density, group)
                tables["widths"].extend(sizes)
                tables["lateral"].extend(probes)
    tables["changes"] = compare_cases(observed)
    counts = {k: len(v) for k, v in tables.items()}
    need(counts == dict(cases=504, layout=30, lateral=192, widths=8, changes=126), "audit coverage")
    comparison = tables["changes"]
    widths = [{k: r[k] for k in ("stage", "side_mm", "minGap_mm", "signedGapMargin_mm",
                                    "pairsBelowGap", "pairsAtGap", "rawComparisonDifferences",
                                    "minStrength_kPa", "maxService_kPa", "firstZeroScale")}
              for r in tables["widths"]]
    result = dict(scope="rc33-footing-margins-v1", numericalAgreement=True,
                  analysisFileSha256=digests,
                  designTransferAllowed=False, designChangeApplied=False, sourceHashes=hashes,
                  groundBasis="assumed", externalGroundReviewRequired=True,
                  codeStabilityFactors="NOT_CHECKED", adoptedSafetyFactor=None,
                  fullContactBasis="q = N/A + Mx*y/Ix - My*x/Iy. Corner zero is onset of decompression. "
                                   "contactUtilization = 1 - qmin/(N/A), not a soil capacity check.",
                  edgeBasis="Signed inward distance times N. xPlus is the +X face parallel to Y. "
                            "Resultant location is not an overturning safety factor.",
                  perturbationBasis="One change at a time. Reduce N with moments fixed or increase "
                                    "one absolute moment with N and the other moment fixed.",
                  horizontalBasis="First order only. Keep gravity and factored footing weight fixed. "
                                  "Scale every reaction component of one signed horizontal pattern. "
                                  "The first zero is a linear full-contact boundary, not a capacity.",
                  widthBasis="First order only. Same square size on all six footings. Recompute "
                             "factored footing weights only. Hold thickness and superstructure reactions fixed.",
                  widthNotChecked=["reinforcement", "shear", "soil", "reaction redistribution",
                                   "soil-structure interaction"],
                  planBasis="Signed distance between plan rectangles. Compare the declared 200 mm on "
                            "the input grid in whole millimetres. Raw binary rounding differences are "
                            "reported separately. No excavation, construction tolerance or parcel check.",
                  basePressureChange="At fixed plan size B=L, delta(qmin) = delta(N)/B^2 "
                                     "- 6*(delta(abs(Mx))+delta(abs(My)))/B^3.",
                  observed=reports, widths=widths, rowCounts=counts,
                  checkedWidthLoadPairs=len(tables["widths"])*96,
                  directExtrapolation=False, horizontalScaleAtObservedLoad=1,
                  matchedDirectPressureDecreases=sum(c["directTrialMinusBefore_kPa"] < -EPS for c in comparison),
                  matchedFirstPressureDecreases=sum(c["firstTrialMinusBefore_kPa"] < -EPS for c in comparison),
                  maxBoundarySearchDifference=max(v["maxSearchDifference"] for v in tables["widths"]))
    return tables, result


def self_test():
    # Synthetic boundary tests. No source data or files are changed.
    r = Resultant(60., 30., 0.)
    same(min(corners(r, 3., 4.)), 0., "one-axis contact")
    same(min(corners(Resultant(60., 15., -20.), 3., 4.)), 0., "biaxial contact")
    same(min(edges(Resultant(60., 90., 0.), 3., 4.)), 0., "edge crossing")
    need(min(edges(Resultant(60., 91., 0.), 3., 4.)) < 0, "outside edge")
    partial = Resultant(60., 16., -20.)
    need(min(corners(partial, 3., 4.)) < 0 < min(edges(partial, 3., 4.)),
         "contact loss differs from edge crossing")
    same(horizontal_limit(Resultant(60., 0., 0.), Resultant(-6., 12., 0.), 3., 4.)[0],
         2., "coupled vertical change")
    need(first_zero([2., 1.], [0., 2.]) == (None, None), "no adverse slope")
    origin = Rect(0., 0., 2., 2.)
    geometries = [(Rect(2., 0., 2., 2.), 0., 0.), (Rect(1., 1., 2., 2.), -1., 1.),
                  (Rect(5., 6., 2., 2.), 5., 0.), (Rect(0., 0., 1., 1.), -1.5, 1.)]
    for rect, distance, overlap in geometries:
        _, _, gap, area = signed_gap(origin, rect)
        same(gap, distance, "test distance")
        same(area, overlap, "test overlap")
    model = {"nodes": [dict(id="a", x=0, y=0), dict(id="b", x=0, y=3.4)]}
    for size, below, at in ((3199, 0, 0), (3200, 0, 1), (3201, 1, 0)):
        pair = dict(supportA="a", supportB="b", signedGap_m=3.4-size/1000, specifiedGap_m=.2)
        metrics = plan_boundary(model, [pair], size)
        need((metrics["pairsBelowGap"], metrics["pairsAtGap"]) == (below, at), "mm boundary")
    signed = Resultant(60., 8., -4.)
    q = corners(signed, 3., 4.)
    row = dict(contact=dict(ok=True, contact="full", ex=8/60, ey=-4/60, area=12.,
                            qmin=min(q), qmax=max(q), pressurePlane=[5., 8/9, -.25]),
               loadLedger=dict(ok=True, columnOffsetX=0, columnOffsetY=0, totalN=60., totalMy=-8.,
                               totalMx=-4., distribution="uniform-centered-over-entire-footing"))
    match_contact(signed, row, 3., 4.)
    blocked = []
    for section, key, value in (("contact", "pressurePlane", [5., -8/9, -.25]),
                                ("contact", "qmin", 0.), ("loadLedger", "totalMy", 8.),
                                ("loadLedger", "columnOffsetY", .1)):
        altered = {**row, section: {**row[section], key: value}}
        try:
            match_contact(signed, altered, 3., 4.)
        except ValueError:
            blocked.append(key)
        else:
            raise ValueError("bad test input accepted " + key)
    return dict(geometryCases=len(geometries), boundaryCases=7, millimetreCases=3,
                rejectedMutations=blocked)


def write(prefix, tables, summary):
    files = {k: Path(str(prefix)+k+".csv") for k in tables}
    target = Path(str(prefix)+"summary.json")
    need(prefix.parent.is_dir() and not any(p.exists() for p in [target, *files.values()]),
         "use a new prefix in an existing directory")
    contents = json.dumps(summary, ensure_ascii=False, allow_nan=False, indent=2)
    for name, rows in tables.items():
        with files[name].open("x", encoding="utf-8-sig", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
            writer.writeheader()
            for row in rows:
                writer.writerow({k: format(v, ".12g") if isinstance(v, float) else v for k, v in row.items()})
    with target.open("x", encoding="utf-8", newline="\n") as handle:
        handle.write(contents+"\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", nargs="?", type=Path)
    parser.add_argument("--prefix", type=Path, help="optional file prefix in an existing directory")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    tests = self_test() if args.self_test else None
    if not args.folder:
        if not tests or args.prefix:
            parser.error("RUN required except for --self-test alone")
        print(json.dumps(tests))
        return
    tables, summary = run_audit(args.folder)
    if tests:
        summary["selfTests"] = tests
    if args.prefix:
        write(args.prefix, tables, summary)
    print(json.dumps(summary, allow_nan=False, indent=2))


if __name__ == "__main__":
    main()
