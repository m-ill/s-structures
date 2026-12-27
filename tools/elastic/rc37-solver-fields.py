"""Same-section R35 checks, independent of solver-side interval finding.

Distances in metres from n1, normalized internally to t=x/L. M1 and M2
always denote first and direct second order, not two different ends.
"""

from collections import Counter, defaultdict
import math

AXES = ("My", "Mz", "vector")
ORDERS = ("first", "direct")
EPS = 1e-9


def need(value, message):
    if not value:
        raise ValueError(message)


def near(errors, key, delta, limit):
    need(abs(delta) <= limit, f"{key} {delta} outside {limit}")
    errors[key] = max(errors.get(key, 0.0), abs(delta))


def cut(a, b, f):
    fa, fb = f(a), f(b)
    need(fa * fb < 0.0, "missing root bracket")
    for _ in range(60):
        m = (a + b) / 2
        v = f(m)
        if v == 0.0 or m == a or m == b:
            return m
        if (v > 0) == (fa > 0):
            a = m
        else:
            b = m
    return (a + b) / 2


def crossings(cuts, f):
    return [cut(a, b, f) for a, b in zip(cuts, cuts[1:]) if f(a) * f(b) < 0.0]


class Field:
    """UDL parabola, constant-compression sine or actual mesh ordinates."""

    def __init__(self, state, m, length, order, j):
        self.a, self.b = state[order]["ends"][m][2 * j : 2 * j + 2]
        self.q = state["q"][m] * length**2 / 2 if j else 0.0
        self.w = state["wave"].get(m, 0.0) if order == "direct" else 0.0
        self.nodes = None
        self.cuts = [0.0, 1.0]
        if order == "direct" and m in state["knots"]:
            self.nodes = [self.a, *(r[j] for r in state["knots"][m]), self.b]
            self.cuts = [i / 8 for i in range(9)]
        elif self.w or self.q:
            self.cuts = sorted(self.cuts + crossings(self.cuts, self.slope))
        self.quiet = max(abs(self(t)) for t in self.cuts) <= EPS
        self.zeros = (
            []
            if self.quiet
            else sorted([t for t in self.cuts if self(t) == 0.0] + crossings(self.cuts, self))
        )

    def __call__(self, t):
        if self.nodes:
            i = min(7, int(8 * t))
            return self.nodes[i] + (8 * t - i) * (self.nodes[i + 1] - self.nodes[i])
        if self.w:
            return (self.a * math.sin(self.w * (1 - t)) + self.b * math.sin(self.w * t)) / math.sin(self.w)
        return self.a * (1 - t) + self.b * t + self.q * t * (1 - t)

    def slope(self, t, inside=None):
        if self.nodes:
            i = min(7, int(8 * (inside if inside is not None else t)))
            return 8 * (self.nodes[i + 1] - self.nodes[i])
        if self.w:
            return (
                self.w
                * (self.b * math.cos(self.w * t) - self.a * math.cos(self.w * (1 - t)))
                / math.sin(self.w)
            )
        return self.b - self.a + self.q * (1 - 2 * t)


def fields(state, m, length):
    return [[Field(state, m, length, order, j) for j in range(2)] for order in ORDERS]


def value(pair, t):
    a, b = pair[0](t), pair[1](t)
    return a, b, math.hypot(a, b)


def excess(x, y):
    return abs(y) - 1.4 * abs(x)


def exceeds(x, y):
    return excess(x, y) > EPS * (1 + max(abs(x), abs(y)))


def worst_difference(mesh, continuous):
    """Absolute scalar error on the whole centreline, not just reported cuts.

    Same UDL on beams. On columns the error derivative is monotone
    between mesh nodes and zeros of the continuous sine solution.
    """
    points = sorted(set([*mesh.cuts, *continuous.cuts, *continuous.zeros]))
    candidates = points.copy()
    if mesh.nodes:
        for a, b in zip(points, points[1:]):
            slope = mesh.slope((a + b) / 2)
            candidates.extend(crossings((a, b), lambda t: slope - continuous.slope(t)))
    return max((abs(mesh(t) - continuous(t)), t) for t in candidates)


def pair_at(a, b):
    return dict(firstKNm=a[:2], directKNm=b[:2], marginKNm=[excess(x, y) for x, y in zip(a, b)])


def fixed_sections(runs, faces, nominal):
    """All 100 cases. Two support faces and two physical ends per member."""
    checks = {}
    over = {"face": [], "end": []}
    worst = {}
    counts = Counter()
    for cid in sorted(runs[0]["cases"]):
        for m, (i, j, length) in sorted(faces.items()):
            pairs = [fields(r["cases"][cid], m, length) for r in runs]
            for order, name in enumerate(ORDERS):
                for axis in (0, 1):
                    delta, t = worst_difference(*(p[order][axis] for p in pairs))
                    group = name + ("Column" if m.startswith("C") else "Beam")
                    if group not in worst or delta > worst[group]["errorKNm"]:
                        worst[group] = dict(
                            errorKNm=delta, case=cid, member=m, axis=AXES[axis], xM=t * length
                        )
                    limit = 1e-8 if not order else (0.005 if m.startswith("C") else 1e-7)
                    near(checks, "wholeLength" + name.title() + "KNm", delta, limit)
            for kind, positions in (("face", (i, j)), ("end", (0.0, length))):
                for side, x in zip(("i", "j"), positions):
                    t = x / length
                    a, b = [[value(v, t) for v in pair] for pair in pairs]
                    if kind == "face" and runs[0]["cases"][cid].get("faceCuts"):
                        native = [r["cases"][cid]["faceCuts"][m][0 if side == "i" else 1] for r in runs]
                        for computed, reported in zip((a, b), native):
                            for moment, raw in zip(computed, reported):
                                for v, u in zip(moment[:2], raw):
                                    near(checks, "faceRecoveryKNm", v - u, 1e-9)
                        a, b = [[(y, z, math.hypot(y, z)) for y, z in values] for values in native]
                    for order, name in enumerate(ORDERS):
                        for j0 in range(3):
                            diff = a[order][j0] - b[order][j0]
                            cap = 1e-8 if not order else (1e-6 if kind == "end" else 0.001)
                            near(checks, kind + name.title() + "KNm", diff, cap)
                    flags = [[k for k, u, v in zip(AXES, *values) if exceeds(u, v)] for values in (a, b)]
                    need(flags[0] == flags[1], f"section disagreement {cid} {m} {kind} {side}")
                    counts[kind + "ComponentChecks"] += 2
                    counts[kind + "VectorChecks"] += 1
                    if flags[0]:
                        over[kind].append(
                            dict(
                                combo=cid.split("|")[0],
                                offset=float(cid.split("|")[1]) / 100,
                                original18=cid in nominal,
                                member=m,
                                side=side,
                                xM=x,
                                exceeded=flags[0],
                                opensees=pair_at(*a),
                                scipy=pair_at(*b),
                            )
                        )
    return dict(
        checks=dict(counts),
        absoluteErrors=checks,
        wholeLengthMax=worst,
        faceExceedances=over["face"],
        endExceedances=over["end"],
    )


def component_intervals(first, second):
    """Find all roots of the threshold by monotone bracketing, without a grid."""

    def margin(t):
        return (1 - EPS) * abs(second(t)) - 1.4 * abs(first(t)) - EPS

    if first.quiet and second.quiet:
        return []
    initial = sorted(set(first.cuts + second.cuts + first.zeros + second.zeros))
    points = set(initial)
    for a, b in zip(initial, initial[1:]):
        mid = (a + b) / 2
        s2 = math.copysign(1.0, second(mid))
        s1 = math.copysign(1.0, first(mid))
        # Each signed cell is quadratic, linear or a signed sine minus
        # a line. Each derivative is monotone inside the cell.
        for scale in (1.0, 1 - EPS):

            def slope(t):
                return s2 * scale * second.slope(t, mid) - 1.4 * s1 * first.slope(t, mid)

            points.update(crossings((a, b), slope))
    points.update(crossings(sorted(points), margin))
    result = []
    marks = sorted(points)
    for a, b in zip(marks, marks[1:]):
        if margin((a + b) / 2) <= 0:
            continue
        high = max((excess(first(t), second(t)), t) for t in (a, b))
        if result and result[-1][1] == a and margin(a) > 0:
            result[-1][1] = b
            result[-1][2] = max(result[-1][2], high)
        else:
            result.append([a, b, high])
    return result


def vector_turns(pair):
    """Candidate absolute vector peaks in addition to endpoints."""
    y, z = pair
    if y.nodes:
        return y.cuts  # convex norm on each mesh chord
    if not y.w and not z.q:
        return [0.0, 1.0]  # affine vector

    def g(t):
        return y(t) * y.slope(t) + z(t) * z.slope(t)

    knots = [0.0, 1.0]
    if z.q:
        # g is a cubic. Its quadratic derivative partitions the span.
        a = y.b - y.a
        b = z.b - z.a + z.q
        c = z.q

        def dg(t):
            return a * a + b * b - 2 * c * z.a + t * (-6 * b * c + 6 * c * c * t)

        vertex = b / (2 * c)
        if 0.0 < vertex < 1.0:
            knots.append(vertex)
        knots = sorted(knots + crossings(sorted(knots), dg))
    # With a common low wave, g is a single harmonic of twice the
    # frequency. There is at most one interior change of sign.
    return sorted(set([0.0, 1.0, *crossings(knots, g), *(t for t in knots if g(t) == 0.0)]))


def maxima(pair, axis, left, right):
    candidates = pair[axis].cuts if axis < 2 else vector_turns(pair)
    positions = [left, *(u for u in candidates if left < u < right), right]
    magnitudes = [abs(value(pair, t)[axis]) for t in positions]
    peak = max(magnitudes)
    if peak <= EPS:
        return peak, []
    # This tolerance only groups numerically tied maxima for reporting.
    # It never enters the threshold test or deletes a candidate interval.
    return peak, [t for t, v in zip(positions, magnitudes) if peak - v <= EPS * (1 + peak)]


def moments_at(pairs, t, checks, category):
    need(0 <= t <= 1, "invalid position")
    states = [[value(v, t) for v in pair] for pair in pairs]
    for order, label in enumerate(("First", "Direct")):
        for x, y in zip(states[0][order], states[1][order]):
            near(checks, category + label + "KNm", x - y, 1e-8 if not order else 0.007)
    return states


def peak_checks(pairs, length, left, right, checks, counts):
    for order, name in enumerate(ORDERS):
        for axis in range(3):
            (p, a), (q, b) = [maxima(v[order], axis, left, right) for v in pairs]
            k = "peak" + name.title() + ("Axis" if axis < 2 else "Vector")
            near(checks, k + "KNm", p - q, 1e-8 if not order else 0.007)
            need(bool(a) == bool(b), "zero-field disagreement")
            if not a:
                counts[k + "Quiet"] += 1
                continue
            if len(a) == len(b) == 1:
                near(checks, k + "UniqueXM", length * (a[0] - b[0]), 1e-6)
                counts[k + "Unique"] += 1
            else:
                counts[k + "Tied"] += 1
            # Preserve the other order at each actual peak location. No
            # comparison of maxima at two different points is a flag.
            need(len(a) == len(b), "peak multiplicity")
            if len(a) > 1:
                for t, u in zip(a, b):
                    near(checks, k + "TiedXM", length * (t - u), 1e-6)
            flags = []
            for t in sorted(set(a + b)):
                states = moments_at(pairs, t, checks, "atPeak")
                local = [exceeds(x[axis], y[axis]) for x, y in states]
                need(local[0] == local[1], "same-location peak disagreement")
                flags.extend(local)
            if any(flags):
                counts["atPeakComponentOver" if axis < 2 else "atPeakVectorOver"] += 1


def check_original(runs, ledgers, faces, nominal):
    grouped = [defaultdict(list), defaultdict(list)]
    for by_member, ledger in zip(grouped, ledgers):
        for (_, cid, m, axis, index, area), (a, b) in ledger.items():
            if cid in nominal:
                by_member[cid, m, axis].append((index, a, b, area))
    checks = {}
    counts = Counter()
    peaks = {"member": Counter(), "clear": Counter()}
    sections = defaultdict(list)
    groups = defaultdict(Counter)
    for c in peaks.values():
        c.update({"atPeakComponentOver": 0, "atPeakVectorOver": 0})
    for cid in sorted(nominal):
        for m, (i, j, length) in sorted(faces.items()):
            pairs = [fields(run["cases"][cid], m, length) for run in runs]
            family = "column" if m.startswith("C") else "beam"
            keys = []
            for axis, kind in enumerate(AXES[:2]):
                first, direct = zip(*pairs)
                x, y = [f[axis] for f in first]
                need(x.quiet == y.quiet and len(x.zeros) == len(y.zeros), "first roots")
                if x.quiet:
                    groups[family]["quietFirstAxes"] += 1
                if x.zeros:
                    groups[family]["activeAxesWithRoot"] += 1
                    if len(x.zeros) == 2:
                        groups[family]["axesWithTwoRoots"] += 1
                    if x.a * x.b < 0 and y.a * y.b < 0:
                        groups[family]["oppositeEndAxes"] += 1
                    keys.append(kind)
                for solver, (source, data) in enumerate(zip(pairs, grouped)):
                    f, g = [values[axis] for values in source]
                    zones = component_intervals(f, g)
                    entries = sorted(data.get((cid, m, kind), []))
                    need(len(zones) == len(entries) == len(f.zeros), f"root coverage {cid} {m} {kind}")
                    for v, (zone, entry, t) in enumerate(zip(zones, entries, f.zeros), 1):
                        a, b, (maximum, _) = zone
                        index, lo, hi, area = entry
                        need(index == v and lo < t * length < hi and a < t < b, "root outside interval")
                        near(
                            checks,
                            "recoveredIntervalM",
                            max(abs(length * a - lo), abs(length * b - hi)),
                            1e-7,
                        )
                        near(checks, "firstAtRootKNm", f(t), 1e-10)
                        near(checks, "maximumMinusRootExcessKNm", maximum - excess(f(t), g(t)), 1e-10)
                        states = moments_at(pairs, t, checks, "atFirstRoot")
                        need(all(exceeds(one[axis], two[axis]) for one, two in states), "root not shared")
                        delta = states[0][1][axis] - states[1][1][axis]
                        near(checks, "sameAxisAtRootDirectKNm", delta, 1e-4)
                        if solver == 1:
                            near(checks, "firstRootM", (t - x.zeros[v - 1]) * length, 1e-8)
                            groups[family]["root" + kind] += 1
                            groups[family][area + "Roots"] += 1
                            sections[family].append((abs(g(t)), (hi - lo) * 1000, cid, m, kind, t * length))
                        for boundary in (lo / length, hi / length):
                            moments_at(pairs, boundary, checks, "atBoundary")
                counts["axes"] += 1
            if keys:
                groups[family]["memberCases"] += 1
                if len(keys) > 1:
                    groups[family]["bothAxes"] += 1
            else:
                groups[family]["withoutComponentZone"] += 1
            for region, lo, hi in (("member", 0.0, 1.0), ("clear", i / length, j / length)):
                peak_checks(pairs, length, lo, hi, checks, peaks[region])
            counts["memberCases"] += 1
    need(counts == {"axes": 1404, "memberCases": 702}, "original coverage")
    details = {}
    for family, items in sections.items():
        largest = max(items)
        details[family] = dict(
            **groups[family],
            firstZeroes=len(items),
            minimumWidthMM=min(v[1] for v in items),
            maximumWidthMM=max(v[1] for v in items),
            minimumAbsAtRootKNm=min(v[0] for v in items),
            maximumAbsAtRootKNm=largest[0],
            largestRootCase=largest[2],
            largestRootMember=largest[3],
            largestRootAxis=largest[4],
            largestRootXM=largest[5],
        )
    return dict(**counts, groups=details, peaks=peaks, absoluteErrors=checks)


def trial_peaks(runs, ledgers, faces):
    """Rebuild scalar intervals and evaluate both orders at each true maximum."""
    intervals = [defaultdict(list), defaultdict(list)]
    for table, ledger in zip(intervals, ledgers):
        for (_, cid, m, axis, _, _), (x, y) in ledger.items():
            if axis != "vector":
                table[cid, m, axis].append((x, y))
    peaks = {}
    errors = {}
    counts = Counter()
    for cid in sorted(runs[0]["cases"]):
        for m, (_, _, length) in sorted(faces.items()):
            pairs = [fields(r["cases"][cid], m, length) for r in runs]
            for k, axis in enumerate(AXES[:2]):
                for pair, table in zip(pairs, intervals):
                    zones = component_intervals(pair[0][k], pair[1][k])
                    items = table.get((cid, m, axis), [])
                    need(len(zones) == len(items), f"interval count {cid} {m} {axis}")
                    for (a, b, _), (x, y) in zip(zones, sorted(items)):
                        need(max(a * length, x) < min(b * length, y), "disjoint intervals")
                        near(errors, "boundaryM", max(abs(a * length - x), abs(b * length - y)), 1e-7)
            peak_checks(pairs, length, 0.0, 1.0, errors, counts)
            for order, name in enumerate(("first", "second")):
                for k, axis in enumerate(AXES):
                    peak, locs = maxima(pairs[1][order], k, 0.0, 1.0)
                    key = name + axis.title()
                    if locs and peak > peaks.get(key, {}).get("absKNm", 0) + EPS:
                        t = locs[0]
                        states = moments_at(pairs, t, errors, "atPeak")
                        peaks[key] = dict(
                            case=cid,
                            member=m,
                            xM=length * t,
                            absKNm=peak,
                            firstKNm=states[1][0][k],
                            secondKNm=states[1][1][k],
                            openseesFirstKNm=states[0][0][k],
                            openseesSecondKNm=states[0][1][k],
                        )
    return dict(
        recoveredIntervals=sum(map(len, intervals[0].values())),
        maxima=peaks,
        componentOverAtMax=counts["atPeakComponentOver"],
        vectorOverAtMax=counts["atPeakVectorOver"],
        maxIntervalErrorM=errors["boundaryM"],
        maxSecondErrorAtMaxKNm=errors["atPeakDirectKNm"],
    )


def old_faces(runs, faces):
    """Re-evaluate the four R35 locations using only the new trial actions."""
    result = []
    for cid, members, j in (
        ("K3_D1.2_WY0.5|0", ("BY200", "BY210"), 0),
        ("K3_D1.2_WY-NEG0.5|0", ("BY201", "BY211"), 1),
    ):
        for m in members:
            x, length = faces[m][j], faces[m][2]
            values = []
            for r in runs:
                a, b = [p[1](x / length) for p in fields(r["cases"][cid], m, length)]
                values.append([a, b, excess(a, b)])
            result.append(dict(case=cid, member=m, side="ij"[j], xM=x, opensees=values[0], scipy=values[1]))
    return result
