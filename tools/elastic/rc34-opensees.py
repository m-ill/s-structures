"""OpenSees verification of the fixed RC31 example. Units are kN, m, radians.

Run only from the full source package. Requires OpenSeesPy 3.8.0.0.
No S-Structures solver matrices or analysis results are input to OpenSees.
"""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import runpy

import openseespy.opensees as ops


def need(condition, detail):
    if not condition:
        raise ValueError(detail)


def unique(pairs):
    result = dict(pairs)
    need(len(result) == len(pairs), "duplicate JSON key")
    return result


def load(path):
    return json.loads(path.read_bytes(), object_pairs_hook=unique)


def solve(model, case, div, second, *, rigid=True, mixed_beams=False):
    ops.wipe()
    ops.model("basic", "-ndm", 3, "-ndf", 6)
    nodes = {r["id"]: i for i, r in enumerate(model["nodes"], 1)}
    coords = {r["id"]: tuple(r[k] for k in "xyz") for r in model["nodes"]}
    fixed = {r["id"] for r in model["nodes"] if r.get("support") == "fixed"}
    settings = model["analysisSettings"]
    need(len(nodes) == 24 and len(fixed) == 6 and settings["shearDeformation"]
         and not settings["includeSelfWeight"] and settings["pDeltaMethod"] == "direct"
         and settings["elasticGeometricStiffness"] == "timoshenko-consistent-v1", "RC31 scope")
    for name, tag in nodes.items():
        ops.node(tag, *coords[name])
        if name in fixed:
            ops.fix(tag, *([1]*6))
    tied = set()
    for floor in model["diaphragms"]:
        ids = floor["nodeIds"]
        need(floor["type"] == "rigid" and len(ids) == len(set(ids)) == 6
             and not tied.intersection(ids) and len({coords[n][2] for n in ids}) == 1, "rigid floor")
        # Retain a real joint, not the centroid used by the application.
        if rigid:
            ops.rigidDiaphragm(3, *(nodes[n] for n in ids))
        tied.update(ids)
    need(tied == nodes.keys()-fixed, "support and floor inventory")
    sections = {s["id"]+"@"+str(s["version"]): s for s in model["sections"]}
    materials = {s["id"]+"@"+str(s["version"]): s for s in model["materials"]}
    spans, elements = {}, {}
    next_node = len(nodes) + 1
    etag = 0
    raised = all(m["matId"] == "RC39-FC69p2@1" for m in model["members"])
    for i, m in enumerate(model["members"], 1):
        name = m["id"]
        s = sections[m["secId"]]
        material = materials[m["matId"]]
        mat = material["elastic"]
        fc = material["strength"]["concrete"]["fck"]
        # The C39 grade sensitivity has two explicit trial records, distinct from the legacy materials.
        alternate = (69.2, "RC39-FC69p2@1") if raised or name.startswith(("C2", "C3")) else (49.5, "RC39-FC49p5@1")
        zoned = (fc, m["matId"]) == alternate
        need(zoned or not m["matId"].startswith("RC39-FC"), "unexpected zoned grade")
        increment = min(6, fc / 10) if zoned else 4
        need(name not in spans and m["type"] == "frame" and s["shape"] == "RECT"
             and m["releases"] == {"i": "rigid", "j": "rigid"} and not m.get("taper")
             and m["localAxis"] == {"roll": 0, "strongAxis": "z"}
             and s["dimensionUnit"] == "mm" and (zoned or fc in (36, 40) or
                 (mixed_beams and fc == 30 and name.startswith(("BX", "BY"))))
             and mat["E"] == round(8500*math.cbrt(fc+increment))
             and mat["nu"] == .2, "member scope")
        e = mat["E"] * 1000
        g = e/(2*(1+mat["nu"]))
        p = s["properties"]
        a, b = m["n1"], m["n2"]
        start, end = coords[a], coords[b]
        delta = tuple(t-r for r, t in zip(start, end))
        span = math.dist(start, end)
        need(span > 0 and sum(x != 0 for x in delta) == 1, "Cartesian members only")
        column = delta[2] > 0
        need(column == name.startswith("C") and (column or delta[2] == 0), "member direction")
        # x = member direction. Local y = global X (columns) or Z (beams).
        local_z = (0., 1., 0.) if column else (delta[1]/span, -delta[0]/span, 0.)
        ops.geomTransf("PDelta" if second else "Linear", i, *local_z)
        factor = .70 if column else .35
        spans[name] = span
        elements[name] = []
        left = nodes[a]
        for j in range(1, div+1):
            if j == div:
                right = nodes[b]
            else:
                right, next_node = next_node, next_node+1
                ops.node(right, *(v+w*j/div for v, w in zip(start, delta)))
            etag += 1
            ops.element("ElasticTimoshenkoBeam", etag, left, right, e, g, p["A"], p["J"],
                        factor*p["Iy"], factor*p["Iz"], p["Ay"], p["Az"], i,
                        *(["-geomNonlinear"] if second else []))
            elements[name].append(etag)
            left = right
    need(len(elements) == 39 and len(model["loads"]) == 216, "inventory")
    ops.timeSeries("Linear", 1)
    ops.pattern("Plain", 1, 1)
    udl = dict.fromkeys(elements, 0.)
    for r in model["loads"]:
        f = case["factors"].get(r["case"], 0)
        if not f:
            continue
        d = r["dir"]
        coefficient = f*{"+": 1, "-": -1}[d[0]]
        if r["type"] == "nodal":
            vector = [0.]*6
            vector["xyz".index(d[1])] = coefficient*r["P"]
            ops.load(nodes[r["node"]], *vector)
        else:
            need(r["type"] == "udl" and d == "-z" and r["member"].startswith("B"), "load scope")
            udl[r["member"]] += coefficient*r["w"]
    for name, w in udl.items():
        if w:
            ops.eleLoad("-ele", *elements[name], "-type", "-beamUniform", w, 0., 0.)
    ops.constraints("Transformation")
    ops.numberer("RCM")
    ops.system("BandGeneral")
    ops.test("NormDispIncr", 1.e-13, 30)
    ops.algorithm("Newton")
    ops.integrator("LoadControl", 1.)
    ops.analysis("Static")
    need(ops.analyze(1) == 0 and ops.getTime() == 1.0, "OpenSees convergence")
    ops.reactions()
    return {"displacements": {n: ops.nodeDisp(i) for n, i in nodes.items()},
            "supports": {n: ops.nodeReaction(nodes[n]) for n in sorted(fixed)},
            "segments": {n: [ops.eleResponse(k, "localForce") for k in tags] for n, tags in elements.items()},
            "spans": spans, "udl": udl, "iterations": ops.testIter()}


def polynomial(result, member, axis, i):
    # Fractional distance along a single subelement. Endpoint actions plus
    # the transverse uniform-load parabola determine the moment field.
    rows = result["segments"][member]
    row = rows[i]
    if axis == "My":
        return row[4], -row[10]-row[4], 0.
    quadratic = result["udl"][member]*(result["spans"][member]/len(rows))**2/2
    return -row[5], row[11]+row[5]-quadratic, quadratic


def value(poly, x):
    a, b, c = poly
    return a+x*(b+x*c)


def roots(poly):
    a, b, c = poly
    if c == 0:
        if b:
            yield -a/b
        return
    disc = b*b-4*a*c
    if disc >= 0:
        t = -.5*(b+math.copysign(math.sqrt(disc), b))
        yield t/c
        if t:
            yield a/t


def stations(one, two, member, axis):
    """Solve the four signed quadratics, independently of JS bisection.

    On any failed section, abs(M2) is the larger moment. Therefore the
    threshold curve is (1-rel)*abs(M2) - 1.4*abs(M1) - absTol == 0.
    Keep every candidate root, even for opposite signs, and test each cell.
    """
    span = one["spans"][member]
    count = len(one["segments"][member])
    need(len(two["segments"][member]) == count, "unequal meshes")
    intervals, extrema = [], [0.]*4
    for i in range(count):
        p, q = [polynomial(r, member, axis, i) for r in (one, two)]
        zeros = [*roots(p)]
        cuts = [0., 1., *zeros, *roots(q)]
        for a in (-1, 1):
            for b in (-1, 1):
                u, v, w = (a*(1.-1.e-9)*x-1.4*b*y for x, y in zip(q, p))
                cuts.extend(roots((u-1.e-9, v, w)))
        for j, poly in enumerate((p, q)):
            xs = [0., 1.]
            if poly[2]:
                xs.append(max(0., min(1., -poly[1]/(2*poly[2]))))
            for k, sign in enumerate((1, -1)):
                extrema[2*j+k] = max(extrema[2*j+k], *(sign*value(poly, x) for x in xs))
        xs = sorted(set(x for x in cuts if 0 <= x <= 1))
        for start, end in zip(xs, xs[1:]):
            mid = (start+end)/2
            m1, m2 = abs(value(p, mid)), abs(value(q, mid))
            if m2-1.4*m1 <= 1.e-9*(1+max(m1, m2)):
                continue
            left, right = ((i+x)*span/count for x in (start, end))
            a = math.copysign(1., value(p, mid))
            b = math.copysign(1., value(q, mid))
            aa, bb, cc = (b*x-1.4*a*y for x, y in zip(q, p))
            samples = [start, end]
            if cc and start < -bb/(2*cc) < end:
                samples.append(-bb/(2*cc))
            peak, station = max((value((aa, bb, cc), x), (i+x)*span/count) for x in samples)
            zone = any(start <= z <= end for z in zeros)
            if intervals and abs(intervals[-1][1]-left) < 1.e-12:
                interval = intervals[-1]
                interval[1] = right
                interval[2] |= zone
                if peak > interval[3]:
                    interval[3:] = [peak, station]
            else:
                intervals.append([left, right, zone, peak, station])
    return intervals, extrema


def moment(result, member, axis, x):
    n = len(result["segments"][member])
    y = x*n/result["spans"][member]
    need(0 <= y <= n+1.e-12, "section coordinate")
    i = min(n-1, int(y))
    return value(polynomial(result, member, axis, i), y-i)



TOL = {"cutMomentKNm": 1.e-6, "cutForceKN": 1.e-6, "translationM": 1.e-9, "rotationRad": 1.e-9,
       "endForceKN": 1.e-6, "endMomentKNm": 1.e-6,
       "supportForceKN": 1.e-6, "supportMomentKNm": 1.e-6,
       "peakMomentKNm": 1.e-6, "controlMomentKNm": 1.e-6,
       "intervalBoundaryM": 1.e-6, "intervalPeakKNm": 1.e-6,
       "intervalStationM": 1.e-6}
UNITS = ("rx", "ry", "rz", "rmx", "rmy", "rmz")


def forces_at(result, member, x):
    segments = result["segments"][member]
    z = x*len(segments)/result["spans"][member]
    i = min(len(segments)-1, int(z))
    t, r = z-i, segments[i]
    return [r[j+6]*t-r[j]*(1-t) for j in range(4)]+[moment(result, member, axis, x) for axis in ("My", "Mz")]


def compare(model, direct, linear, folder, meta, stage, write_axis, write_zone, cuts=None, *, mixed_beams=False):
    """Reconstruct both solution fields and compare physical and interior results."""
    need(direct["sourceHash"] == linear["sourceHash"] == meta["sourceHash"]
         and linear["designTransferAllowed"] is direct["designTransferAllowed"] is False, "source identity")
    ids = [c["id"] for c in model["loadCombinations"]]
    need(direct["comboIds"] == linear["comboIds"] == ids and len(set(ids)) == len(ids) == 21
         and set(meta["files"]) == set(ids) and all(i.isascii() and i.replace("-", "").isalnum() for i in ids),
         "case inventory")
    need(len(direct["responses"]) == len(linear["responses"]) == 21, "response coverage")
    members = [r["id"] for r in model["members"]]
    checks = [r for r in direct["rows"] if r["checkId"] == "rc-stability"]
    rows = {(r["comboId"], r["entityId"]): r for r in checks}
    need(len(rows) == len(checks) == len(ids)*39, "stability coverage")
    samples = {}
    if cuts is not None:
        samples = {(r["comboId"], r["memberId"], r["axis"], r["index"]): r for r in cuts["rows"]}
        need(len(samples) == len(cuts["rows"]) and cuts["sourceHash"] == direct["sourceHash"]
             and cuts["designTransferAllowed"] is False, "concurrent cuts")
    errors, counts = {}, {}
    hits = axes = zones = zeroes = ends = sections = observed = 0
    iterations = []
    effect = 0.
    distinct = 0

    def close(key, x, y):
        need(type(y) in (float, int) and type(x) in (float, int) and math.isfinite(x) and math.isfinite(y),
             "non-numeric comparison")
        delta = abs(x-y)
        need(delta <= TOL[key], f"{stage} {cid} {key} {delta}")
        errors[key] = max(errors.get(key, 0.), delta)
        counts[key] = counts.get(key, 0)+1

    def vector(tag1, tag2, x, y, length=6):
        need(len(x) == len(y) == length, "incomplete vector")
        for j, (a, b) in enumerate(zip(x, y)):
            close(tag1 if j % 6 < 3 else tag2, a, b)

    for case, dr, fr in zip(model["loadCombinations"], direct["responses"], linear["responses"]):
        cid = case["id"]
        need(dr["id"] == fr["id"] == cid, "response identity")
        if folder is None:
            raw = meta["files"][cid]
        else:
            data = (folder/(cid+".json")).read_bytes()
            need(meta["files"][cid] == {"sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)},
                 "response digest")
            raw = json.loads(data, object_pairs_hook=unique)
        need(len(dr["reactions"]) == 6 and all(all(raw["reactions"][r["node"]][k] == r[k] for k in UNITS)
                                                for r in dr["reactions"]), "direct reaction source")
        need(raw["combo"] == case and raw["method"] == "direct", "combo mismatch")
        n, n1 = (r["mesh"]["divisions"] for r in (dr, fr))
        need(n in (4, 6, 8) and n1 in (4, 6, 8) and dr["mesh"]["converged"] is fr["mesh"]["converged"] is True,
             "mesh convergence")
        first = solve(model, case, n, False, mixed_beams=mixed_beams)
        second = solve(model, case, n, True, mixed_beams=mixed_beams)
        separate = solve(model, case, n1, False, mixed_beams=mixed_beams) if n1 != n else first
        distinct += n1 != n
        iterations.append(second["iterations"])
        for response, result in ((fr, separate), (raw, second)):
            is_raw = response is raw
            displacements = response["disp" if is_raw else "displacements"]
            reactions = response["reactions"] if is_raw else {r["node"]: r for r in response["reactions"]}
            forces = response["memberResults"] if is_raw else {r["id"]: r for r in response["forces"]}
            need(result["displacements"].keys() == displacements.keys() and result["supports"].keys() == reactions.keys()
                 and result["segments"].keys() == forces.keys(), "output inventory")
            for name, vector6 in result["displacements"].items():
                vector("translationM", "rotationRad", vector6, displacements[name])
            for name, vector6 in result["supports"].items():
                vector("supportForceKN", "supportMomentKNm", vector6, [reactions[name][k] for k in UNITS])
            for member, seq in result["segments"].items():
                need(len(seq) in (4, 6, 8) and all(len(v) == 12 and all(map(math.isfinite, v)) for v in seq),
                     "local force response")
                vector("endForceKN", "endMomentKNm", seq[0][:6]+seq[-1][6:], forces[member]["end"], 12)
        for name, u in first["displacements"].items():
            effect = max(effect, *(abs(x-y) for x, y in zip(u[:3], second["displacements"][name][:3])))
        for member in members:
            row = rows.pop((cid, member))
            if case["type"] != "strength":
                need(row["status"] == "N_A", "service case marked as strength")
                continue
            failed = False
            need([v["axis"] for v in row["moments"]] == ["My", "Mz"], "axis inventory")
            for item in row["moments"]:
                axis = item["axis"]
                actual, peaks = stations(first, second, member, axis)
                info = item["diagnostic"]
                expected = info["intervals"]
                need(len(info["ends"]) == 2 and info["ends"][0]["x"] == 0
                     and abs(info["ends"][1]["x"]-first["spans"][member]) < 1.e-12, "physical ends")
                if actual:
                    close("controlMomentKNm", max(z[3] for z in actual), item["control"]["excess"])
                need(len(actual) == len(expected), f"{cid} {member} {axis} zones")
                need([p["sign"] for p in item["peaks"]] == [1, -1], "peak coverage")
                for j, key in enumerate(("first", "second")):
                    for k in (0, 1):
                        close("peakMomentKNm", peaks[2*j+k], item["peaks"][k][key]["value"])
                for p in [item["control"], *info["ends"], *expected]:
                    for result, key in ((first, "firstOrder"), (second, "secondOrder")):
                        close("controlMomentKNm", moment(result, member, axis, p["x"]), p[key])
                for i, ((l, r, zero, excess, x), record) in enumerate(zip(actual, expected)):
                    at_end = l == 0 or abs(r-first["spans"][member]) < 1.e-12
                    need(zero is record["firstZero"] and at_end is record["physicalEnd"], "interval interpretation")
                    close("intervalBoundaryM", l, record["start"])
                    close("intervalBoundaryM", r, record["end"])
                    close("intervalPeakKNm", excess, record["maxExcess"])
                    close("intervalStationM", x, record["x"])
                    if cuts is not None:
                        point = samples.pop((cid, member, axis, i+1))
                        need(point["x"] == record["x"] and point["side"] == record["side"] and
                             point["start"] == record["start"] and point["end"] == record["end"], "cut identity")
                        vector("cutForceKN", "cutMomentKNm", forces_at(second, member, point["x"]),
                               [point[k] for k in ["N", "Vy", "Vz", "T", "My", "Mz"]])
                    write_zone([stage, cid, member, axis, i+1, n, l, r, zero, at_end, excess, x,
                                record["start"], record["end"], record["maxExcess"], record["x"],
                                *forces_at(second, member, record["x"])])
                    zones += 1
                    zeroes += zero
                    ends += at_end
                failed |= bool(actual)
                observed += 1
                axes += bool(actual)
                write_axis([stage, cid, member, axis, n, "NG" if actual else "OK", len(actual),
                            *peaks, row["status"]])
            need(row["status"] == ("NG" if failed else "OK"), "stability result")
            hits += failed
            sections += 1
    expected_checks = set(TOL) if cuts is not None else set(TOL)-{"cutMomentKNm", "cutForceKN"}
    need(not samples and not rows and sections == 702 and observed == 1404 and effect > 1.e-9
         and set(errors) == expected_checks,
         "incomplete comparison or geometric stiffness inactive")
    totals = dict(memberCases=hits, exceedingAxes=axes, intervals=zones, firstZeroIntervals=zeroes, physicalEndIntervals=ends)
    need(all(direct["stability"][k] == v for k, v in totals.items()), "stability summary")
    return {"sourceHash": direct["sourceHash"], "comparisons": counts, "absoluteMax": errors,
            "physicalResults": {"firstOrderCases": 21, "directCases": 21, "additionalFirstOrderMeshes": distinct,
                                "maxSecondOrderTranslationChangeM": effect, "maxSecondOrderIterations": max(iterations)},
            "strength": {"memberCasesCompared": sections, "axesCompared": observed, **totals}}



def seismic_cases(model, detail):
    """Independently reconstruct accidental eccentricity and the KDS index.

    Only the given force patterns are compared. Uncoupled beam axial
    forces use a second, different model as a restraint sensitivity.
    """
    from copy import deepcopy
    nodes = {r["id"]: r for r in model["nodes"]}
    members = {r["id"]: r for r in model["members"]}
    result = detail["seismic"]
    need(result["sourceHash"] == detail["sourceHash"] and result["seismicDesignQualified"] is False,
         "seismic scope")
    runs = {(r["pattern"], r["offset"]): r for r in result["runs"]}
    rows = {(r["pattern"], r["offset"], r["level"], r["IE"]): r for r in result["rows"]}
    need(len(runs) == len(result["runs"]) == 12 and len(rows) == len(result["rows"]) == 108,
         "seismic inventory")
    maximum = {}
    def close(key, values, saved, tol):
        need(len(values) == len(saved) and all(math.isfinite(i) for i in [*values, *saved]), key)
        error = max(abs(x-y) for x, y in zip(values, saved))
        need(error <= tol, f"eccentric {key} {error}")
        maximum[key] = max(maximum.get(key, 0.), error)

    vertical = {}
    for load in model["loads"]:
        if load["case"] not in ("D", "L", "S"):
            continue
        if load["type"] == "nodal":
            z = nodes[load["node"]]["z"]
            p = load["P"]
        else:
            m = members[load["member"]]
            a, b = [nodes[m[end]] for end in ("n1", "n2")]
            z = a["z"]
            p = load["w"] * math.hypot(a["x"]-b["x"], a["y"]-b["y"])
        vertical[z] = vertical.get(z, 0.) + p
    largest = largest_drift = largest_floor = largest_twist = centre_max = 0.
    above = drift_above = 0
    for pattern in ("EX", "EX-NEG", "EY", "EY-NEG"):
        j = 0 if pattern[1] == "X" else 1
        cross = "yx"[j]
        half = (3.6, 2.5)[j]
        for offset in (-.05, 0., .05):
            record = runs.pop((pattern, offset))
            test = deepcopy(model)
            horizontal = {}
            for story in model["stories"]:
                z = story["topZ"]
                forces = [l for l in test["loads"] if l["case"] == pattern and nodes[l["node"]]["z"] == z]
                # Derive the required change from the two exterior lines.
                # The middle row of the 2x3 array has zero lever arm.
                total = sum(l["P"] for l in forces)
                horizontal[z] = total
                low, high = [fn(nodes[l["node"]][cross] for l in forces) for fn in (min, max)]
                for side, edge in ((-1, low), (1, high)):
                    group = [l for l in forces if nodes[l["node"]][cross] == edge]
                    for load in group:
                        load["P"] += side*total*2*half*offset/((high-low)*len(group))
            solved = solve(test, {"factors": {pattern: 1}}, record["mesh"], False)
            u = solved["displacements"]
            need(set(record["displacements"]) == set(nodes), "eccentric displacement inventory")
            for n, vector in u.items():
                close("translationM", vector[:3], record["displacements"][n][:3], 1.e-9)
                close("rotationRad", vector[3:], record["displacements"][n][3:], 1.e-9)
            ends = {v["id"]: v["end"] for v in record["forces"]}
            need(len(ends) == len(record["forces"]) == 39, "eccentric end inventory")
            for member, segments in solved["segments"].items():
                close("memberEndsKNorKNm", segments[0][:6]+segments[-1][6:], ends[member], 1.e-6)

            def moves(z):
                # Extrapolate translations of the two outer grid lines.
                by_line = [(p[cross], u[n][j]) for n, p in nodes.items() if p["z"] == z]
                low, high = min(by_line), max(by_line)
                middle = .5*(low[1]+high[1])
                increment = half*(high[1]-low[1])/(high[0]-low[0])
                return middle-increment, middle, middle+increment

            for s in model["stories"]:
                Px = sum(p for z, p in vertical.items() if z >= s["topZ"])
                V = sum(p for z, p in horizontal.items() if z >= s["topZ"])
                drift = [abs(x-y) for x, y in zip(moves(s["topZ"]), moves(s["baseZ"]))]
                d1, d2 = drift[0], drift[-1]
                f1, _, f2 = map(abs, moves(s["topZ"]))
                twist = 2*max(d1, d2)/(d1+d2)
                floor = 2*max(f1, f2)/(f1+f2)
                largest_twist, largest_floor = max(largest_twist, twist), max(largest_floor, floor)
                for IE in (1., 1.2, 1.5):
                    r = rows.pop((pattern, offset, s["index"], IE))
                    close("cutForcesKN", [Px, V], [r["Px"], r["V"]], 1.e-6)
                    theta, edge = (d*Px/(V*s["height"]*IE) for d in [drift[1], max(drift)])
                    need(0 <= theta <= edge < 1, "unstable storey")
                    close("floorAndDriftRatios", [twist, floor], [r["driftRatio"], r["floorRatio"]], 1.e-9)
                    close("elasticDriftM", [drift[1], max(drift)], [r["mid"], r["edge"]], 1.e-9)
                    close("theta", [theta, edge, .5/5.5], [r["theta"], r["edgeTheta"], r["limit"]], 1.e-10)
                    need(r["boundsMet"] is (edge <= min(.1, .5/5.5)), "seismic index comparison")
                    grade, limit = {1.: ("II", .02), 1.2: ("I", .015), 1.5: ("S", .010)}[IE]
                    capacity = limit*s["height"]
                    dm, de = [5.5*d/IE for d in (drift[1], max(drift))]
                    use = de/((1-edge)*capacity)
                    close("designDriftM", [dm, de, capacity], [r["designMid"], r["designEdge"], r["allowance"]], 1.e-9)
                    close("driftRatioBound", [use], [r["driftRatioBound"]], 1.e-9)
                    need(grade == r["grade"] and r["driftBoundMet"] is (use <= 1), "grade or drift scope")
                    largest_drift = max(largest_drift, use)
                    largest = max(largest, edge)
                    centre_max = max(centre_max, theta)
                    above += not r["boundsMet"]
                    drift_above += not r["driftBoundMet"]
    summary = result["summary"]
    need(not rows and not runs and summary["independentDrifts"] == 36 and summary["scenarios"] == 108
         and summary["above"] == above and summary["driftAbove"] == drift_above
         and summary["torsionReview"] is (max(largest_floor, largest_twist) > 1.2), "seismic coverage")
    close("summary", [largest_drift, largest_floor, largest_twist, largest, centre_max],
          [summary[k] for k in ("maxDriftRatioBound", "maxFloorRatio", "maxDriftRatio", "maxEdgeTheta", "maxTheta")],
          1.e-9)
    return {"combinations": 12, "storiesAndImportanceFactors": 108, "maxAbsoluteDifferences": maximum,
            "maxFloorRatio": largest_floor, "maxDriftRatio": largest_twist, "maxTheta": centre_max,
            "maxDriftRatioBound": largest_drift, "maxEdgeTheta": largest, "designTransferAllowed": False}


def diaphragm_sensitivity(model, run):
    """Remove in-plane diaphragm constraints, retain every physical load.

    A sensitivity only. No slab membrane section or in-plane stiffness was
    supplied, so the released model is not a proposed project design.
    """
    labels = [m["id"] for m in model["members"] if m["id"].startswith("B")]
    need(len(labels) == 21, "beam inventory")
    forces = []
    for i, case in enumerate(model["loadCombinations"]):
        if case["type"] != "strength":
            continue
        r = run["responses"][i]
        solved = solve(model, case, r["mesh"]["divisions"], True, rigid=False)
        for n in labels:
            raw = solved["segments"][n][0][0]
            need(math.isfinite(raw), "beam compression sensitivity")
            forces.append((case["id"], n, raw))
    need(len(forces) == 378, "released-floor coverage")
    peak = max(forces, key=lambda x: abs(x[2]))
    return {"cases": len(forces), "compressionAbove1e_6KN": sum(p > 1.e-6 for _, _, p in forces),
            "tensionAbove1e_6KN": sum(p < -1.e-6 for _, _, p in forces),
            "peak": {"comboId": peak[0], "memberId": peak[1], "compressionPositiveKN": peak[2]},
            "differentModel": True, "designTransferAllowed": False}


def verify(run, root, target):
    version = ops.version()
    need(version == "3.8.0", "requires OpenSees 3.8.0 with explicit -geomNonlinear")
    book_model = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))["book_model"]
    packet = load(run/"review.json")
    study = load(run/"first-order.json")
    manifest = load(root/"endpoints.json")
    need(packet["version"] == "rc31-elastic-pilot-v2" and packet["selected"] == "trial"
         and packet["designTransferAllowed"] is False and manifest["schema"] == "rc33-direct-endpoints-v1"
         and manifest["designTransferAllowed"] is False and study["version"] == "rc33-first-order-study-v1",
         "wrong example")
    target.mkdir(exist_ok=False)
    result = {"format": "rc34-opensees-v1", "solver": "OpenSees", "version": version,
              "member": "ElasticTimoshenkoBeam 3D, Linear / PDelta -geomNonlinear",
              "diaphragm": "rigidDiaphragm 3, Transformation", "absoluteTolerances": TOL,
              "designTransferAllowed": False, "engineeringQualification": "NOT_ESTABLISHED", "stages": {}}
    with (target/"axes.csv").open("x", newline="", encoding="utf-8") as a, \
            (target/"intervals.csv").open("x", newline="", encoding="utf-8") as b:
        axis = csv.writer(a, lineterminator="\n").writerow
        zone = csv.writer(b, lineterminator="\n").writerow
        lead = ["stage", "combo", "member", "axis"]
        axis(lead + ["mesh", "OpenSees_axis", "intervals", "M1_positive", "M1_negative_abs",
                     "M2_positive", "M2_negative_abs", "S_member"])
        zone(lead + ["index", "mesh", "OS_start_m", "OS_end_m", "first_zero", "physical_end",
                     "OS_excess_kNm", "OS_x_m", "S_start_m", "S_end_m", "S_excess_kNm", "S_x_m",
                     "OS_N", "OS_Vy", "OS_Vz", "OS_T", "OS_My", "OS_Mz"])
        detail = load(run/"detail-review.json") if (run/"detail-review.json").exists() else None
        for key, book in (("before", "before-book.json"), ("trial", "selected-book.json")):
            model = book_model(run/book, packet[key], packet["version"])
            result["stages"][key] = compare(model, packet[key], study[key], root/key, manifest["stages"][key],
                                             key, axis, zone, detail["cuts"]["trial"]
                                             if detail is not None and key == "trial" else None)
        if detail is not None:
            need(detail["version"] == "rc34-kds-candidate-v1" and detail["baselineHash"] == packet["trial"]["sourceHash"]
                 and detail["selected"] is detail["designTransferAllowed"] is False
                 and detail["firstOrderDigest"] == study["digest"], "RC34 provenance")
            model = book_model(run/"detail-book.json", detail, detail["version"])
            raw = {"sourceHash": detail["sourceHash"], "files": detail["physical"]}
            result["stages"]["detail"] = compare(model, detail["direct"], detail["linear"], None,
                                                 raw, "detail", axis, zone, detail["cuts"]["detail"])
            result["eccentricity"] = seismic_cases(model, detail)
            result["releasedDiaphragmSensitivity"] = diaphragm_sensitivity(model, detail["direct"])
    ops.wipe()
    result["evidence"] = {f.name: hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(target.glob("*.csv"))}
    with (target/"summary.json").open("x", encoding="utf-8", newline="\n") as output:
        print(json.dumps(result, indent=2, allow_nan=False), file=output)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run", type=Path)
    parser.add_argument("endpoints", type=Path)
    parser.add_argument("output", type=Path)
    config = parser.parse_args()
    report = verify(config.run, config.endpoints, config.output)
    print("OpenSees", report["version"], report["stages"]["trial"]["strength"])
