"""Independent 40 MPa rectangular section check, C38 detail sensitivities.
N, mm, MPa internally. Pu positive compression, reported as kN.
Observe every change of tension set through a continuous neutral-axis sweep.
"""
from pathlib import Path
from math import pi, hypot, sqrt, cos, sin, tan
from collections import defaultdict
import json
import sys


def positions(n):
    assert n in (0, 8, 12)
    r = 9.53*3.5
    octagon = 22.2 if n else 25.4
    middle = 22.2 if n == 12 else 25.4
    A = 348.4-77.7+(77.7-(25.4+22.2)/2)/sqrt(2)
    U = 300-r+(r-(octagon+9.53)/2)*cos(pi/8)
    V = 154-r*tan(pi/8)+(r-(octagon+9.53)/2)*sin(pi/8)
    C = 245-(sqrt(2)-1)*r-(middle+9.53)/2
    a = 387.1 if n else 506.7
    b = 387.1 if n == 12 else 506.7
    bars = [(A, 506.7)]*2+[(U, a)]*2+[(C, b)]+[(V, a)]*2+[(0, b)]
    bars += [(-v, S) for v, S in reversed(bars)]
    assert abs(sum(S for x, S in bars)-(8107.2-119.6*n)) < 1e-6
    return [(400-x, S) for x, S in bars]


def state(bars, c, ref):
    a = .8*c
    concrete = 34*800*a
    P, M = concrete, concrete*(400-a/2)
    area, arm = 0., 0.
    for x, A in bars:
        fs = min(500., max(-400., 660*(x/c-1)))
        assert fs > -400 and (x < 400 or fs == 500)
        F = A*(fs+(34 if x <= .8*ref else 0))
        P -= F
        M += F*(x-400)
        if x > ref:
            area += A
            arm += A*x
    return P/1000, M/1e6, arm/area


def branches(bars):
    # Both one-sided values are retained at the centre of a displaced bar
    # and at a change of tension set. No interpolation through a jump.
    cuts = {100., 145.}
    for x, area in bars:
        for c in (x, x/.8, x*660/1160, x*660/260):
            if 100 < c < 145:
                cuts.add(c)
    cuts = sorted(cuts)
    for start, end in zip(cuts, cuts[1:]):
        mid = (start+end)/2
        # P*1000 = k*c + b - a/c, increasing inside each segment.
        k, b, a = 34*800*.8, 0., 0.
        for x, area in bars:
            fs = 660*(x/mid-1)
            if fs >= 500:
                b -= 500*area
            else:
                assert fs > -400 and x < 400
                b += 660*area
                a += 660*x*area
            if x <= .8*mid:
                b -= 34*area
        lo, m1, d1 = state(bars, start, mid)
        hi, m2, d2 = state(bars, end, mid)
        assert lo < hi and m1 < m2 and abs(d1-d2) < 1e-7
        assert abs(k*start+b-a/start-1000*lo) < 1e-6
        assert abs(k*end+b-a/end-1000*hi) < 1e-6
        yield lo, hi, mid, k, b, a


def states(bars, sections, pmin, pmax):
    # On each segment stress-block depth < 400 and all elastic bars have
    # x < 400. Thus both dM/dc and dP/dc are positive. d stays constant.
    out = []
    for lo, hi, mid, k, b, a in sections:
        P = min(pmax, hi)
        if max(lo, pmin) > P+1e-9:
            continue
        n = 1000*P-b
        c = (n+sqrt(n*n+4*k*a))/(2*k)
        load, M, d = state(bars, c, mid)
        assert abs(load-P) < 1e-7 and 100-1e-8 <= c <= 145+1e-8
        out.append((M, d, c, load))
    assert out
    return out


def stress(V, d, T):
    f = 4*T*1e6/(1.7*696.8**3)
    return hypot(V*1000/(800*d), f)/sqrt(10)


def main(data):
    rows = data['rows']
    assert len(rows) == 7200
    assert data['source'] == '99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83'
    grouped = defaultdict(list)
    for r in rows:
        grouped[r['id'], r['axis']].append(r)
    assert len(grouped) == 36 and all(len(v) == 200 for v in grouped.values())
    low = min(r['Pu'] for r in rows)
    high = max(r['Pu'] for r in rows)
    reports = []
    for n in (0, 8, 12):
        bars = positions(n)
        cuts = list(branches(bars))
        assert cuts[0][0] < low and high < cuts[-1][1]
        assert all(l[1] >= r[0]-1e-7 for l, r in zip(cuts, cuts[1:]))
        periods = [[r[0], l[1]] for l, r in zip(cuts, cuts[1:]) if l[1] > r[0]+1e-7 and low < r[0] < high]
        exact, wide, loose, multiple, highM = [], [], [], 0, 0.
        for key, group in grouped.items():
            lo, hi = min(r['Pu'] for r in group), max(r['Pu'] for r in group)
            L, T, Vu = group[0]['L'], max(r['T'] for r in group), max(r['Vu'] for r in group)
            for r in group:
                P = r['Pu']
                choices = states(bars, cuts, P, P)
                multiple += int(len(choices)>1)
                exact.append(max(stress(max(2*M/L, r['Vu']), d, r['T']) for M, d, c, N in choices))
            envelope = states(bars, cuts, lo, hi)
            wide.append(max(stress(max(2*M/L, Vu), d, T) for M, d, c, N in envelope))
            # A second looser bound mixes maximum Mpr and minimum d even
            # across different tension sets for the *same* member and axis.
            Mmax, dmin = max(s[0] for s in envelope), min(s[1] for s in envelope)
            loose.append(stress(max(2*Mmax/L, Vu), dmin, T))
            highM = max(highM, Mmax)
            assert max(exact[-len(group):]) <= wide[-1]+1e-8 <= loose[-1]+1e-7
        report = dict(d22=n, intervals=periods, multiple=multiple, over=sum(x>1 for x in exact),
                      observed=max(exact), envelope=max(wide), separated=max(loose),
                      envelopeOver=sum(x>1 for x in wide), separatedOver=sum(x>1 for x in loose), Mpr=highM)
        reports.append(report)
    expected = ((3840, 0, 1.04904833, 1.04904855, 1.04904855, 24),
                (0, 0, .98351041, .98386511, .99991457, 0),
                (0, 376, .96607448, .96625893, .98579271, 0))
    for r, (over, multiple, a, b, c, count) in zip(reports, expected):
        assert r['over'] == over and r['multiple'] == multiple
        assert r['envelopeOver'] == r['separatedOver'] == count
        assert all(abs(r[k]-v) < 2e-7 for k, v in zip(('observed','envelope','separated'), (a,b,c)))
    assert all(abs(x-y) < 1e-5 for x,y in zip(reports[2]['intervals'][0], (158.083153,192.538753)))
    return dict(source=data['source'], sourceRowsReclassified=0, appliedToModel=False, approved=False,
                unit='kN, mm, kN.m', Pu=[low, high], variants=reports)


if __name__=='__main__':
    if len(sys.argv) != 2 or not __debug__:
        raise SystemExit('Run with one shear evidence directory and assertions enabled')
    print(json.dumps(main(json.loads((Path(sys.argv[1])/'raw.json').read_bytes())), allow_nan=False))
