"""C40 optional check of equilibrium branch sensitivity. Python 3.11+."""
import argparse
import json
import math
import runpy
from pathlib import Path

# Run beside rc40-oblique.py and rc40-robust.py.
oblique = runpy.run_path(str(Path(__file__).with_name('rc40-oblique.py')))
core = oblique['core']
need = core['need']
section = oblique['section']
recheck = oblique['recheck']
layouts = {s: [(x, s*y, A) for x, y, A in oblique['XY']] for s in (-1, 1)}


def solve(bars, P, fy, Y, ratio, offset):
    k = Y/2900+ratio*(.42+.58*ratio)
    init = 104+.028*(P-43)+(fy-400)*.19
    C = init+k*525 if k < .1 else math.sqrt(2*900*.8*init*k)/.8
    C += offset
    for _ in range(22):
        p, y, m, pc, pk, yc, yk, mc, mk, d, dt = section(bars, fy, C, k)
        y -= ratio*m
        yc -= ratio*mc
        yk -= ratio*mk
        if abs(p-P) < 1e-7 and abs(y-Y) < 1e-7:
            error = recheck(bars, fy, C, k, P, m, Y+ratio*m)
            return C, k, m, d, dt, error
        det = pc*yk-pk*yc
        need(abs(det) > 1e-6, 'singular step')
        C += ((P-p)*yk-(Y-y)*pk)/det
        k += (pc*(Y-y)-yc*(P-p))/det
    return None


def run(rows, detail=None):
    lookup = {(r['id'], r['route'], r['i'], r['axis']): r for r in rows}
    records = {'fixed': {}, 'scaled': {}}
    cases = failures = extras = changed = 0
    delta = residual = 0.
    for key, r in lookup.items():
        opposite = key[:-1]+('Y' if r['axis'] == 'X' else 'X',)
        for j, (mx, my) in enumerate(zip(r['endMom'], lookup[opposite]['endMom'], strict=True)):
            x, y = abs(mx), abs(my)
            for label, rec in records.items():
                if label == 'scaled' and y > x:
                    continue
                actions = (y, 0.) if label == 'fixed' else (0., y/x)
                m, d, dt = 0., 900., 900.
                for fy in (400, 500):
                    for bars in layouts.values():
                        cases += 1
                        seen = []
                        for offset in (0, 5, -5):
                            root = solve(bars, r['Pu'], fy, *actions, offset)
                            if root is None:
                                need(offset != 0, 'primary failed')
                                failures += 1
                                continue
                            C, k, M, D, T, err = root
                            residual = max(residual, err)
                            if any(abs(C-v[0]) < 1e-6 and abs(k-v[1]) < 1e-8 for v in seen):
                                continue
                            if seen:
                                extras += 1
                                changed += abs(D-seen[0][3]) > 1e-6
                                delta = max(delta, abs(M-seen[0][2]))
                            seen.append(root)
                            if fy == 500:
                                m = max(m, M)
                            d = min(d, D)
                            dt = min(dt, T)
                rec[key, j] = (m, d)
                if label == 'scaled':
                    rec[opposite, j] = (m*y/x, dt)
    checks = {}
    for name, rec in records.items():
        out = {}
        for key, r in lookup.items():
            m0, d0 = rec[key, 0]
            m1, d1 = rec[key, 1]
            pitch = 97 if r['id'][1] == '1' else 75
            for err in (0, 1, 2, 13):
                v = core['resistance']((m0+m1)/2, r['Pu'], r, min(d0, d1)-err,
                                       (590000, 3200, 590, pitch))
                if err == 13 and detail is not None:
                    detail.append(dict(mode=name, id=key[0], method=key[1], i=key[2], axis=key[3],
                                       M0=m0, M1=m1, d0=d0, d1=d1, d=min(d0, d1)-err,
                                       P=r['Pu'], L=r['L'], T=r['T'], Vu=r['Vu'], s=pitch,
                                       Ve=v['Ve'], ratio=v['ratio']))
                item = out.setdefault(err, dict(rows=0, over=0, floors=[0, 0, 0],
                                                stress=0, flow=0, peak=0.))
                item['rows'] += 1
                item['over'] += v['ratio'] > 1
                item['floors'][int(r['id'][1])-1] += v['ratio'] > 1
                item['stress'] += v['stress'] > 1
                item['flow'] += v['flow'] > 1
                if v['ratio'] > item['peak']:
                    item.update(peak=v['ratio'], critical=key)
        checks[name] = out
    need(cases == 86400 and extras == 6090 and changed == 24 and failures == 0, 'coverage')
    need(checks['fixed'][13]['over'] == 300, 'fixed regression')
    need(checks['scaled'][13]['over'] == 734, 'direction regression')
    return dict(source=core['C39'], cases=cases, attempts=3*cases, failures=failures,
                extraRoots=extras, changedDepth=changed, maxDeltaKNm=delta,
                worstIntegrationResidual=residual, checks=checks,
                allRootsCertified=False, designTransferAllowed=False, fabricationApproved=False)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('raw')
    parser.add_argument('--detail', type=Path)
    args = parser.parse_args()
    data = [] if args.detail else None
    result = run(core['read_rows'](args.raw), data)
    if args.detail:
        with args.detail.open('x', encoding='utf-8') as dest:
            json.dump(dict(summary=result, rows=data), dest, separators=(',', ':'), allow_nan=False)
    print(json.dumps(result, separators=(',', ':'), allow_nan=False))
