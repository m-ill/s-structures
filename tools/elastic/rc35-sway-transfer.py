"""OpenSees check of RC35's 54-DOF conditional moment transfer.

Use the separate rc35-transfer.mjs export, the corresponding Book, 66 new
combinations and the independent rc35-length.py report. Units kN, m, rad.
The compatibility solve includes axial-only columns and flexible beams.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy


APP = runpy.run_path(str(Path(__file__).with_name("rc35-sway.py")))
CORE, OP, SHIFT = (APP[k] for k in ("SOLVER", "OP", "SHIFT"))
need, read, indexed, finite = (APP[k] for k in ("need", "read", "indexed", "finite"))
ops = OP["ops"]
VERSION = "rc35-opensees-transfer-v1"


def check_equilibrium(cmp, tag, points, forces):
    """Resultant wrench about global origin, including each force's arm."""
    terms = []
    for node, f in forces.items():
        x, y, z = points[node]
        a, b, c, u, v, w = f
        terms.append((a, b, c, u+y*c-z*b, v+z*a-x*c, w+x*b-y*a))
    cmp.vector(tag, [math.fsum(t) for t in zip(*terms)], [0.]*6)


def forces(model, sway, multipliers):
    """Convert physical section increments to joint actions in global axes."""
    xyz = {r["id"]: tuple(r[k] for k in "xyz") for r in model["nodes"]}
    loads = {n: [0.]*6 for n in xyz}
    for m in model["members"]:
        name = m["id"]
        if not name.startswith("C"):
            continue
        a, b = m["n1"], m["n2"]
        length = xyz[b][2]-xyz[a][2]
        need(length > 0 and xyz[a][:2] == xyz[b][:2], "nonvertical column")
        story = int(name[1])
        for direction, axis, j, rotation in (("X", "Mz", 0, 4), ("Y", "My", 1, 3)):
            mu = multipliers[story, direction]-1.
            need(finite(mu) and mu >= 0, "invalid multiplier")
            x, y = CORE["column_ends"](sway, name, axis)["M"]
            # A column My is bending in global Y. Its physical positive
            # section sign is opposite to that of Mz in the X frame.
            sign = 1 if direction == "X" else -1
            loads[a][rotation] += sign*x*mu
            loads[b][rotation] -= sign*y*mu
            # Equal and opposite joint forces close the couple. They act
            # only on fixed in-plane DOFs, so do no work in the 54-DOF solve.
            shear = (x-y)*mu/length
            loads[a][j] += shear
            loads[b][j] -= shear
    return xyz, loads


def compatibility(model, sway, factors, cmp):
    xyz, loads = forces(model, sway, factors)
    check_equilibrium(cmp, "appliedResultant", xyz, loads)
    ops.wipe()
    ops.model("basic", "-ndm", 3, "-ndf", 6)
    tags, fixed = {}, set()
    for tag, r in enumerate(model["nodes"], 1):
        name = r["id"]
        tags[name] = tag
        ops.node(tag, *xyz[name])
        if r.get("support") == "fixed":
            fixed.add(name)
            ops.fix(tag, 1, 1, 1, 1, 1, 1)
        else:
            ops.fix(tag, 1, 1, 0, 0, 0, 1)
    need(len(tags) == 24 and len(fixed) == 6, "physical nodes")
    sections = {s["id"]+"@"+str(s["version"]): s for s in model["sections"]}
    materials = {m["id"]+"@"+str(m["version"]): m for m in model["materials"]}
    rods, beams = {}, {}
    for tag, member in enumerate(model["members"], 1):
        name, a, b = (member[k] for k in ("id", "n1", "n2"))
        i, j = tags[a], tags[b]
        p = sections[member["secId"]]["properties"]
        mat = materials[member["matId"]]["elastic"]
        E = mat["E"]*1000
        if name.startswith("C"):
            ops.uniaxialMaterial("Elastic", tag, E)
            ops.element("Truss", tag, i, j, p["A"], tag)
            rods[name] = (tag, a, b, E*p["A"])
        else:
            x, y, z = (v-u for u, v in zip(xyz[a], xyz[b]))
            L = math.hypot(x, y)
            need(L > 0 and z == 0., "nonhorizontal beam")
            ops.geomTransf("Linear", tag, y/L, -x/L, 0.)
            G = E/(2*(1+mat["nu"]))
            ops.element("ElasticTimoshenkoBeam", tag, i, j, E, G, p["A"], p["J"],
                        .35*p["Iy"], .35*p["Iz"], p["Ay"], p["Az"], tag)
            beams[name] = (tag, L)
    need(len(rods) == 18 and len(beams) == 21, "redistribution inventory")
    ops.timeSeries("Linear", 1)
    ops.pattern("Plain", 1, 1)
    for k, f in loads.items():
        ops.load(tags[k], *f)
    ops.constraints("Plain")
    ops.numberer("RCM")
    ops.system("BandGeneral")
    ops.algorithm("Linear")
    ops.integrator("LoadControl", 1.)
    ops.analysis("Static")
    need(ops.analyze(1) == 0 and ops.getTime() == 1. and ops.systemSize() == 54,
         "unexpected free coordinates")
    ops.reactions()
    u = {k: ops.nodeDisp(t) for k, t in tags.items()}
    reactions = {k: ops.nodeReaction(t) for k, t in tags.items()}
    check_equilibrium(cmp, "reactionResultant", xyz, reactions)
    for k in tags.keys()-fixed:
        for j in (2, 3, 4):
            cmp.near("freeJointResidual", reactions[k][j], 0., 1e-7)
    base = [math.fsum(reactions[n][j] for n in sorted(fixed)) for j in range(6)]
    floors = []
    for story, floor in enumerate(model["diaphragms"], 1):
        nodes = floor["nodeIds"]
        start = nodes[0]
        x, y, _ = xyz[start]
        fx, fy = (math.fsum(reactions[n][j] for n in nodes) for j in range(2))
        rz = math.fsum(reactions[n][5] + (xyz[n][0]-x)*reactions[n][1] -
                       (xyz[n][1]-y)*reactions[n][0] for n in nodes)
        floors.append(dict(story=story, reference=start, fx=fx, fy=fy, rz=rz))
    change = {}
    for name, (tag, a, b, EA) in rods.items():
        p, = ops.eleResponse(tag, "axialForce")
        L = xyz[b][2]-xyz[a][2]
        cmp.near("axialCompatibilityKN", p, EA*(u[b][2]-u[a][2])/L, 1e-8)
        bottom, top = ops.eleResponse(tag, "forces")[2::6]
        cmp.near("trussSignKN", -p, bottom)
        cmp.near("trussSignKN", p, top)
        v = [0.]*12
        v[0], v[6] = bottom, top
        column = sway["segments"][name]
        for direction, index in (("X", 5), ("Y", 4)):
            mu = factors[int(name[1]), direction]-1.
            v[index] = column[0][index]*mu
            v[index+6] = column[-1][index+6]*mu
        v[1] = (v[5]+v[11])/L
        v[2] = -(v[4]+v[10])/L
        v[7], v[8] = -v[1], -v[2]
        change[name] = v
    for story in "123":
        cmp.near("storeyAxialKN", math.fsum(v[0] for k, v in change.items() if k[1] == story), 0., 1e-7)
    for name, (tag, L) in beams.items():
        v = ops.eleResponse(tag, "localForce")
        change[name] = v
        cmp.vector("beamResidual", [v[0]+v[6], v[1]+v[7], v[2]+v[8], v[3]+v[9],
                                   v[4]+v[10]-v[8]*L, v[5]+v[11]+v[7]*L], [0.]*6)
    return change, base, floors, u


def critical_loads(model, record, cmp):
    """Use the separately estimated k and lu, recover 0.4 Ec Ig ourselves."""
    sections = {s["id"]+"@"+str(s["version"]):s for s in model["sections"]}
    materials = {m["id"]+"@"+str(m["version"]):m for m in model["materials"]}
    axes = indexed(record["axes"], lambda g: (g["member"], g["axis"]))
    need(len(axes) == 36, "effective length count")
    stiffness = {(j, a): [] for j in range(1, 4) for a in ("X", "Y")}
    for m in model["members"]:
        name = m["id"]
        if not name.startswith("C"):
            continue
        mat, p = materials[m["matId"]], sections[m["secId"]]["params"]
        need(p["B"] == p["H"], "square columns")
        ei = .4*mat["elastic"]["E"]*1000*(p["B"]/1000)**4/12
        for direction in ("X", "Y"):
            g = axes[name, direction]
            k, lu = g["k"], g["luM"]
            need(g["story"] == int(name[1]) and g["betaDs"] == 0
                 and finite(k) and k >= 1 and finite(lu) and lu > 0., "critical load basis")
            pc = math.pi**2*ei/(k*lu)**2
            cmp.near("criticalKN", pc, g["pc8KN"])
            stiffness[g["story"], direction].append(pc)
    need(all(len(v) == 6 for v in stiffness.values()), "six columns per floor")
    return {key: math.fsum(v) for key, v in stiffness.items()}


def magnifiers(first, pc, row, independent, cmp):
    stories = indexed(row["stories"], lambda s: (s["story"], s["direction"]))
    need(stories.keys() == pc.keys(), "story axes")
    p = {k: v[0][0] for k, v in first["segments"].items() if k.startswith("C")}
    need(p.keys() == independent["byColumn"].keys() and len(p) == 18
         and len(independent["sumPuKN"]) == 3 and len(independent["delta8"]) == 6, "axial inventory")
    for name, force in p.items():
        cmp.near("columnPuKN", force, independent["byColumn"][name])
    factors = {}
    for key, critical in pc.items():
        level, axis = key
        n = math.fsum(v for k, v in p.items() if k.startswith("C"+str(level)))
        cmp.near("sumPuKN", n, independent["sumPuKN"][level-1])
        need(0 < n < .75*critical, "sway magnification denominator")
        factors[key] = .75*critical/(.75*critical-n)
        pos = 2*(level-1) + int(axis == "Y")
        cmp.near("lengthDeltaS", factors[key], independent["delta8"][pos], 1e-11)
        cmp.near("deltaS", factors[key], stories[level, axis]["deltaS"], 1e-11)
    return factors


def compare_transfer(row, first, change, base, floors, cmp):
    """Compare every local increment and final vector, plus resultants."""
    need(change.keys() == row["end"].keys() == row["change"].keys() == first["segments"].keys(),
         "member inventory")
    for name, v in change.items():
        seq = first["segments"][name]
        f = seq[0][:6]+seq[-1][6:]
        total = [x+y for x, y in zip(f, v)]
        kind = "Column" if name.startswith("C") else "Beam"
        cmp.vector("increment"+kind, v, row["change"][name])
        cmp.vector("total"+kind, total, row["end"][name])
        need(total[0] > 0 if kind == "Column" else abs(total[0]) < 1e-7, "axial range")
    cmp.vector("base", base, row["base"])
    checks = indexed(row["extra"], lambda f: f["story"])
    need(checks.keys() == {1, 2, 3}, "floor inventory")
    for s in floors:
        e = checks[s["story"]]
        need(e["reference"] == s["reference"], "diaphragm reference")
        for key in ("fx", "fy", "rz"):
            cmp.near("extra"+("KNm" if key == "rz" else "KN"), s[key], e[key])


def bind(trial, source, cases, length, data):
    need(length["sourceHash"] == data["sourceHash"] == source and
         length["trial"] == data["trial"] == trial and length["version"] == "rc35-length-100-v1" and
         length["methodReviewRequired"] is True and length["kAccepted"] is length["bracingAccepted"] is False and
         length["status"] == "NOT_CHECKED" and length["sourceRowsReclassified"] == 0 and
         length["designTransferAllowed"] is data["designTransferAllowed"] is False,
         "model or qualification mismatch")
    other = indexed(length["additional"], lambda t: t["id"])
    need(len(other) == 42 and len(cases[34:]) == 66 and
         all(c == other.get(c["id"]) for c, *_ in cases[34:]), "load factors")
    target = indexed(data["rows"], lambda t: (t["comboId"], t["offset"]))
    forces_by_case = indexed(length["loads"], lambda t: (t["combo"], t["offset"]))
    need(target.keys() == forces_by_case.keys() == {(c["id"], o) for c, o, *_ in cases} and
         len(target) == len(cases) == 100, "combination keys")
    return target, forces_by_case


def run(args):
    need(ops.version() == "3.8.0", "solver version")
    model, native = APP["read_model"](args.run, args.trial, args.variant_sha256)
    source = SHIFT["digest"](native)
    cases = APP["uniform_cases"](args.trial, model, native)
    cases.extend(APP["additional_cases"](read(args.additional), args.trial, model, native))
    length, data = read(args.length), read(args.input)
    target, forces_by_case = bind(args.trial, source, cases, length, data)
    cmp = CORE["Comparison"]()
    pc = critical_loads(model, length, cmp)
    max_change, count = {}, 0
    for case, offset, m, n, d, _, _ in cases:
        need(n == d == 8, "eight-element basis")
        key = (case["id"], offset)
        first = OP["solve"](m, case, n, False, mixed_beams=args.trial != "detail")
        locked, reactions = CORE["lock_floors"](m, first, n, cmp)
        release, unit, _ = CORE["release_loads"](m, reactions, cmp)
        sway = OP["solve"](release, unit, n, False, mixed_beams=args.trial != "detail")
        cmp.add("swayRecovery", first, locked, sway)
        factors = magnifiers(first, pc, target[key], forces_by_case[key], cmp)
        change, base, extra, _ = compatibility(m, sway, factors, cmp)
        compare_transfer(target[key], first, change, base, extra, cmp)
        count += 1
        for member, v in change.items():
            fields = {"columnAxialKN": (0, 6), "columnMomentKNm": (4, 5, 10, 11)} if member.startswith("C") else {
                "beamMomentKNm": (4, 5, 10, 11), "beamShearKN": (1, 2, 7, 8), "beamTorsionKNm": (3, 9)}
            for label, indices in fields.items():
                j = max(indices, key=lambda i: abs(v[i]))
                if label not in max_change or abs(max_change[label]["signed"]) < abs(v[j]):
                    max_change[label] = dict(comboId=case["id"], offset=offset, memberId=member,
                                             index=j, signed=v[j])
    need(cmp.counts["deltaS"] == cmp.counts["lengthDeltaS"] == 600 and
         cmp.counts["columnPuKN"] == 1800 and cmp.counts["incrementBeamKNm"] == 12600 and
         cmp.counts["incrementColumnKNm"] == 10800 and cmp.counts["extraKNm"] == 300,
         "incomplete transfer comparison")
    return dict(version=VERSION, trial=args.trial, sourceHash=source, solver="OpenSees "+ops.version(),
                combinations=count, dofs=54, columnElements="axial only", frameSection="KDS 4.4-8",
                memberComponents=count*39*12, maxSignedChanges=max_change,
                counts=dict(cmp.counts), errors=dict(cmp.errors), designTransferAllowed=False,
                methodReviewRequired=True, engineeringQualification="NOT_ESTABLISHED")


def cli():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--trial", required=True)
    p.add_argument("--variant-sha256")
    for k in ("run", "length", "input", "additional", "report"):
        p.add_argument("--"+k, type=Path, required=True)
    args = p.parse_args()
    need(not args.report.exists() and args.report.parent.is_dir(), "use a new output file")
    result = run(args)
    result["sha256"] = {k: hashlib.sha256(getattr(args, k).read_bytes()).hexdigest()
                        for k in ("input", "length", "additional")}
    with args.report.open("x", encoding="utf-8", newline="\n") as f:
        json.dump(result, f, allow_nan=False, indent=2)
        f.write("\n")
    print(args.trial, result["combinations"], "cases", result["memberComponents"],
          "components each in increments and totals", "max moment difference",
          max(v for k, v in result["errors"].items() if k.endswith("KNm")))


if __name__ == "__main__":
    cli()
