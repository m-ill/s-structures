"""Reconstruct both independent moment profiles from fresh C40 signed local forces."""
import argparse
import json
from math import acos, atan, atan2, copysign, cos, hypot, pi, sin, sqrt
from pathlib import Path
import runpy

R = runpy.run_path(str(Path(__file__).with_name('rc40-solver.py')))
A, need, source = R['A'], R['need'], R['SOURCE']


def roots(a, b, c):
    if not a:
        return [-c/b] if b else []
    d = b*b - 4*a*c
    if d < 0:
        return []
    u = -.5*(b + copysign(sqrt(d), b))
    return [u/a, c/u] if u else [0.]


def solve(item, axis, first, second, continuous):
    member, L = item['member'], item['L']
    def ends(v):
        return (-v[5], v[11]) if axis == 'Mz' else (v[4], -v[10])
    i, j = ends(first)
    p, q = ends(second)
    lo, hi = item['lo']/L, item['hi']/L
    marks = [lo, hi]
    if member[0] == 'B':
        g = (first[1]+first[7])*L/2 if axis == 'Mz' else 0.
        r = (second[1]+second[7])*L/2 if axis == 'Mz' else 0.
        need(abs(r-g) < 1e-8, 'uniform load changed')
        def f(t):
            return (1-t)*i + t*j + g*t*(1-t)
        def s(t):
            return (1-t)*p + t*q + r*t*(1-t)
        marks.extend(roots(-g, j-i+g, i))
        marks.extend(roots(-r, q-p+r, p))
        for sign in [-1.4, 1.4]:
            if r+sign*g:
                marks.append((q-p+r+sign*(j-i+g))/(2*(r+sign*g)))
    else:
        # rc38-equilibrium.py uses the same boundary-value equation.
        # Here P is the actual compression from the external column cut.
        P, E = second[0], 30008000.
        EI, S = .70*E*.9**4/12, E/2.4*.9**2*5/6
        need(0 < P < S, 'column compression')
        def f(t):
            return (1-t)*i + t*j
        if i != j:
            marks.append(i/(i-j))
        if continuous:
            wave = L*sqrt(P/(EI*(1-P/S)))
            # s(t) = amp*sin(wave*t+angle). Cover both sign branches
            # of the absolute difference and all zeros for 0 < wave < pi.
            v = (q-p*cos(wave))/sin(wave)
            amp, angle = hypot(p, v), atan2(p, v)
            for k in range(-2, 3):
                marks.append((k*pi-angle)/wave)
                for sign in [-1.4, 1.4]:
                    if amp and abs(z := sign*(j-i)/(amp*wave)) <= 1:
                        for side in [-1, 1]:
                            marks.append((side*acos(z)+2*k*pi-angle)/wave)
            def s(t):
                return (p*sin((1-t)*wave)+q*sin(t*wave))/sin(wave)
        else:
            # Eight OpenSees elements. Recover the interior node moments
            # from chord/rotation continuity, then use each linear cell.
            h = L/8
            phi = 12*EI/(S*h*h)
            u = 1/(12*EI/h/(1+phi)-P*h/(5*(1+phi)**2))-1/(P*h)
            v = 1/(4*EI/h-P*h/3)
            wave = 16*atan(sqrt(-v/u))
            node = [(p*sin((1-t/8)*wave)+q*sin(t/8*wave))/sin(wave) for t in range(9)]
            marks.extend(k/8 for k in range(9))
            marks.extend((k+u/(u-v))/8 for k, (u, v) in enumerate(zip(node, node[1:])) if u*v < 0)
            def s(t):
                k = min(7, int(8*t))
                u = 8*t-k
                return (1-u)*node[k] + u*node[k+1]
        need(0 < wave < pi, 'angle')
    def check(t):
        one, two = f(t), s(t)
        return abs(two)-1.4*abs(one), t*L, axis, one, two
    return max(check(t) for t in marks if lo <= t <= hi), check


def verify(engine, folder, rows, required):
    data = json.loads((folder/(engine+'-cuts.json')).read_bytes(), object_pairs_hook=A['BOOK']['unique'])
    need(data['trial'] == 'C40' and data['sourceHash'] == source, 'external C40 cuts')
    need(len(rows) == 686 and {t['combo']+'|0|'+t['member'] for t in rows} == required, 'paired rows')
    continuous = engine == 'scipy'
    peak, error, minimum = 0., 0., float('inf')
    high = []
    for t in rows:
        member, name = t['member'], t['combo']+'|0'
        v = data['cases'][name]
        best, check = max((solve(t, axis, v['first'][member], v['direct'][member], continuous)
                           for axis in ['My', 'Mz']), key=lambda p: p[0][0])
        value, x, axis, one, two = best
        need(axis == t['axis'] and value > 1e-9 and abs(one) < 1e-9, 'critical axis or root')
        need(min(abs(x-z) for z in t['xs']) < 1e-8, 'governing coordinate')
        side = [check(p['x']/t['L']) for p in t['side']]
        need(len(side) == 2 and side[0][3]*side[1][3] < 0, 'first-order sign')
        for e, _, _, a, b in side:
            threshold = 1e-9*(1+max(abs(a), abs(b)))
            need(e > threshold and abs(a) > threshold and b*two > 0, 'finite witness')
            minimum = min(minimum, e)
        peak, error = max(peak, value), max(error, abs(value-t['maximum']))
        need((value >= .05) == (t['maximum'] >= .05), 'review priorities')
        if value >= .05:
            high.append(member+'/'+t['combo'])
    need(len(high) == 12 and error < (2.1e-6 if continuous else 1e-8), 'peak comparison')
    return dict(pairs=len(rows), maximum=peak, maximumDifference=error, minSide=minimum,
                compareDivisions=16 if continuous else 8, priority=sorted(high))


def main():
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument('folder', type=Path, help='directory used for rc40-solver.py --check')
    arg.add_argument('meshes', type=Path, help='output of node tools/elastic/rc40-excess.mjs --meshes')
    args = arg.parse_args()
    folder = args.folder
    model = A['model_from'](folder, 'C40')
    nominal, cases = A['required'](model)
    native = json.loads((folder/'native.json').read_bytes(), object_pairs_hook=A['BOOK']['unique'])
    need(native['sourceHash'] == source and native['cases'].keys() == cases, 'native C40')
    runs = dict(native=native)
    for name in ['scipy', 'opensees']:
        runs[name], _ = A['read_data'](folder, 'C40', name, cases)
    R['signed_cuts'](folder, model, runs)
    _, medium, fine = json.loads(args.meshes.read_bytes(), object_pairs_hook=A['BOOK']['unique'])
    required = A['restricted'](native, 'direct', nominal)
    result = dict(source=source, designTransferAllowed=False, waiverApplied=False,
                  opensees=verify('opensees', folder, medium, required), scipy=verify('scipy', folder, fine, required))
    need(result['opensees']['priority'] == result['scipy']['priority'], 'priority coverage')
    print(json.dumps(result, allow_nan=False, separators=(',', ':')))


if __name__ == '__main__':
    main()