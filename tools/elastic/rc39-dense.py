"""RC39 conditional dense ties. Units mm, N, MPa. No analysis or design writes.

python -I -B -S tools/elastic/rc39-dense.py <actions/raw.json>
"""
import json
import math
import sys
from itertools import product
from pathlib import Path

SOURCE = '960f63a3a64465842c4d345c699fcf5a587c3da05a429939081bc3b98161eadb'
B, D, FC, FTY, PHI = 900, 437, 40, 500, .75
DB, AS, SIDE, EDGE = 15.9, 198.6, 396.8, 326.6
MIN = 4*20/3
LENGTHS = (3252.5, 2280, 2250)


def require(ok, code):
    if not ok:
        raise ValueError(code)


def match(a, b, tol=1e-6):
    require(math.isfinite(a) and abs(a-b) <= tol, (a, b))


def geometry():
    # Solve the outer 135° hook at its D29 contact and integrate one octant.
    t = math.radians(127)
    r = (SIDE-EDGE-(DB+28.6)/2*math.cos(t))/(1-math.cos(t))
    x, y = EDGE-(r-(DB+28.6)/2)*math.sin(t), SIDE-r
    u = (x+y+math.sqrt(2*r*r-(x-y)**2))/2
    arc = math.atan2(u-x, u-y)
    area = 4*(x*SIDE+y*(u-x)-x*(u-SIDE)+r*r*arc)
    perimeter = 8*(x+r*arc)
    # The edge cross tie joins two unequal radii by an external tangent.
    angles = [math.radians(j) for j in (.22, 13.94)]
    radii = [(SIDE-EDGE-20.65*math.sin(v))/(1-math.sin(v)) for v in angles]
    dx = 2*SIDE-sum(radii)
    y0, y1 = [(rad-20.65)*math.cos(v) for rad, v in zip(radii, angles)]
    dy, dr = y0-y1, radii[1]-radii[0]
    stem = math.sqrt(dx*dx+dy*dy-dr*dr)
    slope = math.atan2(dy, dx)+math.atan2(dr, stem)+math.atan2(2, stem-2)
    # Exclude the central tie. Debit potential jig rotation on both the
    # through cross ties and the two nominally aligned outer legs.
    av = 2*AS*(1+math.cos(slope)**2)
    tilted = av-2*AS*math.sin(math.atan2(2, 2*x-2))**2
    require(min(r, *radii) >= 2.5*DB and min(100.4-5, 96.4-1)+1e-8 >= max(75, 6*DB), 'hooks')
    reach = B/2-5+min(SIDE, u)
    require(reach >= D and B/2-SIDE-DB/2-5 >= 40, 'reach')
    # Nominal centreline steel tally, including the two uncredited CTs.
    outer = 2*x+1.5*math.pi*r+2*100.4
    edge = stem+math.pi*(.5*radii[0]+.75*radii[1])+2*96.4
    rise = sum(rad-(rad-20.65)*math.cos(math.radians(v))
               for rad, v in [(84.8, 66.55), (50.3, 45.65)])
    shift = sum((rad-20.65)*math.sin(math.radians(v))
                for rad, v in [(84.8, 66.55), (50.3, 45.65)])
    middle = math.sqrt(498**2-rise**2)-shift+math.pi*(.5*84.8+.75*50.3)+2*96.4
    steel = (4*outer+4*edge+2*middle)/1000
    return dict(Av=tilted, AvAligned=av, reach=reach, Aoh=area, ph=perimeter,
                S=area-5*perimeter, p=perimeter+10*math.pi, lengthM=steel)


def schedule(n, geom):
    # Keep the first shaft, foot, panel and roof stations fixed. Include
    # the two panel boundary stations in each clear-height subdivision.
    levels = [-535, -430, -325, -185, -45, 26]
    floors = []
    for i, center in enumerate((3600, 6600, 9600)):
        half = 68.7 if not i else 69
        panel = [center+j*half for j in [-5, -3, -1, 1, 3, 5]]
        start, stop = levels[-1], panel[0]
        count = (36 if not i else n)
        pitch = (stop-start)/count
        levels.extend(start+j*pitch for j in range(1, count))
        index = len(levels)
        levels.extend(panel)
        actual = 100 if not i or n == 26 else pitch+10
        require(pitch+10 <= actual and actual <= D/4, 'pitch')
        layers = [7.95, 145.35, 129.45, 277.95, 265.25] if not i else [7.95, 145.95, 130.05, 279.35, 266.65]
        # At every X/Y tie plane the distance in height alone bounds the
        # gap between the horizontal bars. Independent ±5 placement, ±6 counterexample.
        bound = min(abs(z-center+off-y)-(DB+db)/2
                    for z, off, (y, db) in product(panel, (-DB/2, DB/2), zip(layers, (DB, DB, DB, 12.7, 12.7))))
        clear = bound-10
        require(clear >= MIN and bound-12 < MIN, 'panel')
        floors.append(dict(start=start, stop=stop, intervals=count, pitch=pitch,
                           limit=actual, gap=pitch-10-2*DB, planeGap=clear,
                           freePlaneGap=clear, adverse6=bound-12, reverseFirst=bool(index % 2)))
    levels.append(10015)
    first = 26+DB/2+5
    half_pitch = (floors[0]['pitch']-10)/2
    require(first <= half_pitch and 10052.5-3 > levels[-1]+DB+5, 'ends')
    require(max(levels[j]-levels[j-1]+1 for j in range(1, 5)) <= 141, 'embed pitch')
    require(max(2*h+3 for h in (68.7, 69)) <= 141, 'panel pitch')
    # Four relative X/Y plane choices cover every pair of distinct stations.
    minimum = min(zb-za+b-a-DB-10 for i, za in enumerate(levels)
                  for zb in levels[i+1:] for a, b in product((-DB/2, DB/2), repeat=2))
    require(minimum >= MIN and len(levels) == 110+2*(n-26), 'station pairs')
    require(levels == sorted(set(levels)), 'station order')
    # Six cross ties change the 90° end at each transition on each line.
    reverse = [bool(i % 2) for i in range(len(levels))]
    require([q['reverseFirst'] for q in floors] == [True, bool(n % 2), True], 'panel order')
    changes = 36*sum(a != b for a, b in zip(reverse, reverse[1:]))
    require(changes == 36*(len(levels)-1), 'hook alternation')
    count = 6*len(levels)
    added = (count-660)*geom['lengthM']
    return dict(floors=floors, count=count, rods=10*count, first=first, halfPitch=half_pitch,
                alternations=changes, pairs=600*math.comb(len(levels), 2), minStationGap=minimum,
                addedM=added, addedKg=1.56*added)


def actions(raw):
    require(raw['schema'] == 'C39' and raw['source'] == SOURCE, 'book')
    names = {f'C{i}{j}{k}' for i, j, k in product('123', '01', '012')}
    require(len(raw['columns']) == len(names) == 18 and len(raw['rows']) == 7200, 'count')
    for member in raw['columns']:
        name, tie = member['id'], member['tie']
        names.remove(name)
        match(member['B']*1000, B)
        match(member['cover']*1000, 45.25)
        match(member['L']*1000, LENGTHS[int(name[1])-1])
        match(tie['diameter']*1000, DB)
        match(tie['spacing']*1000, 90)
        match(tie['area']*1e6, AS)
        match(tie['unitMassKgPerM'], 1.56)
        require(tie['legs'] == 2, 'original pair')
    columns = {v['id'] for v in raw['columns']}
    keys = set(product(columns, range(100), ('X', 'Y'), ('direct', 'sway')))
    combos = {}
    for row in raw['rows']:
        name, i = row['id'], row['i']
        require(type(i) is int, 'case index')
        keys.remove((name, i, row['axis'], row['route']))
        label = row['combo'], row['e']
        require(label == combos.setdefault(i, label) and label[0] and label[1] in (0, -.05, .05), 'label')
        require(all(math.isfinite(row[k]) and row[k] >= 0 for k in ('Pu', 'Vu', 'T', 'Mn', 'Mp')), 'action')
        match(row['L']*1000, LENGTHS[int(name[1])-1])
        match(abs(row['signedV']), row['Vu'])
        h = 3.6 if name[1] == '1' else 3
        m0, m1 = row['endMom']
        match(m1-m0+row['Pu']*row['delta'], h*row['signedV'])
        match(row['d'], 568.16998646)
        match(row['Mn'], row['Mp'], .001)
        match(row['Ve'], max(row['Vu'], (row['Mn']+row['Mp'])/row['L']), .001)
    require(not keys and len(set(combos.values())) == 100, 'coverage')
    return raw['rows']


def envelope(row):
    # Eight marks mirrored across the centroid. Use 1.25 fy in tension
    # for probable bending even when d takes the fy=400 sensitivity.
    bars = [(EDGE, 642.4)]*2+[(EDGE, 506.7)]*2+[(154.5, 506.7)]*2+[(249, 506.7), (0, 506.7)]
    z = B/2-EDGE+5/9
    marks = [(B/2+sign*t, a) for sign in (-1, 1) for t, a in bars]
    steel = sum(a*max(400*(z-x+5), 500*(x-z+5)) for x, a in marks)
    axial = row['Pu']*1000
    # Independent check of the original moments. Exactly five bars
    # are elastic, no bar lies inside the 0.8c block on this action set.
    elastic = sorted(marks)[:5]
    k = 27.2*B
    b = 660*sum(a for _, a in elastic)-500*sum(a for _, a in sorted(marks)[5:])-axial
    q = 660*sum(x*a for x, a in elastic)
    c = (math.sqrt(b*b+4*k*q)-b)/(2*k)
    fs = [660*(x/c-1) for x, _ in sorted(marks)]
    require(.8*c < B/2-EDGE < c and -400 < fs[0] < 0 < fs[4] < 500 <= fs[5], 'steel state')
    original = k*c*(B/2-.4*c)+sum(a*(x-B/2)*min(f, 500) for (x, a), f in zip(sorted(marks), fs))
    match(original/1e6, row['Mn'], .001)
    moment = 17*B*z*z+steel+axial*(B/2-z)
    ve = max(row['Vu']*1000, 2*moment/(1000*row['L']))
    require(ve >= row['Ve']*1000, 'probable envelope')
    t = row['T']*1e6
    threshold = PHI*math.sqrt(FC)/12*(B**2)**2/(4*B)*math.sqrt(1+3*axial/(B*B*math.sqrt(FC)))
    match(t/threshold, row['threshold'], 1e-10)
    require(t < threshold, '4.4.1(1)3')
    return ve, t, t/threshold


def evaluate(ve, torque, fraction, s, g):
    # Vc = 0 throughout. The steel-only result, the old stress interaction
    # and the outer-pair-only counterexample are retained simultaneously.
    max_vs = .2*(1-FC/250)*FC*B*D
    av = g['Av']
    cap = PHI*min(max_vs, av*FTY*D/s)
    av_req = ve*s/(PHI*FTY*D)
    av_min = max(.35, math.sqrt(FC)/16)*B*s/FTY
    shear = max(ve/cap, av_min/av, s/(D/4))
    twice_at = torque*s/(.85*PHI*FTY*g['S'])
    require(twice_at < 2*AS, 'pair')
    normal = ve/(B*D)
    tau = torque*g['p']/(1.7*g['S']**2)
    scale = PHI*2*math.sqrt(FC)/3
    return dict(VeKN=ve/1000, capacityKN=cap/1000, steelLimitKN=PHI*max_vs/1000,
                minimum=av_min/av, spacing=s/(D/4), AvReq=av_req,
                threshold=fraction, shear=shear, demand=ve/cap,
                pairOnly=av_req/(2*AS), oneCT=av_req/(3*AS), aligned=av_req/g['AvAligned'],
                flow=(av_req+twice_at)/av, residual=av_req/(av-twice_at),
                strict=math.hypot(normal, tau)/scale, zeroTorque=normal/scale)


def audit(raw):
    geom = geometry()
    match(geom['Av'], 794.380541975)
    match(geom['AvAligned'], 794.384905867)
    match(geom['lengthM'], 10.489622932)
    choices = {n: schedule(n, geom) for n in (26, 31, 32, 33)}
    for row in actions(raw):
        args = envelope(row)
        floor = int(row['id'][1])-1
        for trial in choices.values():
            g = trial['floors'][floor]
            g['count'] = g.get('count', 0)+1
            peaks = g.setdefault('peak', {})
            ng = g.setdefault('ng', {})
            for key, value in evaluate(*args, g['limit'], geom).items():
                require(math.isfinite(value), 'finite')
                if key == 'shear' and value > peaks.get(key, -1):
                    g['critical'] = [row[k] for k in ('id', 'axis', 'route', 'i', 'combo', 'e')]
                peaks[key] = max(peaks.get(key, 0), value)
                if key in ('shear', 'strict', 'pairOnly', 'oneCT', 'aligned', 'zeroTorque', 'flow', 'residual'):
                    ng[key] = ng.get(key, 0)+int(value > 1)
    counter = {26: [0, 2400, 2400], 31: [0, 832, 0], 32: [0, 0, 0], 33: [0, 0, 0]}
    for n, trial in choices.items():
        for i, floor in enumerate(trial['floors']):
            ng = floor['ng']
            require(floor['count'] == ng['pairOnly'] == 2400, 'outer pair')
            require(ng['strict'] == ng['zeroTorque'] == (2400 if i else 0), 'strict stress')
            require(ng['shear'] == counter[n][i], 'pitch counterexample')
            if n >= 32:
                require(ng['oneCT'] == 2400, 'single CT')
                require(ng['aligned'] == ng['flow'] == ng['residual'] == 0, 'reserve')
    second = choices[33]['floors'][1]['peak']
    match(second['VeKN'], 1567.7011755, .001)
    match(second['shear'], .96395921)
    match(second['flow'], .96746347)
    match(second['strict'], 1.26053246)
    match(choices[33]['minStationGap'], 28.2)
    require(choices[33]['count'] == 744, 'inventory')
    match(choices[33]['addedKg'], 1374.560189)
    for floor, pitch, clear in zip(choices[33]['floors'], (3230.5/36, 2311.5/33, 2310/33), (26.9, 27.2, 27.2)):
        match(floor['pitch'], pitch)
        match(floor['planeGap'], clear)
    require(max(2311.5, 2310)/34-10-2*DB < MIN, '34 intervals must violate G20')
    return dict(source=SOURCE, d=D, Vc=0, rows=7200, geometry=geom, trials=choices,
                conditional='TORSION_NEGLECT_AND_TWO_FULL_DEPTH_CT', strict='NG',
                adopted=False, sourceRowsReclassified=0, loadModelUpdated=False, designTransferAllowed=False)


if __name__ == '__main__':
    require(len(sys.argv) == 2, __doc__)
    data = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
    print(json.dumps(audit(data), allow_nan=False, separators=(',', ':')))
