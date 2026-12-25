"""Recompute continuous first/direct moment checks for all 39 frame members.

OpenSeesPy 3.8.0.0. For the three original frames use --run DIR --trial
detail|S40|C675 --additional FILE --report NEW.json --summary NEW.json.
Further physical trials must supply a distinct name, sealed model hash and
a test-book.json in the chosen directory. Inputs in kN, m and rad.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy

APP = runpy.run_path(str(Path(__file__).with_name("rc35-sway.py")))
OP, SHIFT, TRIAL, need = (APP[k] for k in ("OP", "SHIFT", "TRIAL", "need"))
VERSION = "rc35-opensees-stations-v1"


def scalar(first, second):
    need(math.isfinite(first) and math.isfinite(second), "invalid moment")
    return dict(first=first, second=second, overLimit=TRIAL["exceeds"](first, second, 1.4))


def axis_field(a, b, member, axis):
    span = b["spans"][member]
    need(span == a["spans"][member] and span > 0., "span")
    cuts, peaks = OP["stations"](a, b, member, axis)

    def pair(x):
        return scalar(*(OP["moment"](result, member, axis, x) for result in (a, b)))

    ends = [dict(end=label, **pair(x)) for label, x in (("i", 0.), ("j", span))]
    limits = [dict(sign=sign, **scalar(peaks[i], peaks[i+2])) for i, sign in enumerate((1, -1))]
    intervals = []
    for start, finish, zero, excess, x in cuts:
        need(0 <= start <= x <= finish <= span+1e-12 and excess > 0. and finish > start,
             "invalid exceedance interval")
        point = pair(x)
        need(abs(excess - abs(point["second"]) + 1.4*abs(point["first"])) < 1e-8, "station moment")
        physical = ((start <= 1e-12 and ends[0]["overLimit"]) or
                    (finish >= span-1e-12 and ends[1]["overLimit"]))
        intervals.append(dict(start=start, end=finish, firstZero=zero, physicalEnd=physical, maxExcess=excess,
                              x=x, first=point["first"], second=point["second"]))
    for i, item in enumerate(ends):
        if item["overLimit"]:
            need(any(z["physicalEnd"] and (z["start"] <= 1e-12 if not i else z["end"] >= span-1e-12)
                     for z in intervals), "end interval missing")
            item["actions"] = OP["forces_at"](b, member, i*span)
    return dict(memberId=member, axis=axis, length=span, intervals=intervals, ends=ends, peaks=limits)


def aggregate(rows):
    cases = {(r["comboId"], r["offset"]) for r in rows}
    failed = [r for r in rows if r["intervals"]]
    failures = {(r["comboId"], r["offset"], r["memberId"]) for r in failed}
    zones = [z for r in failed for z in r["intervals"]]
    over = [dict(comboId=r["comboId"], offset=r["offset"], memberId=r["memberId"], axis=r["axis"],
                 end=t["end"], first=t["first"], second=t["second"])
            for r in rows for t in r["ends"] if t["overLimit"]]
    c = sum(t["memberId"].startswith("C") for t in over)
    need(len(rows) == len(cases)*78 and len(rows) == len({(r["comboId"], r["offset"], r["memberId"], r["axis"])
         for r in rows}), "coverage")
    return dict(combinations=len(cases), checked=39*len(cases), cases=len(failures),
                failedColumns=sum(k.startswith("C") for _, _, k in failures),
                failedBeams=sum(k.startswith("B") for _, _, k in failures), axes=len(failed),
                intervals=len(zones), firstZeroIntervals=sum(z["firstZero"] for z in zones),
                physicalIntervals=sum(z["physicalEnd"] for z in zones),
                otherIntervals=sum(not (z["physicalEnd"] or z["firstZero"]) for z in zones),
                signedPeaksOverLimit=sum(p["overLimit"] for r in rows for p in r["peaks"]),
                endsOverLimit=len(over), columnEnds=c, beamEnds=len(over)-c,
                maxExcessKNm=max((z["maxExcess"] for z in zones), default=None),
                maxWidthM=max((z["end"]-z["start"] for z in zones), default=None),
                totalWidthM=math.fsum(z["end"]-z["start"] for z in zones)), over


def solve(run, trial, additional, variant_sha=None):
    need(OP["ops"].version() == "3.8.0", "OpenSees 3.8.0 required")
    model, native = APP["read_model"](run, trial, variant_sha)
    cases = APP["uniform_cases"](trial, model, native)
    cases.extend(APP["additional_cases"](APP["read"](additional), trial, model, native))
    combinations, rows = [], []
    expect = {"strength": 18, "eccentric": 16, "extra": 42, "extraEccentric": 24}
    residuals = {}
    for i, (case, off, m, n, d, identity, _) in enumerate(cases):
        need(n == d == 8, "use eight subdivisions for both orders")
        group = (("strength", "eccentric") if i < 34 else ("extra", "extraEccentric"))[bool(off)]
        key = dict(comboId=case["id"], offset=off, group=group)
        combinations.append(dict(**key, sourceHash=identity, factors=case["factors"]))
        answers = []
        for second in (False, True):
            result = OP["solve"](m, case, n, second, mixed_beams=trial != "detail")
            for field, err in SHIFT["equilibrium"](m, case, result, second).items():
                need(0 <= err <= 1e-6, "residual")
                residuals[field] = max(err, residuals.get(field, 0.))
            answers.append(result)
        for name in sorted(answers[0]["spans"]):
            for axis in ("My", "Mz"):
                rows.append(dict(**key, **axis_field(*answers, name, axis)))
    total, over = aggregate(rows)
    groups = {tag: aggregate([r for r in rows if r["group"] == tag])[0] for tag in expect}
    need(all(groups[x]["combinations"] == n for x, n in expect.items()), "100-case study inventory")
    package = dict(version=VERSION, trial=trial, sourceHash=SHIFT["digest"](native),
                   additionalSha256=hashlib.sha256(additional.read_bytes()).hexdigest(),
                   solver="OpenSees "+OP["ops"].version(), mesh=8, maximumResiduals=residuals,
                   total=total, groups=groups, ends=over, designTransferAllowed=False,
                   methodReviewRequired=True, engineeringQualification="NOT_ESTABLISHED")
    return dict(**package, combinations=combinations, rows=rows)


def cli():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--trial", required=True)
    p.add_argument("--variant-sha256")
    for name in ("run", "additional", "report", "summary"):
        p.add_argument("--"+name, type=Path, required=True)
    args = p.parse_args()
    paths = (args.report.resolve(), args.summary.resolve())
    need(len(set(paths)) == 2 and all(f.parent.is_dir() and not f.exists() for f in paths),
         "use new output paths")
    result = solve(args.run, args.trial, args.additional, args.variant_sha256)
    data = (json.dumps(result, allow_nan=False, separators=(",", ":"))+"\n").encode("utf-8")
    small = {k: v for k, v in result.items() if k not in ("combinations", "rows")}
    small["reportSha256"] = hashlib.sha256(data).hexdigest()
    with args.report.open("xb") as f:
        f.write(data)
    with args.summary.open("x", encoding="utf-8", newline="\n") as f:
        json.dump(small, f, allow_nan=False, indent=2)
        f.write("\n")
    print(result["trial"], result["total"])


if __name__ == "__main__":
    cli()
