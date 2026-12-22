#!/usr/bin/env python3
"""Independent numeric check of the fixed P21-M frame, using Python 3 only.

Run with a folder containing original-M-DIRECT.json.gz and revised-M-DIRECT.json.gz.
Each file is a normalized analysis payload, with DW first order and Direct results.
The frame has a 5 by 5 grid at 4 m spacing, four 3.2 m storeys, fixed bases,
rigid joints and rigid floors in XY. Every elevated node carries +1 kN along X
and -100 kN along Z. There is no self-weight. Internal units are kN, m and rad.

The independent model uses square 0.4 m sections, E = 205 GPa, G = 79 GPa,
static Timoshenko bending with 5/6 shear area and Saint-Venant torsion.
Direct uses the small-displacement Euler-Bernoulli geometric stiffness with
tension-positive axial force. A full-load fixed point is solved independently
of the recorded load steps. The scope is limited to this numerical fixture.
"""

import gzip
import json
import math
import sys
from pathlib import Path


VERSION = "p21-medium-frame-check-v1"
E, G = 205e6, 79e6
A, AS, I = 0.4**2, 5 / 6 * 0.4**2, 0.4**4 / 12
J = 0.4**4 / 3 * (1 - 192 / math.pi**5 * sum(
    math.tanh(q * math.pi / 2) / q**5 for q in range(1, 1000, 2)))
NODES = {f"N{k}-{i}-{j}": (4 * i, 4 * j, 3.2 * k)
         for k in range(5) for i in range(5) for j in range(5)}
DOF = {name: i * 6 for i, name in enumerate(NODES)}
BASE = {name for name, (_, _, z) in NODES.items() if z == 0}
FREE = 312
REACTION_KEYS = ("rx", "ry", "rz", "rmx", "rmy", "rmz")
LIMITS = {
    "translationM": 1e-13, "rotationRad": 1e-13,
    "freeForceKN": 1e-9, "freeMomentKNm": 1e-9,
    "reactionForceKN": 1e-9, "reactionMomentKNm": 1e-9,
    "endForceKN": 1e-9, "endMomentKNm": 1e-9, "axialForceKN": 1e-9,
    "balanceForceKN": 1e-9, "balanceMomentKNm": 1e-8,
    "amplification": 1e-10, "fixedPointIncrement": 1e-16,
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def finite(value):
    require(type(value) in (int, float) and math.isfinite(value), "Expected a finite number")
    return value


def frame():
    members, transform, load = {}, [[] for _ in range(750)], [0.0] * 750
    for k in range(1, 5):
        floor = 300 + 3 * (k - 1)
        for i in range(5):
            for j in range(5):
                name = f"N{k}-{i}-{j}"
                members["C" + name] = (f"N{k-1}-{i}-{j}", name, 2, 3.2)
                if i < 4:
                    members["X" + name] = (name, f"N{k}-{i+1}-{j}", 0, 4.0)
                if j < 4:
                    members["Y" + name] = (name, f"N{k}-{i}-{j+1}", 1, 4.0)
                # The first 300 unknowns are uz, rx, ry. Each floor has ux, uy,
                # rz at (8, 8). Empty base rows enforce all six restraints.
                b = DOF[name]
                v = (b - 150) // 2
                transform[b:b+6] = [
                    [(floor, 1), (floor+2, 8-4*j)], [(floor+1, 1), (floor+2, 4*i-8)],
                    [(v, 1)], [(v+1, 1)], [(v+2, 1)], [(floor+2, 1)],
                ]
                load[b], load[b+2] = 1, -100
    return members, transform, load


MEMBERS, T, LOAD = frame()


def project(forces):
    reduced = [0.0] * FREE
    for row, value in zip(T, forces):
        for i, weight in row:
            reduced[i] += weight * value
    return reduced


def axial(u):
    return {name: E * A / length * (u[DOF[j]+axis] - u[DOF[i]+axis])
            for name, (i, j, axis, length) in MEMBERS.items()}


def blocks(member, normal):
    """Yield the four uncoupled stiffness blocks in global DOF order."""
    start, end, axis, length = member
    i, j = DOF[start], DOF[end]
    for d, k in ((axis, E*A/length), (axis+3, G*J/length)):
        yield (i+d, j+d), ((k, -k), (-k, k))
    phi = 12*E*I / (G*AS*length**2)
    elastic = E*I / (length**3 * (1+phi))
    geometric = normal / (30*length)
    a = 12*elastic + 36*geometric
    b = length * (6*elastic + 3*geometric)
    c = length**2 * ((4+phi)*elastic + 4*geometric)
    h = length**2 * ((2-phi)*elastic - geometric)
    for plane, s in ((1, b), (2, -b)):
        t = (axis+plane) % 3
        r = 3 + (axis-plane) % 3
        yield (i+t, i+r, j+t, j+r), (
            (a, s, -a, s), (s, c, -s, h), (-a, -s, a, -s), (s, h, -s, c))


def assemble(normals):
    matrix = [[0.0] * FREE for _ in range(FREE)]
    for name, member in MEMBERS.items():
        for indices, block in blocks(member, normals.get(name, 0)):
            for row, values in zip(indices, block):
                for i, wi in T[row]:
                    for col, value in zip(indices, values):
                        for j, wj in T[col]:
                            matrix[i][j] += wi * value * wj
    return matrix


def solve(normals):
    """Symmetric elimination in natural order on T^T K T with positive pivots."""
    matrix, rhs = assemble(normals), project(LOAD)
    for i, row in enumerate(matrix):
        require(finite(row[i]) > 0, f"Nonpositive pivot at {i}")
        tail = [j for j in range(i+1, FREE) if row[j]]
        for j in tail:
            target = matrix[j]
            scale = target[i] / row[i]
            for k in tail:
                target[k] -= scale * row[k]
            rhs[j] -= scale * rhs[i]
    for i in reversed(range(FREE)):
        total = sum(matrix[i][j] * rhs[j] for j in range(i+1, FREE))
        rhs[i] = (rhs[i] - total) / matrix[i][i]
    return [sum(rhs[i] * w for i, w in row) for row in T]


def solve_direct(first):
    previous = first
    for step in range(1, 13):
        current = solve(axial(previous))
        increment = max(abs(finite(a-b)) for a, b in zip(current, previous))
        if increment <= LIMITS["fixedPointIncrement"]:
            return current, step, increment
        previous = current
    raise ValueError("Independent Direct iteration did not converge")


def recover(u, normals):
    internal = [0.0] * len(u)
    ends = {}
    for name, member in MEMBERS.items():
        values = {}
        for indices, block in blocks(member, normals.get(name, 0)):
            for row, terms in zip(indices, block):
                values[row] = sum(c*u[j] for c, j in zip(terms, indices))
                internal[row] += values[row]
        ends[name] = [values[DOF[node]+d] for node in member[:2] for d in range(6)]
    return internal, ends


def indexed(rows, expected, label):
    items = {row["id"]: row for row in rows}
    require(len(items) == len(rows) and set(items) == set(expected), f"Invalid {label} IDs")
    return items


def validate_model(model):
    nodes = indexed(model["nodes"], NODES, "node")
    for name, coords in NODES.items():
        row = nodes[name]
        require(tuple(finite(row[k]) for k in "xyz") == coords and
                row.get("support") == ("fixed" if name in BASE else None), f"Node {name}")
    members = indexed(model["members"], MEMBERS, "member")
    for key, (i, j, _, _) in MEMBERS.items():
        m = members[key]
        require((m["type"], m["n1"], m["n2"], m["matId"], m["secId"]) ==
                ("frame", i, j, "steel", "rcsq400") and m["localAxis"]["roll"] == 0 and
                m["releases"] == {"i": "rigid", "j": "rigid"}, f"Member {key}")
    floors = indexed(model["diaphragms"], ("F1", "F2", "F3", "F4"), "diaphragm")
    for k, floor in floors.items():
        expected = sorted(n for n in NODES if n.startswith("N" + k[1] + "-"))
        require(floor["type"] == "rigid" and sorted(floor["nodeIds"]) == expected, k)
    loads = [(r["type"], r["node"], r["case"], r["dir"], finite(r["P"])) for r in model["loads"]]
    expected = [("nodal", n, *case) for n in NODES if n not in BASE
                for case in (("D", "-z", 100), ("W", "+x", 1))]
    require(sorted(loads) == sorted(expected), "Incorrect nodal loads")
    settings = model["analysisSettings"]
    require(settings["includeSelfWeight"] is False and settings["shearDeformation"] is True,
            "Incorrect self-weight or shear setting")
    require([(r["id"], r["factors"]) for r in model["loadCombinations"]] ==
            [("DW", {"D": 1, "W": 1})], "Incorrect DW load combination")
    section = next(r for r in model["sections"] if r["id"] == "rcsq400")
    for key, value in dict(A=A, Ay=AS, Az=AS, Iy=I, Iz=I, J=J).items():
        require(math.isclose(finite(section[key]), value, rel_tol=1e-12), f"Section {key}")


def reject_constant(value):
    raise ValueError(f"Nonfinite JSON number {value}")


def read_payload(folder, tag):
    with gzip.open(folder / f"{tag}-M-DIRECT.json.gz", "rt", encoding="utf-8") as stream:
        payload = json.load(stream, parse_constant=reject_constant)
    validate_model(payload["model"])
    direct = payload["pDelta"]["byCombo"]["DW"]
    require(payload["ok"] is True and direct["ok"] is True and direct["converged"] is True,
            f"{tag} unsuccessful Direct result")
    require(direct["combo"]["factors"] == {"D": 1, "W": 1}, f"{tag} load factors")
    require(direct["convergence"]["iterationCount"] == len(direct["iterations"]) > 0,
            f"{tag} iteration count")
    return payload["byCombo"]["DW"], direct


def vector(values, size):
    require(isinstance(values, list) and len(values) == size, f"Expected {size} components")
    return [finite(v) for v in values]


def local(end, axis):
    # Right-handed local force and moment components for X, Y and vertical members.
    result = []
    for k in range(0, 12, 3):
        x, y, z = end[k:k+3]
        result.extend(((x, z, -y), (y, z, x), (z, x, y))[axis])
    return result


def check_vector(errors, keys, actual, expected, location):
    values = vector(actual, len(expected))
    for i, (v, ref) in enumerate(zip(values, expected)):
        key = keys[(i % 6) // 3]
        error = abs(finite(v - ref))
        require(error <= LIMITS[key], f"{location}[{i}] {key} error {error} > {LIMITS[key]}")
        errors[key] = max(errors.get(key, 0), error)


def check_balance(errors, reactions, u, normals, summary):
    # About the grid origin, subtract the geometric resultant N (axis cross du).
    force, moment = [100, 0, -10000], [-80000, 80800, -800]
    for name, (fx, fy, fz, mx, my, mz) in reactions.items():
        x, y, _ = NODES[name]
        for i, value in enumerate((fx, fy, fz)):
            force[i] += value
        for i, value in enumerate((mx+y*fz, my-x*fz, mz+x*fy-y*fx)):
            moment[i] += value
    geometric = [0.0] * 3
    for name, normal in normals.items():
        i, j, axis, _ = MEMBERS[name]
        a, b = (axis+1) % 3, (axis+2) % 3
        geometric[a] -= normal * (u[DOF[j]+b] - u[DOF[i]+b])
        geometric[b] += normal * (u[DOF[j]+a] - u[DOF[i]+a])
    keys = ("balanceForceKN", "balanceMomentKNm")
    check_vector(errors, keys, force+moment, [0]*3 + geometric, "global balance")
    total = vector(summary["totalReaction"], 3) + vector(summary["totalReactionMoment"], 3)
    if normals:
        check_vector(errors, ("balanceMomentKNm",), summary["geometricStiffnessMomentResultant"],
                     geometric, "geometric moment")
    check_vector(errors, keys, total, [-100, 0, 10000] +
                 [v+g for v, g in zip((80000, -80800, 800), geometric)], "reported balance")


def check_stage(result, reference, second=False):
    require(result["ok"] is True and result["summary"]["equilibriumStatus"] == "PASS",
            "Unqualified equilibrium")
    require(set(result["disp"]) == set(NODES) and set(result["reactions"]) == BASE and
            set(result["memberResults"]) == set(MEMBERS), "Unexpected result coverage")
    if second:
        require(set(result["axialForces"]) == set(MEMBERS), "Unexpected axial coverage")
    errors = {}
    u = [v for name in NODES for v in vector(result["disp"][name], 6)]
    check_vector(errors, ("translationM", "rotationRad"), u, reference, "displacements")
    normals = axial(u) if second else {}
    internal, _ = recover(u, normals)
    residual = project([v-f for v, f in zip(internal, LOAD)])
    for i, v in enumerate(residual):
        is_moment = i % 3 != 0 if i < 300 else i % 3 == 2
        key = "freeMomentKNm" if is_moment else "freeForceKN"
        check_vector(errors, (key,), [v], [0], f"free DOF {i}")
    expected_axial = axial(reference) if second else {}
    expected, ends = recover(reference, expected_axial)
    reactions = {}
    for node, row in result["reactions"].items():
        reactions[node] = [row[k] for k in REACTION_KEYS]
        base = DOF[node]
        check_vector(errors, ("reactionForceKN", "reactionMomentKNm"),
                     reactions[node], expected[base:base+6], node)
    for name, end in ends.items():
        row = result["memberResults"][name]
        keys = ("endForceKN", "endMomentKNm")
        check_vector(errors, keys, row["end"], local(end, MEMBERS[name][2]), name)
        if second:
            check_vector(errors, keys, row["globalEnd"], end, name + ".globalEnd")
            check_vector(errors, ("axialForceKN",), [result["axialForces"][name]],
                         [expected_axial[name]], name + ".axial")
    check_balance(errors, reactions, u, normals, result["summary"])
    return errors


def verify_original(original, revised):
    for key in ("disp", "reactions", "axialForces"):
        require(original[key] == revised[key], f"Changed final {key}")
    require(set(original["memberResults"]) == set(MEMBERS), "Original member coverage")
    for name, row in original["memberResults"].items():
        for key in ("end", "globalEnd"):
            require(row[key] == revised["memberResults"][name][key], f"Changed final {name}.{key}")


def check(folder):
    _, baseline = read_payload(folder, "original")
    first, revised = read_payload(folder, "revised")
    linear = solve({})
    final, iterations, increment = solve_direct(linear)
    observed = {"original": {}}
    for label, result, reference in (("firstOrder", first, linear),
                                     ("directSeed", revised["linear"], linear),
                                     ("directFinal", revised["result"], final)):
        try:
            observed[label] = check_stage(result, reference, label == "directFinal")
        except ValueError as error:
            raise ValueError(f"{label}: {error}") from error
    verify_original(baseline["result"], revised["result"])
    floor = max(abs(v) for i, v in enumerate(linear) if i % 6 < 3) * 1e-10
    ratio = max(abs(v/u) for i, (u, v) in enumerate(zip(linear, final))
                if i % 6 < 3 and abs(u) > max(1e-15, floor))
    for record, metrics in ((baseline, observed["original"]), (revised, observed)):
        for reported in (record["amplification"], record["amplificationTrace"]["value"]):
            check_vector(metrics, ("amplification",), [reported], [ratio], "amplification")
    observed["fixedPointIncrement"] = increment
    return {
        "version": VERSION, "ok": True, "originalFinalExactMatch": True,
        "model": {"nodes": len(NODES), "members": len(MEMBERS), "supports": len(BASE),
                  "fullDofs": len(T), "freeDofs": FREE},
        "iterations": {"independent": iterations, "original": len(baseline["iterations"]),
                       "revised": len(revised["iterations"])},
        "independentAmplification": ratio, "limits": LIMITS, "observed": observed,
    }


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2, "Usage: python tools/p21/check-medium-frame.py <folder>")
        report = check(Path(sys.argv[1]))
    except (ValueError, LookupError, TypeError, ArithmeticError, OSError,
            AttributeError, EOFError, StopIteration) as exc:
        report = {"version": VERSION, "ok": False, "error": str(exc) or type(exc).__name__}
    print(json.dumps(report, sort_keys=True, allow_nan=False))
    sys.exit(0 if report["ok"] else 1)
