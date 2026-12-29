"""C40 conditional joint transfer for direction samples. kN, m, MPa, mm."""
import argparse
from collections import defaultdict
from hashlib import sha256
from itertools import product
import json
from math import inf, sqrt
from pathlib import Path
import runpy

folder = Path(__file__).parent
tr = runpy.run_path(str(folder/'rc39-transfer.py'))
rs = runpy.run_path(str(folder/'rc40-restart.py'))
core, ob = rs['core'], rs['oblique']
need = core['need']
L, H, A, B = (tr[k] for k in ('L', 'HEIGHT', 'BOT', 'TOP'))
C40 = '9f183995cbc2ce33cf3c03c8f401542943d275c6828debf73197ed40bc57cd87'


def samples(rows):
    # For each projection, retain the larger 500 MPa moment and the
    # smaller depth at either strength. Use both end values separately.
    out = defaultdict(dict)
    steel = [(x, a) for x, _, a in ob['XY'] if x > 100]
    depth = sum(x*a for x, a in steel)/sum(a for x, a in steel)-13
    tr['near'](depth, 535.2782401529757)
    count = additional = 0
    for key, row in rows.items():
        other = key[:-1]+('Y' if key[-1] == 'X' else 'X',)
        for j, (mx, my) in enumerate(zip(row['endMom'], rows[other]['endMom'], strict=True)):
            x, y = abs(mx), abs(my)
            need(x != y, 'ambiguous direction')
            for name in ('fixed', 'scaled'):
                if name == 'scaled' and y > x:
                    continue
                loads = (y, 0.) if name == 'fixed' else (0., y/x)
                results = []
                for bars, fy in product(rs['layouts'].values(), (400, 500)):
                    seen = []
                    for offset in (0, 5, -5):
                        root = rs['solve'](bars, row['Pu'], fy, *loads, offset)
                        need(root is not None, 'equilibrium')
                        c, k, m, d, t, err = root
                        count += 1
                        if any(abs(c-C) < 1e-6 and abs(k-K) < 1e-8 for C, K in seen):
                            continue
                        additional += bool(seen)
                        seen.append((c, k))
                        results.append((offset, fy, m, d, t))
                for suffix in ('', 'Restart'):
                    q = [r for r in results if suffix or not r[0]]
                    m = max(r[2] for r in q if r[1] == 500)
                    dest = out[name+suffix]
                    dest[key, j] = m, min(r[3] for r in q)-13
                    if name == 'scaled':
                        dest[other, j] = m*y/x, min(r[4] for r in q)-13
            limit = ob['PLASTIC']+row['Pu']*(450-ob['Z'])/1000
            out['principal'][key, j] = limit, depth
    for k, (_, d) in out['scaledRestart'].items():
        out['independentCap'][k] = out['principal'][k][0], d
    need(count == 259200 and additional == 6090, 'roots')
    return out


def bounds(pair, J):
    # Bottom centre moment lies in four intervals. Each has centre
    # x*V and radius y. Check all six pairwise intersections. Propagate
    # feasible centre ranges from the base and roof independently.
    p, q = zip(*pair)
    low, high = [inf]*3, [inf, inf, J[2]]

    def limit(i, bottom, top):
        x = (0., A[i], L[i]+A[i], H[i])
        y = (bottom, p[i], q[i], top)
        return min((y[k]+y[j])/(x[k]-x[j]) for k in range(1, 4)
                   for j in range(k) if x[k] > x[j])

    for i in (0, 1):
        v = limit(i, low[i], inf)
        low[i+1] = J[i]+min(H[i]*v+low[i], (L[i]+B[i])*v+p[i], B[i]*v+q[i])
    for i in (2, 1):
        v = limit(i, inf, high[i])
        high[i-1] = J[i-1]+min(H[i]*v+high[i], (L[i]+A[i])*v+q[i], A[i]*v+p[i])
    ans = [limit(i, low[i], high[i]) for i in range(3)]
    for a, b in zip(ans, tr['upper'](pair, J)):
        tr['near'](a, b)
    return ans


def check(raw, caps):
    data, book = (json.loads(p.read_bytes()) for p in (raw, caps))
    need(book['source'] == C40 and book['raw'] == sha256(raw.read_bytes()).hexdigest(), 'input')
    rows = {(r['route'], r['i'], r['id'], r['axis']): r for r in core['read_rows'](raw)}
    acts = {(r['route'], r['i'], r['id']): r for r in data['beamActions']}
    beams = defaultdict(list)
    for b in book['beams']:
        need(0 < b['nominal'] < max(b['caps']), 'beam moment')
        # Adapter for the C39 joint equilibrium routine. It only reads
        # the maximum of the two face capacities, not their sign order.
        b['sec'] = {k: {'probable': m} for k, m in zip(('negative', 'positive'), b['caps'], strict=True)}
        for node in b['nodes']:
            beams[node].append(b)
    need(len(acts) == 4200 and len(beams) == 18 and len(book['beams']) == 21, 'beams')
    values = samples(rows)
    out = {name: dict(rows=0, before=[0]*3, after=[0]*3, peak=0., prior=0., roofPeak=0.,
                      unchanged=0, afterX=0, roofReserve=None, quake=0, quakeOnly=0) for name in values}
    for method, idx, arm, axis in product(tr['ROUTES'], range(100), tr['ARMS'], 'XY'):
        line = [(method, idx, 'C'+k+arm, axis) for k in '123']
        J = [tr['joint'](rows[k], beams, acts) for k in line]
        for name, rec in values.items():
            z = out[name]
            pair = [(rec[k, 0][0], rec[k, 1][0]) for k in line]
            V = bounds(pair, J)
            for i, k in enumerate(line):
                r, pitch = rows[k], (97, 75, 75)[i]
                d = min(rec[k, 0][1], rec[k, 1][1])
                hoop = (590000, 3200, 590, pitch)
                pre, post = [core['resistance'](m/2, r['Pu'], r, d, hoop)
                             for m in (sum(pair[i]), V[i]*L[i])]
                a, b = pre['ratio'], post['ratio']
                need(0 < b <= a+1e-8 and post['Ve']+1e-8 >= r['Vu'], 'bound')
                z['rows'] += 1
                z['quake'] += b > 1 and r['earthquake']
                z['quakeOnly'] += (b if r['earthquake'] else a) > 1
                z['before'][i] += a > 1
                z['after'][i] += b > 1
                z['afterX'] += b > 1 and axis == 'X'
                z['unchanged'] += b > 1 and abs(pre['Ve']-post['Ve']) < 1e-7
                z['prior'] = max(z['prior'], a)
                if i == 2:
                    z['roofPeak'] = max(z['roofPeak'], b)
                    if a > 1:
                        t = r['T']*1e6
                        tau = t*3200/(1.7*590000**2)
                        av = 590-pitch*t/(375*.85*590000)
                        cap = min(.9*d*sqrt(10-tau*tau), .375*av*d/pitch, .75*6.72*.9*d)
                        reserve = (L[i]+B[i])*cap-pair[i][0]-J[i]
                        z['roofReserve'] = min(inf if z['roofReserve'] is None else z['roofReserve'], reserve)
                if b > z['peak']:
                    z.update(peak=b, critical=k, combo=r['combo'], offset=r['e'], d=d,
                             moment=pair[i], joints=J, Vu=r['Vu'], Ve=post['Ve'])
    for name, orig, n, eq in [('principal', 0, 0, 0), ('fixed', 300, 0, 0), ('fixedRestart', 300, 0, 0),
                              ('scaled', 730, 346, 594), ('scaledRestart', 734, 350, 598)]:
        z = out[name]
        need(z['rows'] == 7200 and sum(z['before']) == orig and z['after'] == [0, n, 0], name)
        need(z['unchanged'] == z['afterX'] == n and z['quakeOnly'] == eq, name)
    need(out['independentCap']['after'] == [1344, 2008, 0], 'independent cap')
    return dict(source=C40, checks=out, allRootsCertified=False, transferRuleConfirmed=False,
                designTransferAllowed=False, sourceRowsReclassified=0)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('raw', type=Path)
    ap.add_argument('caps', type=Path)
    args = ap.parse_args()
    print(json.dumps(check(args.raw, args.caps), allow_nan=False, indent=2))
