"""Independent OpenSees verification of all 16 concurrent offset envelopes.

This check compares the six force components at the largest excess in every
interval. It does not independently certify the section or the design method.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import runpy

R = runpy.run_path(str(Path(__file__).with_name('rc34-restraint.py')))
SHIFT, OP = R['SHIFT'], R['OP']
need, read = R['need'], R['read']
FIELDS = ('N', 'Vy', 'Vz', 'T', 'My', 'Mz')


def verify(folder, offsets, cuts, key):
    need(OP['ops'].version() == '3.8.0', 'OpenSees build')
    model = R['read_model'](folder, key)
    packet, result = read(offsets / 'offsets.json'), read(cuts)
    need(result['sourceHash'] == packet['sourceHash'] == R['HASHES'][key], 'input')
    need(result['designTransferAllowed'] is False and result['methodReviewRequired'] is True, 'scope')
    cases, records = SHIFT['inventory'](model, packet)
    maxima = dict.fromkeys(FIELDS, 0.)
    comparisons = 0
    first, near, member_cases, ends = 0, 0, set(), []
    checks = ('section', 'torsion', 'shearY', 'shearZ')
    critical = {k: None for k in checks}
    rows = {(x['comboId'], x['offset'], x['member'], x['axis'], x['index']): x for x in result['rows']}
    need(len(rows) == len(result['rows']) == result['scope']['intervals'], 'duplicate or missing stations')
    for (cid, offset), (pattern, case) in cases.items():
        r = records[cid, offset]
        m, _, _ = SHIFT['shifted'](model, model, pattern, offset)
        n = r['direct']['mesh']
        a, b = [OP['solve'](m, case, n, direct, mixed_beams=False) for direct in (False, True)]
        raw = read(offsets / (cid + '-' + r['sourceHash'] + '.json'))
        need(raw['sourceHash'] == r['sourceHash'] and raw['comboId'] == cid
             and R['reported_axes'](raw['rows']) == r['axes'], 'different source')
        for member in b['spans']:
            for axis in ('My', 'Mz'):
                zones, _ = OP['stations'](a, b, member, axis)
                for j, (start, end, zero, excess, x) in enumerate(zones, 1):
                    k = cid, offset, member, axis, j
                    member_cases.add(k[:3])
                    row = rows.pop(k)
                    need(row['firstZero'] is zero and row['physicalEnd'] is
                         (start == 0 or abs(end-b['spans'][member]) < 1e-12), 'station class')
                    need(all(math.isclose(t, row[name], abs_tol=1e-6, rel_tol=0) for name, t in (
                        ('start', start), ('end', end), ('x', x), ('excess', excess),
                        ('first', OP['moment'](a, member, axis, row['x'])),
                        ('second', OP['moment'](b, member, axis, row['x'])))), 'station location or moment')
                    values = OP['forces_at'](b, member, row['x'])
                    for field, v in zip(FIELDS, values, strict=True):
                        err = abs(v-row[field])
                        need(err < 1.e-6 and math.isfinite(err), f'concurrent force {k} {field} {err}')
                        comparisons += 1
                        maxima[field] = max(maxima[field], err)
                    first += int(zero)
                    control = ''
                    for label, location in [('i', 0.), ('j', b['spans'][member])]:
                        if start-1e-10 <= location <= end+1e-10 and R['exceeds'](
                                OP['moment'](a, member, axis, location),
                                OP['moment'](b, member, axis, location), 1.4):
                            control += label
                    need(control == row['ends'], 'end selection')
                    if control:
                        need(len(control) == 1 and abs(row['x'] - (b['spans'][member] if control == 'j' else 0)) < 1e-9,
                             'end is not the critical station')
                        ends.append(row)
                    for field in checks:
                        need(math.isfinite(row[field]) and row[field] >= 0, 'invalid design ratio')
                        if critical[field] is None or row[field] > critical[field]['ratio']:
                            critical[field] = dict(location=k, ratio=row[field])
                    if row['met']:
                        need(all(row[name] <= 1 for name in checks), 'inconsistent ratio')
                        near += 1
    n = len(result['rows'])
    need(not rows and len(member_cases) == result['scope']['ng'] and
         len(ends) == result['scope']['endExcess'] and comparisons == 6*n, 'incomplete comparison')
    need(n == result['summary']['stations'] and near == result['summary']['met']
         and first == result['scope']['zeroes'], 'summary')
    need(all(v['ratio'] == result['summary']['maximum'][k] for k, v in critical.items()), 'wrong maxima')
    return dict(sourceHash=packet['sourceHash'], trial=key, designTransferAllowed=False, methodReviewRequired=True,
                criticalStations=n, comparisons=comparisons, absoluteMax=maxima, firstZero=first,
                memberCases=len(member_cases), ends=ends, sectionChecksByApplication=critical,
                metAtStations=near, sectionMethodIndependentlyQualified=False,
                forceUnit='kN', momentUnit='kN.m', signConvention='solver-native',
                cutsSHA256=hashlib.sha256(cuts.read_bytes()).hexdigest())


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--run', type=Path, required=True)
    p.add_argument('--offsets', type=Path, required=True)
    p.add_argument('--cuts', type=Path, required=True)
    p.add_argument('--trial', choices=['detail', 'S40', 'C675'], required=True)
    p.add_argument('--report', type=Path, required=True)
    args = p.parse_args()
    report = verify(args.run, args.offsets, args.cuts, args.trial)
    with args.report.open('x', encoding='utf8', newline='\n') as out:
        print(json.dumps(report, indent=2, allow_nan=False), file=out)
    print(args.trial, report['criticalStations'], len(report['ends']), report['absoluteMax'])
