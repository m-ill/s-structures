"""Same-section direct checks for R35, plus J37 direct and sway checks.

Run from the repository root. Use separate processes for the two solvers.
The lightweight CSV represents signed cuts along the member centreline,
with the same x for both orders and both axes. No resistance is inferred.
"""

import argparse
from collections import defaultdict
import csv
import io
import json
import math
from pathlib import Path
import runpy

A = runpy.run_path(str(Path("tools/elastic/rc36-alt.py").resolve()))
V, W, need, finite = (A[name] for name in ("V", "W", "need", "finite"))
TRIAL = "R35"
J37_SHA = "ce54e752da94fd4054965acb05373f8b66d98e44d62cf074b5326d36e8af6b69"
A["STUDIES"]["J37"] = J37_SHA
SOURCE = A["STUDIES"][TRIAL]
SCHEMA = "rc37-r35-direct-v1"
SOLVERS = A["SOLVERS"]
AXES = ("My", "Mz")
ORDERS = ("first", "direct")
HEADER = "combo,member,lengthM,faceIM,faceJM,qKNm,wave,m1yi,m1yj,m1zi,m1zj,m2yi,m2yj,m2zi,m2zj"


def load_book(path):
    need(path.name == "test-book.json", "use the exported test-book.json")
    model = A["model_from"](path.parent, TRIAL)
    nominal, all_cases = A["required"](model)
    return model, V["faces"](model), nominal, all_cases


def record(out, tag, model, factors, first, second, q, waves, knots):
    """Keep member end actions in signed cut convention and all base reactions."""
    need(tag not in out["cases"], "duplicate case")
    item = dict(factors=factors, q=q, wave=waves, knots=knots, faceCuts={})
    for order, actions in zip(ORDERS, (first, second)):
        item[order] = dict(
            ends={m: W["actions"](f, f) for m, f in actions.items()},
            supports=A["supports"](model, actions, factors["D"]),
        )
    out["cases"][tag] = item
    return item


def solve_opensees(folder, model, faces, out):
    app = V["adjacent"]("rc35-sway.py")
    op = app["OP"]
    need(op["ops"].version() == SOLVERS["opensees"], "OpenSees 3.8.0 required")
    verified, native = app["read_model"](folder, TRIAL, SOURCE)
    if TRIAL == "J37":
        transfer = V["adjacent"]("rc35-sway-transfer.py")
        core = transfer["CORE"]
        cmp = core["Comparison"]()
        pc = A["critical"](model, A["phase"])
    need(verified == model, "Book differs")
    cases = app["uniform_cases"](TRIAL, model, native)
    cases.extend(app["additional_cases"](app["read"](W["EXTRA"]), TRIAL, model, native))
    errors = out["residuals"]
    for case, off, shifted, n, d, *_ in cases:
        need(n == d == 8, "mesh")
        tag = A["key"](case["id"], off)
        first = op["solve"](shifted, case, 8, False, mixed_beams=True)
        if TRIAL == "J37":
            locked, _ = core["lock_floors"](shifted, first, 8, cmp)
        second = op["solve"](shifted, case, 8, True, mixed_beams=True)
        need(first["udl"] == second["udl"], "changed load")
        q = {m: -w for m, w in first["udl"].items()}
        knots = {}
        actions = []
        for order, result in zip(ORDERS, (first, second)):
            residual = app["SHIFT"]["equilibrium"](shifted, case, result, order == "direct")
            for key, value in residual.items():
                W["near"](errors, key, value, 1e-6)
            ends = {}
            for m, seq in result["segments"].items():
                length = faces[m][2]
                need(len(seq) == 8 and length == result["spans"][m], "mesh mismatch")
                ends[m] = seq[0][:6] + seq[-1][6:]
                v = W["actions"](seq[0], seq[-1])
                # External cut values at the internal mesh nodes. Check both faces
                # before keeping one. Linear and UDL members reduce to one field.
                left = [W["actions"](seg, seg) for seg in seq]
                for k in range(1, 8):
                    for j in (0, 2):
                        W["near"](errors, "continuityKNm", left[k - 1][j + 1] - left[k][j], 1e-7)
                if order == "direct" and m.startswith("C"):
                    knots[m] = [[r[0], r[2]] for r in left[1:]]
                else:
                    for k, pair in enumerate(left[1:], 1):
                        t = k / 8
                        for j in (0, 2):
                            expected = (1 - t) * v[j] + t * v[j + 1]
                            if j == 2:
                                expected += q[m] * length**2 / 2 * t * (1 - t)
                            W["near"](errors, "reducedFieldKNm", expected - pair[j], 1e-7)
            actions.append(ends)
        item = record(out, tag, model, case["factors"], *actions, q, {}, knots)
        for m, (i, j, _) in faces.items():
            item["faceCuts"][m] = [
                [[op["moment"](r, m, axis, x) for axis in AXES] for r in (first, second)] for x in (i, j)
            ]
        for order, field in zip(ORDERS, (first, second)):
            for base, values in field["supports"].items():
                for old, new in zip(values, item[order]["supports"][base], strict=True):
                    W["near"](errors, "reactions", old - new, 1e-7)
        out["direct"].extend(V["opensees_fields"](op, TRIAL, tag, faces, first, second, mixed=True))
        if TRIAL == "J37":
            one, two = actions
            released = {
                "segments": {
                    m: [
                        [a - b for a, b in zip(v, w, strict=True)]
                        for v, w in zip(rows, locked["segments"][m], strict=True)
                    ]
                    for m, rows in first["segments"].items()
                }
            }
            change, *_ = transfer["compatibility"](shifted, released, A["multipliers"](pc, one), cmp)
            amplified = {m: [a + b for a, b in zip(one[m], v, strict=True)] for m, v in change.items()}
            item["sway"] = A["state"](model, case["factors"]["D"], one, two, amplified)["sway"]
            base, alt = [dict(first, segments={k: [v] for k, v in f.items()}) for f in (one, amplified)]
            out["sway"].extend(V["opensees_fields"](op, TRIAL, tag, faces, base, alt, mixed=True))
    if TRIAL == "J37":
        out["swayResiduals"] = dict(cmp.errors)
    op["ops"].wipe()


def solve_scipy(model, faces, out):
    import scipy

    need(scipy.__version__ == SOLVERS["scipy"], "SciPy 1.17.0 required")
    lib = V["adjacent"]("rc35-length.py")
    response = lib["RESPONSE"]
    frame = lib["F"]["Frame"](model)
    frame.cases.update(lib["extra_cases"](frame.cases))
    rows = V["column_rows"](lib, frame, model, TRIAL)
    system = lib["Continuous"](frame, rows)
    for cid, off, p, _, first, u, _, q in lib["load_states"](frame, rows):
        tag = A["key"](cid, off)
        second, waves, _, _, err, equilibrium = response["direct"](frame, system, p, u, first)
        W["near"](out["residuals"], "axialIterationKN", err, 1e-9)
        W["near"](out["residuals"], "jointEquilibrium", equilibrium, 1e-7)
        item = record(out, tag, model, frame.cases[cid]["factors"], first, second, q, waves, {})
        for m in frame.members:
            length = frame.data[m][3]
            need(length == faces[m][2], "length")
            a = response["fields"](first[m], length, q[m], 0.0)
            b = response["fields"](second[m], length, q[m], waves[m])
            item["faceCuts"][m] = [
                [[f.value(x / length) for f in pair] for pair in (a, b)] for x in faces[m][:2]
            ]
            zones = [
                [(lo * length, hi * length) for lo, hi, *_ in response["intervals"](x, y)]
                for x, y in zip(a, b)
            ]
            vector = V["vector_zones"](V["continuum"](a, 0.0), V["continuum"](b, waves[m]))
            zones.append([(lo * length, hi * length) for lo, hi in vector])
            out["direct"].extend(V["rows"](TRIAL, tag, m, faces, zones, mixed=True))


def solve(args):
    need(
        args.out and not args.out.exists() and args.out.parent.is_dir() and not args.export,
        "supply --out with a new file",
    )
    model, faces, _, expected = load_book(args.book)
    out = dict(
        schema=SCHEMA,
        trial=TRIAL,
        sourceHash=SOURCE,
        additionalSha256=A["EXTRA_SHA"],
        solver=args.solver,
        version=SOLVERS[args.solver],
        cases={},
        direct=[],
        residuals={},
    )
    if TRIAL == "J37":
        out["sway"] = []
    if args.solver == "opensees":
        solve_opensees(args.book.parent, model, faces, out)
    else:
        solve_scipy(model, faces, out)
        if TRIAL == "J37":
            # The independent RC36 sway implementation also solves direct
            # equilibrium. Keep only its verified additional method.
            extra = dict(cases={}, direct=[], sway=[], residuals={})
            A["scipy"](args.book.parent, TRIAL, model, extra)
            need(extra["direct"] == out["direct"], "different direct rerun")
            for cid, d in extra["cases"].items():
                need(all(d[o] == out["cases"][cid][o] for o in ORDERS), "different end actions")
                out["cases"][cid]["sway"] = d["sway"]
            out.update(sway=extra["sway"], swayResiduals=extra["residuals"])
    need(out["cases"].keys() == expected, "case coverage")
    A["dump"](args.out, out)
    print(args.solver, len(expected), V["summary"](out["direct"]), out["residuals"])


def set_trial(name):
    global TRIAL, SOURCE, SCHEMA
    TRIAL = name
    SOURCE = A["STUDIES"][TRIAL]
    SCHEMA = "rc37-j37-direct-sway-v1" if TRIAL == "J37" else "rc37-r35-direct-v1"


def cli():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--trial", choices=("R35", "J37"))
    p.add_argument("--book", type=Path)
    opt = p.add_mutually_exclusive_group(required=True)
    opt.add_argument("--solver", choices=SOLVERS)
    opt.add_argument("--verify", type=Path, metavar="R35_EXPORT")
    opt.add_argument("--test", action="store_true")
    opt.add_argument("--cross", nargs=2, metavar=("R35_DIR", "J37_DIR"), type=Path)
    opt.add_argument("--check", nargs=2, metavar=("OPENSEES", "SCIPY"), type=Path)
    p.add_argument("--out", type=Path)
    p.add_argument("--export", type=Path)
    args = p.parse_args()
    set_trial(args.trial or "R35")
    if args.cross:
        need(
            not any((args.book, args.export, args.trial))
            and args.out
            and not args.out.exists()
            and args.out.parent.is_dir(),
            "--cross uses two input directories and a new --out file",
        )
        cross(args)
    elif args.test:
        need(not any((args.book, args.out, args.export)), "use --test alone")
        test()
    elif not args.book:
        p.error("--book required")
    elif args.solver:
        solve(args)
    elif args.verify:
        need(TRIAL == "R35" and not args.export and not args.out, "--verify replays R35 fields only")
        folder = args.verify
        report = json.loads((folder / "summary.json").read_bytes(), object_pairs_hook=A["BOOK"]["unique"])
        need(
            report["sourceHash"] == SOURCE
            and report["trial"] == TRIAL
            and report["schema"] == SCHEMA
            and report["additionalSha256"] == A["EXTRA_SHA"]
            and report["sourceCasesReclassified"] == 0
            and report["designTransferAllowed"] is False,
            "wrong R35 study",
        )
        payload = (folder / "fields.csv").read_bytes()
        need(
            report["fields"] == dict(file="fields.csv", rows=702, solver="scipy", sha256=A["sha"](payload)),
            "wrong field digest",
        )
        validate_fields(payload, *load_book(args.book)[:3])
        print("Reconstructed 702 R35 fields and matched both archived interval inventories")
    else:
        check(args)


def serialize_fields(data, faces, nominal):
    """Lossless binary64 decimal coordinates for both orders. Local n1 to n2."""
    need(data["solver"] == "scipy", "continuous fields only")
    stream = io.StringIO(newline="")
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(HEADER.split(","))
    for cid in sorted(nominal):
        case = data["cases"][cid]
        need(cid.endswith("|0"), "offset in nominal study")
        for m, (i, j, length) in sorted(faces.items()):
            values = (
                length,
                i,
                j,
                case["q"][m],
                case["wave"][m],
                *case["first"]["ends"][m],
                *case["direct"]["ends"][m],
            )
            writer.writerow((cid[:-2], m, *(format(v, ".17g") for v in values)))
    rows = stream.getvalue().encode("ascii")
    need(rows.count(b"\n") == 703, "field coverage")
    return rows


def reference_subset(data):
    """Canonical R35 direct subset of the RC36 alternative check."""
    cases = {c: {o: v[o] for o in ORDERS} for c, v in data["cases"].items()}
    payload = dict(cases=cases, direct=sorted(data["direct"]))
    return A["sha"](json.dumps(payload, allow_nan=False, sort_keys=True, separators=(",", ":")).encode())


# Exact previous-run digests are diagnostic. Portable acceptance compares
# physical values at fixed locations, independent of last-bit differences.
PREVIOUS = {
    "opensees": "464d2f11fab1504fb6d89264ebec4ab6d1c820243cad25c6114e9d676357aa59",
    "scipy": "8578d0fc7e14bd86620ebf801c01342c89ce3f254d4426edbe69469fee412f20",
}
REFERENCE = {
    "opensees": "ea8d0f3c6041154e120812c17598df8c72537da15fa70ec5165775e1b6b20208",
    "scipy": "e3bbf56b8d02292782ad7f02c12f3698829ef3cb52cf8ff754e0289b6f3cf70c",
}


def rigidity(model):
    sections = {s["id"] + "@" + str(s["version"]): s for s in model["sections"]}
    materials = {r["id"] + "@" + str(r["version"]): r for r in model["materials"]}
    values = set()
    for member in model["members"]:
        if member["id"].startswith("C"):
            p = sections[member["secId"]]["properties"]
            e = materials[member["matId"]]["elastic"]
            need(p["Iy"] == p["Iz"] and p["Ay"] == p["Az"], "non-square column")
            values.add((e["E"] * 1000 * 0.70 * p["Iz"], e["G"] * 1000 * p["Ay"]))
    need(len(values) == 1, "mixed column stiffnesses")
    return values.pop()


def check_case(model, faces, stiffness, state, factors, mesh, errors):
    """Verify gravity loads and reconstruct compression from vertical balance."""
    required = {"factors", "q", "wave", "knots", "faceCuts", *ORDERS}
    if TRIAL == "J37":
        required.add("sway")
    need(state.keys() == required, "case keys")
    need(state["factors"] == factors and all(map(finite, state["factors"].values())), "load factors")
    need(
        state["faceCuts"].keys() == faces.keys()
        and all(
            isinstance(rows, list)
            and len(rows) == 2
            and all(
                isinstance(v, list)
                and len(v) == 2
                and all(isinstance(f, list) and len(f) == 2 and all(map(finite, f)) for f in v)
                for v in rows
            )
            for rows in state["faceCuts"].values()
        ),
        "face cuts",
    )
    columns = {m for m in faces if m.startswith("C")}
    supports = {v["id"] for v in model["nodes"] if v.get("support") == "fixed"}
    need(state["q"].keys() == faces.keys() and all(map(finite, state["q"].values())), "UDL inventory")
    need(
        state["knots"].keys() == (columns if mesh else set())
        and state["wave"].keys() == (set() if mesh else faces.keys()),
        "field inventory",
    )
    nodal, gravity = defaultdict(float), defaultdict(float)
    for load in model["loads"]:
        if load["dir"] == "-z":
            f = factors.get(load["case"], 0.0)
            if load["type"] == "nodal":
                nodal[load["node"]] += f * load["P"]
            else:
                need(load["type"] == "udl", "load")
                gravity[load["member"]] += f * load["w"]
    for m in faces:
        W["near"](errors, "udlKNPerM", state["q"][m] - gravity[m], 1e-11)
        if not mesh:
            w = state["wave"][m]
            need(finite(w) and (0 < w < 0.5 if m in columns else w == 0.0), "invalid wave")
    for order in (*ORDERS, "sway") if TRIAL == "J37" else ORDERS:
        for name, keys, n in (("supports", supports, 6), ("ends", faces.keys(), 4)):
            data = state[order][name]
            need(
                data.keys() == keys
                and all(isinstance(v, list) and len(v) == n and all(map(finite, v)) for v in data.values()),
                "invalid base/end data",
            )
        vertical = nodal.copy()
        for member in model["members"]:
            m = member["id"]
            if m not in columns:
                length = faces[m][2]
                a, b = state[order]["ends"][m][2:]
                v = (b - a) / length
                vertical[member["n1"]] += gravity[m] * length / 2 + v
                vertical[member["n2"]] += gravity[m] * length / 2 - v
        for node, support in state[order]["supports"].items():
            p = support[2] - vertical[node]
            for floor in ("1", "2", "3"):
                suffix = floor + node[2:]
                m = "C" + suffix
                need(0 < p < stiffness[1], "column compression")
                if order == "direct":
                    check_column(state, m, p, faces[m][2], stiffness, mesh, errors)
                p -= vertical["N" + suffix]
            W["near"](errors, "verticalClosureKN", p, 1e-7)


def check_column(state, m, p, length, stiffness, mesh, errors):
    ei, shear = stiffness
    if not mesh:
        wave = length * math.sqrt(p / (ei * (1 - p / shear)))
        W["near"](errors, "waveRad", wave - state["wave"][m], 1e-11)
        return
    knots = state["knots"][m]
    need(len(knots) == 7 and all(len(r) == 2 and all(map(finite, r)) for r in knots), "invalid mesh")
    # Eliminate element chords at constant shear. For the uniform 8-element
    # Timoshenko mesh the cut moments obey M(k-1)+M(k+1)=2*cos(phi)*M(k).
    h = length / 8
    shape = 1 + 12 * ei / (shear * h * h)
    chord = 12 * ei / (h * shape) - p * h / (5 * shape**2)
    rotation = ei / h - p * h / 12
    phi = 2 * math.atan(math.sqrt(p * h * chord / (4 * rotation * (chord - p * h))))
    for j in (0, 1):
        a, b = state["direct"]["ends"][m][2 * j : 2 * j + 2]
        for i, pair in enumerate(knots, 1):
            target = (a * math.sin((8 - i) * phi) + b * math.sin(i * phi)) / math.sin(8 * phi)
            W["near"](errors, "meshRecurrenceKNm", target - pair[j], 1e-7)


def load_run(path, solver, model, faces, nominal, expected):
    raw = path.read_bytes()
    run = json.loads(raw, object_pairs_hook=A["BOOK"]["unique"])
    need(
        run["schema"] == SCHEMA
        and run["trial"] == TRIAL
        and run["solver"] == solver
        and run["version"] == SOLVERS[solver]
        and run["sourceHash"] == SOURCE
        and run["additionalSha256"] == A["EXTRA_SHA"],
        "input identity",
    )
    need(run["cases"].keys() == expected, "load case inventory")
    mesh = solver == "opensees"
    residuals = run["residuals"]
    required = (
        {
            "forceKN",
            "momentKNm",
            "columnForceKN",
            "columnMomentKNm",
            "reactions",
            "continuityKNm",
            "reducedFieldKNm",
        }
        if mesh
        else {"axialIterationKN", "jointEquilibrium"}
    )
    need(
        residuals.keys() == required and all(finite(v) and 0 <= v <= 1e-6 for v in residuals.values()),
        "invalid residual",
    )
    need(
        mesh or (residuals["axialIterationKN"] <= 1e-9 and residuals["jointEquilibrium"] <= 1e-7),
        "solution not converged",
    )
    factors = {cid: case["factors"] for cid, case in V["originals"](model).items()}
    for row in json.loads(W["EXTRA"].read_bytes()):
        old = factors.setdefault(row["comboId"], row["factors"])
        need(old == row["factors"], "inconsistent factors")
    stiffness = rigidity(model)
    checks = {}
    for cid, state in run["cases"].items():
        check_case(model, faces, stiffness, state, factors[cid.split("|")[0]], mesh, checks)
    ledger = A["ledger"](run, model, TRIAL, "direct")
    if TRIAL == "J37":
        errors = run["swayResiduals"]
        required = {"freeJointResidual"} if mesh else {"compatibility", "release"}
        need(
            required <= errors.keys() and all(finite(v) and 0 <= v < 1e-6 for v in errors.values()),
            "sway equilibrium",
        )
        return (
            run,
            ledger,
            dict(
                version=SOLVERS[solver],
                rawSHA256=A["sha"](raw),
                residuals=residuals,
                fieldChecks=checks,
                swayResiduals=errors,
            ),
        )
    need(V["key_hash"](ledger) == A["IDENTITIES"][TRIAL]["direct"], "wrong 100-case intervals")
    subset = archive(solver)
    fresh = A["nominal_csv"](run, nominal)
    anchors = [V["read_csv"](b, {TRIAL: faces}) for b in (subset, fresh)]
    bounds = V["compare"](*anchors, 1e-7, same_model=True)[TRIAL]
    reference = reference_subset(run)
    info = dict(
        version=SOLVERS[solver],
        rawSHA256=A["sha"](raw),
        residuals=residuals,
        fieldChecks=checks,
        rc36SubsetSHA256=REFERENCE[solver],
        nominalSHA256=A["sha"](fresh),
        previous18BoundaryM={k: v["maxErrorM"] for k, v in bounds.items()},
        directSubsetSHA256=reference,
        matchesEarlier100Exactly=reference == PREVIOUS[solver],
    )
    return run, ledger, info


def compare_runs(runs, ledgers, nominal, all_cases, sway=False):
    first, second = runs
    result = {}
    for tag, keys in (("original18", nominal), ("extended100", all_cases)):
        sections = [{k: v for k, v in ledger.items() if k[1] in keys} for ledger in ledgers]
        limit = 1e-7 if sway else (1e-5 if tag == "original18" else 2e-5)
        bounds = V["compare"](*sections, limit, same_model=True)[TRIAL]
        rows = [tuple(r) for r in second["direct"] if r[1] in keys]
        summary = V["summary"](rows)[TRIAL]
        summary.update(
            cases=len(keys),
            identity=V["key_hash"](sections[0]),
            maxBoundaryErrorM={axis: v["maxErrorM"] for axis, v in bounds.items()},
        )
        for name, factor in (("columnFive", 1.05), ("allForty", 1.4)):
            flags = [
                {flag for flag in A["events"](r, "direct", factor) if flag.rsplit("|", 3)[0] in keys}
                for r in runs
            ]
            need(flags[0] == flags[1], f"end flags {name}")
            summary[name] = len(flags[0])
            if tag == "extended100":
                summary[name + "Keys"] = sorted(flags[0])
        result[tag] = summary
    errors = {}
    for cid, case in first["cases"].items():
        for mode in ORDERS:
            fields = errors.setdefault(mode, {})
            for name, units in (("ends", ["endKNm"] * 4), ("supports", ["forceKN"] * 3 + ["momentKNm"] * 3)):
                for m, values in case[mode][name].items():
                    other = second["cases"][cid][mode][name][m]
                    for a, b, unit in zip(values, other, units, strict=True):
                        W["near"](fields, unit, a - b, 1e-8 if mode == "first" else 1e-6)
    result["endAndSupportErrors"] = errors
    return result


def check(args):
    need(
        args.export and not args.out and not args.export.exists() and args.export.parent.is_dir(),
        "--export requires a new directory",
    )
    model, faces, nominal, all_cases = load_book(args.book)
    loaded = [
        load_run(p, s, model, faces, nominal, all_cases)
        for p, s in zip(args.check, ("opensees", "scipy"), strict=True)
    ]
    runs, ledgers, details = zip(*loaded)
    checks = runpy.run_path(str(Path(__file__).with_name("rc37-solver-fields.py")))
    if TRIAL == "J37":
        return trial_output(args, model, faces, nominal, all_cases, runs, ledgers, details, checks)
    results = compare_runs(runs, ledgers, nominal, all_cases)
    fixed = checks["fixed_sections"](runs, faces, nominal)
    original = checks["check_original"](runs, ledgers, faces, nominal)
    expected = {
        (combo, m, side)
        for combo, beams, side in (
            ("K3_D1.2_WY0.5", ("BY200", "BY210"), "i"),
            ("K3_D1.2_WY-NEG0.5", ("BY201", "BY211"), "j"),
        )
        for m in beams
    }
    events = fixed["faceExceedances"]
    need(
        not fixed["endExceedances"]
        and len(events) == 4
        and {(r["combo"], r["member"], r["side"]) for r in events} == expected
        and all(
            not r["original18"] and r["offset"] == 0 and r["exceeded"] == ["Mz", "vector"] for r in events
        ),
        "changed face or end inventory",
    )
    data = serialize_fields(runs[1], faces, nominal)
    validate_fields(data, model, faces, nominal)
    result = dict(
        schema=SCHEMA,
        trial=TRIAL,
        sourceHash=SOURCE,
        additionalSha256=A["EXTRA_SHA"],
        engineeringQualification="NOT_ESTABLISHED",
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        solverRuns=dict(zip(("opensees", "scipy"), details)),
        intervals=results,
        originalSections=original,
        allSections=fixed,
        contact=contacts(runs, model, "direct"),
        cutOrder=["My", "Mz"],
        marginOrder=["My", "Mz", "vector"],
        fields=dict(file="fields.csv", rows=702, sha256=A["sha"](data), solver="scipy"),
    )
    payload = (json.dumps(result, allow_nan=False, sort_keys=True, indent=2) + "\n").encode("ascii")
    args.export.mkdir()
    for name, content in (("fields.csv", data), ("summary.json", payload)):
        with (args.export / name).open("xb") as f:
            f.write(content)
    print("R35 same-section check passed", result["fields"])
    for tag in ("original18", "extended100"):
        print(tag, results[tag])
    print("support-face exceedances", len(events), "physical-end exceedances", len(fixed["endExceedances"]))


def contacts(runs, model, mode):
    contact = V["adjacent"]("rc34-ground-envelope.py")["contact"]
    rho = {
        r["id"] + "@" + str(r["version"]): r["elastic"]["rho"]
        for r in model["materials"]
        if "elastic" in r and "rho" in r["elastic"]
    }
    pads = {r["nodeId"]: r for r in model["designDetails"]["foundations"]}
    need(len(pads) == 6, "foundation inventory")
    outputs = []
    for run in runs:
        table = {}
        for cid, state in run["cases"].items():
            D = state["factors"]["D"]
            for node, values in state[mode]["supports"].items():
                rx, ry, rz, mx, my, _ = values
                f = pads[node]
                width, length, h = f["B"], f["L"], f["thickness"]
                n = rz + rho[f["materialId"]] * 9.80665 * h * width * length * D
                row, *_ = contact(width, length, n, mx - h * ry, my + h * rx)
                table[cid + "|" + node] = row
        need(len(table) == 600, "support coverage")
        outputs.append(table)
    lhs, rhs = outputs
    errors = {}
    for key, v in lhs.items():
        other = rhs[key]
        need(v["partial"] == other["partial"], "support contact disagreement")
        for field, limit in (("trialMinKPa", 1e-6), ("qMaxKPa", 1e-6), ("areaRatio", 1e-7)):
            W["near"](errors, field, v[field] - other[field], limit)
    worst = min(rhs, key=lambda k: rhs[k]["trialMinKPa"])
    partial = sorted(k for k, v in rhs.items() if v["partial"])
    return dict(
        count=len(rhs),
        partial=len(partial),
        partialKeys=partial,
        at=worst,
        minFullKPa=rhs[worst]["trialMinKPa"],
        minAreaRatio=min(v["areaRatio"] for v in rhs.values()),
        maxPressureKPa=max(v["qMaxKPa"] for v in rhs.values()),
        maxForceResidualKN=max(v["forceResidualKN"] for table in outputs for v in table.values()),
        maxMomentResidualKNm=max(v["momentResidualKNm"] for table in outputs for v in table.values()),
        absoluteErrors=errors,
        groundVerified=False,
    )


def amplified(run):
    # The prescribed increase uses no local P-delta curvature. Original beam
    # UDLs and the two physical moments determine every intervening cut.
    cases = {
        cid: dict(v, direct=v["sway"], knots={}, wave={}, faceCuts={}) for cid, v in run["cases"].items()
    }
    return dict(cases=cases, direct=run["sway"])


J37_INTERVALS = {
    "direct": "71edaa914719b72a2f471282a4cdb9bb1b975f7352a2e9fb2b897b33185488e0",
    "sway": "6ef70860658ca9006388c4799f9c193b35a052b154ffb04d800c075f15555606",
}


def trial_output(args, model, faces, nominal, all_cases, runs, ledgers, details, checks):
    result = dict(
        schema=SCHEMA,
        trial=TRIAL,
        sourceHash=SOURCE,
        additionalSha256=A["EXTRA_SHA"],
        engineeringQualification="NOT_ESTABLISHED",
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        solverRuns=dict(zip(("opensees", "scipy"), details)),
        originalFaceOrder=["firstMzKNm", "secondMzKNm", "marginKNm"],
    )
    for method in ("direct", "sway"):
        if method == "direct":
            pair = runs
            tables = ledgers
        else:
            pair = [amplified(r) for r in runs]
            tables = [A["ledger"](r, model, TRIAL, method) for r in runs]
        need(all(V["key_hash"](t) == J37_INTERVALS[method] for t in tables), "changed J37 interval keys")
        counts = compare_runs(pair, tables, nominal, all_cases, sway=method == "sway")
        fixed = checks["fixed_sections"](pair, faces, nominal)
        need(not fixed["endExceedances"] and not fixed["faceExceedances"], "changed J37 end or face flags")
        if method == "sway":
            for key in ("absoluteErrors", "wholeLengthMax"):
                fixed[key] = {
                    k.replace("Direct", "Sway").replace("direct", "sway"): v for k, v in fixed[key].items()
                }
            err = counts["endAndSupportErrors"]
            err["sway"] = err.pop("direct")
        peaks = checks["trial_peaks"](pair, tables, faces)
        need(peaks["recoveredIntervals"] == counts["extended100"]["component"], "component coverage")
        result[method] = dict(
            intervals=counts,
            allSections=fixed,
            peaks=peaks,
            originalFaces=checks["old_faces"](pair, faces),
            contact=contacts(runs, model, method),
        )
        print(
            TRIAL,
            method,
            "cases",
            counts["extended100"]["memberCases"],
            "contact",
            result[method]["contact"]["partial"],
            "peak flags",
            peaks["componentOverAtMax"],
            peaks["vectorOverAtMax"],
            flush=True,
        )
    payload = (json.dumps(result, sort_keys=True, allow_nan=False, indent=2) + "\n").encode("ascii")
    args.export.mkdir()
    with (args.export / "summary.json").open("xb") as f:
        f.write(payload)


def archive(solver):
    path = W["EXTRA"].parents[1] / "rc36" / (solver + ".csv")
    data = b"".join(
        row + b"\n" for row in path.read_bytes().splitlines() if row.startswith((b"trial,", b"R35,"))
    )
    need(A["sha"](data) == REFERENCE[solver], "wrong archived intervals")
    return data


def validate_fields(payload, model, faces, nominal):
    """Reconstruct both component and vector intervals from the public CSV."""
    field = runpy.run_path(str(Path(__file__).with_name("rc37-solver-fields.py")))
    reader = csv.reader(io.StringIO(payload.decode("ascii"), newline=""), strict=True)
    need(
        next(reader) == HEADER.split(",") and b"\r" not in payload and payload.endswith(b"\n"), "field schema"
    )
    keys = [(cid[:-2], m) for cid in sorted(nominal) for m in sorted(faces)]
    factors = {cid: case["factors"] for cid, case in V["originals"](model).items()}
    rebuilt = []

    def curve(pair):
        y, z = pair
        ymax, zmax = [max(abs(f(t)) for t in f.cuts) for f in pair]
        bound = y.w**2 * math.hypot(ymax, zmax) if y.w else 2 * abs(z.q)
        return lambda t: (y(t), z(t), y.slope(t), z.slope(t), bound)

    for row, key in zip(reader, keys, strict=True):
        need(len(row) == 15 and tuple(row[:2]) == key, "field row identity")
        cid, m = key
        values = list(map(float, row[2:]))
        need(
            all(map(finite, values)) and [format(v, ".17g") for v in values] == row[2:], "noncanonical field"
        )
        length, i, j, q, wave = values[:5]
        need((i, j, length) == faces[m], "panel geometry")
        gravity = math.fsum(
            r["w"] * factors[cid].get(r["case"], 0.0)
            for r in model["loads"]
            if r["type"] == "udl" and r["member"] == m
        )
        need(
            abs(gravity - q) < 1e-11 and (0 < wave < 0.5 if m.startswith("C") else wave == 0.0),
            "field loading",
        )
        state = dict(
            q={m: q},
            wave={m: wave},
            knots={},
            first={"ends": {m: values[5:9]}},
            direct={"ends": {m: values[9:]}},
        )
        a, b = field["fields"](state, m, length)
        zones = [
            [(x * length, y * length) for x, y, _ in field["component_intervals"](u, v)] for u, v in zip(a, b)
        ]
        zones.append([(x * length, y * length) for x, y in V["vector_zones"](curve(a), curve(b))])
        rebuilt.extend(V["rows"]("R35", cid, m, faces, zones))
    geometry = {"R35": faces}
    ledger = V["read_csv"](V["serialize"](rebuilt), geometry)
    need(len(ledger) == 1862, "component and vector coverage")
    for engine, limit in (("opensees", 1e-5), ("scipy", 1e-7)):
        V["compare"](V["read_csv"](archive(engine), geometry), ledger, limit, same_model=True)


def test():
    """Small analytic controls. No Book or external solver is needed."""
    f = runpy.run_path(str(Path(__file__).with_name("rc37-solver-fields.py")))

    def beam(x, y):
        case = dict(
            q={"B": 2.0},
            wave={"B": 0.0},
            knots={},
            first={"ends": {"B": [4.0, 4.0, x, x]}},
            direct={"ends": {"B": [4.0, 4.0, y, y]}},
        )
        return f["fields"](case, "B", 1.0)

    a, b = beam(-0.1875, -0.1775)
    need(a[1].zeros == [0.25, 0.75] and len(f["component_intervals"](a[1], b[1])) == 2, "two roots")
    for x in a[1].zeros:
        x1, x2 = [f["value"](p, x) for p in (a, b)]
        need(f["exceeds"](x1[1], x2[1]) and not f["exceeds"](x1[2], x2[2]), "same cut")
    need(not f["exceeds"](1.0, -1.4) and f["exceeds"](1.0, -1.401), "opposite signs")
    need(not f["exceeds"](0.0, 1e-9) and f["exceeds"](0.0, 1.1e-9), "near zero")
    c, d = beam(-0.1875, -0.1875 + 1.0e-7)
    tiny = f["component_intervals"](c[1], d[1])
    need(len(tiny) == 2 and all(0 < hi - lo < 1e-6 for lo, hi, _ in tiny), "thin intervals")
    need(f["maxima"](a, 1, 0.0, 1.0)[1] == [0.0, 1.0], "tied peaks")
    need(f["maxima"](a, 1, 0.25, 0.75)[1] == [0.5], "interior peak")
    print("Same-position, thin-zone, signed, vector and tied-maximum controls passed")


def key_digest(keys):
    data = "".join(f"{cid}|{member}\n" for cid, member in sorted(keys))
    return A["sha"](data.encode("ascii"))


def overlap_at(a, b):
    # The same local component must overlap on a positive physical length.
    candidates = [(min(y, v) - max(x, u), k, (x, y), (u, v)) for k, x, y in a for h, u, v in b if k == h]
    need(candidates, "no common axis at sensitivity check")
    width, axis, start, end = max(candidates)
    return dict(axis=axis, r35M=start, j37M=end, signedOverlapMM=width * 1000)


def mesh_trials(models, keys):
    """Resolve only the disputed cases on additional OpenSees meshes."""
    app = V["adjacent"]("rc35-sway.py")
    op = app["OP"]
    need(op["ops"].version() == SOLVERS["opensees"], "OpenSees version")
    data = defaultdict(dict)
    errors = {}
    for n in (4, 8, 16, 32):
        pairs = defaultdict(list)
        for model in models:
            cases = {A["key"](cid, 0): case for cid, case in V["originals"](model).items()}
            for row in json.loads(W["EXTRA"].read_bytes()):
                if row["offset"] == 0:
                    cases[A["key"](row["comboId"], 0)] = dict(
                        id=row["comboId"], type="strength", factors=row["factors"]
                    )
            for cid in sorted({k[0] for k in keys}):
                need(cid.endswith("|0"), "offset outside the targeted mesh check")
                case = cases[cid]
                first, second = [
                    op["solve"](model, case, n, order, mixed_beams=True) for order in (False, True)
                ]
                for order, field in zip((False, True), (first, second)):
                    for name, residual in app["SHIFT"]["equilibrium"](model, case, field, order).items():
                        W["near"](errors, name, residual, 1e-6)
                for c, m in keys:
                    if c == cid:
                        pairs[c, m].append(
                            [
                                (axis, u, v)
                                for axis in AXES
                                for u, v, *_ in op["stations"](first, second, m, axis)[0]
                            ]
                        )
        for key, both in pairs.items():
            data[key][str(n)] = overlap_at(*both)
    op["ops"].wipe()
    return data, errors


def cross(args):
    """Different structures can lose common overlap within solver tolerance."""
    models = []
    records = []
    inputs = {}
    for label, folder in zip(("R35", "J37"), args.cross):
        set_trial(label)
        model, faces, nominal, full = load_book(folder / "test-book.json")
        models.append(model)
        loaded = [
            load_run(folder / (engine + ".json"), engine, model, faces, nominal, full) for engine in SOLVERS
        ]
        runs, tables, meta = zip(*loaded)
        compare_runs(runs, tables, nominal, full)
        if label == "J37":
            need(V["key_hash"](tables[0]) == J37_INTERVALS["direct"], "wrong trial intervals")
        records.append(runs)
        inputs[label] = dict(sourceHash=SOURCE, rawSHA256={s: v["rawSHA256"] for s, v in zip(SOLVERS, meta)})
    common = {}
    inventory = set()
    for solver, pair in zip(SOLVERS, zip(*records)):
        keys = [{(c, m) for _, c, m, k, *_ in r["direct"] if k != "vector"} for r in pair]
        need(keys[0] == keys[1], "component keys changed between models")
        if common:
            need(inventory == keys[0], "candidate inventory")
        inventory = keys[0]
        common[solver] = A["common_locations"](*pair, "direct", full)
    op, sci = common["opensees"], common["scipy"]
    sensitive = sorted(op ^ sci)
    expected = {
        ("ULS-G2|0", "C301"),
        ("ULS-G2|0", "C311"),
        ("K5_D1.2_EY-NEG_L_S0.2|0", "C300"),
        ("K5_D1.2_EY-NEG_L_S0.2|0", "C310"),
    }
    need(set(sensitive) == expected, "changed intersection sensitivity")
    result = dict(
        schema="rc37-cross-v1",
        inputs=inputs,
        designTransferAllowed=False,
        sourceCasesReclassified=0,
        engineeringQualification="NOT_ESTABLISHED",
    )
    for name, group in (("original18", nominal), ("extended100", full)):
        selected = {k for k in inventory if k[0] in group}
        result[name] = {}
        for field, items in (
            ("component", selected),
            ("opensees", selected & op),
            ("scipy", selected & sci),
            ("bothOverlap", selected & op & sci),
            ("neitherOverlap", selected - (op | sci)),
            ("sensitive", selected & (op ^ sci)),
        ):
            result[name][field] = dict(count=len(items), keySha256=key_digest(items))
    mesh, errors = mesh_trials(models, sensitive)
    result["meshResiduals"] = errors
    result["sensitive"] = []
    for key in sensitive:
        cid, m = key
        values = {}
        for engine, pair in zip(SOLVERS, zip(*records)):
            spans = [
                [
                    (axis, a, b)
                    for _, c, x, axis, _, a, b, _ in d["direct"]
                    if (c, x) == key and axis != "vector"
                ]
                for d in pair
            ]
            values[engine] = overlap_at(*spans)
        refined = mesh[key]
        need(all(v["axis"] == "Mz" for v in [*refined.values(), *values.values()]), "changed sensitive axis")
        for field in ("r35M", "j37M"):
            need(
                all(abs(x - y) <= 1e-9 for x, y in zip(refined["8"][field], values["opensees"][field])),
                "different eight-element intervals",
            )
        target = values["scipy"]["signedOverlapMM"]
        need(target < 0 < values["opensees"]["signedOverlapMM"], "cross sensitivity sign")
        need(
            refined["32"]["signedOverlapMM"] < 0
            and abs(refined["32"]["signedOverlapMM"] - target)
            < abs(refined["8"]["signedOverlapMM"] - target),
            "mesh result unresolved",
        )
        result["sensitive"].append(
            dict(
                key=cid + "|" + m + "|Mz", original18=cid in nominal, scipy=values["scipy"], opensees=refined
            )
        )
    with args.out.open("xb") as f:
        f.write((json.dumps(result, sort_keys=True, allow_nan=False, indent=2) + "\n").encode("ascii"))
    print("R35/J37 intersection-sensitive keys", sensitive)


if __name__ == "__main__":
    cli()
