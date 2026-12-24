"""Conditional sway-magnification sensitivity for the RC34 synthetic pilot.

Python 3.11+, NumPy and SciPy. Use --run DIRECTORY --report NEW.json.
This check does not choose effective length factors, decide lateral restraint,
assign zero to an undefined Q, authorize design transfer or modify the model.
Force kN, displacement and length m, moments kN.m, elastic modulus kN/m².
"""

import argparse
import json
import math
from pathlib import Path
import runpy

import numpy as np
from scipy.sparse.linalg import splu

ROOT = Path(__file__).resolve().parent
FRAME = runpy.run_path(str(ROOT / "rc34-influence.py"))
ENERGY = runpy.run_path(str(ROOT / "rc34-energy.py"))
need = FRAME["need"]
maximum = FRAME["maximum"]
GRAVITY = ("D", "L", "S")
DIRECTIONS = ("X", "Y")


def end_value(v, axis, side):
    """Column local My and Mz correspond to frame motion in Y and X."""
    return float((v[4] if axis == "Y" else -v[5]) if side == 0 else (-v[10] if axis == "Y" else v[11]))


class Response:
    """Iterate axial forces independently using a consistent Timoshenko mesh."""

    def __init__(self, frame, div):
        self.frame = frame
        self.mesh = ENERGY["Mesh"](frame, div)
        self.factor = self.mesh.scale.diagonal()
        self.native = {}
        self.corner = {}
        self.col = {}
        for i, (name, (ids, k0, R, L, *_)) in enumerate(frame.data.items()):
            self.native[name] = i
            start = 63 + 6 * i * (div - 1)
            self.corner[name] = start
            if name in frame.columns:
                k, g = ENERGY["element"](k0, L, div)
                self.col[name] = (
                    R,
                    k,
                    g,
                    slice(start, start + 6),
                    slice(start + 6 * (div - 2), start + 6 * (div - 1)),
                )
        need(div in (4, 6, 8), "element divisions")

    def load(self, factors):
        """Physical loads only, including exact fixed end actions for each UDL."""
        force = np.zeros(self.mesh.size)
        fixed = np.zeros(144)
        for load in self.frame.loads:
            f = factors.get(load["case"], 0)
            if not f:
                continue
            direction = load["dir"]
            if load["type"] == "nodal":
                j = self.frame.idx[load["node"]]["xyz".index(direction[1])]
                fixed[j] += f * load["P"] * (1 if direction[0] == "+" else -1)
            else:
                k = load["member"]
                ids, _, R, L, *_ = self.frame.data[k]
                h = L / self.mesh.div
                end = np.zeros(12)
                end[[1, 5, 7, 11]] = f * load["w"] * h * np.array([0.5, h / 12, 0.5, -h / 12])
                v = R.T @ end
                fixed[ids] -= v
                for j in range(self.mesh.div - 1):
                    i = self.corner[k] + 6 * j
                    force[i : i + 6] -= v[:6] + v[6:]
        force[:63] = self.frame.F.T @ fixed
        return self.factor * force

    def axial(self, u):
        displacement = self.frame.F @ (self.factor[:63] * u[:63])
        return np.array([(k @ R @ displacement[ids])[0] for ids, k, R, *_ in self.frame.data.values()])

    def ends(self, u, P=None, geometric_only=False):
        """No transverse member loads on these columns."""
        physical = self.factor * u
        movement = self.frame.F @ physical[:63]
        result = {}
        for name, (R, k, g, first, last) in self.col.items():
            a = movement[self.frame.data[name][0]]
            kg = P[self.native[name]] * g if P is not None else 0.0
            constitutive = -kg if geometric_only else k - kg
            i = constitutive @ R @ np.r_[a[:6], physical[first]]
            j = constitutive @ R @ np.r_[physical[last], a[6:]]
            result[name] = np.r_[i[:6], j[6:]]
        return result

    def solve(self, case):
        gravity = self.load({k: v for k, v in case["factors"].items() if k in GRAVITY})
        lateral = self.load({k: v for k, v in case["factors"].items() if k not in GRAVITY})
        load = gravity + lateral
        elastic = self.mesh.solve(load)
        P = self.axial(elastic)
        for n in range(1, 13):
            op = self.mesh.K - self.mesh.geometric(P)
            decomposition = splu(op)
            u = decomposition.solve(load)
            next_p = self.axial(u)
            residual = maximum(next_p - P)
            if residual < 1e-9:
                break
            P = next_p
        need(residual < 1e-9 and maximum(op @ u - load) < 1e-10, "nonlinear solve")
        groups = {
            k: decomposition.solve(self.load({k: v})) for k, v in case["factors"].items() if k in GRAVITY
        }
        if any(k not in GRAVITY for k in case["factors"]):
            groups["H"] = decomposition.solve(lateral)
        need(maximum(u - sum(groups.values())) < 1e-10, "load split")
        first = self.ends(elastic)
        second = self.ends(u, P)
        # For the converged axial field, K(u2-u1)=Kg(P)u2. Split P and u2
        # by the active load groups at that same operator. Local recovery
        # also subtracts each element's Kg(P)u2. Sum all pairwise signed terms.
        interaction = {}
        for axial, pgroup in groups.items():
            normal = self.axial(pgroup)
            geo = self.mesh.geometric(normal)
            for motion, ugroup in groups.items():
                change = self.mesh.solve(geo @ ugroup)
                global_part = self.ends(change)
                local_part = self.ends(ugroup, normal, True)
                interaction[axial + motion] = {k: global_part[k] + local_part[k] for k in first}
        mismatch = max(maximum(second[k] - first[k] - sum(v[k] for v in interaction.values())) for k in first)
        need(mismatch < 1e-7, "geometric terms")
        return first, second, interaction, n, mismatch


def columns(frame, level):
    group = [k for k in frame.columns if k.startswith("C" + str(level))]
    need(len(group) == 6, "story membership")
    return group


def verify_geometry(frame, model):
    """No support or effective length is assigned by this routine."""
    details = {r["memberId"]: r for r in model["designDetails"]["reinforcement"]}
    need(
        all(details[k]["lateralSustainedRatio"] == 0 for k in frame.columns),
        "only the example without sustained lateral load is supported",
    )
    need(all((r["case"] in GRAVITY) == (r["dir"] == "-z") for r in frame.loads), "load direction")
    need(
        {r["type"] for r in model["loadCases"] if r["id"] not in GRAVITY} == {"seismic", "wind"},
        "lateral load classes",
    )
    need(all(len(set(c["factors"]) - set(GRAVITY)) <= 1 for c in frame.cases.values()), "combined pattern")
    need(len({frame.data[k][4:6] for k in frame.columns}) == 1, "uniform concrete and square columns")
    result = {}
    for level in (1, 2, 3):
        group = columns(frame, level)
        for axis in DIRECTIONS:
            lengths = []
            for k in group:
                _, _, _, L, h, E, _ = frame.data[k]
                clear = L
                for key in ("n1", "n2"):
                    node = frame.members[k][key]
                    if node in frame.fixed:
                        continue
                    depths = {
                        frame.data[m][4]
                        for m in frame.beams
                        if m.startswith("B" + axis)
                        and node in (frame.members[m]["n1"], frame.members[m]["n2"])
                    }
                    need(len(depths) == 1, "directional restraint plane")
                    clear -= depths.pop() / 2
                lengths.append((L, clear))
            need(len(set(lengths)) == 1 and 0 < clear < L, "uniform positive clear length")
            # 4.4-8 with beta_ds in lieu of beta_dns per 4.4.7(3).
            B = len(group) * math.pi**2 * 0.4 * E * h**4 / 12
            result[level, axis] = dict(
                heightM=L, faceClearM=clear, coefficientKNm2=B, individualKLimitAt22=22 * 0.3 * h / clear
            )
    return result


def cut(frame, case, group):
    """Sum external actions on or above the top of this story."""
    z = {frame.coords[frame.members[k]["n2"]][2] for k in group}
    need(len(z) == 1, "cut elevation")
    height = z.pop()
    total = np.zeros(3)
    for row in frame.loads:
        f = case["factors"].get(row["case"], 0)
        if row["type"] == "nodal":
            node, amount = row["node"], row["P"]
        else:
            name = row["member"]
            node, amount = frame.members[name]["n1"], row["w"] * frame.data[name][3]
        if frame.coords[node][2] >= height:
            total["xyz".index(row["dir"][1])] += f * amount * (1 if row["dir"][0] == "+" else -1)
    return total


def displacement_split(frame):
    """Release the nine rigid-floor motions at fixed external load.

    Holding X, Y and Rz leaves each joint's vertical displacement and two
    rotations free. Releasing those motions adds the exact elastic correction
    -Kff^-1 Kfs ds on the free coordinates. This is a kinematic sensitivity.
    """
    s = np.array([21 * i + j for i in range(3) for j in range(3)])
    free = [i for i in range(63) if i not in s]
    F, K = frame.F, frame.reduced
    modes = np.zeros((63, 9))
    modes[s] = np.eye(9)
    modes[free] = -np.linalg.solve(K[np.ix_(free, free)], K[np.ix_(free, s)])
    recover = np.linalg.solve(F.T @ F, F.T)
    need(maximum((K @ modes)[free]) < 1e-7, "release equilibrium")

    def resolve(u):
        d = recover @ u
        released = modes * d[s]
        held = d - released.sum(axis=1)
        need(maximum(held[s]) < 1e-12 and maximum((K @ held - K @ d)[free]) < 1e-8, "held-floor equilibrium")
        parts = F @ np.column_stack([held, *[released[:, i::3].sum(axis=1) for i in range(3)]])
        need(maximum(parts.sum(axis=1) - u) < 1e-12, "displacement split")
        return {k: km @ R @ parts[ids] for k, (ids, km, R, *_) in frame.data.items() if k in frame.columns}

    return resolve


def drift(frame, group, axis, u):
    j = DIRECTIONS.index(axis)

    def at(k, key):
        return u[frame.idx[frame.members[k][key]][j]]

    return float(max((at(k, "n2") - at(k, "n1") for k in group), key=abs))


def limit_at(first, ms, target, pole, clear, B):
    """Find the first delta >= 1 where |Mns+delta*Ms| = target*|M|.

    Keep the signed cancellation. For a reversed moment, the crossing
    can occur only after the combined moment passes through zero.
    """
    if abs(first) < 1e-9 or abs(ms) < 1e-9:
        return None
    delta = 1 + (target * abs(first) - math.copysign(1.0, ms) * first) / abs(ms)
    effective = pole * math.sqrt(1 - 1 / delta)
    need(delta > 1 and abs(abs(first + (delta - 1) * ms) - target * abs(first)) < 1e-8, "crossing")
    return dict(
        delta=delta,
        sumPcKN=B / effective**2,
        effectiveLengthM=effective,
        conditionalK=effective / clear,
        betaOneFrozenK=effective / (clear * math.sqrt(2)),
    )


def sensitivity(first, ms, pole, clear, q, B):
    base = first - ms
    return dict(
        Mns=base,
        Ms=ms,
        qPathMoment=None if q is None else base + ms / (1 - q),
        at105=limit_at(first, ms, 1.05, pole, clear, B),
        at140=limit_at(first, ms, 1.4, pole, clear, B),
    )


def row_index(rows):
    result = {(v["comboId"], v["level"], v["axis"]): v for v in rows}
    need(len(result) == len(rows) == 108, "story coverage")
    return result


def checked_response(frame, case, solver, linear, physical, errors):
    u, f, _ = frame.baseline(case)
    first, second, terms, iterations, mismatch = solver.solve(case)
    need(physical["method"] == "direct" and physical["combo"] == case, "physical response")
    exported = {v["id"]: v["end"] for v in linear["forces"]}
    need(exported.keys() == physical["memberResults"].keys() == frame.data.keys(), "action coverage")

    def audit(key, value, tol):
        need(value < tol, key)
        errors[key] = max(value, errors.get(key, 0.0))

    audit(
        "firstDisplacement",
        max(maximum(u[ids] - linear["displacements"][k]) for k, ids in frame.idx.items()),
        1e-9,
    )
    audit("firstReconstruction", max(maximum(f[k] - first[k]) for k in first), 1e-6)
    audit("firstColumnEnd", max(maximum(first[k] - exported[k]) for k in first), 1e-6)
    audit(
        "secondColumnEnd", max(maximum(second[k] - physical["memberResults"][k]["end"]) for k in second), 1e-6
    )
    audit("interactionClosure", mismatch, 1e-7)
    errors["maxIterations"] = max(iterations, errors.get("maxIterations", 0))
    return u, first, second, terms


def story(frame, case, level, axis, geometry, values, split, parts, screen, restraint):
    cid = case["id"]
    u, first, second, terms = values
    group = columns(frame, level)
    cut_result = cut(frame, case, group)
    internal = np.sum([first[k][[1, 2, 0]] for k in group], axis=0)
    need(maximum(cut_result + internal) < 1e-7, "story equilibrium")
    shear = float(cut_result[DIRECTIONS.index(axis)])
    pu = float(-cut_result[2])
    H, L, B = (geometry[k] for k in ("heightM", "faceClearM", "coefficientKNm2"))
    origins = {k: drift(frame, group, axis, f * u0) for k, (f, u0, _) in parts.items()}
    horizontal = sum(v for k, v in origins.items() if k not in GRAVITY)
    vertical = sum(v for k, v in origins.items() if k in GRAVITY)
    # An inactive direction has no external shear. Its eccentric gravity
    # displacement is not a drift generated by Vu for Eq. 4.4-3.
    q = pu * abs(horizontal) / (H * abs(shear)) if shear else None
    need(
        abs(screen["sumPu"] - pu) < 1e-6
        and abs(screen["shear"] - shear) < 1e-7
        and abs(screen["totalDrift"] - abs(drift(frame, group, axis, u))) < 1e-10
        and abs(screen["gravityDrift"] - abs(vertical)) < 1e-10
        and abs(screen["drift"] - abs(horizontal)) < 1e-10,
        "story input comparison",
    )
    if shear:
        need(0 < q < 1 and abs(screen["q"] - q) < 1e-9 and abs(restraint["q"] - q) < 1e-9, "observed Q")
    else:
        need(screen["q"] is restraint["q"] is None and abs(horizontal) < 1e-10, "undefined Q")
    # Equal Ec Ig and common beta_ds=0 in this Book. The equivalent
    # length is the inverse square mean of all six k_i l_ui. A value
    # AT this pole means zero denominator, not an admissible k.
    pole = math.sqrt(0.75 * B / pu)
    result = dict(
        comboId=cid,
        level=level,
        axis=axis,
        sumPuKN=pu,
        shearKN=shear,
        q=q,
        gravityDriftM=vertical,
        lateralDriftM=horizontal,
        singularEffectiveLengthM=pole,
        singularSumPcKN=pu / 0.75,
        singularConditionalK=pole / L,
        deltaByQ=None if q is None else 1 / (1 - q),
    )
    exceptions = []
    expected = {(v["id"], v["x"]): v for v in restraint["exceptions"]}
    need(len(expected) == len(restraint["exceptions"]) == restraint["aboveFive"], "exception inventory")
    for k in group:
        for side in (0, 1):
            m, n = (end_value(r[k], axis, side) for r in (first, second))
            components = {
                key: factor * end_value(actions[k], axis, side) for key, (factor, _, actions) in parts.items()
            }
            held, x, y, rz = [
                float(v)
                for v in (
                    (split[k][4] if axis == "Y" else -split[k][5])
                    if not side
                    else (-split[k][10] if axis == "Y" else split[k][11])
                )
            ]
            need(
                abs(m - sum(components.values())) < 1e-7 and abs(m - held - x - y - rz) < 1e-7, "moment split"
            )
            if abs(n) - 1.05 * abs(m) <= 1e-9 * (1 + max(abs(m), abs(n))):
                continue
            original = expected.pop((k, side * H))
            need(
                abs(m - original["first"]) < 1e-7 and abs(n - original["second"]) < 1e-7, "exception mismatch"
            )
            # The origin partition keeps all moment due to each load
            # causing first-order drift along the axis, including live load.
            by_load = sum(v for key, v in components.items() if abs(origins[key]) > 1e-10)
            effects = {key: end_value(v[k], axis, side) for key, v in terms.items()}
            need(abs(n - m - sum(effects.values())) < 1e-7, "end balance")
            exceptions.append(
                dict(
                    comboId=cid,
                    level=level,
                    axis=axis,
                    member=k,
                    end="j" if side else "i",
                    first=m,
                    second=n,
                    ratio=abs(n / m),
                    excessOver105=abs(n) - 1.05 * abs(m),
                    sumPuKN=pu,
                    q=q,
                    signedDelta=n - m,
                    firstByLoad=components,
                    driftByLoadM=origins,
                    releaseByMotion=dict(held=held, X=x, Y=y, Rz=rz),
                    secondIncrementByPair=effects,
                    originSplit=sensitivity(m, by_load, pole, L, q, B),
                    releaseSplit=sensitivity(m, x + y + rz, pole, L, q, B),
                )
            )
    need(not expected, "unreproduced exceptions")
    result["exceptions"] = len(exceptions)
    return result, exceptions


def verify(args):
    model, source = FRAME["read_book"](args.run / "detail-book.json")
    packet = json.loads((args.run / "detail-review.json").read_bytes(), object_pairs_hook=ENERGY["unique"])
    need(
        packet["version"] == "rc34-kds-candidate-v1"
        and packet["selected"] is False
        and packet["designTransferAllowed"] is packet["restraint"]["designTransferAllowed"] is False
        and packet["sourceHash"]
        == packet["direct"]["sourceHash"]
        == packet["linear"]["sourceHash"]
        == source,
        "Book and review provenance",
    )
    frame = FRAME["Frame"](model)
    geometry = verify_geometry(frame, model)
    linear = FRAME["index"](packet["linear"]["responses"])
    direct = FRAME["index"](packet["direct"]["responses"])
    screen = row_index(packet["linear"]["screen"]["stories"])
    restraint = row_index(packet["restraint"]["rows"])
    origin = {r["id"]: frame.baseline({"factors": {r["id"]: 1}})[:2] for r in model["loadCases"]}
    resolve = displacement_split(frame)
    rows, exceptions, errors, cache = [], [], {}, {}
    for cid, case in frame.cases.items():
        parts = {k: (v, *origin[k]) for k, v in case["factors"].items()}
        mesh = direct[cid]["mesh"]
        need(mesh["converged"] and linear[cid]["mesh"]["converged"], "input response")
        div = mesh["divisions"]
        if div not in cache:
            cache[div] = Response(frame, div)
        values = checked_response(frame, case, cache[div], linear[cid], packet["physical"][cid], errors)
        split = resolve(values[0])
        for (level, axis), g in geometry.items():
            key = cid, level, axis
            entry, extra = story(
                frame, case, level, axis, g, values, split, parts, screen[key], restraint[key]
            )
            rows.append(entry)
            exceptions.extend(extra)
    zero = [v for v in rows if v["q"] is None]
    focus = [v for v in exceptions if v["q"] is None]
    need(
        len(rows) == 108 and len(zero) == 60 and len(exceptions) == 8 and len(focus) == 6,
        "unexpected pilot coverage",
    )
    summary = dict(
        strengthCases=len(frame.cases),
        storyDirections=len(rows),
        columnEnds=len(rows) * 12,
        undefinedQ=len(zero),
        observedQ=len(rows) - len(zero),
        overFive=len(exceptions),
        undefinedQOverFive=len(focus),
        maxObservedQ=max(v["q"] for v in rows if v["q"] is not None),
        maxGravityDriftAtZeroM=max(abs(v["gravityDriftM"]) for v in zero),
        zeroShearWithGravityDrift=sum(abs(v["gravityDriftM"]) > 1e-10 for v in zero),
        maxZeroShearEndRatio=max(v["ratio"] for v in focus),
        maxRecomputedError=errors,
    )
    result = dict(
        version="rc34-sway-v1",
        sourceHash=source,
        summary=summary,
        designTransferAllowed=False,
        methodReviewRequired=True,
        assumedK=None,
        geometry=[dict(level=level, axis=axis, **g) for (level, axis), g in geometry.items()],
        exceptions=exceptions,
        stories=rows,
        basis=[
            "KDS 14 20 20:2022 4.4.1, 4.4.4-7 and Eqs. 4.4-3, 4.4-6, 4.4-8, 4.4-12 to 4.4-14",
            "Equal square columns. Le = sqrt(6 / sum(1/(k_i lu_i)^2)). B = 6 pi^2 0.4 Ec Ig.",
            "Sum Pc = B / ((1 + beta_ds) Le^2). delta_s = 1 / (1 - sumPu/(0.75 sumPc)).",
            "No sustained lateral load is specified. beta_ds=0 for this model only.",
            "For fixed moments, beta_ds=1 divides length and k thresholds by sqrt(2). A changed sustained load requires a new frame analysis.",
            "conditionalK = Le / faceClearM, an inverse-square mean only if directional beam faces provide the assumed lateral support.",
            "at105 and at140 are first signed end-moment magnitude crossings. Neither is a code finding or assigned stiffness factor.",
            "originSplit groups loads by actual axis drift above 1e-10 m. releaseSplit compares free versus held X, Y and Rz at all three floors.",
            "Pair AB uses axial force from A with displacement from B at the converged operator. D dead, L live, S snow, H horizontal.",
            "Both splits are conditional sensitivities. Effective length factors, beam restraint and support adequacy remain unverified.",
            "The direct results, undefined Q and 5 percent exceptions are retained. No sway method qualification.",
        ],
        units=dict(force="kN", length="m", moment="kN.m"),
    )
    with args.report.open("x", encoding="utf-8", newline="\n") as f:
        print(json.dumps(result, allow_nan=False, separators=(",", ":")), file=f)
    print(json.dumps(summary, allow_nan=False))
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    verify(parser.parse_args())
