"""Independent interval and storey diagnostics for the RC31 pilot.

Usage: python tools/elastic/rc31-interval-audit.py RUN --output report.json
RUN contains the unedited before-book.json, selected-book.json and review.json.
Requires NumPy and SciPy. No product solver or external service is invoked.

Each frame is independently assembled from its own Book. At the reported mesh
the moment comparison, including interval boundaries, must agree on every
strength-combination axis. The doubled mesh is a sensitivity check. Q uses a
separate first-order solve with horizontal forces alone. Neither test qualifies
a structural design, permits removal of a flagged interval, or establishes a
boundary condition for changing the analysis method.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
from statistics import median

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

# Reuse only the separate Python element assembly, equilibrium checks and
# quadratic utilities. The interval search below never calls the JS algorithm.
ref = runpy.run_path(str(Path(__file__).with_name("rc31-independent.py")))
Frame, need = ref["Frame"], ref["need"]
at, roots, moment = ref["at"], ref["cut_roots"], ref["moment_poly"]
LIMIT, ABS, REL = 1.4, 1.e-9, 1.e-9
ACCURACY = {"boundaryM": 1.e-8, "maxExcessKNm": 1.e-8, "controlKNm": 1.e-8,
            "axialKN": 1.e-6, "freeResidual": 1.e-7, "relativeIncrement": 1.e-10}
SERVICE = {"D-ONLY", "SLS-G", "SLS-DL"}


def index(rows, key, label):
    result = {row[key]: row for row in rows}
    need(len(result) == len(rows), "duplicate " + label)
    return result


def number(x):
    return type(x) in (float, int) and math.isfinite(x)


def unique(pairs):
    obj = dict(pairs)
    need(len(obj) == len(pairs), "duplicate JSON key")
    return obj


class Literal(str):
    """Original spelling of an exported floating point number."""


def canonical(x):
    # The exporter writes shortest JS number literals. Retain their spelling
    # through sorting, e.g. 0.000001 must not turn into Python's 1e-06.
    if type(x) is Literal:
        need(math.isfinite(float(x)), "non-finite number")
        return str(x)
    if isinstance(x, dict):
        return "{" + ",".join(canonical(k)+":"+canonical(x[k]) for k in sorted(x)) + "}"
    if isinstance(x, list):
        return "[" + ",".join(map(canonical, x)) + "]"
    return json.dumps(x, ensure_ascii=False, allow_nan=False)


def book_model(path, part, version):
    # Like workflowModelInput, exclude only transient analysis case metadata.
    raw = path.read_bytes()
    book = json.loads(raw, parse_float=Literal, object_pairs_hook=unique)
    need(book["format"] == "s-structures-product-book" and book["version"] == 2
         and len(book["pages"]) == 1 and book["fixtureVersion"] == version, "wrong RC31 Book")
    model = book["pages"][0]["model"]
    need(model["meta"]["projectId"] == "RC31-THREE-STOREY-V1" and
         model["units"]["moment"] == "kN.m" and model["units"]["length"] == "m" and
         model["units"]["force"] == "kN" and model["analysisSettings"]["pDeltaMethod"] == "direct",
         "wrong model, units or method")
    for case in model["analysisCases"]:
        for k in ("status", "lastRun", "staleReason"):
            case.pop(k, None)
    digest = hashlib.sha256(canonical(model).encode()).hexdigest()
    need(digest == part["sourceHash"], path.name + " and result source hashes differ")
    return json.loads(raw)["pages"][0]["model"]


def excess(p, q, x):
    return abs(at(q, x)) - LIMIT * abs(at(p, x))


def above(p, q, x):
    return excess(p, q, x) > ABS + REL * max(abs(at(p, x)), abs(at(q, x)))


def intervals(pieces, dx):
    """Find open exceedance zones in continuous piecewise-quadratic fields.

    Position s in each cell runs from 0 to 1. On a positive excess |MII|
    exceeds |MI|, so the tolerance uses |MII|. The roots of the four signed
    boundary equations bracket every crossing. Evaluate the strict inequality
    in each bracket even when the forces on both cell faces pass. The raw
    maximum occurs on a boundary, at a moment zero, or at a stationary point.
    """
    zones = []
    for i, (p, q) in enumerate(pieces):
        if i:
            need(all(abs(at(prev, 1)-at(cur, 0)) < ACCURACY["controlKNm"]
                     for prev, cur in zip(pieces[i-1], (p, q))), "unexpected moment discontinuity")
        p_zeros = [x for x in roots(p) if 0 <= x <= 1]
        points = [*p_zeros, *(x for x in roots(q) if 0 <= x <= 1)]
        bounds = {0., 1.}
        for s in (-1, 1):
            for t in (-1, 1):
                g = [(1-REL)*s*v - LIMIT*t*u for u, v in zip(p, q)]
                g[0] -= ABS
                bounds.update(x for x in roots(g) if 0 < x < 1)
            b, c = q[1] + s*LIMIT*p[1], q[2] + s*LIMIT*p[2]
            if c:
                points.append(-b/(2*c))
        ordered = sorted(bounds)
        for lo, hi in zip(ordered, ordered[1:]):
            if not above(p, q, (lo+hi)/2):
                continue
            start, end = (i+lo)*dx, (i+hi)*dx
            need(end > start, "interval too narrow to resolve")
            candidates = [lo, hi, *(x for x in points if lo < x < hi)]
            peak = max(excess(p, q, x) for x in candidates)
            zero = not any(p) or any(lo <= x <= hi and above(p, q, x) for x in p_zeros)
            physical = ((i == 0 and lo == 0 and above(p, q, 0)) or
                        (i == len(pieces)-1 and hi == 1 and above(p, q, 1)))
            if zones and zones[-1]["end"] == start and above(p, q, lo):
                z = zones[-1]
                z["end"] = end
                z["maxExcess"] = max(z["maxExcess"], peak)
                z["firstZero"] |= bool(zero)
                z["physicalEnd"] |= bool(physical)
            else:
                zones.append(dict(start=start, end=end, maxExcess=peak,
                                  firstZero=bool(zero), physicalEnd=bool(physical)))
    return zones


def sample(pieces, length, x, label):
    need(number(x) and 0 <= x <= length+1.e-12, label + " control out of range")
    local = x * len(pieces) / length
    i = min(int(local), len(pieces)-1)
    return tuple(at(poly, local-i) for poly in pieces[i])


def check_point(pieces, length, point, errors, label):
    a, b = sample(pieces, length, point["x"], label)
    for value, key in ((a, "firstOrder"), (b, "secondOrder")):
        need(number(point[key]), label + " invalid control")
        err = abs(value-point[key])
        need(err <= ACCURACY["controlKNm"], label + " wrong signed moment")
        errors["controlKNm"] = max(errors["controlKNm"], err)
    return abs(b) - LIMIT*abs(a)


def compare_intervals(pieces, actual, expected, length, errors, label):
    need(isinstance(actual, list) and len(actual) == len(expected), label + " interval count")
    previous = 0.
    for row, calculated in zip(actual, expected):
        need(all(number(row[k]) for k in ("start", "end", "maxExcess")) and
             previous <= row["start"] < row["end"] <= length+1.e-12 and row["maxExcess"] > 0,
             label + " invalid interval")
        previous = row["end"]
        for key in ("firstZero", "physicalEnd"):
            need(row[key] is calculated[key], label + " " + key)
        root = row["firstZeroX"]
        if row["firstZero"]:
            need(number(root) and row["start"] <= root <= row["end"] and
                 abs(sample(pieces, length, root, label)[0]) <= ACCURACY["controlKNm"],
                 label + " wrong first-order root")
        else:
            need(root is None, label + " unexpected first-order root")
        value = check_point(pieces, length, row, errors, label)
        need(row["start"] <= row["x"] <= row["end"] and
             abs(value-row["maxExcess"]) <= ACCURACY["maxExcessKNm"],
             label + " wrong maximum location")
        for key in ("start", "end", "maxExcess"):
            metric = "maxExcessKNm" if key == "maxExcess" else "boundaryM"
            err = abs(row[key]-calculated[key])
            need(err <= ACCURACY[metric], f"{label} {key} differs by {err}")
            errors[metric] = max(errors[metric], err)


def story_indices(frame, model, combination, first):
    """KDS 14 20 20:2022 eq. (4.4-3), diagnostic only.

    Evaluate this symmetric, rigid-floor pilot for its actual lateral direction.
    A vertical-only load case has no denominator. An eccentric load pattern
    with diaphragm torsion would require a separate interpretation.
    """
    rhs = np.zeros(6*frame.count)
    gravity = {}
    for load in model["loads"]:
        fac = combination["factors"].get(load["case"], 0)
        if not fac:
            continue
        axis = "xyz".index(load["dir"][-1])
        fac *= {"+": 1, "-": -1}[load["dir"][0]]
        if axis < 2:
            need(load["type"] == "nodal", "unsupported lateral load")
            rhs[6*frame.idx[load["node"]]+axis] += load["P"]*fac
        else:
            if load["type"] == "nodal":
                node, force = load["node"], load["P"]*fac
            else:
                span = frame.spans[load["member"]]
                node = next(m["n1"] for m in model["members"] if m["id"] == load["member"])
                force = load["w"]*fac*span[1]*frame.d
            gravity[node] = gravity.get(node, 0.) - force
    if not np.any(rhs):
        return []
    matrix = coo_matrix((frame.K.ravel()[frame.mask], frame.axes), shape=(len(rhs),)*2).tocsr()
    r = frame.restrict
    disp = r @ spsolve((r.T @ matrix @ r).tocsc(), r.T @ rhs)
    need(np.all(np.isfinite(disp)) and np.max(np.abs(r.T @ (matrix @ disp-rhs))) < 1.e-7,
         "lateral seed residual")
    disp, applied = disp.reshape(-1, 6), rhs.reshape(-1, 6)
    node_pairs = {(m["n1"], m["n2"]): m for m in model["members"]}
    sections = {s["id"]+"@"+str(s["version"]): s for s in model["sections"]}
    levels = frame.stories
    records = []
    for level in sorted(levels):
        members = levels[level]
        nodes = [end for k in levels if k >= level for _, end, _ in levels[k]]
        height = members[0][2]
        need(len(members) == 6 and all(abs(h-height) < 1.e-10 for _, _, h in members),
             "irregular storey")
        shear = np.sum([applied[frame.idx[n], :2] for n in nodes], axis=0)
        axis = int(np.argmax(abs(shear)))
        vu = float(shear[axis])
        need(abs(vu) > 1.e-9 and abs(shear[1-axis]) <= 1.e-9, "single-axis shear required")
        relative = np.array([disp[frame.idx[v]]-disp[frame.idx[u]] for u, v, _ in members])
        twist = float(np.max(abs(relative[:, 5])))
        need(twist <= 1.e-10 and np.ptp(relative[:, axis]) <= 1.e-9 and
             np.max(abs(relative[:, 1-axis])) <= 1.e-9, "torsion or out-of-plane drift")
        delta = float(np.mean(relative[:, axis]))
        need(vu*delta > 0, "storey displacement opposes shear")
        pu, indices = 0., []
        for lower, upper, _ in members:
            m = node_pairs[lower, upper]
            start, _, rot = frame.spans[m["id"]]
            # Local y aligns with global X. Use the section depth in the
            # direction of lateral displacement, not the global bending axis.
            need(np.allclose(rot[1], [1., 0., 0.]) and np.allclose(rot[2], [0., 1., 0.]),
                 "unexpected column orientation")
            dim = sections[m["secId"]]["params"]["HB"[axis]] / 1000
            indices.append(height/(.3*dim))
            pu += first[start, 0]
        need(abs(pu-sum(gravity.get(n, 0.) for n in nodes)) <= 1.e-6 and pu > 0,
             "storey vertical equilibrium")
        records.append(dict(comboId=combination["id"], level=level, direction="XY"[axis],
                            axialKN=pu, shearKN=vu, shiftM=delta, heightM=height,
                            twistRad=twist, Q=pu*delta/(vu*height),
                            upperBoundIfBracedK1=max(indices)))
    return records


def coverage(model, run):
    combos = index(model["loadCombinations"], "id", "combination")
    members = index(model["members"], "id", "member")
    responses = index(run["responses"], "id", "response")
    need(run["designTransferAllowed"] is False and run["globalMethodQualified"] is False,
         "unsupported design qualification")
    need(list(combos) == run["comboIds"] == list(responses) and len(combos) == 21 and
         {c for c in combos if combos[c]["type"] == "service"} == SERVICE and
         sum(c["type"] == "strength" for c in combos.values()) == 18, "combination scope")
    positions = index(model["nodes"], "id", "node")
    details = index(model["designDetails"]["reinforcement"], "memberId", "member detail")
    need(details.keys() == members.keys(), "reinforcement scope")
    for name, member in members.items():
        column = positions[member["n2"]]["z"] > positions[member["n1"]]["z"]
        detail = details[name]
        need(detail["stabilityStandard"] == detail["secondOrderStiffnessStandard"] == "KDS-142020-2022"
             and detail["memberRole"] == ("compression-member" if column else "flexural-member")
             and detail["start"] == 0 and detail["end"] == 1 and
             (not column or detail["lateralSustainedRatio"] == 0), "unexpected inertia policy")
    grid = {}
    for row in run["rows"]:
        if row["checkId"] == "rc-stability":
            cid, key = row["comboId"], row["entityId"]
            need(cid in combos and key in members and key not in grid.setdefault(cid, {}),
                 "unknown or duplicate stability check")
            grid[cid][key] = row
    for cid, case in combos.items():
        by_member = grid[cid]
        need(by_member.keys() == members.keys(), cid + " incomplete stability rows")
        if cid in SERVICE:
            need(all(row["status"] == "N_A" and row["reason"] == "CHECK_REQUIRES_STRENGTH_COMBINATION"
                     for row in by_member.values()), cid + " service applicability")
            continue
        mesh = responses[cid]["mesh"]
        need(mesh["converged"] is True and type(mesh["divisions"]) is int and
             number(mesh["maximumNormalizedChange"]) and 0 <= mesh["maximumNormalizedChange"] <= 1,
             cid + " mesh convergence required")
        forces = index(responses[cid]["forces"], "id", "force")
        need(forces.keys() == members.keys(), cid + " force coverage")
        yield case, mesh["divisions"], by_member, forces


def check_axis(pieces, length, expected, item, errors, label):
    count = item["exceedances"]
    need(type(count) is int and count >= 0 and bool(count) == bool(expected),
         label + " decision mismatch")
    margin = check_point(pieces, length, item["control"], errors, label)
    need(number(item["control"]["excess"]) and
         abs(item["control"]["excess"]-margin) <= ACCURACY["maxExcessKNm"],
         label + " wrong control margin")
    diagnostic = item.get("diagnostic")
    need(isinstance(diagnostic, dict) and "intervals" in diagnostic,
         label + " missing interval diagnostic")
    need(number(diagnostic["length"]) and abs(diagnostic["length"]-length) <= 1.e-12 and
         len(diagnostic["ends"]) == 2, label + " physical member length")
    for i, point in enumerate(diagnostic["ends"]):
        value = check_point(pieces, length, point, errors, label)
        need(point["physicalEnd"] is True and abs(point["x"]-i*length) <= 1.e-12 and
             point["side"] == ("left" if i else "right") and
             point["exceeds"] is bool(above(*pieces[-1 if i else 0], i)) and
             number(point["excess"]) and abs(value-point["excess"]) <= ACCURACY["maxExcessKNm"],
             label + " end comparison")
    compare_intervals(pieces, diagnostic["intervals"], expected, length, errors, label)
    # A moving zero is not a reason to suppress an increase at a physical
    # endpoint. Also compare both fields at the reported signed peak cuts.
    peaks = index(item["peaks"], "sign", "peak sign")
    need(peaks.keys() == {-1, 1}, label + " signed peak scope")
    for field, key in enumerate(("first", "second")):
        values = []
        for cell in pieces:
            p = cell[field]
            values.extend((p[0], at(p, 1)))
            if p[2] and 0 < (x := -p[1]/(2*p[2])) < 1:
                values.append(at(p, x))
        for sign, peak in peaks.items():
            v = peak[key]
            target = max(0., max(sign*x for x in values))
            need(number(v["value"]) and v["value"] >= 0 and
                 abs(v["value"]-target) <= ACCURACY["controlKNm"], label + " wrong peak magnitude")
            if v["value"] > 0:
                actual = sample(pieces, length, v["x"], label)
                need(abs(actual[field]-sign*v["value"]) <= ACCURACY["controlKNm"],
                     label + " wrong peak cut")
            else:
                need(v["x"] is None, label + " absent peak")


def snapshot(fields):
    zones = [v for values in fields.values() for v in values]
    widths = [(v["end"]-v["start"])*1000 for v in zones]
    return dict(comparedAxes=len(fields), exceedingAxes=sum(bool(v) for v in fields.values()),
                memberCases=len({key[:2] for key, v in fields.items() if v}),
                intervals=len(zones), firstZeroIntervals=sum(v["firstZero"] for v in zones),
                physicalEndIntervals=sum(v["physicalEnd"] for v in zones),
                otherIntervals=sum(not (v["firstZero"] or v["physicalEnd"]) for v in zones),
                minMedianMaxWidthMM=[min(widths), median(widths), max(widths)] if widths else [],
                totalWidthM=math.fsum(widths)/1000,
                maximumExcessKNm=max((v["maxExcess"] for v in zones), default=0.))


def check_summary(summary, recorded, end_ratios):
    for field in ("comparedAxes", "exceedingAxes", "memberCases", "intervals", "firstZeroIntervals",
                  "physicalEndIntervals", "otherIntervals"):
        need(type(recorded[field]) is int and recorded[field] == summary[field], "stale count " + field)
    summary["maximumEndAmplification"] = max(end_ratios, default=None)
    peak = summary["minMedianMaxWidthMM"]
    for key, value, tol in (("maximumWidth", peak[-1]/1000 if peak else 0., ACCURACY["boundaryM"]*2),
                            ("totalWidth", summary["totalWidthM"], 1.e-7),
                            ("maximumExcess", summary["maximumExcessKNm"], ACCURACY["maxExcessKNm"]),
                            ("maximumEndAmplification", summary["maximumEndAmplification"], 1.e-6)):
        if value is None:
            need(recorded[key] is None, "missing finite reference")
        else:
            need(number(recorded[key]) and abs(value-recorded[key]) <= tol, "stale " + key)


def audit(model, run):
    cache, errors = {}, dict.fromkeys(ACCURACY, 0.)
    base, doubled = {}, {}
    qs, finer_q, no_shear, end_ratios = [], [], [], []
    for case, n, rows, forces in coverage(model, run):
        cid = case["id"]
        for size, fields, indices in ((n, base, qs), (2*n, doubled, finer_q)):
            if size not in cache:
                cache[size] = Frame(model, size, finer=size != n)
            frame = cache[size]
            need(frame.section_delta <= ref["TOLERANCES"]["sectionProperties"], "section mismatch")
            _, _, _, _, inc, res, first, final, loads = frame.solve(case)
            for key, val in (("relativeIncrement", inc), ("freeResidual", res)):
                need(val <= ACCURACY[key], cid + " " + key)
                errors[key] = max(errors[key], val)
            records = story_indices(frame, model, case, first)
            if not records and size == n:
                no_shear.append(cid)
            indices.extend(records)
            for member, (start, dx, _) in frame.spans.items():
                row = rows[member]
                axes = index(row["moments"], "axis", "axis")
                need(set(axes) == {"My", "Mz"}, "both moment axes required")
                if size == n:
                    axial = forces[member]["N"]
                    need(number(axial), "axial value required")
                    diff = abs(-final[start, 0]-axial)
                    need(diff <= ACCURACY["axialKN"], cid + " " + member + " signed axial force")
                    errors["axialKN"] = max(errors["axialKN"], diff)
                for axis, item in axes.items():
                    label = f"{cid} {member} {axis}"
                    pieces = [(moment(axis, first, loads, i, dx), moment(axis, final, loads, i, dx))
                              for i in range(start, start+size)]
                    zones = intervals(pieces, dx)
                    fields[cid, member, axis] = zones
                    if size == n:
                        check_axis(pieces, size*dx, zones, item, errors, label)
                        for (p, q), s in ((pieces[0], 0.), (pieces[-1], 1.)):
                            if abs(at(p, s)) > ABS:
                                end_ratios.append(abs(at(q, s)/at(p, s)))
                if size == n:
                    flagged = any(fields[cid, member, axis] for axis in axes)
                    need(row["status"] == ("NG" if flagged else "OK"), cid+" "+member+" disposition")

    need(len(base) == 2*len(model["members"])*(len(run["comboIds"])-len(SERVICE)) and
         base.keys() == doubled.keys(), "incomplete axis scope")
    need(set(no_shear) == {"ULS-G1", "ULS-G2"} and
         len(qs) == len(finer_q) == (len(run["comboIds"])-len(SERVICE)-len(no_shear))*len(model["diaphragms"]),
         "incomplete lateral cases")
    for row, finer in zip(qs, finer_q):
        need(all(row[k] == finer[k] for k in ("comboId", "level", "direction")), "different Q scope")
    def width(zones):
        return sum(z["end"]-z["start"] for z in zones)

    def flags(zones):
        return [(z["firstZero"], z["physicalEnd"]) for z in zones]

    changed = [key for key in base if flags(base[key]) != flags(doubled[key])]
    need(not changed, "changed interval classification on doubled mesh: " + str(changed[:4]))
    sensitivity = dict(**snapshot(doubled), changedAxes=len(changed),
                       maximumAxisWidthChangeMM=max(abs(width(v)-width(doubled[k]))*1000
                                                    for k, v in base.items()),
                       maximumQChange=max(abs(a["Q"]-b["Q"]) for a, b in zip(qs, finer_q)))
    summary = snapshot(base)
    check_summary(summary, run["stability"], end_ratios)
    return dict(**summary, maximumErrors=errors, meshSensitivity=sensitivity,
                q=dict(records=qs, maximum=max(x["Q"] for x in qs), noLateralShear=no_shear))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    packet = json.loads((args.folder/"review.json").read_bytes(), object_pairs_hook=unique)
    need(packet["version"] == "rc31-elastic-pilot-v2" and packet["selected"] == "trial"
         and packet["comparison"]["accepted"] is True and packet["designTransferAllowed"] is False
         and packet["before"]["sourceHash"] != packet["trial"]["sourceHash"], "accepted RC31 trial required")
    reports = {}
    for stage, name in (("before", "before-book.json"), ("trial", "selected-book.json")):
        part = packet[stage]
        model = book_model(args.folder/name, part, packet["version"])
        reports[stage] = audit(model, part)
    result = dict(scope="rc31-interval-audit-v1", ok=True, designTransferAllowed=False,
                  purpose="Numerical agreement only. Direct moment flags remain in force.",
                  basis="KDS 14 20 20:2022 4.4.2 and 4.4.4. The same-station test is a "
                        "conservative implementation. First-order zeros stay in the comparison.",
                  qBasis="4.4.5(3) diagnostic. Signed first-order drift from horizontal loads only, "
                         "total vertical load above each cut, rigid floors without torsion. "
                         "Slenderness bound assumes bracing and k=1, using storey height and r=0.3h. "
                         "No automatic reclassification. Q is undefined without lateral shear.",
                  comparison=dict(limit=LIMIT, absoluteKNm=ABS, relative=REL), tolerances=ACCURACY,
                  sourceHashes={k: packet[k]["sourceHash"] for k in reports}, **reports)
    text = json.dumps(result, allow_nan=False, indent=2)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(text+"\n")
    print(json.dumps({stage: {**run, "q": {"records": len(run["q"]["records"]),
                                          "maximum": run["q"]["maximum"]}}
                      for stage, run in reports.items()}, allow_nan=False))


if __name__ == "__main__":
    main()
