"""Check the downloaded development preview against its clean Git checkout.

Run from the repository root with Python 3.12. No code from a ZIP is executed.
"""
import argparse
import base64
import binascii
from datetime import datetime
from hashlib import new as new_hash, sha256
import json
from pathlib import Path, PurePosixPath
import subprocess
from zipfile import ZipFile
import zlib


def require(value, message):
    if not value:
        raise ValueError(message)


def verify_regression(report, platform, source, spec, prefix, index):
    # Check independently against the committed manifest. The ZIP cannot
    # nominate its own test count, order, runtime or filenames.
    tests = spec['tests']
    n = len(tests)
    spec_hash = sha256(json.dumps(spec, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    require(n >= 142 and n == len(set(tests)), 'Incomplete Phase 21 manifest')
    require(report['source'] == source and report['version'] == 'p19-validation-v1'
            and report['runtime'] == {'platform': platform, 'arch': 'x64', 'node': 'v24.16.0'}
            and report['manifestPath'] == 'verification/specs/phase21/tests.json'
            and report['scope'] == spec['scope'] and report['manifestHash'] == spec_hash
            and datetime.fromisoformat(report['startedAt']) < datetime.fromisoformat(report['completedAt']),
            'Regression identity ' + platform)
    require([report[k] for k in ('planned', 'executed', 'passed', 'failed')] == [n, n, n, 0]
            and len(report['results']) == n, 'Regression count ' + platform)
    paths = {prefix + 'validation.json'}
    for i, (case, row) in enumerate(zip(tests, report['results'], strict=True), 1):
        log = f'{i:02}-{PurePosixPath(case).name}.log'
        require(row['test'] == case and row['log'] == log and row['status'] == 'PASS'
                and row['exitCode'] == 0 and row['signal'] is None
                and row['timeoutMs'] == spec.get('testTimeoutMs', {}).get(case, 180000)
                and prefix + log in index and index[prefix + log] == row['sha256'],
                'Regression result ' + prefix + log)
        paths.add(prefix + log)
    return paths


def decode_exclusion_groups(value):
    """Accept a single, bounded zlib stream. Do not expand arbitrary archive data."""
    require(isinstance(value, str) and 0 < len(value) <= 1024**2, 'Invalid exclusion encoding length')
    limit = 4 * 1024**2
    try:
        data = base64.b64decode(value, validate=True)
        require(base64.b64encode(data).decode('ascii') == value, 'Noncanonical exclusion encoding')
        stream = zlib.decompressobj()
        raw = stream.decompress(data, limit + 1)
        require(len(raw) <= limit and stream.eof and not stream.unused_data
                and not stream.unconsumed_tail, 'Invalid or oversized exclusion stream')
        return json.loads(raw.decode('utf-8'))
    except (binascii.Error, zlib.error, UnicodeError, json.JSONDecodeError, RecursionError) as error:
        raise ValueError('Invalid compressed exclusions') from error


def exclusion_paths(report, blobs):
    """Decode grouped, indexed or original records without fetching excluded blobs."""
    compressed = 'exclusionGroupsZlibBase64' in report
    indexed = compressed or any(k in report for k in ('exclusionReasons', 'exclusionSha256', 'exclusionGroups'))
    labels = report.get('exclusionReasons')
    if indexed:
        require(isinstance(labels, list) and all(isinstance(v, str) and v for v in labels)
                and labels == sorted(set(labels)), 'Invalid exclusion dictionary')
    full = []
    seen = set()

    def add(path, reason):
        require(isinstance(path, str) and path in blobs and path not in seen, 'Unknown or duplicate exclusion')
        if indexed:
            require(type(reason) is int and 0 <= reason < len(labels), 'Invalid exclusion reason')
            reason = labels[reason]
        require(isinstance(reason, str) and reason, 'Missing exclusion reason')
        seen.add(path)
        full.append({'path': path, 'reason': reason})

    if compressed or 'exclusionGroups' in report:
        require('excluded' not in report and not (compressed and 'exclusionGroups' in report),
                'Ambiguous exclusion index')
        groups = (decode_exclusion_groups(report['exclusionGroupsZlibBase64'])
                  if compressed else report['exclusionGroups'])
        require(isinstance(groups, list), 'Invalid exclusion groups')
        previous = None
        for group in groups:
            require(isinstance(group, list) and len(group) == 3, 'Invalid exclusion group')
            prefix, reason, names = group
            require(isinstance(prefix, str) and (not prefix or prefix.endswith('/'))
                    and isinstance(names, list) and names and type(reason) is int
                    and (previous is None or previous < (prefix, reason)), 'Invalid exclusion prefix or order')
            previous = (prefix, reason)
            for index, name in enumerate(names):
                require(isinstance(name, str) and name and '/' not in name
                        and (not index or names[index - 1] < name), 'Invalid exclusion filename or order')
                add(prefix + name, reason)
        full.sort(key=lambda row: row['path'])
    else:
        require(isinstance(report.get('excluded'), list), 'Missing exclusion records')
        for entry in report['excluded']:
            require(isinstance(entry, dict) and set(entry) == {'path', 'reason'}, 'Invalid exclusion record')
            add(entry['path'], entry['reason'])
    if indexed:
        require(sorted({v['reason'] for v in full}) == labels
                and sha256(json.dumps(full, sort_keys=True, separators=(',', ':')).encode()).hexdigest()
                == report.get('exclusionSha256'), 'Exclusion index mismatch')
    return seen


def verify_review_pages(profile, paths):
    reports = {name for name in paths if name.startswith('reports/')}
    expected = {'reports/rc34/index.html', 'reports/rc35/index.html'} if profile == 'source' else set()
    require(reports == expected, 'Unexpected or missing review pages in ' + profile)


def verify(folder, preview_only=False):
    def git(*args):
        return subprocess.check_output(['git', *args], text=True, encoding='utf-8').strip()

    source = {'commit': git('rev-parse', 'HEAD'), 'tree': git('rev-parse', 'HEAD^{tree}'),
              'trackedChanges': ''}
    require(not git('status', '--porcelain', '--untracked-files=no'), 'Commit changes before verification')
    # A copied identity string and mutually consistent ZIP manifests do not
    # prove the contents came from this commit. Bind source files to Git blobs.
    blob_format = git('rev-parse', '--show-object-format')
    blobs = {}
    for entry in subprocess.check_output(['git', 'ls-tree', '-r', '-z', 'HEAD']).split(b'\0'):
        if entry:
            meta, path = entry.split(b'\t', 1)
            mode, kind, oid = meta.split()
            if kind == b'blob' and mode in {b'100644', b'100755'}:
                blobs[path.decode('utf-8')] = oid.decode('ascii')
    published = json.loads((folder / 'publication.json').read_bytes())
    excluded = exclusion_paths(published, blobs)
    require(published['source'] == source and published['historyIncluded'] is False, 'Publication identity')
    require(published['publication'] == 'development-preview-candidate'
            and published['engineeringQualification'] == 'NOT_ESTABLISHED'
            and published['externalQualification'] == 'NOT_CLAIMED', 'Unexpected qualification')
    spec = Path('verification/specs/phase21/release-gate.json')
    gate = json.loads(spec.read_bytes())
    require(gate['candidate'] == published['phase21Candidate'] and gate['status'] == 'PASS', 'Candidate')
    profiles = ['source', 'runtime', 'evidence']
    archives = published['archives']
    require([row['file'] for row in archives] == [f's-structures-{p}.zip' for p in profiles], 'Archive list')
    sums = (folder / 'SHA256SUMS.txt').read_text(encoding='utf-8').splitlines()
    require(published['sourceArtifact'] == 'phase21-preview-source', 'Missing separate source identity')
    require(len(sums) == len(profiles), 'Unexpected checksum file')
    counts = {}
    digests = {}
    for i, (profile, archive) in enumerate(zip(profiles, archives, strict=True)):
        name = archive['file']
        path = folder / name
        require(sums[i] == f"{archive['sha256']}  {name}", 'Inconsistent checksum manifest')
        if profile == 'source' and preview_only:
            continue
        require(path.stat().st_size == archive['bytes'], 'Archive size ' + name)
        checksum = sha256(path.read_bytes()).hexdigest()
        require(checksum == archive['sha256'] and sums[i] == f'{checksum}  {name}', 'Checksum ' + name)
        with ZipFile(path) as z:
            require(z.testzip() is None, 'CRC ' + name)
            names = z.namelist()
            require(len(set(names)) == len(names) == archive['fileCount'], 'Archive count ' + name)
            manifest = json.loads(z.read('PACKAGE-MANIFEST.json'))
            require(manifest['schema'] == 'sstructures-package-v1' and manifest['profile'] == profile
                    and manifest['source'] == source, 'Manifest identity ' + name)
            files = manifest['files']
            require(sorted(names) == sorted([f['path'] for f in files] + ['PACKAGE-MANIFEST.json']),
                    'Manifest coverage ' + name)
            index = {}
            for row in files:
                member = row['path']
                parts = PurePosixPath(member)
                require(not parts.is_absolute() and '\\' not in member and ':' not in member
                        and '..' not in parts.parts and parts.as_posix() == member, 'Unsafe path ' + member)
                content = z.read(member)
                digest = sha256(content).hexdigest()
                require(row['bytes'] == len(content) and row['sha256'] == digest, 'File hash ' + member)
                # A partial checkout can verify tracked evidence from tree IDs
                # without fetching the historical files or the source archive.
                if ((profile in ('source', 'runtime') and member != 'SOURCE-IDENTITY.json')
                        or (profile == 'evidence' and member.startswith('verification/'))):
                    h = new_hash(blob_format, usedforsecurity=False)
                    h.update(f'blob {len(content)}\0'.encode('ascii'))
                    h.update(content)
                    require(h.hexdigest() == blobs.get(member), 'Git blob differs ' + member)
                index[member] = digest
            if profile != 'evidence':
                require(json.loads(z.read('SOURCE-IDENTITY.json')) == source, 'Wrong source ' + name)
            else:
                tests = spec.with_name('tests.json')
                expected = {spec.as_posix(), tests.as_posix()}
                for member in expected:
                    require(z.read(member) == Path(member).read_bytes(), 'Different specification ' + member)
                history = gate['history']
                require(index[history['path']] == history['sha256'], 'Historical gate differs')
                expected.add(history['path'])
                for file, digest in gate['sha256'].items():
                    member = gate['evidenceDirectory'] + file
                    require(index[member] == digest, 'Different evidence ' + file)
                    expected.add(member)
                for prefix, platform in [('', 'linux'), ('windows/', 'win32')]:
                    report = json.loads(z.read(prefix + 'validation.json'))
                    expected.update(verify_regression(report, platform, source, json.loads(tests.read_bytes()),
                                                      prefix, index))
                require(set(index) == expected, 'Unexpected or missing evidence files')
            counts[profile] = len(index)
            digests[profile] = index
    for name in blobs:
        if name.startswith(('src/', 'server/')) and not name.endswith('/.gitkeep'):
            require(name in digests['runtime'], 'Runtime omitted ' + name)
    # Require the declared local tools and the fonts used by standalone
    # DANB reports even when checking the small preview without the source ZIP.
    agent_files = json.loads(git('show', 'HEAD:package.json'))['agentRuntimeFiles']
    require(isinstance(agent_files, list) and agent_files, 'Missing agent runtime list')
    for name in ('index.html', 'server/main.mjs', 'package.json', 'src/compute/runtime/analysisWorker.js',
                 'src/compute/runtime/workerClient.js', 'assets/fonts/phase24/SStructuresSans.ttf',
                 'assets/fonts/danb/regular.woff2', 'assets/fonts/danb/bold.woff2',
                 'assets/fonts/danb/extra-bold.woff2', 'assets/fonts/danb/OFL.txt',
                 'docs/elastic/README.md', 'docs/elastic/RC31.md', 'tools/rc31.mjs', 'tools/elastic/rc31-schedules.mjs', *agent_files):
        require(name in digests['runtime'], 'Missing runtime file ' + name)
    if 'src/ui/rc35/index.html' in blobs:
        for name in ('src/ui/rc35/index.html', 'src/ui/rc35/worker.js', 'src/ui/rc35/open.js',
                     'src/design/rc31/rc35Review.js', 'src/design/rc31/rc35Deep.js',
                     'src/report/danb/rc35Report.js', 'docs/elastic/RC35.md'):
            require(name in digests['runtime'], 'Missing RC35 runtime file ' + name)
    if 'src/ui/rc36/index.html' in blobs:
        for name in ('src/ui/rc36/index.html', 'src/ui/rc36/worker.js', 'src/ui/rc36/main.js',
                     'src/ui/rc36/review.css', 'src/ui/rc36/example.js', 'src/ui/rc36/explorer.js',
                     'src/design/rc31/rc36Review.js', 'src/design/rc31/rc36Restraint.js',
                     'src/design/rc31/rc36Ties.js', 'src/design/rc31/rc36Position.js',
                     'src/report/danb/rc36Report.js', 'docs/elastic/RC36.md'):
            require(name in digests['runtime'], 'Missing RC36 runtime file ' + name)
    # Keep optional archives and numerical tools out of both small ZIPs.
    optional_prefixes = tuple(name for n in ('33', '34', '35', '36') for name in (
        f'verification/evidence/rc{n}/', f'tools/elastic/rc{n}-', f'tools/elastic/verify-rc{n}-'))
    for key in ('runtime', 'evidence'):
        verify_review_pages(key, digests[key])
        require(not excluded.intersection(digests[key]), 'Excluded paths in ' + key)
        require(not any(path.startswith(optional_prefixes) for path in digests[key]),
                'Optional RC verification files in the lightweight ' + key + ' package')
    result = {'source': source, 'verifiedFiles': counts,
              'sha256': {r['file']: r['sha256'] for profile, r in zip(profiles, archives, strict=True)
                         if profile in digests}}
    if preview_only:
        return result
    for key in ('runtime', 'evidence'):
        for name, digest in digests[key].items():
            if key == 'runtime' or name.startswith('verification/'):
                require(digests['source'][name] == digest, 'Source mismatch ' + name)
    listed = set(digests['source']) - {'SOURCE-IDENTITY.json'}
    require(not listed.intersection(excluded)
            and listed.union(excluded) == set(blobs), 'Unaccounted source files')
    required = set(json.loads(spec.with_name('tests.json').read_bytes())['tests'])
    required.update('verification/evidence/rc31/' + name for name in (
        'three-storey-danb.pdf', 'run-summary.json', 'independent-check.json', 'footing-check.json'))
    required.update(name for name in blobs if name.startswith(optional_prefixes))
    required.update('verification/evidence/rc34/' + name for name in (
        'run.json', 'three-storey-danb.pdf', 'axes.csv', 'intervals.csv', 'summary.json', 'load-scale.json',
        's40-danb.pdf', 'c675-danb.pdf', 'moments-detail.json', 'grid-c675.json', 'c675-joints.json', 'scipy.json'))
    required.update('tools/elastic/' + name for name in (
        'verify-rc34-evidence.mjs', 'rc34-opensees.py', 'rc34-compare-runs.mjs', 'rc34-reference.mjs',
        'rc34-load-scale.py', 'rc34-plane.py', 'rc34-influence.py', 'rc34-energy.py', 'rc34-base-audit.py', 'rc34-detail-check.py'))
    required.update('verification/evidence/rc33/' + name for name in (
        'run.json', 'three-storey-danb.pdf', 'detail-trial-danb.pdf', 'axis-changes.json',
        'direct-endpoints.json', 'direct-refinement.json', 'paired-open.json'))
    required.update('tools/elastic/' + name for name in (
        'verify-rc33-evidence.mjs', 'rc33-direct-sets.mjs', 'rc33-direct-audit.py',
        'rc33-review-groups.py', 'rc33-axis-changes.py', 'rc33-clearance-check.py',
        'rc31-book.py', 'rc31-coverage-audit.py', 'rc31-geometry-audit.py', 'rc31-interval-audit.py'))
    required.update('tools/elastic/' + name for name in (
        'verify-rc31-evidence.mjs', 'browser-session.mjs', 'rc31-browser-smoke.mjs', 'rc31-browser-full.mjs',
        'rc31-independent.py', 'rc31-footing-audit.py'))
    required.update({'tools/run-p19-validation.mjs', 'tools/run-p21-pilot.mjs', 'tests/browser/p21-checkpoint.html',
                     'tools/check-p21-release-gate.mjs', 'tools/check-pages-preview.mjs',
                     'tests/p21-current-gate.mjs', 'tests/p21-current-node-evidence.mjs',
                     'docs/releases/PHASE21_VALIDATION.md', '.github/workflows/pages.yml'})
    required.update({'.lfsconfig', 'tests/p21-download-regression.py', 'tests/p21-pages-deployment.py',
                     'tests/p21-windows-qualification.mjs'})
    verify_review_pages('source', listed)
    require(not any(name.startswith(('verification/evidence/phase25/', 'output/'))
                    for name in listed), 'Unrelated archive in preview source')
    for name in blobs:
        if name.startswith('tools/p21/') and name.endswith(('.mjs', '.py')):
            required.add(name)
    require(required <= listed, 'Verification inputs missing ' + str(sorted(required - listed)))
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--preview-only', action='store_true',
                        help='Verify the runtime and both OS evidence sets without downloading source')
    parser.add_argument('preview_directory', type=Path)
    args = parser.parse_args()
    print(json.dumps(verify(args.preview_directory, args.preview_only), indent=2))
