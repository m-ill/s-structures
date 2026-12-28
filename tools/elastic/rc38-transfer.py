"""Conditional KDS 14 20 80 4.5.5(1) joint-transfer study, C38 only.

kN, m, kN.m. No equal sharing, sign assumption or dispersion by stiffness.
No replacement of the original column Mpr envelope or structural approval.
"""
from collections import defaultdict
from itertools import product
from pathlib import Path
import argparse
import json
import math

SOURCE = '99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83'
H = (0, .810, .835, .840)
HEIGHT = (3.6, 3, 3)
EXTRA = (0, 250, 1000, 5000)
DIRECTIONS = ('direct', 'sway')


def near(a, b, tol=1e-7):
    assert math.isfinite(a) and math.isfinite(b) and abs(a-b) <= tol, (a, b)


def clip(points, a, b, c):
    # Closed half-plane a*p+b*q <= c. Keep edge intersections.
    result = []
    for (p, q), (u, v) in zip(points, points[1:]+points[:1]):
        x, y = a*p+b*q-c, a*u+b*v-c
        # Snap tiny residuals for collinear vertices, including a zero-width
        # centre-action strip. The envelope is independently checked below.
        x, y = (0. if abs(t) < 1e-10 else t for t in (x, y))
        if x <= 0:
            result.append((p, q))
        if (x <= 0) != (y <= 0):
            r = x/(x-y)
            result.append((p+r*(u-p), q+r*(v-q)))
    assert result
    return result


def story(row, i, lower=None, upper=None):
    # p and q add for the member shear. B,T are the joint-centre actions.
    # Use a symmetric box enclosing *both* directions of probable strength.
    cap, length = max(row['Mn'], row['Mp']), row['L']
    a, b = H[i]/(2*length), H[i+1]/(2*length)
    near(length*(1+a+b), HEIGHT[i])
    assert cap > 0 and length > 0
    vertices = [(cap, cap), (-cap, cap), (-cap, -cap), (cap, -cap)]
    for lim, x, y in ((lower, 1+a, a), (upper, b, 1+b)):
        if lim is None:
            continue
        assert lim >= 0
        vertices = clip(vertices, x, y, lim)
        vertices = clip(vertices, -x, -y, lim)
    actions = []
    for p, q in vertices:
        V = (p+q)/length
        B, T = p+V*H[i]/2, q+V*H[i+1]/2
        assert lower is None or abs(B) <= lower+1e-7
        assert upper is None or abs(T) <= upper+1e-7
        assert max(abs(p), abs(q)) <= cap+1e-7
        near(B+T, HEIGHT[i]*V)
        actions.append((B, T, V))
    for k in range(3):
        near(max(r[k] for r in actions), -min(r[k] for r in actions))
    return [max(r[k] for r in actions) for k in range(3)]


def solve(line, joints):
    # Project each connected subtree onto one scalar action at its cut.
    # Its projection is an interval centred on zero by convexity and symmetry.
    # Thus |T_i+B_(i+1)|<=J_i transfers as J_i plus the neighbour's range.
    lo, hi = [None]*3, [None, None, joints[2]]
    for k in (0, 1):
        lo[k+1] = joints[k]+story(line[k], k, lower=lo[k])[1]
    for k in (2, 1):
        hi[k-1] = joints[k-1]+story(line[k], k, upper=hi[k])[0]
    return [story(r, k, lo[k], hi[k])[2] for k, r in enumerate(line)]


def transfer(row, connected, actions):
    # Joint strength assumption for the isolated rectangular frame. Include
    # both signs, elastic transverse torque, and the in-panel part of the UDL.
    # No slab reinforcement or assumed reduction from column moments.
    R = .4
    values, n = [], 0
    for beam in connected['N'+row['id'][1:]]:
        t = actions[row['route'], row['i'], beam['id']]
        assert all(math.isfinite(t[k]) and t[k] >= 0 for k in ('w', 'T', 'Vu'))
        if beam['axis'] != row['axis']:
            values.append(abs(t['T']))
            continue
        n += 1
        M = max(beam['sec'][s]['probable'] for s in ('positive', 'negative'))
        L, w = beam['L'], abs(t['w'])
        # The elastic shear at the face is no larger than Vu + R*w.
        V = max(2*M/L+w*L/2, t['Vu']+R*w)
        values.append(M+R*V+w*R**2/2)
    assert 1 <= n <= 2 and 1 <= len(values)-n <= 2
    return sum(values)


def resistance(r, V):
    d, x = r['d']*.001, .8-2*.04-.0222
    tau = abs(r['T'])*4*x/(1.7*x**4)
    return math.hypot(V/(.8*d), tau)/(.75*2*math.sqrt(40)/3*1000)


def run(data):
    assert data['source'] == SOURCE and data['schema'] == 'C38'
    actions = {(v['route'], v['i'], v['id']): v for v in data['beamActions']}
    assert len(actions) == len(data['beamActions']) == 4200
    connected = defaultdict(list)
    assert len(data['beams']) == 21 and len(data['columns']) == 18
    for t in data['beams']:
        for node in t['nodes']:
            connected[node].append(t)
    assert len(connected) == 18
    rows = {(r['route'], r['i'], r['axis'], r['id']): r for r in data['rows']}
    assert len(rows) == len(data['rows']) == 7200
    results, cases = {}, []
    for route in DIRECTIONS:
        raw = [v for v in rows.values() if v['route'] == route]
        counts = [sum(r['id'][1] == str(k) and r['combined'] > 1 for r in raw) for k in range(1, 4)]
        assert counts == [0, 1152, 788]
        ref = dict(above=counts, peak=max(r['combined'] for r in raw))
        results[route] = {'source': ref}
        audits = {extra: dict(above=[0]*3, peak=[0.]*3, reduced=0, governedByElastic=0,
                              maxDrop=0., witness=None) for extra in EXTRA}
        bracket = {z: [0]*3 for z in (7., 18., 1323.70, 1323.73, 1323.75)}
        for i, axis, x, y in product(range(100), 'XY', '01', '012'):
            ids = ['C'+str(k)+x+y for k in range(1, 4)]
            line = [rows[route, i, axis, id_] for id_ in ids]
            basic = [transfer(r, connected, actions) for r in line]
            for r in line:
                assert all(math.isfinite(r[j]) and r[j] >= 0 for j in ('Mn','Mp','d','Vu','Ve','T','Pu'))
                near(resistance(r, r['Ve']), r['combined'])
                near(max(r['Vu'], (r['Mn']+r['Mp'])/r['L']), r['Ve'])
                near(r['Mn'], r['Mp'])
            # Recheck the sensitivity to omitted joint resistance in the
            # standard-library run. Do not mix these crossings with the
            # four full exports used by the independent LP.
            for z, totals in bracket.items():
                cap = solve(line, [u+z for u in basic])
                for k, (r, v) in enumerate(zip(line, cap)):
                    totals[k] += int(resistance(r, max(r['Vu'], min(r['Ve'], v))) > 1)
            previous = [0]*3
            for extra in EXTRA:
                joints = [v+extra for v in basic]
                limit = solve(line, joints)
                assert all(a <= b+1e-7 for a, b in zip(previous, limit))
                previous = limit
                cases.append(dict(route=route, i=i, axis=axis, ids=ids, extra=extra, joints=joints, limit=limit))
                a = audits[extra]
                for k, r in enumerate(line):
                    V = max(r['Vu'], min(r['Ve'], limit[k]))
                    assert r['Vu'] <= V <= r['Ve']+1e-7
                    if extra == EXTRA[-1]:
                        near(V, r['Ve'])
                    ratio = resistance(r, V)
                    assert ratio <= r['combined']+1e-7
                    a['above'][k] += int(ratio > 1)
                    a['peak'][k] = max(a['peak'][k], ratio)
                    a['reduced'] += int(V < r['Ve']-1e-7)
                    a['governedByElastic'] += int(r['Vu'] > limit[k])
                    drop = r['combined']-ratio
                    if drop > a['maxDrop']+1e-7:
                        a['maxDrop'] = drop
                        a['witness'] = dict(id=ids[k], axis=axis, combo=r['combo'], e=r['e'], i=i, joints=joints,
                                            before=r['Ve'], after=V, Vu=r['Vu'], T=r['T'], ratio=ratio)
        assert bracket[7.] == [0, 1036, 0]
        assert bracket[18.] == bracket[1323.70] == [0, 1152, 0]
        assert bracket[1323.73] == [0, 1152, 4]
        # The next breakpoint is 1323.749280 in the direct solution and
        # 1323.754823 in the transferred solution. Check both sides.
        assert bracket[1323.75] == [0, 1152, 8 if route == 'direct' else 4]
        results[route]['brackets'] = bracket
        results[route]['envelopes'] = audits
    assert len(cases) == 9600
    for path in DIRECTIONS:
        v = results[path]['envelopes']
        assert [v[x]['above'] for x in EXTRA] == [[0, 1036, 0], [0, 1152, 0], [0, 1152, 0], [0, 1152, 788]]
        assert [v[x]['reduced'] for x in EXTRA] == [1600, 1200, 1200, 0]
        assert all(v[x]['governedByElastic'] == 0 for x in EXTRA)
        near(v[0]['peak'][1], results[path]['source']['peak'])
        near(v[1000]['peak'][2], .900594 if path == 'direct' else .900592, 1e-6)
        near(v[0]['peak'][2], .593529 if path == 'direct' else .593527, 1e-6)
        assert v[0]['maxDrop'] > .49
    return dict(schema='rc38-joint-actions-v1', source=SOURCE, cases=cases, summary=results,
                method='CONDITIONAL_SMALL_DISPLACEMENT', designTransferAllowed=False, appliedToModel=False,
                fabricationApproved=False, sourceRowsReclassified=0, engineeringQualification='NOT_ESTABLISHED')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run with assertions enabled')
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    parser.add_argument('--export', action='store_true')
    opt = parser.parse_args()
    def tests():
        # A roof-only restraint does not fix the storey below it. Opposing
        # column actions can cancel. A 50:50 split would exclude these states.
        line = [dict(Mn=10, Mp=10, L=HEIGHT[i]-(H[i]+H[i+1])/2) for i in range(3)]
        free = solve(line, [100., 100., 100.])
        for r, v in zip(line, free):
            near(v, 20/r['L'])
        zero = solve(line, [0., 0., 0.])
        assert zero[1] > 0 and zero[2] > 0
        near(zero[2], 10/(line[2]['L']+H[3]/2))
        # Isolating the roof endpoint changes the top, not the lower boxes.
        single = solve(line, [100., 100., 0.])
        near(single[2], zero[2])
        near(single[1], free[1])
        assert single[2] < free[2]
    tests()
    result = run(json.loads((opt.directory/'raw.json').read_bytes()))
    print(json.dumps(result['summary'], separators=(',', ':')))
    if opt.export:
        with (opt.directory/'transfer.json').open('x', encoding='utf-8', newline='\n') as f:
            json.dump(result, f, allow_nan=False, separators=(',', ':'))
