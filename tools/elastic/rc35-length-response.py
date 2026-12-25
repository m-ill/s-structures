"""Continuous second-order benchmark used by rc35-length.py.

For these public Books, axial force is constant along each column, there
are no intermediate column loads, and the rigid diaphragms prevent axial
beam deformation. Internal column DOFs can then be eliminated analytically.
No moment denominator floor or reassignment of design status is used.
"""
from collections import Counter
import math

import numpy as np
from scipy.linalg import solve_triangular
from scipy.optimize import brentq
from scipy.sparse.linalg import splu


def need(ok, text):
    if not ok:
        raise ValueError(text)


def maximum(v):
    return float(np.max(np.abs(v)))


def root(f, a, b):
    return brentq(f, a, b, xtol=1e-14)


def changes_sign(f, a, b):
    return f(a)*f(b) < 0.


def exceeds(x, y, factor):
    return abs(y)-factor*abs(x) > 1e-9*(1+max(abs(x),abs(y)))


class Moment:
    """Beam quadratic or unloaded-column sine field. x is a span fraction."""

    def __init__(self, i, j, c=0., wave=0.):
        i, j, c, wave = map(float,(i,j,c,wave))
        need(all(map(math.isfinite,(i,j,c,wave))) and 0 <= wave < math.pi and not (wave and c),
             "unsupported column wave or load")
        self.identically_zero = (i == j == c == 0.)
        if wave:
            a = wave/math.sin(wave)
            self.value = lambda x: (i*math.sin((1-x)*wave)+j*math.sin(x*wave))/math.sin(wave)
            self.slope = lambda x: a*(j*math.cos(x*wave)-i*math.cos((1-x)*wave))
        else:
            self.value = lambda x: (1-x)*i+x*j+c*x*(x-1)
            self.slope = lambda x: j-i+c*(2*x-1)
        # A wave shorter than pi, or a quadratic, has at most one turning point.
        turning = [0.,1.]
        if changes_sign(self.slope, 0., 1.):
            turning.insert(1, root(self.slope, 0., 1.))
        self.peaks = [max([0.]+[s*self.value(t) for t in turning]) for s in (1.,-1.)]
        self.zeros = [x for x in turning if self.value(x) == 0]
        self.zeros += [root(self.value,x,y) for x,y in zip(turning,turning[1:])
                       if changes_sign(self.value,x,y)]


def intervals(first, second):
    """Isolate all crossings analytically up to scalar root tolerances.

    For a column the first field is linear, the second is sinusoidal. On
    each constant-sign cell the threshold function is concave. For a beam
    both fields are parabolic and each signed threshold function is quadratic.
    """
    x, y = first.value, second.value
    # Where an excess is possible, |M2| is the larger magnitude.
    def threshold(t):
        return (1.-1e-9)*abs(y(t))-1.4*abs(x(t))-1e-9

    cuts = sorted(set([0.,1.,*first.zeros,*second.zeros]))
    events = set(cuts)
    for lo, hi in zip(cuts,cuts[1:]):
        mid = (lo+hi)/2
        a, b = math.copysign(1.,y(mid)), math.copysign(1.,x(mid))
        for r in (1.,1.-1e-9):
            def derivative(t):
                return r*a*second.slope(t)-1.4*b*first.slope(t)
            if changes_sign(derivative,lo,hi):
                events.add(root(derivative,lo,hi))
    # Threshold extrema were included separately from the raw excess extrema.
    cuts = sorted(events)
    for lo, hi in zip(cuts,cuts[1:]):
        if changes_sign(threshold,lo,hi):
            events.add(root(threshold,lo,hi))
    zones = []
    cuts = sorted(events)
    for lo, hi in zip(cuts,cuts[1:]):
        if threshold((lo+hi)/2) <= 0.:
            continue
        peak, station = max((abs(y(t))-1.4*abs(x(t)), t) for t in (lo,hi))
        if zones and zones[-1][1] == lo and threshold(lo)>0.:
            zones[-1][1] = hi
            if zones[-1][2] < peak:
                zones[-1][2:] = [peak,station]
        else:
            zones.append([lo,hi,peak,station])
    for lo,hi,peak,where in zones:
        need(peak>0 and exceeds(x(where),y(where),1.4), "excess maximum")
        contains = first.identically_zero or any(lo<=t<=hi for t in first.zeros)
        end = (lo == 0 and threshold(0)>0) or (hi == 1 and threshold(1)>0)
        yield lo,hi,peak,where,contains,end


def fields(actions, length, udl, wave):
    # The influence assembler stores the downward magnitude as positive.
    return (Moment(actions[4],-actions[10],wave=wave),
            Moment(-actions[5],actions[11],c=-udl*length**2/2, wave=wave))


def direct(f, system, p, u0, first):
    """Iterate the axial field, using exact P-dependent stiffness each time."""
    L = system.L
    initial = np.linalg.solve(f.F.T@f.F, f.F.T@u0)
    need(maximum(f.F@initial-u0)<1e-10, "rigid diaphragm reconstruction")
    rhs = L.T @ initial
    axial = np.vstack([f.data[r["member"]][1][0] @ f.data[r["member"]][2]
                       @ f.F[f.data[r["member"]][0]] for r in system.rows])
    need(maximum(axial@initial-p)<1e-8, "axial load reconstruction")
    for n in range(1,13):
        d = system.loss(p)
        tangent = np.eye(len(rhs))-system.Z.T @ (d[:,None]*system.Z)
        chol = np.linalg.cholesky(tangent)
        z = solve_triangular(chol.T, solve_triangular(chol, rhs, lower=True))
        u = solve_triangular(L.T, z)
        next_p = axial@u
        err = maximum(next_p-p)
        if err < 1e-9:
            break
        p = next_p
    need(err<1e-9 and min(p)>0, "axial iteration")
    delta = f.F @ (u-initial)
    forces = {c:v + f.data[c][1]@f.data[c][2]@delta[f.data[c][0]] for c,v in first.items()}
    changes = (d*(system.B @ u)).reshape(-1,3)
    waves = dict.fromkeys(f.members,0.)
    for j,row in enumerate(system.rows):
        c = row["member"]
        ids,J = system.local[j]
        forces[c][ids] -= J.T@changes[j]
        waves[c] = system.H[j]*math.sqrt(p[j]/(system.EI[j]*(1-p[j]/system.S[j])))
    errvec = np.zeros(144)
    for c,(indices,_,R,*_) in f.data.items():
        errvec[indices] += R.T@(forces[c]-first[c])
    equilibrium = maximum(f.F.T@errvec)
    need(equilibrium<1e-7, "first to second incremental joint equilibrium")
    return forces, waves, p, n, err, equilibrium


def compare_mesh(solver, case, du, first, second):
    """Numerical reference. Force couples are transformed at the rigid floors."""
    f, mesh = solver.frame, solver.mesh
    load = solver.load(case["factors"])
    load[:63] += (f.F.T @ (f.K @ du)) * solver.factor[:63]
    state = mesh.solve(load)
    linear = solver.ends(state)
    need(max(maximum(linear[c]-first[c]) for c in f.columns)<1e-7,"mesh first-order mismatch")
    p = solver.axial(state)
    for _ in range(12):
        stiffness = mesh.K-mesh.geometric(p)
        state = splu(stiffness).solve(load)
        now = solver.axial(state)
        if maximum(now-p)<1e-9:
            break
        p = now
    else:
        raise ValueError("mesh reference convergence")
    need(maximum(stiffness@state-load)<1e-9, "mesh residual")
    result = solver.ends(state,p)
    return [max(maximum((result[c]-second[c])[j::6]) for c in f.columns)
            for j in range(6)]


def count_zones(cid, off, f, first, second, udl, waves, entries, warnings):
    stats = Counter(dict.fromkeys(("signedPeaksOverLimit","columnEndOverFive","endOverLimit",
                                    "zones","firstZero","axes","columnCases","beamCases"),0))
    for name in f.members:
        is_col = name in f.columns
        length = f.data[name][3]
        found = False
        a = fields(first[name],length,udl[name],0.)
        b = fields(second[name],length,udl[name],waves[name])
        for axis,x,y in zip(("My","Mz"),a,b):
            stats["signedPeaksOverLimit"] += sum(exceeds(m,n,1.4) for m,n in zip(x.peaks,y.peaks))
            for position in (0.,1.):
                if is_col and exceeds(x.value(position),y.value(position),1.05):
                    stats["columnEndOverFive"] += 1
                    warnings.append(dict(comboId=cid, offset=off, memberId=name, axis=axis,
                                         end="j" if position else "i", firstKNm=x.value(position),
                                         secondKNm=y.value(position)))
                if exceeds(x.value(position),y.value(position),1.4):
                    stats["endOverLimit"] += 1
            for j,(lo,hi,peak,t,z,e) in enumerate(intervals(x,y),1):
                entries.append(dict(combo=cid, offset=off, member=name, axis=axis, index=j,
                                    startM=lo*length, endM=hi*length, peakM=t*length,
                                    firstKNm=x.value(t), secondKNm=y.value(t),
                                    excessKNm=peak, firstZero=z, physicalEnd=bool(e)))
                stats["zones"] += 1
                stats["firstZero"] += int(z)
                stats["axes"] += int(j==1)
                found = True
        if found:
            stats["columnCases" if is_col else "beamCases"] += 1
    return stats


def audit(f, system, inputs, mesh_factory):
    # F is the kinematic transformation. This assertion also rules out any
    # axial beam action from flexible diaphragms or misaligned plan geometry.
    for c in f.beams:
        ids,k,R,*_ = f.data[c]
        need(maximum(k[0]@R@f.F[ids]) < 1e-9, "beam axial work outside scope")
    entries, cases, warnings = [], [], []
    extended = len(f.cases)==60
    solvers = {n:mesh_factory(f,n) for n in (4,8)}
    errors = {n:np.zeros(6) for n in solvers}
    for cid, off, p, _, first, u0, du, udl in inputs:
        second,waves,direct_p,count,error,eq = direct(f,system,p,u0,first)
        for n,solver in solvers.items():
            diff = compare_mesh(solver,f.cases[cid],du,first,second)
            errors[n] = np.maximum(diff,errors[n])
        figures = count_zones(cid,off,f,first,second,udl,waves,entries,warnings)
        cases.append(dict(combo=cid, offset=off, iterations=count, residualKN=error,
                          jointResidual=eq, maxWave=float(max(waves.values())),
                          frozenDirectRoot=system.critical(direct_p), counts=dict(figures)))
        if extended:
            # Physical end sign in each member axis. Both orders are retained
            # only in the local comparison file, including all zero moments.
            def ends(a):
                return [float(a[4]),-float(a[10]),-float(a[5]),float(a[11])]
            cases[-1]["memberEndsKNm"] = {k:ends(first[k])+ends(second[k]) for k in f.members}
    need(len(cases)==(100 if extended else 34), "continuous response coverage")
    need(max(errors[8])<max(errors[4]) and max(errors[8])<1e-6, "insufficient mesh agreement")
    comparison = {n:dict(zip(("N","Vy","Vz","T","My","Mz"),values.tolist()))
                  for n,values in errors.items()}
    summary = {}
    groups = [("nominal",True,False,18),("eccentric",False,False,16)]
    if extended:
        groups.extend([("added",True,True,42),("addedEccentric",False,True,24)])
    for label,centre,extra,target in groups:
        def match(v):
            return (v["offset"]==0.)==centre and v["combo"].startswith("K")==extra
        group = [r for r in entries if match(r)]
        values = [r for r in cases if match(r)]
        need(len(values)==target, "response group coverage")
        counts = Counter()
        for c in values:
            counts.update(c["counts"])
        need(len(group)==counts["zones"], "continuous interval count")
        ids = [(r["combo"],r["offset"],r["member"],r["axis"],r["index"]) for r in group]
        need(len(ids)==len(set(ids)), "duplicate continuous interval")
        widths = [r["endM"]-r["startM"] for r in group]
        summary[label] = dict(cases=len(values), counts=dict(counts),
            memberCases=counts["columnCases"]+counts["beamCases"], totalWidthM=math.fsum(widths),
            widestM=max(widths), maxExcessKNm=max(r["excessKNm"] for r in group),
            frozenDirectMin=min(c["frozenDirectRoot"] for c in values))
    return dict(groups=summary, columnEndMeshMaxError=comparison, endFive=warnings,
                iterations=max(c["iterations"] for c in cases),
                jointResidual=max(c["jointResidual"] for c in cases),
                axialResidualKN=max(c["residualKN"] for c in cases),
                maxWaveRad=max(c["maxWave"] for c in cases)), cases, entries
