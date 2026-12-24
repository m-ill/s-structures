"""Additional signed envelopes for the two RC34 examples. No design approval.

Use rc34-scipy-audit.py in the same folder.
A signed envelope is max(0, sign*M_case). Its first-order value can be zero
over a finite interval although every individual first moment is nonzero.
"""

from collections import Counter, defaultdict
from fractions import Fraction
from pathlib import Path
import runpy

EN = runpy.run_path(str(Path(__file__).with_name("rc34-scipy-envelope.py")))
AXES = EN["AXES"]
EPS = EN["EPS"]
LIMIT = EN["LIMIT"]
need = EN["need"]
polynomials = EN["polynomials"]
roots = EN["roots"]
signed = EN["signed"]
subtract = EN["subtract"]
value = EN["value"]
cells = EN["cells"]
extrema = EN["extrema"]
intersections = EN["intersections"]
segments = EN["segments"]
merge = EN["merge"]
audit_intervals = EN["audit_intervals"]
ZERO = (0.0, 0.0, 0.0)


def positive_envelope(polys):
    """Upper envelope of the oriented moments and a zero baseline.

    Candidate dominant branches are individually tested against all curves
    at every endpoint and every interior extremum of their difference.
    """
    hull = [(0.0, 1.0, ZERO, -1)]
    for j, p in enumerate(polys):
        taken = []
        for a, b, q, i in hull:
            d = subtract(p, q)
            for lower, r in cells(a, b, roots(d)):
                v, k = (p, j) if value(d, (lower + r) * 0.5) > 0 else (q, i)
                if taken and taken[-1][3] == k:
                    taken[-1] = taken[-1][0], r, v, k
                else:
                    taken.append((lower, r, v, k))
        hull = taken
    err = 0.0
    for lower, r, p, i in hull:
        for q in [ZERO, *polys]:
            d = subtract(q, p)
            err = max(err, *(value(d, x) for x in extrema(d, lower, r)))
    need(err < EPS, "invalid oriented envelope")
    return hull, err


def above(p, q, factor=LIMIT, tol=EPS):
    # On the exceeding set q >= p. Comparison needs no division by p.
    a, b, c = subtract(subtract(q, p, factor), q, tol)
    return (a - tol, b, c)


def positive_intervals(f, left, right):
    for a, b in cells(left, right, roots(f)):
        if value(f, (a + b) / 2) > 0:
            yield a, b


def point(x, cell, keys, sign, coord, active=None):
    P, Q = cell

    def stage(polys):
        all_values = [value(c, x) for c in polys]
        largest = max(0.0, max(all_values))
        winners = [
            k for k, v in zip(keys, all_values) if largest > EPS and largest - v <= EPS * (1 + largest)
        ]
        absolute = max(abs(z) for z in all_values)
        return largest, winners, absolute

    a, ka, abs1 = stage(P)
    b, kb, abs2 = stage(Q)
    simultaneous = []
    for k in kb:
        j = keys.index(k)
        m1, m2 = sign * value(P[j], x), sign * value(Q[j], x)
        simultaneous.append(
            dict(
                case=k,
                firstSignedKNm=m1,
                secondSignedKNm=m2,
                opposite=m1 * m2 < 0.0 and abs(m1) > EPS,
                firstTiny=abs(m1) <= EPS,
                ownExceeded=abs(m2) - LIMIT * abs(m1) > EPS * (1 + max(abs(m1), abs(m2))),
            )
        )
    out = dict(
        xM=coord(x),
        sign=sign,
        firstKNm=a,
        secondKNm=b,
        firstCases=ka,
        secondCases=kb,
        simultaneous=simultaneous,
        signedExcessKNm=b - LIMIT * a,
        absoluteFirstKNm=abs1,
        absoluteSecondKNm=abs2,
    )
    if active is not None:
        out.update(
            case=keys[active], ownFirstKNm=sign * value(P[active], x), ownSecondKNm=sign * value(Q[active], x)
        )
    return out


def add_failure(records, lo, hi, empty_first, peak):
    if records and abs(records[-1]["endM"] - lo) < 1e-12:
        record = records[-1]
        record["endM"] = hi
        if peak["signedExcessKNm"] > record["peak"]["signedExcessKNm"]:
            record["peak"] = peak
    else:
        record = dict(startM=lo, endM=hi, emptyFirstWidthM=0.0, peak=peak)
        records.append(record)
    if empty_first:
        record["emptyFirstWidthM"] += hi - lo


def group():
    return dict(
        individual=set(),
        axes=set(),
        intervals=0,
        hasZero=0,
        physicalEnds=0,
        leading=set(),
        axesLeading=set(),
        intervalsLeading=set(),
        uniqueWinner=set(),
        alsoSignedExceeded=set(),
        contactOnly=set(),
        maxWidth=defaultdict(float),
        example=None,
    )


def inspect(f, data, res, num, native):
    keys = list(data)[:num]
    divisions = [res[key][f.columns[0]][1].shape[0] for key in keys]
    edges = sorted({Fraction(j, n) for n in set(divisions) for j in range(n + 1)})
    totals = {name: group() for name in (["nominal"] if num == 18 else ["nominal", "offset"])}
    err = Counter()
    hull_err = 0.0
    windows = []
    for member, (_, _, _, L, *_) in f.data.items():
        for axis, ax in enumerate(AXES):
            own = defaultdict(list)
            signed_sets = {1: [], -1: []}
            for a, b in zip(edges, edges[1:]):
                P, Q = polynomials(res, member, axis, keys, a, b)

                def coord(x):
                    return L * (float(a) + float(b - a) * x)

                failed = defaultdict(list)
                for j, key in enumerate(keys):
                    for u, v, z, peak, x, _ in segments(P[j], Q[j]):
                        merge(own[key], coord(u), coord(v), z, peak, coord(x))
                        sign = 1 if value(Q[j], (u + v) * 0.5) > 0 else -1
                        failed[sign].append((u, v, j, len(own[key]) - 1))
                for sign in (1, -1):
                    cell = [[signed(p, sign) for p in stage] for stage in (P, Q)]
                    (first, e1), (second, e2) = map(positive_envelope, cell)
                    hull_err = max(hull_err, e1, e2)
                    for lower, r, p, i, q, k in intersections(first, second):
                        excess = above(p, q)
                        for x0, x1 in positive_intervals(excess, lower, r):
                            raw = subtract(q, p, LIMIT)
                            x = max(extrema(raw, x0, x1), key=lambda z: value(raw, z))
                            hit = point(x, cell, keys, sign, coord)
                            add_failure(signed_sets[sign], coord(x0), coord(x1), i == -1, hit)
                        for u, v, j, slot in failed[sign]:
                            lo, hi = max(u, lower), min(v, r)
                            if hi <= lo:
                                continue
                            key = keys[j]
                            out = totals["offset" if "@" in key else "nominal"]
                            pair = (key, member)
                            oriented = cell[1][j]
                            # Include all co-leaders within the same numerical tolerance.
                            # A point contact alone must not count as a positive-width lead.
                            d = above(oriented, q, 1.0)
                            minimum = min(value(d, x) for x in extrema(d, lo, hi))
                            if minimum > 0.0:
                                continue
                            out["contactOnly"].add(pair)
                            for start, end in cells(lo, hi, roots(d)):
                                mid = 0.5 * (start + end)
                                if value(d, mid) > 0:
                                    continue
                                out["leading"].add(pair)
                                out["axesLeading"].add((*pair, ax))
                                out["intervalsLeading"].add((*pair, ax, slot))
                                length = coord(end) - coord(start)
                                out["maxWidth"][pair] = max(out["maxWidth"][pair], length)
                                if any(positive_intervals(excess, start, end)):
                                    out["alsoSignedExceeded"].add(pair)
                                if k == j and pair not in out["uniqueWinner"]:
                                    bounds = [above(c, q, 1.0) for z, c in enumerate(cell[1]) if z != j]
                                    switches = [v for bound in bounds for v in roots(bound)]
                                    for x, y in cells(start, end, switches):
                                        if all(value(bound, (x + y) / 2) > 0.0 for bound in bounds):
                                            out["uniqueWinner"].add(pair)
                                            break
                                if out["example"] is None or length > out["example"]["widthM"]:
                                    out["example"] = dict(
                                        member=member,
                                        axis=ax,
                                        widthM=length,
                                        startM=coord(start),
                                        endM=coord(end),
                                        midpoint=point(mid, cell, keys, sign, coord, j),
                                    )
            for sign, records in signed_sets.items():
                for record in records:
                    windows.append(dict(member=member, axis=ax, sign=sign, **record))
            for key in keys:
                rows = own.get(key, [])
                audit_intervals(data, member, ax, key, rows, native, err)
                if not rows:
                    continue
                out = totals["offset" if "@" in key else "nominal"]
                out["individual"].add((key, member))
                out["axes"].add((key, member, ax))
                out["intervals"] += len(rows)
                out["hasZero"] += sum(bool(t[2]) for t in rows)
                out["physicalEnds"] += sum(t[0] == 0.0 or abs(t[1] - L) < 1.0e-12 for t in rows)
    for tag, out in totals.items():
        out["leaders"] = sorted(out["leading"])
        out["onlyShared"] = sorted(out["leading"] - out["uniqueWinner"])
        out["contactOnly"] -= out["leading"]
        lengths = out.pop("maxWidth")
        out["smallestLeaderCellM"] = min(lengths.values(), default=None)
        peak_sets = {(k, w["member"]) for w in windows for k in w["peak"]["secondCases"]}
        out["peakLeaderDifferences"] = sorted(out["leading"] ^ (peak_sets & out["individual"]))
        out["beamLeaders"] = sum(m.startswith("B") for _, m in out["leading"])
        out["columnLeaders"] = sum(m.startswith("C") for _, m in out["leading"])
        out["leaderAxisCounts"] = dict(Counter(z[2] for z in out["axesLeading"]))
        for field, value_set in list(out.items()):
            if isinstance(value_set, set):
                out[field] = len(value_set)
    counts = Counter()
    for w in windows:
        counts[w["member"][0] + "-" + w["axis"] + ("+" if w["sign"] > 0 else "-")] += 1
    summary = dict(
        count=len(windows),
        byType=dict(counts),
        lengthM=sum(w["endM"] - w["startM"] for w in windows),
        includesEmptyFirst=sum(w["emptyFirstWidthM"] > 0 for w in windows),
        emptyFirstAtPeak=sum(w["peak"]["firstKNm"] <= EPS for w in windows),
        maximumFirstAtPeakKNm=max((w["peak"]["firstKNm"] for w in windows), default=None),
        peakLeaderCounts=dict(Counter(len(w["peak"]["secondCases"]) for w in windows)),
        maximumWidthM=max((w["endM"] - w["startM"] for w in windows), default=None),
        minimumWidthM=min((w["endM"] - w["startM"] for w in windows), default=None),
        emptyFirstWidthM=sum(w["emptyFirstWidthM"] for w in windows),
        maxExcess=max(windows, key=lambda w: w["peak"]["signedExcessKNm"]) if windows else None,
    )
    return dict(
        cases=num,
        commonCellsPerAxis=len(edges) - 1,
        divisions=sorted(Counter(divisions).items()),
        maxHullErrorKNm=hull_err,
        appIntervalDifference=dict(err),
        byOrigin=totals,
        signedEnvelope=summary,
        windows=windows,
    )
