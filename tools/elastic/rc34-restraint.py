"""Restraint checks for a public three-storey example and five physical variants.

The five-percent column-end check (KDS 14 20 20 4.4.5) is distinct from
the full 1.4 station check (4.4.2). Include the 16 eccentric strength
combinations as a separate sensitivity group. They are not part of the
original 18. No solver input or approval status is inferred from a result.
"""
import argparse
from collections import Counter
import json
import math
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parent
SHIFT = runpy.run_path(str(ROOT / "rc34-base-seismic.py"))
OP, BOOK = SHIFT["OP"], SHIFT["BOOK"]
need, read, moment = OP["need"], OP["load"], OP["moment"]
HASHES = {
    "S40": "8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358",
    "C675": "9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3",
    "J0": "82f3e48e7b7191d62195992bb160cd5d05d78dc68d135e3ede722cbf81b4acda",
    "detail": "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948",
    "P": "11108a4337a04f6b585beb53ad72f0762f226cd2c0ecd7186ca42ec53288f97d",
    "T": "c32254a2d2e8b5941e947f7a53d9b0887ead7a9eb1ed0c5ba2344ad607897372",
    "W": "bbc152135fae54cb14c02106d0c8261d75d01be22a1f3ebd2f8312449734ca8e",
}


def exceeds(first, second, cap):
    return abs(second) - cap * abs(first) > 1e-9 * (1 + max(abs(first), abs(second)))


def group(model, cases, divisions, mixed, strength=True):
    members = set()
    counts = Counter()
    exceptions, physical, peaks, actual, undefined = [], [], [], [], []
    largest_width = total_width = maximum = 0.0
    residuals = Counter()
    for case, offset, shifted in cases:
        cid = case["id"]
        m = shifted if shifted is not None else model
        results = []
        for second in (False, True):
            answer = OP["solve"](m, case, divisions, second, mixed_beams=mixed)
            errors = SHIFT["equilibrium"](m, case, answer, second)
            for field, value in errors.items():
                need(math.isfinite(value) and 0 <= value < 1e-6, f"equilibrium {cid} {field} {value}")
                residuals[field] = max(residuals[field], value)
            results.append(answer)
        first, second = results
        need(first["spans"] == second["spans"] and len(first["spans"]) == 39, "member inventory")
        for name, span in first["spans"].items():
            if not strength and not name.startswith("C"):
                continue
            for axis in ("My", "Mz"):
                key = dict(comboId=cid, offset=offset, memberId=name, axis=axis)
                for end, x in (("i", 0.), ("j", span)):
                    a, b = (moment(result, name, axis, x) for result in results)
                    need(math.isfinite(a) and math.isfinite(b), "nonfinite end moment")
                    detail = dict(**key, end=end, firstKNm=a, secondKNm=b,
                                  growthKNm=abs(b)-abs(a), excessFiveKNm=abs(b)-1.05*abs(a),
                                  ratio=abs(b/a) if abs(a) > 1e-9 else None)
                    if name.startswith("C"):
                        counts["columnEnds"] += 1
                        if detail["ratio"] is not None:
                            actual.append(detail)
                        elif abs(b) > 1e-9:
                            undefined.append(detail)
                        else:
                            counts["bothTiny"] += 1
                        if exceeds(a, b, 1.05):
                            exceptions.append(detail)
                    if strength and exceeds(a, b, 1.4):
                        physical.append(detail)
                if not strength:
                    continue
                zones, extrema = OP["stations"](first, second, name, axis)
                counts["axes"] += 1
                if zones:
                    members.add((cid, offset, name))
                    counts["aboveLimitAxes"] += 1
                for i, sign in enumerate((1, -1)):
                    a, b = extrema[i], extrema[2 + i]
                    if exceeds(a, b, 1.4):
                        peaks.append(dict(**key, sign=sign, firstKNm=a, secondKNm=b))
                for left, right, zero, excess, x in zones:
                    need(0 <= left <= x <= right <= span + 1e-12 and excess > 0, "interval")
                    counts["intervals"] += 1
                    counts["firstZeroIntervals"] += bool(zero)
                    total_width += right-left
                    largest_width = max(largest_width, right-left)
                    maximum = max(maximum, excess)
    n = len(cases)
    need(counts["columnEnds"] == 72*n and actual, "column-end coverage")
    result = dict(combinations=n, columnEnds=counts["columnEnds"], overFive=len(exceptions),
                  maxFiniteRatio=max(actual, key=lambda r: r["ratio"]),
                  undefinedRatioEnds=len(undefined), bothTiny=counts["bothTiny"], finiteRatioEnds=len(actual),
                  largestUndefinedSecondKNm=max((abs(r["secondKNm"]) for r in undefined), default=None),
                  maxResiduals=dict(residuals))
    need(len(actual)+len(undefined)+counts["bothTiny"] == counts["columnEnds"], "ratio inventory")
    if exceptions:
        result["largestExcessFive"] = max(exceptions, key=lambda r: r["excessFiveKNm"])
    if strength:
        need(counts["axes"] == n*78, "strength coverage")
        result["amplification"] = dict(
            checked=39*n, cases=len(members), axes=counts["aboveLimitAxes"],
            intervals=counts["intervals"], firstZeroIntervals=counts["firstZeroIntervals"],
            endsOverLimit=physical, signedPeaksOverLimit=peaks,
            totalWidthM=total_width, maxWidthM=largest_width, maxExcessKNm=maximum,
        )
    if divisions == 8:
        result["exceptions"] = exceptions
    return result


def groups(model):
    normal, service, shifted = [], [], []
    for case in model["loadCombinations"]:
        if case["type"] == "strength":
            normal.append((case, 0, None))
            for pattern in SHIFT["PATTERNS"]:
                if pattern not in case["factors"]:
                    continue
                need(case["factors"][pattern] == 1, "earthquake factor")
                for offset in SHIFT["OFFSETS"]:
                    test, _, _ = SHIFT["shifted"](model, model, pattern, offset)
                    shifted.append((case, offset, test))
        else:
            service.append((case, 0, None))
    need((len(normal), len(service), len(shifted)) == (18, 3, 16), "load combination counts")
    return normal, service, shifted


def read_model(folder, key):
    detail = key == "detail"
    return BOOK["book_model"](
        folder / ("detail-book.json" if detail else "test-book.json"),
        {"sourceHash": HASHES[key]}, "rc34-kds-candidate-v1" if detail else "rc34-column-study-v1")


def study(folder, key, mesh):
    model = read_model(folder, key)
    normal, service, shifted = groups(model)
    options = {"divisions": mesh, "mixed": key != "detail"}
    return dict(strength=group(model, normal, **options), service=group(model, service, **options, strength=False),
                eccentric=group(model, shifted, **options))


def reported_axes(rows):
    """Recreate the compact application trace independently from solver diagnostics."""
    result = []
    for row in rows:
        name = row["entityId"]
        for field in row["moments"]:
            d = field["diagnostic"]
            ends, peaks, zones = [], [], []
            for letter, end in zip("ij", d["ends"]):
                p, q = end["firstOrder"], end["secondOrder"]
                ends.append(dict(end=letter, first=p, second=q,
                                 ratio=abs(q/p) if abs(p) > 1e-9 else None,
                                 signReversed=min(abs(p), abs(q)) > 1e-9 and p*q < 0,
                                 overLimit=exceeds(p, q, 1.4),
                                 overFive=exceeds(p, q, 1.05) if name.startswith("C") else None))
            for peak in field["peaks"]:
                peaks.append(dict(sign=peak["sign"], first=peak["first"]["value"],
                                  second=peak["second"]["value"]))
            for zone in d["intervals"]:
                z = {k: zone[k] for k in ("start", "end", "firstZero", "physicalEnd", "x", "maxExcess")}
                z.update(first=zone["firstOrder"], second=zone["secondOrder"],
                         firstZeroX=zone["firstZeroX"] if zone["firstZero"] else None)
                zones.append(z)
            result.append(dict(memberId=name, axis=field["axis"], status=row["status"], length=d["length"],
                               ends=ends, intervals=zones, peaks=peaks,
                               peakLimits=[exceeds(v["first"], v["second"], 1.4) for v in peaks]))
    return result


def check_offsets(model, folder, key, expected, native):
    """Rebuild shifted loads. Compare member fields and all continuous intervals."""
    packet = read(folder / "offsets.json")
    need(packet["sourceHash"] == HASHES[key], "wrong offset input")
    combinations, rows = SHIFT["inventory"](model, packet)
    verified = {}
    if expected is not None:
        _, verified = SHIFT["inventory"](model, expected)
        def reactions(x):
            return {**x, "rows": [{k: v for k, v in r.items() if k != "axes"} for r in x["rows"]]}
        need(reactions(packet) == reactions(expected), "different reactions from the foundation calculation")
    errors, counts = Counter(), Counter()
    ng, axes, zones, zeroes, five, high = 0, 0, 0, 0, [], []

    def close(label, a, b):
        tol = OP["TOL"][label]
        need(all(type(v) in (int, float) and math.isfinite(v) for v in (a, b))
             and abs(a-b) <= tol, f"{label} {a} {b}")
        errors[label] = max(errors[label], abs(a-b))
        counts[label] += 1

    def vector(a, b, force, moment):
        need(len(a) == len(b) == 6, "vector length")
        for j, (x, y) in enumerate(zip(a, b)):
            close(force if j < 3 else moment, x, y)

    for (cid, offset), (pattern, case) in combinations.items():
        r = rows[cid, offset]
        # The coordinate and load spelling belongs to the JS file. The
        # numeric shifted model below uses independent equilibrium equations.
        m, identity, _ = SHIFT["shifted"](model, native, pattern, offset)
        need(identity == r["sourceHash"], "eccentric model hash")
        data = read(folder / f"{cid}-{identity}.json")
        need(data["sourceHash"] == identity and data["comboId"] == cid
             and data["designTransferAllowed"] is False, "shifted response identity")
        receipt = reported_axes(data["rows"])
        need(len(receipt) == 78, "offset moment axes")
        if verified:
            need(receipt == verified[cid, offset]["axes"], "different end moments or intervals in detail review")
        if "axes" in r:
            need(receipt == r["axes"], "different offset moments in trial")
        raw = data["physical"]
        need(raw["combo"] == case and raw["method"] == "direct", "wrong response")
        n = r["direct"]["mesh"]
        a, b = [OP["solve"](m, case, n, second, mixed_beams=key != "detail") for second in (False, True)]
        other = r["linear"]["mesh"]
        l = a if other == n else OP["solve"](m, case, other, False, mixed_beams=key != "detail")
        for method, solution in (("direct", b), ("linear", l)):
            for reaction in r[method]["reactions"]:
                node = reaction["node"]
                values = [reaction[f] for f in OP["UNITS"]]
                if method == "direct":
                    need(values == [raw["reactions"][node][f] for f in OP["UNITS"]], "source reaction")
                vector(solution["supports"][node], values, "supportForceKN", "supportMomentKNm")
        need(raw["disp"].keys() == b["displacements"].keys(), "nodal inventory")
        for node, values in b["displacements"].items():
            vector(values, raw["disp"][node], "translationM", "rotationRad")
        members = {v["entityId"]: v for v in data["rows"]}
        need(members.keys() == b["segments"].keys() == raw["memberResults"].keys()
             and len(data["rows"]) == len(members) == 39, "member inventory")
        for name, row in members.items():
            seq, ends = b["segments"][name], raw["memberResults"][name]["end"]
            vector(seq[0][:6], ends[:6], "endForceKN", "endMomentKNm")
            vector(seq[-1][6:], ends[6:], "endForceKN", "endMomentKNm")
            failed = False
            need([x["axis"] for x in row["moments"]] == ["My", "Mz"], "axis inventory")
            for field in row["moments"]:
                axis, info = field["axis"], field["diagnostic"]
                actual, extrema = OP["stations"](a, b, name, axis)
                need(len(actual) == len(info["intervals"]) and len(info["ends"]) == 2
                     and [p["sign"] for p in field["peaks"]] == [1, -1], "full interval coverage")
                for j, label in enumerate(("first", "second")):
                    for i, peak in enumerate(field["peaks"]):
                        close("peakMomentKNm", extrema[j*2+i], peak[label]["value"])
                for point in [field["control"], *info["ends"], *info["intervals"]]:
                    x = point["x"]
                    close("controlMomentKNm", moment(a, name, axis, x), point["firstOrder"])
                    close("controlMomentKNm", moment(b, name, axis, x), point["secondOrder"])
                for i, end in enumerate(info["ends"]):
                    pos = (cid, offset, name, axis, "ij"[i])
                    x = b["spans"][name] if i else 0.
                    need(abs(x-end["x"]) < 1e-12, "end coordinates")
                    p, q = (moment(s, name, axis, x) for s in (a, b))
                    for limit, target in ((1.05, five), (1.4, high)):
                        result = exceeds(p, q, limit)
                        need(result == exceeds(end["firstOrder"], end["secondOrder"], limit), "end interpretation")
                        if result and (limit == 1.4 or name.startswith("C")):
                            target.append(pos)
                if actual:
                    axes += 1
                    failed = True
                for (left, right, zero, excess, x), zone in zip(actual, info["intervals"]):
                    close("intervalBoundaryM", left, zone["start"])
                    close("intervalBoundaryM", right, zone["end"])
                    close("intervalPeakKNm", excess, zone["maxExcess"])
                    close("intervalStationM", x, zone["x"])
                    need(zero is zone["firstZero"] and zone["physicalEnd"] is
                         (left == 0 or abs(right-b["spans"][name]) < 1e-12), "interval class")
                    zones += 1
                    zeroes += int(zero)
            need(row["status"] == ("NG" if failed else "OK"), "member decision")
            ng += failed
    need(counts["supportForceKN"] == counts["supportMomentKNm"] == 576
         and counts["endMomentKNm"] == counts["endForceKN"] == 3744, "component coverage")
    return dict(cases=ng, axes=axes, intervals=zones, firstZeroIntervals=zeroes, overFive=sorted(five),
                verifiedReportAxes=len(verified)*78,
                overLimit=sorted(high), comparisons=dict(counts), absoluteMax=dict(errors))


def extract(rows):
    return sorted((r["comboId"], r["offset"], r["memberId"], r["axis"], r["end"]) for r in rows)


def counters(part):
    rows = part["rows"]
    need(len(rows) == 17010 and len({(r["comboId"], r["entityId"], r["checkId"])
                                    for r in rows}) == len(rows), "check coverage")
    counts = Counter(r["status"] for r in rows)
    reasons = Counter(r["checkId"] for r in rows if r["status"] == "NG")
    need(counts == Counter(part["summary"]["counts"]) and reasons == part["summary"]["ngByCheck"]
         and part["designTransferAllowed"] is part["globalMethodQualified"] is False,
         "unverified result summary")
    return dict(counts=part["summary"]["counts"], ngByCheck=dict(reasons))


def earthquake_end_sensitivity(model, key):
    """Change E only. Re-solve at predicted linear zeros, not just a grid."""
    need(key in ("J0", "S40", "C675"), "unexpected trial for sensitivity")
    normal, _, shifted = groups(model)
    cache, residuals = {}, Counter()

    def solution(scale):
        if scale in cache:
            return cache[scale]
        result = {}
        for case, offset, variant in normal + shifted:
            m = variant if variant is not None else model
            factors = {k: x * scale if k in SHIFT["PATTERNS"] else x for k, x in case["factors"].items()}
            load = {**case, "factors": factors}
            answers = []
            for second in (False, True):
                answer = OP["solve"](m, load, 8, second, mixed_beams=True)
                errors = SHIFT["equilibrium"](m, load, answer, second)
                for field, v in errors.items():
                    need(math.isfinite(v) and 0 <= v < 1e-6, "unbalanced E scaling")
                    residuals[field] = max(v, residuals[field])
                answers.append(answer)
            for name, span in answers[0]["spans"].items():
                if not name.startswith("C"):
                    continue
                for axis in ("My", "Mz"):
                    for end, x in (("i", 0.), ("j", span)):
                        k = case["id"], offset, name, axis, end
                        p, q = (moment(s, name, axis, x) for s in answers)
                        need(k not in result and math.isfinite(p) and math.isfinite(q), "invalid end")
                        result[k] = p, q
        need(len(result) == 2448, "incomplete column-end field")
        cache[scale] = result
        return result

    low, high = .99, 1.01
    a, b = solution(low), solution(high)
    roots = {}
    for k in a:
        p, q = a[k][0], b[k][0]
        if max(abs(p), abs(q)) <= 1e-9 or p*q > 0:
            continue
        r = low + (high-low)*p/(p-q)
        need(low <= r <= high, "invalid linear zero")
        roots.setdefault(round(r, 10), []).append(k)
    rows, zeros = [], []
    for scale in sorted({.99, .999, .9999, 1., 1.0001, 1.001, 1.01, *roots}):
        stats = [Counter(), Counter()]
        for k, (p, q) in solution(scale).items():
            lin = a[k][0] + (b[k][0]-a[k][0])*(scale-low)/(high-low)
            need(abs(p-lin) < 1e-8, "nonlinear first-order field")
            s = stats[int(bool(k[1]))]
            s["ends"] += 1
            s["overFive"] += int(exceeds(p, q, 1.05))
            s["overLimit"] += int(exceeds(p, q, 1.4))
            s["oppositeSigns"] += int(min(abs(p), abs(q)) > 1e-9 and p*q < 0)
            s["bothTiny"] += int(max(abs(p), abs(q)) <= 1e-9)
            s["undefinedRatioEnds"] += int(abs(p) <= 1e-9 < abs(q))
            if abs(p) <= 1e-9 < abs(q):
                s["largestUndefinedSecondKNm"] = max(s["largestUndefinedSecondKNm"], abs(q))
            if k in roots.get(scale, []):
                need(abs(p) <= 1e-9, "linear root was not confirmed")
                zeros.append(dict(scale=scale, location=k, first=p, second=q, overLimit=exceeds(p, q, 1.4)))
        need([s["ends"] for s in stats] == [1296, 1152], "group count")
        rows.append(dict(scale=scale, strength=dict(stats[0]), eccentric=dict(stats[1])))
    return dict(mesh=8, scaledAction="E", solves=len(cache)*68, counts=rows, linearZeros=zeros,
                maxResiduals=dict(residuals), continuousQualification=False, designTransferAllowed=False)


def verify(folder, offsets, key):
    need(OP["ops"].version() == "3.8.0", "OpenSees build")
    model = read_model(folder, key)
    is_base = key == "detail"
    book = folder / ("detail-book.json" if is_base else "test-book.json")
    native = json.loads(book.read_bytes(), parse_float=BOOK["Literal"], object_pairs_hook=OP["unique"])["pages"][0]["model"]
    for case in native["analysisCases"]:
        for name in ("status", "lastRun", "staleReason"):
            case.pop(name, None)
    need(SHIFT["digest"](native) == HASHES[key], "native source")
    if is_base:
        data = read(folder / "detail-review.json")
        need(data["selected"] is data["designTransferAllowed"] is False and
             data["sourceHash"] == HASHES[key], "detail record")
        direct, linear, physical = (data[k] for k in ("direct", "linear", "physical"))
        source = data["baseSeismic"]
    else:
        direct, linear, physical = [read(folder / (k + ".json")) for k in ("direct", "linear", "physical")]
        source = None
    result = dict(trial=key, sourceHash=HASHES[key], designTransferAllowed=False, selected=False,
                  engineeringQualification="NOT_ESTABLISHED", direct=counters(direct), linear=counters(linear))
    meta = {"sourceHash": HASHES[key], "files": physical}
    result["centredComparison"] = OP["compare"](model, direct, linear, None, meta, key,
                                                lambda _: None, lambda _: None, mixed_beams=not is_base)
    result["offsetComparison"] = check_offsets(model, offsets, key, source, native)
    result["meshes"] = {n: study(folder, key, n) for n in (4, 8, 12)}
    view = result["meshes"][8]
    compare = result["offsetComparison"]
    need(extract(view["eccentric"]["exceptions"]) == compare["overFive"] and
         extract(view["eccentric"]["amplification"]["endsOverLimit"]) == compare["overLimit"],
         "eccentric end sets differ")
    for k in ("cases", "axes", "intervals", "firstZeroIntervals"):
        need(view["eccentric"]["amplification"][k] == compare[k], "native comparison " + k)
    five, limit = [], []
    for r in direct["rows"]:
        if r["checkId"] == "rc-stability" and r["status"] != "N_A":
            for m in r["moments"]:
                for end, p in zip("ij", m["diagnostic"]["ends"]):
                    position = (r["comboId"], 0, r["entityId"], m["axis"], end)
                    if exceeds(p["firstOrder"], p["secondOrder"], 1.4):
                        limit.append(position)
                    if r["entityId"].startswith("C") and exceeds(p["firstOrder"], p["secondOrder"], 1.05):
                        five.append(position)
    need(extract(view["strength"]["amplification"]["endsOverLimit"]) == sorted(limit),
         "centred end sets differ")
    need(extract(view["strength"]["exceptions"]) == sorted(five)
         and len(five) == linear["referenceAudit"]["aboveFivePercent"], "column-end comparison")
    result["screen"] = {k: linear["screen"][k] for k in (
        "observed", "undefinedQ", "maxQ", "maxEnvelope", "maxSlenderness", "maxBeamAxial"
    )}
    if key in ("J0", "S40", "C675"):
        trial = earthquake_end_sensitivity(model, key)
        nominal = next(r for r in trial["counts"] if r["scale"] == 1)
        for part in ("strength", "eccentric"):
            need(nominal[part]["overFive"] == view[part]["overFive"], "nominal restraint comparison")
            columns = [e for e in view[part]["amplification"]["endsOverLimit"] if e["memberId"].startswith("C")]
            need(nominal[part]["overLimit"] == len(columns), "nominal end comparison")
        result["sensitivity"] = trial
    result["methodReviewRequired"] = True
    return result


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--run", type=Path, required=True, help="RC34 pilot directory or a physical trial")
    p.add_argument("--offsets", type=Path, required=True)
    p.add_argument("--trial", choices=HASHES, required=True)
    p.add_argument("--report", type=Path, required=True)
    a = p.parse_args()
    if a.report.exists():
        p.error("report must be a new file")
    report = verify(a.run, a.offsets, a.trial)
    with a.report.open("x", encoding="utf8") as out:
        print(json.dumps(report, ensure_ascii=True, allow_nan=False, separators=(",", ":")), file=out)
    for divisions, parts in report["meshes"].items():
        print(a.trial, divisions, [(key, part["overFive"]) for key, part in parts.items()])


if __name__ == "__main__":
    main()
