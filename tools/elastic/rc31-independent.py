"""Independent equilibrium check for the fixed RC31 three-storey example.

Run with Python, NumPy and SciPy on a local RC31 output directory. The check
reads both Books and the review packet, without importing a product solver.
Optional --before-sets and --trial-sets are directories of complete per-combo
solver dumps for additional comparisons at the physical nodes and member ends.
This is a numerical check of a declared model. It cannot qualify the choices
of loads, soil, reinforcement, code interpretation or physical idealization.
"""
import argparse
import json
import math
from pathlib import Path

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve

UNITS = ("rx", "ry", "rz", "rmx", "rmy", "rmz")
TOLERANCES = {
    "reactionForceKN": 1.e-6, "reactionMomentKNm": 1.e-6,
    "storeyDrift": 1.e-10, "levelMovementM": 1.e-9,
    "translationM": 1.e-9, "rotationRad": 1.e-9,
    "memberEndForceKN": 1.e-6, "memberEndMomentKNm": 1.e-6,
    "freeResidual": 1.e-7, "relativeIncrement": 1.e-10,
    "sectionProperties": 1.e-10, "firstControlMomentKNm": 1.e-6, "secondControlMomentKNm": 1.e-6,
}


def need(condition, detail):
    if not condition:
        raise ValueError(detail)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def magnitude(x):
    return float(np.max(np.abs(x)))


def local_matrices(b, h, length, factor):
    # In kN and m. Solve the two end conditions with the exact unloaded
    # Timoshenko fields. Integrate strain energy and the geometric potential
    # by quadrature. This avoids the product's closed form stiffness blocks.
    elastic, poisson = 29_070_000., .2
    shear = elastic / (2 * (1 + poisson))
    area = b * h
    iy, iz = h*b**3/12, b*h**3/12
    torsion = h*b**3/3 * (1 - 192*b/(math.pi**5 * h) * sum(
        math.tanh(k*math.pi*h/(2*b))/k**5 for k in range(1, 1000, 2)))
    k = np.zeros((12, 12))
    kg = np.zeros_like(k)
    vectors = np.eye(12)
    for dof, modulus in [(0, elastic*area), (3, shear*torsion)]:
        dv = vectors[dof+6] - vectors[dof]
        k += np.outer(dv, dv) * modulus/length
    ga = 5/6 * shear*area
    for v, rot, sign, inertia in ((1, 5, 1, iz), (2, 4, -1, iy)):
        ei = factor * elastic * inertia
        v0, v1 = vectors[v], vectors[v+6]
        t0, t1 = sign*vectors[rot], sign*vectors[rot+6]
        # theta = t0 + a*x + b2*x^2, shear strain = -2 EI b2 / GA
        # v(x) follows by integrating theta + shear strain.
        a, b2 = np.linalg.solve(
            [[length, length**2],
             [length**2/2, length**3/3 - 2*ei*length/ga]],
            [t1-t0, v1-v0-length*t0])
        strain = -2*ei*b2/ga
        for zeta, w in ((-math.sqrt(.6), 5/9), (0., 8/9), (math.sqrt(.6), 5/9)):
            x, dw = (zeta+1)*length/2, w*length/2
            curvature = a + 2*b2*x
            slope = t0 + a*x + b2*x*x + strain
            k += dw * (ei*np.outer(curvature, curvature)+ga*np.outer(strain, strain))
            kg += dw * np.outer(slope, slope)
    return k, kg, (area, iy, iz, torsion, 5/6*area, 5/6*area)


def moment_poly(axis, actions, equivalent, element, length):
    # The two section moments at a segment's ends fix its linear term.
    # A uniform transverse load contributes q*x*(x-L)/2. This fixture has
    # no distributed loads along local z and no internal point loads.
    f = actions[element]
    if axis == "My":
        return (f[4], -f[10]-f[4], 0.)
    c = equivalent[element, 1]*length  # q*L^2/2
    return (-f[5], f[11]+f[5]-c, c)


def at(poly, x):
    a, b, c = poly
    return a+x*(b+x*c)


def cut_roots(poly):
    a, b, c = poly
    if not c:
        if b:
            yield -a/b
    elif b*b >= 4*a*c:
        h = -.5*(b+math.copysign(math.sqrt(b*b-4*a*c), b))
        yield h/c
        if h:
            yield a/h


def above_limit(elastic, final):
    # On intervals of fixed sign, the difference of absolute moments is
    # quadratic. Its maximum occurs at an end, a sign change, or a stationary
    # point of one of the signed quadratics. Evaluate all, without division
    # by M1. The tolerance is only for roundoff at the comparison points.
    points = [0., 1., *cut_roots(elastic), *cut_roots(final)]
    for sign in (-1, 1):
        b = final[1] + sign*1.4*elastic[1]
        c = final[2] + sign*1.4*elastic[2]
        if c:
            points.append(-b/(2*c))
    for x in points:
        if 0 <= x <= 1:
            one, two = abs(at(elastic, x)), abs(at(final, x))
            if two-1.4*one > 1.e-9*(1+max(one,two)):
                return True
    return False


class Frame:
    def __init__(self, model, divisions, *, finer=False):
        nodes, members = model["nodes"], model["members"]
        setting = model["analysisSettings"]
        need((len(nodes), len(members), len(model["loads"])) == (24, 39, 216), "RC31 model scope")
        need(setting["shearDeformation"] and not setting["includeSelfWeight"] and
             setting["elasticGeometricStiffness"] == "timoshenko-consistent-v1", "wrong formulation")
        self.coords = {n["id"]: np.array([n[d] for d in "xyz"]) for n in nodes}
        self.base = [n["id"] for n in nodes if n.get("support") == "fixed"]
        self.idx = {n["id"]: i for i, n in enumerate(nodes)}
        need(len(self.idx) == 24 and len(self.base) == 6 and len(model["diaphragms"]) == 3, "bad constraints")
        self.d = divisions
        need(divisions in ((8, 12, 16) if finer else (4, 6, 8)), "unexpected mesh")
        self.count = len(nodes) + len(members)*(divisions-1)
        self.names = [m["id"] for m in members]
        self.stories = {}
        self.floors = {}
        # Rigid floor DOFs about the centroid; other nodal DOFs remain free.
        rr, cc, vv = [], [], []

        def tie(i, j, val=1.):
            rr.append(i)
            cc.append(j)
            vv.append(val)

        j = 0
        for level in model["diaphragms"]:
            ids = level["nodeIds"]
            need(level["type"] == "rigid" and len(ids) == 6, "unsupported diaphragm")
            centre = np.mean([self.coords[n] for n in ids], axis=0)
            floor = j
            j += 3
            for n in ids:
                need(n not in self.floors and n not in self.base, "floor node overlap")
                self.floors[n] = level["id"]
                x, y, z = self.coords[n]-centre
                need(abs(z) < 1.e-10, "not a horizontal floor")
                i = 6*self.idx[n]
                tie(i, floor)
                tie(i, floor+2, -y)
                tie(i+1, floor+1)
                tie(i+1, floor+2, x)
                tie(i+5, floor+2)
                for dof in (2, 3, 4):
                    tie(i+dof, j)
                    j += 1
        for i in range(6*len(nodes), 6*self.count):
            tie(i, j)
            j += 1
        self.restrict = coo_matrix((vv, (rr, cc)), shape=(self.count*6, j)).tocsr()

        materials = {m["id"]+"@"+str(m["version"]): m for m in model["materials"]}
        sections = {s["id"]+"@"+str(s["version"]): s for s in model["sections"]}
        self.section_delta = 0.
        row_dofs, elastic, geometric, transforms = [], [], [], []
        ordinal = len(nodes)
        cache = {}
        self.spans = {}
        for m in members:
            u, v = m["n1"], m["n2"]
            props = materials[m["matId"]]["elastic"]
            need(props["E"] == 29070 and props["nu"] == .2, "RC31 material")
            section = sections[m["secId"]]
            need(section["shape"] == "RECT" and section["dimensionUnit"] == "mm" and
                 m["releases"] == {"i": "rigid", "j": "rigid"} and
                 m["localAxis"] == {"roll": 0, "strongAxis": "z"}, "RC31 section or ends")
            b, h = (section["params"][n]/1000 for n in ("B", "H"))
            delta = self.coords[v]-self.coords[u]
            span = float(np.linalg.norm(delta))
            ex = delta/span
            is_column = abs(ex[2]-1) < 1.e-12
            need(is_column or abs(ex[2]) < 1.e-12, "pitched member")
            if is_column:
                level = int(self.floors[v][1:])
                self.stories.setdefault(level, []).append((u, v, span))
            ey = np.array([1., 0., 0.]) if is_column else np.array([0., 0., 1.])
            rot = np.array([ex, ey, np.cross(ex, ey)])
            transform = np.kron(np.eye(4), rot)
            length = span / divisions
            factor = .70 if is_column else .35
            key = (b, h, length, factor)
            if key not in cache:
                cache[key] = local_matrices(*key)
            k, kg, check = cache[key]
            original = [section["properties"][q] for q in ("A", "Iy", "Iz", "J", "Ay", "Az")]
            self.section_delta = max(self.section_delta, magnitude(np.subtract(check, original)))
            indices = [self.idx[u], *range(ordinal, ordinal+divisions-1), self.idx[v]]
            ordinal += divisions-1
            self.spans[m["id"]] = (len(row_dofs), length, rot)
            for first, last in zip(indices, indices[1:]):
                row_dofs.append([6*i+k0 for i in (first, last) for k0 in range(6)])
                elastic.append(k)
                geometric.append(kg)
                transforms.append(transform)
        need(ordinal == self.count and len(self.spans) == 39, "connectivity")
        self.dofs = np.asarray(row_dofs)
        self.T = np.asarray(transforms)
        self.local = np.asarray(elastic)
        self.local_g = np.asarray(geometric)
        self.K = self.T.transpose(0, 2, 1) @ self.local @ self.T
        self.Kg = self.T.transpose(0, 2, 1) @ self.local_g @ self.T
        self.row = np.repeat(self.dofs, 12, axis=1).ravel()
        self.col = np.tile(self.dofs, (1, 12)).ravel()
        self.mask = (self.K != 0).ravel() | (self.Kg != 0).ravel()
        self.axes = (self.row[self.mask], self.col[self.mask])
        self.loads = model["loads"]

    def solve(self, combo):
        f = np.zeros(self.count*6)
        equivalent = np.zeros((len(self.dofs), 12))
        for load in self.loads:
            factor = combo["factors"].get(load["case"], 0)
            if not factor:
                continue
            axis = "xyz".index(load["dir"][-1])
            factor *= {"+": 1, "-": -1}[load["dir"][0]]
            if load["type"] == "nodal":
                f[self.idx[load["node"]]*6+axis] += factor*load["P"]
            else:
                need(load["type"] == "udl" and axis == 2, "unsupported element load")
                first, length, rot = self.spans[load["member"]]
                need(rot[1, 2] == 1, "UDL on a nonhorizontal element")
                q = load["w"]*factor
                for i in range(first, first+self.d):
                    equivalent[i, [1, 7]] += q*length/2
                    equivalent[i, [5, 11]] += [q*length**2/12, -q*length**2/12]
        np.add.at(f, self.dofs, np.einsum("eij,ei->ej", self.T, equivalent))
        r = self.restrict
        rhs = r.T @ f
        axial = np.zeros((len(self.dofs), 1, 1))
        prev = np.zeros(len(f))
        # Full load in a single step with an axial-force fixed point. No
        # solver load stepping, factorization or previously computed seed.
        for count in range(1, 41):
            tangent = self.K + axial*self.Kg
            matrix = coo_matrix((tangent.ravel()[self.mask], self.axes), shape=(len(f),len(f))).tocsr()
            reduced = (r.T @ matrix @ r).tocsc()
            u = r @ spsolve(reduced, rhs)
            need(np.isfinite(u).all(), "unsolved frame")
            local_u = np.einsum("eij,ej->ei", self.T, u[self.dofs])
            actions = np.einsum("eij,ej->ei", self.local+axial*self.local_g, local_u)-equivalent
            if count == 1:
                first_actions = actions.copy()
            increment = magnitude(u-prev)/max(magnitude(u),1.e-16)
            prev = u
            next_axial = ((actions[:, 6]-actions[:, 0])/2)[:, None, None]
            if increment < 1.e-11 and magnitude(next_axial-axial) < 1.e-7:
                break
            axial = next_axial
        else:
            raise ValueError("independent iteration did not converge")
        residual = matrix @ u - f
        ends = {name: np.r_[actions[i,:6], actions[i+self.d-1,6:]]
                for name, (i, length, rot) in self.spans.items()}
        return (u.reshape(-1, 6), residual.reshape(-1, 6), ends, count, increment,
                magnitude(r.T @ residual), first_actions, actions, equivalent)

    def compare(self, case, response, raw, rows):
        need(response["id"] == case["id"] and response["mesh"]["converged"] is True and
             response["mesh"]["divisions"] == self.d and
             0 <= response["mesh"]["maximumNormalizedChange"] <= 1, "response identity or convergence")
        need(len(rows) == 39 and {row["entityId"] for row in rows} == set(self.names) and
             all(row["checkId"] == "rc-stability" and row["comboId"] == case["id"] for row in rows),
             "stability coverage")
        need(len(response["forces"]) == 39 and {x["id"] for x in response["forces"]} == set(self.names),
             "member coverage")
        u, residual, ends, iterations, change, free, seed, final, q = self.solve(case)
        errors = {"sectionProperties": self.section_delta, "freeResidual": free,
                  "relativeIncrement": change}

        def update(key, actual, expected):
            error = magnitude(np.subtract(actual, expected))
            need(math.isfinite(error), "nonfinite comparison " + key)
            errors[key] = max(errors.get(key, 0.), error)

        def check_support(name, target):
            val = residual[self.idx[name]]
            truth = [target[k] for k in UNITS]
            update("reactionForceKN", val[:3], truth[:3])
            update("reactionMomentKNm", val[3:], truth[3:])

        supports = {v["node"]: v for v in response["reactions"]}
        need(len(supports) == len(response["reactions"]) == 6 and set(supports) == set(self.base), "support coverage")
        for n in self.base:
            check_support(n, supports[n])
        update("reactionForceKN", sum(residual[self.idx[n], 2] for n in self.base), response["vertical"])
        need(len(response["levels"]) == len(self.stories) == 3, "story count")
        need({v["level"] for v in response["levels"]} == set(self.stories), "storey identities")
        for info in response["levels"]:
            moves = {v: (u[self.idx[v], :2]-u[self.idx[a], :2], span)
                     for a, v, span in self.stories[info["level"]]}
            need(len(moves) == 6, "story footprint")
            movement, height = moves[info["node"]]
            need(abs(info["height"]-height) < 1.e-12, "story height")
            update("levelMovementM", movement, [info["dx"], info["dy"]])
            update("storeyDrift", np.linalg.norm(movement)/height, info["ratio"])
            update("storeyDrift", max(np.linalg.norm(v)/h for v, h in moves.values()), info["ratio"])
        update("storeyDrift", max(v["ratio"] for v in response["levels"]), response["maximumDrift"])
        if raw is not None:
            need(set(raw["memberResults"]) == set(self.names) and
                 raw["combo"] == case and raw["method"] == "direct", "raw coverage")
            for n, i in self.idx.items():
                update("translationM", u[i, :3], raw["disp"][n][:3])
                update("rotationRad", u[i, 3:], raw["disp"][n][3:])
            for n in self.base:
                check_support(n, raw["reactions"][n])
            for name, force in ends.items():
                expected = raw["memberResults"][name]["end"]
                for first in (0,6):
                    update("memberEndForceKN", force[first:first+3], expected[first:first+3])
                    update("memberEndMomentKNm", force[first+3:first+6], expected[first+3:first+6])

        marked = []
        count = 0
        if case["type"] == "strength":
            index = {row["entityId"]: row for row in rows}
            for member in self.names:
                row = index[member]
                moments = {v["axis"]:v for v in row["moments"]}
                need(len(row["moments"])==2 and set(moments)=={"My","Mz"}, "moment axes")
                start, length, rot = self.spans[member]
                exceeded = False
                for axis, actual in moments.items():
                    control = actual["control"]
                    at_x = control["x"]/length
                    need(-1.e-12 <= at_x <= self.d+1.e-12, "control coordinate")
                    j = min(max(int(math.floor(at_x)),0),self.d-1)
                    for run, key, target in ((seed, "firstControlMomentKNm", "firstOrder"),
                                             (final, "secondControlMomentKNm", "secondOrder")):
                        fit = moment_poly(axis,run,q,start+j,length)
                        update(key, at(fit,at_x-j),control[target])
                    high = any(above_limit(moment_poly(axis, seed, q, i, length),
                                           moment_poly(axis, final, q, i, length))
                               for i in range(start, start+self.d))
                    need(high == (actual["exceedances"]>0), case["id"]+" "+member+" "+axis+" amplification")
                    count += int(high)
                    exceeded |= high
                need(row["status"] == ("NG" if exceeded else "OK"), "stability disposition "+member)
                if exceeded:
                    marked.append(member)
        else:
            need(case["type"] == "service" and
                 all(v["status"]=="N_A" for v in rows), "service applicability")
        return {"caseId":case["id"], "divisions":self.d, "iterations":iterations,
                "maximumErrors":errors, "amplificationNG":marked, "exceedingAxes":count}


def check(book, review, raw_dir):
    m = book["pages"][0]["model"]
    need(book["version"] == 2 and len(book["pages"]) == 1 and
         m["meta"]["projectId"] == "RC31-THREE-STOREY-V1", "RC31 Book required")
    combos = {c["id"]: c for c in m["loadCombinations"]}
    need(len(combos) == len(m["loadCombinations"]) == len(review["responses"]) == 21 and
         review["comboIds"] == list(combos) and
         set(combos) == {r["id"] for r in review["responses"]}, "combination coverage")
    need({c["id"] for c in combos.values() if c["type"] == "service"} == {"D-ONLY", "SLS-G", "SLS-DL"}
         and sum(c["type"] == "strength" for c in combos.values()) == 18, "combination intent")
    frames = {}
    results = []
    for response in review["responses"]:
        case_id = response["id"]
        need(all(c.isalnum() or c == "-" for c in case_id), "unexpected combination id")
        raw = read(raw_dir / (case_id+".json")) if raw_dir else None
        divisions = response["mesh"]["divisions"]
        if divisions not in frames:
            frames[divisions] = Frame(m, divisions)
        if raw is not None:
            need(raw["stiffnessProvenance"]["sourceModelHash"] == review["sourceHash"] and
                 raw["stiffnessProvenance"]["frameRefinement"]["divisions"] == divisions, "stale set")
        stability = [row for row in review["rows"] if row["comboId"]==case_id and row["checkId"]=="rc-stability"]
        results.append(frames[divisions].compare(combos[case_id],response,raw,stability))
    return results


def refine_selected(book, review):
    """Compare the selected mesh with twice as many segments per member."""
    model = book["pages"][0]["model"]
    cache, runs = {}, []
    for combo, record in zip(model["loadCombinations"], review["responses"], strict=True):
        need(combo["id"] == record["id"], "combination order")
        n = record["mesh"]["divisions"]
        if n not in cache:
            cache[n] = Frame(model, n)
        if 2*n not in cache:
            cache[2*n] = Frame(model, 2*n, finer=True)
        a, b = cache[n], cache[2*n]
        u1, s1, e1, *_ = a.solve(combo)
        u2, s2, e2, _, inc, res, seed, final, q = b.solve(combo)
        need(res < TOLERANCES["freeResidual"] and inc < TOLERANCES["relativeIncrement"],
             "refined solve residual")
        fixed = [b.idx[node] for node in b.base]
        report = {
            "comboId": combo["id"], "cells": n, "finer": 2*n,
            "translationM": magnitude(u2[:24, :3]-u1[:24, :3]),
            "rotationRad": magnitude(u2[:24, 3:]-u1[:24, 3:]),
            "reactionForceKN": magnitude(s2[fixed, :3]-s1[fixed, :3]),
            "reactionMomentKNm": magnitude(s2[fixed, 3:]-s1[fixed, 3:]),
            "memberEndForceKN": max(magnitude((e2[k]-e1[k]).reshape((2,6))[:, :3]) for k in e1),
            "memberEndMomentKNm": max(magnitude((e2[k]-e1[k]).reshape((2,6))[:, 3:]) for k in e1)}
        if combo["type"] == "strength":
            ids, axes = [], set()
            recorded = {(row["entityId"], axis["axis"]) for row in review["rows"]
                        if row["comboId"] == combo["id"] and row["checkId"] == "rc-stability"
                        for axis in row["moments"] if axis["exceedances"] > 0}
            for key, (start, length, _) in b.spans.items():
                any_axis = False
                for axis in ("My", "Mz"):
                    high = any(above_limit(moment_poly(axis, seed, q, i, length),
                                           moment_poly(axis, final, q, i, length))
                               for i in range(start, start+2*n))
                    any_axis |= high
                    if high:
                        axes.add((key, axis))
                if any_axis:
                    ids.append(key)
            ng = [r["entityId"] for r in review["rows"] if r["comboId"] == combo["id"] and
                  r["status"] == "NG" and r["checkId"] == "rc-stability"]
            report.update(fineNG=len(ids), fineAxes=len(axes), comparedAxes=len(b.spans)*2,
                          newAxes=sorted(axes-recorded), clearedAxes=sorted(recorded-axes),
                          additional=sorted(set(ids)-set(ng)),
                          resolved=sorted(set(ng)-set(ids)))
        runs.append(report)
    metrics = {k:max(r[k] for r in runs) for k in runs[0] if k not in {"comboId", "cells", "finer"}}
    summary = {"combinations": len(runs), "fineNG": sum(r.get("fineNG", 0) for r in runs),
               "fineAxes": sum(r.get("fineAxes", 0) for r in runs),
               "comparedAxes": sum(r.get("comparedAxes", 0) for r in runs),
               "axisChanges": sum(len(r.get(k, [])) for r in runs for k in ("newAxes", "clearedAxes")),
               "additional": sum(len(r.get("additional", [])) for r in runs),
               "resolved": sum(len(r.get("resolved", [])) for r in runs),
               "maxAbsoluteDifferences": metrics}
    return {"summary":summary, "results":runs}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("--before-sets", type=Path)
    p.add_argument("--trial-sets", type=Path)
    p.add_argument("--output", type=Path)
    p.add_argument("--refine", action="store_true", help="also check twice the divisions in the selected frame")
    args = p.parse_args()
    packet = read(args.folder / "review.json")
    need(packet["version"] in ("rc31-elastic-pilot-v1","rc31-elastic-pilot-v2"), "version mismatch")
    need(packet["selected"] == "trial" and packet["designTransferAllowed"] is False,
         "RC31 pilot with an accepted trial required")
    need(bool(args.before_sets) == bool(args.trial_sets), "supply both sets or none")
    results = {}
    for key, filename, raw in (("before", "before-book.json", args.before_sets),
                               ("trial", "selected-book.json", args.trial_sets)):
        book = read(args.folder/filename)
        results[key] = check(book, packet[key], raw)
    all_rows = results["before"]+results["trial"]
    worst = {key: max(r["maximumErrors"][key] for r in all_rows if key in r["maximumErrors"])
             for key in sorted(set().union(*(set(r["maximumErrors"]) for r in all_rows)))}
    failures = [k for k,v in worst.items() if not v <= TOLERANCES[k]]
    report = {"scope":"rc31-fixed-frame-independent-v1", "solver":"Gauss quadrature / sparse LU / axial fixed point",
              "fullRawCompared":bool(args.before_sets), "responses":len(all_rows),
              "designTransferAllowed":False, "tolerances":{k:TOLERANCES[k] for k in worst},
              "maximumErrors":worst, "failures":failures, "ok":not failures,
              "amplification":{k:{"ng":sum(len(x["amplificationNG"]) for x in series),
                                  "axes":sum(x["exceedingAxes"] for x in series)}
                               for k,series in results.items()},
              "sourceHashes":{k:packet[k]["sourceHash"] for k in results}}
    extra = {}
    if args.refine:
        extra = refine_selected(book, packet["trial"])
        report["meshSensitivity"] = extra["summary"]
    print(json.dumps(report, allow_nan=False))
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as stream:
            json.dump({**report,"results":results,"refined":extra.get("results",[])},stream,ensure_ascii=False,indent=2,allow_nan=False)
            stream.write("\n")
    need(not failures, "independent check failed: "+", ".join(failures))


if __name__ == "__main__":
    main()
