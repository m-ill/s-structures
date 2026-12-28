"""Independent C38 static transfer check. Inputs are raw.json and transfer.json.
Run with Python 3.11 and SciPy 1.17. No model, file, or solver inputs are changed.
The supplied joint moment bounds are assumptions. This LP does not establish
their attainability, a common load state, or a seismic design approval.
"""
import argparse
import itertools
import json
import math
from pathlib import Path

import numpy as np
import scipy
from scipy.optimize import linprog

SOURCE = '99e0c02e160d021ceba4b8f3b1ccd2ae992f446cc841587792665398970d1c83'
EXTRA = (0, 250, 1000, 5000)
ROUTES = ('direct', 'sway')
LINES = ('00', '01', '02', '10', '11', '12')
H = np.array([0., .810, .835, .840])  # joint depths, m
HEIGHT = np.array([3.6, 3., 3.])      # centre-to-centre, m
L = HEIGHT - (H[:-1] + H[1:]) / 2
VTOL = 1.e-7  # kN
MTOL = 1.e-7  # kNm


def need(ok, message):
    if not ok:
        raise ValueError(message)


def number(x):
    return type(x) in (int, float) and math.isfinite(x)


# Instead of the six face moments, use X=(V1,V2,V3,B1,B2,B3).
# B and T refer to joint centres. No applied in-span transverse load.
# All unknowns are free, including the neighbouring shears.
V, B = np.eye(6)[:3], np.eye(6)[3:]
P = B - H[:-1, None] / 2 * V
Q = (HEIGHT - H[1:] / 2)[:, None] * V - B
T = HEIGHT[:, None] * V - B
J = T.copy()
J[:2] += B[1:]
A = np.vstack([P, Q, J, -P, -Q, -J])


def solve(m, joint, target):
    rhs = np.tile(np.concatenate((m, m, joint)), 2)
    obj = V[target]
    result = linprog(-obj, A_ub=A, b_ub=rhs, bounds=(None, None), method='highs',
                     options={'dual_feasibility_tolerance': 1e-9,
                              'primal_feasibility_tolerance': 1e-9})
    need(result.success, result.message)
    x = result.x
    # Recover both faces, then recheck in the requested variables.
    p, q = P @ x, Q @ x
    v = (p + q) / L
    b, t = p + v * H[:-1] / 2, q + v * H[1:] / 2
    action = t + np.array([b[1], b[2], 0.])
    residue = max(0., max(abs(p) - m), max(abs(q) - m), max(abs(action) - joint))
    need(residue < MTOL and max(abs(v - x[:3])) < VTOL, 'face equilibrium')
    # Dual multipliers certify an upper bound for this objective.
    dual = -result.ineqlin.marginals
    gap = abs(dual @ rhs - v[target])
    need(min(dual) >= -1.e-11 and max(abs(A.T @ dual - obj)) < 1.e-10, 'dual sign or balance')
    need(gap < VTOL and abs(v[target] + result.fun) < VTOL, 'duality gap')
    return float(v[target]), float(residue), float(gap), p, q, b, t


def self_test():
    # Unconstrained joints recover the two-face column mechanism.
    for k in range(3):
        y, *_ = solve([1., 1., 1.], [100., 100., 100.], k)
        need(abs(y - 2 / L[k]) < 1.e-10, 'free column')
    # With T3 <= J3 and p3 <= 1, V3 <= (1+J3)/(Hstory3-h2/2).
    # At J3=0 the positive optimum needs opposite face signs and exact
    # cancellation at joint 2. Constraining other shears or moments to
    # be positive is not equivalent to this LP.
    for j3 in (0., 1., 2.):
        y, _, _, p, q, b, t = solve([10., 10., 1.], [0., 0., j3], 2)
        expected = min(2 / L[2], (1 + j3) / (HEIGHT[2] - H[2]/2))
        need(abs(y - expected) < 1.e-10, 'roof transfer')
        if not j3:
            need(p[2] > 0 > q[2] and b[2] > 0 > t[1], 'cancellation')


def combined(r, force):
    # Frozen C38 torque (kNm), d (mm), Vc = 0, phi = .75.
    stress = force * 1000 / (800 * r['d'])
    torsion = abs(r['T']) * 1.e6 * 4 / (1.7 * (800 - 2*40 - 22.2)**3)
    return math.hypot(stress, torsion) / (.75 * (2 / 3) * math.sqrt(40))


def read(directory):
    raw, data = (json.loads((directory / name).read_text(encoding='utf-8'))
                 for name in ('raw.json', 'transfer.json'))
    need(raw['source'] == data['source'] == SOURCE, 'C38 source')
    need(raw['schema'] == 'C38' and data['schema'] == 'rc38-joint-actions-v1', 'input version')
    need(len(raw['rows']) == 7200 and len(data['cases']) == 9600, 'case count')
    rows, combos, cases = {}, {}, {}
    for r in raw['rows']:
        i, identifier = r['i'], r['id']
        key = (i, r['axis'], r['route'], identifier)
        need(type(i) is int and key not in rows, ('duplicate or invalid key', key))
        need(all(number(r[f]) for f in ('Pu', 'Mn', 'Mp', 'Ve', 'Vu', 'T', 'L', 'd', 'combined')),
             ('force data', key))
        k = int(identifier[1]) - 1
        need(abs(r['L'] - L[k]) < 1.e-10 and r['d'] > 0 and r['Vu'] >= 0, ('units', key))
        need(min(r['Mn'], r['Mp']) > 0 and abs(r['Mn'] - r['Mp']) < MTOL, ('symmetry', key))
        need(abs(r['Ve'] - max(r['Vu'], (r['Mn'] + r['Mp']) / r['L'])) < VTOL, ('mechanism', key))
        need(abs(combined(r, r['Ve']) - r['combined']) < 1.e-9, ('C38 stress', key))
        case = r['combo'], r['e'], r['Basic']
        need(combos.setdefault(i, case) == case, ('combination mismatch', key))
        rows[key] = r
    need(len(set(combos.values())) == 100 and sum(c[-1] for c in combos.values()) == 18,
         '100 distinct conditions, 18 basic')
    for line in data['cases']:
        ids = line['ids']
        suffix = ids[0][2:]
        e = line['extra']
        key = (line['i'], line['axis'], line['route'], suffix, e)
        need(ids == ['C' + k + suffix for k in '123'], ('storey order', key))
        need(type(line['i']) is int and number(e) and key not in cases, ('duplicate or invalid case', key))
        for field in ('joints', 'limit'):
            a = line[field]
            need(isinstance(a, list) and len(a) == 3 and all(number(x) and x >= 0 for x in a),
                 ('invalid vector', field, key))
        cases[key] = line
    for base in itertools.product(range(100), 'XY', ROUTES, LINES):
        subset = [rows[base[:3] + ('C' + f + base[-1],)] for f in '123']
        first = cases[base + (0,)]
        previous = [-1.] * 3
        for e in EXTRA:
            key = base + (e,)
            item = cases[key]
            item['rows'] = subset
            for k, r in enumerate(subset):
                need(abs(item['joints'][k] - first['joints'][k] - e) < MTOL, ('extra', key, k))
                lim = item['limit'][k]
                need(previous[k] <= lim + VTOL and lim <= 2 * max(r['Mn'], r['Mp']) / L[k] + VTOL,
                     ('limit range', key, k))
                previous[k] = lim
    return cases


def threshold(m, joints, k, row):
    # Minimum common increase z >= 0 to each of the three supplied
    # |T_j+B_{j+1}| bounds. The sign symmetry of the feasible set means
    # that the positive shear objective suffices for |V|. Vu already lies
    # below the stress boundary in every case investigated here.
    tau = abs(row['T']) * 1.e6 * 4 / (1.7 * (800 - 80 - 22.2)**3)
    stress2 = (.75 * 2 / 3 * math.sqrt(40))**2 - tau**2
    vcrit = math.sqrt(stress2) * 800 * row['d'] / 1000
    need(row['Vu'] < vcrit < row['Ve'], 'threshold bracket')
    c = np.eye(7)[-1]
    mask = np.tile([0.] * 6 + [-1.] * 3, 2)
    matrix = np.vstack((np.column_stack((A, mask)), -np.eye(7)[k], -c))
    rhs = np.r_[np.tile(np.concatenate((m, m, joints)), 2), -vcrit, 0.]
    opt = linprog(c, A_ub=matrix, b_ub=rhs, bounds=(None, None), method='highs',
                  options={'dual_feasibility_tolerance': 1e-9,
                           'primal_feasibility_tolerance': 1e-9})
    need(opt.success, opt.message)
    z = float(opt.x[-1])
    mult = -opt.ineqlin.marginals
    residue = matrix @ opt.x - rhs
    gap = float(abs(mult @ rhs + z))
    need(max(residue[:18]) < MTOL and abs(opt.x[k] - vcrit) < VTOL and z > 0,
         'critical equilibrium')
    need(min(mult) >= -1.e-11 and max(abs(matrix.T @ mult + c)) < 1.e-10 and gap < MTOL,
         'critical dual certificate')
    if k == 2:
        # At the roof the remaining restriction is p3 + T3 =
        # (Hstory3-h2/2)*V3. Verify that this bound is attained.
        exact = (HEIGHT[2] - H[2]/2) * vcrit - m[2] - joints[2]
        need(abs(exact - z) < MTOL, 'critical roof check')
    # Independently solve the original six-variable maximization on BOTH
    # sides of the boundary. A ratio of exactly one is not an exceedance.
    step = min(.1, z/2)
    around = []
    for offset in (-step, step):
        v = solve(m, [q + z + offset for q in joints], k)[0]
        around.append(combined(row, max(v, row['Vu'])))
    need(around[0] < 1 < around[1], 'critical crossing')
    return dict(id=row['id'], i=row['i'], axis=row['axis'], combo=row['combo'],
                offset=row['e'], extra_kNm=z, critical_kN=vcrit, step_kNm=step,
                below=around[0], above=around[1], dualGap_kNm=gap)


def examine(cases, full):
    groups = {}
    for key in sorted(cases):
        i, axis, route, suffix, extra = key
        line = cases[key]
        for k, row in enumerate(line['rows']):
            ve = max(line['limit'][k], row['Vu'])
            ratio = combined(row, ve)
            groups.setdefault((extra, route, k), []).append((key, row, ve, ratio))
    reports, thresholds = [], []
    checked = 0
    error = residual = gap = 0.
    for (e, route, k), group in groups.items():
        need(len(group) == 1200, 'group size')
        # The short run checks extrema, change points and representative
        # load states. It never calls untested summary rows independent results.
        ranked = [max(group, key=lambda a: a[3]), max(group, key=lambda a: a[2]),
                  max(group, key=lambda a: a[1]['combined']), min(group, key=lambda a: a[3]),
                  min(group, key=lambda a: abs(a[3] - 1))]
        sample = {a[0] for a in ranked}
        sample.update(a[0] for a in group if a[0][0] in (0, 17, 99))
        tested, crossings = [], []
        for key, r, ve, ratio in group:
            if not full and key not in sample:
                continue
            case = cases[key]
            m = [max(part['Mn'], part['Mp']) for part in case['rows']]
            v, res, dual, *state = solve(m, case['joints'], k)
            diff = abs(v - case['limit'][k])
            need(diff < VTOL, ('LP shear mismatch (kN)', key, r['id'], v, case['limit'][k]))
            actual = max(v, r['Vu'])
            value = combined(r, actual)
            need(abs(value - ratio) < 1.e-9 and (value > 1) == (ratio > 1), ('ratio mismatch', key))
            error, residual, gap = max(error, diff), max(residual, res), max(gap, dual)
            checked += 1
            tested.append((value, actual, key, r, v, state))
            if e == 0 and value < 1 < r['combined']:
                crossings.append(threshold(m, case['joints'], k, r))
        if crossings:
            scores = sorted(crossings, key=lambda x: x['extra_kNm'])
            thresholds.append(dict(route=route, floor=k+1, count=len(scores),
                                   maxGap_kNm=max(t['dualGap_kNm'] for t in scores),
                                   first=scores[0], last=scores[-1]))
        worst, ve, key, row, cap, state = max(tested, key=lambda a: a[0])
        p, q, b, t = state
        reports.append(dict(extra=e, route=route, floor=k+1, tested=len(tested),
                            above=sum(a[0] > 1 for a in tested),
                            basicAbove=sum(a[3]['Basic'] and a[0] > 1 for a in tested),
                            vuGoverns=sum(a[3]['Vu'] > a[4] for a in tested),
                            originalAbove=sum(a[3]['combined'] > 1 for a in tested),
                            maxVe_kN=max(a[1] for a in tested), maxRatio=worst,
                            at=dict(i=key[0], axis=key[1], id=row['id'], combo=row['combo'],
                                    offset=row['e'], original=row['combined'], limit_kN=cap,
                                    Vu_kN=row['Vu'], Ve_kN=ve, J_kNm=cases[key]['joints'],
                                    p_kNm=p.tolist(), q_kNm=q.tolist(),
                                    B_kNm=b.tolist(), T_kNm=t.tolist())))
    if full:
        need(checked == 28800, 'objective count')
        for e, route in itertools.product(EXTRA, ROUTES):
            group = [g for g in reports if g['extra'] == e and g['route'] == route]
            need(sum(g['originalAbove'] for g in group) == 1940, ('C38 benchmark', e, route))
            if not e:
                total = sum(s['count'] for s in thresholds if s['route'] == route)
                need(total + sum(g['above'] for g in group) == 1940, 'threshold sample')
    count = sum(s['count'] for s in thresholds)
    return dict(schema='rc38-transfer-lp-audit-v1', source=SOURCE, scipy=scipy.__version__,
                approved=False, scope='all' if full else 'sample', objectives=checked,
                maxError_kN=error, maxInfeasibility_kNm=residual, maxDualGap_kN=gap,
                results=reports, thresholdLPs=count, crossingLPs=2*count, criticalExtra=thresholds)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('directory', type=Path)
    cli.add_argument('--all', action='store_true', help='check all 28,800 scalar optima')
    args = cli.parse_args()
    self_test()
    print(json.dumps(examine(read(args.directory), args.all), ensure_ascii=True, allow_nan=False))
