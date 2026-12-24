"""RC34 length and buckling diagnostics. Not a design implementation.

Python >=3.11, NumPy and SciPy. No network or external solver.
  py -3.11 -I -B -X utf8 tools/elastic/rc34-length.py \
      --run RUN --report NEW_FILE.json
Requires the original synthetic detail C input. Existing reports are never replaced.
"""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import runpy
import sys

for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS",
            "NUMEXPR_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
    os.environ[key] = "1"

import numpy as np
import scipy
from scipy.linalg import cholesky, eigh
from scipy.optimize import brentq
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import eigsh

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
TOOLS = ROOT / "tools" / "elastic"
SWAY = runpy.run_path(str(TOOLS / "rc34-sway.py"))
F, EN = SWAY["FRAME"], SWAY["ENERGY"]
check, norm = F["need"], F["maximum"]
SOURCE = "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948"
CODESHA = "bad8aea615382f08f745aeb79e50671f831873428e5c231584b33594928b8cc3"
PUBLICSHA = "a278a7529bf5e54a07a13af254ef1d0e956a51ac64ec5d3c9c0a907d2ad20d2d"
AXES = ("X", "Y")
LEVELS = (1, 2, 3)
METHODS = ("chart", "legacy")
KDS = "https://www.kcsc.re.kr/standardCode/viewer/KDS%2014%2020%2020%3A2022-01-13"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_bytes(), object_pairs_hook=EN["unique"])


def bounds(values):
    values = list(values)
    return [float(min(values)), float(max(values))]


def provenance(book, review, mirrors):
    standard = ROOT / "verification/evidence/phase24/kcsc/KDS-142020-official.json"
    check(digest(standard) == CODESHA, "unrecognized KDS 14 20 20 source")
    local = read(standard)[0]
    check(str(local["version"]) == "2022" and len(local["list"]) == 360, "KDS source edition")
    if mirrors is not None:
        check(digest(mirrors) == PUBLICSHA, "public capture hash")
        upstream = read(mirrors)["result"]["document"]
        check([v["full_content"] for v in upstream] == [v["contents"] for v in local["list"]],
              "KCSC public capture differs")
    files = [book, review, Path(__file__), standard]
    files += [TOOLS / name for name in ("rc31-book.py", "rc34-influence.py", "rc34-energy.py", "rc34-sway.py")]
    return dict(sha256={f.name: digest(f) for f in files}, python=sys.version.split()[0],
                numpy=np.__version__, scipy=scipy.__version__, blasThreads=1,
                officialRows=360, verifiedPublicCaptureSHA256=PUBLICSHA if mirrors is not None else None,
                citations=dict(
                    kds2022=KDS, kdsSections="1.5, 4.4.1-2, 4.4.4-7, Eqs. 4.4-1 through 4.4-14",
                    chart="AISC 360-16 Commentary C-A-7-2, diagnostic only",
                    chartURL="https://user.eng.umd.edu/~ccfu/ref/a360-16-spec-and-commentary.pdf#page=627",
                    legacy="Korean concrete design standard 2007, 6.5.2(7), Eqs. 6.5.4-5, diagnostic only",
                    legacyURL="https://www.codil.or.kr/filebank/construction/DC/CIGCDC810005/CIGCDC810005.pdf#page=105",
                    shearColumn="https://www.sciencedirect.com/science/article/abs/pii/S0997753816303096",
                    modeCaveat="https://www.dlubal.com/en/support-and-learning/support/knowledge-base/001347"))


def rigidity(f, member):
    """Recover the in-plane cracked EI exactly from opposite end rotations."""
    _, k, _, length, *_ = f.data[member]
    return float((k[5, 5] - k[5, 11]) * length / 2)


def joint_ratio(f, axis, node):
    """Centerline G. Only the in-plane beam strong axis contributes."""
    if node in f.fixed:
        return 0.0   # exact ideal fixed base, no foundation springs in the Book

    def connected(ids):
        return sum(rigidity(f, name) / f.data[name][3] for name in ids
                   if node in (f.members[name]["n1"], f.members[name]["n2"]))

    top = connected(f.columns)
    bottom = connected([k for k in f.beams if k.startswith("B" + axis)])
    check(top > 0 and bottom > 0, "unsupported in-plane moment joint")
    return top / bottom


def chart(a, b):
    """AISC 360-16 Commentary C-A-7-2 with q=pi/k in (0,pi].

    Multiply through by sin(q)/q to avoid the apparent pole at pi/2.
    """
    if a == b == 0:
        return 1.0

    def fun(q):
        sinc = math.sin(q) / q if q else 1.0
        return (a * b * q * q - 36) * sinc - 6 * (a + b) * math.cos(q)

    q = brentq(fun, 0.0, math.pi, xtol=1e-14)
    check(abs(fun(q)) / (36 + 6 * (a+b) + a*b*q*q) < 1e-12 and q > 0, "chart residual")
    return math.pi / q


def legacy(a, b):
    """2007 Korean concrete design standard Eqs. 6.5.4 and 6.5.5."""
    g = (a + b) / 2
    return (1 - g / 20 if g < 2 else .9) * math.sqrt(1 + g)


def pc_basis(f, model):
    """A check of both 4.4-7 and 4.4-8 with beta_ds=0 from this fixture."""
    items = {r["memberId"]: r for r in model["designDetails"]["reinforcement"]}
    materials = {r["id"] + "@" + str(r["version"]): r for r in model["materials"]}
    out = {}
    for c in f.columns:
        _, k, R, L, h, Ec, _ = f.data[c]
        check(np.allclose(R[:3, :3], [[0, 0, 1], [1, 0, 0], [0, 1, 0]]), "local axes")
        check(abs(rigidity(f, c) / (Ec * h**4 / 12) - .7) < 1e-12, "column stiffness")
        check(abs((k[4, 4] - k[4, 10]) * L / 2 - rigidity(f, c)) < 1e-7, "both axes")
        item = items[c]
        Es = materials[item["barMaterialId"]]["elastic"]["E"] * 1000
        bars = item["bars"]
        check(len(bars) == 16 and all(b["designation"] == "D19" for b in bars)
              and item["lateralSustainedRatio"] == 0, "only unsustained lateral pilot")
        for axis, local in zip(AXES, ("y", "z")):
            # X lateral displacement bends a column in local y and about local z.
            # Each nominal bar area is represented by an equal-area circle.
            Ipoint = sum(b["nominalArea"] * b[local] ** 2 for b in bars)
            Ise = Ipoint + sum(b["nominalArea"] ** 2 / (4 * math.pi) for b in bars)
            gross = Ec * h**4 / 12
            v = dict(EcIg=gross, EcMPa=Ec/1000, EsMPa=Es/1000, Ise=Ise, pointIse=Ipoint,
                     ei7=.2 * gross + Es * Ise, ei7point=.2 * gross + Es * Ipoint, ei8=.4 * gross,
                     eiFrame=.7 * gross, r=.3 * h, betaDs=0.0)
            if axis in out:
                check(all(abs(v[k] - out[axis][k]) < 1e-8 for k in v), "unequal column data")
            out[axis] = v
    for b in f.beams:
        h, E = f.data[b][4:6]
        check(abs(rigidity(f, b) / (E * .26 * h**3 / 12) - .35) < 1e-12, "beam stiffness")
    return out


def reference_column(frame):
    """An independent continuum check for the planar geometric element.

    Integrating EI theta'^2 + S(v'-theta)^2 - P v'^2 gives the Engesser
    column. Use pinned ends, free tip, and free translation with guided tip.
    """
    _, k0, _, L, h, E, _ = frame.data["C100"]
    EI = rigidity(frame, "C100")
    S = (5 / 6) * E / (2 * 1.2) * h**2
    out = {}
    for name, kfactor, fixed in [("pins", 1, (0, -2)), ("cantilever", 2, (0, 1)),
                                 ("fixedGuided", 1, (0, 1, -1))]:
        euler = math.pi**2 * EI / (kfactor * L)**2
        exact = euler / (1 + euler / S)
        errors = []
        for d in (4, 8, 16, 32):
            k, g = EN["element"](k0, L, d)
            j = np.ix_([1, 5, 7, 11], [1, 5, 7, 11])
            K = np.zeros((2*d+2,)*2)
            G = np.zeros_like(K)
            for n in range(d):
                sl = slice(2*n, 2*n+4)
                K[sl, sl] += k[j]
                G[sl, sl] += g[j]
            keep = np.delete(np.arange(len(K)), list(fixed))
            U = np.ix_(keep, keep)
            value = 1 / eigh(G[U], K[U], eigvals_only=True)[-1]
            errors.append(float(value/exact-1))
        check(all(abs(a) > abs(b) for a, b in zip(errors, errors[1:]))
              and abs(errors[-1]) < 1e-4, "single-column convergence")
        out[name] = dict(equivalentK=kfactor, eulerKN=euler, engesserKN=exact,
                         relativeErrorByDiv4_8_16_32=errors)
    check(chart(0, 0) == 1 and abs(chart(0, 1e10)-2) < 1e-8
          and abs(legacy(2, 2) - .9 * math.sqrt(3)) < 1e-14, "reference chart limits")
    return out


def geometry(f, m, basis):
    model = SWAY["verify_geometry"](f, m)
    rows = {}
    for (floor, axis), info in model.items():
        group = SWAY["columns"](f, floor)
        H, clear = info["heightM"], info["faceClearM"]
        b = basis[axis]
        # The beam faces are hypothesized lateral supports, not confirmed field geometry.
        row = dict(story=floor, axis=axis, columns=group, centerM=H, clearM=clear,
                   kAt22Clear=22*b["r"]/clear, kAt22Center=22*b["r"]/H, joints=[])
        group_by_ratio = {}
        for c in group:
            a, z = [joint_ratio(f, axis, f.members[c][node]) for node in ("n1", "n2")]
            group_by_ratio.setdefault((a, z), []).append(c)
        for (a, z), cs in group_by_ratio.items():
            # Vary the assumed in-plane beam EI/L only inside the chart equation.
            # A design change would require new loads, stiffness and analysis.
            k0 = chart(a, z)
            gamma = brentq(lambda t: chart(a/t, z/t)-row["kAt22Clear"], 1, 100, xtol=1e-13)
            check(abs(chart(a/gamma, z/gamma)*clear/b["r"]-22) < 1e-10, "stiffness threshold")
            row["joints"].append(dict(columns=cs, Gi=a, Gj=z, chart=k0, legacy=legacy(a, z),
                        chartLengthAt22M=22*b["r"]/k0, chartBeamMultiplierAt22=gamma,
                        chartBeamFractionOfGrossAt22=.35*gamma,
                        chartSlendernessAtGrossBeam=chart(.35*a, .35*z)*clear/b["r"]))
        for method in METHODS:
            ks = [joint[method] for joint in row["joints"] for _ in joint["columns"]]
            check(len(ks) == 6 and min(ks) >= 1, "sway chart input")
            row[method] = {}
            for kind, length in (("clear", clear), ("center", H)):
                slenderness = [v * length / b["r"] for v in ks]
                coefficient = math.pi**2 * sum(1 / (v*length)**2 for v in ks)
                row[method][kind] = dict(klOverR=bounds(slenderness), over22=sum(t > 22 for t in slenderness),
                    sumPc7KN=b["ei7"]*coefficient, sumPc8KN=b["ei8"]*coefficient,
                    sumPc7PointKN=b["ei7point"]*coefficient)
        rows[floor, axis] = row
    return rows


class Buckling:
    """Use geometric energy of columns only. K always includes all 39 members."""

    def __init__(self, f, div):
        self.f = f
        self.mesh = mesh = EN["Mesh"](f, div)
        self.columns = {}
        # Assemble geometric contributions from the two different slope fields.
        # Reconstruct the transformations separately from the mesh's sparse arrays.
        for member, (ids, k, R, L, *_) in f.data.items():
            if member not in f.columns:
                continue
            _, g = EN["element"](k, L, div)
            idx = list(f.data).index(member)
            for axis, ab in (("X", [1, 5, 7, 11]), ("Y", [2, 4, 8, 10])):
                left = np.zeros((6, mesh.size))
                left[:, :63] = f.F[ids[:6]]
                rows, cols, data = [], [], []
                for n in range(div):
                    right = np.zeros_like(left)
                    if n == div - 1:
                        right[:, :63] = f.F[ids[6:]]
                    else:
                        start = 63 + 6 * (idx * (div-1) + n)
                        right[:, start:start+6] = np.eye(6)
                    t = np.vstack([left, right])
                    dofs = np.flatnonzero(np.any(t, axis=0))
                    B = R[ab] @ t[:, dofs]
                    q = B.T @ g[np.ix_(ab, ab)] @ B
                    rows.extend(np.repeat(dofs, len(dofs)))
                    cols.extend(np.tile(dofs, len(dofs)))
                    data.extend(q.ravel())
                    left = right
                unit = coo_matrix((data, (rows, cols)), shape=mesh.K.shape).tocsc()
                self.columns[member, axis] = (mesh.scale @ unit @ mesh.scale).tocsc()
        check(len(self.columns) == 36, "column-axis operators")
        self.max_geometric_error = self.max_eigen_error = self.max_orthogonal_error = 0.0

    def matrices(self, P):
        active = [P[i] if c in self.f.columns else 0.0 for i, c in enumerate(self.f.data)]
        by_name = dict(zip(self.f.data, active))
        check(min(by_name[c] for c in self.f.columns) > 0, "tension outside study")
        groups = {(level, axis): sum(by_name[c] * self.columns[c, axis]
                  for c in SWAY["columns"](self.f, level)) for level in LEVELS for axis in AXES}
        G = self.mesh.geometric(np.array(active))
        error = float(np.max(np.abs(G - sum(groups.values()))) / np.max(np.abs(G)))
        check(error < 1e-10, "directional decomposition of geometric stiffness")
        self.max_geometric_error = max(error, self.max_geometric_error)
        return G, groups

    def solve(self, G, count=1):
        mesh = self.mesh
        start = np.sin(np.arange(mesh.size, dtype=float) + 1.0)
        roots, modes = eigsh(G, k=count, M=mesh.K, Minv=mesh.inverse,
                             which="LA", tol=1e-12, v0=start)
        order = np.argsort(-roots)
        modes = modes[:, order]
        metric = modes.T @ (mesh.K @ modes)
        orth = norm(metric-np.eye(count))
        check(orth < 1e-8, "K normalization")
        self.max_orthogonal_error = max(self.max_orthogonal_error, orth)
        out = []
        for vector in modes.T:
            rho = float(vector @ (G @ vector) / (vector @ (mesh.K @ vector)))
            residual = G @ vector - rho * (mesh.K @ vector)
            error = math.sqrt(abs(residual @ mesh.solve(residual))) / rho
            check(0 < rho < 1 and error < 1e-8, "eigenpair residual or instability")
            self.max_eigen_error = max(self.max_eigen_error, error)
            out.append((rho, vector))
        return out

    def verify_top(self, G, rho):
        # On the chosen finite mesh, a Cholesky check gives floating-point
        # evidence that a nearby upper value exceeds the largest rho.
        cholesky((rho+1e-10) * self.mesh.dense - G.toarray(), lower=True, overwrite_a=True)

    def shape(self, x, groups):
        energy = np.array([[float(x @ (groups[s, a] @ x)) for a in AXES] for s in LEVELS])
        check(np.min(energy) >= -1e-13, "negative component energy")
        energy /= energy.sum()
        d = (self.mesh.scale @ x)[:63].reshape((3, 21))[:, :3]
        radii = []
        for c in SWAY["columns"](self.f, 1):
            radii.append(self.f.coords[self.f.members[c]["n2"]][:2])
        center = np.mean(radii, axis=0)
        radius = math.sqrt(np.mean([np.linalg.norm(pt-center)**2 for pt in radii]))
        drift = np.diff(d, axis=0, prepend=np.zeros((1, 3)))
        drift[:, 2] *= radius
        components = (drift**2).sum(axis=0)
        components /= components.sum()
        dominant = ("X", "Y", "Rz")[int(np.argmax(components))]
        return dict(direction=dominant, meanSquareDriftShareXYRz=components.tolist(),
                    geometricEnergyShareByStoryXY=energy.tolist())


def delta(pu, pc):
    check(0 < pu < .75 * pc, "nonpositive magnification denominator")
    return 1 / (1 - pu / (.75*pc))


def fitted(P, rho, g, b):
    """Hypothetical inverse Euler conversion, no assignment of member k.

    Under proportional load scaling each column is forced to reach the
    same eigen-factor. The resulting Pc sum is algebraically predetermined.
    """
    P = np.asarray(P, dtype=float)
    Le = math.pi * np.sqrt(b["eiFrame"] * rho / P)
    ratio = Le / b["r"]
    k = Le / g["clearM"]
    pc = (math.pi**2 * b["ei8"] / Le**2).sum()
    algebra = b["ei8"] / b["eiFrame"] * P.sum() / rho
    check(abs(pc/algebra-1) < 1e-11, "inverse identity")
    return dict(k=bounds(k), klOverR=bounds(ratio), over22=int(np.count_nonzero(ratio > 22)),
                belowK1=int(np.count_nonzero(k < 1)), delta8=float(delta(P.sum(), pc)),
                equivalentLengthM=float(math.sqrt(len(P) / np.sum(1 / Le**2))))


def compress_fit(entries):
    return dict(k=[min(x["k"][0] for x in entries), max(x["k"][1] for x in entries)],
                klOverR=[min(x["klOverR"][0] for x in entries), max(x["klOverR"][1] for x in entries)],
                over22=sum(x["over22"] for x in entries), belowK1=sum(x["belowK1"] for x in entries),
                delta8=bounds(x["delta8"] for x in entries),
                inverseRmsLengthM=bounds(x["equivalentLengthM"] for x in entries))


def nonuniqueness(buckling, P, axis_geometry, basis):
    """A mathematical counterexample. Vary one Kg component, never the input.

    rho=max(v.T G v / v.T K v). If eta is one column's share at a maximizing
    mode, reducing just that column's P to e*P gives
      (1-(1-e)*eta)*rho <= rho_e <= rho.
    This bound follows by testing the old mode and using positive semidefiniteness.
    The forced member length diverges as e tends to zero if eta<1.
    """
    G, groups = buckling.matrices(P)
    rho, mode = buckling.solve(G)[0]
    member, axis, factor = "C300", "Y", .01
    p = float(P[list(buckling.f.data).index(member)])
    Gi = p * sum(buckling.columns[member, a] for a in AXES)
    eta = float((mode @ (Gi @ mode))/(mode @ (G @ mode)))
    rho_new = buckling.solve(G-(1-factor)*Gi)[0][0]
    lower = 1-(1-factor)*eta
    check(0 < eta < 1 and lower-1e-11 <= rho_new/rho <= 1+1e-11, "Rayleigh witness")
    g = axis_geometry[3, axis]
    k = math.pi*math.sqrt(basis[axis]["eiFrame"]*rho/p)/g["clearM"]
    new_k = k*math.sqrt(rho_new/(rho*factor))
    return dict(case="ULS-G1", member=member, axis=axis, initialPuKN=p, geometricWorkShare=eta,
                changedGeometricComponentFactor=factor, lambdaBefore=1/rho, lambdaAfter=1/rho_new,
                lambdaRatioBounds=[1,1/lower], forcedKBefore=k, forcedKAfter=new_k,
                forcedKRatioBounds=[math.sqrt(lower/factor),1/math.sqrt(factor)],
                actualLoadCase=False, designTransferAllowed=False)


def compute_modes(f, states, app, basis, geo):
    history = {}
    slender = {(kind, floor, a): [] for kind in ("all", "direction", "storyDirection")
               for floor in LEVELS for a in AXES}
    summary = {}
    axialrows = []
    for div in (1, 4, 8):
        buckling = Buckling(f, div)
        results = {}
        for (cid, method), P in states.items():
            G, groups = buckling.matrices(P)
            detailed = div == 8 and method == "linear"
            modes = buckling.solve(G, 3 if detailed else 1)
            rho, x = modes[0]
            results[cid, method] = dict(rho=rho, amplification=1/(1-rho))
            if not detailed:
                continue
            loads = {n: float(P[k]) for k, n in enumerate(f.data) if n in f.columns}
            shape = buckling.shape(x, groups)
            row = dict(combo=cid, PuKN=[loads[c] for c in f.columns],
                       firstThreeFactors=[1/r for r, _ in modes], dominant=shape["direction"],
                       firstModeDriftShare=shape["meanSquareDriftShareXYRz"],
                       firstModeEnergy=shape["geometricEnergyShareByStoryXY"], directional={})
            factors = [f.data[n][3] * math.sqrt(p/rigidity(f, n)) for n, p in loads.items()]
            row["alignmentSpread"] = max(factors)/min(factors)
            for a in AXES:
                Gaxis = sum(groups[level, a] for level in LEVELS)
                direction = buckling.solve(Gaxis)[0][0]
                local = [buckling.solve(groups[s, a])[0][0] for s in LEVELS]
                check(max(local) <= direction + 1e-12 and direction <= rho + 1e-12,
                      "monotone PSD direction and story subsets")
                row["directional"][a] = [1/direction] + [1/v for v in local]
                for floor in LEVELS:
                    g = geo[floor, a]
                    p = [loads[n] for n in g["columns"]]
                    for kind, r in (("all", rho), ("direction", direction), ("storyDirection", local[floor-1])):
                        slender[kind, floor, a].append(fitted(p, r, g, basis[a]))
            axialrows.append(row)
        peak = max(results, key=lambda key: results[key]["rho"])
        G, groups = buckling.matrices(states[peak])
        modes = buckling.solve(G, 3)
        buckling.verify_top(G, modes[0][0])
        shapes = [dict(lambdaCr=1/rho, **buckling.shape(x, groups)) for rho, x in modes]
        item = dict(degrees=buckling.mesh.size, states=len(states), minLambda=1/results[peak]["rho"],
                    maxLambda=1/min(x["rho"] for x in results.values()),
                    governing=dict(combo=peak[0], method=peak[1]), modes=shapes,
                    maxEigResidual=buckling.max_eigen_error,
                    maxOrthogonalityError=buckling.max_orthogonal_error,
                    geometricDecompositionError=buckling.max_geometric_error,
                    elasticCondensationError=buckling.mesh.elastic_error)
        if div == 1:
            item["application"] = EN["compare_app"](results, app, SOURCE)
        else:
            old = history[max(history)]
            item["maxRelativeChangeFromPrevious"] = max(abs(old[t]["rho"] / results[t]["rho"] - 1)
                                                       for t in results)
            check(all(results[t]["rho"] + 1e-12 >= old[t]["rho"] for t in results), "refinement direction")
        if div == 8:
            witness = nonuniqueness(buckling, states["ULS-G1", "linear"], geo, basis)
        summary[div] = item
        history[div] = results
        del buckling

    check(len(axialrows) == 18, "first-order mode coverage")
    final = history[8]
    drift = max(abs(final[c, "linear"]["rho"]/final[c, "direct"]["rho"]-1) for c in f.cases)
    fits = {}
    for kind in ("all", "direction", "storyDirection"):
        cells = {str(s)+a: compress_fit(slender[kind, s, a]) for s in LEVELS for a in AXES}
        sample = [v for s in LEVELS for a in AXES for v in slender[kind, s, a]]
        fits[kind] = dict(perStory=cells, total=compress_fit(sample))
    return dict(meshes=summary, inverseFits=fits, algebraWitness=witness,
                firstOrderPuRangeKN=bounds(p for r in axialrows for p in r["PuKN"]),
                linearDirectMaxRelativeLambdaDifference=drift,
                firstOrderColumns=f.columns, firstOrderRows=axialrows,
                dimensionlessLoadingSpread=bounds(v["alignmentSpread"] for v in axialrows),
                firstDirections={k: sum(v["dominant"] == k for v in axialrows) for k in ("X", "Y", "Rz")})


def over(base, altered, factor):
    return bool(abs(altered)-factor*abs(base) > 1e-9 * (1+max(abs(base), abs(altered))))


def counts(pairs):
    pair = list(pairs)
    present = [(abs(y/x), label) for label, x, y in pair if abs(x) > 1e-9]
    peak = max(present)
    return dict(count=len(pair), over105=sum(over(x, y, 1.05) for _, x, y in pair),
                over140=sum(over(x, y, 1.4) for _, x, y in pair),
                firstNearZero=sum(abs(x) <= 1e-9 for _, x, _ in pair),
                ratioWhenResolved=peak[0], ratioControl=peak[1],
                maxAbsoluteIncrement=max(abs(y-x) for _, x, y in pair))


def crossing(v, g, source):
    """Freeze all k_i, then change the common clear length algebraically."""
    first, ms = v["first"], v[source]
    if abs(first) <= 1e-9 or abs(ms) <= 1e-9:
        return None
    target = 1 + (1.4*abs(first)-math.copysign(1,ms)*first)/abs(ms)
    check(abs(abs(first+(target-1)*ms) - 1.4*abs(first)) < 1e-8, "signed threshold")
    lengths = {}
    for name, current in v["factors"].items():
        if "-clear-" not in name or name.endswith("Point"):
            continue
        # (1 - 1/delta) = sumPu/(0.75 sumPc), proportional to lu^2.
        lengths[name] = g["clearM"] * math.sqrt((1-1/target)/(1-1/current))
    return dict(delta140=target, lengthsAt140M=lengths)


def compare_ends(f, packet, input_states, stock):
    direct = F["index"](packet["direct"]["responses"])
    linear = F["index"](packet["linear"]["responses"])
    reported = SWAY["row_index"](packet["restraint"]["rows"])
    load_sources = {r["id"]: f.baseline({"factors": {r["id"]: 1}})[:2]
                    for r in stock["model"]["loadCases"]}
    origin = SWAY["displacement_split"](f)
    geometry = stock["geometry"]
    cache, errors, states, rows, stories = {}, {}, {}, [], []
    maxN = {"linear": 0.0, "direct": 0.0}
    for cid, case in f.cases.items():
        d = direct[cid]["mesh"]["divisions"]
        if d not in cache:
            cache[d] = SWAY["Response"](f, d)
        u, first, second, _ = SWAY["checked_response"](f, case, cache[d], linear[cid],
                                                       packet["physical"][cid], errors)
        for method, solved in (("linear", first), ("direct", second)):
            p = np.array([solved[c][0] if c in solved else 0 for c in f.data])
            check(norm(p-input_states[cid, method]) < 1e-6, "actual axial field mismatch")
            maxN[method] = max(maxN[method], norm(p-input_states[cid, method]))
            states[cid, method] = p
        split = origin(u)
        factors = {k: (m, *load_sources[k]) for k, m in case["factors"].items()}
        for (level, axis), info in geometry.items():
            key = cid, level, axis
            cols, H = info["columns"], info["centerM"]
            cut = SWAY["cut"](f, case, cols)
            pu = float(-cut[2])
            for field in (first, second):
                check(abs(pu-sum(field[c][0] for c in cols)) < 1e-6, "story compression")
            Vu = float(cut[AXES.index(axis)])
            drift = {k: SWAY["drift"](f, cols, axis, mult*ul) for k, (mult, ul, _) in factors.items()}
            delta0 = sum(t for k, t in drift.items() if k not in SWAY["GRAVITY"])
            q = pu * abs(delta0)/(abs(Vu)*H) if Vu else None
            previous = reported[key]["q"]
            check((previous is None and q is None) or
                  (q is not None and previous is not None and abs(previous-q) < 1e-10), "observed Q")
            mults = {}
            for method in METHODS:
                for length in ("clear", "center"):
                    for basis in ("7", "8", "7Point"):
                        capacity = info[method][length]["sumPc"+basis+"KN"]
                        mults[f"{method}-{length}-{basis}"] = delta(pu, capacity)
            stories.append(dict(combo=cid, story=level, axis=axis, sumPuKN=pu, V=Vu, q=q,
                                factors=mults))
            expected = {(z["id"], z["x"]): z for z in reported[key]["exceptions"]}
            for member in cols:
                for side in (0, 1):
                    first_m, second_m = [SWAY["end_value"](actions[member], axis, side)
                                         for actions in (first, second)]
                    by_load = {k: scale*SWAY["end_value"](field[member], axis, side)
                               for k, (scale, _, field) in factors.items()}
                    check(abs(sum(by_load.values())-first_m) < 1e-7, "first-order load decomposition")
                    ms_load = sum(m for k, m in by_load.items() if abs(drift[k]) > 1e-10)
                    held, *released = [SWAY["end_value"](split[member][:, i], axis, side) for i in range(4)]
                    ms_release = sum(released)
                    check(abs(held+ms_release-first_m) < 1e-7, "first-order release decomposition")
                    if over(first_m, second_m, 1.05):
                        r = expected.pop((member, side*H))
                        check(abs(first_m-r["first"]) < 1e-7 and abs(second_m-r["second"]) < 1e-7,
                              "direct exception disagreement")
                    label = "/".join((cid, member, axis, "j" if side else "i"))
                    rows.append(dict(key=label, combo=cid, story=level, axis=axis, member=member,
                                     end="j" if side else "i", q=q, first=first_m, direct=second_m,
                                     msLoad=ms_load, msRelease=ms_release, factors=mults))
            check(not expected, "incomplete direct exceptions")
    check(len(rows) == 1296 and len(stories) == 108, "coverage")
    undefined = [s for s in stories if s["q"] is None]
    known = [s for s in stories if s["q"] is not None]
    focus = [v for v in rows if over(v["first"], v["direct"], 1.05)]
    check(len(undefined) == 60 and len(focus) == 8 and sum(r["q"] is None for r in focus) == 6,
          "observed pilot checks")
    comparison = {}
    for method in stories[0]["factors"]:
        peak = max(stories, key=lambda s:s["factors"][method])
        comparison[method] = dict(delta=bounds(s["factors"][method] for s in stories),
                    undefinedQPeak=max(s["factors"][method] for s in undefined),
                    governing={k:peak[k] for k in ("combo", "story", "axis", "sumPuKN")})
        for split in ("msLoad", "msRelease"):
            comparison[method][split] = counts(
                (r["key"], r["first"], r["first"]+(r["factors"][method]-1)*r[split]) for r in rows
            )
    evidence = []
    for v in focus:
        row = {key:z for key, z in v.items() if key != "factors"}
        row["diagnostic"] = {mode:dict(delta=d,
                byLoad=v["first"]+(d-1)*v["msLoad"],
                byRelease=v["first"]+(d-1)*v["msRelease"])
                for mode, d in v["factors"].items() if "-clear-" in mode and not mode.endswith("Point")}
        g = geometry[v["story"], v["axis"]]
        row["fixedKThreshold"] = {source:crossing(v, g, source) for source in ("msLoad", "msRelease")}
        evidence.append(row)
    for (s, a), g in geometry.items():
        g["sumPuKN"] = bounds(t["sumPuKN"] for t in stories if t["story"] == s and t["axis"] == a)
        for k in METHODS:
            for L in ("clear", "center"):
                target = g[k][L]
                for b in ("7", "8"):
                    target["delta"+b] = [delta(x, target["sumPc"+b+"KN"]) for x in g["sumPuKN"]]
    summary = dict(strengthCases=len(f.cases), measuredQCount=len(known), undefinedQCount=len(undefined),
                   measuredDeltaQ=bounds(1/(1-s["q"]) for s in known),
                   maxAxialDifferenceKN=maxN, maxResponseDifferences=errors,
                   directEndCounts=counts((v["key"], v["first"], v["direct"]) for v in rows),
                   directFivePercentWithoutQ=sum(v["q"] is None for v in focus),
                   endDiagnostics=comparison, directExceptions=evidence)
    return states, summary


def summarize(geo):
    return {method:dict(
                k=bounds(j[method] for v in geo.values() for j in v["joints"]),
                clearSlenderness=bounds(x for v in geo.values() for x in v[method]["clear"]["klOverR"]),
                centerSlenderness=bounds(x for v in geo.values() for x in v[method]["center"]["klOverR"]),
                over22Clear=sum(v[method]["clear"]["over22"] for v in geo.values()),
                over22Center=sum(v[method]["center"]["over22"] for v in geo.values()))
                for method in METHODS}


def verify(args):
    book = args.run / "detail-book.json"
    review = args.run / "detail-review.json"
    model, source = F["read_book"](book)
    check(source == SOURCE, "only the original public C detail is supported")
    p = read(review)
    check(p["version"] == "rc34-kds-candidate-v1" and p["sourceHash"] == source and
          p["designTransferAllowed"] is p["selected"] is p["direct"]["designTransferAllowed"] is
          p["restraint"]["designTransferAllowed"] is False, "unverified or qualified review")
    check(p["direct"]["summary"]["ngByCheck"]["rc-stability"] == 692, "expected direct findings")
    results = dict(version="rc34-length-study-v1", sourceHash=source, methodReviewRequired=True,
                   designTransferAllowed=False, kAccepted=False, bracingAccepted=False,
                   directStabilityRetained=692, units=dict(force="kN", length="m", moment="kN.m", EI="kN.m2"),
                   provenance=provenance(book, review, args.capture))
    f = F["Frame"](model)
    states, _ = EN["axial_states"](f, p, source)
    basis = pc_basis(f, model)
    geo = geometry(f, model, basis)
    results["columnChecks"] = reference_column(f)
    results["sectionBasis"] = basis
    assembled, results["endStudy"] = compare_ends(f, p, states, dict(model=model, geometry=geo))
    results["lengthSummary"] = summarize(geo)
    all_joints = [j for group in geo.values() for j in group["joints"]]
    results["chartOnlyStiffness"] = dict(
        gammaAt22=bounds(j["chartBeamMultiplierAt22"] for j in all_joints),
        equivalentGrossBeamFraction=bounds(j["chartBeamFractionOfGrossAt22"] for j in all_joints),
        axesAbove22AtGross=sum(len(j["columns"]) for j in all_joints if j["chartSlendernessAtGrossBeam"]>22))

    results["geometry"] = list(geo.values())
    results["buckling"] = compute_modes(f, assembled, p["energy"], basis, geo)
    results["reading"] = [
        "Public synthetic C only, original 18 strength combinations. No site, foundation or detailing certification.",
        "KDS 14 20 20:2022 4.4.1: non-braced k*lu/r <= 22 is an omission screen. r=0.3h. 4.4.7(4) requires k>=1 and 4.4.4 stiffness.",
        "Face clearance assumes centered beams provide directional restraint. A fixed support is at the lowest modeled node. Centerline spans in the same k check are alternate sensitivities only.",
        "G=sum(EI/L)columns / sum(EI/L)in-plane beams at centerline joints. G=0 at perfectly fixed feet. Frame EI=0.7EcIg columns, 0.35EcIg beams.",
        "chart and legacy are external diagnostics, not KDS 2022 prescriptions. Actual L*sqrt(P/EI) is unequal, shear and 3D coupling exist, equal end rotations and simultaneous buckling are unverified.",
        "KDS 4.4-14 at frozen k: delta=1/(1-sumPu/(0.75 sumPc)). Pc=pi^2 EI/(k*lu)^2. beta_ds=0 in this example. 7 uses 0.2EcIg+EsIse, 8 uses 0.4EcIg. 7Point neglects each bar's own inertia.",
        "Both moment splits are sensitivities. msLoad sums first-order moments from load patterns producing drift above 1e-10 m. msRelease uses kinematic release of all three rigid-floor motions per story.",
        "Signed end M=Mfirst+(delta-1)*Ms. No denominator floor. Threshold tolerance=1e-9*(1+max(|first|,|test|)). No interior curvature or beam-force checks are replaced by end comparisons.",
        "Global buckling solves Kg u = rho K u. lambdaCr=1/rho for proportional scaling of a frozen positive column field. First-order basis plus a frozen direct-field cross-check. No beam geometric work.",
        "All 39 members contribute elastic stiffness. Directional reductions retain full K and only X or Y column slope work. Row directional vectors are lambda for all floors, then floors 1, 2, 3 individually.",
        "Mode labels use average squared floor drift components X,Y,Rz*rootMeanSquareRadius. Energy shares use geometric work by story and by direction. No mode-derived assignment to a specific column.",
        "Inverse fits force all columns to the same selected eigen multiplier: Le_i=pi*sqrt(0.7EcIg/(lambdaCr*Pu_i)). kfit=Le_i/lu_i. The global fit is repeated for X and Y as a diagnostic only.",
        "Forced fit makes sumPc8=(0.4/0.7)*lambdaCr*sumPu by construction. A resulting equal magnifier across stories is an algebraic identity, not independent evidence. kfit is never clamped or adopted.",
        "Other diagnostics freeze k for end thresholds, or freeze geometry and scale only beam rigidity within a chart. Neither path models a physical redesign.",
        "The algebra witness scales one column geometric term only. It is a matrix perturbation with a Rayleigh bound, not a new physical combination.",
        "Unknown Q stays unknown. 4.4.5 classification, transfer of end moments to beams, local 4.4.2 limits and full design validation remain open."
    ]
    text = json.dumps(results, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    with args.report.open("x", encoding="utf-8", newline="\n") as fp:
        print(text, file=fp)
    print(json.dumps(dict(sourceHash=source, directStabilityRetained=692, methodReviewRequired=True,
               length=results["lengthSummary"], meshes={d:v["minLambda"] for d,v in results["buckling"]["meshes"].items()},
               reportBytes=args.report.stat().st_size), allow_nan=False))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--run", type=Path, required=True)
    cli.add_argument("--report", type=Path, required=True)
    cli.add_argument("--capture", type=Path, help="optional public KCSC response to compare with pinned source")
    arguments = cli.parse_args()
    check(not arguments.report.exists(), "choose a new report path")
    verify(arguments)
