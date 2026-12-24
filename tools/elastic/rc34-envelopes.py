"""Compare continuous moment envelopes at the same section across combinations.

This diagnostic is not an alternative to the same-combination KDS screen.
There is no equilibrium or common axial force for the two envelope ordinates.
Uses the OpenSees subelement end actions and the same distributed-load
reconstruction as rc34-opensees.py. Lengths are in m and moments in kN m.
"""
import argparse
import csv
from collections import Counter
import json
import math
from pathlib import Path
import runpy

TRIAL = runpy.run_path(str(Path(__file__).with_name("rc34-restraint.py")))
OP, SHIFT = TRIAL["OP"], TRIAL["SHIFT"]
roots, value, need = OP["roots"], OP["value"], OP["need"]


def subtract(a, b, factor=1.0):
    return (a[0]-factor*b[0], a[1]-factor*b[1], a[2]-factor*b[2])


def absolute(p):
    return (p, (-p[0], -p[1], -p[2]))


def extrema(p, lo, hi):
    yield lo
    yield hi
    if p[2]:
        x = -p[1]/(2*p[2])
        if lo < x < hi:
            yield x


def upper(polynomials):
    """Split at all intersections with each new polynomial, keeping its upper branch."""
    pieces = [(0., 1., 0)]
    for idx, p in enumerate(polynomials[1:], 1):
        next_pieces = []
        for lo, hi, old in pieces:
            diff = subtract(p, polynomials[old])
            boundaries = [lo, *sorted(x for x in roots(diff) if lo < x < hi), hi]
            for a, b in zip(boundaries, boundaries[1:]):
                if a == b:
                    continue
                take = idx if value(diff, (a+b)/2) > 0 else old
                if next_pieces and next_pieces[-1][2] == take:
                    next_pieces[-1] = (next_pieces[-1][0], b, take)
                else:
                    next_pieces.append((a, b, take))
        pieces = next_pieces
    # Verify dominance *over the full cell*, including interior extrema.
    for a, b, idx in pieces:
        for p in polynomials:
            d = subtract(polynomials[idx], p)
            need(all(value(d, x) >= -1e-10 for x in extrema(d, a, b)), "bad envelope")
    return pieces


def overlaps(a, b):
    for left, right, i in a:
        for start, end, j in b:
            x, y = max(left, start), min(right, end)
            if x < y:
                yield x, y, i, j


def ratio_extrema(n, d, lo, hi):
    """Critical stations of n/d where d stays positive. Do not floor d."""
    a, b, c = n
    x, y, z = d
    yield lo
    yield hi
    for t in roots((b*x-a*y, 2*(c*x-a*z), c*y-b*z)):
        if lo < t < hi:
            yield t



def store_interval(group, key, left, right, peak):
    ranges = group.setdefault(key, [])
    if ranges and abs(ranges[-1][1]-left) < 1e-12:
        ranges[-1][1] = right
        if peak["excessKNm"] > ranges[-1][2]["excessKNm"]:
            ranges[-1][2] = peak
    else:
        ranges.append([left, right, peak])


def individual_cells(one, two, first, fields, member, axis, sign, span, i, mesh, out):
    # A different case can control the other axis or axial force. Also
    # search every positive exceedance of the directional first envelope
    # by EACH M2, regardless of whether M2 is the upper curve at that x.
    for lo, hi, j in first:
        a = one[j]
        for k, b in enumerate(two[:-1]):
            p = subtract(tuple(z*(1.-1e-9) for z in b), a, 1.4)
            p = (p[0]-1e-9, p[1], p[2])
            if max(value(p, x) for x in extrema(p, lo, hi)) <= 0:
                continue
            bounds = [lo, *sorted(x for x in roots(p) if lo < x < hi), hi]
            for s, e in zip(bounds, bounds[1:]):
                if s == e or value(p, (s+e)/2) <= 0:
                    continue
                raw = subtract(b, a, 1.4)
                peak, x = max((value(raw, x), x) for x in extrema(raw, s, e))
                row = dict(member=member, axis=axis, sign=sign,
                    x=(i+x)*span/mesh, excessKNm=peak, firstKNm=value(a, x), secondKNm=value(b, x),
                    first=fields[j][0] if j < len(fields) else None, second=fields[k][0])
                store_interval(out["individual"], (member, axis, sign, fields[k][0]),
                               (i+s)*span/mesh, (i+e)*span/mesh, row)


def concurrent_actions(state, fields, actions):
    count, over_count, different, largest = 0, 0, 0, 0.
    for (member, axis, sign, combo), ranges in sorted(state["individual"].items()):
        one, two = fields[state["index"][combo]][1]
        for lo, hi, row in ranges:
            count += 1
            x = row["x"]
            first = OP["moment"](one, member, axis, x)
            forces = OP["forces_at"](two, member, x)
            m = forces[4 if axis == "My" else 5]
            need(abs(m*(1 if sign == "positive" else -1)-row["secondKNm"]) < 1e-9,
                 "concurrent moment")
            over = TRIAL["exceeds"](first, m, 1.4)
            over_count += int(over)
            leader = max((1 if sign == "positive" else -1)*OP["moment"](pair[1], member, axis, x)
                         for _, pair in fields)
            gap = leader-row["secondKNm"]
            largest = max(gap, largest)
            leads = gap <= 1e-9*(1+leader)
            different += int(not leads)
            if actions is not None:
                actions.append(dict(**row, start=lo, end=hi, count=len(fields), firstConcurrent=first,
                                    over=over, actions=forces, trialPeak="each", leads=leads))
    return dict(peakCount=count, ownOver=over_count, notControlling=different, maxGapKNm=largest)

def sign_cells(parts, fields, member, axis, span, i, mesh, zones, out):
    """Compare max(0, +/-M) separately, without replacing opposite signs."""
    for side, sign in enumerate(("positive", "negative")):
        one, two = [[*p[side::2], (0., 0., 0.)] for p in parts]
        first, second = upper(one), upper(two)
        individual_cells(one, two, first, fields, member, axis, sign, span, i, mesh, out)
        for lo, hi, j, k in overlaps(first, second):
            a, b = one[j], two[k]
            p = subtract(tuple(z*(1.-1e-9) for z in b), a, 1.4)
            p = (p[0]-1e-9, p[1], p[2])
            bounds = [lo, *sorted(x for x in roots(p) if lo < x < hi), hi]
            for s, e in zip(bounds, bounds[1:]):
                if s == e or value(p, (s+e)/2) <= 0:
                    continue
                left, right = (i+s)*span/mesh, (i+e)*span/mesh
                raw = subtract(b, a, 1.4)
                peak, x = max((value(raw, x), x) for x in extrema(raw, s, e))
                label = (member, axis, sign)
                peak_record = dict(member=member, axis=axis, sign=sign,
                    x=(i+x)*span/mesh, excessKNm=peak, firstKNm=value(a, x), secondKNm=value(b, x),
                    first=fields[j][0] if j < len(fields) else None, second=fields[k][0])
                store_interval(out["zones"], label, left, right, peak_record)
                if not out["maximum"] or peak > out["maximum"]["excessKNm"]:
                    out["maximum"] = peak_record

        for combo, cases in zones.items():
            candidate = two[out["index"][combo]]
            for left, right, *_ in cases:
                for s, e, k in second:
                    lo = max(s, left*mesh/span-i)
                    hi = min(e, right*mesh/span-i)
                    if hi <= lo or k == len(fields):
                        continue
                    d = subtract(two[k], candidate)
                    # Only count a tie on the candidate's own sign.
                    for x in extrema(d, lo, hi):
                        v = value(candidate, x)
                        if v > 1e-9 and value(d, x) <= 1e-9*(1+value(two[k], x)):
                            out["matches"].add((member, combo))
                            out["bySign"][sign].add((member, combo))


def sign_summary(state, fields, actions):
    # A positive signed envelope violation must also violate the same-combo
    # check in that direction unless M1 had the opposite sign. Keep that
    # distinction and the actual unbalanced first moment.
    individual = concurrent_actions(state, fields, actions)
    tied = 0
    reversed_sign = set()
    same_limit = 0
    for label, ranges in sorted(state["zones"].items()):
        member, axis, sign = label
        for lo, hi, row in ranges:
            x = row["x"]
            combo = row["second"]
            one, two = fields[state["index"][combo]][1]
            first = OP["moment"](one, member, axis, x)
            forces = OP["forces_at"](two, member, x)
            need(len(forces) == 6 and all(math.isfinite(v) for v in forces), "nonfinite action")
            m = forces[4 if axis == "My" else 5]
            need(abs(m*(1 if sign == "positive" else -1)-row["secondKNm"]) < 1e-9, "signed moment")
            need(lo <= x+1e-12 and x <= hi+1e-12 and row["excessKNm"] > 0, "signed interval")
            # Retain all co-governing forces at the chosen x, even where
            # the equal moments hide different axial, shear or torsion loads.
            for alt, (p, q) in fields:
                if alt == combo:
                    continue
                u = OP["moment"](q, member, axis, x)
                if abs(u-m) > 1e-9*(1+abs(m)):
                    continue
                tied += 1
                if actions is not None:
                    v = OP["moment"](p, member, axis, x)
                    actions.append(dict(**{**row, "second":alt}, start=lo, end=hi, count=len(fields),
                                        firstConcurrent=v, over=TRIAL["exceeds"](v, u, 1.4),
                                        actions=OP["forces_at"](q, member, x), trialPeak="tie"))
            change = first*m < 0 and abs(first) > 1e-9
            over = TRIAL["exceeds"](first, m, 1.4)
            same_limit += int(over)
            if change:
                reversed_sign.add((label, lo))
            if actions is not None:
                actions.append(dict(**row, start=lo, end=hi, count=len(fields), firstConcurrent=first,
                                    reversed=change, over=over, actions=forces, trialPeak="envelope"))
    values = state["zones"]
    intervals = [v for group in values.values() for v in group]
    return dict(individual=individual, tiedAtPeak=tied, overAxes=len({(m, a) for m, a, _ in values}), overSignedAxes=len(values),
                intervals=len(intervals), maximum=state["maximum"],
                totalWidthM=sum(b-a for a, b, _ in intervals), atPeakSameCombinationOver=same_limit,
                atPeakSignChange=len(reversed_sign),
                controllingFailedMemberCases=len(state["matches"]),
                bySign={k:len(v) for k, v in state["bySign"].items()},
                nominalControlling=sum(offset == 0 for _, (_, offset) in state["matches"]))


def compare(fields, mesh, reported, write_rows=None, actions=None):
    """Compare absolute moments. Keep the original combination at every failed x."""
    axes, instances, maxima = set(), set(), {}
    n_cases, paired = len(fields), Counter()
    undefined, both_tiny = set(), set()
    over_axes, matched, matched_axes = set(), set(), set()
    intervals = Counter()
    signed = dict(index={key:j for j, (key, _) in enumerate(fields)}, zones={}, individual={}, maximum=None,
                  matches=set(), bySign={"positive":set(), "negative":set()})
    at_zone = {}
    minimum = [math.inf, math.inf]
    peak_gap = -math.inf
    cover = {key:Counter() for key in ("nominal", "eccentric")}

    def update(label, amount, **detail):
        need(math.isfinite(amount), "nonfinite envelope metric")
        if label not in maxima or amount > maxima[label]["value"]:
            maxima[label] = dict(value=amount, **detail)

    for member, span in fields[0][1][0]["spans"].items():
        for axis in ("My", "Mz"):
            key = (member, axis)
            zones = {}
            axes.add(key)
            for combo, (one, two) in fields:
                cases, _ = OP["stations"](one, two, member, axis)
                need(reported[member, axis, *combo] == len(cases), "different member/axis or interval count")
                if not cases:
                    continue
                source = "eccentric" if combo[1] else "nominal"
                zones[combo] = cases
                instances.add((member, combo))
                intervals[source] += len(cases)
                paired[source] += 1

            for i in range(mesh):
                # Each sign retains the associated actual combo ID.
                polys = [{combo:OP["polynomial"](pair[r], member, axis, i)
                          for combo, pair in fields} for r in range(2)]
                parts = [[side for p in poly.values() for side in absolute(p)] for poly in polys]
                sign_cells(parts, fields, member, axis, span, i, mesh, zones, signed)
                first, second = map(upper, parts)
                for lo, hi, j, k in overlaps(first, second):
                    a, b = parts[0][j], parts[1][k]
                    for s, p in enumerate((a, b)):
                        minimum[s] = min(minimum[s], *(value(p, x) for x in extrema(p, lo, hi)))
                    # Keep the zero-safe comparison even if a ratio is undefined.
                    raw = subtract(b, a, 1.4)
                    excess = subtract(tuple((1.-1e-9)*z for z in b), a, 1.4)
                    for t in extrema(excess, lo, hi):
                        if value(excess, t) > 1.e-9:
                            over_axes.add(key)
                            update("worstExcess", value(raw, t), member=member, axis=axis,
                                   x=(i+t)*span/mesh, first=fields[j//2][0], second=fields[k//2][0],
                                   firstKNm=value(a, t), secondKNm=value(b, t))
                    for t in extrema(raw, lo, hi):
                        peak_gap = max(peak_gap, value(raw, t))
                    # At a shared near-zero use the absolute excess above. Also
                    # inventory every axis where a ratio is undefined at any x.
                    boundaries = [lo, *sorted(x for x in roots((a[0]-1e-9, a[1], a[2])) if lo < x < hi), hi]
                    for start, stop in zip(boundaries, boundaries[1:]):
                        if value(a, (start+stop)/2) <= 1e-9:
                            undefined.add(key)
                            if max(value(b, x) for x in extrema(b, start, stop)) <= 1e-9:
                                both_tiny.add(key)
                    for t in [*ratio_extrema(b, a, lo, hi), *boundaries[1:-1]]:
                        if value(a, t) < 1e-9:
                            undefined.add(key)
                            continue
                        m1, m2 = value(a, t), value(b, t)
                        update("amplification", m2/m1, member=member, axis=axis,
                               x=(i+t)*span/mesh, first=fields[j//2][0], second=fields[k//2][0],
                               firstKNm=m1, secondKNm=m2)

                for combo, cases in zones.items():
                    source = "eccentric" if combo[1] else "nominal"
                    candidate = polys[1][combo]
                    for n, (left, right, *_) in enumerate(cases):
                        lo, hi = max(0., left*mesh/span-i), min(1., right*mesh/span-i)
                        if hi <= lo:
                            continue
                        cover[source][member, axis, combo, n] += (hi-lo)*span/mesh
                        for s, e, j in second:
                            start, end = max(s, lo), min(e, hi)
                            if end <= start:
                                continue
                            high = parts[1][j]
                            for app in absolute(candidate):
                                for x in ratio_extrema(app, high, start, end):
                                    v = value(app, x)
                                    env = value(high, x)
                                    need(env > 0, "unresolved concurrent envelope")
                                    interval_key = member, axis, combo, n
                                    if v >= 0 and (interval_key not in at_zone or v/env > at_zone[interval_key][0]):
                                        at_zone[interval_key] = (v/env, (i+x)*span/mesh, v, env, *fields[j//2][0])
                                    update(source+"MaximumShare", v/env, member=member, axis=axis,
                                           x=(i+x)*span/mesh, combo=combo, controlling=fields[j//2][0],
                                           concurrentKNm=v, envelopeKNm=env)
                                delta = subtract(high, app)
                                for x in extrema(delta, start, end):
                                    # Include both limits of every reported open interval.
                                    if value(delta, x) <= 1e-9*(1+value(high, x)):
                                        matched.add((member, combo))
                                        matched_axes.add((member, axis, combo))
            for combo, cases in zones.items():
                source = "eccentric" if combo[1] else "nominal"
                for n, (left, right, *_) in enumerate(cases):
                    need(abs(cover[source][member, axis, combo, n]-(right-left)) < 1e-10,
                         "zone outside mesh")

    need(len(axes) == 78 and len(instances) == (692 if n_cases == 18 else 1316), "scope")
    need({k:len(x) for k, x in cover.items() if x} == intervals, "zone coverage")
    need(len(at_zone) == sum(intervals.values()), "unscored interval")
    if write_rows:
        for (member, axis, (cid, offset), n), numbers in sorted(at_zone.items()):
            write_rows.writerow([n_cases, member, axis, cid, offset, n+1, *numbers])
    return dict(matchedApplicationAxes=n_cases*78, signed=sign_summary(signed, fields, actions), cases=n_cases, axes=len(axes), comparedMemberCases=n_cases*39,
                undefinedAxes=len(undefined), bothTinyAxes=len(both_tiny),
                failedMemberCases=len(instances), failedAxes=dict(paired), intervals=dict(intervals),
                controllingFailedMemberCases=len(matched), controllingFailedAxes=len(matched_axes),
                overEnvelopeAxes=len(over_axes), minimumAbsoluteEnvelopesKNm=minimum,
                maximumEnvelopeExcessKNm=peak_gap, **maxima)


def flags(folder, offsets, trial):
    read = OP["load"]
    if trial == "detail":
        review = read(folder / "detail-review.json")
        direct = review["direct"]
    else:
        direct = read(folder / "direct.json")
    shifted = read(offsets / "offsets.json")
    for log in (direct, shifted):
        need(log["sourceHash"] == TRIAL["HASHES"][trial] and log["designTransferAllowed"] is False,
             "response origin")
    flat = {}
    def put(member, axis, cid, offset, zones):
        k = (member, axis, cid, offset)
        need(k not in flat, "duplicate axis")
        flat[k] = len(zones)
    for r in direct["rows"]:
        if r.get("checkId") == "rc-stability" and r.get("moments"):
            need((r["status"] == "NG") == any(v["diagnostic"]["intervals"] for v in r["moments"]),
                 "inconsistent nominal flag")
            for v in r["moments"]:
                put(r["entityId"], v["axis"], r["comboId"], 0, v["diagnostic"]["intervals"])
    for r in shifted["rows"]:
        for a in r["axes"]:
            put(a["memberId"], a["axis"], r["comboId"], r["offset"], a["intervals"])
    need(len(flat) == 34*78, "axis coverage")
    return flat

def run(folder, offsets, trial, mesh, writer=None, actions=None):
    reported = flags(folder, offsets, trial)
    model = TRIAL["read_model"](folder, trial)
    normal, _, eccentric = TRIAL["groups"](model)
    results, errors = [], Counter()
    for combo, offset, alt in normal+eccentric:
        m = alt if alt is not None else model
        answers = []
        for second in (False, True):
            response = OP["solve"](m, combo, mesh, second, mixed_beams=trial != "detail")
            for k, err in SHIFT["equilibrium"](m, combo, response, second).items():
                need(0 <= err < 1e-6, "equilibrium")
                errors[k] = max(errors[k], err)
            need(all(len(x) == mesh for x in response["segments"].values()), "segment count")
            answers.append(response)
        results.append(((combo["id"], offset), answers))
    need(len(dict(results)) == 34, "combination keys")
    return dict(mesh=mesh, solves=len(results)*2, residuals=dict(errors),
                nominal=compare(results[:18], mesh, reported, writer, actions),
                combined=compare(results, mesh, reported, writer, actions))


def test():
    polynomials = [(0., 0., 0.), (-.1875, 1., -1.), (-.25, 1., -1.)]
    need(upper(polynomials) == [(0., .25, 0), (.25, .75, 1), (.75, 1., 0)], "two crossings")
    need(upper([polynomials[0], polynomials[2]]) == [(0., 1., 0)], "tangency")
    need(upper([(-1., 2., 0.), (1., -2., 0.)]) == [(0., .5, 1), (.5, 1., 0)], "signed switch")
    n, d = (1., 2., 0.), (1., 0., 1.)
    need(abs(max(value(n, x)/value(d, x) for x in ratio_extrema(n, d, 0., 1.))
             -(1+math.sqrt(5))/2) < 1e-14, "interior governing ratio")
    # Equal combinations do not cause gaps or double counting.
    need(upper([n, n, n]) == [(0., 1., 0)], "duplicate functions")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--run", type=Path, required=True)
    p.add_argument("--offsets", type=Path, required=True)
    p.add_argument("--trial", choices=["detail", "C675", "S40"], required=True)
    p.add_argument("--report", type=Path, required=True)
    p.add_argument("--meshes", nargs="+", type=int, choices=[4, 8, 12], default=[4, 8, 12])
    p.add_argument("--rows", type=Path, help="optional 8-subdivision interval audit as CSV")
    p.add_argument("--actions", type=Path, help="optional signed envelope peak forces at mesh 8")
    args = p.parse_args()
    need(not args.rows or args.meshes.count(8) == 1, "CSV requires mesh 8")
    need(len(set(args.meshes)) == len(args.meshes), "duplicate mesh")
    need(OP["ops"].version() == "3.8.0", "expected OpenSees 3.8.0")
    test()
    output = dict(version="rc34-envelopes-v1", trial=args.trial, sourceHash=TRIAL["HASHES"][args.trial],
                  status="NOT_CHECKED", designTransferAllowed=False, sameCombinationRuleRetained=True,
                  signedInteractionVerified=False, externalSolver="OpenSees "+OP["ops"].version(),
                  runs=[])
    need(not args.actions or 8 in args.meshes, "actions require mesh 8")
    peaks = []
    for mesh in args.meshes:
        actions = peaks if mesh == 8 else None
        if mesh == 8 and args.rows:
            with args.rows.open("x", encoding="utf-8", newline="") as file:
                writer = csv.writer(file, lineterminator="\n")
                writer.writerow(["cases", "member", "axis", "comboId", "offset", "interval",
                                 "share", "xM", "momentKNm", "envelopeKNm", "governs", "governingOffset"])
                r = run(args.run, args.offsets, args.trial, mesh, writer, actions)
        else:
            r = run(args.run, args.offsets, args.trial, mesh, actions=actions)
        output["runs"].append(r)
        print(mesh, [(s["controllingFailedMemberCases"], s["overEnvelopeAxes"],
                      s["amplification"]["value"]) for s in (r["nominal"], r["combined"])], flush=True)
    if args.actions:
        audit = dict(version="rc34-envelope-actions-v1", trial=args.trial, mesh=8,
                     sourceHash=output["sourceHash"], designTransferAllowed=False, rows=peaks)
        with args.actions.open("x", encoding="utf-8", newline="\n") as file:
            json.dump(audit, file, allow_nan=False, separators=(",", ":"))
            file.write("\n")
    with args.report.open("x", encoding="utf-8", newline="\n") as file:
        json.dump(output, file, allow_nan=False, indent=2)
        file.write("\n")
