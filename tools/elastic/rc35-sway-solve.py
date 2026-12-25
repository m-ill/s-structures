"""OpenSees force splits for the fixed RC35 comparison. Units kN, m and rad.

Use rc35-sway.py to compare the exported pilot. Never superpose responses
from the second-order solve. Every split below is first order only.
"""
from collections import Counter
import math
from pathlib import Path
import runpy


TRIAL = runpy.run_path(str(Path(__file__).with_name("rc34-restraint.py")))
OP, SHIFT = TRIAL["OP"], TRIAL["SHIFT"]
ops, need, finite = OP["ops"], OP["need"], SHIFT["finite"]
GRAVITY = {"D", "L", "S"}
DIRECTIONS = {"X": "Mz", "Y": "My"}


class Comparison:
    def __init__(self):
        self.counts = Counter()
        self.errors = Counter()

    def near(self, tag, x, y, tol=1e-6):
        need(finite(x) and finite(y), f"nonfinite {tag}")
        error = abs(x-y)
        need(error <= tol, f"{tag}: {x!r} vs {y!r}")
        self.errors[tag] = max(self.errors[tag], error)
        self.counts[tag] += 1

    def vector(self, tag, a, b, displacements=False):
        need(len(a) == len(b) and len(a) in (6, 12), f"invalid {tag} vector")
        units = ("M", "Rad") if displacements else ("KN", "KNm")
        for j, (x, y) in enumerate(zip(a, b)):
            self.near(tag + units[(j % 6)//3], x, y, 1e-9 if displacements else 1e-6)

    def add(self, key, whole, a, b):
        for typ in ("displacements", "supports", "segments"):
            need(whole[typ].keys() == a[typ].keys() == b[typ].keys(), f"{key} {typ} inventory")
            for member, row in whole[typ].items():
                x, y = a[typ][member], b[typ][member]
                need(len(x) == len(y) == len(row), f"{key} {typ} dimension")
                if typ == "segments":
                    for ref, i, j in zip(row, x, y):
                        self.vector(key, ref, [u+v for u, v in zip(i, j)])
                else:
                    self.vector(key, row, [u+v for u, v in zip(x, y)], typ == "displacements")


def lock_floors(model, first, mesh, cmp):
    """Reuse the loaded, linear OpenSees domain immediately after OP.solve().

    All three diaphragm DOFs vanish at every floor. Remove every diaphragm
    MPC before applying nodal SPs. No axial or bending rotation is clamped.
    This equivalence only holds for an in-plane rigid diaphragm.
    """
    tags = {v["id"]: j for j, v in enumerate(model["nodes"], 1)}
    floors = [v["nodeIds"] for v in model["diaphragms"]]
    free = {n for floor in floors for n in floor}
    slaves = {tags[n] for floor in floors for n in floor[1:]}
    need(len(free) == 18 and set(ops.getConstrainedNodes()) == slaves, "diaphragm inventory")
    ops.wipeAnalysis()
    ops.reset()
    need(ops.getTime() == 0., "domain time")
    for tag in sorted(slaves):
        ops.remove("mp", tag)
    need(not ops.getConstrainedNodes(), "residual MPC")
    for name in sorted(free):
        ops.fix(tags[name], 1, 1, 0, 0, 0, 1)
    ops.constraints("Transformation")
    ops.numberer("RCM")
    ops.system("BandGeneral")
    ops.test("NormDispIncr", 1e-13, 30)
    ops.algorithm("Newton")
    ops.integrator("LoadControl", 1.)
    ops.analysis("Static")
    need(ops.analyze(1) == 0 and ops.getTime() == 1., "fixed diaphragm solution")
    ops.reactions()
    u = {k: ops.nodeDisp(i) for k, i in tags.items()}
    reactions = {k: ops.nodeReaction(i) for k, i in tags.items()}
    for k in sorted(free):
        for i in (0, 1, 5):
            cmp.near("fixedFloorDisplacement", u[k][i], 0., 1e-12)
        for i in (2, 3, 4):
            cmp.near("unrestrainedResidual", reactions[k][i], 0.)
    names = [m["id"] for m in model["members"]]
    need(ops.getEleTags() == list(range(1, len(names)*mesh+1)), "segment tags")
    segments = {name: [ops.eleResponse(j*mesh+i+1, "localForce") for i in range(mesh)]
                for j, name in enumerate(names)}
    locked = dict(displacements=u, supports={k: reactions[k] for k in first["supports"]},
                  segments=segments, spans=first["spans"], udl=first["udl"])
    return locked, {k: reactions[k] for k in sorted(free)}


def release_loads(model, reactions, cmp):
    """Reapply negative in-plane restraint forces in a separate rigid model.

    Each diaphragm has one common Rz. Replace its resultant release moment
    by a statically equivalent force couple at two nodes on its own floor.
    """
    xyz = {v["id"]: (v["x"], v["y"]) for v in model["nodes"]}
    loads, totals = [], []
    for floor in model["diaphragms"]:
        ids = floor["nodeIds"]
        xy = {k: [-reactions[k][0], -reactions[k][1]] for k in ids}
        a, b = min(ids, key=xyz.get), max(ids, key=xyz.get)
        torque = math.fsum(-reactions[k][5] for k in ids)
        couple = torque/(xyz[b][0]-xyz[a][0])
        xy[a][1] -= couple
        xy[b][1] += couple
        x0, y0 = (math.fsum(xyz[k][i] for k in ids)/len(ids) for i in range(2))
        fx, fy = (math.fsum(xy[k][i] for k in ids) for i in range(2))
        for j, force in enumerate((fx, fy)):
            cmp.near("releaseResultantKN", force, -math.fsum(reactions[k][j] for k in ids))
        mz = math.fsum((xyz[k][0]-x0)*xy[k][1] - (xyz[k][1]-y0)*xy[k][0] for k in ids)
        cmp.near("releaseResultantKNm", mz, torque + math.fsum(
            (xyz[k][1]-y0)*reactions[k][0]-(xyz[k][0]-x0)*reactions[k][1] for k in ids))
        totals.append(dict(floor=floor["id"], Fx=fx, Fy=fy, Mz=mz))
        for k in ids:
            for d, v in zip("xy", xy[k]):
                loads.append(dict(type="nodal", node=k, dir=("+" if v >= 0 else "-")+d,
                                  P=abs(v), case="RELEASE"))
    # OP.solve validates the template row count. Inactive physical rows
    # are ignored because this single artificial case has no other factor.
    need(not any(r["case"] == "RELEASE" for r in model["loads"]), "case collision")
    return {**model, "loads": loads+model["loads"][len(loads):]}, {"factors": {"RELEASE": 1}}, totals


def solve(model, case, trial, linear_mesh, direct_mesh, cmp):
    """One first-order total, two distinct splits, separate direct solutions."""
    def free(m, c, n, second=False):
        answer = OP["solve"](m, c, n, second, mixed_beams=trial != "detail")
        for key, v in SHIFT["equilibrium"](m, c, answer, second).items():
            cmp.near("equilibrium"+key, v, 0.)
        return answer

    first = free(model, case, linear_mesh)
    locked, reactions = lock_floors(model, first, linear_mesh, cmp)
    release, unit, forces = release_loads(model, reactions, cmp)
    sway = free(release, unit, linear_mesh)
    cmp.add("lockedPlusReleased", first, locked, sway)
    gravity, lateral = (free(model, {"factors": {k: v for k, v in case["factors"].items()
                                                if (k in GRAVITY) == flag}}, linear_mesh)
                        for flag in (True, False))
    cmp.add("gravityPlusLateral", first, gravity, lateral)
    base = first if linear_mesh == direct_mesh else free(model, case, direct_mesh)
    direct = free(model, case, direct_mesh, True)
    result = dict(first=first, directBase=base, direct=direct, locked=locked,
                  sway=sway, gravity=gravity, lateral=lateral)
    return result, forces


def column_ends(solution, member, axis):
    """App section signs. Axial compression is positive, i at the lower end."""
    rows = solution["segments"][member]
    i, j = rows[0], rows[-1]
    need(axis in ("My", "Mz"), "unknown local axis")
    return dict(P=[i[0], -j[6]], M=[i[4], -j[10]] if axis == "My" else [-i[5], j[11]])


def cut(model, case, story, first, offset, cmp):
    """Take the horizontal cut just below a floor. Check load and force sums."""
    nodes = {r["id"]: r for r in model["nodes"]}
    members = {r["id"]: r for r in model["members"]}
    profiles = {r["id"]+"@"+str(r["version"]): r["properties"] for r in model["sections"]
                if "properties" in r}
    cols = [m for name, m in members.items() if name.startswith("C"+str(story))]
    z = model["stories"][story-1]["topZ"]
    lower = model["stories"][story-2]["topZ"] if story > 1 else 0.
    h = z-lower
    need(len(cols) == 6 and all(nodes[m["n1"]]["z"] == lower and nodes[m["n2"]]["z"] == z
         and all(nodes[m["n1"]][u] == nodes[m["n2"]][u] for u in "xy") for m in cols), "vertical grid")
    center = tuple(math.fsum(nodes[m["n2"]][u] for m in cols)/len(cols) for u in "xy")
    pu = [first["segments"][m["id"]][0][0] for m in cols]
    top = [first["segments"][m["id"]][-1] for m in cols]
    need(min(pu) > 0, "column tension")
    for i, end in enumerate(top):
        cmp.near("columnAxialKN", pu[i], -end[6])
    sums = [[], [], []]
    torsion = []
    for r in model["loads"]:
        factor = case["factors"].get(r["case"], 0)
        if not factor:
            continue
        direction = r["dir"]
        need((r["case"] in GRAVITY) == (direction == "-z"), "gravity load direction")
        if r["type"] == "nodal":
            node, magnitude = nodes[r["node"]], r["P"]
        else:
            m = members[r["member"]]
            node, b = nodes[m["n1"]], nodes[m["n2"]]
            need(r["type"] == "udl" and node["z"] == b["z"] and direction == "-z", "cut load")
            magnitude = r["w"]*math.hypot(b["x"]-node["x"], b["y"]-node["y"])
        if node["z"] < z:
            continue
        j = "xyz".index(direction[1])
        value = factor*magnitude*(1 if direction[0] == "+" else -1)
        sums[j].append(value)
        if j != 2:
            arm = node["xy"[1-j]]-center[1-j]
            torsion.append((1 if j == 1 else -1)*value*arm)
    loads = [math.fsum(t) for t in sums]
    sum_p = math.fsum(pu)
    cmp.near("cutForceKN", -loads[2], sum_p)
    for j in range(2):
        cmp.near("cutForceKN", loads[j], math.fsum(r[7+j] for r in top))
    mz = math.fsum(torsion)
    moment = math.fsum(r[9]+(nodes[m["n2"]]["x"]-center[0])*r[8]
                       -(nodes[m["n2"]]["y"]-center[1])*r[7] for m, r in zip(cols, top))
    cmp.near("cutTorqueKNm", mz, moment)
    cmp.near("offsetTorqueKNm", mz, (5.*loads[1]-7.2*loads[0])*offset)
    # Column weight is lumped at the two ends in the input. The element
    # itself has equal axial force magnitudes. The following two values
    # are a separate, statically equivalent continuous-weight sensitivity.
    weight = math.fsum(24*profiles[m["secId"]]["A"]*h*case["factors"]["D"] for m in cols)
    totals = dict(sumPu=sum_p, sumPuTop=sum_p-weight/2, sumPuBottom=sum_p+weight/2,
                  weight=weight, height=h, torque=mz)
    return cols, nodes, center, loads, totals


def drift(answer, cols, nodes, center, j, cmp):
    """Signed drift of the floor centre, z rotation and extreme grid lines."""
    u = answer["displacements"]
    motions = [u[m["n2"]][j]-u[m["n1"]][j] for m in cols]
    rotations = [u[m["n2"]][5]-u[m["n1"]][5] for m in cols]
    coord = [nodes[m["n2"]]["yx"[j]] for m in cols]
    middle = math.fsum(motions)/len(motions)
    angle = math.fsum(rotations)/len(rotations)
    for d, x, r in zip(motions, coord, rotations):
        cmp.near("rigidPlateRad", r, angle, 1e-10)
        cmp.near("rigidPlateM", d, middle+(1 if j else -1)*angle*(x-center[1-j]), 1e-10)
    edges = [motions[coord.index(fn(coord))] for fn in (min, max)]
    maximum = max(map(abs, motions))
    cmp.near("edgeM", maximum, max(map(abs, edges)), 1e-10)
    return maximum, middle, angle, edges


def q_index(shear, top, height, displacement):
    need(all(finite(v) for v in (shear, top, height, displacement)) and top > 0 and height > 0,
         "Q input")
    if not shear:
        return None
    return top*abs(displacement)/(height*abs(shear))


def q_magnification(q):
    if q is None:
        return None
    need(finite(q) and q >= 0, "invalid stability index")
    # Do not silently truncate an out-of-range value to 1.5.
    return 1/(1-q) if q <= 1/3 else None


def over(a, b, limit):
    return [TRIAL["exceeds"](x, y, limit) for x, y in zip(a["M"], b["M"])]


def collect(model, case, offset, linear_mesh, direct_mesh, results, cmp):
    stories, columns = [], []
    for story in (1, 2, 3):
        cols, nodes, center, loads, totals = cut(model, case, story, results["first"], offset, cmp)
        for j, (direction, axis) in enumerate(DIRECTIONS.items()):
            key = dict(comboId=case["id"], offset=offset, story=story, direction=direction,
                       linearMesh=linear_mesh, directMesh=direct_mesh)
            d, mid, angle, edges = drift(results["lateral"], cols, nodes, center, j, cmp)
            gravity = drift(results["gravity"], cols, nodes, center, j, cmp)
            total = drift(results["first"], cols, nodes, center, j, cmp)
            cmp.near("centreDeltaM", total[1], gravity[1]+mid, 1e-10)
            vu = loads[j]
            q = q_index(vu, totals["sumPu"], totals["height"], d)
            qc = q_index(vu, totals["sumPu"], totals["height"], mid)
            r = dict(**key, **totals, Vu=vu, zeroShear=(vu == 0), delta0=d, delta0Center=mid,
                     delta0Rotation=angle, delta0Edges=edges, deltaGravity=gravity[0], deltaTotal=total[0],
                     deltaGravityCenter=gravity[1], deltaTotalCenter=total[1],
                     Q=q, Qcenter=qc, deltaS=q_magnification(q),
                     Qtop=q_index(vu, totals["sumPuTop"], totals["height"], d),
                     Qbottom=q_index(vu, totals["sumPuBottom"], totals["height"], d),
                     overFive=0, overLimit=0)
            stories.append(r)
            for m in cols:
                k = m["id"]
                out = {name: column_ends(solution, k, axis) for name, solution in results.items()}
                ends = dict(**key, memberId=k, axis=axis, **out)
                for number, factor in (("overFive", 1.05), ("overLimit", 1.4)):
                    flags = over(out["directBase"], out["direct"], factor)
                    r[number] += sum(flags)
                    ends[number] = flags
                columns.append(ends)
    return stories, columns
