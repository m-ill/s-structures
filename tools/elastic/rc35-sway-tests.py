"""Validate and cross-check RC35 OpenSees outputs. Standard library only.

Use --folder DIR --additional NEW_CASES.json [--compact NEW.json]. This
post-check expects the three RC34 frames in app, -8 and -additional modes.
Use --uniform for all four frames at eight elements only. --engine also
runs input rejection tests with OpenSeesPy present.
"""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import runpy

HASHES = {
    "detail": "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948",
    "S40": "8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358",
    "C675": "9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3",
    "R35": "2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59",
}
EXPECTED = {"detail": (46, 40, 12), "S40": (28, 16, 0), "C675": (8, 8, 0), "R35": (8, 8, 0)}
FIELDS = ("first", "directBase", "direct", "gravity", "lateral", "locked", "sway")


def need(ok, why):
    if not ok:
        raise ValueError(why)


def near(a, b, tol=1e-9):
    need(all(type(v) in (int, float) and math.isfinite(v) for v in (a, b))
         and abs(a-b) < tol, "numeric mismatch")


def unique(rows):
    table = dict(rows)
    need(len(table) == len(rows), "duplicate key")
    return table


def read(path):
    return json.loads(path.read_bytes(), object_pairs_hook=unique)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def key(r):
    return r["comboId"], r["offset"]


def validate_story(r):
    need(type(r["zeroShear"]) is bool and r["zeroShear"] == (r["Vu"] == 0), "zero shear")
    need(r["direction"] in ("X", "Y") and r["height"] > 0 and r["sumPuTop"] > 0
         and r["weight"] > 0, "story data")
    near(r["sumPuTop"]+r["weight"]/2, r["sumPu"])
    near(r["sumPuBottom"]-r["weight"]/2, r["sumPu"])
    near(r["deltaTotalCenter"], r["delta0Center"]+r["deltaGravityCenter"])
    a, b = r["delta0Edges"]
    near(max(abs(a), abs(b)), r["delta0"])
    near((a+b)/2, r["delta0Center"])
    near(b-a, (-6.8 if r["direction"] == "X" else 4.6)*r["delta0Rotation"])
    if not r["Vu"]:
        need(all(r[k] is None for k in ("Q", "Qcenter", "Qtop", "Qbottom", "deltaS")), "undefined Q")
        return
    factor = abs(r["Vu"])*r["height"]
    for name, p in (("Q", "sumPu"), ("Qtop", "sumPuTop"), ("Qbottom", "sumPuBottom")):
        near(r[name], r[p]*r["delta0"]/factor, 1e-11)
    near(r["Qcenter"], abs(r["delta0Center"])*r["sumPu"]/factor, 1e-11)
    need(0 < r["Q"] <= r["Qbottom"] < .05, "changed index range")
    near(r["deltaS"]*(1-r["Q"]), 1., 1e-11)


def validate_column(c):
    need(c["axis"] == {"X": "Mz", "Y": "My"}[c["direction"]], "frame axis")
    for state in FIELDS:
        near(*c[state]["P"])
        need(len(c[state]["M"]) == len(c[state]["P"]) == 2, "member ends")
    for i in (0, 1):
        for part in ("P", "M"):
            total = c["first"][part][i]
            near(total, c["directBase"][part][i])
            near(total, c["locked"][part][i]+c["sway"][part][i])
            near(total, c["gravity"][part][i]+c["lateral"][part][i])
        a, b = abs(c["directBase"]["M"][i]), abs(c["direct"]["M"][i])
        need(math.isfinite(b), "direct moment")
        for field, target in (("overFive", 1.05), ("overLimit", 1.4)):
            need(c[field][i] is (b > target*a + 1e-9 + 1e-9*max(a, b)), "end decision")


def collect(path, trial, route, additional):
    v = read(path)
    summary = read(path.with_name(path.stem+"-summary.json"))
    need(summary.pop("reportSha256") == digest(path) and summary ==
         {k: t for k, t in v.items() if k not in ("combinations", "stories", "columns")}, "binding")
    need(v["version"] == "rc35-opensees-sway-v1" and v["solver"] == "OpenSees 3.8.0"
         and v["trial"] == trial and v["sourceHash"] == HASHES[trial] and v["route"] == route
         and v["designTransferAllowed"] is False and v["methodReviewRequired"] is True
         and v["engineeringQualification"] == "NOT_ESTABLISHED", "qualification")
    cases = unique([(key(a), a) for a in v["combinations"]])
    stories = unique([((*key(s), s["story"], s["direction"]), s) for s in v["stories"]])
    columns = unique([((*key(r), r["memberId"], r["direction"]), r) for r in v["columns"]])
    count = 66 if route == "additional" else 34
    need(len(cases) == v["summary"]["combinations"] == count and len(stories) == count*6 and
         len(columns) == count*36, "case coverage")
    if route == "additional":
        need(additional == {k: r["factors"] for k, r in cases.items()}, "additional factor identity")
    for k, case in cases.items():
        if route != "app":
            need(case["linearMesh"] == case["directMesh"] == 8, "uniform eight elements")
        if not case["offset"]:
            need(case["sourceHash"] == HASHES[trial], "centered source")
        for level in (1, 2, 3):
            cut = [stories[*k, level, d] for d in ("X", "Y")]
            near(cut[0]["torque"], (5*cut[1]["Vu"]-7.2*cut[0]["Vu"])*k[1])
            near(cut[1]["torque"], cut[0]["torque"])
            for s in cut:
                validate_story(s)
                group = [columns[*k, f"C{level}{i}{j}", s["direction"]]
                         for i in range(2) for j in range(3)]
                for c in group:
                    need(c["story"] == level and all(s[t] == c[t] == case[t] for t in
                         ("linearMesh", "directMesh")), "column level or mesh")
                    validate_column(c)
                for field in ("overFive", "overLimit"):
                    need(s[field] == sum(sum(c[field]) for c in group), "story end inventory")
                for side in (0, 1):
                    near(s["sumPu"], math.fsum(c["first"]["P"][side] for c in group))
    return v, cases, stories, columns


def reject(call):
    try:
        call()
    except ValueError:
        return
    raise ValueError("invalid record accepted")


def check_adaptive(adaptive, fine, f_stories, orig):
    e, cases, stories, app = adaptive
    need(cases.keys() == fine.keys(), "mesh keys")
    for k, case in cases.items():
        need(all(case[t] == fine[k][t] for t in ("factors", "sourceHash")), "changed model or loads")
    for k, r in stories.items():
        if r["Q"] is not None:
            near(r["Q"], f_stories[k]["Q"], 1e-11)
        for name in ("Vu", "sumPu", "delta0", "deltaTotal", "deltaGravity"):
            near(r[name], f_stories[k][name])
    difference = Counter()
    for k, c in app.items():
        other = orig[k]
        for name in FIELDS:
            for part in ("P", "M"):
                scale = max(abs(a-b) for a, b in zip(c[name][part], other[name][part]))
                need(scale < (1e-6 if name == "direct" else 1e-9), "mesh sensitivity")
                bucket = ("direct" if name == "direct" else "linear") + ("KN" if part == "P" else "KNm")
                difference[bucket] = max(difference[bucket], scale)
        need(c["overFive"] == other["overFive"] and c["overLimit"] == other["overLimit"],
             "changed end classifications")
    residual = e["summary"]["maximumResiduals"]
    errors = {k: v for k, v in residual.items() if k.startswith("app")}
    checks = e["summary"]["comparisons"]
    need(e["summary"]["appResponseComparison"] is True and checks["appQ"] == 48 and
         checks["appSecondEndKNm"] == checks["appFirstEndKNm"] == 2448 and
         all(0 <= t < 1e-6 for t in errors.values()), "application comparison")
    return dict(meshDifferences=dict(difference),
                appForceDiffKN=max(v for k, v in errors.items() if k.endswith("KN")),
                appQDiff=errors["appQ"],
                appColumnMomentDiffKNm=max(errors["appFirstEndKNm"], errors["appSecondEndKNm"]))


def check(folder, trial, additional, uniform):
    reports, raw = {}, {}
    modes = (("-8", "uniform8"), ("-additional", "additional"))
    if not uniform:
        modes = (("", "app"),)+modes
    for tag, mode in modes:
        path = folder/(trial+tag+".json")
        raw[mode] = collect(path, trial, mode, additional)
        reports[mode] = digest(path)
    (_, fine, f_stories, orig), (_, new, x_stories, extra) = raw["uniform8"], raw["additional"]
    need(not fine.keys() & new.keys(), "duplicate combination")
    all_cases = list(fine.values())+list(new.values())
    need(len({(c["offset"], tuple(sorted(c["factors"].items()))) for c in all_cases}) == 100,
         "duplicate load vectors")
    compare = {} if uniform else check_adaptive(raw["app"], fine, f_stories, orig)
    all_stories = [*f_stories.values(), *x_stories.values()]
    active = [s for s in all_stories if s["Vu"]]
    zero = [s for s in all_stories if not s["Vu"]]
    torsional = [s for s in zero if s["delta0"] > 1e-10]
    need((len(active), len(zero), len(torsional)) == (264, 336, 120), "index coverage")
    need(all(s["offset"] and abs(s["delta0Center"]) < 1e-10 for s in torsional), "rotation")
    counts = (sum(s["overFive"] for s in all_stories), sum(s["overFive"] for s in zero),
              sum(s["overLimit"] for s in all_stories))
    need(counts == EXPECTED[trial], "end counts")
    all_columns = [*orig.values(), *extra.values()]
    gap = [abs(a-b) for c in all_columns for a, b in zip(c["sway"]["M"], c["lateral"]["M"])]
    ratio = max(abs(a/b) for c in all_columns for a, b in zip(c["direct"]["M"], c["directBase"]["M"])
                if abs(b) > 1e-9)
    base = next(iter(orig.values()))
    reject(lambda: validate_story({**zero[0], "Q": 0}))
    reject(lambda: validate_story({**active[0], "sumPu": 0}))
    reject(lambda: validate_story({**torsional[0], "delta0Rotation": 0}))
    reject(lambda: validate_column({**base, "axis": "Mx"}))
    reject(lambda: validate_column({**base, "sway": base["locked"]}))
    reject(lambda: validate_column({**base, "overFive": [not b for b in base["overFive"]]}))
    return dict(sourceHash=HASHES[trial], reports=reports, **compare,
                maxQ=max(s["Q"] for s in active), bottomMaxQ=max(s["Qbottom"] for s in active),
                maxDriftWhenZeroM=max(s["delta0"] for s in zero),
                maximumSplitDifferenceKNm=max(gap), splitDifferences=sum(x > 1e-6 for x in gap),
                endRatioAboveNoiseMax=ratio, aboveFive=counts[0], zeroShearAboveFive=counts[1],
                aboveLimit=counts[2])


def station_comparison(folder, trial, extra_digest):
    """Link floor and member checks by physical key, never by row order."""
    path = folder/(trial+"-stations.json")
    data = read(path)
    summary = read(folder/(trial+"-stations-summary.json"))
    need(summary.pop("reportSha256") == digest(path) and summary ==
         {k: t for k, t in data.items() if k not in ("combinations", "rows")}, "station binding")
    need(data["version"] == "rc35-opensees-stations-v1" and data["trial"] == trial and
         data["sourceHash"] == HASHES[trial] and data["mesh"] == 8 and
         data["solver"] == "OpenSees 3.8.0" and data["additionalSha256"] == extra_digest and
         data["designTransferAllowed"] is False and data["methodReviewRequired"] is True and
         data["engineeringQualification"] == "NOT_ESTABLISHED", "station coverage")
    combined = [read(folder/(trial+tag+".json")) for tag in ("-8", "-additional")]
    groups = unique([(key(c), c) for v in combined for c in v["combinations"]])
    members = unique([((*key(r), r["memberId"], r["axis"]), r)
                      for v in combined for r in v["columns"]])
    inventory = unique([(key(c), c) for c in data["combinations"]])
    need(groups.keys() == inventory.keys(), "station combinations")
    for k, g in groups.items():
        need(all(g[t] == inventory[k][t] for t in ("factors", "sourceHash")), "station loads")
    fields = unique([((*key(r), r["memberId"], r["axis"]), r) for r in data["rows"]])
    need(len(fields) == 7800 and len(members) == 3600, "station rows")
    failures, ends, zeros, physical, axes = set(), {}, 0, 0, 0
    for tag, r in fields.items():
        need(inventory[key(r)]["group"] == r["group"] and r["axis"] in ("My", "Mz")
             and [t["end"] for t in r["ends"]] == ["i", "j"]
             and [t["sign"] for t in r["peaks"]] == [1, -1], "station member axis")
        intervals = r["intervals"]
        if intervals:
            axes += 1
            failures.add(tag[:3])
        for i, e in enumerate(r["ends"]):
            a, b = abs(e["first"]), abs(e["second"])
            need(e["overLimit"] is (b > 1.4*a+1e-9*(1+max(a, b))), "station end")
            if e["overLimit"]:
                ends[*tag, e["end"]] = e
                near(e["actions"][4 if r["axis"] == "My" else 5], e["second"])
                need(any(t["physicalEnd"] and abs(t["x"]-i*r["length"]) < 1e-9 for t in intervals),
                     "end location")
            if tag in members:
                near(members[tag]["first"]["M"][i], e["first"])
                near(members[tag]["direct"]["M"][i], e["second"])
        for p in r["peaks"]:
            need(p["overLimit"] is False and p["second"] <= p["first"]*1.4+1e-9*(1+p["second"]),
                 "signed maximum")
        last = -1.
        for z in intervals:
            need(last < z["start"] <= z["x"] <= z["end"] <= r["length"]+1e-12, "ordered intervals")
            need(z["firstZero"] != z["physicalEnd"], "unexpected interval type for the fixtures")
            near(z["maxExcess"], abs(z["second"])-1.4*abs(z["first"]))
            need(z["maxExcess"] > 0, "empty interval")
            if z["firstZero"]:
                near(z["first"], 0.)
            zeros += z["firstZero"]
            physical += z["physicalEnd"]
            last = z["end"]
    identified = unique([((*key(t), t["memberId"], t["axis"], t["end"]), t) for t in data["ends"]])
    need(identified.keys() == ends.keys() and len(ends) == physical, "physical end list")
    for k, t in identified.items():
        near(t["first"], ends[k]["first"])
        near(t["second"], ends[k]["second"])
    totals = data["total"]
    need((totals["cases"], totals["axes"], totals["intervals"], totals["firstZeroIntervals"],
          totals["physicalIntervals"], totals["otherIntervals"], totals["signedPeaksOverLimit"])
         == (len(failures), axes, zeros+physical, zeros, physical, 0, 0), "station totals")
    column_ends = sum(k[2].startswith("C") for k in ends)
    need(column_ends == totals["columnEnds"] == EXPECTED[trial][-1] and
         physical-column_ends == totals["beamEnds"] == (4 if trial in ("S40", "C675") else 0),
         "member end types")
    return dict(reportSha256=digest(path), **totals)


def test_engine(run):
    app = runpy.run_path(str(Path(__file__).with_name("rc35-sway.py")))
    reject(lambda: app["read_model"](run, "detail", "0"*64))
    reject(lambda: app["read_model"](run, "new"))
    reject(lambda: app["read_model"](run, "R35", "0"*64))
    index, scale = app["SOLVER"]["q_index"], app["SOLVER"]["q_magnification"]
    need(index(0, 100., 3., .1) is None and scale(None) is None and scale(0.) == 1., "null propagation")
    near(index(-5., 500., 4., -.002), .05)
    near(scale(1/3), 1.5)
    need(scale(math.nextafter(1/3, 1.)) is None and scale(1.) is None, "magnifier cap")
    reject(lambda: index(3, 2, 0, 1))
    reject(lambda: index(1, 2, 1, float("nan")))
    reject(lambda: scale(-.01))
    model, native = app["read_model"](run, "detail")

    def parse(items):
        return app["additional_cases"](items, "detail", model, native)

    sample = dict(comboId="probe", offset=0, factors={"D": 1.2})
    parse([sample])
    reject(lambda: parse([]))
    reject(lambda: parse([sample, sample]))
    reject(lambda: parse([sample, dict(sample, comboId="alias", factors={"D": 1.2, "L": 0})]))
    reject(lambda: parse([dict(sample, factors={"D": 1.4})]))
    reject(lambda: parse([dict(sample, comboId="ULS-G1")]))
    reject(lambda: parse([dict(sample, factors={"D": True})]))
    reject(lambda: parse([dict(sample, factors={"D": 1., "L": -.2})]))
    reject(lambda: parse([dict(sample, factors={"D": 1., "UNKNOWN": 1})]))
    reject(lambda: parse([dict(sample, offset=.05)]))
    reject(lambda: parse([dict(sample, factors={"D": 1., "EX": 1., "EY": 1.})]))
    reject(lambda: parse([dict(sample, directMesh=5)]))
    reject(lambda: parse([dict(sample, designTransferAllowed=True)]))


def test_transfer(run, extra, app_file, length_file):
    """One eccentric case checks response invariants independently of counts."""
    module = runpy.run_path(str(Path(__file__).with_name("rc35-sway-transfer.py")))
    app, core = module["APP"], module["CORE"]
    model, native = app["read_model"](run, "detail")
    cases = app["uniform_cases"]("detail", model, native)
    cases.extend(app["additional_cases"](read(extra), "detail", model, native))
    data, length = read(app_file), read(length_file)

    def bind(d, g):
        return module["bind"]("detail", HASHES["detail"], cases, g, d)

    targets, loads = bind(data, length)
    reject(lambda: bind(dict(data, rows=data["rows"][:-1]), length))
    reject(lambda: bind(dict(data, rows=data["rows"]+[data["rows"][0]]), length))
    reject(lambda: bind(data, dict(length, sourceHash="0"*64)))
    reject(lambda: bind(data, dict(length, kAccepted=True)))
    reject(lambda: bind(dict(data, designTransferAllowed=True), length))
    bad = [dict(length["additional"][0], factors={"D": 2.})]+length["additional"][1:]
    reject(lambda: bind(data, dict(length, additional=bad)))
    cmp = core["Comparison"]()
    pc = module["critical_loads"](model, length, cmp)
    case, off, m, *_ = next(x for x in cases if x[0]["id"] == "MAX-EX-P" and x[1] == -.05)
    ref, basis = targets[case["id"], off], loads[case["id"], off]
    r, _ = core["solve"](m, case, "detail", 8, 8, cmp)
    first, sway = r["first"], r["sway"]

    def multipliers(t=ref, f=basis):
        return module["magnifiers"](first, pc, t, f, cmp)

    factors = multipliers()
    rows = ref["stories"]
    reject(lambda: multipliers(dict(ref, stories=rows+rows[:1])))
    reject(lambda: multipliers(dict(ref, stories=[dict(rows[0], deltaS=1.)]+rows[1:])))
    reject(lambda: multipliers(f=dict(basis, byColumn=dict(basis["byColumn"], C100=0))))
    reject(lambda: multipliers(f=dict(basis, delta8=[1.]*6)))
    reject(lambda: module["forces"](m, sway, {k: .99 for k in factors}))

    def solve(mu):
        return module["compatibility"](m, sway, mu, cmp)

    dv, base, floors, _ = solve(factors)

    def compare(candidate):
        module["compare_transfer"](candidate, first, dv, base, floors, cmp)

    compare(ref)
    reject(lambda: compare(dict(ref, change={})))
    reject(lambda: compare(dict(ref, base=[0.]*6)))
    reject(lambda: compare(dict(ref, extra=[dict(t, reference="N101") for t in ref["extra"]])))
    for field, name in (("end", "C100"), ("change", "BX12")):
        vec = ref[field][name][:]
        i = max(range(len(vec)), key=lambda j: abs(vec[j]))
        vec[i] *= -1
        wrong = {**ref[field], name: vec}
        reject(lambda: compare({**ref, field: wrong}))

    identity = dict.fromkeys(factors, 1.)
    dv, base, floors, u = solve(identity)
    need(all(max(map(abs, v)) == 0. for v in [*dv.values(), *u.values(), base]) and
         all(f[k] == 0. for f in floors for k in ("fx", "fy", "rz")), "unit multiplier")
    a, b = {(1, "X"): 1.02}, {(2, "Y"): 1.03}
    results = [solve(identity | increments) for increments in (a, b, a | b)]
    for i in (0, 3):
        x, y, z = (r[i] for r in results)
        for k in z:
            cmp.vector("superposition", z[k], [v+w for v, w in zip(x[k], y[k])], i == 3)

    def work(increments, u):
        _, force = module["forces"](m, sway, identity | increments)
        return math.fsum(x*y for k in force for x, y in zip(force[k], u[k]))

    ua, ub = results[0][3], results[1][3]
    need(work(a, ua) > 0 and work(b, ub) > 0, "compliance")
    near(work(a, ub), work(b, ua), 1e-16)
    print("Checked transfer signs, reaction references, zero increment, superposition and reciprocity.")


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder", type=Path, required=True)
    parser.add_argument("--additional", type=Path, required=True)
    parser.add_argument("--compact", type=Path)
    parser.add_argument("--uniform", action="store_true", help="all four frames at 8 elements only")
    parser.add_argument("--stations", action="store_true", help="also check all 39 members")
    parser.add_argument("--engine", type=Path, help="directory containing the detail-book.json")
    parser.add_argument("--transfer", nargs=2, type=Path, metavar=("DETAIL_APP", "DETAIL_LENGTH"),
                        help="also test the 54-DOF solve with the detail input and --engine")
    args = parser.parse_args()
    if args.transfer:
        need(args.engine is not None, "--transfer requires --engine")
        test_transfer(args.engine, args.additional, *args.transfer)
    if args.engine:
        test_engine(args.engine)
    additional = unique([(key(t), t["factors"]) for t in read(args.additional)])
    studies = {t: check(args.folder, t, additional, args.uniform)
               for t in HASHES if args.uniform or t != "R35"}
    summary = dict(version="rc35-sway-comparison-v1", solver="OpenSees 3.8.0", models=studies,
                   additionalSha256=digest(args.additional), combinationsPerModel=100,
                   storeyDirectionsPerModel=600, columnEndsPerModel=7200, definedPerModel=264,
                   undefinedPerModel=336, zeroShearWithInducedDriftPerModel=120,
                   adaptiveCasesPerModel=0 if args.uniform else 34,
                   meshDecisionChanges=None if args.uniform else 0, designTransferAllowed=False,
                   methodReviewRequired=True, engineeringQualification="NOT_ESTABLISHED")
    if args.stations:
        for trial, outcome in studies.items():
            outcome["allMembers"] = station_comparison(args.folder, trial, summary["additionalSha256"])
        print(f"Checked {7800*len(studies):,} whole-member axes, station types, maxima and ends.")
    if args.compact:
        with args.compact.open("x", encoding="utf-8", newline="\n") as f:
            json.dump(summary, f, allow_nan=False, indent=2)
            f.write("\n")
    n = len(studies)
    print(f"Checked {n} frames, {n*100} combinations, {n*7200} column ends and",
          n*summary["adaptiveCasesPerModel"], "repeated adaptive solutions.")


if __name__ == "__main__":
    cli()
