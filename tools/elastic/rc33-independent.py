"""Independent elastic first-order check of the fixed RC33 pilot.

Usage: python tools/elastic/rc33-independent.py RUN [--output CHECK.json]
RUN contains before-book.json, selected-book.json, review.json and first-order.json.
Requires NumPy and SciPy. Reuses the independent Python element assembly,
Book reader and footing audit from RC31. The Direct solver is never run here.
Numerical agreement for these two inputs does not qualify a design or
resolve the separate Direct moment checks.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy
from typing import NamedTuple, Optional

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import splu


ref = runpy.run_path(str(Path(__file__).with_name("rc31-independent.py")))
Frame, need, magnitude = ref["Frame"], ref["need"], ref["magnitude"]
reader = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
book_model, unique = reader["book_model"], reader["unique"]
audit_footings = runpy.run_path(str(Path(__file__).with_name("rc31-footing-audit.py")))["verify"]

BOOKS = {"before": "before-book.json", "trial": "selected-book.json"}
SERVICE = {"D-ONLY", "SLS-DL", "SLS-G"}
NO_SHEAR = {"ULS-G1", "ULS-G2"}
TOL = {
    "reactionForceKN": 1.e-6, "reactionMomentKNm": 1.e-6,
    "memberEndForceKN": 1.e-6, "memberEndMomentKNm": 1.e-6,
    "translationM": 1.e-9, "rotationRad": 1.e-9,
    "peakForceKN": 1.e-6, "peakMomentKNm": 1.e-6, "driftRatio": 1.e-10,
    "diaphragmForceKN": 1.e-6, "diaphragmMomentKNm": 1.e-6,
    "floorBalanceKN": 1.e-6, "floorBalanceKNm": 1.e-6,
    "freeResidual": 1.e-7, "cutBalanceKN": 1.e-6,
    "sumPuKN": 1.e-6, "shearKN": 1.e-6, "driftM": 1.e-9,
    "gravityDriftM": 1.e-9, "totalDriftM": 1.e-9,
    "superpositionDisplacement": 1.e-9, "superpositionActions": 1.e-6,
    "lengthM": 1.e-10, "radiusM": 1.e-10,
    "slenderness": 1.e-9, "q": 1.e-9, "envelope": 1.e-9, "flexibilityPerKN": 1.e-13,
}


def index(rows, *keys):
    need(isinstance(rows, list), "expected array of " + str(keys))
    result = {}
    for row in rows:
        key = tuple(row[k] for k in keys)
        need(all(type(x) is (int if k == "level" else str) for x, k in zip(key, keys)),
             "invalid identity " + str(key))
        if len(keys) == 1:
            key = key[0]
        need(key not in result, "duplicate " + str(key))
        result[key] = row
    return result


def number(x):
    return type(x) in (int, float) and math.isfinite(x)


def compare(errors, key, value, target, label):
    # Reject nulls, bools, numeric strings and accidental NumPy broadcasting.
    values = target if isinstance(target, list) else [target]
    need(all(map(number, values)) and np.shape(value) == np.shape(target), label + " invalid " + key)
    delta = magnitude(np.subtract(value, target))
    need(delta <= TOL[key], f"{label} {key} error {delta:g}")
    errors[key] = max(errors[key], delta)


class Elastic(Frame):
    """Factor K once. Solve complete combinations and horizontal forces alone."""

    def __init__(self, model):
        super().__init__(model, 4)
        need(self.section_delta <= ref["TOLERANCES"]["sectionProperties"], "section data mismatch")
        self.members = index(model["members"], "id")
        self.matrix = coo_matrix((self.K.ravel()[self.mask], self.axes),
                                 shape=(6*self.count,)*2).tocsr()
        r = self.restrict
        self.factor = splu((r.T @ self.matrix @ r).tocsc())

    def solve_linear(self, combo, errors, *, split=True):
        # Keep physical loads for cut equilibrium independent of consistent
        # finite-element load vectors. All UDLs lie in horizontal floor planes.
        applied = np.zeros((len(self.idx), 3))
        rhs = np.zeros((self.count, 6))
        fixed = np.zeros((len(self.dofs), 12))
        for load in self.loads:
            fac = combo["factors"].get(load["case"], 0)
            if not fac:
                continue
            axis = "xyz".index(load["dir"][1])
            fac *= {"+": 1, "-": -1}[load["dir"][0]]
            if load["type"] == "nodal":
                j = self.idx[load["node"]]
                applied[j, axis] += fac*load["P"]
                rhs[j, axis] += fac*load["P"]
            else:
                member = self.members[load["member"]]
                start, dx, rot = self.spans[member["id"]]
                need(load["type"] == "udl" and axis == 2 and rot[1, 2] == 1, "UDL direction")
                total = fac*load["w"]*dx
                applied[self.idx[member["n1"]], 2] += total*self.d
                fixed[start:start+self.d, [1, 5, 7, 11]] += total*np.array([.5, dx/12, .5, -dx/12])
        horizontal = np.zeros_like(rhs)
        horizontal[:, :2] = rhs[:, :2]
        np.add.at(rhs.ravel(), self.dofs, np.einsum("eij,ei->ej", self.T, fixed))
        loads = rhs.reshape(-1, 1)
        if split and np.any(horizontal):
            loads = np.column_stack((rhs.ravel(), horizontal.ravel()))
        r = self.restrict
        u = r @ self.factor.solve(r.T @ loads)
        residual = self.matrix @ u - loads
        compare(errors, "freeResidual", magnitude(r.T @ residual), 0., combo["id"])
        full = u[:, 0].reshape(-1, 6)
        lateral = u[:, 1].reshape(-1, 6) if u.shape[1] == 2 else np.zeros_like(full)
        local = np.einsum("eij,ej->ei", self.T, u[:, 0][self.dofs])
        forces = np.einsum("eij,ej->ei", self.local, local)-fixed
        ends = {key: np.r_[forces[i, :6], forces[i+self.d-1, 6:]]
                for key, (i, _, _) in self.spans.items()}
        return applied, full, lateral, residual[:, 0].reshape(-1, 6), ends


def compare_peaks(end, length, target, label, errors):
    # Fixed model with nodal loads and uniform loads along local y only.
    # Check either sign when absolute peaks at two sections coincide.
    for i, field in enumerate(("N", "Vy", "Vz", "Tq", "My", "Mz")):
        metric = "peakForceKN" if i < 3 else "peakMomentKNm"
        sign = -1 if field == "My" else 1
        values = [-sign*end[i], sign*end[6+i]]
        if field == "Mz":
            c = -(end[1]+end[7])*length/2
            b = values[1]-values[0]-c
            if c and 0 < -b/(2*c) < 1:
                values.append(values[0]-b*b/(4*c))
        limit = max(map(abs, values))
        possible = [x for x in values if limit-abs(x) <= TOL[metric]]
        need(number(target[field]), label + " invalid " + field)
        peak = min(possible, key=lambda x: abs(x-target[field]))
        compare(errors, metric, peak, target[field], label + "/" + field)


def compare_response(frame, response, full, residual, ends, errors):
    mesh = response["mesh"]
    need(mesh["converged"] is True and mesh["tolerance"] == .01 and
         number(mesh["comparisons"]) and mesh["comparisons"] > 0 and
         (mesh["divisions"], mesh["previousDivisions"]) in ((4, 3), (6, 4), (8, 6)) and
         number(mesh["maximumNormalizedChange"]) and 0 <= mesh["maximumNormalizedChange"] <= 1,
         response["id"] + " mesh convergence evidence")
    displacements = response["displacements"]
    reactions = index(response["reactions"], "node")
    forces = index(response["forces"], "id")
    need(reactions.keys() == set(frame.base) and forces.keys() == ends.keys() and
         displacements.keys() == frame.idx.keys(), "response coverage")
    for node, target in displacements.items():
        label = response["id"] + "/" + node
        actual = full[frame.idx[node]]
        need(isinstance(target, list) and len(target) == 6, label + " displacement")
        compare(errors, "translationM", actual[:3], target[:3], label)
        compare(errors, "rotationRad", actual[3:], target[3:], label)
    for node, row in reactions.items():
        label = response["id"] + "/" + node
        target = [row[k] for k in ref["UNITS"]]
        actual = residual[frame.idx[node]]
        compare(errors, "reactionForceKN", actual[:3], target[:3], label)
        compare(errors, "reactionMomentKNm", actual[3:], target[3:], label)
    compare(errors, "reactionForceKN", sum(residual[frame.idx[n], 2] for n in frame.base),
            response["vertical"], response["id"])
    levels = index(response["levels"], "level")
    need(levels.keys() == frame.stories.keys(), "storey summary coverage")
    maxima = []
    for level, item in levels.items():
        points = {v: (full[frame.idx[v], :2]-full[frame.idx[u], :2], h)
                  for u, v, h in frame.stories[level]}
        shift, height = points[item["node"]]
        maxima.append(max(np.linalg.norm(d)/h for d, h in points.values()))
        compare(errors, "driftM", shift, [item["dx"], item["dy"]], response["id"])
        compare(errors, "lengthM", height, item["height"], response["id"])
        compare(errors, "driftRatio", maxima[-1], item["ratio"], response["id"])
    compare(errors, "driftRatio", max(maxima), response["maximumDrift"], response["id"])
    for member, actual in ends.items():
        label = response["id"] + "/" + member
        target = forces[member]["end"]
        need(isinstance(target, list) and len(target) == 12, label + " local end actions")
        for i in (0, 6):
            compare(errors, "memberEndForceKN", actual[i:i+3], target[i:i+3], label)
            compare(errors, "memberEndMomentKNm", actual[i+3:i+6], target[i+3:i+6], label)
        compare_peaks(actual, frame.spans[member][1]*frame.d, forces[member], label, errors)
    # Canonical order for a second check on the product's own superposition.
    disps = np.asarray([displacements[k] for k in frame.idx])
    supports = np.asarray([[reactions[n][k] for k in ref["UNITS"]] for n in frame.base])
    member_ends = np.asarray([forces[m]["end"] for m in frame.names])
    return disps, np.r_[supports.ravel(), member_ends.ravel()]


def beam_axial(ends, beams):
    return max(abs(ends[member][i]) for member in beams for i in (0, 6))


def extra_solves(frame, combos, run, beams, errors):
    # Build the 8 signed lateral and 3 gravity patterns from the Book itself.
    expected, split = {}, {}
    for cid, combo in combos.items():
        if cid in SERVICE | NO_SHEAR:
            continue
        factors = combo["factors"]
        lateral, = [k for k in factors if k not in ("D", "L", "S")]
        gravity = {k: v for k, v in factors.items() if k != lateral}
        gravity_id = "G-" + json.dumps(gravity, separators=(",", ":"))
        expected[lateral] = {lateral: factors[lateral]}
        expected[gravity_id] = gravity
        split[cid] = lateral, gravity_id
    extra = index(run["extra"], "id")
    need(len(expected) == 11 and len(split) == 16 and expected.keys() == extra.keys(), "extra patterns")
    vectors = {}
    max_axial = 0.
    for key, factors in expected.items():
        reported = extra[key]
        need(reported["factors"] == factors and all(map(number, reported["factors"].values())),
             key + " extra factors")
        case = dict(id=key, factors=factors)
        _, full, _, residual, ends = frame.solve_linear(case, errors, split=False)
        vectors[key] = compare_response(frame, reported, full, residual, ends, errors)
        max_axial = max(max_axial, beam_axial(ends, beams))
    return {cid: (vectors[lat], vectors[grav]) for cid, (lat, grav) in split.items()}, max_axial


def columns(model, frame, screen, errors):
    details = index(model["designDetails"]["reinforcement"], "memberId")
    sections = {s["id"]+"@"+str(s["version"]): s for s in model["sections"]}
    reported = index(screen["columns"], "memberId", "axis")
    need(details.keys() == frame.members.keys() and len(reported) == 36, "member coverage")
    need(set(frame.stories) == {1, 2, 3} and all(len(group) == 6 for group in frame.stories.values()),
         "storey geometry")
    spans, slender = {}, []
    for key, m in frame.members.items():
        detail = details[key]
        _, dx, rot = frame.spans[key]
        column = rot[0, 2] == 1
        need(detail["memberRole"] == ("compression-member" if column else "flexural-member") and
             detail["stabilityStandard"] == detail["secondOrderStiffnessStandard"] == "KDS-142020-2022"
             and detail["start"] == 0 and detail["end"] == 1, key + " member role")
        if not column:
            continue
        need(detail["lateralSustainedRatio"] == 0 and np.array_equal(rot[1:], np.eye(3)[:2]),
             key + " column assumptions")
        spans[m["n1"], m["n2"]] = key
        # Joint-to-joint length bounds the clear length. k=1 is conditional
        # on storey restraint. H and B correspond to displacement in X and Y.
        length = dx*frame.d
        for axis, dim in (("X", "H"), ("Y", "B")):
            radius = .3*sections[m["secId"]]["params"][dim]/1000
            value = length/radius
            item = reported[key, axis]
            need(number(item["k"]) and item["k"] == 1 and item["limit"] == 22,
                 key + " slenderness assumptions")
            compare(errors, "lengthM", length, item["length"], key)
            compare(errors, "radiusM", radius, item["radius"], key)
            compare(errors, "slenderness", value, item["slenderness"], key)
            slender.append(value)
    need(len(spans) == 18 and len(slender) == 36 and max(slender) <= 22, "short-column scope")
    compare(errors, "slenderness", max(slender), screen["maxSlenderness"], "maximum")
    return spans, max(slender)


class Storey(NamedTuple):
    compression: float
    shear: float
    lateral_drift: float
    flexibility: Optional[float]
    gravity_drift: float
    total_drift: float
    height: float


def story_checks(frame, combo, spans, applied, full, lateral, ends, errors):
    cid = combo["id"]
    info = {}
    for level, group in frame.stories.items():
        height = group[0][2]
        need(all(abs(h-height) < 1.e-10 for _, _, h in group), "uneven storey")
        above = [frame.idx[v] for i, rows in frame.stories.items() if i >= level for _, v, _ in rows]
        total = applied[above].sum(axis=0)
        cut = np.array([ends[spans[u, v]][:3] for u, v, _ in group])
        need(min(cut[:, 0]) > 0, cid + " noncompressive column")
        # Column local +x points up, +y and +z align with global X and Y.
        pu = float(cut[:, 0].sum())
        balance = cut.sum(axis=0)[[1, 2, 0]] + total
        compare(errors, "cutBalanceKN", magnitude(balance), 0., cid)
        shifts = np.array([lateral[frame.idx[v]]-lateral[frame.idx[u]] for u, v, _ in group])
        total_shift = np.array([full[frame.idx[v]]-full[frame.idx[u]] for u, v, _ in group])
        gravity_shift = total_shift-shifts
        need(magnitude(shifts[:, 5]) <= 1.e-10 and magnitude(np.ptp(shifts[:, :2], axis=0)) <= 1.e-9,
             cid + " torsional lateral response")
        need(np.count_nonzero(total[:2]) == (0 if cid in NO_SHEAR else 1), cid + " direction")
        for i, axis in enumerate("XY"):
            shear = float(total[i])
            if shear:
                need(abs(shear) > 1.e-9 and min(shifts[:, i]*shear) > 0, cid + " drift direction")
                drift = magnitude(shifts[:, i])
                ratio = drift/(abs(shear)*height)
            else:
                need(magnitude(shifts[:, i]) <= 1.e-9, cid + " transverse drift")
                drift, ratio = 0., None
            info[cid, level, axis] = Storey(pu, shear, drift, ratio, magnitude(gravity_shift[:, i]),
                                             magnitude(total_shift[:, i]), height)
    return info


def compare_screen(rows, screen, errors):
    need(screen["eligible"] is True and screen["globalStabilityQualified"] is False and
         screen["observed"] == 48 and screen["undefinedQ"] == 60 and
         screen["limitQ"] == .05 and screen["limitSlenderness"] == 22,
         "screen scope or declared limits")
    targets = index(screen["stories"], "comboId", "level", "axis")
    need(len(rows) == 108 and rows.keys() == targets.keys(), "story/axis coverage")
    floors = index(screen["floors"], "level", "axis")
    need(len(floors) == 6, "storey summary count")
    compliance = {}
    for level in (1, 2, 3):
        for axis in "XY":
            by_case = {cid: val.flexibility for (cid, lev, ax), val in rows.items()
                       if (lev, ax) == (level, axis) and val.flexibility is not None}
            expected = {f"{p}-{load}{axis}-{s}" for p in ("MAX", "MIN") for load in "EW" for s in "NP"}
            need(set(by_case) == expected, "missing signed E/W pattern")
            compliance[level, axis] = max(by_case.values())
            floor = floors[level, axis]
            label = f"floor {level}/{axis}"
            compare(errors, "flexibilityPerKN", compliance[level, axis], floor["flexibility"], label)
            possible = {targets[c, level, axis]["pattern"] for c, v in by_case.items()
                        if compliance[level, axis]-v <= TOL["flexibilityPerKN"]}
            need(floor["pattern"] in possible, label + " governing lateral pattern")
    q_values, bounds = {}, {}
    for key, value in rows.items():
        item = targets[key]
        label = "/".join(map(str, key))
        need(item["governingPattern"] == floors[key[1:]]["pattern"], label + " governing pattern")
        compare(errors, "lengthM", value.height, item["height"], label)
        compare(errors, "sumPuKN", value.compression, item["sumPu"], label)
        compare(errors, "shearKN", value.shear, item["shear"], label)
        compare(errors, "driftM", value.lateral_drift, item["drift"], label)
        compare(errors, "gravityDriftM", value.gravity_drift, item["gravityDrift"], label)
        compare(errors, "totalDriftM", value.total_drift, item["totalDrift"], label)
        if value.flexibility is None:
            need(item["q"] is item["pattern"] is item["flexibility"] is None and
                 item["drift"] == item["shear"] == 0, label + " undefined Q")
        else:
            direction = key[0].split("-")[1] + ("-NEG" if value.shear < 0 else "")
            need(item["pattern"] == direction, label + " signed lateral pattern")
            compare(errors, "flexibilityPerKN", value.flexibility, item["flexibility"], label)
            q_values[key] = value.flexibility*value.compression
            compare(errors, "q", q_values[key], item["q"], label)
        bounds[key] = compliance[key[1:]]*value.compression
        compare(errors, "envelope", bounds[key], item["envelope"], label)
    for key, floor in floors.items():
        compare(errors, "q", max(v for k, v in q_values.items() if k[1:] == key),
                floor["maxQ"], str(key))
        compare(errors, "envelope", max(v for k, v in bounds.items() if k[1:] == key),
                floor["maxEnvelope"], str(key))
    high_q, high_bound = max(q_values.values()), max(bounds.values())
    need(len(q_values) == 48 and 0 < high_q <= high_bound <= .05, "storey stability scope")
    compare(errors, "q", high_q, screen["maxQ"], "maximum")
    compare(errors, "envelope", high_bound, screen["maxEnvelope"], "maximum")
    return dict(activeQ=len(q_values), undefinedQ=len(rows)-len(q_values),
                maxGravityDriftM=max(v.gravity_drift for v in rows.values()),
                maxTotalDriftM=max(v.total_drift for v in rows.values()),
                envelopes=len(bounds), maxQ=high_q, maxEnvelope=high_bound)


def floor_residuals(frame, response, applied, residual, errors):
    # A rigid diaphragm suppresses relative in-plane axial deformations.
    # Its nodal constraint actions are the unreduced K u - F at each floor
    # node. Reassemble the exported local end actions for a second check.
    assembled = np.zeros((len(frame.idx), 3))
    assembled[:, :2] = -applied[:, :2]
    for row in response["forces"]:
        member = frame.members[row["id"]]
        rotation = frame.spans[row["id"]][2]
        for i, key in ((0, "n1"), (6, "n2")):
            j = frame.idx[member[key]]
            assembled[j, :2] += (rotation.T @ row["end"][i:i+3])[:2]
            assembled[j, 2] += rotation[:, 2] @ row["end"][i+3:i+6]
    results = {}
    for level, group in frame.stories.items():
        nodes = [v for _, v, _ in group]
        indices = [frame.idx[n] for n in nodes]
        actions = residual[indices][:, [0, 1, 5]]
        difference = actions-assembled[indices]
        label = response["id"] + "/" + str(level)
        compare(errors, "diaphragmForceKN", magnitude(difference[:, :2]), 0., label)
        compare(errors, "diaphragmMomentKNm", magnitude(difference[:, 2]), 0., label)
        x, y = np.array([frame.coords[n][:2] for n in nodes]).T
        fx, fy, mz = actions.T
        compare(errors, "floorBalanceKN", magnitude(actions[:, :2].sum(axis=0)), 0., label)
        compare(errors, "floorBalanceKNm", sum(mz+x*fy-y*fx), 0., label)
        results[response["id"], level] = dict(zip(nodes, actions[:, :2]))
    return results


def compare_diaphragms(rows, screen, errors):
    need(len(rows) == 63 and all(len(v) == 6 for v in rows.values()), "constraint coverage")
    targets = index(screen["diaphragms"], "comboId", "level")
    need(rows.keys() == targets.keys(), "incomplete floor constraints")
    peaks = {}
    for key, forces in rows.items():
        values = {n: float(np.linalg.norm(v)) for n, v in forces.items()}
        peaks.update({(key[0], n): value for n, value in values.items()})
        item = targets[key]
        expected = index(item["forces"], "node")
        need(expected.keys() == forces.keys(), "incomplete floor nodes")
        for node, force in forces.items():
            compare(errors, "diaphragmForceKN", force, [expected[node]["fx"], expected[node]["fy"]],
                    key[0] + "/" + node)
        compare(errors, "diaphragmForceKN", max(values.values()), item["maxForce"], str(key))
    high = max(peaks.values())
    return dict(collectorTransfer="NOT_CHECKED", basis="In-plane nodal constraint reactions only",
                floorCuts=len(rows), nodeVectors=len(peaks), comparedFloors=len(targets),
                comparedNodes=6*len(targets), maxForceKN=high,
                governing=sorted(c+"/"+n for (c, n), v in peaks.items() if high-v <= TOL["diaphragmForceKN"]))


def audit(model, run):
    combos = index(model["loadCombinations"], "id")
    responses = index(run["responses"], "id")
    records = run["responses"] + run["extra"]
    profiles = {r["profileHash"] for r in records}
    need(len(profiles) == 1 and all(len(v) == 64 and set(v) <= set("0123456789abcdef")
                                  for v in profiles), "inconsistent stiffness profile")
    need(combos.keys() == responses.keys() and len(combos) == 21 and
         {k for k, c in combos.items() if c["type"] == "service"} == SERVICE and
         sum(c["type"] == "strength" for c in combos.values()) == 18, "combination scope")
    frame = Elastic(model)
    errors = dict.fromkeys(TOL, 0.)
    spans, max_slender = columns(model, frame, run["screen"], errors)
    beams = set(frame.names)-set(spans.values())
    pairs, max_beam_axial = extra_solves(frame, combos, run, beams, errors)
    rows, floors = {}, {}
    for cid, combo in combos.items():
        applied, full, lateral, residual, ends = frame.solve_linear(combo, errors)
        vectors = compare_response(frame, responses[cid], full, residual, ends, errors)
        floors.update(floor_residuals(frame, responses[cid], applied, residual, errors))
        if cid in pairs:
            for i, key in enumerate(("superpositionDisplacement", "superpositionActions")):
                left, right = pairs[cid]
                compare(errors, key, magnitude(vectors[i]-left[i]-right[i]), 0., cid)
        max_beam_axial = max(max_beam_axial, beam_axial(ends, beams))
        need(all(ends[k][0] > 0 > ends[k][6] for k in spans.values()), cid + " column axial sign")
        if cid in SERVICE:
            continue
        rows.update(story_checks(frame, combo, spans, applied, full, lateral, ends, errors))
    declared = max(max(abs(row["N"]), abs(row["end"][0]), abs(row["end"][6]))
                   for r in records for row in r["forces"] if row["id"] in beams)
    need(declared == run["screen"]["maxBeamAxial"] and max(declared, max_beam_axial) <= 1.e-8,
         "beam axial forces outside scope")
    checks = compare_screen(rows, run["screen"], errors)
    diaphragms = compare_diaphragms(floors, run["screen"], errors)
    return dict(combinations=len(combos), lateralSolves=len(pairs), superpositions=len(pairs),
                nodalVectors=len(combos)*len(frame.idx), supports=len(combos)*len(frame.base),
                memberEndVectors=len(combos)*len(frame.names), extraCases=len(run["extra"]),
                extraNodalVectors=len(run["extra"])*len(frame.idx),
                extraSupports=len(run["extra"])*len(frame.base),
                extraMemberEndVectors=len(run["extra"])*len(frame.names),
                columnAxes=2*len(spans), maxSlenderness=max_slender,
                maxBeamAxialKN=max_beam_axial, **checks, diaphragms=diaphragms, maximumErrors=errors)


def classify(model, run, baseline):
    def stability(part):
        return index([r for r in part["rows"] if r["checkId"] == "rc-stability"], "comboId", "entityId")

    rows, original = stability(run), stability(baseline)
    members = index(model["members"], "id")
    expected = {(c["id"], m) for c in model["loadCombinations"] for m in members}
    need(len(expected) == 819 and rows.keys() == original.keys() == expected, "stability coverage")
    columns_by_axis = index(run["screen"]["columns"], "memberId", "axis")
    column_ids = {key for key, _ in columns_by_axis}
    service = beams = checks = direct_flags = 0
    for (cid, member), row in rows.items():
        prior = original[cid, member]
        label = cid + "/" + member
        need("moments" not in row and row["incomplete"] is False, label + " first-order classification")
        if cid in SERVICE:
            need(all(r["status"] == "N_A" and r["reason"] == "CHECK_REQUIRES_STRENGTH_COMBINATION"
                     for r in (prior, row)), label + " service applicability")
            service += 1
            continue
        axes = index(prior["moments"], "axis")
        need(set(axes) == {"My", "Mz"}, label + " Direct axis coverage")
        flagged = any(a["exceedances"] for a in axes.values())
        need(prior["status"] == ("NG" if flagged else "OK") and
             prior["reason"] == ("DIRECT_MOMENT_AMPLIFICATION_LIMIT_EXCEEDED" if flagged else None),
             label + " Direct disposition changed")
        direct_flags += int(flagged)
        if member in column_ids:
            demand = max(columns_by_axis[member, axis]["slenderness"] for axis in "XY")
            need(row["status"] == "OK" and row["reason"] == "RC33_SHORT_COLUMN_SCREEN_SATISFIED"
                 and row["review"] is True and row["capacity"] == 22 and row["demand"] == demand
                 and row["ratio"] == demand/22, label + " column screen")
            checks += 1
        else:
            need(row["status"] == "N_A" and row["reason"] == "RC33_DIAPHRAGM_BEAM_AXIAL_COMPATIBILITY"
                 and row["ratio"] is None, label + " beam scope")
            beams += 1
    need((checks, beams, service) == (324, 378, 117) and direct_flags > 0 and
         direct_flags == baseline["summary"]["ngByCheck"]["rc-stability"], "paired coverage")
    return dict(rows=len(rows), columnsRequiringReview=checks, restrainedBeams=beams,
                serviceExcluded=service, directFlagsRetained=direct_flags)


def footing_transfer(model, run):
    # Exact handoff check, then re-evaluate weight, base resultants, pressure
    # equilibrium and the assumed settlement model using the RC31 auditor.
    ground = run["footingReview"]
    need(ground["status"] in {"NG", "PENDING_REVIEW"} and ground["designTransferAllowed"] is False
         and ground["summary"]["externalReviewCount"] == 18
         and ground["footings"] == model["designDetails"]["foundations"]
         and ground["ground"] == model["designDetails"]["ground"], "ground assumptions or scope")
    rows = index(ground["rows"], "comboId", "entityId")
    need(len(rows) == 126, "foundation transfer count")
    for response in run["responses"]:
        for support in response["reactions"]:
            key = response["id"], "foundation:" + support["node"]
            actual = rows[key]["reaction"]
            need(set(actual) == set(ref["UNITS"]) and all(number(actual[k]) and actual[k] == support[k]
                 for k in ref["UNITS"]), "reaction transfer " + str(key))
    return audit_footings(model, run)


def paired_model(folder, stage, direct, first):
    # Browser and CLI bar coordinates can differ at roundoff precision.
    # The unmodified Book must reproduce both hashes within this export.
    baseline, part = direct[stage], first[stage]
    need(baseline["sourceHash"] == part["sourceHash"], stage + " mismatched input hash")
    model = book_model(folder/BOOKS[stage], part, direct["version"])
    section, = [s for s in model["sections"] if s["id"] == "RC31-C"]
    size = 625 if stage == "before" else 660
    need(section["params"]["B"] == section["params"]["H"] == size, stage + " column size")
    combos = [c["id"] for c in model["loadCombinations"]]
    profiles = {r["profileHash"] for r in baseline["responses"]+part["responses"]+part["extra"]}
    need(len(profiles) == 1 and [r["id"] for r in baseline["responses"]] == combos and
         all(r["designTransferAllowed"] is False and r["globalMethodQualified"] is False
             and r["comboIds"] == combos for r in (baseline, part)), stage + " response scope")
    return model


def study_digest(raw):
    # Preserve original JS floating-point literals through key sorting.
    # The digest detects a stale export. It is not evidence of qualification.
    study = json.loads(raw, parse_float=reader["Literal"], object_pairs_hook=unique)
    reported = study.pop("digest")
    actual = hashlib.sha256(reader["canonical"](study).encode()).hexdigest()
    need(reported == actual, "stale first-order study digest")
    return actual


def verify(folder):
    direct = json.loads((folder/"review.json").read_bytes(), object_pairs_hook=unique)
    raw = (folder/"first-order.json").read_bytes()
    packet = json.loads(raw, object_pairs_hook=unique)
    request = dict(command="run_rc31_elastic_pilot", version=1, scenario="three-storey", maxCorrections=1)
    need(direct["request"] == request and direct["version"] == "rc31-elastic-pilot-v2"
         and direct["selected"] == "trial"
         and direct["comparison"]["accepted"] is True and direct["designTransferAllowed"] is False
         and direct["disposition"] == "NG" and direct["engineeringQualification"] == "NOT_ESTABLISHED",
         "original Direct review required")
    need(packet["version"] == "rc33-first-order-study-v1" and packet["disposition"] == "REVIEW_REQUIRED"
         and packet["request"] == dict(request, version=2, firstOrderStudy=True)
         and packet["request"]["firstOrderStudy"] is True and packet["diaphragmCollectorTransfer"] == "NOT_CHECKED"
         and packet["designTransferAllowed"] is False and packet["directSelected"] == direct["selected"],
         "first-order review scope")
    reports = {}
    for stage in BOOKS:
        part = packet[stage]
        model = paired_model(folder, stage, direct, packet)
        reports[stage] = audit(model, part)
        reports[stage]["stability"] = classify(model, part, direct[stage])
        reports[stage]["footingTransfer"] = footing_transfer(model, part)
    return dict(scope="rc33-independent-v1", ok=True, designTransferAllowed=False,
                globalStabilityQualified=False, diaphragmCollectorTransfer="NOT_CHECKED", groundBasis="assumed",
                purpose="Numerical agreement for the two fixed first-order cases only. "
                        "Direct moment flags and external reviews are unchanged.",
                basis="KDS 14 20 20:2022 4.4.1 and 4.4.5(3). Four Timoshenko elements per "
                      "member, 0.70/0.35 Ig. Q uses lateral-only first-order displacement. "
                      "Undefined directions retain null Q. Envelope uses maximum observed "
                      "drift/(absolute shear times storey height) for each storey and axis "
                      "times actual summed compression, limited to these load patterns. "
                      "Column length/radius bounds use joint spacing, k=1 conditional on "
                      "restraint, r=0.3h and conservative slenderness limit 22.",
                sourceHashes={k: packet[k]["sourceHash"] for k in BOOKS}, studyDigest=study_digest(raw),
                externalGroundReviewRequired=True, tolerances=TOL, **reports)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = verify(args.folder)
    text = json.dumps(result, allow_nan=False, indent=2)
    if args.output:
        with args.output.open("x", encoding="utf-8", newline="\n") as stream:
            stream.write(text+"\n")
    print(json.dumps({stage: result[stage] for stage in BOOKS}, allow_nan=False))


if __name__ == "__main__":
    main()
