"""C40 independent reanalysis. No existing solver response enters --solve."""
import argparse
import contextlib
import sys
import json
from pathlib import Path
import runpy

HERE = Path(__file__).resolve().parent
TAG = 'C40'
SOURCE = '9f183995cbc2ce33cf3c03c8f401542943d275c6828debf73197ed40bc57cd87'
R = runpy.run_path(str(HERE / 'rc39-solver.py'))
A = R['A']
need = A['need']
need(TAG not in A['STUDIES'] and SOURCE not in A['STUDIES'].values(), 'new tag required')
A['STUDIES'][TAG] = SOURCE
need(A['roof_height'](TAG) == .12, 'roof head')


def solve(folder, model, cases, engine):
    output = folder / (engine + '.json')
    need(not output.exists(), 'choose a new output directory')
    out = dict(schema=A['SCHEMA'], trial=TAG, sourceHash=SOURCE,
               solver=A['SOLVERS'][engine], cases={}, direct=[], sway=[], residuals={})
    path = folder / (engine + '-cuts.json')
    need(not path.exists(), 'choose a new output directory')
    cuts = {}

    def observe(key, first, direct, sway):
        need(key not in cuts, 'duplicate cuts')
        cuts[key] = {r: {i: list(map(float, v)) for i, v in values.items()}
                     for r, values in [('first', first), ('direct', direct), ('sway', sway)]}

    A[engine](folder, TAG, model, out, observe=observe)
    need(out['cases'].keys() == cuts.keys() == cases, 'solver inventory')
    A['dump'](output, out)
    A['dump'](path, dict(trial=TAG, sourceHash=SOURCE, cases=cuts))
    print(TAG, engine, SOURCE, len(cases), out['residuals'])


def signed_cuts(folder, model, runs):
    # Both ends in local element coordinates. Retain signs even for
    # demands whose design rule later takes an absolute envelope.
    axes = ('N', 'Vy', 'Vz', 'T', 'My', 'Mz')
    routes = ('first', 'direct', 'sway')
    members = {m['id'] for m in model['members']}

    def read(name):
        payload = (folder / (name + '-cuts.json')).read_bytes()
        record = json.loads(payload, object_pairs_hook=A['BOOK']['unique'])
        raw, ledger = record['cases'], runs[name]['cases']
        need(record['trial'] == TAG and record['sourceHash'] == SOURCE and raw.keys() == ledger.keys(),
             'signed cuts scope')
        for k, case in raw.items():
            need(case.keys() == set(routes), 'cut routes')
            for route, rows in case.items():
                need(rows.keys() == members, 'cut members')
                for i, v in rows.items():
                    need(len(v) == 12 and all(map(A['finite'], v)) and
                         A['W']['actions'](v, v) == ledger[k][route]['ends'][i], 'cut to ledger')
        return raw

    def compare(left, right, same):
        peak = {r: dict.fromkeys(axes, 0.0) for r in routes}
        count = 0
        for key in left:
            for r in routes:
                tol = 3e-7 if not same and r == 'direct' else 1e-8
                for i in members:
                    for j, (a, b) in enumerate(zip(left[key][r][i], right[key][r][i], strict=True)):
                        err = abs(a-b)
                        need(err <= tol, f'{key} {r} {i} {j} {a} vs {b}')
                        k = axes[j % 6]
                        peak[r][k] = max(peak[r][k], err)
                        count += 1
        need(count == 140400, 'full signed local comparisons')
        return peak

    app, op, sci = map(read, ('native', 'opensees', 'scipy'))
    return dict(numbersPerRun=140400, opensees=compare(app, op, True),
                scipy=compare(app, sci, False), between=compare(op, sci, False))


def check(folder, model, nominal, cases, replay):
    # C39 and C40 differ in detailing. Compare all signed values and
    # the zone identities before any claim of numerical equivalence.
    raw = (HERE.parents[1] / 'verification/evidence/rc39/solvers.json').read_bytes()
    need(A['sha'](raw) == R['ARCHIVE'], 'C39 archive digest')
    old = json.loads(raw, object_pairs_hook=A['BOOK']['unique'])
    need(old['sourceHash'] == R['SOURCE'] != SOURCE and old['solverVersions'] == A['SOLVERS']
         and old['extraSHA256'] == A['EXTRA_SHA'], 'reference scope')
    native = json.loads((folder / 'native.json').read_bytes(), object_pairs_hook=A['BOOK']['unique'])
    need(native['sourceHash'] == SOURCE and native['cases'].keys() == cases, 'C40 inventory')
    codec = runpy.run_path(str(HERE / 'rc38-codec.py'))['codec'](A, TAG, 6302, 3770, 10**10, 10**11)
    base = codec.encode(native, cases, model)
    need(len(base) == 77744 and R['checksum'](base) == old['referenceSHA256'], 'C40 native values')
    for k, rows in codec.intervals(native, model).items():
        # Only the trial name differs. Preserve case, offset, member,
        # axis, ordinal and region. A.ledger already enforces the C40 tag.
        keys = [(R['TAG'], *row[1:]) for row in rows]
        need(A['V']['key_hash'](keys) == old['keySHA256'][k], 'zone inventory')
        for label, group in [('nominal', nominal), ('extended', cases)]:
            need(len(A['restricted'](native, k, group)) == old[label][k], 'paired count')
    runs = dict(native=native)
    report = dict(trial=TAG, sourceHash=SOURCE, replay=replay, cases=len(cases),
                  solverVersions=A['SOLVERS'], numbersPerRun=len(base), engines={},
                  designTransferAllowed=False, engineeringQualification='NOT_ESTABLISHED')
    for k in R['LABELS']:
        entry = old['solvers'][k]
        values = [a+b for a, b in zip(base, codec.read_payload(entry['diff']), strict=True)]
        need(R['checksum'](values) == entry['absoluteSHA256'], 'archive signed actions')
        if replay:
            data, digest = codec.unroll(values, native, cases, model), None
        else:
            data, digest = A['read_data'](folder, TAG, k, cases)
            need(codec.encode(data, cases, model) == values, 'fresh C40 signed values differ from C39')
        metrics = codec.compare(data, native, model, same_mesh=k == 'opensees')
        report['engines'][k] = dict(metrics=metrics, rawSHA256=digest, absoluteSHA256=entry['absoluteSHA256'])
        runs[k] = dict(cases=data['cases'])
        for method in R['METHODS']:
            runs[k][method] = [r for r in data[method] if r[3] != 'vector']
    report['between'] = codec.compare(runs['opensees'], runs['scipy'], model)
    if not replay:
        report['cuts'] = signed_cuts(folder, model, runs)
    with contextlib.redirect_stdout(sys.stderr):
        R['audit'](model, cases, runs)
    print(json.dumps(report, separators=(',', ':'), allow_nan=False, sort_keys=True))


def main():
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument('folder', type=Path)
    action = arg.add_mutually_exclusive_group(required=True)
    action.add_argument('--solve', choices=A['SOLVERS'])
    action.add_argument('--check', action='store_true', help='check two fresh local engine outputs')
    action.add_argument('--replay', action='store_true', help='offline C39 numerical archive vs C40')
    args = arg.parse_args()
    model = A['model_from'](args.folder, TAG)
    need(all(m['matId'] == 'RC31-FC40@1' for m in model['members']), 'expected 40 MPa')
    nominal, cases = A['required'](model)
    if args.solve:
        return solve(args.folder, model, cases, args.solve)
    check(args.folder, model, nominal, cases, args.replay)


if __name__ == '__main__':
    main()