"""Sensitivity to the axial-force profile of column self-weight.

For the RC36 study inputs only. Original nodal gravity loads
and a statically equivalent distributed profile are kept distinct. The
alternative is diagnostic and cannot replace a design analysis.
"""

import argparse
from collections import defaultdict
import json
import math
from pathlib import Path
import runpy

V = runpy.run_path(str(Path(__file__).with_name("rc36-external.py")))
need = V["need"]
AXES = ("My", "Mz")
GRIDS = (8, 16, 32)


def grids(trial_sha):
    return GRIDS + (64,) if V["scope"](trial_sha) == ("R36S",) else GRIDS


EXTRA = V["HERE"].parents[1] / "verification/evidence/rc35/additional.json"


def near(metrics, name, error, limit=1e-6):
    need(abs(error) <= limit, f"{name} residual {error} > {limit}")
    metrics[name] = max(metrics.get(name, 0.0), abs(float(error)))


def column_weights(model, *, roof_head=0.06):
    """Match every point load before redistributing the two half weights."""
    area = {
        s["id"] + "@" + str(s["version"]): s["properties"]["A"]
        for s in model["sections"]
        if s.get("properties")
    }
    coord = {r["id"]: tuple(r[k] for k in "xyz") for r in model["nodes"]}
    required = defaultdict(list)
    weights = {}
    for m in model["members"]:
        if not m["id"].startswith("C"):
            continue
        a, b = m["n1"], m["n2"]
        h = coord[b][2] - coord[a][2]
        need(h > 0.0 and h == math.dist(coord[a], coord[b]), "nonvertical column")
        unit = 24 * area[m["secId"]]
        weights[m["id"]] = h * unit
        required[a].append(h * unit / 2)
        required[b].append(h * unit / 2)
        if m["id"].startswith("C3"):
            need(roof_head in (0.06, 0.12), "roof projection")
            required[b].append(roof_head * unit)
    provided = defaultdict(list)
    for r in model["loads"]:
        if r["case"] == "D" and r["type"] == "nodal":
            need(r["dir"] == "-z", "dead load sign")
            provided[r["node"]].append(r["P"])
    need(
        len(weights) == 18
        and len(required) == 24
        and provided.keys() == required.keys()
        and sum(map(len, provided.values())) == 42,
        "column weight inventory",
    )
    for node in required:
        for a, b in zip(sorted(required[node]), sorted(provided[node]), strict=True):
            need(abs(a - b) < 1e-12, "column load mismatch")
    return weights


def cantilever(op, transform, nonlinear, n):
    length, E, nu, h, H, P = 3.6, 30000000.0, 0.2, 0.675, 20.0, 5000.0
    A, inertia, G = h * h, 0.7 * h**4 / 12, E / (2 + 2 * nu)
    As, EI = A * 5 / 6, E * inertia
    S = G * As
    need(P < S and transform in ("Linear", "PDelta") and n > 0, "test beam input")
    op.wipe()
    op.model("basic", "-ndm", 3, "-ndf", 6)
    op.geomTransf(transform, 1, 0.0, 1.0, 0.0)
    for j in range(n + 1):
        op.node(j + 1, 0.0, 0.0, length * j / n)
        if j:
            op.element(
                "ElasticTimoshenkoBeam",
                j,
                j,
                j + 1,
                E,
                G,
                A,
                2 * inertia,
                inertia,
                inertia,
                As,
                As,
                1,
                *(["-geomNonlinear"] if nonlinear else []),
            )
    op.fix(1, 1, 1, 1, 1, 1, 1)
    op.timeSeries("Linear", 1)
    op.pattern("Plain", 1, 1)
    op.load(n + 1, H, 0.0, -P, 0.0, 0.0, 0.0)
    analyze(op)
    ux = op.nodeDisp(n + 1, 1)
    m = -op.nodeReaction(1, 5)
    first = H * (length**3 / (3 * EI) + length / S)
    wave = length * math.sqrt(P / (EI * (1 - P / S)))
    exact = H * length / P * (math.tan(wave) / (wave * (1 - P / S)) - 1)
    need(abs(m - H * length - (P * ux if nonlinear else 0)) < 1e-7, "cantilever equilibrium")
    return dict(
        uxM=ux, momentKNm=m, firstM=first, secondM=exact, errorM=abs(ux - (exact if nonlinear else first))
    )


def analyze(op):
    op.constraints("Transformation")
    op.numberer("RCM")
    op.system("UmfPack")
    op.test("NormDispIncr", 1.0e-13, 30)
    op.algorithm("Newton")
    op.integrator("LoadControl", 1.0)
    op.analysis("Static")
    need(op.analyze(1) == 0 and op.getTime() == 1.0, "OpenSees convergence")
    op.reactions()


def probes(op):
    need(op.version() == "3.8.0", "OpenSees 3.8.0 required")
    results = {}
    for direct in (False, True):
        linear = cantilever(op, "Linear", direct, 8)
        pdelta = cantilever(op, "PDelta", direct, 8)
        need(
            abs(linear["uxM"] - pdelta["uxM"]) < 1e-12 and pdelta["errorM"] < 3e-10,
            "unexpected Timoshenko transformation behaviour",
        )
        results["geometricOn" if direct else "geometricOff"] = dict(Linear=linear, PDelta=pdelta)
    errors = [cantilever(op, "PDelta", True, n)["errorM"] for n in (1, 4, 8, 16, 32)]
    need(all(a > b for a, b in zip(errors, errors[1:])) and errors[-1] < 2e-11, "mesh convergence")
    results["errorsM_1_4_8_16_32"] = errors
    return results


def cross(a, b):
    return tuple(a[i] * b[j] - a[j] * b[i] for i, j in ((1, 2), (2, 0), (0, 1)))


def wrench(xyz, v):
    return tuple(v[:3]) + tuple(t + q for t, q in zip(cross(xyz, v), v[3:6]))


def solve(op, model, case, offset, weights, mesh, direct, metrics):
    """OpenSees Timoshenko subelements with axial gravity at all subnodes.

    Preserve the horizontal forces, beam loads and six roof point loads.
    Each vertical subelement has two consistent vertical endpoint forces.
    Beams have no net axial action with these three rigid diaphragms.
    """
    op.wipe()
    op.model("basic", "-ndm", 3, "-ndf", 6)
    coords = {r["id"]: tuple(r[k] for k in "xyz") for r in model["nodes"]}
    tags = {k: i for i, k in enumerate(coords, 1)}
    fixed = {r["id"] for r in model["nodes"] if r.get("support") == "fixed"}
    for k, tag in tags.items():
        op.node(tag, *coords[k])
        if k in fixed:
            op.fix(tag, 1, 1, 1, 1, 1, 1)
    for floor in model["diaphragms"]:
        op.rigidDiaphragm(3, *(tags[k] for k in reversed(floor["nodeIds"])))
    section = {s["id"] + "@" + str(s["version"]): s.get("properties") for s in model["sections"]}
    elastic = {x["id"] + "@" + str(x["version"]): x.get("elastic") for x in model["materials"]}
    members = {m["id"]: m for m in model["members"]}
    spans, elements, ends, axes = {}, {}, {}, {}
    forces = defaultdict(lambda: [0.0] * 6)
    udl = dict.fromkeys(members, 0.0)
    factors = case["factors"]
    for r in model["loads"]:
        sign = 1 if r["dir"][0] == "+" else -1
        scale = factors.get(r["case"], 0.0) * sign
        if r["type"] == "nodal":
            j = "xyz".index(r["dir"][1])
            forces[tags[r["node"]]][j] += scale * r["P"]
        else:
            need(
                r["type"] == "udl" and r["dir"] == "-z" and r["member"].startswith("B"),
                "beam gravity expected",
            )
            udl[r["member"]] += scale * r["w"]
    # The external support and cut loads below use the original physical
    # forces. The change to a cut is calculated separately at each floor.
    loads = [(coords[k], tuple(forces[tag])) for k, tag in tags.items()]
    node, eid = len(tags), 0
    for index, (name, m) in enumerate(members.items(), 1):
        a, b = tags[m["n1"]], tags[m["n2"]]
        start, end = coords[m["n1"]], coords[m["n2"]]
        length = spans[name] = math.dist(start, end)
        axis = axes[name] = tuple((y - x) / length for x, y in zip(start, end))
        column = name in weights
        local_z = (0.0, 1.0, 0.0) if column else (axis[1], -axis[0], 0.0)
        op.geomTransf("PDelta" if direct else "Linear", index, *local_z)
        e = elastic[m["matId"]]["E"] * 1000
        g = e / (2 + 2 * elastic[m["matId"]]["nu"])
        p = section[m["secId"]]
        factor = 0.70 if column else 0.35
        elements[name] = []
        chain = ends[name] = [a]
        if column:
            W = factors["D"] * weights[name]
            forces[a][2] += W / 2
            forces[b][2] += W / 2
            for j in range(1, mesh):
                node += 1
                op.node(node, *(x + v * length * j / mesh for x, v in zip(start, axis)))
                chain.append(node)
        else:
            point = tuple((x + y) / 2 for x, y in zip(start, end))
            loads.append((point, (0.0, 0.0, udl[name] * length, 0.0, 0.0, 0.0)))
        chain.append(b)
        for left, r in zip(chain, chain[1:]):
            eid += 1
            op.element(
                "ElasticTimoshenkoBeam",
                eid,
                left,
                r,
                e,
                g,
                p["A"],
                p["J"],
                factor * p["Iy"],
                factor * p["Iz"],
                p["Ay"],
                p["Az"],
                index,
                *(["-geomNonlinear"] if direct else []),
            )
            elements[name].append(eid)
            if column:
                forces[left][2] -= W / (2 * mesh)
                forces[r][2] -= W / (2 * mesh)
    op.timeSeries("Linear", 1)
    op.pattern("Plain", 1, 1)
    for tag, v in forces.items():
        op.load(tag, *v)
    for k, w in udl.items():
        if w:
            op.eleLoad("-ele", *elements[k], "-type", "-beamUniform", w, 0.0, 0.0)
    analyze(op)
    u = {i: op.nodeDisp(i) for i in range(1, node + 1)}
    support = {k: op.nodeReaction(tags[k]) for k in sorted(fixed)}
    seg = {k: [op.eleResponse(tag, "localForce") for tag in ids] for k, ids in elements.items()}
    average = {}
    # Vertical profiles are exact at subelement centres within this mesh.
    # At the boundary add the half-cell load to recover the limiting value.
    extra = []
    for k, rows in seg.items():
        W = factors["D"] * weights.get(k, 0.0)
        n = len(rows)
        mean = math.fsum(v[0] for v in rows) / n
        if k in weights:
            need(mean > W / 2, "tension outside sensitivity")
            average[k] = mean
        else:
            near(metrics, "beamAxialKN", mean)
        for j, v in enumerate(rows):
            near(metrics, "profileKN", v[0] - mean - W * (0.5 - (j + 0.5) / n))
            near(metrics, "axialKN", v[0] + v[6])
            if direct:
                chord = [b - a for a, b in zip(u[ends[k][j]], u[ends[k][j + 1]])]
                extra.append((0.0, 0.0, 0.0) + tuple(v[0] * w for w in cross(axes[k], chord)))
        base = members[k]["n1"]
        if base in fixed:
            applied = forces[tags[base]]
            for j, i in enumerate((1, 2, 0, 4, 5, 3)):
                near(
                    metrics,
                    "baseForceKN" if j < 3 else "baseMomentKNm",
                    support[base][j] - rows[0][i] + applied[j],
                )
    # Verify original versus distributed resultant and centre of weight,
    # including the vertical coordinate (invisible in the force moments).
    points = [(tuple(op.nodeCoord(i)), f) for i, f in forces.items()]
    points.extend(loads[len(tags) :])
    for j in (0, 1, 2, 3):

        def moment(block):
            return math.fsum(f[2] * (x[j] if j < 3 else 1.0) for x, f in block)

        near(metrics, "weightFirstMomentKNm" if j < 3 else "weightKN", moment(points) - moment(loads))
    balances = [wrench(x, v) for x, v in points]
    balances.extend(wrench(coords[k], v) for k, v in support.items())
    for j, terms in enumerate(zip(*(balances + extra))):
        near(metrics, "forceKN" if j < 3 else "torqueKNm" if j == 5 else "momentKNm", math.fsum(terms))
    shears = {}
    for s in model["stories"]:
        level, z = s["index"], s["topZ"]
        cols = [k for k in weights if coords[members[k]["n2"]][2] == z]
        need(len(cols) == 6, "storey columns")
        cx, cy = (math.fsum(coords[members[k]["n2"]][j] for k in cols) / 6 for j in (0, 1))
        top = [(x, v) for x, v in loads if x[2] >= z]
        fx, fy, fz = (math.fsum(v[j] for _, v in top) for j in range(3))
        torque = math.fsum((x[0] - cx) * v[1] - (x[1] - cy) * v[0] for x, v in top)
        near(metrics, "eccentricityKNm", torque - offset * (5 * fy - 7.2 * fx))
        # In the original input the top joint carries half this storey's
        # column gravity. Remove that half when taking this physical cut.
        W = math.fsum(weights[k] for k in cols) * factors["D"]
        cut = [seg[k][-1] for k in cols]
        near(metrics, "storeyTopKN", math.fsum(v[6] for v in cut) + W / (2 * mesh) - fz - W / 2)
        near(metrics, "storeyMeanKN", math.fsum(average[k] for k in cols) + fz)
        near(metrics, "storeyBottomKN", math.fsum(seg[k][0][0] for k in cols) + W / (2 * mesh) + fz - W / 2)
        near(metrics, "storeyShearKN", math.fsum(v[7] for v in cut) - fx)
        near(metrics, "storeyShearKN", math.fsum(v[8] for v in cut) - fy)
        mz = math.fsum(
            v[9] + (coords[members[k]["n2"]][0] - cx) * v[8] - (coords[members[k]["n2"]][1] - cy) * v[7]
            for k, v in zip(cols, cut)
        )
        near(metrics, "storeyTorqueKNm", mz - torque)
        shears[level] = dict(My=fy, Mz=fx)
    return dict(
        displacements={k: u[tag] for k, tag in tags.items()},
        supports=support,
        segments=seg,
        spans=spans,
        udl=udl,
        mean=average,
        shears=shears,
    )


def tag(trial, cid, offset):
    need(
        trial in (*V["TRIALS"], *V["STUDIES"]) and offset in (0.0, -0.05, 0.05) and "|" not in cid,
        "unexpected key",
    )
    return f"{trial}|{cid}|{round(100 * offset)}"


def actions(i, j):
    return [float(i[4]), -float(j[10]), -float(i[5]), float(j[11])]


def profile(mean, W, first, direct):
    need(mean > W / 2 >= 0.0, "unverified axial profile")
    return [*first, *direct, float(mean), float(mean + W / 2), float(mean - W / 2)]


def original_against_weight(original, alt, metrics):
    """First-order nodal actions and support reactions must agree exactly."""
    for kind in ("displacements", "supports"):
        for key, a in original[kind].items():
            for j, (x, y) in enumerate(zip(a, alt[kind][key], strict=True)):
                units = ("M", "Rad") if kind == "displacements" else ("KN", "KNm")
                near(
                    metrics,
                    "linear" + kind.title() + units[j // 3],
                    x - y,
                    1e-10 if kind == "displacements" else 1e-7,
                )
    for key, old in original["segments"].items():
        new = alt["segments"][key]
        if key.startswith("C"):
            near(metrics, "linearMeanKN", old[0][0] - alt["mean"][key], 1e-7)
        for i in (0, 1):
            for j in range(6):
                if key.startswith("C") and j == 0:
                    continue
                near(
                    metrics,
                    "linearEndKN" if j < 3 else "linearEndKNm",
                    old[-i][i * 6 + j] - new[-i][i * 6 + j],
                    1e-7,
                )


def snapshot(pair, weights, case, variable):
    a, b = pair
    columns = {}
    for k, unit in weights.items():
        first, second = [x["segments"][k] for x in pair]
        mean = b["mean"][k] if variable else second[0][0]
        columns[k] = profile(
            mean,
            unit * case["factors"]["D"] if variable else 0.0,
            actions(first[0], first[-1]),
            actions(second[0], second[-1]),
        )
    return dict(columns=columns, supports=b["supports"], displacements=b["displacements"])


LOCK_CASES = {"MAX-EX-N", "MAX-EX-P", "K5_D1.2_EX_L_S0.2", "K5_D1.2_EX-NEG_L_S0.2"}


def locked_test(op, model, metrics):
    """Keep common X translation. Constrain Y and Rz on each rigid floor.

    Start from a fresh loaded domain with eight elements per member. This
    is an artificial constraint and is never used to screen the free model.
    """
    op.wipeAnalysis()
    op.reset()
    nodes = {r["id"]: j for j, r in enumerate(model["nodes"], 1)}
    coords = {r["id"]: (r["x"], r["y"]) for r in model["nodes"]}
    slaves = list(op.getConstrainedNodes())
    need(len(slaves) == 15 and op.getTime() == 0.0, "unexpected rigid floor domain")
    for tag in slaves:
        op.remove("mp", tag)
    for floor in model["diaphragms"]:
        ids = [nodes[n] for n in floor["nodeIds"]]
        for node in ids:
            op.fix(node, 0, 1, 0, 0, 0, 1)
        for node in ids[1:]:
            op.equalDOF(ids[0], node, 1)
    analyze(op)
    reactions = []
    for floor in model["diaphragms"]:
        ids = floor["nodeIds"]
        cx, cy = (math.fsum(coords[n][j] for n in ids) / len(ids) for j in (0, 1))
        r = {n: op.nodeReaction(nodes[n]) for n in ids}
        ux = op.nodeDisp(nodes[ids[0]], 1)
        for n in ids:
            u = op.nodeDisp(nodes[n])
            near(metrics, "lockKinematics", max(abs(u[0] - ux), abs(u[1]), abs(u[5])), 1e-11)
            near(metrics, "lockFreeResidual", max(map(abs, r[n][2:5])))
        near(metrics, "lockFreeXKN", math.fsum(v[0] for v in r.values()))
        fy = math.fsum(v[1] for v in r.values())
        mz = math.fsum(v[5] + (coords[n][0] - cx) * v[1] - (coords[n][1] - cy) * v[0] for n, v in r.items())
        reactions.append([fy, mz])
    moments = {
        m["id"]: op.eleResponse(j * 8 + 1, "localForce")[4]
        for j, m in enumerate(model["members"])
        if m["id"].startswith("C")
    }
    return dict(reactions=reactions, myI=moments)


def run_opensees(books, trial_sha=None):
    app = V["adjacent"]("rc35-sway.py")
    op = app["OP"]
    ops = op["ops"]
    result = dict(
        solver=ops.version(),
        test=probes(ops),
        residuals={},
        cases={},
        intervals={},
        locked={},
        trialSHA256=trial_sha,
    )
    metrics = result["residuals"]
    for trial in V["scope"](trial_sha):
        m, native = app["read_model"](V["book_path"](books, trial).parent, trial, trial_sha)
        V["originals"](m)
        geometry = V["faces"](m)
        cases = app["uniform_cases"](trial, m, native)
        if trial != "detail":
            cases += app["additional_cases"](app["read"](EXTRA), trial, m, native)
        else:
            cases = [row for row in cases if row[1] == 0]
        for number, (case, offset, model, *_) in enumerate(cases, 1):
            key = tag(trial, case["id"], offset)
            need(key not in result["cases"], "duplicate case")
            weights = column_weights(model)
            ref = []
            for direct in (False, True):
                ref.append(op["solve"](model, case, 8, direct, mixed_beams=trial != "detail"))
                if trial != "detail" and not offset and case["id"] in LOCK_CASES:
                    result["locked"].setdefault(key, []).append(locked_test(ops, model, metrics))
            for direct, solution in enumerate(ref):
                for metric, x in app["SHIFT"]["equilibrium"](model, case, solution, bool(direct)).items():
                    near(metrics, "original" + metric, x)
            result["intervals"].setdefault("lumped", []).extend(
                V["opensees_fields"](op, trial, key, geometry, *ref, mixed=True)
            )
            states = result["cases"][key] = {"lumped": snapshot(ref, weights, case, False)}
            for mesh in grids(trial_sha):
                pair = [
                    solve(ops, model, case, offset, weights, mesh, direct, metrics)
                    for direct in (False, True)
                ]
                original_against_weight(ref[0], pair[0], metrics)
                states[str(mesh)] = snapshot(pair, weights, case, True)
                table = result["intervals"].setdefault(str(mesh), [])
                table.extend(V["opensees_fields"](op, trial, key, geometry, *pair, mixed=True))
            # Null Q and a zero force are not interchangeable with a zero displacement.
            states["shears"] = {str(k): v for k, v in pair[0]["shears"].items()}
            if number % 10 == 0 or number == len(cases):
                print("OpenSees", trial, number, len(cases), flush=True)
    ops.wipe()
    return result


def write(data, path):
    need(
        len(data["cases"]) == (100 if data["trialSHA256"] else 118) and len(data["locked"]) == 4,
        "unexpected strength or constraint test inventory",
    )
    for target, rows in data["intervals"].items():
        print(target, V["summary"](rows), flush=True)
    print("residuals", data["residuals"], flush=True)
    with path.open("x", encoding="ascii") as f:
        json.dump(data, f, allow_nan=False, separators=(",", ":"))


def cli():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="task", required=True)
    for name in ("opensees", "scipy", "compare"):
        p = sub.add_parser(name)
        p.add_argument("books", type=Path)
        p.add_argument("--trial-sha", help="separate R36 or R36S Book under BOOKS/test-book.json")
        if name == "compare":
            p.add_argument("opensees", type=Path)
            p.add_argument("scipy", type=Path)
        p.add_argument("target", type=Path)
    args = parser.parse_args()
    need(not args.target.exists(), "new output required")
    if args.task == "opensees":
        write(run_opensees(args.books, args.trial_sha), args.target)
    elif args.task == "scipy":
        method = V["adjacent"]("rc36-external-transfer.py")
        write(method["run"](args.books, args.trial_sha), args.target)
    else:
        check = V["adjacent"]("rc36-external-compare.py")["compare_runs"]
        data = check(args.books, args.opensees, args.scipy, args.trial_sha)
        print(
            json.dumps({k: data[k] for k in ("counts", "failedCoarseMeshes", "designTransferAllowed")}),
            flush=True,
        )
        with args.target.open("x", encoding="ascii") as f:
            json.dump(data, f, allow_nan=False, indent=2)


if __name__ == "__main__":
    cli()
