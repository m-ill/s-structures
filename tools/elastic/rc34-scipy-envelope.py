"""Independent absolute moment envelopes on the two pinned RC34 examples.

Evaluate common physical sections, locally per axis, without sampling a grid.
Every input action is re-solved with the native number of Timoshenko segments.
The app summaries select and validate meshes, not force values for the solve.
This supplementary screen cannot waive any individual-combination result.

Run through rc34-scipy-audit.py using Python 3.11+, NumPy and SciPy.
"""

from collections import Counter, defaultdict
from copy import deepcopy
from fractions import Fraction
import hashlib
import json
import math
import os
from pathlib import Path
import runpy

for key in (
    "OMP_NUM_THREADS",
    "OPENBLAS_NUM_THREADS",
    "MKL_NUM_THREADS",
    "BLIS_NUM_THREADS",
    "NUMEXPR_NUM_THREADS",
    "VECLIB_MAXIMUM_THREADS",
):
    os.environ[key] = "1"

import numpy as np  # noqa: E402 - thread settings must precede NumPy
from scipy.sparse.linalg import splu  # noqa: E402

HERE = Path(__file__).resolve().parent
TOOLS = next(
    p for p in (HERE, *(q / "tools" / "elastic" for q in HERE.parents)) if (p / "rc34-sway.py").is_file()
)
BOOK = runpy.run_path(str(TOOLS / "rc31-book.py"))
S = runpy.run_path(str(TOOLS / "rc34-sway.py"))
need, maximum = S["need"], S["maximum"]
AXES = ("My", "Mz")
EPS, LIMIT = 1.0e-9, 1.4
SCOPE = {
    "C660": ("5eafe459dd3bb9b6f483458fadaf278e86d9dc7e1d34377e631f2036ed1fb948", "rc34-kds-candidate-v1"),
    "C675": ("9c647cb7bb3378f46ac79f43ce90d54b778400d3ae5c43388612cd11a1eaa4c3", "rc34-column-study-v1"),
}


def read(path):
    return json.loads(path.read_bytes(), object_pairs_hook=BOOK["unique"])


def shift(f, literal, pattern, offset):
    """Equal opposite changes on outer grid lines preserve the story force."""
    loads, exact = deepcopy(f.loads), deepcopy(literal)
    j = 1 if pattern.startswith("EX") else 0
    arm = offset * (7.2 if j == 1 else 5.0)
    for z in (3.6, 6.6, 9.6):
        idx = [
            (n, float(f.coords[v["node"]][j]))
            for n, v in enumerate(loads)
            if v["case"] == pattern and f.coords[v["node"]][2] == z
        ]
        lo, hi = min(t for _, t in idx), max(t for _, t in idx)
        mid = (lo + hi) / 2
        count = sum(t == hi for _, t in idx)
        need(len(idx) == 6 and count == sum(t == lo for _, t in idx), "floor lines")
        force = math.fsum(loads[n]["P"] for n, _ in idx)
        change = force * arm / (hi - lo) / count
        # Reproduce the input hash independently of the transfer calculation.
        total, denom = 0.0, 0.0
        for n, t in idx:
            total += loads[n]["P"]
            denom += (t - mid) ** 2
        for n, t in idx:
            value = loads[n]["P"] + arm * total * (t - mid) / denom
            exact["loads"][n]["P"] = int(value) if value.is_integer() else value
            loads[n]["P"] += change if t == hi else -change if t == lo else 0.0
            need(abs(loads[n]["P"] - value) < 1e-12 and value > 0, "shift")
        need(
            abs(math.fsum(loads[n]["P"] for n, _ in idx) - force) < 1e-9
            and abs(math.fsum(loads[n]["P"] * (t - mid) for n, t in idx) - force * arm) < 1e-9,
            "resultant",
        )
    return loads, hashlib.sha256(BOOK["canonical"](exact).encode()).hexdigest()


def inputs(source, stage, offset):
    digest, version = SCOPE[stage]
    path = source / ("detail-book.json" if stage == "C660" else "test-book.json")
    doc = read(source / ("detail-review.json" if stage == "C660" else "direct.json"))
    direct = doc.get("direct", doc)
    model = BOOK["book_model"](path, {"sourceHash": digest}, version)
    literal = json.loads(path.read_bytes(), parse_float=BOOK["Literal"])["pages"][0]["model"]
    for case in literal["analysisCases"]:
        for key in ("status", "lastRun", "staleReason"):
            case.pop(key, None)
    f = S["FRAME"]["Frame"](model)
    need(
        direct["sourceHash"] == digest
        and direct["designTransferAllowed"] is False
        and direct["globalMethodQualified"] is False
        and direct["stability"]["memberCases"] == 692
        and [z["id"] for z in direct["responses"]] == [z["id"] for z in model["loadCombinations"]],
        "direct case scope",
    )
    data = {}
    for rec in direct["responses"]:
        key = rec["id"]
        if key not in f.cases:
            continue
        need(rec["mesh"]["converged"] and rec["mesh"]["maximumNormalizedChange"] <= 1, "native mesh")
        rows = [v for v in direct["rows"] if v["checkId"] == "rc-stability" and v["comboId"] == key]
        data[key] = (f.cases[key], f.loads, rec["mesh"]["divisions"], rows)
    need(len(data) == 18, "nominal strength cases")
    packet = read(offset / "offsets.json")
    need(
        packet["sourceHash"] == digest
        and packet["designTransferAllowed"] is False
        and packet["methodReviewRequired"] is True
        and len(packet["rows"]) == 16,
        "offset packet",
    )
    for v in packet["rows"]:
        key, pattern, eccentricity = v["comboId"], v["pattern"], v["offset"]
        need(
            pattern in ("EX", "EY", "EX-NEG", "EY-NEG")
            and eccentricity in (-0.05, 0.05)
            and key in f.cases
            and f.cases[key]["factors"].get(pattern) == 1,
            "offset selection",
        )
        loads, token = shift(f, literal, pattern, eccentricity)
        need(token == v["sourceHash"], "offset hash")
        detail = read(offset / (key + "-" + token + ".json"))
        need(
            detail["sourceHash"] == token
            and detail["comboId"] == key
            and detail["designTransferAllowed"] is False
            and detail["physical"]["combo"] == f.cases[key],
            "offset reference",
        )
        tag = key + ("@-5%" if eccentricity < 0 else "@+5%")
        need(tag not in data, "duplicate offset")
        data[tag] = (f.cases[key], loads, v["direct"]["mesh"], detail["rows"])
    need(len(data) == 34 and all(v[2] in (4, 6, 8) for v in data.values()), "mesh scope")
    for *_, rows in data.values():
        need(len(rows) == 39 and {v["entityId"] for v in rows} == f.members.keys(), "row scope")
        for row in rows:
            need([a["axis"] for a in row["moments"]] == list(AXES), "physical axis inventory")
            cuts = [a["diagnostic"] for a in row["moments"]]
            length = f.data[row["entityId"]][3]
            need(
                all(
                    abs(c["length"] - length) < 1e-10
                    and len(c["ends"]) == 2
                    and c["ends"][0]["x"] == 0
                    and abs(c["ends"][1]["x"] - length) < 1e-10
                    for c in cuts
                ),
                "section length and ends",
            )
            need(
                row["status"] == ("NG" if any(c["intervals"] for c in cuts) else "OK"),
                "action status and interval count",
            )
    return f, data


def polynomial(v, weight, h):
    """Coefficients in element fraction, including the uniform load parabola."""
    c = -weight * h * h / 2
    return np.array([[v[4], -v[10] - v[4], 0.0], [-v[5], v[11] + v[5] - c, c]])


class Solver:
    def __init__(self, frame, div):
        self.f, self.div = frame, div
        self.r = S["Response"](frame, div)
        self.elements = {k: S["ENERGY"]["element"](k0, L, div) for k, (_, k0, R, L, *_) in frame.data.items()}

    def solve(self, case, loads):
        f, r, div = self.f, self.r, self.div
        original = f.loads
        try:
            f.loads = loads
            rhs = r.load(case["factors"])
            u0, first, weights = f.baseline(case)
        finally:
            f.loads = original
        mesh = r.mesh
        elastic = mesh.solve(rhs)
        initial_error = maximum(f.F @ (r.factor[:63] * elastic[:63]) - u0)
        p = r.axial(elastic)
        for count in range(1, 13):
            tangent = mesh.K - mesh.geometric(p)
            u = splu(tangent).solve(rhs)
            p2 = r.axial(u)
            err = maximum(p - p2)
            if err < 1.0e-9:
                break
            p = p2
        residual = maximum(tangent @ u - rhs)
        need(err < 1e-9 and residual < 1e-10 and initial_error < 1e-10, "equilibrium")
        forces = {}
        val = r.factor * u
        motion = f.F @ val[:63]
        junction = 0.0
        for j, (n, (ids, _, R, L, *_)) in enumerate(f.data.items()):
            k, g = self.elements[n]
            h = L / div
            start = r.corner[n]
            middle = val[start : start + 6 * (div - 1)].reshape(div - 1, 6)
            d = np.vstack((motion[ids[:6]], middle, motion[ids[6:]]))
            local = np.hstack((d[:-1], d[1:])) @ R.T
            end = local @ (k - p[j] * g).T
            end[:, [1, 5, 7, 11]] += weights[n] * h * np.array([0.5, h / 12, 0.5, -h / 12])
            junction = max(junction, maximum(end[:-1, 6:] + end[1:, :6]))
            one = polynomial(first[n], weights[n], L)
            two = np.stack([polynomial(v, weights[n], h) for v in end])
            need(np.isfinite(one).all() and np.isfinite(two).all(), "nonfinite fields")
            forces[n] = (one, two)
        need(junction < 1e-7, "internal member equilibrium")
        return forces, dict(
            iterations=count,
            axialChangeKN=err,
            residualScaled=residual,
            elasticMotionDifference=initial_error,
            internalForceJump=junction,
        )


def audit_ends(results, rows):
    worst = 0.0
    for row in rows:
        first, second = results[row["entityId"]]
        for j, info in enumerate(row["moments"]):
            for side, v in enumerate(info["diagnostic"]["ends"]):
                m1 = value(first[j], side)
                m2 = value(second[-1 if side else 0, j], side)
                errors = [abs(m1 - v["firstOrder"]), abs(m2 - v["secondOrder"])]
                need(all(e < 1e-6 for e in errors), "unexpected application end action")
                worst = max(worst, *errors)
    return worst


def fields(f, data, uniform=None):
    solves, results, err = {}, {}, Counter()
    for name, (case, loads, n, rows) in data.items():
        div = uniform or n
        if div not in solves:
            solves[div] = Solver(f, div)
        results[name], res = solves[div].solve(case, loads)
        if uniform is None:
            res["appEndsKNm"] = audit_ends(results[name], rows)
        for k, x in res.items():
            err[k] = max(err[k], x)
    return results, dict(err)


# Polynomials are (constant, linear, quadratic) on a common unit cell.
def value(p, x):
    return p[0] + x * (p[1] + x * p[2])


def roots(p):
    a, b, c = p
    if c == 0.0:
        return (-a / b,) if b else ()
    d = b * b - 4 * a * c
    if d < 0.0:
        return ()
    t = -0.5 * (b + math.copysign(math.sqrt(d), b))
    return (t / c, a / t) if t else (0.0,)


def cells(left, right, inside):
    a = left
    for x in sorted({z for z in inside if left < z < right}):
        yield a, x
        a = x
    yield a, right


def signed(p, s):
    return p if s > 0 else (-p[0], -p[1], -p[2])


def subtract(a, b, scale=1.0):
    return a[0] - scale * b[0], a[1] - scale * b[1], a[2] - scale * b[2]


def extrema(p, lo, hi):
    yield lo
    yield hi
    if p[2]:
        x = -0.5 * p[1] / p[2]
        if lo < x < hi:
            yield x


def ratio_extrema(p, q, lo, hi):
    """All extrema of q/p given p positive on this interval."""
    a, b, c = p
    d, e, g = q
    yield lo
    yield hi
    for z in roots((a * e - b * d, 2 * (a * g - c * d), b * g - c * e)):
        if lo < z < hi:
            yield z


def rescale(p, t, h):
    a, b, c = map(float, p)
    return a + t * (b + c * t), h * (b + 2 * c * t), h * h * c


def polynomials(results, member, axis, keys, a, b):
    # Subinterval edges are exact rational fractions of physical member length.
    first, second = [], []
    for key in keys:
        p, q = results[key][member]
        div = q.shape[0]
        j = int(div * (a + b) / 2)
        first.append(rescale(p[axis], float(a), float(b - a)))
        second.append(rescale(q[j, axis], float(div * a - j), float(div * (b - a))))
    return first, second


def envelope(P):
    """Incrementally intersect the current upper hull with every +m and -m.

    Each segment is [left, right, winning polynomial, index]. Ties are valid
    on both curves and must later be assessed by value, not index equality.
    """
    hull = [(0.0, 1.0, P[0], 0)]
    for i, v in enumerate(P):
        for p in (v, signed(v, -1)):
            next_hull = []
            for a, b, q, j in hull:
                d = subtract(p, q)
                for lo, hi in cells(a, b, roots(d)):
                    new, index = (p, i) if value(d, (lo + hi) / 2) > 0 else (q, j)
                    if next_hull and next_hull[-1][2] == new:
                        next_hull[-1] = next_hull[-1][0], hi, new, index
                    else:
                        next_hull.append((lo, hi, new, index))
            hull = next_hull
    return hull


def intersections(one, two):
    a, b = 0, 0
    while a < len(one) and b < len(two):
        s, t, p, i = one[a]
        lower, r, q, j = two[b]
        if max(s, lower) < min(t, r):
            yield max(s, lower), min(t, r), p, i, q, j
        a += int(t <= r)
        b += int(r <= t)


def segments(p, q, lo=0.0, hi=1.0):
    """Exact signed cells in |q| > 1.4 |p| + eps*(1+max(|p|,|q|)).

    On a failing cell |q| is necessarily larger than |p|. This permits
    solving ordinary quadratics on each constant-sign interval.
    """
    z = roots(p)
    for a, b in cells(lo, hi, z + roots(q)):
        A, B = (signed(v, value(v, (a + b) / 2)) for v in (p, q))
        raw = subtract(B, A, LIMIT)
        g0, g1, g2 = subtract(raw, B, EPS)
        g = g0 - EPS, g1, g2
        for s, t in cells(a, b, roots(g)):
            if value(g, (s + t) / 2) <= 0:
                continue
            peak, x = max((value(raw, y), y) for y in extrema(raw, s, t))
            yield s, t, any(s <= y <= t for y in z), peak, x, B


def merge(rows, lo, hi, zero, peak, x):
    if rows and abs(rows[-1][1] - lo) < 1.0e-12:
        rows[-1][1] = hi
        rows[-1][2] |= zero
        if peak > rows[-1][3]:
            rows[-1][3:] = [peak, x]
    else:
        rows.append([lo, hi, zero, peak, x])


def check_hull(polys, hull):
    # Validate analytically on the entire interval, including vertices and ties.
    err = 0.0
    for lo, hi, p, i in hull:
        for raw in polys:
            for q in (raw, signed(raw, -1)):
                gap = subtract(q, p)
                err = max(err, *(value(gap, x) for x in extrema(gap, lo, hi)))
    need(err < 1e-8, "envelope did not dominate every individual curve")
    return err


def witness(P, Q, keys, n, axis, x, a, b, L):
    p, i = max((abs(value(c, x)), j) for j, c in enumerate(P))
    q, k = max((abs(value(c, x)), j) for j, c in enumerate(Q))
    ties = [
        [key for key, curve in zip(keys, polys) if v > EPS and v - abs(value(curve, x)) <= EPS * (1 + v)]
        for polys, v in ((P, p), (Q, q))
    ]
    return dict(
        member=n,
        axis=axis,
        xM=L * (float(a) + x * float(b - a)),
        firstCase=keys[i],
        secondCase=keys[k],
        firstTies=ties[0],
        secondTies=ties[1],
        firstKNm=p,
        secondKNm=q,
        ratio=q / p if p else None,
        marginKNm=LIMIT * p - q,
    )


def update(out, key, w, field, maximum=False):
    if key not in out or (w[field] > out[key][field] if maximum else w[field] < out[key][field]):
        out[key] = w


def audit_intervals(data, member, axis, case, rows, native, err):
    ref = next(x for x in data[case][3] if x["entityId"] == member)
    rec = next(v for v in ref["moments"] if v["axis"] == axis)["diagnostic"]
    if not native:
        return
    original = rec["intervals"]
    need(len(rows) == len(original), f"interval count {case} {member} {axis}")
    for row, app in zip(rows, original):
        lo, hi, z, peak, x = row
        need(
            all(math.isfinite(app[field]) for field in ("start", "end", "maxExcess", "x")),
            "nonfinite interval reference",
        )
        need(
            bool(z) == app["firstZero"]
            and (lo == 0.0 or abs(hi - rec["length"]) < 1.0e-12) == app["physicalEnd"],
            f"interval boundary flags {case} {member} {axis}",
        )
        err["boundaryM"] = max(err["boundaryM"], abs(lo - app["start"]), abs(hi - app["end"]))
        err["peakExcessKNm"] = max(err["peakExcessKNm"], abs(peak - app["maxExcess"]))
        err["peakLocationM"] = max(err["peakLocationM"], abs(x - app["x"]))
    need(max(err.values(), default=0.0) <= 1e-6, "application interval mismatch")


def blank():
    return dict(
        allCases=set(),
        allAxes=set(),
        allIntervals=0,
        firstZeroIntervals=0,
        physicalEndIntervals=0,
        controls=set(),
        controlAxes=set(),
        controlIntervals=0,
        minGap=None,
        maxShare=None,
    )


def candidate(P, Q, index, keys, part, holder, left, right, member, axis, a, b, L):
    """Search all overlap, including the two ends as limits, for a possible tie."""
    lo, hi, zero, peak, station, B = part
    current = {"minGap": None, "maxShare": None}
    for u, v, Qmax, winner in holder:
        s, t = max(u, left, lo), min(v, right, hi)
        if t <= s:
            continue
        gap = subtract(Qmax, B)
        g, x = min((value(gap, z), z) for z in extrema(gap, s, t))
        need(min(value(Qmax, z) for z in extrema(Qmax, s, t)) > 0.0, "second envelope vanishes on failure")
        share, y = max((value(B, z) / value(Qmax, z), z) for z in ratio_extrema(Qmax, B, s, t))
        current["minGap"] = min(current["minGap"] or (g, x), (g, x))
        current["maxShare"] = max(current["maxShare"] or (share, y), (share, y))
    if current["minGap"] is None:
        return None

    def make(x):
        w = witness(P, Q, keys, member, axis, x, a, b, L)
        ma, mb = value(P[index], x), value(Q[index], x)
        w.update(
            failedCase=keys[index],
            ownFirstKNm=ma,
            ownSecondKNm=mb,
            gapKNm=w["secondKNm"] - abs(mb),
            share=abs(mb) / w["secondKNm"],
            ownExcessKNm=abs(mb) - LIMIT * abs(ma),
        )
        return w

    return make(current["minGap"][1]), make(current["maxShare"][1])


def check(f, data, res, num, native):
    keys = list(data)[:num]
    divisions = [res[key][f.columns[0]][1].shape[0] for key in keys]
    cuts = sorted({Fraction(j, n) for n in set(divisions) for j in range(n + 1)})
    app_error, hull_error = Counter(), 0.0
    ratios = []
    env = dict(
        memberAxes=0,
        activeAxes=0,
        tinyAxes=0,
        tinyMaxKNm=0.0,
        hullPieces=0,
        exceedingAxes=0,
        exceedingIntervals=0,
        physicalEndIntervals=0,
        worstByType={},
    )
    groups = {k: blank() for k in (["nominal"] if num == 18 else ["nominal", "offset"])}
    for n, (_, _, _, L, *_) in f.data.items():
        for axis, axis_name in enumerate(AXES):
            env["memberAxes"] += 1
            trials = defaultdict(list)
            contacts = defaultdict(list)
            own, ed = {}, []
            first_high, second_high, low = 0.0, 0.0, math.inf
            for a, b in zip(cuts, cuts[1:]):
                P, Q = polynomials(res, n, axis, keys, a, b)
                one, two = envelope(P), envelope(Q)
                hull_error = max(hull_error, check_hull(P, one), check_hull(Q, two))

                def coordinate(x):
                    return L * (float(a) + x * float(b - a))

                def event(x):
                    return witness(P, Q, keys, n, axis_name, x, a, b, L)

                for s, t, p, i, q, j in intersections(one, two):
                    env["hullPieces"] += 1
                    first_high = max(first_high, *(value(p, x) for x in extrema(p, s, t)))
                    second_high = max(second_high, *(value(q, x) for x in extrema(q, s, t)))
                    smallest, x = min((value(p, y), y) for y in extrema(p, s, t))
                    low = min(low, smallest)
                    update(own, "minimumFirst", event(x), "firstKNm")
                    gap = subtract(q, p, LIMIT)
                    y = max(extrema(gap, s, t), key=lambda z: value(gap, z))
                    update(own, "minimumMargin", event(y), "marginKNm")
                    if smallest > 0:
                        z = max(ratio_extrema(p, q, s, t), key=lambda x: value(q, x) / value(p, x))
                        update(own, "maximumRatio", event(z), "ratio", True)
                    for u, v, zero, peak, x, _ in segments(p, q, s, t):
                        merge(ed, coordinate(u), coordinate(v), zero, peak, coordinate(x))
                for j, key in enumerate(keys):
                    for part in segments(P[j], Q[j]):
                        s, t, zero, peak, x, _ = part
                        merge(trials[key], coordinate(s), coordinate(t), zero, peak, coordinate(x))
                        witnesses = candidate(P, Q, j, keys, part, two, s, t, n, axis_name, a, b, L)
                        need(witnesses is not None, "missing overlap")
                        contacts[key].append((len(trials[key]) - 1, witnesses))
            if max(first_high, second_high) < EPS:
                need(n.startswith("B") and axis_name == "My" and not ed, "unexpected inactive axis")
                env["tinyAxes"] += 1
                env["tinyMaxKNm"] = max(env["tinyMaxKNm"], first_high, second_high)
            else:
                need(low > 0, f"unresolved common zero {n} {axis_name}")
                env["activeAxes"] += 1
                ratios.append(own["maximumRatio"])
                cat = ("column" if n.startswith("C") else "beam") + axis_name
                item = env["worstByType"].setdefault(cat, {})
                for cur in (env, item):
                    update(cur, "minimumFirst", own["minimumFirst"], "firstKNm")
                    update(cur, "minimumMargin", own["minimumMargin"], "marginKNm")
                    update(cur, "maximumRatio", own["maximumRatio"], "ratio", True)
            if ed:
                env["exceedingAxes"] += 1
                env["exceedingIntervals"] += len(ed)
                env["physicalEndIntervals"] += sum(lo == 0 or abs(hi - L) < 1.0e-12 for lo, hi, *_ in ed)
                env.setdefault("exceedances", []).append(dict(member=n, axis=axis_name, intervals=ed))
            for key in keys:
                intervals = trials.get(key, [])
                audit_intervals(data, n, axis_name, key, intervals, native, app_error)
                if not intervals:
                    continue
                group = groups["offset" if "@" in key else "nominal"]
                group["allCases"].add((key, n))
                group["allAxes"].add((key, n, axis_name))
                group["allIntervals"] += len(intervals)
                group["firstZeroIntervals"] += sum(int(x[2]) for x in intervals)
                group["physicalEndIntervals"] += sum(
                    lo == 0 or abs(hi - L) < 1.0e-12 for lo, hi, *_ in intervals
                )
                flagged = set()
                for slot, (m, r) in contacts[key]:
                    for field, w, metric, big in (
                        ("minGap", m, "gapKNm", False),
                        ("maxShare", r, "share", True),
                    ):
                        pre = group[field]
                        if pre is None or (w[metric] > pre[metric] if big else w[metric] < pre[metric]):
                            group[field] = dict(w, intervalM=intervals[slot][:2])
                    # Include the closed interval and numerical ties as possible controls.
                    # Zero contacts under this inclusive test also excludes strict controls.
                    if m["gapKNm"] <= EPS * (1 + m["secondKNm"]):
                        group["controls"].add((key, n))
                        group["controlAxes"].add((key, n, axis_name))
                        flagged.add(slot)
                group["controlIntervals"] += len(flagged)
    for tag, g in groups.items():
        g["beamCases"] = sum(n.startswith("B") for _, n in g["allCases"])
        g["columnCases"] = sum(n.startswith("C") for _, n in g["allCases"])
        for key in ("allCases", "allAxes", "controls", "controlAxes"):
            g[key] = len(g[key])
    need(env["memberAxes"] == 78 and env["tinyAxes"] == 21, "axis coverage")
    env["ratioTies"] = sorted(
        (w for w in ratios if env["maximumRatio"]["ratio"] - w["ratio"] < 1e-8),
        key=lambda w: (w["member"], w["axis"], w["xM"]),
    )
    return dict(
        cases=num,
        commonCellsPerAxis=len(cuts) - 1,
        divisions=sorted(Counter(divisions).items()),
        envelope=env,
        individual=groups,
        maxHullErrorKNm=hull_error,
        appIntervalDifference=dict(app_error),
    )
