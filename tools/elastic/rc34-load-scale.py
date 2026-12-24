"""OpenSees load-scale sensitivity for the fixed RC34 synthetic detail candidate.

Run with Python 3.12 and OpenSeesPy 3.8.0.0:
  python rc34-load-scale.py --run RUN --report NEW.json --self-test
  python rc34-load-scale.py --book detail-book.json --compare detail-review.json

The complete external force vector is scaled, including explicit self-weight.
All first- and second-order responses are freshly solved. Reduced loads are
diagnostics only. They never replace the full-load 1.4 check or a design case.
"""
import argparse
import copy
import json
import math
from pathlib import Path
import runpy

BASE = Path(__file__).resolve().parent
REF = runpy.run_path(str(BASE / "rc34-refinement.py"))
OP = REF["OP"]  # runpy-loaded rc34-opensees.py, including its original stations().
book_model = runpy.run_path(str(BASE / "rc31-book.py"))["book_model"]
need = OP["need"]
HASH = "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948"
VERSION = "rc34-kds-candidate-v1"
SCALES = (1.0, 0.5, 0.25, 0.1)
ABS, REL, LIMIT = 1e-9, 1e-9, 1.4


def validate_packet(review, ids):
    need(review["version"] == VERSION and review["sourceHash"] == HASH
         and review["selected"] is False and review["designTransferAllowed"] is False
         and review["engineeringQualification"] == "NOT_ESTABLISHED", "candidate scope")
    meshes = {}
    for key in ("direct", "linear"):
        part = review[key]
        need(part["sourceHash"] == HASH and part["designTransferAllowed"] is False
             and part["globalMethodQualified"] is False and part["comboIds"] == ids
             and [r["id"] for r in part["responses"]] == ids, "response coverage")
        for response in part["responses"]:
            cid, mesh = response["id"], response["mesh"]
            n = 4 if "-EX-" in cid else 8 if cid.startswith("MAX-EY-") else 6
            need(mesh["converged"] is True and type(mesh["divisions"]) is int
                 and mesh["divisions"] == n, "native mesh")
            meshes[cid] = n
    return meshes


def inputs(book, compare):
    model = book_model(book, {"sourceHash": HASH}, VERSION)
    review = OP["load"](compare)
    combos = model["loadCombinations"]
    ids = [c["id"] for c in combos]
    cases = {c["id"]: c for c in combos if c["type"] == "strength"}
    meshes = validate_packet(review, ids)
    native = {cid: meshes[cid] for cid in cases}
    need(len(set(ids)) == len(ids) == 21 and len(native) == 18, "combination inventory")
    rows = {}
    for r in review["direct"]["rows"]:
        if r["checkId"] != "rc-stability" or r["comboId"] not in cases:
            continue
        key = r["comboId"], r["entityId"]
        need(key not in rows and r["status"] in ("OK", "NG"), "stability row")
        need([m["axis"] for m in r["moments"]] == ["My", "Mz"], "axis coverage")
        for axis in r["moments"]:
            for z in axis["diagnostic"]["intervals"]:
                need(all(math.isfinite(z[k]) for k in ("start", "end", "x", "maxExcess"))
                     and 0 <= z["start"] < z["end"] and z["start"] <= z["x"] <= z["end"]
                     and z["maxExcess"] > 0 and z["start"] <= z["firstZeroX"] <= z["end"],
                     "reference interval")
        rows[key] = r
    need(set(rows) == {(cid, v["id"]) for cid in cases for v in model["members"]}
         and len(rows) == 702, "member coverage")
    return model, cases, (HASH, native, rows, review["direct"]["stability"])


def validate_scale(original, case, factor):
    need(factor in SCALES and case["id"] == original["id"]
         and case["factors"].keys() == original["factors"].keys()
         and all(case["factors"][k] == v * factor for k, v in original["factors"].items()),
         "all original load factors must scale together")


def balance(model, original, factor, result):
    """Independent global force check, including loads applied at fixed nodes."""
    force = [0.0] * 3
    for load in model["loads"]:
        if load["type"] == "nodal":
            value = load["P"]
        else:
            value = load["w"] * result["spans"][load["member"]]
        sign, axis = load["dir"]
        force["xyz".index(axis)] += (1 if sign == "+" else -1) * value * original["factors"].get(load["case"], 0)
    fixed = {n["id"] for n in model["nodes"] if n.get("support") == "fixed"}
    need(fixed == result["supports"].keys(), "support coverage")
    errors = [abs(factor * v + math.fsum(r[i] for r in result["supports"].values()))
              for i, v in enumerate(force)]
    need(all(v <= 1e-6 for v in errors), "global force imbalance")
    return max(errors)


def sensitivity(one, two, member, axis, absolute):
    """Alternative absolute tolerance only. Partition by sign before solving.

    On a failed section |M2| > |M1|. Within a cell of constant signs the
    inequality is thus a quadratic: (1-REL)|M2| - LIMIT|M1| - absolute > 0.
    The default output always comes from the original OpenSees verifier.
    """
    value, roots = OP["value"], OP["roots"]
    n = len(one["segments"][member])
    dx = one["spans"][member] / n
    zones = []
    for i in range(n):
        p, q = (OP["polynomial"](v, member, axis, i) for v in (one, two))
        zeros = list(roots(p))
        signs = sorted({0., 1., *(x for x in (*zeros, *roots(q)) if 0 < x < 1)})
        for a, b in zip(signs, signs[1:]):
            mid = (a + b) / 2
            ap = math.copysign(LIMIT, value(p, mid))
            aq = math.copysign(1 - REL, value(q, mid))
            c, d, e = (aq * y - ap * x for x, y in zip(p, q))
            cuts = [a, *sorted(x for x in roots((c - absolute, d, e)) if a < x < b), b]
            for left, right in zip(cuts, cuts[1:]):
                t = (left + right) / 2
                x, y = abs(value(p, t)), abs(value(q, t))
                if y - LIMIT * x <= absolute + REL * max(x, y):
                    continue
                u, v = (i + left) * dx, (i + right) * dx
                if v <= u:
                    continue
                zero = any(left <= z <= right for z in zeros)
                if zones and abs(zones[-1][1] - u) < 1e-12:
                    zones[-1][1] = v
                    zones[-1][2] |= zero
                else:
                    zones.append([u, v, zero])
    return zones


def verify_zones(a, b):
    need(len(a) == len(b), "independent interval count")
    for v, w in zip(a, b):
        need(v[2] is w[2] and max(abs(v[i] - w[i]) for i in (0, 1)) <= 1e-9,
             "independent interval boundary")


def local_estimate(first, second, member, axis, left, right):
    """Simple-root linearization, never used to count or trim a zone.

    Near a simple zero x0, take M1 = s*(x-x0), M2 = M1+d, d=M2(x0).
    Solve the two signed inequalities with absolute tolerance retained.
    Curvature and any difference of slopes are omitted in this estimate.
    """
    n = len(first["segments"][member])
    step = first["spans"][member] / n
    candidates = []
    for i in range(n):
        p = OP["polynomial"](first, member, axis, i)
        for z in OP["roots"](p):
            position = (i + z) * step
            if 0 <= z <= 1 and left <= position <= right:
                slope = (p[1] + 2 * p[2] * z) / step
                d = OP["value"](OP["polynomial"](second, member, axis, i), z)
                candidates.append((position, slope, d))
    if len(candidates) != 1 or candidates[0][1] == 0:
        return None
    point, slope, offset = candidates[0]
    k = 1 - REL
    t = k * abs(offset) - ABS
    if t <= 0:
        return None
    width = (t / (LIMIT - k) + t / (LIMIT + k)) / abs(slope)
    return point, width, abs(slope), abs(offset)


def estimate_summary(estimates, expected, measured):
    complete = len(estimates) == measured["intervals"]
    roots, widths, slopes, offsets = zip(*estimates.values()) if estimates else ((), (), (), ())
    delta = []
    for (cid, member, axis, i), (point, *_) in estimates.items():
        record = expected[2][cid, member]["moments"][int(axis == "Mz")]["diagnostic"]["intervals"]
        if i <= len(record):
            delta.append(abs(point - record[i - 1]["firstZeroX"]))
    total = math.fsum(widths)
    return dict(simpleRoots=len(roots), otherIntervals=measured["intervals"] - len(roots),
                positionsComparedByAxisOrdinal=len(delta),
                maxPositionChangeFromFullLoadM=max(delta, default=None),
                minAbsoluteSlopeKN=min(slopes, default=None), maxAbsoluteM2AtRootKNm=max(offsets, default=None),
                estimatedTotalWidthM=total if complete else None,
                relativeError=total / measured["totalWidthM"] - 1 if complete and total else None)


def metrics(model, original, n, factor, linear, variants, errors, estimates):
    case = dict(original, factors={k: v * factor for k, v in original["factors"].items()})
    validate_scale(original, case, factor)
    one, two = [OP["solve"](model, case, n, second) for second in (False, True)]
    cid = original["id"]
    members = {r["id"] for r in model["members"]}
    for result in (one, two):
        need(result["spans"].keys() == result["segments"].keys() == members, "solver coverage")
        for rows in result["segments"].values():
            need(len(rows) == n and all(len(v) == 12 and all(map(math.isfinite, v)) for v in rows),
                 "segment end forces")
        errors["forceBalanceKN"] = max(errors["forceBalanceKN"], balance(model, original, factor, result))
    if factor == 1:
        linear[cid] = one
    reference = linear[cid]
    intervals, ends, peaks = {}, [], []
    for member, span in one["spans"].items():
        need(span == two["spans"][member] == reference["spans"][member]
             and one["udl"][member] == two["udl"][member], "member load consistency")
        for a, b in zip(one["segments"][member], reference["segments"][member]):
            for j, (x, y) in enumerate(zip(a, b)):
                key = "firstOrderForceKN" if j % 6 < 3 else "firstOrderMomentKNm"
                errors[key] = max(errors[key], abs(x - factor * y))
        for axis in ("My", "Mz"):
            base, extrema = OP["stations"](one, two, member, axis)
            for v in variants.values():
                alt = sensitivity(one, two, member, axis, v["absolute"])
                if v["absolute"] == ABS:
                    verify_zones(base, alt)
                if alt:
                    v["axes"][cid, member, axis] = alt
                    if max(extrema) <= ABS:
                        v["small"] += 1
                        v["smallPeak"] = max(v["smallPeak"], max(extrema))
            for i, (a, b, zero, excess, x) in enumerate(base, 1):
                need(0 <= a <= x <= b <= span + 1e-12 and a < b and 0 < excess < math.inf,
                     "solved interval")
                intervals[member, axis, i] = (a, b, x, b - a, excess, zero, a == 0 or abs(b - span) < 1e-12)
                estimate = local_estimate(one, two, member, axis, a, b)
                if estimate:
                    estimates[cid, member, axis, i] = estimate
            for side, x in (("i", 0.0), ("j", span)):
                m1, m2 = (OP["moment"](r, member, axis, x) for r in (one, two))
                if REF["exceeds"](m1, m2):
                    ends.append((member, axis, side, m1, m2))
            for i, sign in enumerate((1, -1)):
                if REF["exceeds"](extrema[i], extrema[i + 2]):
                    peaks.append((member, axis, sign, extrema[i], extrema[i + 2]))
    return dict(intervals=intervals, ends=ends, peaks=peaks, iterations=two["iterations"])


def reference(data, expected):
    errors = REF["reference"](data, expected)
    actual = REF["totals"](REF["flatten"](data))
    recorded = expected[-1]
    for key, val in (("totalWidth", actual["totalWidthM"]), ("maximumWidth", actual["maxWidth"]["widthM"]),
                     ("maximumExcess", actual["maxExcess"]["excessKNm"])):
        need(abs(recorded[key] - val) <= 1e-6, "aggregate " + key)
    need(recorded["comparedAxes"] == 1404 and actual["memberCases"] == 692
         and actual["columnCases"] == 314 and actual["beamCases"] == 378
         and actual["exceedingAxes"] == 928 and actual["intervals"] == actual["firstZeroIntervals"] == 1186
         and actual["physicalEndIntervals"] == actual["endExceedances"] == actual["signedPeakExceedances"] == 0,
         "full-load RC34 regression")
    return errors


def describe_tolerance(variant, baseline):
    axes = variant["axes"]
    members = {key[:2] for key in axes}
    intervals = [z for zones in axes.values() for z in zones]
    widths = [v - u for u, v, _ in intervals]
    return dict(absoluteKNm=variant["absolute"], memberCases=len(members), exceedingAxes=len(axes),
                intervals=len(intervals), firstZeroIntervals=sum(t[2] for t in intervals),
                totalWidthM=math.fsum(widths), maxWidthM=max(widths, default=0.),
                addedAxes=len(axes.keys() - baseline["axes"]), lostAxes=len(baseline["axes"] - axes.keys()),
                affectedAxesBothPeaksWithinDefaultAbsTol=variant["small"],
                largestSuchPeakKNm=variant["smallPeak"] if variant["small"] else None)


def check_analytic():
    """An exact one-segment linear toy, independent of the three-storey model."""
    rel = 1 - REL
    epsilon = 0.01

    def linear(a, b):
        row = [0.] * 12
        row[4], row[10] = a, -b
        return {"spans": {"C": 1.}, "segments": {"C": [row]}}

    for factor in SCALES:
        k = factor / 2
        d = epsilon * factor ** 2
        one, two = linear(-k, k), linear(-k + d, k + d)
        actual = OP["stations"](one, two, "C", "My")[0]
        verify_zones(actual, sensitivity(one, two, "C", "My", ABS))
        estimate = local_estimate(one, two, "C", "My", *actual[0][:2])
        need(estimate and abs(estimate[1] - (actual[0][1] - actual[0][0])) < 1e-12, "toy slope")
        for absolute in (0, ABS, ABS * factor ** 2, 2 * d):
            value = sensitivity(one, two, "C", "My", absolute)
            t = rel * d - absolute
            target = [] if t <= 0 else [[0.5 - t / (factor * (LIMIT + rel)),
                                         0.5 + t / (factor * (LIMIT - rel)), True]]
            verify_zones(target, value)
        need(not sensitivity(one, one, "C", "My", ABS), "unchanged first order")


def injections(book, compare, cases, data, expected):
    """All corruptions stay in memory. Recheck the unmodified baseline last."""
    passed = []

    def rejects(label, call):
        try:
            call()
        except ValueError:
            passed.append(label)
        else:
            raise ValueError("injected error accepted: " + label)

    class BadBook:
        name = "in-memory-test"

        @staticmethod
        def read_bytes():
            raw = book.read_bytes()
            need(b"RC31-THREE-STOREY-V1" in raw, "fixture marker")
            return raw.replace(b'18.817920000000004', b'18.717920000000004', 1)

    need(BadBook.read_bytes() != book.read_bytes(), "book fault not inserted")
    rejects("alteredSelfWeight", lambda: book_model(BadBook(), {"sourceHash": HASH}, VERSION))
    packet = OP["load"](compare)
    ids = list(packet["direct"]["comboIds"])
    for label, target, field, wrong in [
        ("identity", packet, "sourceHash", "0" * 64),
        ("transfer", packet, "designTransferAllowed", True),
        ("nativeMesh", packet["direct"]["responses"][1]["mesh"], "divisions", 6),
        ("meshConvergence", packet["linear"]["responses"][1]["mesh"], "converged", False),
    ]:
        old, target[field] = target[field], wrong
        rejects(label, lambda: validate_packet(packet, ids))
        target[field] = old
    original = cases["MAX-EX-P"]
    scaled = dict(original, factors={k: v * .5 for k, v in original["factors"].items()})
    for field in ("D", "EX"):
        wrong = dict(scaled, factors={**scaled["factors"], field: original["factors"][field]})
        rejects("unscaled" + field, lambda: validate_scale(original, wrong, .5))
    cid = next(c for c in data if data[c]["intervals"])
    key, v = next(iter(data[cid]["intervals"].items()))
    for label, j, wrong in [("boundary", 0, v[0] + .001), ("firstZero", 5, not v[5])]:
        data[cid]["intervals"][key] = (*v[:j], wrong, *v[j + 1:])
        rejects(label, lambda: reference(data, expected))
        data[cid]["intervals"][key] = v
    del data[cid]["intervals"][key]
    rejects("droppedInterval", lambda: reference(data, expected))
    data[cid]["intervals"][key] = v
    reference(data, expected)
    return passed


def verify(book, compare, self_test=False):
    need(OP["ops"].version() == "3.8.0", "requires OpenSeesPy 3.8.0.0")
    model, cases, expected = inputs(book, compare)
    check_analytic()
    original = copy.deepcopy(model)
    report = dict(version="rc34-load-scale-v1", sourceHash=HASH, openSees=OP["ops"].version(),
                  designTransferAllowed=False, reducedLoadsForDesign=False,
                  scope="One synthetic rigid-floor frame. All 18 strength combinations. No additional cases.",
                  scaling="Every external load factor times lambda. Explicit self-weight included.",
                  meshes=expected[1], independentSolves=2 * len(cases) * len(SCALES),
                  criterion=dict(limit=LIMIT, absoluteKNm=ABS, relative=REL,
                                 expression="abs(M2)-1.4*abs(M1)>absolute+relative*max(abs(M1),abs(M2))"),
                  interpretation=[
                      "The primary rows use the original verifier. Widths sum across cases and axes.",
                      "Width/lambda and excess/lambda^2 are measured trend diagnostics.",
                      "Proportional estimate = lambda times the corresponding full-load width.",
                      "Local estimate near x0 assumes M1=s*(x-x0), M2=M1+M2(x0), using solved s and M2.",
                      "Tolerance variants reuse the solved fields. Removing absolute tolerance exposes roundoff.",
                      "No scaled run changes full-load decisions or qualifies an alternate design method."
                  ], rows=[])
    linear = {}
    for factor in SCALES:
        errors = dict(firstOrderMomentKNm=0., firstOrderForceKN=0., forceBalanceKN=0.)
        estimates = {}
        variants = {label: dict(absolute=a, axes={}, small=0, smallPeak=0.) for label, a in [
            ("lambdaSquared", ABS * factor ** 2), ("zeroAbsolute", 0.), ("coarser", 1e-7)]}
        try:
            data = {cid: metrics(model, case, expected[1][cid], factor, linear, variants, errors, estimates)
                    for cid, case in cases.items()}
        finally:
            OP["ops"].wipe()
        need(max(errors.values()) <= 1e-6 and model == original, "linearity or model preservation")
        view = REF["flatten"](data)
        total = REF["totals"](view)
        local = estimate_summary(estimates, expected, total)
        if factor == 1:
            need(local["positionsComparedByAxisOrdinal"] == total["intervals"]
                 and local["maxPositionChangeFromFullLoadM"] <= 1e-6, "reference zero locations")
            report["applicationMaxDifference"] = reference(data, expected)
            if self_test:
                report["rejectedFaults"] = injections(book, compare, cases, data, expected)
            baseline, before = view, total
        est = factor * before["totalWidthM"]
        maximum = factor * before["maxWidth"]["widthM"]
        delta = dict(membersLost=len(baseline["members"] - view["members"]),
                     membersAdded=len(view["members"] - baseline["members"]),
                     axesLost=len(baseline["axes"] - view["axes"]),
                     axesAdded=len(view["axes"] - baseline["axes"]))
        row = {"lambda": factor, "actual": total, "checks": errors, "changeFromFullLoad": delta,
               "localLinearization": local,
               "normalized": dict(totalWidthOverLambdaM=total["totalWidthM"] / factor,
                                  maxWidthOverLambdaM=total["maxWidth"]["widthM"] / factor,
                                  maxExcessOverLambdaSquaredKNm=total["maxExcess"]["excessKNm"] / factor ** 2),
               "proportionalEstimate": dict(totalWidthM=est, maxWidthM=maximum,
                                            totalRelativeError=total["totalWidthM"] / est - 1,
                                            maximumRelativeError=total["maxWidth"]["widthM"] / maximum - 1),
               "toleranceSensitivity": {k: describe_tolerance(v, view) for k, v in variants.items()}}
        report["rows"].append(row)
    rows = report["rows"]
    report["summary"] = dict(
        fullLoadCompatible=True, loadLevels=len(rows), coveragePerLoad=dict(combinations=18, memberCases=702, axes=1404),
        allIntervalsContainFirstOrderZero=all(r["actual"]["intervals"] == r["actual"]["firstZeroIntervals"] for r in rows),
        sameMemberAndAxisSets=not any(any(r["changeFromFullLoad"].values()) for r in rows),
        totalAndMaxWidthDecrease=all(a["actual"]["totalWidthM"] > b["actual"]["totalWidthM"] and
                                     a["actual"]["maxWidth"]["widthM"] > b["actual"]["maxWidth"]["widthM"]
                                     for a, b in zip(rows, rows[1:])),
        analyticToyVerified=True)
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    src = p.add_mutually_exclusive_group(required=True)
    src.add_argument("--run", type=Path)
    src.add_argument("--book", type=Path)
    p.add_argument("--compare", type=Path)
    p.add_argument("--report", type=Path, help="New JSON path. Omit for stdout.")
    p.add_argument("--self-test", action="store_true", help="Also reject in-memory injected faults.")
    args = p.parse_args()
    if bool(args.compare) != bool(args.book):
        p.error("use --run DIRECTORY or both --book FILE and --compare FILE")
    book = args.book or args.run / "detail-book.json"
    compare = args.compare or args.run / "detail-review.json"
    if args.report and args.report.exists():
        p.error("report must be a new file")
    report = verify(book, compare, args.self_test)
    text = json.dumps(report, ensure_ascii=True, allow_nan=False, separators=(",", ":"))
    if args.report:
        with args.report.open("x", encoding="utf8") as out:
            out.write(text + "\n")
        print(json.dumps(report["summary"], allow_nan=False))
    else:
        print(text)


if __name__ == "__main__":
    main()
