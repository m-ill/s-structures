"""C40: replay two layout alternatives against the fixed C39 actions.

Run from the repository root, Python 3.11+, standard library only:
python -I -B -S tools/elastic/rc40-alternatives.py tmp/c40-actions/raw.json
This is a diagnostic comparison. No design or production state is changed.
"""
import argparse
import json
import math
import runpy
from pathlib import Path

solver = runpy.run_path('tools/elastic/rc40-restart.py')
core = solver['core']
need = core['need']
BASE = (350, 350, 173, 253, 253)
TIGHT = (353.64, 350.65, 173, 253, 253)


def point(a, m, b=173, c=253, c22=253):
    return dict(a=a, m=m, b=b, c=c, b22=b, c22=c22)


def screen(rows):
    # Cheap necessary checks. One controlling C40 row screens the 2-D
    # exterior grid. Only replay() does the complete 7200-row audit.
    r = next(t for t in rows if (t['id'], t['i'], t['route'], t['axis']) == ('C211', 81, 'sway', 'X'))
    low = min(t['Pu'] for t in rows)

    def test(a, m):
        layer = core['layout'](a, m, 253, 173)
        d = sum(A*x for x, A in layer[3:])/6380.1
        z = 450-max(a, m)+5/9
        moment = core['plastic'](core['group'](layer), z)+r['Pu']*(450-z)/1000
        v = core['resistance'](moment, r['Pu'], r, d-13, (590000, 3200, 590, 75))
        p = max(core['tension_boundary'](layer, f, 2) for f in (400, 500))
        radius = 22.25+(400-a-22.25)/(1-math.cos(math.radians(110)))
        if (v['ratio'] <= 1 and 4*(d+13) <= 2250 and p < low and
                400-m-20.65-2 >= 80/3 and radius >= 2.5*15.9):
            return (v['ratio'], d, p)

    reference = test(350, 350)
    eligible, preserved = [], []
    for i in range(-24, 25):
        for j in range(-24, 25):
            a, m = 350+i/4, 350+j/4
            val = test(a, m)
            if val is None:
                continue
            eligible.append([a, m])
            if all(x <= y+1e-9 for x, y in zip(val, reference)):
                preserved.append([a, m])
    need(len(eligible) == 32 and preserved == [[350, 350]], 'grid')
    return dict(trials=2401, eligible=eligible, preserved=preserved)


def replay(rows, params):
    facts = core['audit'](rows, **params)
    xy = core['positions'](**params)
    bars = [[(450+x, s*y, core['AREA'][dia]) for x, y, dia in xy] for s in (-1, 1)]
    lookup = {(r['id'], r['route'], r['i'], r['axis']): r for r in rows}
    samples, ends, error = 0, {}, 0.
    for key, r in lookup.items():
        other = key[:-1]+('Y' if key[-1] == 'X' else 'X',)
        for j, (x, y) in enumerate(zip(r['endMom'], lookup[other]['endMom'], strict=True)):
            if abs(x) < abs(y):
                continue
            need(abs(x) > abs(y), 'ambiguous axis')
            ratio = abs(y/x)
            m, d, dt = 0., 900., 900.
            for fy in (400, 500):
                for layout in bars:
                    seen = []
                    for offset in (0, 5, -5):
                        root = solver['solve'](layout, r['Pu'], fy, 0, ratio, offset)
                        need(root, 'unresolved equilibrium')
                        C, k, M, D, D2, err = root
                        samples += 1
                        error = max(error, err)
                        if any(abs(C-v[0]) < 1e-6 and abs(k-v[1]) < 1e-8 for v in seen):
                            continue
                        seen.append(root)
                        if fy == 500:
                            m = max(m, M)
                        d = min(d, D)
                        dt = min(dt, D2)
            ends[key, j] = m, d
            ends[other, j] = m*ratio, dt

    floors, peak, stress = [0, 0, 0], 0., 0
    for key, r in lookup.items():
        m0, d0 = ends[key, 0]
        m1, d1 = ends[key, 1]
        f = int(r['id'][1])-1
        v = core['resistance']((m0+m1)/2, r['Pu'], r, min(d0, d1)-13,
                               (590000, 3200, 590, 97 if f == 0 else 75))
        floors[f] += v['ratio'] > 1
        stress += v['stress'] > 1
        peak = max(peak, v['ratio'])
    need(samples == 86400 and len(ends) == 14400, 'sample count')
    return dict(layout=params, area=facts['area'], principal=facts['checks']['candidate']['ratio'],
                dReserve=facts['dReserve'], fourD=facts['fourDReserve'],
                guardKN=facts['axialKN'][0]-facts['fy400Guard'], gap=facts['minCompressionGap'],
                centerReserve=400-params['m']-20.65-2-80/3, scaledRows=7200,
                attempts=samples, residual=error, floorOver=floors,
                over=sum(floors), stressOver=stress, ratio=peak)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('raw')
    parser.add_argument('--extra', action='store_true', help='also replay two shoulder variants')
    args = parser.parse_args()
    rows = core['read_rows'](args.raw)
    grid = screen(rows)
    cases = [BASE, TIGHT]
    if args.extra:
        cases.extend([(350, 350, 175, 255, 254), (353, 350.5, 172, 252, 253)])
    out = [replay(rows, point(*t)) for t in cases]
    for q, n in zip(out, (734, 652, 734, 664)):
        need(q['over'] == q['stressOver'] == n, 'direction replay')
    print(json.dumps(dict(source=core['C39'], grid=grid, layouts=out, allRootsCertified=False,
                          adopted=False, designTransferAllowed=False, fabricationApproved=False),
                     separators=(',', ':'), allow_nan=False))
