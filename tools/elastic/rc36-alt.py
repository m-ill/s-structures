"""Independent checks of small, hash-pinned RC36 comparison frames.

Units kN, m, kN.m. Run each solver separately and then --check. The
public reference and each trial use distinct labels, books and outputs.
"""

import argparse
from collections import defaultdict
import hashlib
import json
import math
from pathlib import Path
import runpy

W = runpy.run_path(str(Path(__file__).with_name("rc36-external-weight.py")))
V = W["V"]
need, adjacent = V["need"], V["adjacent"]
BOOK = adjacent("rc31-book.py")
STUDIES = {
    "R35": V["REFERENCES"]["R35"][1],
    "ALT3": "97e971820fb77abcfdd53932bbf32fe1a5ac570f7d136d713e7ada91964ac843",
    "ALT2": "8597cabd02d3028ab0009aac6ce47176570927d5bd2d61a5fa2f5f74c48d6814",
    "ALT715": "9d77e962ea5bdd666deb88b06c6c67c3c969dfd92ea7f6241d2773064193c3e9",
}
# Regression keys refer to component and resultant intervals, not coordinates.
# The latter are validated independently by overlap and both boundary errors.
IDENTITIES = {
    "ALT3": {
        "direct": "bf8f07d31adcb38dd33aba3ed885cbe3c5053b0101ac00819c57c9451cdbf3b2",
        "sway": "7303c0c63e6fd78f5d2d3b5b7dc6b6723fad79ab522dbe38f9eecfe77bc8359c",
    },
    "R35": {
        "direct": "65f23e2078daaf92bde1f9c6c2e92d1960011fa50915d66f2a9c102ab0241f72",
        "sway": "88017bf0f3eff02d79141ad61c8fb83eff72348465b601e5c316e9a57dc91cf9",
    },
    "ALT715": {
        "direct": "68cbddc0bf6b53de9b267652da65466ec17e6e1e13ff86e47d70684767dc339e",
        "sway": "e4f2d4cabc0f4e6fbd0c6f63259b16423835cf377f2b7293d2a64cb1a41bf72e",
    },
    "ALT2": {
        "direct": "8a275800d24d28b4f960a5a15b590731ae7312f6708522a2f13875c813b944de",
        "sway": "762e8f7f6c6574b1639f2e934e4d4c0e19c8a5966d88277a4c3fcea8fddc7970",
    },
}
EXTRA_SHA = "06c938ef337389b75997104e55a555f239abc48408a1f17a7176a362d77b169d"
SOLVERS = {"opensees": "3.8.0", "scipy": "1.17.0"}
SCHEMA = "rc36-alternative-v1"
METHODS = ("direct", "sway")
AXES = ("My", "Mz")


def roof_height(trial):
    return 0.12 if trial in ("C39", "C40") else 0.06


def model_from(folder, trial):
    version = "rc35-column-study-v1" if trial == "R35" else "rc34-column-study-v1"
    model = BOOK["book_model"](folder / "test-book.json", {"sourceHash": STUDIES[trial]}, version)
    V["originals"](model)
    V["faces"](model)
    W["column_weights"](model, roof_head=roof_height(trial))
    return model


def key(cid, off):
    need(cid and "|" not in cid and off in (0, 0.05, -0.05), "unexpected case")
    return f"{cid}|{round(100 * off)}"


def critical(model, alignment):
    """Directional face lengths, including nonuniform beams within one floor."""
    xyz = {r["id"]: tuple(r[j] for j in "xyz") for r in model["nodes"]}
    fixed = {r["id"] for r in model["nodes"] if r.get("support") == "fixed"}
    materials = {s["id"] + "@" + str(s["version"]): s for s in model["materials"]}
    sections = {s["id"] + "@" + str(s["version"]): s["params"] for s in model["sections"] if "params" in s}
    length, depth, gross, attached = {}, {}, {}, defaultdict(list)
    for member in model["members"]:
        k, i, j = (member[t] for t in ("id", "n1", "n2"))
        p = sections[member["secId"]]
        E = materials[member["matId"]]["elastic"]["E"] * 1000
        length[k] = math.dist(xyz[i], xyz[j])
        depth[k] = p["H"] / 1000
        gross[k] = E * (p["B"] / 1000) * depth[k] ** 3 / 12
        attached[i].append(k)
        attached[j].append(k)

    def joint(node, axis):
        if node in fixed:
            return 0.0, 0.0
        beams = [k for k in attached[node] if k.startswith("B" + axis)]
        cols = [k for k in attached[node] if k.startswith("C")]
        need(len({depth[k] for k in beams}) == 1 and cols, "ambiguous beam face")
        beam = math.fsum(0.35 * gross[k] / length[k] for k in beams)
        column = math.fsum(0.7 * gross[k] / length[k] for k in cols)
        return column / beam, depth[beams[0]] / 2

    total = defaultdict(list)
    for member in model["members"]:
        k = member["id"]
        if k.startswith("C"):
            for axis in ("X", "Y"):
                a, lower = joint(member["n1"], axis)
                b, upper = joint(member["n2"], axis)
                lu = length[k] - lower - upper
                factor = alignment(a, b)
                need(lu > 0 and factor >= 1, "invalid alignment length")
                total[int(k[1]), axis].append(0.4 * gross[k] * (math.pi / (factor * lu)) ** 2)
    need(len(total) == 6 and all(len(v) == 6 for v in total.values()), "critical load coverage")
    return {k: math.fsum(v) for k, v in total.items()}


def phase(a, b):
    lo, hi = 0.0, math.pi
    for _ in range(64):
        q = (lo + hi) / 2
        if q + math.atan(a * q / 6) + math.atan(b * q / 6) > math.pi:
            hi = q
        else:
            lo = q
    return math.pi / hi


def multipliers(pc, first):
    sums = {j: math.fsum(v[0] for k, v in first.items() if k.startswith(f"C{j}")) for j in (1, 2, 3)}
    need(all(0 < sums[j] < 0.75 * v for (j, _), v in pc.items()), "invalid amplification denominator")
    return {k: 1 / (1 - sums[k[0]] / (0.75 * v)) for k, v in pc.items()}


def supports(model, forces, dead, *, trial=None):
    """Include the base halves of the column nodal weights in the reaction."""
    weights = W["column_weights"](model, roof_head=roof_height(trial))
    out = {}
    for m in model["members"]:
        k = m["id"]
        if k.startswith("C1"):
            v = forces[k]
            out[m["n1"]] = list(map(float, (v[1], v[2], v[0] + dead * weights[k] / 2, v[4], v[5], v[3])))
    need(len(out) == 6, "base coverage")
    return out


def state(model, dead, first, direct, sway, *, trial=None):
    result = {}
    for mode, actions in (("first", first), ("direct", direct), ("sway", sway)):
        result[mode] = dict(
            ends={k: W["actions"](v, v) for k, v in actions.items()},
            supports=supports(model, actions, dead, trial=trial),
        )
    return result


def opensees(folder, trial, model, out, observe=None):
    transfer = adjacent("rc35-sway-transfer.py")
    app, op, core = (transfer[k] for k in ("APP", "OP", "CORE"))
    ops = op["ops"]
    need(ops.version() == SOLVERS["opensees"], "OpenSees version")
    source, native = app["read_model"](folder, trial, STUDIES[trial])
    need(source == model, "model changed")
    cases = app["uniform_cases"](trial, model, native)
    cases += app["additional_cases"](app["read"](W["EXTRA"]), trial, model, native)
    pc = critical(model, phase)
    geometry = V["faces"](model)
    cmp = core["Comparison"]()
    for case, off, shifted, *_ in cases:
        cid = key(case["id"], off)
        first = op["solve"](shifted, case, 8, False, mixed_beams=True)
        locked, _ = core["lock_floors"](shifted, first, 8, cmp)
        second = op["solve"](shifted, case, 8, True, mixed_beams=True)
        for order, values in enumerate((first, second)):
            for tag, residual in app["SHIFT"]["equilibrium"](shifted, case, values, bool(order)).items():
                cmp.near("equilibrium" + tag, residual, 0.0)
        one, two = [
            {k: rows[0][:6] + rows[-1][6:] for k, rows in r["segments"].items()} for r in (first, second)
        ]
        released = {
            "segments": {
                k: [
                    [u - v for u, v in zip(x, y, strict=True)]
                    for x, y in zip(rows, locked["segments"][k], strict=True)
                ]
                for k, rows in first["segments"].items()
            }
        }
        change, *_ = transfer["compatibility"](shifted, released, multipliers(pc, one), cmp)
        amplified = {k: [x + y for x, y in zip(one[k], v, strict=True)] for k, v in change.items()}
        if observe is not None:
            observe(cid, one, two, amplified)
        record = state(model, case["factors"]["D"], one, two, amplified, trial=trial)
        for mode, values in (("first", first), ("direct", second)):
            for base, f in values["supports"].items():
                cmp.vector("base" + mode, f, record[mode]["supports"][base])
        need(cid not in out["cases"], "duplicate combination")
        out["cases"][cid] = record
        out["direct"].extend(V["opensees_fields"](op, trial, cid, geometry, first, second, mixed=True))
        # The prescribed-increment path has no column P-delta curvature.
        # Its exact field follows from physical ends and the original UDL.
        base, alt = [dict(first, segments={k: [v] for k, v in field.items()}) for field in (one, amplified)]
        out["sway"].extend(V["opensees_fields"](op, trial, cid, geometry, base, alt, mixed=True))
    out["residuals"] = dict(cmp.errors)
    ops.wipe()


def scipy(folder, trial, model, out, observe=None):
    import numpy as np
    import scipy as package
    from scipy.linalg import cho_factor, cho_solve

    need(package.__version__ == SOLVERS["scipy"], "SciPy version")
    lib = adjacent("rc35-length.py")
    response = lib["RESPONSE"]
    frame = lib["F"]["Frame"](model)
    frame.cases.update(lib["extra_cases"](frame.cases))
    geometry = V["faces"](model)
    pc = critical(model, lib["alignment"])
    rows = V["column_rows"](lib, frame, model, trial)
    system = lib["Continuous"](frame, rows)
    # Hold prescribed horizontal displacements and rotations about Z.
    # Assemble the 54 free physical DOFs from local element matrices.
    free = np.array([frame.idx[n][j] for n in frame.idx if n not in frame.fixed for j in (2, 3, 4)])
    need(len(free) == 54, "free coordinate inventory")
    normal, transfer = np.zeros((144, 144)), np.zeros((144, 144))
    for k, (ids, K, R, *_) in frame.data.items():
        block = np.ix_(ids, ids)
        normal[block] += R.T @ K @ R
        if k in frame.columns:
            axial = np.zeros_like(K)
            axial[[0, 6]] = K[[0, 6]]
            K = axial
        transfer[block] += R.T @ K @ R
    nfactor, tfactor = [cho_factor(m[np.ix_(free, free)]) for m in (normal, transfer)]
    metrics = out["residuals"]
    for cid, off, p, _, first, u, _, udl in lib["load_states"](frame, rows):
        tag = key(cid, off)
        direct, waves, _, _, err, equilibrium = response["direct"](frame, system, p, u, first)
        W["near"](metrics, "axialIterationKN", err, 1e-9)
        W["near"](metrics, "jointEquilibrium", equilibrium, 1e-7)
        ms = u.copy()
        ms[free] -= cho_solve(nfactor, (normal @ ms)[free])
        W["near"](metrics, "release", np.max(np.abs((normal @ ms)[free])), 1e-7)
        factors = multipliers(pc, first)
        change, imposed = {}, np.zeros(144)
        for k in frame.columns:
            ids, K, R, L, *_ = frame.data[k]
            end = K @ R @ ms[ids]
            v = change[k] = np.zeros(12)
            for a, j in (("X", 5), ("Y", 4)):
                v[[j, j + 6]] = (factors[int(k[1]), a] - 1) * end[[j, j + 6]]
            v[1], v[2] = (v[5] + v[11]) / L, -(v[4] + v[10]) / L
            v[7:9] = -v[1:3]
            imposed[ids] += R.T @ v
        du = np.zeros(144)
        du[free] = cho_solve(tfactor, -imposed[free])
        W["near"](metrics, "compatibility", np.max(np.abs((transfer @ du + imposed)[free])), 1e-7)
        amplified = {}
        for k, (ids, K, R, *_) in frame.data.items():
            v = K @ R @ du[ids]
            if k in frame.columns:
                change[k][[0, 6]] = v[[0, 6]]
                v = change[k]
            amplified[k] = first[k] + v
        need(tag not in out["cases"], "duplicate combination")
        if observe is not None:
            observe(tag, first, direct, amplified)
        out["cases"][tag] = state(model, frame.cases[cid]["factors"]["D"], first, direct, amplified, trial=trial)
        for k in frame.members:
            L = frame.data[k][3]
            a = response["fields"](first[k], L, udl[k], 0.0)
            for mode, actions, wave in (("direct", direct, waves[k]), ("sway", amplified, 0.0)):
                b = response["fields"](actions[k], L, udl[k], wave)
                intervals = [
                    [(lo * L, hi * L) for lo, hi, *_ in response["intervals"](x, y)] for x, y in zip(a, b)
                ]
                vector = V["vector_zones"](V["continuum"](a, 0.0), V["continuum"](b, wave))
                intervals.append([(lo * L, hi * L) for lo, hi in vector])
                out[mode].extend(V["rows"](trial, tag, k, geometry, intervals, mixed=True))


def sha(data):
    return hashlib.sha256(data).hexdigest()


def required(model):
    seismic = {r["id"] for r in model["loadCases"] if r["type"] == "seismic"}
    base = V["originals"](model)
    nominal = {key(cid, 0) for cid in base}
    extended = nominal | {
        key(cid, off)
        for cid, case in base.items()
        if seismic.intersection(case["factors"])
        for off in (-0.05, 0.05)
    }
    raw = W["EXTRA"].read_bytes()
    need(sha(raw) == EXTRA_SHA, "changed supplementary combinations")
    additional = json.loads(raw, object_pairs_hook=BOOK["unique"])
    extended.update(key(c["comboId"], c["offset"]) for c in additional)
    need(len(extended) == 100 and len(nominal) == 18, "expected strength combinations")
    return nominal, extended


def finite(x):
    return type(x) in (int, float) and math.isfinite(x)


def read_data(target, trial, solver, cases):
    raw = (target / (solver + ".json")).read_bytes()
    d = json.loads(raw, object_pairs_hook=BOOK["unique"])
    need(
        d["trial"] == trial
        and d["sourceHash"] == STUDIES[trial]
        and d["schema"] == SCHEMA
        and d["solver"] == SOLVERS[solver],
        "trial, schema or solver mismatch",
    )
    need(d["cases"].keys() == cases, "incomplete case set")
    required_metrics = (
        {"equilibriumforceKN", "equilibriummomentKNm", "freeJointResidual", "basedirectKNm"}
        if solver == "opensees"
        else {"axialIterationKN", "compatibility", "jointEquilibrium", "release"}
    )
    need(
        required_metrics <= d["residuals"].keys()
        and all(finite(x) and 0 <= x < 1e-6 for x in d["residuals"].values()),
        "solver residual",
    )
    return d, sha(raw)


def ledger(d, model, trial, mode):
    rows = d[mode]
    need(
        all(
            r[0] == trial and r[1] in d["cases"] and type(r[4]) is int and finite(r[5]) and finite(r[6])
            for r in rows
        ),
        "invalid interval",
    )
    return V["read_csv"](V["serialize"](rows), {trial: V["faces"](model)}, mixed=True)


def differences(a, b, model, *, same):
    members = {m["id"] for m in model["members"]}
    bases = {n["id"] for n in model["nodes"] if n.get("support") == "fixed"}
    metrics = {}
    for cid, case in a["cases"].items():
        for mode in ("first", *METHODS):
            limit = (1e-6 if mode == "direct" else 1e-7) if same else 1e6
            for attr, names, units in (
                ("ends", members, ["endKNm"] * 4),
                ("supports", bases, ["supportKN"] * 3 + ["supportKNm"] * 3),
            ):
                lhs, rhs = case[mode][attr], b["cases"][cid][mode][attr]
                need(lhs.keys() == rhs.keys() == names, "member or base inventory")
                for k in names:
                    for x, y, unit in zip(lhs[k], rhs[k], units, strict=True):
                        need(finite(x) and finite(y), "invalid end or reaction")
                        W["near"](metrics.setdefault(mode, {}), unit, x - y, limit)
    return metrics


def flags(case, mode, factor):
    keys = []
    for k, first in case["first"]["ends"].items():
        if factor == 1.05 and not k.startswith("C"):
            continue
        for j, (a, b) in enumerate(zip(first, case[mode]["ends"][k], strict=True)):
            if abs(b) - factor * abs(a) > 1e-9 * (1 + max(abs(a), abs(b))):
                keys.append(f"{k}|{AXES[j // 2]}|{'ij'[j % 2]}")
    return keys


def events(d, mode, factor):
    return {cid + "|" + k for cid, case in d["cases"].items() for k in flags(case, mode, factor)}


def nominal_csv(d, nominal):
    return V["serialize"](
        sorted((t, c.split("|")[0], *rest) for t, c, *rest in d["direct"] if c in nominal)
    )


def restricted(d, mode, nominal, *, component=True, clear=False):
    return {
        f"{c}|{member}"
        for _, c, member, kind, *_, area in d[mode]
        if c in nominal and (kind != "vector") == component and (not clear or "span" in area)
    }


def change(before, after):
    return dict(removed=sorted(before - after), added=sorted(after - before))


def common_locations(base, candidate, mode, group):
    """Require overlap along the same local axis and member centreline."""

    def spans(data):
        table = defaultdict(list)
        for _, cid, member, kind, ix, lo, hi, area in data[mode]:
            if cid in group and kind != "vector":
                table[cid, member].append((kind, lo, hi))
        return table

    a, b = spans(base), spans(candidate)
    return {
        key
        for key in a.keys() & b.keys()
        if any(axis == other and min(y, v) > max(x, u) for axis, x, y in a[key] for other, u, v in b[key])
    }


def envelope(d, mode):
    result = {}
    for base in sorted(next(iter(d["cases"].values()))[mode]["supports"]):
        values = [case[mode]["supports"][base] for case in d["cases"].values()]
        result[base] = [[min(v), max(v)] for v in zip(*values, strict=True)]
    return result


def write_once(path, payload):
    if path.exists():
        need(path.read_bytes() == payload, "archived comparison changed")
    else:
        with path.open("xb") as output:
            output.write(payload)


def compare(target, trial, model):
    nominal, extended = required(model)
    loaded = {solver: read_data(target, trial, solver, extended) for solver in SOLVERS}
    op, sci = [v for v, _ in loaded.values()]
    if trial == "R35":
        ref, old_op = sci, op
    else:
        folder = target.parent / "R35"
        baseline = json.loads((folder / "summary.json").read_bytes(), object_pairs_hook=BOOK["unique"])
        ref, digest = read_data(folder, "R35", "scipy", extended)
        old_op, old_hash = read_data(folder, "R35", "opensees", extended)
        need(baseline["rawSHA256"]["opensees"] == old_hash, "R35 OpenSees reference")
        need(
            baseline["trial"] == "R35"
            and baseline["sourceHash"] == STUDIES["R35"]
            and baseline["rawSHA256"]["scipy"] == digest,
            "R35 reference summary",
        )
    result = dict(
        schema=SCHEMA,
        trial=trial,
        sourceHash=STUDIES[trial],
        referenceHash=STUDIES["R35"],
        sourceCasesReclassified=0,
        designTransferAllowed=False,
        solverVersions=SOLVERS,
        rawSHA256={s: digest for s, (_, digest) in loaded.items()},
        maxSolverDifferences=differences(op, sci, model, same=True),
        maxChangesFromR35=differences(ref, sci, model, same=False),
        supportOrder=["FxKN", "FyKN", "FzKN", "MxKNm", "MyKNm", "MzKNm"],
        minMaxReactions={k: envelope(sci, k) for k in ("first", *METHODS)},
    )
    for mode in METHODS:
        a, b = [ledger(d, model, trial, mode) for d in (op, sci)]
        need(V["key_hash"](a) == IDENTITIES[trial][mode], "changed case or interval inventory")
        table = result[mode] = {}
        for label, group in (("original18", nominal), ("extended100", extended)):
            positions = common_locations(ref, sci, mode, group)
            need(positions == common_locations(old_op, op, mode, group), "R35 overlap disagreement")
            print(trial, mode, label, "cases with same-axis overlap against R35", len(positions))
            left, right = [{k: v for k, v in w.items() if k[1] in group} for w in (a, b)]
            limit = (1e-5 if label == "original18" else 2e-5) if mode == "direct" else 1e-7
            bounds = V["compare"](left, right, limit, same_model=True)[trial]
            rows = [tuple(r) for r in sci[mode] if r[1] in group]
            counts = V["summary"](rows)[trial]
            table[label] = dict(
                **counts, maxBounds=bounds, intervals=len(left), intervalIdentity=V["key_hash"](left)
            )
            for name, factor in (("columnFive", 1.05), ("allForty", 1.4)):
                ls, rs = [events(d, mode, factor) for d in (op, sci)]
                need(ls == rs, f"solver disagreement on {mode} {factor}")
                table[label][name] = sum("|".join(x.split("|")[:2]) in group for x in rs)
                if label == "extended100":
                    table[name + "Keys"] = sorted(rs)
            for name, component, clear in (
                ("component", True, False),
                ("clear", True, True),
                ("vector", False, False),
            ):
                old, new = [
                    restricted(d, mode, group, component=component, clear=clear) for d in (ref, sci)
                ]
                delta = change(old, new)
                table[label][name + "Changes"] = (
                    delta if label == "original18" else {k: len(v) for k, v in delta.items()}
                )
        print(
            trial,
            mode,
            [
                (v["memberCases"], v["clearSpanCases"], v["columnFive"], v["allForty"])
                for v in (table["original18"], table["extended100"])
            ],
        )
    csvs = {s: nominal_csv(d, nominal) for s, (d, _) in loaded.items()}
    result["csvSHA256"] = {s: sha(csv) for s, csv in csvs.items()}
    if trial == "R35":
        for solver, payload in csvs.items():
            data = (W["EXTRA"].parents[1] / "rc36" / (solver + ".csv")).read_bytes()
            geometry = {trial: V["faces"](model)}
            subset = b"\n".join(row for row in data.splitlines() if row.startswith((b"trial,", b"R35,")))
            reference, fresh = [V["read_csv"](raw, geometry) for raw in (subset, payload)]
            V["compare"](reference, fresh, 1e-7, same_model=True)
    for solver, payload in csvs.items():
        write_once(target / (solver + ".csv"), payload)
    write_once(
        target / "summary.json",
        (json.dumps(result, indent=2, allow_nan=False, sort_keys=True) + "\n").encode(),
    )


def dump(path, data):
    payload = (
        json.dumps(data, separators=(",", ":"), allow_nan=False, sort_keys=True).encode("ascii") + b"\n"
    )
    with path.open("xb") as f:
        f.write(payload)


def self_test():
    """No solver libraries or Book files needed."""
    need(
        IDENTITIES.keys() == STUDIES.keys() and len(set(STUDIES.values())) == len(STUDIES),
        "distinct study sources",
    )
    need(
        all(
            set(row) == set(METHODS) and all(len(sig) == 64 for sig in row.values())
            for row in IDENTITIES.values()
        ),
        "missing reference interval keys",
    )
    reserved = set(V["STUDIES"].values()) | {V["REFERENCES"]["detail"][1]}
    need(not reserved.intersection(STUDIES.values()), "reused trial hash")
    need(sha(W["EXTRA"].read_bytes()) == EXTRA_SHA, "supplementary case source")
    need(phase(0, 0) == 1 and 1 < phase(1, 1) < phase(3, 4), "alignment test")
    case = dict(
        first={"ends": {"C100": [0.0, 1.0, 1.0, 1.0], "BX10": [0.0, 0.0, 0.0, 0.0]}},
        direct={"ends": {"C100": [1e-12, -1.05, -1.06, -1.4], "BX10": [1e-5, 0.0, 0.0, 0.0]}},
    )
    need(flags(case, "direct", 1.05) == ["C100|Mz|i", "C100|Mz|j"], "column five test")
    need(flags(case, "direct", 1.4) == ["BX10|My|i"], "beam threshold test")
    need(not any(finite(x) for x in (True, None, "1", math.inf, math.nan)), "invalid scalar accepted")

    def interval(axis, start, end):
        return {"direct": [["trial", "case", "C100", axis, 1, start, end, "span"]]}

    origin = interval("My", 0.0, 1.0)
    for item, expected in (
        (interval("My", 0.9, 2.0), True),
        (interval("My", 1.0, 2.0), False),
        (interval("Mz", 0.9, 2.0), False),
        (interval("vector", 0.9, 2.0), False),
    ):
        need(bool(common_locations(origin, item, "direct", {"case"})) == expected, "position control")
    for invalid in (
        lambda: key("bad|0", 0),
        lambda: key("bad", 0.01),
        lambda: multipliers({(1, "X"): 1.0}, {"C100": [1.0]}),
    ):
        try:
            invalid()
        except ValueError:
            continue
        raise AssertionError("invalid input accepted")
    print("Trial binding, moment signs, thresholds, supplementary cases and failure controls passed")


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path)
    parser.add_argument("--trial", choices=STUDIES)
    parser.add_argument("--dir", type=Path)
    op = parser.add_mutually_exclusive_group(required=True)
    op.add_argument("--solve", choices=SOLVERS)
    op.add_argument("--check", action="store_true")
    op.add_argument("--test", action="store_true")
    args = parser.parse_args()
    if args.test:
        need(not any((args.book, args.trial, args.dir)), "use --test alone")
        self_test()
        return
    if not all((args.book, args.trial, args.dir)):
        parser.error("--book, --trial and --dir are required")
    folder, trial = args.book, args.trial
    target = args.dir / trial
    model = model_from(folder, trial)
    if args.solve:
        _, expected = required(model)
        target.mkdir(exist_ok=True, parents=True)
        path = target / (args.solve + ".json")
        need(not path.exists(), "new solver path required")
        out = dict(
            schema=SCHEMA,
            trial=trial,
            sourceHash=STUDIES[trial],
            solver=SOLVERS[args.solve],
            cases={},
            direct=[],
            sway=[],
            residuals={},
        )
        {"opensees": opensees, "scipy": scipy}[args.solve](folder, trial, model, out)
        need(out["cases"].keys() == expected, "case coverage")
        dump(path, out)
        for mode in METHODS:
            print(trial, args.solve, mode, V["summary"](out[mode]))
    else:
        compare(target, trial, model)


if __name__ == "__main__":
    cli()
