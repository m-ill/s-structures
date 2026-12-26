"""Optional R36 sensitivity between prescribed eccentricity samples.

Separate hypothetical loads only. The reference 100 combinations are not
changed. Input is a local rc36-external-weight.py run from the same solver.
"""

import argparse
import json
from pathlib import Path
import runpy

W = runpy.run_path(str(Path(__file__).with_name("rc36-external-weight.py")))
V, need = W["V"], W["need"]
EXPECTED = {"R36": (12, 200, 0), "R36S": (10, 140, 72)}


def study(data):
    need(data["trialSHA256"] is not None, "wrong R36 sensitivity input")
    return V["scope"](data["trialSHA256"])[0]


def targets(data, solver):
    """Only first-order superposition is used to locate a zero."""
    cases = data["cases"]
    name = study(data)
    need(("test" in data) == (solver == "opensees") and len(cases) == 100, "wrong R36 sensitivity input")
    out = []
    for key, entry in sorted(cases.items()):
        trial, cid, label = key.split("|")
        need(trial == name and label in ("-5", "0", "5"), "case signature")
        if label != "5":
            continue
        negative = cases[W["tag"](trial, cid, -0.05)]["lumped"]["columns"]
        centered = cases[W["tag"](trial, cid, 0.0)]["lumped"]["columns"]
        need(("EX" in cid) != ("EY" in cid), "earthquake direction")
        width = 7200 if "EX" in cid else 5000
        for c, positive in sorted(entry["lumped"]["columns"].items()):
            for i, (a, b, m) in enumerate(zip(negative[c][:4], positive[:4], centered[c][:4])):
                need(abs(m - (a + b) / 2) < 1e-8, "nonlinear first-order path")
                if a * b >= 0 or min(abs(a), abs(b)) <= 1e-9:
                    continue
                if abs(m) <= 1e-9:
                    # A symmetric centreline is already a reference case.
                    # Keep that zero only once, distinct from shifted probes.
                    out.append((cid, c, i, "center", 0.0, 0.0, m))
                    continue
                root = -0.05 - 0.1 * a / (b - a)
                mm = round(width * root)
                need(0 < abs(mm) < 0.05 * width, "rounded probe coincides with a reference")
                for kind, t in (("zero", root), ("rounded", mm / width)):
                    out.append((cid, c, i, kind, t, t * width, m + 10 * t * (b - a)))
    count, pairs, center = EXPECTED[name]
    need(
        sum(k.endswith("|5") for k in cases) == 20
        and len(out) == 2 * pairs + center
        and sum(r[3] == "center" for r in out) == center
        and len({r[0] for r in out}) == count,
        "R36 zero inventory",
    )
    return out


def open_solver(books, trial):
    app = V["adjacent"]("rc35-sway.py")
    op = app["OP"]
    need(op["ops"].version() == "3.8.0", "OpenSees 3.8.0 required")
    m, n = app["read_model"](books, trial, V["STUDIES"][trial])
    records = app["uniform_cases"](trial, m, n) + app["additional_cases"](
        app["read"](W["EXTRA"]), trial, m, n
    )
    positive = {c["id"]: (c, x) for c, e, x, *_ in records if e == 0.05}

    def solve(cid, t):
        case, other = positive[cid]
        # Interpolate applied forces before solving, keeping all gravity
        # loads intact. The first-order cut checks the signed torque.
        loads = []
        for a, b in zip(m["loads"], other["loads"], strict=True):
            if a != b:
                need(
                    a["case"].startswith("E") and a["dir"] == b["dir"] and a["node"] == b["node"],
                    "shifted load",
                )
                a = dict(a, P=a["P"] + t / 0.05 * (b["P"] - a["P"]))
                need(a["P"] > 0, "invalid shifted force")
            loads.append(a)
        frame = dict(m, loads=loads)
        result = []
        for direct in (False, True):
            state = op["solve"](frame, case, 8, direct, mixed_beams=True)
            residual = app["SHIFT"]["equilibrium"](frame, case, state, direct)
            need(max(residual.values()) < 1e-6, "support equilibrium")
            if not direct:
                for level in (1, 2, 3):
                    app["SOLVER"]["cut"](frame, case, level, state, t, app["SOLVER"]["Comparison"]())
            result.append({k: W["actions"](v[0], v[-1]) for k, v in state["segments"].items()})
        return result

    return solve


def continuous_solver(books, trial):
    lib = V["adjacent"]("rc35-length.py")
    model = V["model_from_book"](books, trial, V["STUDIES"][trial])
    frame = lib["F"]["Frame"](model)
    frame.cases.update(lib["extra_cases"](frame.cases))
    rows = V["column_rows"](lib, frame, model, trial)
    system = lib["Continuous"](frame, rows)

    def solve(cid, t):
        case = frame.cases[cid]
        (pattern,) = [p for p in case["factors"] if p.startswith("E")]
        u0, base, _ = frame.baseline(case)
        delta, extra = lib["offset_forces"](frame, case, pattern, 0.05)
        first = {k: v + t / 0.05 * extra[k] for k, v in base.items()}
        p = lib["np"].array([first[r["member"]][0] for r in rows])
        need(p.min() > 0, "column tension")
        second, *_ = lib["RESPONSE"]["direct"](frame, system, p, u0 + t / 0.05 * delta, first)
        return [{k: W["actions"](v, v) for k, v in field.items()} for field in (first, second)]

    return solve


def run(solver, books, source):
    data = json.loads(source.read_bytes(), object_pairs_hook=V["adjacent"]("rc31-book.py")["unique"])
    work = targets(data, solver)
    solve = (open_solver if solver == "opensees" else continuous_solver)(books, study(data))
    cache, results = {}, []
    for cid, c, i, kind, t, mm, estimate in work:
        if (cid, t) not in cache:
            cache[cid, t] = solve(cid, t)
        x, y = (v[c][i] for v in cache[cid, t])
        need(abs(x - estimate) < 1e-8 and (kind != "zero" or abs(x) < 1e-9), "first order zero")
        results.append(
            dict(
                combo=cid,
                member=c,
                axis=W["AXES"][i // 2],
                end="ij"[i % 2],
                kind=kind,
                fraction=t,
                offsetMM=mm,
                firstKNm=x,
                secondKNm=y,
            )
        )
    return dict(trialSHA256=data["trialSHA256"], solver=solver, probes=results)


def compare(left, right):
    unique_keys = V["adjacent"]("rc31-book.py")["unique"]
    a, b = (json.loads(path.read_bytes(), object_pairs_hook=unique_keys) for path in (left, right))
    count, pairs, center = EXPECTED[study(a)]
    need(
        a["trialSHA256"] == b["trialSHA256"]
        and a["solver"] == "opensees"
        and b["solver"] == "scipy"
        and len(a["probes"]) == 2 * pairs + center,
        "sensitivity input",
    )
    seen, stats = set(), {}
    for x, y in zip(a["probes"], b["probes"], strict=True):

        def key(v):
            return tuple(v[k] for k in ("combo", "member", "axis", "end", "kind"))

        need(key(x) == key(y) and key(x) not in seen, "probe identity")
        seen.add(key(x))
        for r in (x, y):
            arm = 7200 if "EX" in r["combo"] else 5000
            need(
                r["axis"] in W["AXES"]
                and r["end"] in ("i", "j")
                and abs(r["fraction"] * arm - r["offsetMM"]) < 1e-8
                and abs(r["fraction"]) < 0.05
                and (r["kind"] == "center") == (r["fraction"] == 0.0),
                "invalid offset probe",
            )
        W["near"](stats, "offsetMM", x["offsetMM"] - y["offsetMM"], 1e-7)
        for r in ("firstKNm", "secondKNm"):
            W["near"](stats, r, x[r] - y[r], 1e-6)
        for factor in (1.05, 1.4):
            need(over(x, factor) == over(y, factor), "different end signal")
    for data in (a, b):
        roots = {key(r)[:4]: r["offsetMM"] for r in data["probes"] if r["kind"] == "zero"}
        for r in data["probes"]:
            if r["kind"] in ("zero", "center"):
                need(abs(r["firstKNm"]) < 1e-9, "invalid first-order zero")
            else:
                need(
                    r["kind"] == "rounded" and abs(r["offsetMM"] - round(roots[key(r)[:4]])) < 1e-8,
                    "invalid rounded target",
                )
    need(len({r["combo"] for r in a["probes"]}) == count, "probe coverage")
    summary = dict(
        trialSHA256=a["trialSHA256"],
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        changesToReferenceCombinations=0,
        maxSolverDifferences=stats,
    )
    for kind in ("zero", "rounded", "center") if center else ("zero", "rounded"):
        probes = [r for r in b["probes"] if r["kind"] == kind]
        need(len(probes) == (center if kind == "center" else pairs), "probe count")
        summary[kind] = dict(
            endLocations=len(probes),
            overFive=sum(over(r, 1.05) for r in probes),
            overForty=sum(over(r, 1.4) for r in probes),
            maxAbsSecond=max(probes, key=lambda r: abs(r["secondKNm"])),
            closestToCentre=min(probes, key=lambda r: abs(r["fraction"])),
        )
        if kind == "rounded":
            need(min(abs(r["firstKNm"]) for r in probes) > 1e-9, "rounded zero")

            def unique(factor=None):
                return len({(r["combo"], r["offsetMM"]) for r in probes if factor is None or over(r, factor)})

            summary[kind].update(
                distinctLoads=unique(), loadsOverFive=unique(1.05), loadsOverForty=unique(1.4)
            )
    return summary


def over(row, factor):
    a, b = abs(row["firstKNm"]), abs(row["secondKNm"])
    return b - factor * a > 1e-9 * (1 + max(a, b))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="task", required=True)
    for name in ("opensees", "scipy", "compare"):
        q = sub.add_parser(name)
        for field in ("books", "source") if name != "compare" else ("opensees", "scipy"):
            q.add_argument(field, type=Path)
        q.add_argument("target", type=Path)
    args = p.parse_args()
    need(not args.target.exists(), "new output required")
    if args.task == "compare":
        report = compare(args.opensees, args.scipy)
        print(json.dumps(report))
    else:
        report = run(args.task, args.books, args.source)
        print(args.task, len(report["probes"]))
    with args.target.open("x", encoding="ascii") as dst:
        json.dump(report, dst, allow_nan=False, indent=2)
