"""OpenSees 3.8.0 mesh sensitivity for the two synthetic three-storey examples.

Use --run DIRECTORY --report NEW.json [--workers 1..8] on a full source export.
Solve each physical member with 4, 6, 8, 12, 16 and 24 equal subelements.
Use a separate OpenSees process per worker, never a shared solver in threads.
No solver matrices or analysis actions from S-Structures enter the solve.
"""

import argparse
from concurrent.futures import ProcessPoolExecutor
import json
import math
from pathlib import Path
import runpy

MESHES = (4, 6, 8, 12, 16, 24)
STAGES = ("selected", "detail")
BASE = Path(__file__).resolve().parent
OP = runpy.run_path(str(BASE / "rc34-opensees.py"))
need = OP["need"]


def inputs(folder):
    book = runpy.run_path(str(BASE / "rc31-book.py"))["book_model"]
    packet = OP["load"](folder / "review.json")
    detail = OP["load"](folder / "detail-review.json")
    need(
        packet["version"] == "rc31-elastic-pilot-v2"
        and packet["selected"] == "trial"
        and detail["version"] == "rc34-kds-candidate-v1"
        and detail["selected"] is False
        and packet["designTransferAllowed"] is detail["designTransferAllowed"] is False
        and packet["trial"]["sourceHash"] == detail["baselineHash"]
        and detail["sourceHash"] == detail["direct"]["sourceHash"],
        "source inventory",
    )
    models, expected = {}, {}
    for stage, artifact, direct in [
        ("selected", packet, packet["trial"]),
        ("detail", detail, detail["direct"]),
    ]:
        model = book(folder / (stage + "-book.json"), direct, artifact["version"])
        combinations = [c["id"] for c in model["loadCombinations"] if c["type"] == "strength"]
        need(
            len(combinations) == len(set(combinations)) == 18 and len(model["members"]) == 39,
            "case inventory",
        )
        meshes = {
            r["id"]: r["mesh"]["divisions"]
            for r in direct["responses"]
            if r["id"] in combinations and r["mesh"]["converged"]
        }
        need(
            meshes.keys() == set(combinations) and set(meshes.values()) <= {4, 6, 8},
            "application meshes",
        )
        diagnostics = {}
        for row in direct["rows"]:
            if row["checkId"] != "rc-stability" or row["comboId"] not in combinations:
                continue
            key = row["comboId"], row["entityId"]
            need(key not in diagnostics and row["status"] in ("OK", "NG"), "duplicate member or status")
            diagnostics[key] = row
        need(len(diagnostics) == 702, "application diagnostic coverage")
        models[stage] = model
        expected[stage] = (direct["sourceHash"], meshes, diagnostics, direct["stability"])
    return models, expected


def exceeds(m1, m2):
    return abs(m2) - 1.4 * abs(m1) > 1e-9 * (1 + max(abs(m1), abs(m2)))


def solve_case(model, case, div):
    first = OP["solve"](model, case, div, False)
    second = OP["solve"](model, case, div, True)
    need(first["spans"] == second["spans"] and len(first["spans"]) == 39, "physical member inventory")
    intervals, ends, peaks = {}, [], []
    for k, span in first["spans"].items():
        for run in (first, second):
            elements = run["segments"][k]
            need(
                len(elements) == div
                and all(len(e) == 12 and all(map(math.isfinite, e)) for e in elements),
                "local force coverage",
            )
        for axis in ("My", "Mz"):
            zones, extrema = OP["stations"](first, second, k, axis)
            previous = -1.0
            for i, (left, right, zero, excess, x) in enumerate(zones, 1):
                need(
                    0 <= left <= x <= right <= span + 1e-12
                    and previous <= left < right
                    and excess > 0
                    and all(map(math.isfinite, [left, right, excess, x])),
                    "interval ordering",
                )
                previous = right
                at_end = left == 0 or abs(right - span) < 1e-12
                intervals[k, axis, i] = (left, right, x, right - left, excess, zero, at_end)
            for side, x in (("i", 0.0), ("j", span)):
                p, q = (OP["moment"](run, k, axis, x) for run in (first, second))
                if exceeds(p, q):
                    ends.append((k, axis, side, p, q))
            for i, sign in enumerate((1, -1)):
                if exceeds(extrema[i], extrema[i + 2]):
                    peaks.append((k, axis, sign, extrema[i], extrema[i + 2]))
    return dict(intervals=intervals, ends=ends, peaks=peaks, iterations=second["iterations"])


def task(args):
    stage, model, case = args
    try:
        rows = {n: solve_case(model, case, n) for n in MESHES}
        return stage, case["id"], rows
    finally:
        OP["ops"].wipe()


def reference(data, expected):
    """Verify the existing per-case mesh before comparing uniform meshes."""
    _, meshes, diagnostics, summary = expected
    errors = {"boundaryM": 0.0, "peakM": 0.0, "excessKNm": 0.0}
    for (cid, member), row in diagnostics.items():
        intervals = data[cid]["intervals"]
        observed = {key: v for key, v in intervals.items() if key[0] == member}
        need(
            bool(observed) == (row["status"] == "NG")
            and [x["axis"] for x in row["moments"]] == ["My", "Mz"],
            f"reference member {cid} {member}",
        )
        for axis in row["moments"]:
            for i, v in enumerate(axis["diagnostic"]["intervals"], 1):
                key = member, axis["axis"], i
                need(key in observed, "missing reference interval")
                left, right, x, _, excess, zero, at_end = observed.pop(key)
                need(zero is v["firstZero"] and at_end is v["physicalEnd"], "reference interpretation")
                errors["boundaryM"] = max(
                    errors["boundaryM"], abs(left - v["start"]), abs(right - v["end"])
                )
                errors["peakM"] = max(errors["peakM"], abs(x - v["x"]))
                errors["excessKNm"] = max(errors["excessKNm"], abs(excess - v["maxExcess"]))
        need(not observed, "additional reference interval")
    need(max(errors.values()) <= 1e-6 and data.keys() == meshes.keys(), "reference comparison")
    counts = totals(flatten(data))
    need(
        all(
            counts[key] == summary[key]
            for key in (
                "memberCases",
                "exceedingAxes",
                "intervals",
                "firstZeroIntervals",
                "physicalEndIntervals",
            )
        ),
        "application mesh summary",
    )
    return errors


def flatten(data):
    zones, ends, peaks, iterations = {}, [], [], []
    for cid, case in data.items():
        for key, value in case["intervals"].items():
            zones[(cid, *key)] = value
        ends += [(cid, *row) for row in case["ends"]]
        peaks += [(cid, *row) for row in case["peaks"]]
        iterations.append(case["iterations"])
    axes = {k[:3] for k in zones}
    members = {k[:2] for k in axes}
    return dict(
        zones=zones, members=members, axes=axes, ends=ends, peaks=peaks, iterations=max(iterations)
    )


def describe(key, values):
    cid, member, axis, ordinal = key
    left, right, x, width, excess, zero, at_end = values
    return dict(
        comboId=cid,
        memberId=member,
        axis=axis,
        index=ordinal,
        startM=left,
        endM=right,
        peakM=x,
        widthM=width,
        excessKNm=excess,
        firstZero=zero,
        physicalEnd=at_end,
    )


def totals(view):
    zones = view["zones"]
    members = view["members"]

    def maximum(i):
        if not zones:
            return None
        k = max(zones, key=lambda k: zones[k][i])
        return describe(k, zones[k])

    return dict(
        memberCases=len(members),
        columnCases=sum(k[1].startswith("C") for k in members),
        beamCases=sum(k[1].startswith("B") for k in members),
        exceedingAxes=len(view["axes"]),
        intervals=len(zones),
        firstZeroIntervals=sum(v[5] for v in zones.values()),
        physicalEndIntervals=sum(v[6] for v in zones.values()),
        endExceedances=len(view["ends"]),
        signedPeakExceedances=len(view["peaks"]),
        firstEndFailures=view["ends"][:2],
        firstSignedPeakFailures=view["peaks"][:2],
        totalWidthM=math.fsum(z[3] for z in zones.values()),
        maxWidth=maximum(3),
        maxExcess=maximum(4),
        maxIterations=view["iterations"],
    )


def changed(a, b):
    delta = {}
    for name in ("members", "axes"):
        lost = sorted(a[name] - b[name])
        added = sorted(b[name] - a[name])
        delta[name] = {
            "lost": len(lost),
            "added": len(added),
            "firstLost": lost[:3],
            "firstAdded": added[:3],
        }
    # Sort physical intervals from i to j. Never pair two lists with
    # different cardinalities on one axis by a coincidental ordinal.
    x, y = a["zones"], b["zones"]
    unmatched = {k[:3] for k in x.keys() ^ y.keys()}
    keys = sorted(k for k in x if k[:3] not in unmatched)
    delta["unmatchedAxes"] = len(unmatched)
    delta["firstUnmatchedAxes"] = sorted(unmatched)[:3]
    delta["paired"] = len(keys)
    delta["changedZeroFlags"] = sum(x[k][5] != y[k][5] for k in keys)
    delta["changedEndFlags"] = sum(x[k][6] != y[k][6] for k in keys)
    for label, indices in [
        ("boundaryM", (0, 1)),
        ("peakM", (2,)),
        ("widthM", (3,)),
        ("excessKNm", (4,)),
    ]:
        if not keys:
            delta[label] = None
            continue
        key, i = max(
            ((k, j) for k in keys for j in indices), key=lambda p: abs(y[p[0]][p[1]] - x[p[0]][p[1]])
        )
        v, w = x[key][i], y[key][i]
        delta[label] = dict(
            absolute=abs(w - v),
            before=v,
            after=w,
            comboId=key[0],
            memberId=key[1],
            axis=key[2],
            index=key[3],
        )
        if i < 2:
            delta[label]["side"] = "start" if i == 0 else "end"
    return delta


def case_row(cid, n, current, fine):
    view = flatten({cid: current})
    diff = changed(view, flatten({cid: fine}))
    counts = totals(view)

    def delta(label):
        return diff[label]["absolute"] if diff[label] else None

    return [
        cid,
        n,
        counts["memberCases"],
        counts["columnCases"],
        counts["beamCases"],
        counts["exceedingAxes"],
        counts["intervals"],
        counts["firstZeroIntervals"],
        counts["physicalEndIntervals"],
        counts["endExceedances"],
        counts["signedPeakExceedances"],
        diff["members"]["lost"],
        diff["members"]["added"],
        diff["axes"]["lost"],
        diff["axes"]["added"],
        diff["unmatchedAxes"],
        counts["totalWidthM"],
        counts["maxWidth"]["widthM"] if counts["maxWidth"] else 0.0,
        counts["maxExcess"]["excessKNm"] if counts["maxExcess"] else 0.0,
        delta("boundaryM"),
        delta("peakM"),
        delta("widthM"),
        delta("excessKNm"),
    ]


def stage_report(data, expected):
    digest, meshes, _, _ = expected
    need(
        data.keys() == meshes.keys() and all(tuple(x) == MESHES for x in data.values()),
        "result coverage",
    )
    native = {cid: data[cid][n] for cid, n in meshes.items()}
    errors = reference(native, expected)
    grids = {"application": flatten(native)}
    for n in MESHES:
        grids[str(n)] = flatten({cid: rows[n] for cid, rows in data.items()})
    counts = {n: totals(view) for n, view in grids.items()}
    pairs = [(str(a), str(b)) for a, b in zip(MESHES, MESHES[1:])]
    pairs += [(key, "24") for key in grids if key not in ("16", "24")]
    differences = {a + "to" + b: changed(grids[a], grids[b]) for a, b in pairs}
    baseline = grids["application"]
    same_members = all(v["members"] == baseline["members"] for v in grids.values())
    same_axes = all(v["axes"] == baseline["axes"] for v in grids.values())
    same_zones = all(v["zones"].keys() == baseline["zones"].keys() for v in grids.values())
    same_flags = same_zones and all(
        v["zones"][key][5:] == z[5:] for v in grids.values() for key, z in baseline["zones"].items()
    )
    return dict(
        sourceHash=digest,
        applicationMeshes=meshes,
        applicationMaxDifference=errors,
        memberSetsUnchanged=same_members,
        axisSetsUnchanged=same_axes,
        intervalCountsByAxisUnchanged=same_zones,
        intervalFlagsUnchanged=same_flags,
        allIncludeFirstZero=all(c["intervals"] == c["firstZeroIntervals"] for c in counts.values()),
        allEndsWithinLimit=all(
            c["endExceedances"] == 0 and c["physicalEndIntervals"] == 0 for c in counts.values()
        ),
        allSignedPeaksWithinLimit=all(c["signedPeakExceedances"] == 0 for c in counts.values()),
        totals=counts,
        changes=differences,
        cases=[case_row(cid, n, rows[n], rows[24]) for cid, rows in data.items() for n in MESHES],
    )


def verify(args):
    version = OP["ops"].version()
    need(version == "3.8.0", "requires OpenSeesPy 3.8.0.0")
    models, expected = inputs(args.run)
    work = [
        (key, m, c)
        for key, m in models.items()
        for c in m["loadCombinations"]
        if c["type"] == "strength"
    ]
    output = {key: {} for key in STAGES}
    if args.workers == 1:
        solved = list(map(task, work))
    else:
        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            solved = list(pool.map(task, work))
    for stage, cid, case in solved:
        need(cid not in output[stage], "duplicate result")
        output[stage][cid] = case
    stages = {s: stage_report(output[s], expected[s]) for s in STAGES}
    report = dict(
        version="rc34-refinement-v1",
        openSees=version,
        divisions=MESHES,
        stages=stages,
        independentSolves=len(work) * len(MESHES) * 2,
        coveragePerStageMesh=dict(
            strengthCases=18, memberCases=702, axes=1404, physicalEnds=2808, signedPeaks=2808
        ),
        caseColumns=[
            "comboId",
            "divisions",
            "memberCases",
            "columnCases",
            "beamCases",
            "exceedingAxes",
            "intervals",
            "firstZeroIntervals",
            "physicalEndIntervals",
            "endExceedances",
            "signedPeakExceedances",
            "membersLostTo24",
            "membersAddedTo24",
            "axesLostTo24",
            "axesAddedTo24",
            "unmatchedAxesTo24",
            "totalWidthM",
            "maxWidthM",
            "maxExcessKNm",
            "boundaryDeltaTo24M",
            "peakDeltaTo24M",
            "widthDeltaTo24M",
            "excessDeltaTo24KNm",
        ],
        scope="Uniform mesh sensitivity only. The 24-part result is a comparison mesh, not an exact solution.",
        procedure="OpenSees ElasticTimoshenkoBeam with rigid diaphragms and geometric nonlinearity for second order",
        threshold="abs(M2) - 1.4 abs(M1) > 1e-9 (1 + max(abs(M1), abs(M2))) at the same physical station",
        matching="Case, member, local axis and physical interval order. Unequal interval counts are excluded from paired differences.",
        designTransferAllowed=False,
        methodReviewRequired=True,
    )
    text = json.dumps(report, ensure_ascii=False, allow_nan=False, separators=(",", ":")) + "\n"
    need(len(text.encode("utf-8")) <= 150000, "compact report size")
    with args.report.open("x", encoding="utf-8", newline="\n") as f:
        f.write(text)
    for name, stage in stages.items():
        fields = ("memberCases", "exceedingAxes", "intervals", "firstZeroIntervals", "endExceedances")
        print(name, {n: tuple(t[k] for k in fields) for n, t in stage["totals"].items()})
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--workers", type=int, choices=range(1, 9), default=1)
    verify(parser.parse_args())
