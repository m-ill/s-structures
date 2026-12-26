"""Package a verified Phase 21 preview. Only declared evidence is included."""
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile
import zlib


# The preview artifact also needs room for the ZIP headers added by Actions.
PREVIEW_LIMIT = 8 * 1024**2 - 8192
SOURCE_LIMIT = 24 * 1024**2 - 8192


def digest(data):
    return hashlib.sha256(data).hexdigest()


def metadata(path):
    return json.loads(path.read_text(encoding='utf-8'))


def compact_exclusions(report):
    """Store each directory prefix once per reason, binding the original records."""
    original = report['excluded']
    labels = sorted({entry['reason'] for entry in original})
    indexes = {name: i for i, name in enumerate(labels)}
    groups = {}
    for entry in original:
        parent, slash, leaf = entry['path'].rpartition('/')
        groups.setdefault((parent + slash, indexes[entry['reason']]), []).append(leaf)
    packed = [[prefix, reason, names] for (prefix, reason), names in sorted(groups.items())]
    unpacked = [{'path': prefix + name, 'reason': labels[i]}
                for prefix, i, names in packed for name in names]
    if sorted(unpacked, key=lambda row: row['path']) != original:
        raise ValueError('Lossy exclusion index')
    report['exclusionReasons'] = labels
    report['exclusionSha256'] = digest(json.dumps(original, sort_keys=True, separators=(',', ':')).encode())
    # The outer Actions artifact is stored uncompressed. For large inventories,
    # compress just the filename groups, keeping all release metadata readable.
    raw = json.dumps(packed, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if len(raw) > 4 * 1024**2:
        raise ValueError('Exclusion groups exceed the verifier expansion limit')
    if len(raw) > 64 * 1024:
        encoded = base64.b64encode(zlib.compress(raw, level=9)).decode('ascii')
        if len(encoded) > 1024**2:
            raise ValueError('Encoded exclusion groups exceed the verifier limit')
        report['exclusionGroupsZlibBase64'] = encoded
    else:
        report['exclusionGroups'] = packed
    del report['excluded']


def check_download_budget(runtime_bundle, source):
    if runtime_bundle > PREVIEW_LIMIT or source > SOURCE_LIMIT:
        raise ValueError(f'Preview exceeds the download size budget '
                         f'(preview {runtime_bundle}/{PREVIEW_LIMIT}, source {source}/{SOURCE_LIMIT} bytes)')


def main(download, output):
    # Revalidate before copying. Never copy unlisted files from a workflow artifact.
    subprocess.run(['node', 'tools/check-p21-release-gate.mjs', '--ci', download], check=True)
    gate = Path('verification/specs/phase21/release-gate.json')
    spec = metadata(gate)
    with TemporaryDirectory(prefix='phase21-preview-') as workspace:
        stage = Path(workspace)
        for os in ('ubuntu', 'windows'):
            folder = download / ('phase21-' + os + '-latest')
            target = stage if os == 'ubuntu' else stage / 'windows'
            target.mkdir(exist_ok=True)
            report = folder / 'validation.json'
            shutil.copyfile(report, target / report.name)
            for row in metadata(report)['results']:
                log = row['log']
                data = (folder / log).read_bytes()
                if digest(data) != row['sha256']:
                    raise ValueError('Invalid log ' + log)
                (target / log).write_bytes(data)
        for path in [gate, gate.with_name('tests.json'), Path(spec['history']['path']),
                     *(Path(spec['evidenceDirectory']) / name for name in spec['sha256'])]:
            (stage / path.parent).mkdir(exist_ok=True, parents=True)
            shutil.copyfile(path, stage / path)
        subprocess.run([sys.executable, 'tools/package-publication.py', output, stage, '--phase21-preview'], check=True)

    report = metadata(output / 'publication.json')
    # Compare every deployed runtime source with the source ZIP. Recheck after
    # downloading the Actions artifact with sha256sum and the per-ZIP manifests.
    with zipfile.ZipFile(output / 's-structures-source.zip') as source, \
            zipfile.ZipFile(output / 's-structures-runtime.zip') as runtime:
        for name in runtime.namelist():
            if name != 'PACKAGE-MANIFEST.json' and source.read(name) != runtime.read(name):
                raise ValueError('Runtime/source mismatch ' + name)
    for item in report['archives']:
        if digest((output / item['file']).read_bytes()) != item['sha256']:
            raise ValueError('Invalid archive ' + item['file'])
    # Keep all historical qualification conditions and the exact source ID.
    report['publication'] = 'development-preview-candidate'
    report['engineeringQualification'] = 'NOT_ESTABLISHED'
    report['phase21Candidate'] = spec['candidate']
    report['sourceArtifact'] = 'phase21-preview-source'
    report['phase21Evidence'] = {'ubuntu': 'validation.json', 'windows': 'windows/validation.json'}
    # Keep every exclusion and checksum. The path inventory alone can exceed
    # 6,000 entries, so omit pretty-print whitespace in the download.
    compact_exclusions(report)
    compact = json.dumps(report, ensure_ascii=False, separators=(',', ':'))
    (output / 'publication.json').write_text(compact + '\n', encoding='utf-8', newline='\n')
    # The user-facing ZIP contains runtime, evidence and checksums. The source
    # archive remains separately available and is never fetched by the app.
    source_name = 's-structures-source.zip'
    runtime_bundle = sum(p.stat().st_size for p in output.iterdir() if p.name != source_name)
    check_download_budget(runtime_bundle, (output / source_name).stat().st_size)
    print(f'Preview with evidence and checksums: {runtime_bundle}/{PREVIEW_LIMIT} bytes')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python tools/p21/package-preview.py DOWNLOADED_ARTIFACTS NEW_OUTPUT')
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
