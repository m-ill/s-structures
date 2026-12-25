"""RC35 independent length and column stability study. Public RC studies only.

Python 3.11+, NumPy and SciPy. See docs/elastic/RC35-length.md.
Run from the repository or unpacked source, using a fresh output path:
  py -3.11 -I -B -X utf8 tools/elastic/rc35-length.py --trial detail \
      --book RUN/detail-book.json --report NEW.json

The frame, tested actions and artificial probe loads are held separate.
No bracing or effective length is selected by these diagnostics.
"""
import argparse
from collections import defaultdict
import csv
import json
import math
import os
from pathlib import Path
import runpy

for key in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "BLIS_NUM_THREADS",
            "OMP_NUM_THREADS", "VECLIB_MAXIMUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[key] = "1"

import numpy as np
from scipy.linalg import cholesky, eigh, solve_triangular
from scipy.optimize import brentq

HERE = Path(__file__).resolve().parent
BASE = runpy.run_path(str(HERE / "rc34-length.py"))
F, SW = BASE["F"], BASE["SWAY"]
RESPONSE = runpy.run_path(str(HERE / 'rc35-length-response.py'))
BOOK = runpy.run_path(str(HERE / "rc31-book.py"))
check = F["need"]
NAMES = {
    "detail": "5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948",
    "S40": "8cf4a0062cd87f1bb863174442253d563c67b48a8a32d938a59f2367b9eb4358",
    "C675": "9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3",
    "R35": "2398f618080baa8759758a78484564d0c95d5b0ff30d4674f36faedd00847a59",
}
AXES = ("X", "Y")


def limits(values):
    items = list(values)
    return [float(min(items)), float(max(items))]


def read_model(path, name):
    version = {"detail":"rc34-kds-candidate-v1", "R35":"rc35-column-study-v1"}.get(name,"rc34-column-study-v1")
    check(name in NAMES, "unknown trial")
    return BOOK["book_model"](path, {"sourceHash": NAMES[name]}, version)


def alignment(x, y):
    """First positive root of the sidesway alignment equation, in phase form.

    Phase is strictly increasing for nonnegative end ratios. No division by
    sin(q), cos(q) or the sum of G values is needed at either end or pi/2.
    """
    check(min(x,y)>=0 and max(x,y)<1e8 and math.isfinite(x+y), "invalid rotational restraint")
    def phase(q):
        return q + math.atan(x*q/6) + math.atan(y*q/6) - math.pi
    q = brentq(phase, 0., math.pi, xtol=1e-14)
    residual = (x*y*q*q - 36) * math.sin(q) - 6*(x+y)*q*math.cos(q)
    check(q > 0 and abs(residual) < 1e-11*(36+x*y*q*q+6*(x+y)*q), "alignment root")
    return math.pi/q


def geometry(f, model):
    """Measure upper and lower clear faces independently for each plane."""
    items = {r["memberId"]: r for r in model["designDetails"]["reinforcement"]}
    sections = {s["id"]+"@"+str(s["version"]): s for s in model["sections"]}
    material = {s["id"]+"@"+str(s["version"]): s for s in model["materials"]}
    geom = SW["verify_geometry"](f, model)
    ei, depth, joints = {}, {}, defaultdict(list)
    for k, m in f.members.items():
        d = sections[m["secId"]]["params"]
        b, h = d["B"]/1000, d["H"]/1000
        gross = material[m["matId"]]["elastic"]["E"] * 1000 * b*h**3/12
        ei[k] = (.7 if k in f.columns else .35) * gross
        depth[k] = h
        check(abs(ei[k]/BASE["rigidity"](f, k)-1) < 1e-12, "bending axis or modifier")
        for end in ("n1", "n2"):
            joints[m[end]].append(k)

    def joint(node, direction):
        if node in f.fixed:
            return 0., 0.
        beams = [k for k in joints[node] if k.startswith("B"+direction)]
        columns = [k for k in joints[node] if k in f.columns]
        check(len({depth[k] for k in beams}) == 1 and columns, "invalid directional framing")
        def stiffness(ids):
            return math.fsum(ei[k] / f.data[k][3] for k in ids)
        return stiffness(columns) / stiffness(beams), depth[beams[0]]/2

    rows = []
    for c in f.columns:
        m = f.members[c]
        level = int(c[1])
        check(level in (1, 2, 3) and c in SW["columns"](f, level), "floor binding")
        _, _, R, H, h, Ec, _ = f.data[c]
        check(np.array_equal(R[:3, :3], [[0,0,1],[1,0,0],[0,1,0]]), "column axes")
        Es = material[items[c]["barMaterialId"]]["elastic"]["E"] * 1000
        steel = items[c]["bars"]
        check(items[c]["lateralSustainedRatio"] == 0, "sustained lateral load unsupported")
        for axis, local, coord in zip(AXES, ("Mz", "My"), ("y", "z")):
            Gi, lower = joint(m["n1"], axis)
            Gj, upper = joint(m["n2"], axis)
            lu = H-lower-upper
            ref = geom[level, axis]
            check(abs(lu-ref["faceClearM"]) < 1e-12 and H == ref["heightM"], "clear length")
            k = alignment(Gi, Gj)
            check(abs(k-BASE["chart"](Gi, Gj)) < 1e-11, "independent chart check")
            r, S = .3*h, (5/6) * Ec*h*h / (2*1.2)
            gross = Ec * h**4 / 12
            point = math.fsum(b["nominalArea"] * b[coord]**2 for b in steel)
            own = math.fsum(b["nominalArea"]**2/(4*math.pi) for b in steel)
            # Same beta_ds=0 for both options. The frame EI stays independent.
            factor = (math.pi/(k*lu))**2
            pc7 = (.2*gross + Es*(point+own)) * factor
            rows.append(dict(member=c, story=level, axis=axis, localAxis=local,
                 Gi=Gi, Gj=Gj, lowerM=lower, upperM=upper, centerM=H, luM=lu, rM=r, k=k,
                 klOverR=k*lu/r, centerKlOverR=k*H/r, over22=k*lu/r>22,
                 thresholdK=22*r/lu, thresholdLuM=22*r/k, betaDs=0.,
                 frameEIKNm2=ei[c], shearKN=S, pc7KN=pc7,
                 pc7PointKN=(.2*gross+Es*point)*factor, pc8KN=.4*gross*factor,
                 frame22KN=ei[c]*(math.pi/(22*r))**2,
                 frameChartCenterKN=ei[c]*(math.pi/(k*H))**2,
                 frameChartClearKN=ei[c]*factor))
    check(len(rows) == len({(r["member"],r["axis"]) for r in rows}) == 36, "36 directions")
    return rows


def modes(H):
    # Relative deformation d - m, chord slope d and half rotation difference t.
    check(H>0 and math.isfinite(H), 'invalid length')
    slope = np.array([-1./H, 0., 1./H, 0.])
    return np.array((slope - [0., .5, 0., .5], slope, [0., -.5, 0., .5]))


def fixed_limit(H, EI, S):
    """First fixed-fixed internal instability of the loaded member."""
    return 1. / (1./S + (H/(2*math.pi))**2 / EI)


def stiffness(H, EI, S, P):
    """Exact elastic tangent in the three end modes of a prismatic column.

    Potential (twice energy): integral EI theta'^2 + S(v'-theta)^2 - P v'^2.
    Solve theta'' + omega^2 theta = const in coordinates centred at midheight.
    Unlike a mesh interpolation, the rotational functions depend on P.
    """
    H, EI, S, P = np.broadcast_arrays(H, EI, S, P)
    check(np.all((P >= 0) & (H > 0) & (EI > 0) & (S > 0)) and
          np.isfinite(H+EI+S+P).all(), "invalid column")
    check(np.all(P < fixed_limit(H, EI, S)), "internal fixed-end limit")
    c = 1. - P/S
    z2 = H**2 * P / (4*EI*c)
    z = np.sqrt(z2)
    sinc = np.sinc(z/np.pi)
    cosine = np.cos(z)
    # (sin(z)/z - cos(z)) / z^2 loses precision near zero load.
    f = np.where(z2 < 1e-3, 1./3-z2*(1./30-z2*(1./840-z2/45360)),
                 (sinc-cosine)/np.where(z2 > 0, z2, 1.))
    T = H*sinc/(H**2/(4*EI*c)*f + cosine/S)
    return np.stack([T, -P*H, (4*EI/H) * cosine/sinc], axis=-1)


class Continuous:
    """Reference elastic matrix whitened once. Only column bending is loaded."""
    def __init__(self, frame, rows):
        self.rows = rows
        self.H, self.EI, self.S = [np.array([r[key] for r in rows]) for key in
                                     ("centerM", "frameEIKNm2", "shearKN")]
        self.pole = fixed_limit(self.H, self.EI, self.S)
        self.K0 = stiffness(self.H, self.EI, self.S, 0.)
        B = []
        self.local = []
        for j, row in enumerate(rows):
            ids, K, R, H, *_ = frame.data[row["member"]]
            x = row["axis"] == "X"
            dofs = [1, 5, 7, 11] if x else [2, 4, 8, 10]
            J = modes(H) * ([1,1,1,1] if x else [1,-1,1,-1])
            self.local.append((dofs, J))
            trial = J.T @ np.diag(self.K0[j]) @ J
            check(F["maximum"](K[np.ix_(dofs,dofs)]-trial) < 1e-7, "zero-load stiffness")
            B.append(J @ R[dofs] @ frame.F[ids])
        L = cholesky(frame.reduced, lower=True)
        self.L = L
        self.B = np.vstack(B)
        self.Z = solve_triangular(L, self.B.T, lower=True).T

    def loss(self, P):
        d = self.K0 - stiffness(self.H, self.EI, self.S, P)
        check(d.min() >= -1e-8, "nonmonotone tangent")
        return np.maximum(d, 0).ravel()

    def rho(self, P):
        shift = self.Z.T @ (self.loss(P)[:,None] * self.Z)
        last = shift.shape[0]-1
        return float(eigh(shift, eigvals_only=True, subset_by_index=[last,last])[0])

    def critical(self, pattern):
        """First loss of positive definiteness, before internal member poles."""
        P = np.asarray(pattern, dtype=float)
        check(P.shape == self.H.shape and min(P) >= 0 and max(P) > 0
              and np.all(np.isfinite(P)), "invalid compression pattern")
        stop = float(min(self.pole[P>0]/P[P>0]))*(1-1e-7)
        check(self.rho(stop*P)>1, "unsupported fixed-end mode")
        lam = brentq(lambda x:self.rho(x*P)-1, 0., stop, xtol=1e-13)
        check(abs(self.rho(lam*P)-1)<1e-9 and self.rho(lam*(1-1e-6)*P)<1
              and self.rho(lam*(1+1e-6)*P)>1, "buckling root")
        return float(lam)

def column_array(rows, key):
    return np.asarray([r[key] for r in rows], dtype=float)


def common(rows, a, reduce):
    """One axial force acts on both flexural axes of a physical column."""
    values = defaultdict(list)
    for r, p in zip(rows, a, strict=True):
        values[r["member"]].append(p)
    check(all(len(g) == 2 for g in values.values()), "missing axis")
    return np.asarray([reduce(values[r["member"]]) for r in rows])


def probes(f, system):
    """Unit story shear, applied between the diaphragm centroids, in kN."""
    rows = system.rows
    stories = []
    for level in (1,2,3):
        for direction, axis in enumerate(AXES):
            indices = [i for i, r in enumerate(rows) if (r["story"],r["axis"]) == (level, axis)]
            check(len(indices) == 6, "story membership")
            load = np.zeros(144)
            for i in indices:
                m = f.members[rows[i]["member"]]
                load[f.idx[m["n1"]][direction]] -= 1./6
                load[f.idx[m["n2"]][direction]] += 1./6
            u = f.solve(load)
            drift = float(load @ u)
            check(drift > 0 and abs(u @ f.K @ u - drift) < 1e-14, "virtual work")
            h = rows[indices[0]]["centerM"]
            forces = []
            for i in indices:
                row = rows[i]
                ids, k, R, length, *_ = f.data[row["member"]]
                actions = R.T @ k @ R @ u[ids]
                shear = float(actions[6+direction])
                check(abs(shear+actions[direction]) < 1e-10 and shear > 0, "story shear sign")
                check(abs(u[ids[6+direction]]-u[ids[direction]]-drift) < 1e-12 and length == h,
                      "asymmetric or nonuniform story")
                forces.append(shear)
                row["unitShearKN"] = shear
                row["shearShareKN"] = shear*h/drift
                # One geometric term only. Other elastic members stay present.
                isolated = np.zeros(len(rows))
                isolated[i] = 1.
                row["isolatedAxisKN"] = system.critical(isolated)
            check(abs(math.fsum(forces)-1) < 1e-11, "virtual story shear")
            # Every column chord moves by drift. Integral (v')^2 >= drift²/H.
            # Rayleigh test at the linear unit-load shape gives an upper bound
            # on total simultaneous compression, independent of its allocation.
            bound = h/drift
            synthetic = {}
            for name in ("shearShareKN","frame22KN","frameChartClearKN","frameChartCenterKN"):
                P = np.zeros(len(rows))
                P[indices] = [rows[i][name] for i in indices]
                scale = system.critical(P)
                total = float(P.sum())
                check(scale*total <= bound*(1+1e-10), "Rayleigh story bound")
                synthetic[name] = dict(totalKN=total, firstRoot=scale,
                                       totalAtRootKN=total*scale, ratioToBound=total/bound)
                if name == "shearShareKN":
                    check(abs(total/bound-1)<1e-10, "shear allocation")
                    for i in indices:
                        r = rows[i]
                        p = float(P[i])*scale
                        check(0 < p <= r["isolatedAxisKN"], "positive geometric work")
                        le = math.pi*math.sqrt(r["frameEIKNm2"]/p)
                        r.update(shearShareAtRootKN=p, probeEquivalentLengthM=le,
                                 probeKClear=le/r["luM"], probeKCenter=le/h, probeSlenderness=le/r["rM"])
            stories.append(dict(story=level, axis=axis, unitDriftM=drift, shearBoundKN=bound,
                                criticalPatterns=synthetic,
                                sumPc7KN=sum(rows[i]["pc7KN"] for i in indices),
                                sumPc8KN=sum(rows[i]["pc8KN"] for i in indices)))
    return stories


def artificial_loads(system):
    """All-story sensitivities. No summation of the system-fitted lengths."""
    rows = system.rows
    trials = {}
    for key in ("frame22KN", "frameChartCenterKN", "frameChartClearKN", "pc7KN", "pc8KN"):
        p = column_array(rows, key)
        scales = {}
        for axis in AXES:
            mask = [r["axis"] == axis for r in rows]
            scales[axis+"Only"] = system.critical(p*mask)
        # The two projected checks use only one gradient field. For a uniform
        # axial action on both axes, match the lower or higher value per column.
        scales["memberMin"] = system.critical(common(rows,p,min))
        scales["memberMax"] = system.critical(common(rows,p,max))
        check(scales["memberMax"] <= min(scales[a+"Only"] for a in AXES) + 1e-10,
              "monotone paired field")
        trials[key] = scales
    # This checks the whole box of smaller independent compressions for the
    # ideal frame with column geometric stiffness. It does not approve k or Pc.
    p = .75 * common(rows, np.maximum(column_array(rows,"pc7KN"),column_array(rows,"pc8KN")), max)
    scale, rho = system.critical(p), system.rho(p)
    return dict(patterns=trials, point75Envelope=dict(
        memberKN={r["member"]: float(z) for r,z in zip(rows,p) if r["axis"] == "X"},
        firstRoot=scale, minimumNormalizedCondensedStiffness=1-rho,
        positiveDefinite=bool(rho<1 and scale>1), internalPoleFraction=float(max(p/system.pole))))


def offset_forces(f, case, pattern, fraction):
    """A diaphragm couple equivalent to the eccentricity in this test Book."""
    check(fraction in (-.05,.05) and case["factors"][pattern] == 1, "offset case")
    component = AXES.index(pattern[1])
    # The assumed floor dimensions include overhangs beyond the outer columns.
    arm = (7.2, 5.)[component] * fraction
    force, shifted = np.zeros(144), np.zeros(144)
    for story in (1,2,3):
        group = SW["columns"](f, story)
        nodes = [f.members[k]["n2"] for k in group]
        loads = [a for a in f.loads if a["case"] == pattern and a["node"] in nodes]
        check(len(loads)==6, "eccentric floor load")
        H = sum(a["P"] * (1 if a["dir"][0] == "+" else -1) for a in loads)
        force[f.idx[nodes[0]][5]] = (-1 if component == 0 else 1) * arm * H
        # Also move the forces directly, checking both equivalent right sides.
        y = np.array([f.coords[k][1-component] for k in nodes])
        y -= y.mean()
        for node, c in zip(nodes,y):
            shifted[f.idx[node][component]] += arm*H*c/(y@y)
    check(F["maximum"](f.F.T @ (force-shifted)) < 1e-10, "diaphragm transformation")
    u = f.solve(force)
    return u, {k:(e @ R @ u[ids]) for k,(ids,e,R,*_) in f.data.items()}



def extra_cases(base):
    """KDS 41 12 00 1.7.1 family subsets for this fixture. Order by family."""
    # Build independent physical vectors before attaching display labels.
    def lateral(kind):
        return [kind + axis + end for axis in AXES for end in ("","-NEG")]

    families = [(1,1.4,()),(2,1.2,(("L",1.6),("S",.5))),(3,1.2,(("S",1.6),("L",1)))]
    for w in lateral("W"):
        families.extend([(3,1.2,(("S",1.6),(w,.5))),
                         (4,1.2,((w,1),("L",1),("S",.5))), (6,.9,((w,1),))])
    for e in lateral("E"):
        families.extend([(5,1.2,((e,1),("L",1),("S",.2))), (7,.9,((e,1),))])
    original = {frozenset(v["factors"].items()) for v in base.values()}
    seen, extra = set(), {}
    for eq,dead,terms in families:
        subsets = [{"D":dead}]
        for k,value in terms:
            subsets.extend([{**old,k:value} for old in subsets])
        for factors in subsets:
            sig = frozenset(factors.items())
            if sig not in original and sig not in seen:
                label = "_".join(k+(str(x) if x!=1 else "") for k,x in factors.items())
                cid = f"K{eq}_{label}"
                extra[cid] = dict(id=cid,type="strength",factors=factors)
            seen.add(sig)
    check(len(original)==18 and original<=seen and len(seen)==60 and len(extra)==42,
          "strength vectors outside fixture")
    return extra


def study_cases(f):
    def pattern(case):
        keys = [k for k in case["factors"] if k in ("EX","EY","EX-NEG","EY-NEG")]
        check(len(keys)<=1, "unsupported simultaneous earthquakes")
        return keys[0] if keys else None
    base = [c for c in f.cases if not c.startswith("K")]
    extra = [c for c in f.cases if c.startswith("K")]
    if not extra:
        for c in base:
            e = pattern(f.cases[c])
            for offset in ((0.,-.05,.05) if e else (0.,)):
                yield c, offset, e
        return
    for group in (base,extra):
        for c in group:
            yield c, 0., pattern(f.cases[c])
        for c in group:
            e = pattern(f.cases[c])
            if e is not None:
                for offset in (-.05,.05):
                    yield c, offset, e


def load_states(f, rows):
    """First-order actions. No combination of second-order results."""
    for cid, offset, pattern in study_cases(f):
        case = f.cases[cid]
        u0, base, w = f.baseline(case)
        du, extra = offset_forces(f,case,pattern,offset) if offset else (np.zeros_like(u0), {})
        internal = {k:a+extra.get(k,0.) for k,a in base.items()}
        p = np.asarray([internal[row["member"]][0] for row in rows])
        check(np.min(p) > 0, "tension outside the column study")
        stories = []
        for level in (1,2,3):
            ids = SW["columns"](f,level)
            total = sum(float(internal[c][0]) for c in ids)
            expected = -SW["cut"](f, case, ids)[2]
            check(abs(total-expected)<1e-7, "story compression equilibrium")
            stories.append(total)
        yield cid, offset, p, stories, internal, u0+du, du, w


def mesh_check(f, rows, cases, mesh):
    """Independent numerical check with integrated gradient energies."""
    solver = BASE["Buckling"](f,mesh)
    errors, factors = [], []
    for v in cases:
        P = np.array([v["byColumn"].get(k,0.) for k in f.data])
        G, _ = solver.matrices(P)
        rho = solver.solve(G)[0][0]
        value = 1./rho
        factors.append(value)
        errors.append(value/v["firstRoot"]-1)
    # A separate check for a non-uniform direction-only gradient pattern.
    probes = {}
    for axis in AXES:
        G = sum(row["frameChartClearKN"]*solver.columns[row["member"],axis]
                for row in rows if row["axis"] == axis)
        # The RC34 eigensolver guards against unstable source states. Use a
        # quarter of this artificial load and restore the original multiplier.
        probes[axis] = .25/solver.solve(.25*G)[0][0]
    check(min(errors)>-1e-9 and max(errors)<1e-3, "mesh error or inconsistent interpolation")
    return dict(divisions=mesh, relativeError=limits(errors), minimumFactor=float(min(factors)),
                maxResidual=float(solver.max_eigen_error), directionalClearProbes=probes), factors


def first_order(f, system, stories, envelope):
    rows, records, chart = system.rows, [], envelope["patterns"]["frameChartClearKN"]
    high = envelope["point75Envelope"]["memberKN"]
    for cid, offset, p, totals, *_ in load_states(f, rows):
        values = {r["member"]:float(z) for r,z in zip(rows,p) if r["axis"]=="X"}
        factor = system.critical(p)
        share = max(v/high[c] for c,v in values.items())
        # For 0 <= P <= maxFraction * envelope, critical lambda is bounded below.
        check(factor*share+1e-8 >= envelope["point75Envelope"]["firstRoot"], "envelope monotonicity")
        deltas = {}
        for key in ("7","8"):
            deltas[key] = [BASE["delta"](totals[g["story"]-1], g["sumPc"+key+"KN"])
                           for g in stories]
        records.append(dict(combo=cid, offset=offset, byColumn=values, sumPuKN=totals,
                            maxFractionOfEnvelope=share, firstRoot=factor, delta7=deltas["7"],
                            delta8=deltas["8"]))
    size = 100 if len(f.cases)==60 else 34
    check(len(records) == size and len({(v["combo"],v["offset"]) for v in records}) == size, "case set")
    convergence = []
    previous = None
    for mesh in (4,8):
        test, factors = mesh_check(f,rows,records,mesh)
        for axis in AXES:
            check(0 < test["directionalClearProbes"][axis]/chart[axis+"Only"]-1 < .001,
                  "directional mesh check")
        if previous is not None:
            check(all(hi < lo for hi,lo in zip(factors,previous)), "refinement")
        previous = factors
        convergence.append(test)
    for record, factor in zip(records, previous):
        record["mesh8"] = factor
    return records, convergence

def corroborate(name, records, rows, response, zones):
    """Compare with the public RC34 archives after the independent solve."""
    if name == "R35":
        return dict(rc34ReferenceAvailable=False, checkedExceptions=0, reason="new RC35 frame")
    folder = HERE.parent.parent / "verification" / "evidence" / "rc34"
    sealed = BASE["read"](folder / ("restraint-"+name+".json"))
    check(sealed["sourceHash"] == NAMES[name] and sealed["trial"] == name, "OpenSees archive identity")
    reference = {}
    for mesh in ("4","8","12"):
        for mode, group in (("strength","nominal"),("eccentric","eccentric")):
            item = sealed["meshes"][mesh][mode]
            amplification = item["amplification"]
            stats = response["groups"][group]
            checks = stats["counts"]
            actual = [stats["cases"],stats["memberCases"],checks["axes"],checks["zones"],
                      checks["firstZero"],checks["columnEndOverFive"],checks["endOverLimit"],
                      checks["signedPeaksOverLimit"]]
            expected = [item["combinations"],amplification["cases"],amplification["axes"],
                        amplification["intervals"],amplification["firstZeroIntervals"],item["overFive"],
                        len(amplification["endsOverLimit"]),len(amplification["signedPeaksOverLimit"])]
            check(actual == expected, "OpenSees outcome counts "+mode+"/"+mesh)
            reference[mesh+":"+mode] = dict(
                totalWidthDifferenceM=stats["totalWidthM"]-amplification["totalWidthM"],
                widestDifferenceM=stats["widestM"]-amplification["maxWidthM"],
                peakExcessDifferenceKNm=stats["maxExcessKNm"]-amplification["maxExcessKNm"])
    def by_end(items):
        table = {tuple(r[k] for k in ("comboId","offset","memberId","axis","end")):r for r in items}
        check(len(table)==len(items), "duplicate end")
        return table
    new = by_end([r for r in response["endFive"] if not r["comboId"].startswith("K")])
    ref = by_end([ex for k in ("strength","eccentric") for ex in sealed["meshes"]["8"][k]["exceptions"]])
    check(new.keys()==ref.keys() and new, "OpenSees column 5% identities")
    error = max(abs(new[k][a]-ref[k][a]) for k in ref for a in ("firstKNm","secondKNm"))
    check(error<1e-6, "OpenSees column 5% comparison")
    result = dict(meshDifferences=reference, checkedExceptions=len(ref), endMaxDifferenceKNm=error)
    if name != "detail":
        return result
    rc34 = BASE["read"](folder / "length.json")
    check(rc34["sourceHash"]==NAMES[name], "RC34 buckling archive")
    standard = {r["combo"]:r for r in records if not r["offset"] and not r["combo"].startswith("K")}
    previous = rc34["buckling"]["firstOrderRows"]
    order = rc34["buckling"]["firstOrderColumns"]
    check(len(previous) == len(standard)==18 and len(order)==18, "buckling coverage")
    for item in previous:
        x = standard[item["combo"]]
        check(abs(x["mesh8"]-item["firstThreeFactors"][0])<1e-6, "8-element root mismatch")
        check(max(abs(x["byColumn"][k]-v) for k,v in zip(order,item["PuKN"],strict=True))<1e-6,
              "force mismatch")
    for old in rc34["geometry"]:
        for joint in old["joints"]:
            for c in joint["columns"]:
                item = next(r for r in rows if r["member"]==c and r["axis"]==old["axis"])
                check(abs(item["k"]-joint["chart"])<1e-10 and abs(item["luM"]-old["clearM"])<1e-12,
                      "RC34 geometry mismatch")
    with (folder / "intervals.csv").open(encoding="utf-8-sig", newline="") as f:
        source = [x for x in csv.DictReader(f) if x["stage"]=="detail"]
    def key(x):
        return x["combo"],x["member"],x["axis"],int(x["index"])
    old = {key(x):x for x in source}
    new = {key(x):x for x in zones if not x["offset"] and not x["combo"].startswith("K")}
    check(old.keys()==new.keys() and len(old)==len(source)==1186, "OpenSees interval identity")
    diffs = {}
    for label, field in (("startM","OS_start_m"),("endM","OS_end_m"),
                         ("peakM","OS_x_m"),("excessKNm","OS_excess_kNm")):
        diffs[label] = max(abs(new[k][label]-float(x[field])) for k,x in old.items())
    # This is a different interpolation. The original same-mesh tolerance
    # does not describe a comparison with the continuous moment field.
    check(diffs["peakM"]<1e-8 and max(diffs["startM"],diffs["endM"])<.00005 and
          diffs["excessKNm"]<.001, "unexpected continuum versus discrete discrepancy")
    result.update(matchedNominalZones=len(new), maxDiscretizationDifference=diffs)
    return result


def study(name, book, extended=False):
    model = read_model(book, name)
    f = F["Frame"](model)
    rows = geometry(f, model)
    if extended:
        f.cases.update(extra_cases(f.cases))
    system = Continuous(f,rows)
    stories = probes(f, system)
    envelope = artificial_loads(system)
    cases, convergence = first_order(f,system,stories,envelope)
    response, direct, zones = RESPONSE["audit"](f,system,load_states(f,rows),SW["Response"])
    for one,two in zip(cases,direct,strict=True):
        check((one["combo"],one["offset"])==(two["combo"],two["offset"]), "case order")
        one.update(frozenDirectRoot=two["frozenDirectRoot"], directCounts=two["counts"])
        if extended:
            one["memberEndsKNm"] = two["memberEndsKNm"]
    references = corroborate(name,cases,rows,response,zones)
    peak = min(cases,key=lambda r:r["firstRoot"])
    summary = dict(
        alignmentK=limits(r["k"] for r in rows), alignmentClear=limits(r["klOverR"] for r in rows),
        alignmentCenter=limits(r["centerKlOverR"] for r in rows),
        alignmentClearOver22=sum(r["over22"] for r in rows),
        probeSlenderness=limits(r["probeSlenderness"] for r in rows),
        probeOver22=sum(r["probeSlenderness"]>22 for r in rows),
        uniform22ToStoryBound=limits(g["criticalPatterns"]["frame22KN"]["ratioToBound"] for g in stories),
        nominalDelta7=limits(z for v in cases if not v["offset"] for z in v["delta7"]),
        nominalDelta8=limits(z for v in cases if not v["offset"] for z in v["delta8"]),
        eccentricDelta7=limits(z for v in cases if v["offset"] for z in v["delta7"]),
        eccentricDelta8=limits(z for v in cases if v["offset"] for z in v["delta8"]),
        maxFractionOfEnvelope=max(v["maxFractionOfEnvelope"] for v in cases),
        firstRoot=peak["firstRoot"], governing=dict(combo=peak["combo"],offset=peak["offset"]),
        directRoot=min(v["frozenDirectRoot"] for v in cases))
    report = dict(version="rc35-length-v1", trial=name, sourceHash=NAMES[name],
                  methodReviewRequired=True, kAccepted=False, bracingAccepted=False,
                  designTransferAllowed=False, sourceRowsReclassified=0, status="NOT_CHECKED",
                  summary=summary, axes=rows, stories=stories, loads=cases, convergence=convergence,
                  virtualLoads=envelope, continuous=response, references=references)
    if extended:
        report["version"] = "rc35-length-100-v1"
        report["additional"] = [v for k,v in f.cases.items() if k.startswith("K")]
        report["coverage"] = dict(cases=len(cases), memberCases=len(cases)*39, zones=len(zones),
                                overLimit=sum(v["memberCases"] for v in response["groups"].values()),
                                originalCases=34, additionalCases=66)
    return report, zones


def write(report_path, zones_path, name, book, extended=False):
    check(not os.path.lexists(report_path), "choose a new report path")
    if zones_path is not None:
        check(not os.path.lexists(zones_path) and zones_path.resolve()!=report_path.resolve(),
              "choose a distinct new interval path")
    report, zones = study(name, book, extended)
    content = json.dumps(report, ensure_ascii=False, allow_nan=False, separators=(",",":"))
    if zones_path is not None:
        with zones_path.open("x", encoding="utf-8", newline="") as stream:
            writer = csv.DictWriter(stream,fieldnames=list(zones[0]))
            writer.writeheader()
            writer.writerows(zones)
    with report_path.open("x", encoding="utf-8", newline="\n") as stream:
        print(content,file=stream)
    print(json.dumps(dict(trial=name, sourceHash=NAMES[name], summary=report["summary"],
                         direct=report["continuous"]["groups"], designTransferAllowed=False),
                     allow_nan=False))


if __name__=="__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--book", type=Path, required=True)
    cli.add_argument("--trial", choices=sorted(NAMES), required=True)
    cli.add_argument("--report", type=Path, required=True)
    cli.add_argument("--intervals", type=Path, help="optional new CSV of all continuous intervals")
    cli.add_argument("--extended", action="store_true", help="also solve the 66 additional load cases")
    args = cli.parse_args()
    write(args.report, args.intervals, args.trial, args.book, args.extended)
