"""Compare the three-storey RC35 sway and load splits to OpenSees.

Run from the repository root with OpenSeesPy 3.8.0.0. Use --run DIR
--trial detail --offsets DIR --report NEW.json --summary NEW.json.
The optional --additional JSON replaces the original route with a
separate diagnostic run and never changes the reference combinations.
"""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import runpy
import re

SOLVER = runpy.run_path(str(Path(__file__).with_name("rc35-sway-solve.py")))
TRIAL, OP, SHIFT = (SOLVER[k] for k in ("TRIAL", "OP", "SHIFT"))
need, finite, read = SOLVER["need"], SOLVER["finite"], OP["load"]
VERSION = "rc35-opensees-sway-v1"
TRIALS = ("detail", "S40", "C675")
R35_SHA = "2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59"


def indexed(rows, key):
    d = {key(t): t for t in rows}
    need(len(d) == len(rows), "duplicate comparison key")
    return d


def factors_key(factors):
    return tuple(sorted((k, v) for k, v in factors.items() if v))


def mesh(n):
    need(type(n) is int and n in (4, 6, 8), "invalid mesh")
    return n


def read_model(folder, trial, variant_sha=None):
    book = folder / ("detail-book.json" if trial == "detail" else "test-book.json")
    if trial in TRIALS:
        need(variant_sha is None, "cannot override a published trial hash")
        source = TRIAL["HASHES"][trial]
        model = TRIAL["read_model"](folder, trial)
    elif trial == "R35":
        need(variant_sha in (None, R35_SHA), "cannot override the R35 hash")
        source = R35_SHA
        model = TRIAL["BOOK"]["book_model"](book, {"sourceHash": source}, "rc35-column-study-v1")
    else:
        need(trial not in TRIAL["HASHES"] and re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,39}", trial)
             and isinstance(variant_sha, str) and re.fullmatch(r"[0-9a-f]{64}", variant_sha)
             and variant_sha != R35_SHA and variant_sha not in TRIAL["HASHES"].values(),
             "new trial name and hash required")
        source = variant_sha
        model = TRIAL["BOOK"]["book_model"](book, {"sourceHash": source}, "rc34-column-study-v1")
    native = json.loads(book.read_bytes(), parse_float=TRIAL["BOOK"]["Literal"],
                        object_pairs_hook=OP["unique"])["pages"][0]["model"]
    for case in native["analysisCases"]:
        for key in ("status", "lastRun", "staleReason"):
            case.pop(key, None)
    need(SHIFT["digest"](native) == source, "book source")
    return model, native


def app_cases(folder, offsets, trial, model, native):
    source = TRIAL["HASHES"][trial]
    if trial == "detail":
        full = read(folder/"detail-review.json")
        need(full["sourceHash"] == source and full["selected"] is full["designTransferAllowed"] is False,
             "invalid detail record")
        linear, direct, physical = (full[k] for k in ("linear", "direct", "physical"))
    else:
        linear, direct, physical = (read(folder/(k+".json")) for k in ("linear", "direct", "physical"))
    combos = {r["id"]: r for r in model["loadCombinations"]}
    need(len(combos) == len(physical) == 21 and physical.keys() == combos.keys(), "combination inventory")
    for data in (linear, direct):
        need(data["sourceHash"] == source and data["comboIds"] == list(combos)
             and data["globalMethodQualified"] is data["designTransferAllowed"] is False
             and [r["id"] for r in data["responses"]] == list(combos), "unbound app responses")
    study = indexed(linear["screen"]["stories"], lambda r: (r["comboId"], r["level"], r["axis"]))
    parts = indexed(linear["extra"], lambda r: factors_key(r["factors"]))
    checks = indexed([r for r in direct["rows"] if r["checkId"] == "rc-stability"],
                     lambda r: (r["comboId"], r["entityId"]))
    names = [m["id"] for m in model["members"]]
    need(len(checks) == 21*39 and len(study) == 108 and len(parts) == 11, "response coverage")
    entries = []
    for a, b in zip(linear["responses"], direct["responses"]):
        cid = a["id"]
        case = combos[cid]
        if case["type"] != "strength":
            continue
        ms = []
        for x in (a, b):
            need(x["mesh"]["converged"] is True, "unconverged response")
            ms.append(mesh(x["mesh"]["divisions"]))
        gravity, lateral = [factors_key({k: v for k, v in case["factors"].items()
                                        if (k in SOLVER["GRAVITY"]) == group}) for group in (True, False)]
        subset = dict(first=a)
        if lateral:
            subset.update(gravity=parts[gravity], lateral=parts[lateral])
        raw = physical[cid]
        need(raw["combo"] == case and raw["method"] == "direct", "nominal physical trace")
        ref = dict(raw=raw, split=subset, study=study, rows=[checks[cid, name] for name in names],
                   direct=b["reactions"], linear=a["reactions"])
        entries.append((case, 0, model, *ms, source, ref))

    packet = read(offsets/"offsets.json")
    need(packet["sourceHash"] == source, "offset source")
    expected, available = SHIFT["inventory"](model, packet)
    if trial == "detail":
        _, panel = SHIFT["inventory"](model, full)
    for (cid, offset), (pattern, case) in expected.items():
        r = available[cid, offset]
        m, identity, _ = SHIFT["shifted"](model, native, pattern, offset)
        data = read(offsets/(cid+"-"+identity+".json"))
        need(identity == r["sourceHash"] == data["sourceHash"] and data["comboId"] == cid and
             data["designTransferAllowed"] is False, "offset record")
        if trial == "detail":
            need({**r, "axes": TRIAL["reported_axes"](data["rows"])} == panel[cid, offset],
                 "offset trace inconsistent with detail review")
        raw = data["physical"]
        need(raw["combo"] == case and raw["method"] == "direct", "offset physical trace")
        need(all(v.keys() == {"entityId", "status", "moments"} for v in data["rows"]),
             "offset end schema")
        # The offset exporter places comboId on the packet. It stores
        # only stability records, without repeating the IDs on each row.
        compact = [dict(comboId=cid, checkId="rc-stability", **v) for v in data["rows"]]
        ref = dict(raw=raw, split={}, rows=compact, linear=r["linear"]["reactions"],
                   direct=r["direct"]["reactions"])
        entries.append((case, offset, m, mesh(r["linear"]["mesh"]), mesh(r["direct"]["mesh"]), identity, ref))
    need(len(entries) == 34 and sum(not r[1] for r in entries) == 18, "18 + 16 combinations")
    return entries


def additional_cases(rows, trial, model, native):
    """Additional tuples are outside the reference application comparison."""
    normal, _, shifts = TRIAL["groups"](model)
    base = SHIFT["digest"](native)
    booked = {(c["id"], off) for c, off, _ in normal+shifts}
    factors = {(factors_key(c["factors"]), off) for c, off, _ in normal+shifts}
    allowed = {t["id"] for t in model["loadCases"]}
    entries = []
    need(type(rows) is list and rows, "additional combination array")
    for r in rows:
        need(type(r) is dict and {"comboId", "factors", "offset"} <= r.keys() <=
             {"comboId", "factors", "offset", "linearMesh", "directMesh"}, "additional fields")
        cid, off, f = (r[k] for k in ("comboId", "offset", "factors"))
        need(type(cid) is str and cid.strip() == cid and cid and cid.isprintable() and
             finite(off) and off in (0, -.05, .05), "additional identity")
        need(type(f) is dict and f.keys() <= allowed and all(finite(x) and x >= 0 for x in f.values())
             and f.get("D", 0) > 0, "additional factors")
        f = {k: v for k, v in f.items() if v}
        horizontal = f.keys()-SOLVER["GRAVITY"]
        need(len(horizontal) <= 1 and (not off or (len(horizontal) == 1 and
             horizontal <= set(SHIFT["PATTERNS"]))), "single horizontal pattern")
        pair, signature = (cid, off), (factors_key(f), off)
        need(pair not in booked and signature not in factors, "duplicate combination")
        booked.add(pair)
        factors.add(signature)
        m, identity = model, base
        if off:
            m, identity, _ = SHIFT["shifted"](model, native, next(iter(horizontal)), off)
        case = dict(id=cid, type="strength", factors=f)
        entries.append((case, off, m, mesh(r.get("linearMesh", 8)), mesh(r.get("directMesh", 8)),
                        identity, None))
    return entries


def verify_field(solution, movements, ends, cmp, key):
    need(movements.keys() == solution["displacements"].keys() and ends.keys() == solution["segments"].keys(),
         "mismatched field inventory")
    for name, v in solution["displacements"].items():
        cmp.vector(key, movements[name], v, True)
    for member, rows in solution["segments"].items():
        cmp.vector(key, ends[member]["end"], rows[0][:6]+rows[-1][6:])


def verify_app(case, ref, solutions, stories, columns, cmp):
    """No solver result is used to generate a load or a boundary condition."""
    cid = case["id"]
    physical = ref["raw"]
    verify_field(solutions["direct"], physical["disp"], physical["memberResults"], cmp, "appDirect")
    for order, key in (("linear", "first"), ("direct", "direct")):
        reactions = indexed(ref[order], lambda r: r["node"])
        need(reactions.keys() == solutions[key]["supports"].keys(), "reaction coverage")
        for node, target in solutions[key]["supports"].items():
            values = [reactions[node][u] for u in OP["UNITS"]]
            cmp.vector("appReaction", values, target)
            if order == "direct":
                need(values == [physical["reactions"][node][u] for u in OP["UNITS"]], "physical reactions")
    for group, record in ref["split"].items():
        verify_field(solutions[group], record["displacements"], indexed(record["forces"], lambda a: a["id"]),
                     cmp, "app"+group.title())
    if "study" in ref:
        for s in stories:
            t = ref["study"][cid, s["story"], s["direction"]]
            for key, field in (("Vu", "shear"), ("sumPu", "sumPu"), ("height", "height"),
                               ("delta0", "drift"), ("deltaGravity", "gravityDrift"), ("deltaTotal", "totalDrift")):
                cmp.near("app"+key, s[key], t[field], 1e-6 if key in ("Vu", "sumPu") else 1e-9)
            if s["zeroShear"]:
                need(t["q"] is None, "zero shear assigned a Q")
            else:
                cmp.near("appQ", s["Q"], t["q"], 1e-10)
    fields = indexed(ref["rows"], lambda r: r["entityId"])
    need(fields.keys() == solutions["direct"]["segments"].keys(), "stability inventory")
    for c in columns:
        member = c["memberId"]
        row = fields[member]
        need(row["comboId"] == cid and row["checkId"] == "rc-stability", "wrong end trace")
        axes = indexed(row["moments"], lambda r: r["axis"])
        need(axes.keys() == {"My", "Mz"}, "column axes")
        ends = axes[c["axis"]]["diagnostic"]["ends"]
        need(len(ends) == 2, "member ends")
        for i, r in enumerate(ends):
            need(r["physicalEnd"] is True and r["x"] == i*solutions["direct"]["spans"][member],
                 "physical end identity")
            x, y = r["firstOrder"], r["secondOrder"]
            cmp.near("appFirstEndKNm", c["directBase"]["M"][i], x)
            cmp.near("appSecondEndKNm", c["direct"]["M"][i], y)
            need(c["overFive"][i] == TRIAL["exceeds"](x, y, 1.05)
                 and c["overLimit"][i] == TRIAL["exceeds"](x, y, 1.4)
                 and r["exceeds"] is c["overLimit"][i], "end status")


def uniform_cases(trial, model, native):
    """The same 18+16 reference inputs, fixed eight elements per member."""
    entries = []
    base = SHIFT["digest"](native)
    for c in model["loadCombinations"]:
        if c["type"] != "strength":
            continue
        entries.append((c, 0, model, 8, 8, base, None))
        for name in SHIFT["PATTERNS"]:
            if name in c["factors"]:
                for off in SHIFT["OFFSETS"]:
                    m, identity, _ = SHIFT["shifted"](model, native, name, off)
                    entries.append((c, off, m, 8, 8, identity, None))
    need(len(entries) == 34 and sum(not r[1] for r in entries) == 18, "uniform coverage")
    return entries


def statistics(stories, columns):
    defined = [s for s in stories if not s["zeroShear"]]
    zero = [s for s in stories if s["zeroShear"]]
    need(all(s["Q"] is s["deltaS"] is None for s in zero), "undefined index")
    margins = [abs(c["sway"]["M"][i]-c["lateral"]["M"][i]) for c in columns for i in (0, 1)]
    return dict(stories=len(stories), columnEnds=2*len(columns), Qdefined=len(defined), Qundefined=len(zero),
                Qmax=max((s["Q"] for s in defined), default=None),
                QcenterMax=max((s["Qcenter"] for s in defined), default=None),
                QbottomMax=max((s["Qbottom"] for s in defined), default=None),
                Qabove005=sum(s["Q"] > .05 for s in defined),
                QzeroShearGravityDrift=sum(s["deltaGravity"] > 1e-10 for s in zero),
                QzeroShearLateralDrift=sum(s["delta0"] > 1e-10 for s in zero),
                zeroShearMaxInducedDrift=max((s["delta0"] for s in zero), default=None),
                maxRotationRad=max(abs(s["delta0Rotation"]) for s in stories),
                maxDifferenceKNm=max(margins), differingEnds=sum(v > 1e-6 for v in margins),
                zeroShearOverFive=sum(s["overFive"] for s in zero),
                overFive=sum(s["overFive"] for s in stories), overLimit=sum(s["overLimit"] for s in stories))


def verify(run, trial, offsets=None, additional=None, variant_sha=None):
    need(OP["ops"].version() == "3.8.0", "OpenSees 3.8.0 required")
    need(offsets is None or additional is None, "two input modes")
    need(offsets is None or trial in TRIALS, "new variants support 8-element or additional runs")
    model, native = read_model(run, trial, variant_sha)
    if additional is not None:
        route = "additional"
        cases = additional_cases(read(additional), trial, model, native)
    elif offsets is not None:
        route = "app"
        cases = app_cases(run, offsets, trial, model, native)
    else:
        route = "uniform8"
        cases = uniform_cases(trial, model, native)
    cmp = SOLVER["Comparison"]()
    stories, columns, runs = [], [], []
    for case, off, m, n, d, identity, ref in cases:
        results, release = SOLVER["solve"](m, case, trial, n, d, cmp)
        s, c = SOLVER["collect"](m, case, off, n, d, results, cmp)
        if ref is not None:
            verify_app(case, ref, results, s, c, cmp)
        runs.append(dict(comboId=case["id"], offset=off, sourceHash=identity, factors=case["factors"],
                         linearMesh=n, directMesh=d, release=release))
        stories.extend(s)
        columns.extend(c)
    need(len(stories) == len(cases)*6 and len(columns) == len(cases)*36, "output coverage")
    indexed(stories, lambda s: (s["comboId"], s["offset"], s["story"], s["direction"]))
    indexed(columns, lambda c: (c["comboId"], c["offset"], c["memberId"], c["direction"]))
    for r in (stories, columns):
        need(all(s["linearMesh"] in (4, 6, 8) and s["directMesh"] in (4, 6, 8) for s in r),
             "mesh inventory")
    grouped = {}
    for mode, is_offset in (("centered", False), ("eccentric", True)):
        group = [s for s in stories if bool(s["offset"]) == is_offset]
        if group:
            grouped[mode] = statistics(group, [c for c in columns if bool(c["offset"]) == is_offset])
    summary = dict(combinations=len(runs), stats=grouped, comparisons=dict(cmp.counts),
                   maximumResiduals=dict(cmp.errors), appResponseComparison=(route == "app"),
                   meshes=dict(Counter(f"{r['linearMesh']}/{r['directMesh']}" for r in runs)))
    return dict(version=VERSION, trial=trial, sourceHash=SHIFT["digest"](native), route=route,
                solver="OpenSees "+OP["ops"].version(), designTransferAllowed=False,
                methodReviewRequired=True, engineeringQualification="NOT_ESTABLISHED",
                summary=summary, combinations=runs, stories=stories, columns=columns)


def cli():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--run", type=Path, required=True, help="RC34 run directory or model directory")
    p.add_argument("--trial", required=True, help="detail, S40, C675, R35, or a separately hashed variant")
    p.add_argument("--variant-sha256", help="required for each additional physical variant")
    inputs = p.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--offsets", type=Path, help="RC34 offsets directory for app comparison")
    inputs.add_argument("--uniform8", action="store_true", help="same 18+16 cases at mesh 8")
    inputs.add_argument("--additional", type=Path, help="independent additional combinations")
    p.add_argument("--report", type=Path, required=True)
    p.add_argument("--summary", type=Path)
    args = p.parse_args()
    paths = [f.resolve() for f in (args.report, args.summary) if f]
    need(len(set(paths)) == len(paths) and all(f.parent.is_dir() and not f.exists() for f in paths),
         "use different, new files in an existing directory")
    result = verify(args.run, args.trial, args.offsets, args.additional, args.variant_sha256)
    data = (json.dumps(result, allow_nan=False, separators=(",", ":"))+"\n").encode("utf-8")
    small = {k: v for k, v in result.items() if k not in ("combinations", "stories", "columns")}
    small["reportSha256"] = hashlib.sha256(data).hexdigest()
    with args.report.open("xb") as f:
        f.write(data)
    if args.summary:
        with args.summary.open("x", encoding="utf-8", newline="\n") as f:
            json.dump(small, f, allow_nan=False, indent=2)
            f.write("\n")
    print(result["trial"], result["route"], result["summary"]["combinations"], "combinations")
    for mode, v in result["summary"]["stats"].items():
        print(mode, "defined Q", v["Qdefined"], "undefined Q", v["Qundefined"], "max", v["Qmax"],
              "over 5%", v["overFive"], "over 1.4", v["overLimit"])


if __name__ == "__main__":
    cli()
