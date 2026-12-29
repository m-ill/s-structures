"""C40. Fixed transverse action and moment-direction sensitivity.

Use python -I -B -S tools/elastic/rc40-oblique.py <C39-raw.json>.
Sample equilibria only. Neither loading convention is a code ruling.
"""
import argparse
import json
import math
import runpy
from pathlib import Path

core = runpy.run_path(str(Path(__file__).with_name('rc40-robust.py')))
need = core['need']
XY = [(450+x, y, core['AREA'][d]) for x, y, d in core['positions'](350, 350, 253, 173)]
Z = 100+5/9
PLASTIC = core['plastic'](core['group'](core['layout'](350, 350, 253, 173)), Z)


def section(bars, fy, C, k):
    # w=x+450|k|-ky. Neutral w=C. Concrete block w<=0.8C.
    # P in kN, major M and transverse Y in kN m. Differentiate the
    # active concrete polygon and elastic bars for each Newton step.
    u, s = abs(k), 1 if k >= 0 else -1
    a = .8*C
    need(0 < a < 900, 'stress block outside trial')
    if 900*u <= a:
        h = a-450*u
        P = 30.6*h
        pc, pk = 24.48, -13770*s
        M = .0306*(h*(450-.5*h)-33750*k*k)
        mc, mk = pc*(450-h)/1000, pk*(450-h)/1000-2065.5*k
        Y, yc, yk = 2065.5*k, 0., 2065.5
    else:
        P = .017*a*a/u
        pc, pk = 2*P/C, -P/k
        M = P*(450-a/3)/1000
        Y = P*(450*s-a/(3*k))/1000
        mc, mk = pc*(450-.5*a)/1000, -M/k
        yc, yk = pc*(450*s-.5*a/k)/1000, -Y/k+P*a/(3000*k*k)
    area, dx, dy = 0., 0., 0.
    for x, y, A in bars:
        t = 450*s-y
        w = x+k*t
        f = 660*(w/C-1)
        if -400 < f < fy:
            fc, fk = -.66*A*w/(C*C), .66*A*t/C
            pc -= fc
            pk -= fk
            mc += fc*(x-450)/1000
            mk += fk*(x-450)/1000
            yc -= fc*y/1000
            yk -= fk*y/1000
        force = A*(min(fy, max(-400, f))+(34 if w <= a else 0))/1000
        P -= force
        M += force*(x-450)/1000
        Y -= force*y/1000
        if w > C:
            area += A
            dx += A*x
            dy += A*(450-y)
    return P, Y, M, pc, pk, yc, yk, mc, mk, dx/area, dy/area


def recheck(bars, fy, C, k, P, M, transverse):
    # Integrate the block directly. Simpson is exact for the three
    # polynomials (degree <=2) over the nonempty strip.
    s = 1 if k >= 0 else -1
    span = min(900, .8*C/abs(k)) if k else 900
    p, m, ysum = 0., 0., 0.
    for t, weight in ((0, 1), (span/2, 4), (span, 1)):
        h = .8*C-abs(k)*t
        f = .034*h*span*weight/6
        p += f
        m += f*(450-h/2)/1000
        ysum += f*s*(450-t)/1000
    for x, y, A in bars:
        w = x+450*abs(k)-k*y
        f = A*(core['fs'](w, C, fy)+(34 if w <= .8*C else 0))/1000
        p -= f
        m += f*(x-450)/1000
        ysum -= f*y/1000
    residual = max(abs(p-P), abs(m-M), abs(ysum-transverse))
    need(residual < 2e-7, 'integration residual')
    return residual


def equilibrium(bars, P, fy, Y, ratio):
    # Solve P(c,k)=P and Y(c,k)=Y+ratio*M(c,k).
    k = Y/2900+ratio*(.42+.58*ratio)
    init = 104+.028*(P-43)+(fy-400)*.19
    C = init+k*525 if k < .1 else math.sqrt(2*900*.8*init*k)/.8
    for _ in range(22):
        p, y, m, pc, pk, yc, yk, mc, mk, d, dt = section(bars, fy, C, k)
        y -= ratio*m
        yc -= ratio*mc
        yk -= ratio*mk
        if abs(p-P) < 1e-7 and abs(y-Y) < 1e-7:
            err = recheck(bars, fy, C, k, P, m, Y+ratio*m)
            need(0 < m <= PLASTIC+P*(450-Z)/1000, 'moment bound')
            return m, d, dt, err
        det = pc*yk-pk*yc
        need(abs(det) > 1e-6, 'singular step')
        C += ((P-p)*yk-(Y-y)*pk)/det
        k += (pc*(Y-y)-yc*(P-p))/det
    raise ValueError('unresolved equilibrium')


def check(rows):
    lookup = {(r['id'], r['route'], r['i'], r['axis']): r for r in rows}
    layouts = {(s, a): [(x+a, s*y+a, A) for x, y, A in XY] for s in (-1, 1) for a in (0, 1, 2)}
    results, fixed, radial = {}, {}, {}
    solved, residual = 0, 0.

    def probe(P, transverse, ratio=0., shift=0):
        nonlocal solved, residual
        # Both handednesses are tested. Each value is an envelope of
        # calculated samples, not an interval over all possible roots.
        observ = {}
        for s in (-1, 1):
            a, b = (equilibrium(layouts[s, shift], P, f, transverse, ratio) for f in (400, 500))
            solved += 2
            residual = max(residual, a[3], b[3])
            observ[s] = (b[0], min(a[1], b[1]), b[1], min(a[2], b[2]), b[2])
        return observ

    def add(label, r, j, m, d, shift=0):
        f = int(r['id'][1])-1
        pitch = (97, 75, 75)[f]
        hoop = 590000, 3200, 590, pitch
        rec = results.setdefault(label, dict(rows=0, lower=0, minD=900., tests={}))
        rec['rows'] += 1
        rec['lower'] += d-shift < 548.27
        rec['minD'] = min(rec['minD'], d)
        # For moved samples actual uses the shifted centroid. All other
        # tolerances are TOTAL measured from the nominal classified set.
        for name, tol in (('actual', -shift), ('minus1', 1), ('minus2', 2), ('minus13', 13)):
            val = core['resistance'](m, r['Pu'], r, d-shift-tol, hoop)
            q = rec['tests'].setdefault(name, dict(over=0, floorOver=[0]*3, peak=0.,
                                                   sCap=[300.]*3, dMargin=900., stress=0, flow=0))
            q['over'] += val['ratio'] > 1
            q['stress'] += val['stress'] > 1
            q['flow'] += val['flow'] > 1
            q['floorOver'][f] += val['ratio'] > 1
            q['sCap'][f] = min(q['sCap'][f], val['sMax'])
            q['dMargin'] = min(q['dMargin'], d-shift-tol-val['dReq'])
            if val['ratio'] > q['peak']:
                q.update(peak=val['ratio'], critical=[r['id'], r['i'], r['route'], r['axis'], j])

    for key, r in lookup.items():
        opposite = lookup[key[:-1]+('Y' if key[-1] == 'X' else 'X',)]
        P = r['Pu']
        upper = PLASTIC+P*(450-Z)/1000
        fixed[key] = []
        for j, (mx, my) in enumerate(zip(r['endMom'], opposite['endMom'], strict=True)):
            x, y = abs(mx), abs(my)
            need(x != y and math.isfinite(x+y), 'major axis')
            direction = (1 if mx*my >= 0 else -1)*(1 if r['axis'] == 'X' else -1)
            a = probe(P, y)
            fixed[key].append((a, direction))
            if y > x:
                continue
            d = min(v[1] for v in a.values())
            add('majorFixed', r, j, max(v[0] for v in a.values()), d)
            add('majorFixedBound', r, j, upper, d)
            for shift in (1, 2):
                v = probe(P, y, shift=shift).values()
                add('majorMove'+str(shift), r, j, max(w[0] for w in v), min(w[1] for w in v), shift)
            b = probe(P, 0, y/x)
            radial[key[:-1]+(j,)] = (b, direction, key[-1], y/x)
            d = min(v[1] for v in b.values())
            add('majorScaled', r, j, max(v[0] for v in b.values()), d)
            add('majorScaledBound', r, j, upper, d)

    need(len(radial) == 7200 and solved == 144000, 'coverage')
    for key, r in lookup.items():
        upper = PLASTIC+r['Pu']*(450-Z)/1000
        for mode in ('fixed', 'scaled'):
            samples = []
            for j in (0, 1):
                if mode == 'fixed':
                    obs, sign = fixed[key][j]
                else:
                    obs, sign, axis, fraction = radial[key[:-1]+(j,)]
                    if key[-1] != axis:
                        obs = {s: (v[0]*fraction, v[3], v[4]) for s, v in obs.items()}
                samples.append({s: obs[s*sign] for s in (-1, 1)})
            # Double curvature envelope. Sum both end magnitudes.
            # resistance() multiplies the mean by two.
            m = sum(max(v[0] for v in end.values()) for end in samples)/2
            d = min(v[1] for end in samples for v in end.values())
            d500 = min(v[2] for end in samples for v in end.values())
            add(mode, r, -1, m, d)
            add(mode+'500', r, -1, m, d500)
            if mode == 'fixed':
                add('fixedBound', r, -1, upper, d)
            for s, label in ((1, 'A'), (-1, 'B')):
                pair = [end[s] for end in samples]
                add(mode+label, r, -1, sum(v[0] for v in pair)/2, min(v[1] for v in pair))
                add(mode+'500'+label, r, -1, sum(v[0] for v in pair)/2, min(v[2] for v in pair))
    need(all(v['rows'] == 7200 for v in results.values()), 'rows')
    expected = {'majorFixed': [0, 0, 0, 0], 'majorMove1': [0, 0, 0, 0],
                'majorMove2': [0, 0, 96, 128], 'fixed': [0, 0, 48, 300],
                'fixed500': [0, 0, 0, 0], 'scaled': [62, 94, 114, 730],
                'scaled500': [20, 20, 20, 388]}
    for k, counts in expected.items():
        need([v['over'] for v in results[k]['tests'].values()] == counts, k)
    return dict(source=core['C39'], equilibria=solved, integrationResidual=residual,
                checks=results, codeInterpretationConfirmed=False, allRootsCertified=False,
                designTransferAllowed=False, fabricationApproved=False)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('raw')
    data = check(core['read_rows'](ap.parse_args().raw))
    print(json.dumps(data, separators=(',', ':'), allow_nan=False))
