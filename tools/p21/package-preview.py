"""Package a verified Phase 21 preview. Only declared evidence is included."""
import base64
from contextlib import closing
import hashlib
from http.client import HTTPException, HTTPSConnection
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import sleep
import zipfile
import zlib


# Leave the same 8 KiB reserve at preflight and after upload. GitHub's
# streaming ZIP writer and Python's zipfile can produce different sizes.
PREVIEW_LIMIT = 8 * 1024**2 - 8192
SOURCE_LIMIT = 24 * 1024**2 - 8192
PREVIEW_FILES = ('s-structures-runtime.zip', 's-structures-evidence.zip', 'publication.json', 'SHA256SUMS.txt')
SOURCE_FILES = ('s-structures-source.zip',)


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
    # Compact large path inventories while keeping the release metadata readable.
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
    if any(type(n) is not int or n <= 0 for n in (runtime_bundle, source)):
        raise ValueError('Invalid preview download size')
    if runtime_bundle > PREVIEW_LIMIT or source > SOURCE_LIMIT:
        raise ValueError(f'Preview exceeds the download size budget '
                         f'(preview {runtime_bundle}/{PREVIEW_LIMIT}, source {source}/{SOURCE_LIMIT} bytes)')


class ZipByteCount:
    """A non-seekable ZIP output. Keep the data descriptors, discard the bytes."""
    size = 0

    def write(self, chunk):
        self.size += len(chunk)
        return len(chunk)

    def flush(self):
        pass


def outer_size(folder, names):
    # upload-artifact creates one DEFLATE stream per member. Count even the
    # end-of-stream and directory bytes. Already compressed data may grow.
    counter = ZipByteCount()
    with zipfile.ZipFile(counter, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for name in names:
            archive.write(folder / name, name)
    return counter.size


def preflight_downloads(folder):
    paths = list(folder.iterdir())
    if ({p.name for p in paths} != set(PREVIEW_FILES + SOURCE_FILES)
            or any(p.is_symlink() or not p.is_file() or not p.stat().st_size for p in paths)):
        raise ValueError('Unexpected or missing preview upload file')
    sizes = outer_size(folder, PREVIEW_FILES), outer_size(folder, SOURCE_FILES)
    check_download_budget(*sizes)
    return sizes


def fetch_metadata(repo, artifact_id, token):
    # Read only the artifact record. Never follow redirects, log credentials
    # or fetch another copy of an upload to determine its size.
    path = f'/repos/{repo}/actions/artifacts/{artifact_id}'
    headers = {'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token,
               'User-Agent': 'S-Structures-Preview', 'X-GitHub-Api-Version': '2026-03-10'}
    for delay in (0, 1, 2, 4, 8):
        if delay:
            sleep(delay)
        try:
            with closing(HTTPSConnection('api.github.com', timeout=12)) as connection:
                connection.request('GET', path, headers=headers)
                response = connection.getresponse()
                # A freshly uploaded artifact may not yet be visible in REST.
                if response.status in (404, 408, 429) or 500 <= response.status < 600:
                    continue
                if response.status != 200:
                    raise ValueError(f'Preview metadata request failed (HTTP {response.status})')
                data = response.read(65537)
        except (OSError, HTTPException):
            continue
        if len(data) > 65536:
            raise ValueError('Oversized preview metadata')
        try:
            return json.loads(data.decode('utf-8'))
        except (ValueError, RecursionError):
            raise ValueError('Invalid preview metadata') from None
    raise ValueError('Preview metadata unavailable after retries')


def uploaded_downloads(env):
    repo, token = env.get('GITHUB_REPOSITORY', ''), env.get('GH_TOKEN', '')
    run, sha = env.get('GITHUB_RUN_ID', ''), env.get('GITHUB_SHA', '')
    ids = [env.get(k + '_ARTIFACT_ID', '') for k in ('PREVIEW', 'SOURCE')]
    sums = [env.get(k + '_ARTIFACT_DIGEST', '').removeprefix('sha256:') for k in ('PREVIEW', 'SOURCE')]
    if (env.get('GITHUB_API_URL') != 'https://api.github.com' or not token.strip()
            or not re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_-][A-Za-z0-9_.-]*', repo)
            or not re.fullmatch(r'[0-9a-f]{40}', sha) or ids[0] == ids[1]
            or not all(re.fullmatch(r'[1-9][0-9]{0,19}', v) for v in [run, *ids])
            or not all(re.fullmatch(r'[0-9a-f]{64}', v) for v in sums)):
        raise ValueError('Invalid preview upload context')
    sizes = []
    for name, aid, checksum in zip(('phase21-development-preview', 'phase21-preview-source'), ids, sums):
        item = fetch_metadata(repo, aid, token)
        origin = item.get('workflow_run') if isinstance(item, dict) else None
        if (not isinstance(origin, dict) or type(origin.get('id')) is not int or origin['id'] != int(run)
                or origin.get('head_sha') != sha or item.get('name') != name or item.get('expired') is not False
                or type(item.get('id')) is not int or item['id'] != int(aid)
                or item.get('digest') != 'sha256:' + checksum):
            raise ValueError('Unrelated or expired preview artifact: ' + name)
        sizes.append(item.get('size_in_bytes'))
    check_download_budget(*sizes)
    return tuple(sizes)


def show_sizes(stage, sizes):
    print(f'{stage} ZIP bytes: runtime and evidence {sizes[0]}/{PREVIEW_LIMIT}, '
          f'optional source {sizes[1]}/{SOURCE_LIMIT}.')


def main(download, output):
    # Revalidate before copying. Never copy unlisted files from a workflow artifact.
    subprocess.run(['node', 'tools/check-p21-release-gate.mjs', '--ci', download], check=True)
    gate = Path('verification/specs/phase21/release-gate.json')
    spec = metadata(gate)
    with TemporaryDirectory(prefix='phase21-preview-') as workspace:
        stage = Path(workspace)
        for platform in ('ubuntu', 'windows'):
            folder = download / ('phase21-' + platform + '-latest')
            target = stage if platform == 'ubuntu' else stage / 'windows'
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
    show_sizes('Estimated', preflight_downloads(output))


if __name__ == '__main__':
    if sys.argv[1:] == ['--check-uploads']:
        show_sizes('Uploaded', uploaded_downloads(os.environ))
    elif len(sys.argv) == 3:
        main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
    else:
        raise SystemExit('Usage: python tools/p21/package-preview.py DOWNLOADED_ARTIFACTS NEW_OUTPUT | --check-uploads')
