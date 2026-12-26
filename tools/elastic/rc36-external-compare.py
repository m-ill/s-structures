"""Validate the published RC36 sensitivity comparison without solver imports."""

import hashlib
import json
import math
from pathlib import Path
import runpy

W = runpy.run_path(str(Path(__file__).with_name("rc36-external-weight.py")))
V, need, near = W["V"], W["need"], W["near"]
IDENTITIES = {
    "lumped": "eebfb71af77a0b8de68618f15b93c74d69b1eb0bac0f6f043030e2c86838b141",
    "distributed": "49c6319f5d22d64f673b54728aeae7f64c6f1caead9f344fd3f33f6ea68111f5",
}


def inputs(books, trial_sha):
    expected, nominal, geometry = set(), set(), {}
    extra = json.loads(W["EXTRA"].read_bytes())
    for trial in V["scope"](trial_sha):
        model = V["model_from_book"](books, trial, trial_sha)
        geometry[trial] = V["faces"](model)
        seismic = {r["id"] for r in model["loadCases"] if r["type"] == "seismic"}
        for cid, case in V["originals"](model).items():
            key = W["tag"](trial, cid, 0.0)
            expected.add(key)
            nominal.add(key)
            if trial != "detail" and seismic.intersection(case["factors"]):
                expected.update(W["tag"](trial, cid, o) for o in (-0.05, 0.05))
        if trial != "detail":
            expected.update(W["tag"](trial, r["comboId"], r["offset"]) for r in extra)
    need(len(expected) == (100 if trial_sha else 118), "case inventory")
    return expected, nominal, geometry


def ledger(rows, expected, geometry):
    need(all(k in expected and k.startswith(t + "|") for t, k, *_ in rows), "invalid combo or offset")
    return V["read_csv"](V["serialize"](rows), geometry, mixed=True)


def limits(rows, nominal):
    all_cases = V["summary"]([tuple(r) for r in rows])
    centered = V["summary"]([tuple(r) for r in rows if r[1] in nominal])
    return dict(extended=all_cases, original18=centered)


def max_state_diff(a, b, first, last):
    result = {}
    for key, case in a.items():
        sources = case[first], b[key][last]
        for attr, units, count in (
            ("supports", ["supportKN"] * 3 + ["supportKNm"] * 3, 6),
            ("displacements", ["jointM"] * 3 + ["jointRad"] * 3, 24),
            ("columns", ["firstKNm"] * 4 + ["secondKNm"] * 4 + ["meanPKN", "bottomPKN", "topPKN"], 18),
        ):
            x, y = (state[attr] for state in sources)
            need(len(x) == count and x.keys() == y.keys(), "action inventory")
            for k in x:
                for u, v, name in zip(x[k], y[k], units, strict=True):
                    near(result, name, u - v, 1e6)
    return result


def flags(cases, state, factor):
    result = set()
    for key, case in cases.items():
        for column, row in case[state]["columns"].items():
            need(
                len(row) == 11
                and row[9] >= row[8] >= row[10] > 0
                and abs(row[9] + row[10] - 2 * row[8]) < 1e-9,
                "invalid column profile",
            )
            for j, (a, b) in enumerate(zip(row[:4], row[4:8])):
                if abs(b) - factor * abs(a) > 1e-9 * (1 + max(abs(a), abs(b))):
                    axis = W["AXES"][j // 2]
                    zero = case["shears"][column[1]][axis] == 0.0
                    result.add((key, column, axis, "ij"[j % 2], zero))
    return result


def lock_tests(left, right, trial):
    required = {W["tag"](trial, cid, 0.0) for cid in W["LOCK_CASES"]}
    need(left.keys() == right.keys() == required, "restraint probe cases")
    result = {}
    for key in sorted(required):
        need(len(left[key]) == 2, "restraint orders")
        for a, b in zip(left[key], right[key], strict=True):
            need(
                len(a["reactions"]) == 3 and a["myI"].keys() == b["myI"].keys() and len(a["myI"]) == 18,
                "restraint inventory",
            )
            for x, y in zip(a["reactions"], b["reactions"], strict=True):
                for unit, u, v in zip(("forceKN", "torqueKNm"), x, y, strict=True):
                    near(result, unit, u - v)
            for c, value in a["myI"].items():
                near(result, "myIKNm", value - b["myI"][c])
    return result


def ratios(cases, state):
    maximum = None
    near_zero = 0
    for key, case in cases.items():
        for member, row in case[state]["columns"].items():
            for j, (a, b) in enumerate(zip(row[:4], row[4:8])):
                # Every pair is still tested by flags(). Ratios are omitted
                # only when the denominator is within its numeric tolerance.
                if abs(a) <= 1e-9 * (1 + max(abs(a), abs(b))):
                    near_zero += 1
                    continue
                ratio = abs(b / a)
                if maximum is None or ratio > maximum["ratio"]:
                    maximum = dict(
                        ratio=ratio,
                        case=key,
                        member=member,
                        axis=W["AXES"][j // 2],
                        end="ij"[j % 2],
                        firstKNm=a,
                        secondKNm=b,
                    )
    return dict(maximum=maximum, numericalZeroFirst=near_zero)


def cases_summary(model_cases, state):
    tables = {}
    for trial in sorted({k.split("|")[0] for k in model_cases}):
        cases = {k: v for k, v in model_cases.items() if k.startswith(trial + "|")}
        five, limit = [flags(cases, state, r) for r in (1.05, 1.4)]
        tables[trial] = dict(
            combinations=len(cases),
            columnEndChecks=len(cases) * 72,
            aboveFive=len(five),
            zeroShearAboveFive=sum(t[-1] for t in five),
            aboveForty=len(limit),
            fiveEvents=sorted(five),
            ratios=ratios(cases, state),
        )
    return tables


def witness(key, field):
    return dict(
        trial=key[0],
        case=key[1],
        member=key[2],
        kind=key[3],
        index=key[4],
        area=key[5],
        startM=field[0],
        endM=field[1],
        widthMM=1000 * (field[1] - field[0]),
    )


def validate_probes(test):
    """A disabled geometric option is a negative control, not a pass."""
    for label, enabled in (("geometricOn", True), ("geometricOff", False)):
        block = test[label]
        need(set(block) == {"Linear", "PDelta"}, "missing transformation")
        for item in block.values():
            theory = item["secondM" if enabled else "firstM"]
            measured = item["uxM"]
            need(
                item["secondM"] > item["firstM"] > 0.0
                and abs(measured - theory) < 3e-10
                and abs(abs(measured - theory) - item["errorM"]) < 1e-15,
                "cantilever deflection",
            )
            need(
                abs(item["momentKNm"] - 72.0 - (5000.0 * measured if enabled else 0.0)) < 1e-7,
                "cantilever equilibrium",
            )
    errors = test["errorsM_1_4_8_16_32"]
    need(
        len(errors) == 5 and all(x > y for x, y in zip(errors, errors[1:])) and 0 <= errors[-1] < 2e-11,
        "cantilever refinement",
    )


def validate_residuals(data, required):
    residuals = data["residuals"]
    need(
        required <= residuals.keys()
        and all(type(x) in (int, float) and 0 <= x < 1e-6 for x in residuals.values()),
        "unresolved equilibrium residual",
    )


def compare_runs(books, ops_path, sci_path, trial_sha):
    expected, nominal, geometry = inputs(books, trial_sha)
    raw = [path.read_bytes() for path in (ops_path, sci_path)]
    unique = V["adjacent"]("rc31-book.py")["unique"]
    op, sci = [json.loads(data, object_pairs_hook=unique) for data in raw]
    need(
        op["solver"] == "3.8.0" and op["trialSHA256"] == sci["trialSHA256"] == trial_sha,
        "unexpected solver or model",
    )
    need(op["cases"].keys() == sci["cases"].keys() == expected, "missing or unknown strength case")
    validate_probes(op["test"])
    validate_residuals(
        op,
        {
            "forceKN",
            "momentKNm",
            "baseForceKN",
            "baseMomentKNm",
            "storeyShearKN",
            "profileKN",
            "storeyTorqueKNm",
            "linearSupportsKN",
            "weightFirstMomentKNm",
        },
    )
    validate_residuals(sci, {"axialIterationKN", "ivpMomentKNm", "jointEquilibrium", "sineReference"})
    grids = tuple(map(str, W["grids"](trial_sha)))
    need(
        set(op["intervals"]) == {"lumped", *grids} and set(sci["intervals"]) == {"lumped", "distributed"},
        "mesh inventory",
    )
    for key, case in op["cases"].items():
        for level in ("1", "2", "3"):
            for axis in W["AXES"]:
                u, v = [d["cases"][key]["shears"][level][axis] for d in (op, sci)]
                need((u == 0.0) == (v == 0.0) and abs(u - v) < 1e-9, "storey shear discrepancy")

    tables = {label: ledger(rows, expected, geometry) for label, rows in sci["intervals"].items()}
    trial = V["scope"](trial_sha)[-1]
    for label, table in tables.items():
        known = {
            "R35": IDENTITIES[label],
            "R36": "ea88b772616f09b026a990d2040f61a0300fede8772f81fc67c67fc4f4bac9b6",
            "R36S": "908d647990c8850786d41ffd75b8f8d0c2ea789d65d9b3e9555a7ff5f4bd5a72",
        }[trial]
        need(V["key_hash"](table) == known, "changed reference intervals")
    checks = {}
    previous = previous_boundary = math.inf
    tolerances = {"lumped": 2e-5, "8": 4e-5, "16": 1e-5, "32": 3e-6, "64": 3e-6}
    for label in ("lumped", *grids):
        limit = tolerances[label]
        name = "lumped" if label == "lumped" else "distributed"
        mesh = ledger(op["intervals"][label], expected, geometry)
        bound = V["boundary_errors"](mesh, tables[name])
        worst = max(v["maxErrorM"] for t in bound.values() for v in t.values())
        # Report every coarse failure. R36S needs an extra refinement at
        # the unchanged 32-cell target. Never adopt a coarser comparison.
        if label in ("lumped", grids[-1]) or trial != "R36S":
            need(worst <= limit, f"boundary mismatch {label} {worst:g} m")
        diffs = max_state_diff(op["cases"], sci["cases"], label, name)
        for factor in (1.05, 1.4):
            need(
                flags(op["cases"], label, factor) == flags(sci["cases"], name, factor),
                f"column event mismatch at {factor}",
            )
        need(
            diffs["firstKNm"] < 1e-7
            and diffs["jointM"] < 1e-8
            and diffs["jointRad"] < 1e-8
            and max(diffs.values()) < (1e-6 if label == "lumped" else 2e-4),
            "solver discrepancy",
        )
        if name == "distributed":
            need(diffs["secondKNm"] < previous * 0.4, "insufficient mesh convergence")
            need(worst < previous_boundary, "insufficient boundary convergence")
            previous = diffs["secondKNm"]
            previous_boundary = worst
        checks[label] = dict(
            intervals=len(mesh),
            boundary=bound,
            actions=diffs,
            boundaryToleranceM=limit,
            withinBoundaryTolerance=worst <= limit,
        )

    lock = lock_tests(op["locked"], sci["locked"], trial)
    example = W["tag"](trial, "MAX-EX-N", 0.0)
    free = sci["cases"][example]["lumped"]["columns"]
    held = sci["locked"][example]
    change = max_state_diff(sci["cases"], sci["cases"], "lumped", "distributed")
    a, b = tables["lumped"], tables["distributed"]
    common = set(a) & set(b)
    drift = V["compare"]({k: a[k] for k in sorted(common)}, {k: b[k] for k in common}, 10.0)
    gained = [witness(k, b[k]) for k in sorted(set(b) - set(a))]
    lost = [witness(k, a[k]) for k in sorted(set(a) - set(b))]
    return dict(
        trialSHA256=trial_sha,
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        fileSHA256=[hashlib.sha256(data).hexdigest() for data in raw],
        solverVersions=dict(OpenSees=op["solver"], SciPy=sci["solver"]),
        counts={k: limits(rows, nominal) for k, rows in sci["intervals"].items()},
        endEvents={k: cases_summary(sci["cases"], k) for k in tables},
        maxSolverDifferences=checks,
        failedCoarseMeshes=[k for k, r in checks.items() if not r["withinBoundaryTolerance"]],
        profileChange=dict(actions=change, commonBoundaries=drift, newIntervals=gained, lostIntervals=lost),
        restraintProbe=dict(
            maxSolverDifferences=lock,
            case=example,
            floorReactionsYZ=[r["reactions"] for r in held],
            freeAndHeldMyIKNm={
                k: [free[k][0], free[k][4], *(r["myI"][k] for r in held)] for k in ("C111", "C301")
            },
        ),
        residuals=dict(OpenSees=op["residuals"], SciPy=sci["residuals"]),
        cantilever=op["test"],
    )
