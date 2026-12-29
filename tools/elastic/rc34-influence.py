"""Independent NumPy check of the RC34 elastic initial-action sensitivity.

Example (Python 3.11+, NumPy):
  python tools/elastic/rc34-influence.py --book detail-book.json \
      --compare redistribution.json --report matrix-check.json

The solver takes only a synthetic Book as mechanical input. Optional first-order
and application results are compared after all quantities have been assembled.
This is a sensitivity study, with no design approval or strength certification.
Forces are kN, lengths m, moments kN.m and material inputs MPa.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy

import numpy as np


def need(condition, message):
    if not condition:
        raise ValueError(message)


def index(rows):
    by_id = {r["id"]: r for r in rows}
    need(len(rows) == len(by_id), "repeated ID")
    return by_id


def maximum(x):
    return float(np.max(np.abs(x)))


def bound(x):
    """Worst absolute component of x @ signs, all signs independent."""
    return float(np.max(np.sum(np.abs(x), axis=1)))


def read_book(path):
    common = runpy.run_path(str(Path(__file__).with_name("rc31-book.py")))
    book = json.loads(
        path.read_bytes(), parse_float=common["Literal"], object_pairs_hook=common["unique"]
    )
    version = book["fixtureVersion"]
    need(version in {"rc34-kds-candidate-v1", "rc33-detail-study-v1"}, "wrong example")
    model = book["pages"][0]["model"]
    for case in model["analysisCases"]:
        for key in ("status", "lastRun", "staleReason"):
            case.pop(key, None)
    digest = hashlib.sha256(common["canonical"](model).encode()).hexdigest()
    return common["book_model"](path, {"sourceHash": digest}, version), digest


def element(m, coords, material, section, *, raised=False):
    """Recreate the rectangular section properties from the dimensions."""
    ident = m["id"]
    col = ident.startswith("C")
    delta = coords[m["n2"]] - coords[m["n1"]]
    length = float(np.linalg.norm(delta))
    axis = 2 if col else 0 if ident.startswith("BX") else 1
    p = material["elastic"]
    fc = material["strength"]["concrete"]["fck"]
    # The C39 grade sensitivity has two explicit trial records, distinct from the legacy materials.
    alternate = (69.2, "RC39-FC69p2@1") if raised or ident.startswith(("C2", "C3")) else (49.5, "RC39-FC49p5@1")
    zoned = (fc, m["matId"]) == alternate
    need(zoned or not m["matId"].startswith("RC39-FC"), "unexpected zoned grade")
    increment = min(6, fc / 10) if zoned else 4
    need(
        m["type"] == "frame"
        and m["releases"] == {"i": "rigid", "j": "rigid"}
        and m["localAxis"] == {"roll": 0, "strongAxis": "z"}
        and not m.get("taper")
        and section["shape"] == "RECT"
        and section["dimensionUnit"] == "mm"
        and (zoned or fc in (36, 40))
        and p["E"] == round(8500 * math.cbrt(fc + increment))
        and p["nu"] == 0.2
        and length > 0
        and delta[axis] == length
        and np.count_nonzero(delta) == 1,
        "unsupported member " + ident,
    )
    b, h = (section["params"][key] / 1000 for key in ("B", "H"))
    need(0 < b <= h and (not col or b == h), "rectangular beams and square columns only")
    E = p["E"] * 1000
    G = E / (2 * (1 + p["nu"]))
    area = b * h
    series = sum(math.tanh(i * math.pi * h / (2 * b)) / i**5 for i in range(1, 1000, 2))
    torsion = h * b**3 / 3 * (1 - 192 * b / (math.pi**5 * h) * series)
    iy, iz = h * b**3 / 12, b * h**3 / 12
    props = section["properties"]
    expected = dict(A=area, J=torsion, Ay=5 * area / 6, Az=5 * area / 6, Iy=iy, Iz=iz)
    need(
        all(math.isclose(v, props[k], rel_tol=1e-8) for k, v in expected.items()), "section properties"
    )
    stiffness = np.zeros((12, 12))
    for j, r in [(0, E * area), (3, G * torsion)]:
        ids = [j, j + 6]
        stiffness[np.ix_(ids, ids)] = np.array([[1, -1], [-1, 1]]) * r / length
    for v, r, sign, inertia in [(1, 5, 1, iz), (2, 4, -1, iy)]:
        ei = E * (0.70 if col else 0.35) * inertia
        psi = 12 * ei / (5 / 6 * G * area * length**2)
        d = sign * length
        a, beta = (4 + psi) * length**2, (2 - psi) * length**2
        block = np.array(
            [
                [12, 6 * d, -12, 6 * d],
                [6 * d, a, -6 * d, beta],
                [-12, -6 * d, 12, -6 * d],
                [6 * d, beta, -6 * d, a],
            ]
        )
        ids = [v, r, v + 6, r + 6]
        stiffness[np.ix_(ids, ids)] = block * ei / length**3 / (1 + psi)
    ex = delta / length
    ey = np.array([1.0, 0, 0] if col else [0.0, 0, 1])
    rotation = np.kron(np.eye(4), np.array([ex, ey, np.cross(ex, ey)]))
    limit = 0.75 * math.sqrt(fc) / 12 * area**2 / (2 * (b + h)) * 1000
    return stiffness, rotation, length, h, E, limit


class Frame:
    """Assemble the 144 DOF global frame, then condense to 63 DOF."""

    def __init__(self, model):
        nodes = index(model["nodes"])
        self.members = index(model["members"])
        self.columns = [k for k in self.members if k.startswith("C")]
        self.beams = [k for k in self.members if k.startswith(("BX", "BY"))]
        self.cases = {
            k: t for k, t in index(model["loadCombinations"]).items() if t["type"] == "strength"
        }
        self.loads = model["loads"]
        self.fixed = {k for k, r in nodes.items() if r.get("support") == "fixed"}
        self.coords = {k: np.array([r[u] for u in "xyz"]) for k, r in nodes.items()}
        self.idx = {k: np.arange(6) + i * 6 for i, k in enumerate(nodes)}
        settings = model["analysisSettings"]
        need(
            len(nodes) == 24
            and len(self.fixed) == 6
            and len(self.members) == 39
            and len(self.columns) == 18
            and len(self.beams) == 21
            and len(self.cases) == 18
            and len(self.loads) == 216
            and len(model["diaphragms"]) == 3
            and not model["links"]
            and settings["shearDeformation"]
            and not settings["includeSelfWeight"]
            and settings["elasticGeometricStiffness"] == "timoshenko-consistent-v1",
            "unsupported scope",
        )
        load_cases = index(model["loadCases"])
        for c in self.cases.values():
            need(c["factors"].keys() <= load_cases.keys(), "unknown case")
        for load in self.loads:
            point = (
                load["type"] == "nodal"
                and load["node"] in nodes
                and load["dir"] in ("-z", "+x", "-x", "+y", "-y")
            )
            line = load["type"] == "udl" and load["member"] in self.beams and load["dir"] == "-z"
            need((point or line) and load["case"] in load_cases, "unsupported load")
        self.K = np.zeros((144, 144))
        self.F = np.zeros((144, 63))
        self.data = {}
        materials = {f"{r['id']}@{r['version']}": r for r in model["materials"]}
        sections = {f"{r['id']}@{r['version']}": r for r in model["sections"]}
        raised = all(m["matId"] == "RC39-FC69p2@1" for m in self.members.values())
        for k, m in self.members.items():
            ids = np.r_[self.idx[m["n1"]], self.idx[m["n2"]]]
            km, R, *rest = element(m, self.coords, materials[m["matId"]], sections[m["secId"]], raised=raised)
            self.K[np.ix_(ids, ids)] += R.T @ km @ R
            self.data[k] = (ids, km, R, *rest)
        tied = set()
        for index_floor, floor in enumerate(model["diaphragms"]):
            nd = floor["nodeIds"]
            need(
                floor["type"] == "rigid"
                and len(nd) == len(set(nd)) == 6
                and not tied.intersection(nd)
                and len({self.coords[k][2] for k in nd}) == 1,
                "rigid floors",
            )
            tied.update(nd)
            j = 21 * index_floor
            center = sum(self.coords[k] for k in nd) / len(nd)
            for i, k in enumerate(nd):
                x, y, _ = self.coords[k] - center
                a = self.idx[k]
                self.F[a[0], j] = self.F[a[1], j + 1] = self.F[a[5], j + 2] = 1
                self.F[a[0], j + 2], self.F[a[1], j + 2] = -y, x
                self.F[a[2:5], np.arange(j + 3 + i * 3, j + 6 + i * 3)] = 1
        need(tied == nodes.keys() - self.fixed, "support and floor inventory")
        self.reduced = self.F.T @ self.K @ self.F
        np.linalg.cholesky(self.reduced)

    def solve(self, load):
        return self.F @ np.linalg.solve(self.reduced, self.F.T @ load)

    def baseline(self, case):
        """Reconstruct first-order forces, including fixed ends under UDL."""
        load, udl = np.zeros(144), dict.fromkeys(self.members, 0.0)
        for r in self.loads:
            factor = case["factors"].get(r["case"], 0)
            if r["type"] == "nodal":
                j = self.idx[r["node"]]["xyz".index(r["dir"][1])]
                load[j] += r["P"] * factor * (1 if r["dir"][0] == "+" else -1)
            else:
                udl[r["member"]] += r["w"] * factor
        fixed = {}
        for k, (ids, _, R, L, *_) in self.data.items():
            v = np.zeros(12)
            v[[1, 5, 7, 11]] = udl[k] * L * np.array([0.5, L / 12, 0.5, -L / 12])
            fixed[k] = v
            load[ids] -= R.T @ v
        u = self.solve(load)
        need(maximum(self.F.T @ (self.K @ u - load)) < 1e-8, "first-order equilibrium")
        forces = {k: km @ R @ u[ids] + fixed[k] for k, (ids, km, R, *_) in self.data.items()}
        return u, forces, udl

    def influence(self):
        """One unit end moment per axis and end with balancing local shears."""
        rhs = np.zeros((144, 72))
        initial = {}
        for i, k in enumerate(self.columns):
            ids, _, R, L, *_ = self.data[k]
            g = np.zeros((12, 72))
            for axis, (a, v, sign) in enumerate([(4, 2, -1), (5, 1, 1)]):
                for end in (0, 1):
                    j = i * 4 + 2 * axis + end
                    g[a + 6 * end, j] = 1
                    g[v, j], g[v + 6, j] = sign / L, -sign / L
            initial[k] = g
            rhs[ids] -= R.T @ g
        displ = self.solve(rhs)
        result, balance = {}, np.zeros_like(rhs)
        for k, (ids, km, R, *_) in self.data.items():
            v = km @ R @ displ[ids]
            if k in initial:
                v += initial[k]
            result[k] = v
            balance[ids] += R.T @ v
        # Horizontal forces are constrained by floor translation and rotation.
        # Project equilibrium before taking componentwise absolute values.
        base = np.zeros((6, 72))
        for k in sorted(self.fixed):
            p = balance[self.idx[k]]
            base[:3] += p[:3]
            base[3:] += p[3:] + np.cross(self.coords[k], p[:3].T).T
        return result, self.F.T @ balance, base

    def scale(self, f):
        # KDS 14 20 20 4.4.6 branch only. k=1, beta_dns=1. The full
        # difference Mc-M2 is imposed as a sensitivity, not a code demand.
        values = []
        for k in self.columns:
            _, _, _, L, h, E, _ = self.data[k]
            end = f[k]
            Pu = end[0]
            EI = 0.2 * E * h**4 / 12
            denom = 1 - Pu * L**2 / (0.75 * math.pi**2 * EI)
            need(Pu > 0 and denom > 0 and abs(end[6] + Pu) < 1e-7, "column compression and stability")
            for a, b in ((end[4], -end[10]), (-end[5], end[11])):
                large = max(abs(a), abs(b))
                floor = Pu * (0.015 + 0.03 * h)
                cm = (
                    1
                    if floor > large
                    else 0.6 + 0.4 * math.copysign(min(abs(a), abs(b)) / large, a * b)
                )
                delta = max(1, cm / denom)
                need(delta <= 1.4, "unsupported magnification factor")
                values.extend([delta * max(large, floor) - large] * 2)
        return np.array(values)


def moment_envelope(base, coeff, w, length):
    """Exact upper envelope on a span under transverse uniform loading.

    A quadratic baseline and every affine influence can change sign. Between
    consecutive zeros the absolute sum is quadratic and has at most one
    stationary point. Return an evaluator to accept tied maxima in comparisons.
    """
    a, b, c = -base[5], base[1], -w / 2
    p, r = -coeff[5], coeff[1]
    cuts = {0.0, length}
    if c:
        d = b * b - 4 * a * c
        if d >= 0:
            for sign in (-1, 1):
                x = (-b + sign * math.sqrt(d)) / (2 * c)
                if 0 < x < length:
                    cuts.add(x)
    elif b and 0 < -a / b < length:
        cuts.add(-a / b)
    for v, t in zip(p, r):
        if t and 0 < -v / t < length:
            cuts.add(-v / t)
    cuts = sorted(cuts)
    points = list(cuts)
    if c:
        for lo, hi in zip(cuts, cuts[1:]):
            x = (lo + hi) / 2
            sign = math.copysign(1, a + x * (b + x * c))
            slope = sign * b + np.sign(p + r * x) @ r
            stationary = -slope / (2 * sign * c)
            if lo < stationary < hi:
                points.append(stationary)

    def value(x):
        need(0 <= x <= length, "reported peak outside span")
        return float(abs(a + x * (b + x * c)) + np.sum(np.abs(p + r * x)))

    location = float(max(points, key=value))
    return value(location), location, value


def calculate(frame):
    basis, free, base = frame.influence()
    rows, peaks, baselines = [], {}, {}
    free_error, base_error, axial = 0.0, 0.0, 0.0
    for combo, case in frame.cases.items():
        u, f, udl = frame.baseline(case)
        baselines[combo] = (u, f)
        scale = frame.scale(f)
        free_error = max(free_error, bound(free * scale))
        base_error = max(base_error, bound(base * scale))
        duplicated = {node: np.zeros(2) for node in frame.coords}
        for i, k in enumerate(frame.columns):
            axial = max(axial, float(np.abs(basis[k][0] * scale).sum()))
            for end in ("n1", "n2"):
                node = frame.members[k][end]
                duplicated[node] += scale[4 * i : 4 * i + 4 : 2]
        for k in frame.beams:
            _, _, _, length, _, _, threshold = frame.data[k]
            response = basis[k] * scale
            d = f[k]
            peak = np.abs(d) + np.sum(np.abs(response), axis=1)
            need(peak[0] < 1e-8 and peak[6] < 1e-8, "beam axial force")
            need(
                maximum(response[:4] + response[6:10]) < 1e-8
                and maximum(response[5] + response[11] + length * response[7]) < 1e-8
                and maximum(response[4] + response[10] - length * response[8]) < 1e-8,
                "beam equilibrium",
            )
            mz, x, peaks[combo, k] = moment_envelope(d, response, udl[k], length)
            torsion = max(peak[3], peak[9])
            axis = 0 if k.startswith("BX") else 1
            duplicate = abs(d[3]) + sum(duplicated[frame.members[k][n]][axis] for n in ("n1", "n2"))
            rows.append(
                dict(
                    comboId=combo,
                    memberId=k,
                    Vy=float(max(peak[1], peak[7])),
                    Vz=float(max(peak[2], peak[8])),
                    My=float(max(peak[4], peak[10])),
                    Mz=mz,
                    x=x,
                    T=float(torsion),
                    threshold=threshold,
                    torsionRatio=float(torsion / threshold),
                    duplicateTransferExceeded=bool(duplicate >= threshold),
                )
            )
    need(len(rows) == 378 and free_error < 1e-8 and base_error < 1e-8, "equilibrium and inventory")
    summary = dict(
        dofs=63,
        unitActions=72,
        cases=len(rows),
        torsionExceeded=sum(v["torsionRatio"] >= 1 for v in rows),
        duplicateTransferExceeded=sum(v["duplicateTransferExceeded"] for v in rows),
        peakTorsion=max(rows, key=lambda v: v["torsionRatio"]),
        maxAxialChange=axial,
        freeResidual=free_error,
        baseResidual=base_error,
    )
    return summary, rows, peaks, baselines


def load_packet(path, source, key):
    def unique(pairs):
        obj = dict(pairs)
        need(len(pairs) == len(obj), "duplicate JSON key")
        return obj

    packet = json.loads(path.read_bytes(), object_pairs_hook=unique)
    need(packet["sourceHash"] == source, "source hash mismatch")
    part = packet.get(key, packet)
    need(part["sourceHash"] == source, "result hash mismatch")
    return part


def compare_linear(frame, baselines, linear):
    responses = index(linear["responses"])
    disp, end = 0.0, 0.0
    for combo, (u, f) in baselines.items():
        expected = responses[combo]
        actions = index(expected["forces"])
        need(
            actions.keys() == f.keys() and expected["displacements"].keys() == frame.idx.keys(),
            "linear result coverage",
        )
        for k, ids in frame.idx.items():
            dst = np.asarray(expected["displacements"][k], dtype=float)
            need(dst.shape == (6,) and np.isfinite(dst).all(), "invalid displacement")
            disp = max(disp, maximum(u[ids] - dst))
        for k, v in f.items():
            dst = np.asarray(actions[k]["end"], dtype=float)
            need(dst.shape == (12,) and np.isfinite(dst).all(), "invalid end force")
            end = max(end, maximum(v - dst))
    need(disp < 1e-9 and end < 1e-6, "first-order reference disagreement")
    return dict(cases=len(baselines), maxDisplacementDifference=disp, maxEndDifference=end)


def compare_application(summary, rows, peaks, reference):
    need(
        reference["designTransferAllowed"] is False and reference["methodReviewRequired"] is True,
        "unexpected approval",
    )
    by_key = {(v["comboId"], v["memberId"]): v for v in reference["rows"]}
    need(len(by_key) == len(reference["rows"]) == len(rows), "application coverage")
    differences = dict.fromkeys(("My", "Mz", "Vy", "Vz", "T", "threshold", "torsionRatio"), 0.0)
    location_error, alternate = 0.0, 0
    for v in rows:
        key = v["comboId"], v["memberId"]
        need(key in by_key, "missing application row")
        actual = by_key[key]
        for field in differences:
            val = actual[field]
            need(type(val) in (int, float) and math.isfinite(val), "nonfinite application response")
            differences[field] = max(differences[field], abs(v[field] - val))
        need(
            actual["duplicateTransferExceeded"] is v["duplicateTransferExceeded"],
            "different duplicated case",
        )
        x = actual["x"]
        need(type(x) in (int, float) and math.isfinite(x), "invalid peak location")
        location_error = max(location_error, abs(peaks[key](x) - v["Mz"]))
        alternate += int(abs(x - v["x"]) > 1e-7)
    ref = reference["summary"]
    for key in ("cases", "unitActions", "dofs", "torsionExceeded", "duplicateTransferExceeded"):
        need(ref[key] == summary[key], "application summary " + key)
    need(
        abs(ref["maxAxialChange"] - summary["maxAxialChange"]) < 1e-7
        and 0 <= ref["baseResidual"] < 1e-8
        and 0 <= ref["freeResidual"] < 1e-8,
        "application equilibrium",
    )
    peak = ref["peakTorsion"]
    need(
        abs(peak["torsionRatio"] - summary["peakTorsion"]["torsionRatio"]) < 1e-8
        and by_key[(peak["comboId"], peak["memberId"])] == peak,
        "application peak",
    )
    need(
        max(differences.values()) < 1e-7 and location_error < 1e-7, "application force or peak mismatch"
    )
    return dict(
        rows=len(rows),
        maxAbsoluteDifference=differences,
        maxMzDifferenceAtReportedX=location_error,
        alternatePeakLocations=alternate,
    )


def verify(args):
    model, source = read_book(args.book)
    frame = Frame(model)
    summary, rows, peaks, baselines = calculate(frame)
    result = dict(
        version="rc34-influence-v1",
        sourceHash=source,
        summary=summary,
        scope="Independent component action bounds. No strength or code certification.",
        designTransferAllowed=False,
        methodReviewRequired=True,
    )
    if args.linear:
        linear = load_packet(args.linear, source, "linear")
        result["firstOrder"] = compare_linear(frame, baselines, linear)
    if args.compare:
        ref = load_packet(args.compare, source, "transfer")
        result["application"] = compare_application(summary, rows, peaks, ref)
    if args.rows:
        result["rows"] = rows
    text = json.dumps(result, indent=2, allow_nan=False)
    if args.report:
        with args.report.open("x", encoding="utf-8", newline="\n") as output:
            print(text, file=output)
    else:
        print(text)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--book", type=Path, required=True, help="RC34 detail Book export")
    parser.add_argument("--linear", type=Path, help="optional first-order or detail review JSON")
    parser.add_argument("--compare", type=Path, help="optional application redistribution JSON")
    parser.add_argument("--report", type=Path, help="write a new JSON file instead of stdout")
    parser.add_argument("--rows", action="store_true", help="include all 378 action envelopes")
    verify(parser.parse_args())
