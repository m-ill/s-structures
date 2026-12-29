"""Independent RC39 sectional and capacity-shear audit, mm / N / MPa.

Usage: python -I -B -S tools/elastic/rc39-robust.py <native dir> <raw.json>
Reads actions, not FE matrices. No extra packages or model writes.
"""
import json
import math
import sys
from collections import Counter
from functools import lru_cache
from pathlib import Path


def require(ok, detail):
    if not ok:
        raise ValueError(detail)


def eq(x, y, tol=1e-6):
    require(math.isfinite(x) and abs(x-y) <= tol, (x, y, tol))


def read(path):
    def invalid(x):
        raise ValueError(x)
    return json.loads(Path(path).read_text(encoding='utf-8'), parse_constant=invalid)


def keyed(data, key='id'):
    out = {r[key]: r for r in data}
    require(len(out) == len(data), 'duplicate '+key)
    return out


def stress(x, c, fy=500):
    return min(fy, max(-400, 660*(x/c-1)))


@lru_cache(None)
def intervals(B, H, bars, fy):
    # Continuous pieces are separated by steel yield, zero strain and
    # displaced-concrete boundaries. Within one piece P = k*c + f - g/c.
    marks = {0., H}
    for x, _ in bars:
        for y in (x*660/(660+fy), x, x/.8, x*660/260):
            if 0 < y < H:
                marks.add(y)
    cuts = sorted(marks)
    out = []
    for lo, hi in zip(cuts, cuts[1:]):
        c = (lo+hi)/2
        f = g = 0.
        for x, area in bars:
            fs = stress(x, c, fy)
            if x < .8*c:
                f -= 34*area
            if -400 < fs < fy:
                f += 660*area
                g += 660*x*area
            else:
                f -= fs*area
        out.append((lo, hi, f, g))
    return out


@lru_cache(None)
def solve(B, H, bars, P, fy=500):
    # This independent quadratic solve keeps the steel displacement.
    # A discontinuous block can admit several roots. Reject ambiguity.
    k = 27.2*B
    solutions = []
    for lo, hi, f, g in intervals(B, H, bars, fy):
        s = P-f
        root = math.sqrt(s*s+4*k*g)
        c = (s+root)/(2*k) if s >= 0 else 2*g/(root-s)
        if not lo < c <= hi:
            continue
        a = .8*c
        axial = 34*B*a
        moment = axial*(H/2-a/2)
        q = t = 0.
        for x, area in bars:
            force = area*(stress(x, c, fy)+(34 if x <= a else 0))
            axial -= force
            moment += force*(x-H/2)
            if x > c:
                q += x*area
                t += area
        if abs(axial-P) < 1e-5:
            solutions.append((moment, q/t, c))
    require(len(solutions) == 1, ('neutral depth', B, H, P, solutions))
    return solutions[0]


@lru_cache(None)
def guard(B, bars, r, all_outer=False):
    # At the first tensile crossing one outer bar has zero stress.
    # Removing the smallest area leaves the largest compression term.
    x0, smallest = bars[0]
    rest = [(x, A) for x, A in bars if x > x0]
    outer = [A for x, A in bars if x == x0]
    require(min(rest)[0] > x0+r and x0 > 5, 'row separation')
    c = x0+5
    edge = 0 if all_outer else sum(outer)-smallest
    derivative = 27.2*B-660*r*edge/(x0-5)**2
    require(derivative > 0, ('monotonicity', derivative))
    P = 27.2*B*c-edge*stress(c-r, c)
    P -= sum(A*stress(x+5-r, c) for x, A in rest)
    d = sum(x*A for x, A in rest)/sum(A for _, A in rest)
    return P, d-13, derivative


def moment_limit(B, H, bars, P):
    z = bars[0][0]+5/9
    steel = sum(A*max(400*(z-x+5), 500*(x+5-z)) for x, A in bars)
    return 17*B*z*z+P*(H/2-z)+steel


def section(depths, h, sign):
    return tuple(sorted((round(h/2+sign*1000*x, 8), round(area*1e6, 8))
                        for x, area in depths))


def shift(bars, dx):
    return tuple((x+dx, area) for x, area in bars)


def column_hoop():
    # Independently integrate one octant of the nominal rounded outline.
    d, edge, side = 15.9, 326.6, 396.8
    theta = math.radians(127)
    contact = (d+28.6)/2
    R = (side-edge-contact*math.cos(theta))/(1-math.cos(theta))
    x = edge-(R-contact)*math.sin(theta)
    y = side-R
    q = (x+y+math.sqrt(2*R*R-(x-y)**2))/2
    angle = math.atan2(q-x, q-y)
    # Green's theorem: integral of y dx - x dy along the clockwise arc.
    area = 4*(x*side+y*(q-x)-x*(q-side)+R*R*angle)
    perimeter = 8*(x+R*angle)
    radii = [(side-edge-20.65*math.sin(math.radians(t)))/(1-math.sin(math.radians(t)))
             for t in (.22, 13.94)]
    c1, c2 = [edge-(r-20.65)*math.cos(math.radians(t)) for r, t in zip(radii, (.22, 13.94))]
    dx, dy = 2*side-sum(radii), c2-c1
    diff = radii[1]-radii[0]
    length = math.sqrt(dx*dx+dy*dy-diff*diff)
    angle = math.atan2(dy, dx)+math.atan2(diff, length)+math.atan2(2, length-2)
    return area, perimeter, 397.2*(math.cos(math.atan2(1, x-1))**2+math.cos(angle)**2), 397.2, 100, 100


def beam_hoop(bars, pitch, first_x):
    # Tangency with the D16 side and the D13 corner. The S-shaped return
    # on BX1 moves 3.2 laterally and 11 axially. Credit the narrower
    # projected loop for area and over-bound the perimeter separately.
    R = 3.5*9.53
    side = (58.5 if first_x else 60)+(9.53+15.9)/2
    extra = 3.2 if first_x else 0
    corner = side+extra
    horizontal = R-(9.53+15.9)/2-extra
    u = R-math.sqrt((R-(9.53+12.7)/2)**2-horizontal**2)
    h = bars[-1][0]-bars[0][0]+2*u
    area = 2*side*h-(4-math.pi)*R*R
    perimeter = 2*(2*corner+h)-(8-2*math.pi)*R+8*extra+(11 if first_x else 0)
    if first_x:
        eq(area, 83792.0003383)
        eq(perimeter, 1467.01216777)
        eq(695/2-h/2-9.53/2-5, 40.23086954)
        eq(250/2-corner-9.53/2-5, 40.82)
    return area, perimeter, 142.66, 142.66, pitch+10, pitch+21


def beam_layout(name, bars):
    first = name[2] == '1'
    x = name[1] == 'X'
    dz = 58.5 if x and first else 60
    outer, inner = ((277.95, 145.35) if first else (279.35, 145.95)) if x else (
        (265.25, 129.45) if first else (266.65, 130.05))
    rows = (-outer, -inner, -7.95 if x else 7.95, inner, outer)
    expected = {(y, z, 'D13' if abs(y) == outer else 'D16') for y in rows for z in (-dz, dz)}
    actual = {(round(v['y']*1000, 7), round(v['z']*1000, 7), v['designation']) for v in bars}
    require(actual == expected, (name, 'beam grid'))


def resistance(B, d, V, T, hoop):
    a, p, Av, closed, s, st = hoop
    area, perimeter = a-5*p, p+10*math.pi
    tau = abs(T)*perimeter/(1.7*area*area)
    limit = math.hypot(V/(B*d), tau)/(.75*2*math.sqrt(40)/3)
    req = V*s/(.75*500*d)
    at2 = abs(T)*st/(.75*500*.85*area)
    require(0 <= at2 < closed <= Av and area > 0, 'torsion reservation')
    max_vs = .2*(1-40/250)*40*B*d
    strength = V/(.75*min((Av-at2)*500*d/s, max_vs))
    min_av = max(.35, math.sqrt(40)/16)*B*s/500
    pitch_limit = min(d/4, 300)
    # Use the two unstepped vertical legs for shear. Also check the
    # largest interval anywhere on the closed hoop against the limit.
    shear = max(V/(.75*min(Av*500*d/s, max_vs)), min_av/Av, st/pitch_limit)
    return dict(stress=limit, flow=(req+at2)/Av, pair=at2/closed, residual=strength,
                closedOnly=(req+at2)/closed, spacing=st/pitch_limit,
                verticalSpacing=s/pitch_limit, minimum=min_av/Av, shear=shear,
                ratio=max(shear, limit, (req+at2)/Av, at2/closed, strength))


def torsion_ratio(B, H, P, torque):
    # Solid nonprestressed rectangle. Here P>0 means compression.
    root = math.sqrt(40)
    area = B*H
    threshold = .75*root/12*area**2/(2*(B+H))*math.sqrt(1+3*P/(area*root))
    return abs(torque)/threshold


def gravity(factors, combo, loads):
    # The extra strength combinations encode D/L/S factors in their names.
    f = factors.get(combo)
    if f is None:
        f = {t[0]: float(t[1:] or 1) for t in combo.split('_')[1:] if t[0] in 'DLS'}
    return sum(v['w']*f.get(v['case'], 0) for v in loads)


def positions(model, raw):
    nodes = keyed(model['nodes'])
    members = keyed(model['members'])
    sections = keyed(model['sections'])
    mats = keyed(model['materials'])
    det = keyed(model['designDetails']['reinforcement'], 'memberId')
    joints = keyed(model['designDetails']['connections'], 'nodeId')
    require(len(joints) == 18, 'joints')
    for node, j in joints.items():
        pitch = 137.4 if node[1] == '1' else 138
        eq(j['reinforcement']['spacing']*1000, pitch)
        for end in ('jointFirstStart', 'jointFirstEnd'):
            eq(1000*j[end], 500*j['jointPanelHeight']-2.5*pitch)
    inputs = keyed(raw['columns']+raw['beams'])
    require(len(members) == 39 and det.keys() == inputs.keys() == members.keys(), 'members')
    out = {}
    for name, member in members.items():
        data, q = inputs[name], det[name]
        column = name[0] == 'C'
        sec = sections[member['secId'].split('@')[0]]
        B, H = sec['params']['B'], sec['params']['H']
        require(sec['shape'] == 'RECT' and name[0] in 'BC', name)
        eq(B, 1000*data['B'])
        eq(H, 900 if column else 1000*data['H'])
        ids = [member['n1'], member['n2']]
        require(ids == data['nodes'], (name, ids))
        a, b = [[nodes[v][k] for k in 'xyz'] for v in ids]
        dim = 'jointPanelHeight' if column else 'jointWidth'
        L = math.dist(a, b)-sum(joints[v][dim]/2 for v in ids if v in joints)
        eq(L, data['L'])
        steel = mats[q['barMaterialId'].split('@')[0]]
        tie = mats[q['stirrupMaterialId'].split('@')[0]]
        eq(mats[member['matId'].split('@')[0]]['strength']['concrete']['fck'], 40)
        eq(steel['elastic']['E'], 200000)
        eq(steel['strength']['steel']['Fy'], 400)
        eq(tie['strength']['steel']['Fy'], 500)
        eq(q['stirrups']['area']*1e6, 198.6 if column else 71.33)
        eq(q['stirrups']['spacing']*1000, 90 if column else
           (1000*L-54)/math.ceil((1000*L-54)/60))
        bars = q['bars']
        sizes = {'D29': 642.4, 'D25': 506.7, 'D16': 198.6, 'D13': 126.7}
        expect = {'D29': 4, 'D25': 12} if column else {'D16': 6, 'D13': 4}
        require(Counter(v['designation'] for v in bars) == expect, name)
        for v in bars:
            eq(1e6*v['area'], sizes[v['designation']])
            eq(1000*v['diameter'], {'D29': 28.6, 'D25': 25.4, 'D16': 15.9, 'D13': 12.7}[v['designation']])
        loads = [v for v in model['loads'] if v.get('member') == name]
        require(all(v['type'] == 'udl' and v['dir'] == '-z' for v in loads), name)
        require(bool(loads) != column, name)
        if column:
            require(B == H == 900 and len(set(data['nodes'])) == 2, name)
            for v in bars:
                pair = tuple(sorted(round(abs(v[k])*1000, 6) for k in 'yz'))
                expected = {(326.6, 326.6): 'D29', (154.5, 326.6): 'D25', (0, 249): 'D25'}
                require(expected.get(pair) == v['designation'], name)
        else:
            beam_layout(name, bars)
        for axis in ('X', 'Y') if column else (name[1],):
            depths = [(-v['z'] if column and axis == 'Y' else v['y'], v['area']) for v in bars]
            sides = tuple(section(depths, H, s) for s in (-1, 1))
            if column:
                require(sides[0] == sides[1], name)
            hoop = column_hoop() if column else beam_hoop(
                sides[0], q['stirrups']['spacing']*1000, name.startswith('BX1'))
            out[name, axis] = (B, H, 1000*L, sides, hoop, loads)
    return out


def cases(raw, native, sections):
    # Require all 100 case identities, both routes and every member/axis.
    combos = {}
    observed = set()
    for r in raw['rows']+raw['beamActions']:
        i, name, route = r['i'], r['id'], r['route']
        axis = r['axis'] if name[0] == 'C' else name[1]
        require(isinstance(i, int) and i in range(100) and route in ('direct', 'sway'), r)
        require((name, axis) in sections and (i, name, axis, route) not in observed, r)
        observed.add((i, name, axis, route))
        require(all(math.isfinite(r[k]) and r[k] >= 0 for k in ('Vu', 'T')), r)
        if name[0] == 'C':
            pair = (r['combo'], r['e'])
            require(pair == combos.setdefault(i, pair), r)
    labels = {f'{combo}|{round(100*e)}' for combo, e in combos.values()}
    require(len(labels) == len(combos) == 100 and labels == native['cases'].keys(), 'case keys')
    require(len(observed) == 200*len(sections) == 11400, 'case count')
    for r in raw['beamActions']:
        combo, e = combos[r['i']]
        name = r['id']
        bending = native['cases'][combo+'|'+str(round(100*e))][r['route']]['ends'][name]
        span = 4.6 if name[1] == 'X' else 3.4
        eq(max(abs(bending[0]), abs(bending[1])), 0, 1e-8)
        eq(abs(bending[3]-bending[2])/span+r['w']*span/2, r['Vu'])
    return combos


def counterexample(bars, P, L, row):
    # Reverse the one physical layout, not two unrelated displacement patterns.
    other = tuple(sorted((900-x, area) for x, area in bars))
    m, d, c = solve(900, 900, bars, P)
    n, e, _ = solve(900, 900, other, P)
    V = max(row['Vu']*1000, (m+n)/L)
    ratio = resistance(900, min(d, e), V, row['T']*1e6, column_hoop())['stress']
    return ratio, c < bars[0][0]


def known_layouts(bars):
    old = [(450+x*s, 506.7) for s in (-1, 1)
           for x in (319, 319, 320, 320, 148.5, 148.5, 235.5, 0)]
    all25 = tuple((x, 506.7) for x, _ in bars)
    unbound = tuple((x+(5 if x == bars[0][0] else -5), area) for x, area in bars)
    return {'old25': tuple(sorted(old)), 'same25': all25, 'shift25': shift(all25, 5),
            'free5': unbound}


def peak(summary, row, values):
    for key, value in values.items():
        if value > summary.get(key, -math.inf):
            summary[key] = value
            summary['critical'][key] = [row['id'], row['i'], row['route'], row.get('axis', row['id'][1])]


def depth_sensitivity(out, row, bars, P, B, H, envelope, T, hoop):
    # Keep the 500 MPa probable moment demand. Change the classifier
    # for the tensile steel centroid only, with nominal bar positions.
    _, d, c = solve(B, H, bars, P, 400)
    storey = int(row['id'][1])-1
    stats = out.setdefault('depthSensitivity', {
        'minC': math.inf, 'maxC': 0, 'allTensileByFloor': [0, 0, 0]})
    stats['minC'] = min(stats['minC'], c)
    stats['maxC'] = max(stats['maxC'], c)
    stats['allTensileByFloor'][storey] += c < bars[0][0]
    for key, effective in [('fy400', d), ('fy400Minus13', d-13), ('fixed437', 437)]:
        option = stats.setdefault(key, {})
        for mode, force in [('nominalVe', 1000*row['Ve']), ('boundVe', envelope)]:
            checks = resistance(B, effective, force, T, hoop)
            # The outer-only alternative is a separate steel scenario.
            checks.pop('closedOnly')
            ratio = max(checks.values())
            case = option.setdefault(mode, dict(ratio=0, stress=0, flow=0, residual=0,
                                               overByFloor=[0, 0, 0], maxByFloor=[0., 0., 0.]))
            case['overByFloor'][storey] += ratio > 1
            case['maxByFloor'][storey] = max(case['maxByFloor'][storey], ratio)
            for k in ('stress', 'flow', 'residual'):
                case[k] = max(case[k], checks[k])
            if ratio > case['ratio']:
                case.update(ratio=ratio, critical=[row['id'], row['i'], row['route'], row['axis']])

def evaluate(rows, column, raw, model, sections, combos):
    out = dict(count=len(rows), critical={}, minD=math.inf, minPu=math.inf,
               minDerivative=math.inf, closedOnlyNG=0, all10Rows=0)
    beams = keyed(raw['beams'])
    factors = {x['id']: x['factors'] for x in model['loadCombinations']}
    counters = {}
    for row in rows:
        name = row['id']
        axis = row['axis'] if column else name[1]
        B, H, L, sides, hoop, loads = sections[name, axis]
        P = 1000*row['Pu'] if column else 0.
        T = 1e6*row['T']
        require(P >= 0 and math.isfinite(P), name)
        w = gravity(factors, combos[row['i']][0], loads)
        if column:
            eq(L, row['L']*1000)
            for key, bars in known_layouts(sides[0]).items():
                ratio, all_tensile = counterexample(bars, P, L, row)
                test = counters.setdefault(key, dict(stress=0., over=0, allTensile=0))
                test['stress'] = max(test['stress'], ratio)
                test['over'] += ratio > 1
                test['allTensile'] += all_tensile
        else:
            eq(w, row['w'])
        M, lower, nominal, delta = 0., math.inf, 0., 0.
        for side, bars in enumerate(sides):
            p2, d, rate = guard(B, bars, 2)
            p10, _, rate10 = guard(B, bars, 10)
            all10 = guard(B, bars, 10, True)[0]
            require(P > (p2 if column else p10), ('outer row proof', name, P, p2, p10))
            out['minDerivative'] = min(out['minDerivative'], rate, rate10)
            Mmax = moment_limit(B, H, bars, P)
            m0, d0, c0 = solve(B, H, bars, P)
            up, du, _ = solve(B, H, shift(bars, 5), P)
            down, dd, _ = solve(B, H, shift(bars, -5), P)
            require(max(m0, up, down) <= Mmax and min(d0, du, dd) >= d, name)
            if column:
                mref = row['Mp' if side else 'Mn']
                eq(row['d'], d0)
                eq(row['lowD'], du)
                eq(row['shiftD'], dd)
                eq(row['lowMpr'], up/1e6)
                eq(row['shiftMinus'], down/1e6)
            else:
                ref = beams[name]['sec']['positive' if side else 'negative']
                mref = ref['probable']
                eq(ref['d']*1000, d0)
                eq(ref['neutralDepth']*1000, c0, .001)
            eq(mref, m0/1e6, .001)
            delta = max(delta, abs(mref-m0/1e6))
            lower = min(lower, d)
            nominal += m0
            M += Mmax
        if column:
            eq(max(row['Vu'], nominal/(1000*L)), row['Ve'], .001)
        V = max(row['Vu']*1000, M/L+w*L/2)
        ratios = resistance(B, lower, V, T, hoop)
        ratios['threshold'] = torsion_ratio(B, H, P, T)
        if column:
            depth_sensitivity(out, row, sides[0], P, B, H, V, T, hoop)
            eq(ratios['threshold'], row['threshold'], 1e-10)
        else:
            # Also put the full closure interval on both vertical legs.
            # The 95% trial is a loss-of-credit counterexample, not a
            # KDS factor, as-built proof or replacement for the main test.
            area, perim, av, closed, _, st = hoop
            for label, factor in [('fullInterval', 1.), ('credit95', .95)]:
                trial = (area, perim, factor*av, factor*closed, st, st)
                ratio = resistance(B, lower, V, T, trial)['ratio']
                check = out.setdefault(label, dict(over=0, ratio=0))
                check['over'] += ratio > 1
                if ratio > check['ratio']:
                    check.update(ratio=ratio, critical=[name, row['i'], row['route']])
        require(all(v < 1 for k, v in ratios.items() if k != 'closedOnly'), (name, ratios))
        out['closedOnlyNG'] += ratios['closedOnly'] > 1
        out['minD'] = min(out['minD'], lower)
        out['minPu'] = min(out['minPu'], P/1000)
        out['all10Rows'] += P <= all10
        peak(out, row, dict(**ratios, Ve=V/1000, upper=M/1e6, MprDelta=delta, Pu2=p2/1000,
                            Pu10=p10/1000, PuAll10=all10/1000))
    if column:
        require(counters['free5']['allTensile'] == out['all10Rows'] == 48, counters)
        require(counters['old25']['over'] > 0 and counters['shift25']['over'] > 0, counters)
        require(counters['same25']['over'] == 0, counters)
        out['counterexamples'] = counters
        for option in ('fy400', 'fy400Minus13', 'fixed437'):
            for mode in ('nominalVe', 'boundVe'):
                trial = out['depthSensitivity'][option][mode]
                require(trial['overByFloor'] == [0, 2400, 2400], (option, mode))
    else:
        require(out['fullInterval']['over'] == 0 and out['credit95']['over'] > 0, 'closure interval')
        eq(out['fullInterval']['ratio'], .954231603)
        eq(out['stress'], .799455965)
        eq(out['flow'], .824276375)
    return out


def audit(directory, action_file):
    native = read(Path(directory)/'native.json')
    book = read(Path(directory)/'test-book.json')
    raw = read(action_file)
    require(raw['schema'] == 'C39' and len(book['pages']) == 1, 'schema')
    require(raw['source'] == native['sourceHash'] ==
            '960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb', 'C39 identity')
    require(len(raw['rows']) == 7200 and len(raw['beamActions']) == 4200, 'actions')
    model = book['pages'][0]['model']
    sections = positions(model, raw)
    combos = cases(raw, native, sections)
    acceptance = {}
    for (name, axis), (_, _, _, _, hoop, _) in sections.items():
        key = 'column' if name[0] == 'C' else name[:3]
        area, perimeter, _, _, s, st = hoop
        limits = dict(minArea=area-5*perimeter, maxPerimeter=perimeter+10*math.pi,
                      shearPitch=s, closurePitch=st)
        require(limits == acceptance.setdefault(key, limits), key)
    result = {'source': raw['source'], 'acceptance': acceptance}
    for key, rows in [('columns', raw['rows']), ('beams', raw['beamActions'])]:
        result[key] = evaluate(rows, key == 'columns', raw, model, sections, combos)
    return result


if __name__ == '__main__':
    require(len(sys.argv) == 3, __doc__)
    print(json.dumps(audit(*sys.argv[1:]), allow_nan=False, separators=(',', ':')))
