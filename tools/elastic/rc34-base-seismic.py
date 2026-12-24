"""Independent OpenSees reaction check of the synthetic RC34 accidental eccentricities.

Use --book detail-book.json --compare detail-review.json --report NEW.json.
A standalone baseSeismic object is also accepted. Requires OpenSeesPy 3.8.0.0.
No gravity and lateral superposition is used to form a second-order reaction.
This comparison cannot approve a foundation or seismic design.
"""

import argparse
from copy import deepcopy
import hashlib
import json
import math
from pathlib import Path
import runpy

ROOT = Path(__file__).resolve().parent
OP = runpy.run_path(str(ROOT / "rc34-opensees.py"))
BOOK = runpy.run_path(str(ROOT / "rc31-book.py"))
need = OP["need"]
UNITS = ("rx", "ry", "rz", "rmx", "rmy", "rmz")
METHODS = ("linear", "direct")
PATTERNS = ("EX", "EX-NEG", "EY", "EY-NEG")
OFFSETS = (-0.05, 0.05)
TOLERANCE = 1e-6


def finite(x):
    return type(x) in (float, int) and math.isfinite(x)


def digest(model):
    return hashlib.sha256(BOOK["canonical"](model).encode("utf-8")).hexdigest()


def read_book(path, source):
    version = "rc34-kds-candidate-v1"
    model = BOOK["book_model"](path, {"sourceHash": source}, version)
    raw = json.loads(path.read_bytes(), parse_float=BOOK["Literal"], object_pairs_hook=OP["unique"])
    literal = raw["pages"][0]["model"]
    for case in literal["analysisCases"]:
        for name in ("status", "lastRun", "staleReason"):
            case.pop(name, None)
    need(digest(literal) == source, "source identity")
    coords = {(v["x"], v["y"], v["z"]) for v in model["nodes"]}
    grid = {(x, y, z) for x in (0, 4.6) for y in (0, 3.4, 6.8) for z in (0, 3.6, 6.6, 9.6)}
    need(
        coords == grid
        and len(model["nodes"]) == 24
        and len(model["loads"]) == 216
        and len({r["id"] for r in model["loads"]}) == 216
        and not model["links"]
        and [r["topZ"] for r in model["stories"]] == [3.6, 6.6, 9.6]
        and all((n.get("support") == "fixed") == (n["z"] == 0) for n in model["nodes"]),
        "restricted three-storey example",
    )
    return model, literal


def shifted(model, literal, pattern, offset):
    """Shift force between opposite exterior grid lines, preserving the resultant."""
    need(pattern in PATTERNS and offset in OFFSETS, "load selection")
    result, identity = deepcopy(model), deepcopy(literal)
    j = "XY".index(pattern[1])
    transverse = "yx"[j]
    arm = (7.2, 5.0)[j] * offset
    sign = "-" if pattern.endswith("NEG") else "+"
    nodes = {r["id"]: r for r in model["nodes"]}
    force = [(i, r) for i, r in enumerate(result["loads"]) if r["case"] == pattern]
    need(
        len(force) == 18
        and all(
            r["type"] == "nodal" and r["dir"] == sign + "xy"[j] and finite(r["P"]) and r["P"] > 0
            for _, r in force
        ),
        "load pattern",
    )
    error = dict(forceKN=0.0, momentKNm=0.0)
    for story in model["stories"]:
        rows = [
            (i, r, nodes[r["node"]][transverse])
            for i, r in force
            if nodes[r["node"]]["z"] == story["topZ"]
        ]
        need(len({r["node"] for _, r, _ in rows}) == 6, "floor coverage")
        lo, hi = min(t for _, _, t in rows), max(t for _, _, t in rows)
        mid = (lo + hi) / 2
        low, high = [[i for i, _, t in rows if t == edge] for edge in (lo, hi)]
        need(len(low) == len(high) > 0 and all(t in (lo, mid, hi) for _, _, t in rows), "grid lines")
        need(abs(math.fsum((t - mid) * r["P"] for _, r, t in rows)) < 1e-10, "noncentral baseline")
        total = math.fsum(r["P"] for _, r, _ in rows)
        delta = arm * total / (hi - lo)
        # Separately reproduce the exact order of JS floating additions
        # for the source hash. New loads are ordinary decimal numbers.
        js_total, denom = 0.0, 0.0
        for _, r, t in rows:
            js_total += r["P"]
            denom += (t - mid) ** 2
        for i, r, t in rows:
            token = r["P"] + arm * js_total * (t - mid) / denom
            raw = identity["loads"][i]
            need(raw["id"] == r["id"] and 1e-5 < token < 1e5, "modified load identity")
            raw["P"] = int(token) if token.is_integer() else token
            r["P"] += delta / len(high) if i in high else -delta / len(low) if i in low else 0.0
            need(r["P"] > 0 and abs(r["P"] - token) < 1e-12, "eccentric load distribution")
        error["forceKN"] = max(error["forceKN"], abs(math.fsum(r["P"] for _, r, _ in rows) - total))
        eccentric = math.fsum((t - mid) * r["P"] for _, r, t in rows)
        error["momentKNm"] = max(error["momentKNm"], abs(eccentric - total * arm))
    need(max(error.values()) < 1e-9, "eccentric equilibrium")
    return result, digest(identity), error


def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def equilibrium(model, case, answer, second):
    """Check base reactions against physical loads and deformed member chords."""
    xyz = {n["id"]: [n[x] for x in "xyz"] for n in model["nodes"]}
    elements = {m["id"]: m for m in model["members"]}
    loads = []
    applied = {k: [0.0, 0.0, 0.0] for k in answer["supports"]}
    for r in model["loads"]:
        factor = case["factors"].get(r["case"], 0)
        if not factor:
            continue
        if r["type"] == "nodal":
            point, value = xyz[r["node"]], r["P"]
        else:
            member = elements[r["member"]]
            a, b = xyz[member["n1"]], xyz[member["n2"]]
            point = [(i + j) / 2 for i, j in zip(a, b)]
            value = r["w"] * math.dist(a, b)
        direction = r["dir"]
        i = "xyz".index(direction[1])
        vector = [0.0, 0.0, 0.0]
        vector[i] = value * factor * (1 if direction[0] == "+" else -1)
        loads.append(vector + cross(point, vector))
        if r.get("node") in applied:
            applied[r["node"]][i] += vector[i]
    local = []
    for node, v in answer["supports"].items():
        moment = cross(xyz[node], v)
        loads.append(v[:3] + [v[3 + i] + moment[i] for i in range(3)])
        bottom = [k for k, m in elements.items() if m["n1"] == node]
        need(len(bottom) == 1 and bottom[0].startswith("C"), "support connectivity")
        end = answer["segments"][bottom[0]][0]
        transformed = [end[j] for j in (1, 2, 0, 4, 5, 3)]
        correction = applied[node] + [0.0, 0.0, 0.0]
        local.append([x + y - z for x, y, z in zip(v, correction, transformed)])
    if second:
        # Rigid rotation work of -P*Kg gives -P*(axis cross delta-u).
        for k, m in elements.items():
            a, b = m["n1"], m["n2"]
            axis = [(j - i) / answer["spans"][k] for i, j in zip(xyz[a], xyz[b])]
            u = answer["displacements"]
            chord = [u[b][j] - u[a][j] for j in range(3)]
            P = answer["segments"][k][0][0]
            loads.append([0.0, 0.0, 0.0] + [P * t for t in cross(axis, chord)])
    residual = [math.fsum(axis) for axis in zip(*loads)]
    return dict(
        forceKN=max(map(abs, residual[:3])),
        momentKNm=max(map(abs, residual[3:])),
        columnForceKN=max(abs(t) for v in local for t in v[:3]),
        columnMomentKNm=max(abs(t) for v in local for t in v[3:]),
    )


def inventory(model, packet):
    data = packet.get("baseSeismic", packet)
    if data is not packet:
        need(
            packet["version"] == "rc34-kds-candidate-v1"
            and packet["selected"] is False
            and packet["designTransferAllowed"] is False
            and packet["sourceHash"] == data["sourceHash"],
            "detail review scope",
        )
    need(
        data["designTransferAllowed"] is False and data["methodReviewRequired"] is True,
        "unauthorized qualification",
    )
    combinations = {c["id"]: c for c in model["loadCombinations"]}
    need(len(combinations) == len(model["loadCombinations"]) == 21, "load case inventory")
    expected = {}
    for pattern in PATTERNS:
        sign = "N" if pattern.endswith("-NEG") else "P"
        for level, gravity in [("MAX", {"D": 1.2, "L": 1}), ("MIN", {"D": 0.9})]:
            cid = f"{level}-{pattern[:2]}-{sign}"
            case = combinations[cid]
            need(
                case["type"] == "strength"
                and case["factors"] == {**gravity, pattern: 1}
                and all(finite(v) for v in case["factors"].values()),
                "factored earthquake combination",
            )
            for offset in OFFSETS:
                expected[cid, offset] = (pattern, case)
    locations = {n["id"] for n in model["nodes"] if n.get("support") == "fixed"}
    rows = {}
    for v in data["rows"]:
        k = v["comboId"], v["offset"]
        need(
            k in expected and k not in rows and v["pattern"] == expected[k][0],
            "missing, duplicate or unexpected case",
        )
        for method in METHODS:
            state = v[method]
            need(type(state["mesh"]) is int and state["mesh"] in (4, 6, 8), "unsupported analysis mesh")
            supports = state["reactions"]
            need(
                len(supports) == 6
                and {s["node"] for s in supports} == locations
                and all(
                    s.keys() == {"node", *UNITS} and all(finite(s[t]) for t in UNITS) for s in supports
                ),
                "support or component coverage",
            )
        rows[k] = v
    need(
        rows.keys() == expected.keys() and len(rows) == 16, "sixteen factored eccentric cases required"
    )
    return expected, rows


def compare(test, case, state, second, label):
    div = state["mesh"]
    solution = OP["solve"](test, case, div, second)
    values = {s["node"]: s for s in state["reactions"]}
    need(values.keys() == solution["supports"].keys(), "comparison inventory")
    delta = dict.fromkeys(UNITS, 0.0)
    largest = {}
    signs = dict(positive=0, negative=0, zero=0)
    for name, vector in solution["supports"].items():
        need(len(vector) == 6 and all(map(finite, vector)), "non-finite reference reaction")
        for field, answer in zip(UNITS, vector):
            value = values[name][field]
            diff = abs(answer - value)
            sign = "positive" if answer > 0 else "negative" if answer < 0 else "zero"
            need(
                (value > 0) == (answer > 0) and (value < 0) == (answer < 0),
                f"{label} {name} {field} sign",
            )
            signs[sign] += 1
            need(diff <= TOLERANCE, f"{label} {name} {field} discrepancy {diff}")
            delta[field] = max(delta[field], diff)
            kind = "forceKN" if field in UNITS[:3] else "momentKNm"
            if kind not in largest or diff > largest[kind]["absolute"]:
                largest[kind] = dict(
                    node=name, component=field, absolute=diff, external=answer, reported=value
                )
    balance = equilibrium(test, case, solution, second)
    # Replace only the reactions to check that a collection of tiny
    # individual errors cannot conceal an unbalanced support resultant.
    reported = {k: [r[t] for t in UNITS] for k, r in values.items()}
    saved = equilibrium(test, case, {**solution, "supports": reported}, second)
    need(
        all(finite(v) and v <= TOLERANCE for group in (balance, saved) for v in group.values()),
        "resultant or base-column equilibrium",
    )
    return dict(
        mesh=div,
        iterations=solution["iterations"],
        maxByComponent=delta,
        peak=largest,
        signedMatches=signs,
        equilibrium=balance,
        reportedEquilibrium=saved,
    ), solution["supports"]


def summarize(rows, method):
    values = [r[method] for r in rows]
    maximum = {field: max(r["maxByComponent"][field] for r in values) for field in UNITS}

    def equilibrium_max(field):
        return {key: max(r[field][key] for r in values) for key in values[0][field]}

    def control(kind):
        case = max(rows, key=lambda r: r[method]["peak"][kind]["absolute"])
        return dict(comboId=case["comboId"], offset=case["offset"], **case[method]["peak"][kind])

    return dict(
        solves=len(values),
        supportVectors=6 * len(values),
        compared=36 * len(values),
        signedMatches={
            k: sum(r["signedMatches"][k] for r in values) for k in ("positive", "negative", "zero")
        },
        maxForceDifferenceKN=max(maximum[k] for k in UNITS[:3]),
        maxMomentDifferenceKNm=max(maximum[k] for k in UNITS[3:]),
        maxByComponent=maximum,
        equilibrium=equilibrium_max("equilibrium"),
        reportedEquilibrium=equilibrium_max("reportedEquilibrium"),
        meshCounts={n: sum(r["mesh"] == n for r in values) for n in (4, 6, 8)},
        maxIterations=max(r["iterations"] for r in values),
        control={k: control(k) for k in ("forceKN", "momentKNm")},
    )


def verify(book, packet):
    need(OP["ops"].version() == "3.8.0", "requires OpenSeesPy 3.8.0.0")
    source = packet["sourceHash"]
    model, literal = read_book(book, source)
    original = deepcopy(model)
    expected, targets = inventory(model, packet)
    models, rows = {}, []
    # Every variant is reconstructed from the unmodified base model.
    # No supplied reactions, stiffness matrices or element forces enter a solve.
    for pattern in PATTERNS:
        for offset in OFFSETS:
            models[pattern, offset] = shifted(model, literal, pattern, offset)
    identities = {v[1] for v in models.values()}
    need(len(identities) == 8 and source not in identities, "eccentric input identities")
    for key, (pattern, _) in expected.items():
        need(targets[key]["sourceHash"] == models[pattern, key[1]][1], "eccentric input hash mismatch")
    for key, (pattern, case) in expected.items():
        cid, offset = key
        test, input_hash, error = models[pattern, offset]
        snapshot = deepcopy(test)
        row = dict(
            comboId=cid, pattern=pattern, offset=offset, sourceHash=input_hash, loadResidual=error
        )
        solved = {}
        for method in METHODS:
            label = f"{cid} {offset} {method}"
            row[method], solved[method] = compare(
                test, case, targets[key][method], method == "direct", label
            )
            need(test == snapshot, "solver changed the eccentric model")

        def effect(start):
            return max(
                abs(a[j] - solved["direct"][node][j])
                for node, a in solved["linear"].items()
                for j in range(start, start + 3)
            )

        row["secondOrderChange"] = dict(forceKN=effect(0), momentKNm=effect(3))
        need(
            all(x > TOLERANCE for x in row["secondOrderChange"].values()),
            "inactive second-order response",
        )
        rows.append(row)
    need(model == original and digest(literal) == source, "base model changed")
    methods = {k: summarize(rows, k) for k in METHODS}
    summary = dict(
        combinations=len(rows),
        eccentricModels=len(identities),
        solves=2 * len(rows),
        supportVectors=12 * len(rows),
        compared=72 * len(rows),
        signedMatches={
            k: sum(m["signedMatches"][k] for m in methods.values())
            for k in ("positive", "negative", "zero")
        },
        maxForceDifferenceKN=max(m["maxForceDifferenceKN"] for m in methods.values()),
        maxMomentDifferenceKNm=max(m["maxMomentDifferenceKNm"] for m in methods.values()),
        maxLoadResidual={k: max(r["loadResidual"][k] for r in rows) for k in ("forceKN", "momentKNm")},
        maxSecondOrderChange={
            k: max(r["secondOrderChange"][k] for r in rows) for k in ("forceKN", "momentKNm")
        },
        **methods,
    )
    return dict(
        version="rc34-base-seismic-v1",
        openSees=OP["ops"].version(),
        sourceHash=source,
        designTransferAllowed=False,
        methodReviewRequired=True,
        tolerance=TOLERANCE,
        units={"forces": "kN", "moments": "kN.m", "offset": "fraction of transverse plan dimension"},
        scope="Synthetic eccentric support reactions only. No soil, hazard or foundation qualification.",
        summary=summary,
        rows=rows,
    )


def main(args):
    try:
        report = verify(args.book, OP["load"](args.compare))
        text = json.dumps(report, allow_nan=False, separators=(",", ":"))
        with args.report.open("x", encoding="utf-8", newline="\n") as f:
            print(text, file=f)
        print(json.dumps(report["summary"], allow_nan=False))
    finally:
        OP["ops"].wipe()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path, required=True)
    parser.add_argument("--compare", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    main(parser.parse_args())
