"""Reproduce independent benchmark values. Requires OpenSeesPy (tested with engine 3.8.0).

Run from any directory: python verification/opensees/run.py
Lengths and loads use the unit system documented in each function.
"""
import json
import math
from pathlib import Path

import openseespy.opensees as ops
from frame_cases import frame_result
from membrane_cases import elliptic_membrane, wall_period

ROOT = Path(__file__).resolve().parent


def model(ndm, ndf):
    ops.wipe()
    ops.model("basic", "-ndm", ndm, "-ndf", ndf)


def loads():
    ops.timeSeries("Linear", 1)
    ops.pattern("Plain", 1, 1)


def solve_static(increment=1.0, nonlinear=False):
    ops.constraints("Plain")
    ops.numberer("RCM")
    ops.system("UmfPack")
    ops.test("NormDispIncr", 1e-11, 50)
    ops.algorithm("Newton" if nonlinear else "Linear")
    ops.integrator("LoadControl", increment)
    ops.analysis("Static")


def advance(*args):
    if ops.analyze(*args) != 0:
        raise RuntimeError(f"OpenSees analysis failed at {ops.getTime()}")


def cantilever():
    """SB1, m and kN. 2D vertical DOF represents global z, rotation is -Ry."""
    model(2, 3)
    ops.node(1, 0, 0)
    ops.node(2, 3, 0)
    ops.fix(1, 1, 1, 1)
    ops.geomTransf("Linear", 1)
    ops.element("elasticBeamColumn", 1, 1, 2, 0.15, 26700e3, 0.003125, 1)
    loads()
    ops.load(2, 0, -1, 0)
    solve_static()
    advance(1)
    ops.reactions()
    return [1000 * ops.nodeDisp(2, 2), -ops.nodeDisp(2, 3),
            ops.nodeReaction(1, 2), -ops.nodeReaction(1, 3)]


def truss():
    """SB10, m and kN. Axial force is positive in tension."""
    model(2, 2)
    for tag, coords in enumerate([(-3, 4), (4, 3), (0, 0)], 1):
        ops.node(tag, *coords)
    ops.fix(1, 1, 1)
    ops.fix(2, 1, 1)
    ops.uniaxialMaterial("Elastic", 1, 200000e3)
    for tag in (1, 2):
        ops.element("truss", tag, tag, 3, 0.001, 1)
    loads()
    ops.load(3, -10, -20)
    solve_static()
    advance(1)
    ops.reactions()
    return ([ops.eleResponse(tag, "axialForce")[0] for tag in (1, 2)]
            + [1000 * v for v in ops.nodeDisp(3)]
            + ops.nodeReaction(1) + ops.nodeReaction(2))


def vibration():
    """SB8, 256 simply supported Timoshenko elements, kN, m, s."""
    model(2, 3)
    count, span, area = 256, 3, 0.36
    for i in range(count + 1):
        ops.node(i + 1, span * i / count, 0)
        ops.fix(i + 1, 1, int(i in (0, count)), 0)
        ops.mass(i + 1, 0, 2.4 * area * span / count * (0.5 if i in (0, count) else 1), 0)
    ops.geomTransf("Linear", 1)
    for i in range(1, count + 1):
        ops.element("ElasticTimoshenkoBeam", i, i, i + 1, 30e6, 12.5e6, area,
                    0.6**4 / 12, 5 * area / 6, 1)
    return [math.sqrt(v) / (2 * math.pi) for v in ops.eigen(6)]


def frame_modes():
    """SM5, lump half of each member's line mass at each end (kN, m, s)."""
    model(2, 3)
    ops.geomTransf("Linear", 1)
    masses = {}
    members = []
    for level in range(10):
        for column in range(11):
            tag = 1 + 11 * level + column
            ops.node(tag, column * 6.096, level * 3.048)
            masses[tag] = 0
            if level == 0:
                ops.fix(tag, 1, 1, 1)
            else:
                members.append((tag - 11, tag, 3.048))
                if column:
                    members.append((tag - 1, tag, 6.096))
    for i, (a, b, length) in enumerate(members, 1):
        ops.element("elasticBeamColumn", i, a, b, .278709, 20684e3, .008631, 1)
        masses[a] += 143.641 * length / 2
        masses[b] += 143.641 * length / 2
    for tag, mass in masses.items():
        ops.mass(tag, mass, mass, 0)
    return ops.eigen(3)


def cook_panel():
    """SB3, 64 x 64 plane-stress quadrilaterals, N and m."""
    model(2, 2)
    ops.nDMaterial("ElasticIsotropic", 1, 30e9, 1/3)
    n = 64
    def tag(i, j):
        return 1 + (n + 1) * j + i
    for j in range(n + 1):
        for i in range(n + 1):
            s, t = i / n, j / n
            ops.node(tag(i,j), 4.8 * s, 4.4*s + t*(4.4 - 2.8*s))
            if i == 0:
                ops.fix(tag(i,j), 1, 1)
    for j in range(n):
        for i in range(n):
            ops.element("quad", 1+j*n+i, tag(i,j), tag(i+1,j), tag(i+1,j+1), tag(i,j+1),
                        0.2, "PlaneStress", 1)
    loads()
    for j in range(n + 1):
        ops.load(tag(n,j), 0, 1e6/n * (.5 if j in (0,n) else 1))
    solve_static()
    advance(1)
    return [ops.nodeDisp(tag(n,n//2), 2) * 30e9 * .2 / 1e6]


def simply_supported(tension=0, foundation=False):
    """PD1 / SB7, kip and in. Central moment at the left adjoining element end."""
    model(2, 3)
    if foundation:
        n, span, e, area, inertia = 64, 180, 3600, 1296, 139968
    else:
        n, span, e, area, inertia = 32, 300, 30000, 9, 6.75
    ops.geomTransf("PDelta" if tension else "Linear", 1)
    for i in range(n+1):
        ops.node(i+1, i*span/n, 0)
        if i in (0,n):
            ops.fix(i+1, int(i == 0), 1, 0)
        if foundation and 0 < i < n:
            ground = n+2+i
            ops.node(ground, i*span/n, 0)
            ops.fix(ground, 1, 1, 1)
            ops.uniaxialMaterial("Elastic", i, 16.6667*span/n)
            ops.element("zeroLength", ground, ground, i+1, "-mat", i, "-dir", 2)
    loads()
    for i in range(1,n+1):
        ops.element("elasticBeamColumn", i, i, i+1, area, e, inertia, 1)
        if not foundation:
            ops.eleLoad("-ele", i, "-type", "-beamUniform", -.002)
    if foundation:
        ops.load(n//2+1, 0, -500, 0)
    elif tension:
        ops.load(n+1, tension, 0, 0)
    solve_static(.125, nonlinear=bool(tension))
    advance(8)
    moment = abs(ops.eleResponse(n//2,"localForce")[5]) * 4.4482216152605 * .0254
    return [ops.nodeDisp(n//2+1,2)*25.4, moment]


def oscillator(damping):
    """TH1, unit mass, displacement in mm, dt=1/320 s, relative response."""
    model(1, 1)
    ops.node(1, 0)
    ops.node(2, 0)
    ops.fix(1, 1)
    ops.mass(2, 1)
    omega, dt, count = 2 * math.pi, 1 / 320, 1600
    ops.uniaxialMaterial("Elastic", 1, omega**2)
    ops.element("zeroLength", 1, 1, 2, "-mat", 1, "-dir", 1)
    ops.rayleigh(2 * damping * omega, 0, 0, 0)
    accel = [1000 * math.sin(omega * i * dt) for i in range(count + 1)]
    ops.timeSeries("Path", 1, "-dt", dt, "-values", *accel, "-useLast")
    ops.pattern("UniformExcitation", 1, 1, "-accel", 1)
    ops.constraints("Plain")
    ops.numberer("Plain")
    ops.system("BandGeneral")
    ops.algorithm("Linear")
    ops.integrator("Newmark", 0.5, 0.25)
    ops.analysis("Transient")
    peak = 0
    for _ in range(count):
        advance(1, dt)
        peak = max(peak, abs(ops.nodeDisp(2, 1)))
    return peak


def hinge():
    """SP1 corotational cantilever, kip and in. Record all 4-kip increments."""
    model(2, 3)
    for tag, height in [(1, 0), (2, 0), (3, 24)]:
        ops.node(tag, 0, height)
    ops.fix(1, 1, 1, 1)
    ops.fix(2, 1, 1, 0)
    backbone = [1440, .0025, 1920, .04, 480, .055]
    ops.uniaxialMaterial("Hysteretic", 1, *backbone, *[-v for v in backbone], 1, 1, 0, 0)
    ops.element("zeroLength", 1, 1, 2, "-mat", 1, "-dir", 6)
    ops.geomTransf("Corotational", 1)
    ops.element("elasticBeamColumn", 2, 2, 3, 216, 3960, 5832, 1)
    loads()
    ops.load(3, 4, 0, 0)
    solve_static(nonlinear=True)
    steps = []
    for step in range(1, 21):
        advance(1)
        steps.append(dict(step=step, kip=4 * step, inches=ops.nodeDisp(3, 1),
                          radians=abs(ops.nodeDisp(2, 3))))
    return steps


def plate(spec):
    """Quarter plate in N, m. Symmetry planes pass through the plate centre."""
    model(3, 6)
    nx, ny = spec["nx"] // 2, spec["ny"] // 2
    h = 1 / nx
    support, kind, t = spec["support"], spec["load"], spec["t"]
    def tag(x, y):
        return 1 + y * (nx + 1) + x
    for y in range(ny + 1):
        for x in range(nx + 1):
            n = tag(x, y)
            ops.node(n, x * h, y * h, 0)
            outer = x == 0 or y == 0
            fixed = outer and support == "clamped"
            hard = support == "simply-supported-hard"
            ops.fix(n, 1, 1, int(outer), int(fixed or y == ny or (hard and x == 0)),
                    int(fixed or x == nx or (hard and y == 0)), 1)
    ops.section("ElasticMembranePlateSection", 1, 30e9, .3, t, 0)
    for y in range(ny):
        for x in range(nx):
            ops.element("ShellMITC4", 1 + y * nx + x, tag(x,y), tag(x+1,y),
                        tag(x+1,y+1), tag(x,y+1), 1)
    loads()
    if kind == "pressure":
        for y in range(ny + 1):
            for x in range(nx + 1):
                area = h**2 * (.5 if x in (0, nx) else 1) * (.5 if y in (0, ny) else 1)
                ops.load(tag(x,y), 0, 0, 100 * area, 0, 0, 0)
    else:
        ops.load(tag(nx,ny), 0, 0, 25, 0, 0, 0)
    solve_static()
    advance(1)
    w = ops.nodeDisp(tag(nx,ny), 3)
    rigidity = 30e9 * t**3 / (12 * (1 - .3**2))
    return {"wMetres": w, "alpha": w * rigidity / (100 * 2**(4 if kind == "pressure" else 2))}


def main():
    rows = {}
    def record(case, values):
        rows.update({f"{case}-{i:02d}": v for i, v in enumerate(values, 1)})
    record("SB1", cantilever())
    record("SB10", truss())
    record("SB3", cook_panel())
    record("SB2", [elliptic_membrane()])
    record("P3S2", [wall_period(n) for n in (3,6,12,24)])
    record("SB7", simply_supported(foundation=True))
    record("PD1", simply_supported() + simply_supported(tension=20.25))
    record("SM5", frame_modes())
    for case in ("SB9", "SM6", "SR1", "SR2", "SR2b"):
        record(case, frame_result(case))
    record("SB8", vibration())
    record("TH1", [oscillator(.05), oscillator(0)])
    steps = hinge()
    errors = []
    for row in steps[:-1]:
        p = row["kip"]
        theta = .0025*p/60 if p <= 60 else .0025 + (p-60)*.0375/20
        reference = p*24**3/(3*3960*5832) + 24*theta
        errors.append(100*(row["inches"]/reference-1))
    record("SP1", [steps[14]["inches"] * 25.4, steps[14]["radians"],
                   steps[19]["inches"] * 25.4, steps[19]["radians"], max(errors, key=abs)])
    record("SH1", uniaxial_checkpoints())
    plates = {}
    for spec in json.loads((ROOT / "plate-inputs.json").read_text()):
        result = plate(spec)
        plates[spec["id"]] = result
        if spec["nx"] == 48:
            rows[spec["id"].rsplit("/", 1)[0]] = result["alpha"]
    out = dict(engine="OpenSees", version=ops.version(), rows=rows, steps=steps, plates=plates)
    (ROOT / "results.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n", newline="\n")
    ops.wipe()


def uniaxial_checkpoints():
    """SH1 uniaxial M in N mm. Convert plastic rotation to total rotation."""
    stiffness = 1e10
    envelope = [(0, 1e8), (.02, 1.25e8), (.06, 2e7)]
    def material():
        model(1, 1)
        points = [v for plastic,m in envelope for v in (m, plastic + m/stiffness)]
        ops.uniaxialMaterial("HystereticSM", 1, "-posEnv", *points, "-beta", 0)
        ops.testUniaxialMaterial(1)
    def monotonic(theta):
        material()
        ops.setStrain(theta)
        return ops.getStress()
    checkpoints = []
    for plastic in (.01,.02,.04,.08):
        lo,hi = 1e8/stiffness,.1
        for _ in range(45):
            theta = (lo+hi)/2
            moment = monotonic(theta)
            if theta - moment/stiffness < plastic:
                lo = theta
            else:
                hi = theta
        checkpoints.append((theta,moment))
    theta,moment = checkpoints[0]
    monotonic(theta)
    ops.setStrain(theta - .005)
    return [m/1e6 for _,m in checkpoints] + [ops.getStress()/1e6]


if __name__ == "__main__":
    main()
