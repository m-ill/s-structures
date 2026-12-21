"""Fetch the two Phase 21 ZIPs for this checkout. Run the Node --ci gate next."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import tempfile
from threading import Timer
import zipfile
import zlib


ROOT = Path(__file__).resolve().parents[2]
MANIFEST = 'verification/specs/phase21/tests.json'
ARTIFACTS = ('phase21-ubuntu-latest', 'phase21-windows-latest')
MIB = 1024 * 1024
ZIP_LIMIT = MIB
EXPANDED_LIMIT = 8 * MIB


def require(condition, message):
    if not condition:
        raise ValueError(message)


def api(endpoint, limit=2 * MIB):
    # Keep the token in gh's environment. Never follow a URL from artifact metadata.
    with subprocess.Popen(['gh', 'api', '--hostname', 'github.com', endpoint],
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0) as request:
        timeout = Timer(120, request.kill)
        timeout.start()
        try:
            data = bytearray()
            while len(data) <= limit:
                # An extra byte detects a lying size without consuming the rest of the stream.
                part = request.stdout.read(min(65536, limit + 1 - len(data)))
                if not part:
                    break
                data.extend(part)
            require(0 < len(data) <= limit, 'Invalid GitHub response length')
            require(request.wait(timeout=5) == 0, 'GitHub API request failed for ' + endpoint)
            return bytes(data)
        finally:
            timeout.cancel()
            if request.poll() is None:
                request.kill()


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args], timeout=30)


def allowed_files(manifest):
    tests = manifest['tests']
    require(isinstance(tests, list) and len(tests) >= 142 and len(set(tests)) == len(tests),
            'Incomplete or duplicate Phase 21 test manifest')
    names = {'validation.json'}
    for i, test in enumerate(tests, 1):
        require(re.fullmatch(r'(?:tests|verification/harnesses)/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\.mjs', test),
                'Invalid test path in committed manifest')
        names.add(f'{i:02d}-{test.rsplit("/", 1)[-1]}.log')
    return names


def validation_run(run, repo, sha, run_id):
    expected = {'id': run_id, 'name': 'Public validation', 'path': '.github/workflows/verify.yml',
                'head_sha': sha, 'head_branch': 'main', 'status': 'completed', 'conclusion': 'success'}
    require(all(run.get(k) == v for k, v in expected.items()) and
            run.get('event') in ('push', 'workflow_dispatch'), 'Ineligible validation run')
    repo_id = run['repository']['id']
    require(type(repo_id) is int and repo_id > 0, 'Invalid repository ID')
    for key in ('repository', 'head_repository'):
        require(run[key]['full_name'] == repo and run[key]['id'] == repo_id, 'Validation repository mismatch')
    return {'id': run_id, 'head_sha': sha, 'head_branch': 'main',
            'repository_id': repo_id, 'head_repository_id': repo_id}


def select_artifacts(response, source):
    entries = response['artifacts']
    require(isinstance(entries, list) and len(entries) == response['total_count'] <= 100,
            'Incomplete artifact listing')
    selected = {}
    ids = set()
    for item in entries:
        name, artifact_id = item['name'], item['id']
        require(type(artifact_id) is int and artifact_id > 0 and artifact_id not in ids,
                'Invalid or duplicate artifact ID')
        ids.add(artifact_id)
        if not name.casefold().startswith('phase21-'):
            continue
        require(name in ARTIFACTS and name not in selected, 'Unexpected or duplicate Phase 21 artifact')
        require(item['expired'] is False and all(item['workflow_run'].get(k) == v for k, v in source.items()),
                'Expired or unrelated artifact')
        require(type(item['size_in_bytes']) is int and 0 < item['size_in_bytes'] <= ZIP_LIMIT,
                'Invalid artifact size')
        require(re.fullmatch(r'sha256:[0-9a-f]{64}', item['digest']), 'Missing or invalid artifact digest')
        selected[name] = item
    require(set(selected) == set(ARTIFACTS), 'Both regression artifacts are required')
    return selected


def install_zip(raw, metadata, names, folder):
    require(len(raw) == metadata['size_in_bytes'] <= ZIP_LIMIT, 'ZIP length mismatch')
    require('sha256:' + hashlib.sha256(raw).hexdigest() == metadata['digest'], 'ZIP digest mismatch')
    require(raw.startswith(b'PK\x03\x04') and raw[-22:-18] == b'PK\x05\x06' and raw.endswith(b'\0\0'),
            'Unexpected ZIP wrapper or comment')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        entries = archive.infolist()
        require(len(entries) == len(names) and {e.orig_filename for e in entries} == names,
                'Unexpected, duplicate or missing ZIP path')
        require(sum(e.file_size for e in entries) <= EXPANDED_LIMIT, 'Oversized expanded artifact')
        for entry in entries:
            mode = stat.S_IFMT(entry.external_attr >> 16)
            require(entry.filename == entry.orig_filename and mode in (0, stat.S_IFREG)
                    and not entry.external_attr & 0x410 and not entry.flag_bits & ~0x808
                    and entry.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED),
                    'Unsupported ZIP member type')
            limit = 4 * MIB if entry.filename == 'validation.json' else EXPANDED_LIMIT
            require(0 < entry.file_size <= limit, 'Invalid ZIP member size')
        folder.mkdir()
        # Write only names from the local manifest, never paths or modes from the ZIP.
        for name in sorted(names):
            contents = archive.read(name)
            require(len(contents) == archive.getinfo(name).file_size, 'Truncated ZIP member')
            with (folder / name).open('xb') as target:
                target.write(contents)


def download(run_id, output):
    repo = os.environ['GITHUB_REPOSITORY']
    sha = os.environ['GITHUB_SHA']
    require(os.environ.get('GH_TOKEN'), 'GH_TOKEN is required')
    require(re.fullmatch(r'[A-Za-z0-9-]+/[A-Za-z0-9_-][A-Za-z0-9_.-]*', repo), 'Invalid repository')
    require(re.fullmatch(r'[1-9][0-9]*', run_id), 'Invalid run ID')
    require(re.fullmatch('[0-9a-f]{40}', sha) and git('rev-parse', 'HEAD').decode().strip() == sha,
            'Checkout differs from GITHUB_SHA')
    require(not os.path.lexists(output), 'Output path must be new')
    names = allowed_files(json.loads(git('show', sha + ':' + MANIFEST)))
    endpoint = f'repos/{repo}/actions/runs/{run_id}'
    source = validation_run(json.loads(api(endpoint)), repo, sha, int(run_id))
    artifacts = select_artifacts(json.loads(api(endpoint + '/artifacts?per_page=100')), source)
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp) / 'checked'
        stage.mkdir()
        for name in ARTIFACTS:
            item = artifacts[name]
            raw = api(f"repos/{repo}/actions/artifacts/{item['id']}/zip", item['size_in_bytes'])
            install_zip(raw, item, names, stage / name)
        require(not os.path.lexists(output), 'Output path already exists')
        stage.rename(output)
    return {name: {key: meta[key] for key in ('id', 'size_in_bytes', 'digest')}
            for name, meta in artifacts.items()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run_id')
    parser.add_argument('new_output_dir', type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(download(args.run_id, args.new_output_dir), indent=2))
    except (ValueError, OSError, TypeError, KeyError, AttributeError, subprocess.SubprocessError,
            zipfile.BadZipFile, zlib.error) as error:
        raise SystemExit(f'Cannot install Phase 21 regression evidence: {error}') from None
